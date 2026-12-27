import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  TUTORIAL_HOME_ROUTE,
  TUTORIAL_STEPS,
  TUTORIAL_VERSION,
  isTutorialDone,
  readTutorialSeen,
  shouldAutoStartTutorial,
  tutorialSeenKey,
  writeTutorialSeen,
} from './tutorial.ts';
import {
  TUTORIAL_HOLE_CARD_RADIUS,
  tutorialAnchorInUsableArea,
  tutorialAnchorScrollDelta,
  tutorialCardLayout,
  tutorialHolePath,
  tutorialHoleRadius,
  tutorialHoleRect,
} from '../ui/tutorialGeometry.ts';
import {
  EMPTY_STABILITY,
  TUTORIAL_BUSY_LABEL,
  TUTORIAL_FOCUS_MS,
  TUTORIAL_SCROLL_WAIT_MS,
  TUTORIAL_STABLE_FRAMES,
  TUTORIAL_TARGET_TIMEOUT_MS,
  interpolateTutorialHole,
  isTutorialStable,
  nextTutorialStability,
  sameTutorialHole,
  tutorialEnterHole,
  tutorialFocusMode,
  tutorialStepGate,
} from '../ui/tutorialFocus.ts';
import {
  TUTORIAL_WARMUP_BUDGET_MS,
  TUTORIAL_WARMUP_TASK_IDS,
  runTutorialWarmup,
} from './tutorialWarmup.ts';

const baseGate = {
  ready: true,
  signedIn: true,
  hydrated: true,
  route: TUTORIAL_HOME_ROUTE,
  seenVersion: null,
  active: false,
  blocked: false,
  transitioning: false,
};

test('roteiro tem 9 passos, ids únicos e rotas conhecidas', () => {
  assert.equal(TUTORIAL_STEPS.length, 9);
  assert.equal(new Set(TUTORIAL_STEPS.map((step) => step.id)).size, TUTORIAL_STEPS.length);
  const routes = new Set(TUTORIAL_STEPS.map((step) => step.route));
  assert.deepEqual(
    [...routes].sort(),
    ['explore', 'friends', 'home', 'profile-me', 'queue', 'season', 'wallet'].sort(),
  );
  for (const step of TUTORIAL_STEPS) {
    assert.ok(step.anchors.length > 0, `passo ${step.id} sem âncora`);
    assert.ok(step.title.length > 0);
  }
});

test('busca aponta para as quatro etapas no layout atual', () => {
  const queueSteps = TUTORIAL_STEPS.filter((step) => step.route === 'queue');
  assert.deepEqual(
    queueSteps.map((step) => step.id),
    ['queue-search', 'queue-start'],
  );
  assert.deepEqual(queueSteps[0].anchors, ['queue-steps', 'queue-overview']);
  assert.deepEqual(queueSteps[1].anchors, ['queue-search-form', 'queue-edit', 'queue-steps']);
  assert.match(queueSteps[0].body, /Continuar/);
  assert.match(queueSteps[0].body, /Confirmar busca/);
  assert.match(queueSteps[1].body, /esporte/i);
  assert.match(queueSteps[1].body, /Continuar/);
  assert.ok(!TUTORIAL_STEPS.some((step) => step.id === 'queue-how'));
});

test('copy acompanha o app atual, sem beta/privada/servidor e com título curto', () => {
  for (const step of TUTORIAL_STEPS) {
    const text = `${step.title} ${step.body}`;
    assert.ok(step.title.length <= 26, `${step.id}: título com ${step.title.length} caracteres`);
    assert.ok(step.body.length <= 90, `${step.id}: ${step.body.length} caracteres`);
    assert.ok(!/servidor|infraestrutura|backend|api|beta|privada/i.test(text), step.id);
    assert.ok(!/\p{Extended_Pictographic}/u.test(text), `${step.id} tem emoji`);
  }
  const home = TUTORIAL_STEPS[0];
  assert.equal(home.title, 'Aqui você busca partida');
  assert.doesNotMatch(home.body, /se já houver|confirma sua presença/i);

  const explore = TUTORIAL_STEPS[3];
  assert.match(explore.title, /Lobbies/);
  assert.match(explore.title, /Quadras/);
  assert.match(explore.body, /Lobbies/);
  assert.match(explore.body, /Quadras/);

  const wallet = TUTORIAL_STEPS[6];
  assert.equal(wallet.body, 'Ingressos são seus créditos para jogar. Quadra pública é grátis.');
  assert.doesNotMatch(wallet.body, /bloquead|beta/i);
});

test('chave do tutorial é por conta e segura para o SecureStore', () => {
  const first = tutorialSeenKey('6a2f5d0e-0000-4000-8000-000000000001');
  const second = tutorialSeenKey('6a2f5d0e-0000-4000-8000-000000000002');
  assert.notEqual(first, second);
  assert.match(first, /^[A-Za-z0-9._-]+$/);
  assert.ok(first.includes('6a2f5d0e'));
});

test('versão vista bloqueia novo auto-início; versão antiga rearma', () => {
  assert.equal(isTutorialDone(null), false);
  assert.equal(isTutorialDone(TUTORIAL_VERSION - 1), false);
  assert.equal(isTutorialDone(TUTORIAL_VERSION), true);
  assert.equal(isTutorialDone(TUTORIAL_VERSION + 1), true);
});

test('auto-início só na Home com sessão pronta e chave ausente', () => {
  assert.equal(shouldAutoStartTutorial(baseGate), true);
  assert.equal(shouldAutoStartTutorial({ ...baseGate, route: 'queue' }), false);
  assert.equal(shouldAutoStartTutorial({ ...baseGate, ready: false }), false);
  assert.equal(shouldAutoStartTutorial({ ...baseGate, signedIn: false }), false);
  assert.equal(shouldAutoStartTutorial({ ...baseGate, hydrated: false }), false);
  assert.equal(shouldAutoStartTutorial({ ...baseGate, transitioning: true }), false);
  assert.equal(shouldAutoStartTutorial({ ...baseGate, blocked: true }), false);
  assert.equal(shouldAutoStartTutorial({ ...baseGate, active: true }), false);
  assert.equal(shouldAutoStartTutorial({ ...baseGate, seenVersion: undefined }), false);
  assert.equal(shouldAutoStartTutorial({ ...baseGate, seenVersion: TUTORIAL_VERSION }), false);
});

test('pular grava a versão e não reabre na mesma sessão', () => {
  const afterSkip = TUTORIAL_VERSION;
  assert.equal(isTutorialDone(afterSkip), true);
  assert.equal(shouldAutoStartTutorial({ ...baseGate, seenVersion: afterSkip }), false);
});

test('pular grava por conta e a leitura seguinte reconhece o visto', async () => {
  const memory = new Map();
  const store = {
    getItemAsync: async (key) => memory.get(key) ?? null,
    setItemAsync: async (key, value) => {
      memory.set(key, value);
    },
  };
  assert.equal(await readTutorialSeen(store, 'u-1'), null);
  assert.equal(await writeTutorialSeen(store, 'u-1'), true);
  assert.equal(await readTutorialSeen(store, 'u-1'), TUTORIAL_VERSION);
  assert.equal(await readTutorialSeen(store, 'u-2'), null);
  assert.equal(
    shouldAutoStartTutorial({
      ...baseGate,
      seenVersion: await readTutorialSeen(store, 'u-1'),
    }),
    false,
  );
});

test('armazenamento com valor inválido ou com erro conta como não visto', async () => {
  const broken = {
    getItemAsync: async () => 'nada',
    setItemAsync: async () => undefined,
  };
  assert.equal(await readTutorialSeen(broken, 'u-1'), null);
  const failing = {
    getItemAsync: async () => {
      throw new Error('keychain');
    },
    setItemAsync: async () => {
      throw new Error('keychain');
    },
  };
  assert.equal(await readTutorialSeen(failing, 'u-1'), null);
  assert.equal(await writeTutorialSeen(failing, 'u-1'), false);
});

test('converte âncora de janela para o furo local do overlay', () => {
  const overlay = { x: 10, y: 20, width: 400, height: 700 };
  const anchor = { x: 30, y: 120, width: 100, height: 40 };
  assert.deepEqual(tutorialHoleRect(overlay, anchor, 600, 6), {
    left: 14,
    top: 94,
    right: 126,
    bottom: 146,
  });
  assert.deepEqual(tutorialHoleRect(overlay, anchor, 600, 0), {
    left: 20,
    top: 100,
    right: 120,
    bottom: 140,
  });
});

test('furo é recortado nas bordas do overlay e da área útil', () => {
  const overlay = { x: 0, y: 0, width: 400, height: 700 };
  assert.deepEqual(tutorialHoleRect(overlay, { x: 0, y: 0, width: 50, height: 30 }, 600, 6), {
    left: 0,
    top: 0,
    right: 56,
    bottom: 36,
  });
  // Alvo ultrapassa a tab bar: o furo para no limite útil.
  assert.deepEqual(tutorialHoleRect(overlay, { x: 100, y: 590, width: 100, height: 40 }, 600, 6), {
    left: 94,
    top: 584,
    right: 206,
    bottom: 600,
  });
});

test('alvo fora da janela, atrás da tab bar ou sem área não vira furo', () => {
  const overlay = { x: 10, y: 20, width: 400, height: 700 };
  // Fora à direita.
  assert.equal(tutorialHoleRect(overlay, { x: 500, y: 100, width: 50, height: 50 }, 600, 6), null);
  // Inteiro abaixo da área útil (tab bar).
  assert.equal(tutorialHoleRect(overlay, { x: 100, y: 650, width: 50, height: 40 }, 600, 6), null);
  // Acima da janela (rolado para fora).
  assert.equal(tutorialHoleRect(overlay, { x: 100, y: -100, width: 50, height: 40 }, 600, 6), null);
  // Sem largura/altura.
  assert.equal(tutorialHoleRect(overlay, { x: 100, y: 100, width: 0, height: 40 }, 600, 6), null);
  assert.equal(tutorialHoleRect(overlay, { x: 100, y: 100, width: 40, height: 0 }, 600, 6), null);
});

test('âncora fora da dobra pede rolagem vertical até o centro da área útil', () => {
  const overlay = { x: 0, y: 0, width: 390, height: 844 };
  const usableHeight = 760;
  const visible = { x: 20, y: 100, width: 350, height: 80 };
  assert.equal(tutorialAnchorInUsableArea(overlay, visible, usableHeight), true);
  assert.equal(tutorialAnchorScrollDelta(overlay, visible, usableHeight), null);

  // No topo (âncora fixa/primeiro bloco) continua válida, sem rolar.
  const top = { x: 0, y: 0, width: 390, height: 56 };
  assert.equal(tutorialAnchorInUsableArea(overlay, top, usableHeight), true);
  assert.equal(tutorialAnchorScrollDelta(overlay, top, usableHeight), null);

  // Abaixo da dobra: centro em 950 menos o centro útil (380) = +570.
  const below = { x: 20, y: 900, width: 350, height: 100 };
  assert.equal(tutorialAnchorInUsableArea(overlay, below, usableHeight), false);
  assert.equal(tutorialAnchorScrollDelta(overlay, below, usableHeight), 570);

  // Acima da janela: centro em -160 menos 380 = -540.
  const above = { x: 20, y: -200, width: 350, height: 80 };
  assert.equal(tutorialAnchorScrollDelta(overlay, above, usableHeight), -540);

  // Parcialmente atrás da tab bar ainda não está inteira na área útil.
  const clipped = { x: 20, y: 720, width: 350, height: 100 };
  assert.equal(tutorialAnchorInUsableArea(overlay, clipped, usableHeight), false);
  assert.equal(tutorialAnchorScrollDelta(overlay, clipped, usableHeight), 390);

  // Fora horizontalmente: rolagem vertical não resolve.
  const side = { x: 500, y: 100, width: 100, height: 80 };
  assert.equal(tutorialAnchorScrollDelta(overlay, side, usableHeight), null);

  // Sem geometria válida não tenta rolar.
  assert.equal(
    tutorialAnchorInUsableArea(overlay, { x: 0, y: 0, width: 0, height: 10 }, usableHeight),
    false,
  );
  assert.equal(
    tutorialAnchorScrollDelta(overlay, { x: 20, y: 100, width: 350, height: 80 }, 0),
    null,
  );
  assert.ok(TUTORIAL_SCROLL_WAIT_MS >= 300 && TUTORIAL_SCROLL_WAIT_MS <= 600);
});

const holeA = { left: 20, top: 100, right: 140, bottom: 150 };
const holeB = { left: 200, top: 320, right: 360, bottom: 400 };

test('gate por passo só abre o furo com transição parada, sem skeleton e alvo estável', () => {
  const readyInput = {
    transitioning: false,
    routeActive: true,
    skeleton: false,
    stableHole: holeA,
    elapsedMs: 40,
  };
  const ready = tutorialStepGate(readyInput);
  assert.equal(ready.phase, 'ready');
  assert.equal(ready.showHole, true);
  assert.equal(ready.interactive, true);
  assert.equal(ready.busyLabel, null);

  const blocked = tutorialStepGate({ ...readyInput, transitioning: true });
  assert.equal(blocked.phase, 'blocked');
  assert.equal(blocked.showHole, false);
  assert.equal(blocked.interactive, false);
  assert.equal(blocked.busyLabel, TUTORIAL_BUSY_LABEL);

  for (const waitingInput of [
    { ...readyInput, skeleton: true },
    { ...readyInput, routeActive: false },
    { ...readyInput, stableHole: null },
  ]) {
    const waiting = tutorialStepGate(waitingInput);
    assert.equal(waiting.phase, 'waiting');
    assert.equal(waiting.showHole, false);
    assert.equal(waiting.interactive, false);
    assert.equal(waiting.busyLabel, 'Preparando…');
  }
});

test('depois do teto de ~2s o fallback libera o botão sem furo e anima quando o alvo volta', () => {
  assert.equal(TUTORIAL_TARGET_TIMEOUT_MS, 2000);
  const base = {
    transitioning: false,
    routeActive: true,
    skeleton: false,
    stableHole: null,
    elapsedMs: TUTORIAL_TARGET_TIMEOUT_MS + 1,
  };
  const fallback = tutorialStepGate(base);
  assert.equal(fallback.phase, 'fallback');
  assert.equal(fallback.showHole, false);
  assert.equal(fallback.interactive, true);
  assert.equal(fallback.busyLabel, null);

  // Skeleton demorado também não prende o botão depois do teto.
  const skeletonFallback = tutorialStepGate({
    ...base,
    skeleton: true,
    stableHole: holeA,
  });
  assert.equal(skeletonFallback.phase, 'fallback');
  assert.equal(skeletonFallback.interactive, true);

  // Quando o alvo aparece e fica estável, o furo volta (transição já parada).
  const recovered = tutorialStepGate({
    ...base,
    stableHole: holeA,
    elapsedMs: TUTORIAL_TARGET_TIMEOUT_MS + 500,
  });
  assert.equal(recovered.phase, 'ready');
  assert.equal(recovered.showHole, true);
  assert.equal(recovered.interactive, true);
});

test('retângulo precisa se repetir por dois frames consecutivos para estabilizar', () => {
  assert.equal(TUTORIAL_STABLE_FRAMES, 2);
  let state = nextTutorialStability(EMPTY_STABILITY, holeA);
  assert.equal(state.frames, 1);
  assert.equal(isTutorialStable(state), false);
  state = nextTutorialStability(state, { ...holeA });
  assert.equal(state.frames, 2);
  assert.equal(isTutorialStable(state), true);

  // Mudança de posição/tamanho reinicia a contagem.
  state = nextTutorialStability(state, holeB);
  assert.equal(state.frames, 1);
  assert.equal(isTutorialStable(state), false);

  // Pequena variação sub-pixel dentro da tolerância conta como o mesmo retângulo.
  state = nextTutorialStability(state, { ...holeB, left: holeB.left + 0.4 });
  assert.equal(isTutorialStable(state), true);

  // Ausência de alvo (âncora sumiu/skeleton) zera tudo.
  state = nextTutorialStability(state, null);
  assert.equal(state.frames, 0);
  assert.equal(state.hole, null);
  assert.equal(sameTutorialHole(holeA, { ...holeA }), true);
  assert.equal(sameTutorialHole(holeA, holeB), false);
});

test('foco: primeiro passo/crescimento, mesma tela desliza e troca de tela entra animada', () => {
  assert.equal(tutorialFocusMode(null, { stepId: 'queue-search', route: 'queue' }), null);
  const queueSearch = { stepId: 'queue-search', route: 'queue', hole: holeA };
  assert.equal(
    tutorialFocusMode(queueSearch, { stepId: 'queue-start', route: 'queue' }),
    'same-screen',
  );
  assert.equal(tutorialFocusMode(queueSearch, { stepId: 'queue-search', route: 'queue' }), 'move');
  assert.equal(
    tutorialFocusMode(queueSearch, { stepId: 'explore-lobbies', route: 'explore' }),
    'screen-change',
  );
  assert.ok(TUTORIAL_FOCUS_MS >= 240 && TUTORIAL_FOCUS_MS <= 280);

  const grown = tutorialEnterHole(holeA, 0.9);
  const centerX = (holeA.left + holeA.right) / 2;
  const centerY = (holeA.top + holeA.bottom) / 2;
  assert.ok(Math.abs((grown.left + grown.right) / 2 - centerX) < 1e-9);
  assert.ok(Math.abs((grown.top + grown.bottom) / 2 - centerY) < 1e-9);
  assert.ok(grown.left > holeA.left && grown.right < holeA.right);
  assert.ok(grown.top > holeA.top && grown.bottom < holeA.bottom);

  const middle = interpolateTutorialHole(holeA, holeB, 0.5);
  assert.deepEqual(middle, {
    left: (holeA.left + holeB.left) / 2,
    top: (holeA.top + holeB.top) / 2,
    right: (holeA.right + holeB.right) / 2,
    bottom: (holeA.bottom + holeB.bottom) / 2,
  });
});

test('coach-mark compacto senta abaixo ou acima do alvo com seta apontando', () => {
  const base = {
    cardHeight: 140,
    cardWidth: 350,
    cardLeft: 20,
    overlayHeight: 844,
    safeBottom: 34,
    edge: 20,
    gap: 10,
  };
  // Alvo no topo: cartão abaixo, seta no centro horizontal do alvo.
  const below = tutorialCardLayout({
    ...base,
    hole: { left: 80, top: 90, right: 160, bottom: 130 },
  });
  assert.equal(below.placement, 'below');
  assert.equal(below.top, 140);
  assert.deepEqual(below.visibleHole, { left: 80, top: 90, right: 160, bottom: 130 });
  assert.equal(below.arrowX, 100);

  // Alvo perto do rodapé: cartão acima, com o respiro entre cartão e alvo.
  const above = tutorialCardLayout({
    ...base,
    hole: { left: 100, top: 650, right: 200, bottom: 690 },
  });
  assert.equal(above.placement, 'above');
  assert.equal(above.top, 650 - 10 - 140);
  assert.equal(above.arrowX, 130);

  // Seta presa dentro do cartão (não invade o canto arredondado).
  const side = tutorialCardLayout({
    ...base,
    hole: { left: 0, top: 90, right: 20, bottom: 130 },
  });
  assert.equal(side.arrowX, 22);

  // Sem alvo: cartão apoiado no rodapé, sem seta.
  const dock = tutorialCardLayout({ ...base, hole: null });
  assert.equal(dock.placement, 'dock');
  assert.equal(dock.top, 844 - 34 - 20 - 140);
  assert.equal(dock.arrowX, null);
  assert.equal(dock.visibleHole, null);

  // Alvo grande que não cabe em nenhum lado: o furo encolhe para o lado oposto.
  const tall = tutorialCardLayout({
    ...base,
    hole: { left: 20, top: 100, right: 370, bottom: 700 },
  });
  assert.equal(tall.placement, 'below');
  assert.equal(tall.top, 650);
  assert.equal(tall.visibleHole?.bottom, 640);
  assert.equal(tall.visibleHole?.top, 100);
});

test('recorte arredondado do tutorial é um caminho estático evenodd (Q-196)', () => {
  // Alvo em forma de pill (botão): raio = metade da altura.
  const buttonHole = { left: 40, top: 80, right: 240, bottom: 132 };
  assert.equal(tutorialHoleRadius(buttonHole), 26);
  const pillPath = tutorialHolePath(buttonHole, 360, 800, tutorialHoleRadius(buttonHole));
  // Retângulo da tela + subcaminho do furo fechado, com 4 curvas de canto.
  assert.ok(pillPath.startsWith('M0 0 H360 V800 H0 Z '));
  assert.equal((pillPath.match(/ A/g) ?? []).length, 4);
  assert.match(pillPath, /A26 26 0 0 1 240 106/);
  assert.match(pillPath, /Z$/);
  assert.doesNotMatch(pillPath, /NaN|Infinity/);

  // Card alto: raio de card do app; furo estreito limita o raio à metade do menor lado.
  const cardHole = { left: 20, top: 100, right: 320, bottom: 400 };
  assert.equal(tutorialHoleRadius(cardHole), TUTORIAL_HOLE_CARD_RADIUS);
  const narrow = { left: 10, top: 10, right: 18, bottom: 80 };
  assert.equal(tutorialHoleRadius(narrow), 4);
  assert.match(tutorialHolePath(narrow, 360, 800, tutorialHoleRadius(narrow)), /A4 4 0 0 1/);

  // Sem furo válido: só o retângulo da tela (sem buraco).
  assert.equal(
    tutorialHolePath({ left: 0, top: 0, right: 0, bottom: 0 }, 360, 800, 12),
    'M0 0 H360 V800 H0 Z',
  );
});

test('overlay do tutorial tem furo arredondado estático, sem linha e sem misturar drivers (Q-196/Q-191)', () => {
  const source = readFileSync(new URL('../ui/TutorialOverlay.tsx', import.meta.url), 'utf8');
  // Só Path estático com evenodd: sem Mask/Filter/blur/SvgRect nem SVG animado.
  assert.match(source, /from 'react-native-svg'/);
  assert.match(
    source,
    /<Path\s+d=\{dimPath\}\s+fill=\{DIM_RGB\}\s+fillOpacity=\{dimOpacity\}\s+fillRule="evenodd"\s*\/>/,
  );
  assert.match(source, /tutorialHolePath\(/);
  assert.match(source, /tutorialHoleRadius\(/);
  assert.doesNotMatch(source, /FeGaussianBlur|SvgRect|createAnimatedComponent|<Mask|<Filter/);
  assert.doesNotMatch(source, /AnimatedPath|Animated\.createAnimatedComponent\(Path\)/);
  // A linha vermelha/realce e sua animação foram removidos de vez.
  assert.doesNotMatch(source, /styles\.highlight|ringOpacity/);
  assert.doesNotMatch(source, /HOLE_RADIUS/);
  assert.doesNotMatch(source, /borderColor:\s*palette\.lime/);
  // Q-191: um único driver por Animated.View; aqui só opacidade/transform nativos.
  const drivers = [...source.matchAll(/useNativeDriver:\s*(true|false)/g)].map((match) => match[1]);
  assert.ok(drivers.length >= 2);
  assert.deepEqual([...new Set(drivers)], ['true']);
  assert.doesNotMatch(source, /useNativeDriver:\s*false/);
  assert.match(source, /tutorialCardLayout/);
  assert.match(source, /styles\.arrow/);
});

test('anchor do passo 1 (home-search) abraça só os botões, sem esticar (Q-196)', () => {
  const core = readFileSync(new URL('../screens/core.tsx', import.meta.url), 'utf8');
  const anchor = core.match(/<TutorialAnchor\s+id="home-search"[\s\S]*?>/);
  assert.ok(anchor, 'anchor home-search presente');
  assert.match(anchor[0], /alignSelf: 'flex-start'/);
});

test('overlay rola até âncora fora da dobra e mantém passo, progresso, Pular e CTA visíveis', () => {
  const source = readFileSync(new URL('../ui/TutorialOverlay.tsx', import.meta.url), 'utf8');
  assert.match(source, /scrollTutorialAnchorIntoView/);
  assert.match(source, /scrollAttemptRef/);
  assert.match(source, /TUTORIAL_SCROLL_WAIT_MS/);
  assert.match(source, /Passo \$\{index \+ 1\} de \$\{total\}/);
  assert.match(source, /Pular tutorial/);
  assert.match(source, /progressTrack/);
  assert.match(source, /'Concluir' : 'Próximo'/);

  const kit = readFileSync(new URL('../ui/kit.tsx', import.meta.url), 'utf8');
  assert.match(kit, /TutorialScrollContext\.Provider value=\{tutorialScroll\}/);
  assert.match(kit, /scrollToY: \(y, animated\) =>/);

  const anchors = readFileSync(new URL('../ui/tutorialAnchors.tsx', import.meta.url), 'utf8');
  assert.match(anchors, /TutorialScrollContext/);
  assert.match(anchors, /export function scrollTutorialAnchorIntoView/);
});

test('warm-up dispara os sete carregamentos em paralelo e resolve quando todos assentam', async () => {
  assert.deepEqual(
    [...TUTORIAL_WARMUP_TASK_IDS],
    ['profile', 'catalog', 'queue', 'lobbies', 'friends', 'season', 'wallet'],
  );
  assert.ok(TUTORIAL_WARMUP_BUDGET_MS >= 3000 && TUTORIAL_WARMUP_BUDGET_MS <= 5000);
  const started = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const tasks = TUTORIAL_WARMUP_TASK_IDS.map((id) => ({
    id,
    run: async () => {
      started.push(id);
      if (id === 'lobbies') {
        await gate;
      }
      if (id === 'wallet') {
        throw new Error('rede');
      }
    },
  }));
  const pending = runTutorialWarmup(tasks, 500);
  await Promise.resolve();
  assert.deepEqual([...started].sort(), [...TUTORIAL_WARMUP_TASK_IDS].sort());
  release();
  const result = await pending;
  assert.equal(result.timedOut, false);
  assert.deepEqual([...result.settled].sort(), [...TUTORIAL_WARMUP_TASK_IDS].sort());
  assert.deepEqual(result.pending, []);
});

test('warm-up respeita o teto total e nunca rejeita com tarefa pendente', async () => {
  const result = await runTutorialWarmup(
    [
      { id: 'profile', run: async () => 'ok' },
      { id: 'lobbies', run: () => new Promise(() => undefined) },
    ],
    20,
  );
  assert.equal(result.timedOut, true);
  assert.deepEqual(result.settled, ['profile']);
  assert.deepEqual(result.pending, ['lobbies']);
  const empty = await runTutorialWarmup([], 5000);
  assert.equal(empty.timedOut, false);
  assert.deepEqual(empty.settled, []);
});
