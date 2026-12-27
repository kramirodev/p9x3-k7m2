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
import { tutorialHoleRect } from '../ui/tutorialGeometry.ts';
import {
  EMPTY_STABILITY,
  TUTORIAL_BUSY_LABEL,
  TUTORIAL_FOCUS_MS,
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
  for (const step of queueSteps) {
    assert.match(step.body, /esporte/i);
  }
  assert.ok(!TUTORIAL_STEPS.some((step) => step.id === 'queue-how'));
});

test('copy não fala de servidor/infraestrutura, cabe em 90 e não tem emoji', () => {
  for (const step of TUTORIAL_STEPS) {
    assert.ok(step.body.length <= 90, `${step.id}: ${step.body.length} caracteres`);
    assert.ok(!/servidor|infraestrutura|backend|api/i.test(step.body), step.id);
    assert.ok(!/\p{Extended_Pictographic}/u.test(step.body), `${step.id} tem emoji`);
  }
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

test('overlay do tutorial não mistura driver nativo e JS na mesma árvore animada', () => {
  const source = readFileSync(new URL('../ui/TutorialOverlay.tsx', import.meta.url), 'utf8');
  const drivers = [...source.matchAll(/useNativeDriver:\s*(true|false)/g)].map((match) => match[1]);
  // `cardOpacity` e `cardShift` dividem o mesmo Animated.View: com um driver
  // nativo, o AnimatedStyle move todos os valores para nativo e o outro falha
  // ao animar em JS (Q-191). O furo em SVG também é animado em JS.
  assert.ok(drivers.length >= 8);
  assert.deepEqual([...new Set(drivers)], ['false']);
  assert.doesNotMatch(source, /useNativeDriver:\s*true/);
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
