import assert from 'node:assert/strict';
import test from 'node:test';

import { rewardClaimPayload } from './progression.ts';
import {
  advanceRewardCeremonyState,
  ceremonyStageAt,
  clearPendingRewards,
  createRewardQueue,
  enqueueReward,
  initialRewardCeremonyState,
  promoteReward,
  REWARD_CEREMONY_BACKDROP_LEAD_MS,
  REWARD_CEREMONY_BACKDROP_MS,
  REWARD_CEREMONY_STAGE_MS,
  REWARD_CEREMONY_STAGES,
  REWARD_CEREMONY_TIMELINE,
  REWARD_CEREMONY_TOTAL_MS,
  rewardCeremonyDisplay,
  rewardCeremonySnapshot,
  rewardCeremonyTimeline,
  rewardClaimFromParams,
  rewardKey,
  skipRewardCeremonyState,
} from './rewardCeremony.ts';

function claimed(overrides = {}) {
  return {
    level: 2,
    xp_required: 300,
    item_code: 'card_basquete',
    item_name: 'Card Basquete',
    free_tickets: 0,
    track: 'free',
    claimed: true,
    available: false,
    ...overrides,
  };
}

test('cerimônia: sequência aprovada tem os sete estágios na ordem', () => {
  assert.deepEqual(REWARD_CEREMONY_STAGES, [
    'idle',
    'touch',
    'charge',
    'snap',
    'burst',
    'reveal',
    'settle',
  ]);
  assert.deepEqual(
    REWARD_CEREMONY_TIMELINE.steps.map((step) => step.stage),
    [...REWARD_CEREMONY_STAGES],
  );
});

test('cerimônia: cada estágio cabe em 600 ms e o total fica em 2,6–3,0 s (Q-100)', () => {
  let cursor = 0;
  let sum = 0;
  for (const step of REWARD_CEREMONY_TIMELINE.steps) {
    assert.equal(step.startMs, cursor);
    assert.equal(step.durationMs, REWARD_CEREMONY_STAGE_MS[step.stage]);
    assert.ok(step.durationMs > 0, `${step.stage} tem duração positiva`);
    assert.ok(step.durationMs <= 600, `${step.stage} não passa de 600 ms`);
    cursor += step.durationMs;
    sum += step.durationMs;
    assert.equal(step.endMs, cursor);
  }
  assert.equal(REWARD_CEREMONY_TOTAL_MS, sum);
  assert.equal(cursor, REWARD_CEREMONY_TOTAL_MS);
  assert.ok(REWARD_CEREMONY_TOTAL_MS >= 2600 && REWARD_CEREMONY_TOTAL_MS <= 3000);
  // Backdrop aparece primeiro, com fade de ~250–350 ms e espera curta de entrada.
  assert.ok(REWARD_CEREMONY_BACKDROP_MS >= 250 && REWARD_CEREMONY_BACKDROP_MS <= 350);
  assert.ok(REWARD_CEREMONY_BACKDROP_LEAD_MS >= 0 && REWARD_CEREMONY_BACKDROP_LEAD_MS <= 200);
  // O tempo total percebido (backdrop + estágios) não passa de 3,0 s.
  assert.ok(REWARD_CEREMONY_BACKDROP_LEAD_MS + REWARD_CEREMONY_TOTAL_MS <= 3000);
});

test('cerimônia: timeline com movimento reduzido é estado final direto', () => {
  const reduced = rewardCeremonyTimeline(true);
  assert.deepEqual(reduced, { reduceMotion: true, totalMs: 0, steps: [] });
  assert.equal(rewardCeremonyTimeline(false), REWARD_CEREMONY_TIMELINE);
  assert.equal(rewardCeremonyTimeline(false).totalMs, REWARD_CEREMONY_TOTAL_MS);
});

test('cerimônia: estágio pelo tempo decorrido respeita cada fronteira', () => {
  const steps = REWARD_CEREMONY_TIMELINE.steps;
  assert.equal(ceremonyStageAt(-50), 'idle');
  assert.equal(ceremonyStageAt(0), 'idle');
  assert.equal(ceremonyStageAt(steps[0].endMs - 0.1), 'idle');
  assert.equal(ceremonyStageAt(steps[0].endMs), 'touch');
  assert.equal(ceremonyStageAt(steps[1].endMs), 'charge');
  assert.equal(ceremonyStageAt(steps[2].endMs), 'snap');
  assert.equal(ceremonyStageAt(steps[3].endMs), 'burst');
  assert.equal(ceremonyStageAt(steps[4].endMs), 'reveal');
  assert.equal(ceremonyStageAt(steps[5].endMs), 'settle');
  assert.equal(ceremonyStageAt(REWARD_CEREMONY_TOTAL_MS), 'settle');
  assert.equal(ceremonyStageAt(REWARD_CEREMONY_TOTAL_MS + 500), 'settle');
  assert.equal(ceremonyStageAt(Number.NaN), 'settle');
  assert.equal(ceremonyStageAt(0, true), 'settle');
  assert.equal(ceremonyStageAt(100, true), 'settle');
});

test('cerimônia: máquina de estados percorre os sete estágios e conclui no settle', () => {
  let state = initialRewardCeremonyState(false);
  assert.deepEqual(state, {
    stage: 'idle',
    reduceMotion: false,
    skipped: false,
    finished: false,
  });
  const seen = [state.stage];
  for (let index = 0; index < REWARD_CEREMONY_STAGES.length; index += 1) {
    state = advanceRewardCeremonyState(state);
    seen.push(state.stage);
  }
  assert.deepEqual(seen, [...REWARD_CEREMONY_STAGES, 'settle']);
  assert.equal(state.finished, true);
  assert.equal(state.skipped, false);
  assert.equal(advanceRewardCeremonyState(state), state);
});

test('cerimônia: reduced motion já nasce no estado final e não avança', () => {
  const state = initialRewardCeremonyState(true);
  assert.deepEqual(state, {
    stage: 'settle',
    reduceMotion: true,
    skipped: false,
    finished: true,
  });
  assert.equal(advanceRewardCeremonyState(state), state);
  assert.equal(skipRewardCeremonyState(state), state);
  assert.deepEqual(rewardCeremonySnapshot(state), {
    stage: 'settle',
    showMark: false,
    showTouch: false,
    showCharge: false,
    showBurst: false,
    showReward: true,
    actionsReady: true,
    finished: true,
  });
});

test('cerimônia: pular em qualquer fase leva direto ao estado final, sem burst', () => {
  for (const stage of REWARD_CEREMONY_STAGES) {
    let state = initialRewardCeremonyState(false);
    while (state.stage !== stage) {
      state = advanceRewardCeremonyState(state);
    }
    const skipped = skipRewardCeremonyState(state);
    assert.deepEqual(skipped, {
      stage: 'settle',
      reduceMotion: false,
      skipped: true,
      finished: true,
    });
    const snapshot = rewardCeremonySnapshot(skipped);
    assert.equal(snapshot.stage, 'settle');
    assert.equal(snapshot.finished, true);
    assert.equal(snapshot.actionsReady, true);
    assert.equal(snapshot.showReward, true);
    assert.equal(snapshot.showBurst, false);
    assert.equal(snapshot.showMark, false);
    assert.equal(snapshot.showTouch, false);
    assert.equal(snapshot.showCharge, false);
    // Pular de novo (ou depois de concluir) é idempotente.
    assert.equal(skipRewardCeremonyState(skipped), skipped);
  }
});

test('cerimônia: snapshot intermediário não revela nem libera ações antes do settle', () => {
  let state = initialRewardCeremonyState(false);
  assert.deepEqual(rewardCeremonySnapshot(state), {
    stage: 'idle',
    showMark: true,
    showTouch: false,
    showCharge: false,
    showBurst: false,
    showReward: false,
    actionsReady: false,
    finished: false,
  });
  state = advanceRewardCeremonyState(state);
  assert.equal(rewardCeremonySnapshot(state).showTouch, true);
  assert.equal(rewardCeremonySnapshot(state).showReward, false);
  state = advanceRewardCeremonyState(state);
  assert.equal(rewardCeremonySnapshot(state).showCharge, true);
  state = advanceRewardCeremonyState(state);
  assert.equal(state.stage, 'snap');
  assert.equal(rewardCeremonySnapshot(state).showMark, true);
  state = advanceRewardCeremonyState(state);
  assert.equal(state.stage, 'burst');
  assert.equal(rewardCeremonySnapshot(state).showBurst, true);
  assert.equal(rewardCeremonySnapshot(state).showReward, false);
  state = advanceRewardCeremonyState(state);
  assert.equal(state.stage, 'reveal');
  assert.equal(rewardCeremonySnapshot(state).showReward, true);
  assert.equal(rewardCeremonySnapshot(state).actionsReady, false);
  state = advanceRewardCeremonyState(state);
  assert.equal(state.stage, 'settle');
  assert.equal(rewardCeremonySnapshot(state).actionsReady, false);
  assert.equal(rewardCeremonySnapshot(state).finished, false);
  state = advanceRewardCeremonyState(state);
  assert.equal(rewardCeremonySnapshot(state).actionsReady, true);
  assert.equal(rewardCeremonySnapshot(state).finished, true);
});

test('fila: uma cerimônia por vez, sem sobrepor e sem duplicar', () => {
  const first = {
    level: 2,
    itemName: 'Card Basquete',
    itemCode: 'card_basquete',
    track: 'free',
    freeTickets: 0,
  };
  const second = {
    level: 5,
    itemName: 'Card Futebol',
    itemCode: 'card_futebol',
    track: 'free',
    freeTickets: 0,
  };
  const third = {
    level: 11,
    itemName: 'Insígnia Fundador',
    itemCode: 'badge_fundador',
    track: 'free',
    freeTickets: 0,
  };

  let queue = createRewardQueue(first);
  queue = enqueueReward(queue, second, rewardKey);
  assert.equal(queue.active, first);
  assert.deepEqual(queue.pending, [second]);

  // Duplicar a ativa ou uma pendente não cria cerimônia extra.
  assert.equal(enqueueReward(queue, { ...first }, rewardKey), queue);
  assert.equal(enqueueReward(queue, { ...second }, rewardKey), queue);

  queue = enqueueReward(queue, third, rewardKey);
  assert.equal(queue.active, first);
  assert.deepEqual(queue.pending, [second, third]);

  // Fim natural promove a próxima, mantendo a ordem.
  queue = promoteReward(queue);
  assert.equal(queue.active, second);
  assert.deepEqual(queue.pending, [third]);
  queue = promoteReward(queue);
  assert.equal(queue.active, third);
  assert.deepEqual(queue.pending, []);
  // Sem fila, promover não muda nada (mesma referência).
  assert.equal(promoteReward(queue), queue);
});

test('fila: pular descarta as pendentes e mantém a recompensa ativa no estado final', () => {
  const first = {
    level: 2,
    itemName: 'Card Basquete',
    itemCode: 'card_basquete',
    track: 'free',
    freeTickets: 0,
  };
  const second = {
    level: 5,
    itemName: 'Card Futebol',
    itemCode: 'card_futebol',
    track: 'free',
    freeTickets: 0,
  };
  let queue = createRewardQueue(first);
  queue = enqueueReward(queue, second, rewardKey);
  const cleared = clearPendingRewards(queue);
  assert.equal(cleared.active, first);
  assert.deepEqual(cleared.pending, []);
  assert.equal(clearPendingRewards(cleared), cleared);
});

test('cerimônia: parâmetros da rota viram payload com padrões seguros', () => {
  assert.deepEqual(
    rewardClaimFromParams({
      level: 7,
      itemName: 'Card Céu Branco',
      itemCode: 'card_ceu_branco',
      track: 'pass',
      freeTickets: 2,
      ticketsOnly: false,
    }),
    {
      level: 7,
      itemName: 'Card Céu Branco',
      itemCode: 'card_ceu_branco',
      track: 'pass',
      freeTickets: 2,
      ticketsOnly: false,
    },
  );
  assert.deepEqual(rewardClaimFromParams({}), {
    level: 0,
    itemName: 'Recompensa da temporada',
    itemCode: null,
    track: 'free',
    freeTickets: 0,
    ticketsOnly: false,
  });
  assert.deepEqual(
    rewardClaimFromParams({
      level: Number.NaN,
      itemName: '   ',
      itemCode: '',
      track: 'outra',
      freeTickets: -3,
      ticketsOnly: 'sim',
    }),
    {
      level: 0,
      itemName: 'Recompensa da temporada',
      itemCode: null,
      track: 'free',
      freeTickets: 0,
      ticketsOnly: false,
    },
  );
});

test('itens: card real da temporada usa nome e arte canônicos de CARD_THEMES', () => {
  const payload = rewardClaimPayload(claimed(), {
    level: 2,
    itemName: 'Recompensa',
    track: 'free',
  });
  const display = rewardCeremonyDisplay(payload);
  assert.equal(display.kind, 'card');
  assert.equal(display.title, 'Card Basquete');
  assert.equal(display.card?.id, 'basquete');
  assert.equal(display.card?.art, 'basquete');
  assert.equal(display.hasArt, true);
  assert.equal(display.level, 2);
  assert.equal(display.trackLabel, 'Grátis');
  assert.equal(display.originLabel, 'Trilha gratuita');
  assert.equal(display.entryLabel, 'Card Basquete');
  assert.equal(display.where, 'Inventário');
  assert.equal(display.ticketsOnly, false);
  assert.equal(display.announcement, 'Recompensa resgatada: Card Basquete. Nível 2.');

  const passCard = rewardCeremonyDisplay(
    rewardClaimPayload(
      claimed({
        level: 10,
        item_code: 'card_ceu_preto',
        item_name: 'Card Céu Preto',
        track: 'pass',
      }),
      { level: 10, itemName: 'Card Céu Preto', track: 'pass' },
    ),
  );
  assert.equal(passCard.kind, 'card');
  assert.equal(passCard.card?.id, 'ceu-preto');
  assert.equal(passCard.trackLabel, 'Passe de Elite');
  assert.equal(passCard.originLabel, 'Trilha do Passe de Elite');
});

test('itens: insígnia fundador usa a arte existente pelo código confirmado', () => {
  const display = rewardCeremonyDisplay(
    rewardClaimPayload(
      claimed({
        level: 11,
        item_code: 'badge_fundador',
        item_name: 'Insígnia Fundador',
        free_tickets: 0,
      }),
      { level: 11, itemName: 'Insígnia Fundador', track: 'free' },
    ),
  );
  assert.equal(display.kind, 'badge');
  assert.equal(display.badgeKey, 'fundador');
  assert.equal(display.hasArt, true);
  assert.equal(display.title, 'Insígnia Fundador');
  assert.equal(display.announcement, 'Recompensa resgatada: Insígnia Fundador. Nível 11.');
});

test('itens: ingressos só viram carteira; item + ingressos mantém o inventário', () => {
  const tickets = rewardCeremonyDisplay(
    rewardClaimPayload(
      claimed({
        level: 4,
        item_code: null,
        item_name: null,
        free_tickets: 2,
      }),
      { level: 4, itemName: 'Ingressos da temporada', track: 'free' },
    ),
    { ticketsOnly: true },
  );
  assert.equal(tickets.kind, 'tickets');
  assert.equal(tickets.title, '2 ingressos');
  assert.equal(tickets.entryLabel, '2 ingressos na carteira');
  assert.equal(tickets.where, 'Carteira');
  assert.equal(tickets.ticketsOnly, true);
  assert.equal(tickets.hasArt, false);
  assert.equal(tickets.announcement, 'Recompensa resgatada: 2 ingressos. Nível 4.');

  // Sem a flag explícita, o fallback de ingressos ainda é reconhecido.
  const inferred = rewardCeremonyDisplay(
    rewardClaimFromParams({
      level: 5,
      itemName: 'Ingressos da temporada',
      freeTickets: 1,
      track: 'free',
    }),
  );
  assert.equal(inferred.kind, 'tickets');
  assert.equal(inferred.title, '1 ingresso');
  assert.equal(inferred.ticketsOnly, true);

  const combo = rewardCeremonyDisplay(
    rewardClaimPayload(
      claimed({ level: 12, item_code: 'emote_chat', item_name: 'Emote de chat', free_tickets: 1 }),
      { level: 12, itemName: 'Emote de chat', track: 'free' },
    ),
  );
  assert.equal(combo.kind, 'item');
  assert.equal(combo.title, 'Emote de chat');
  assert.equal(combo.entryLabel, 'Emote de chat · 1 ingresso');
  assert.equal(combo.where, 'Inventário');
  assert.equal(combo.ticketsOnly, false);
});

test('itens: chave, XP e item genérico usam só o nome confirmado (fallback tipográfico)', () => {
  const key = rewardCeremonyDisplay({
    level: 1,
    itemName: 'Chave de lobby',
    itemCode: null,
    track: 'free',
    freeTickets: 0,
  });
  assert.equal(key.kind, 'key');
  assert.equal(key.title, 'Chave de lobby');
  assert.equal(key.hasArt, false);
  assert.equal(key.entryLabel, 'Chave de lobby');

  const xp = rewardCeremonyDisplay({
    level: 3,
    itemName: 'Bônus de XP',
    itemCode: null,
    track: 'free',
    freeTickets: 0,
  });
  assert.equal(xp.kind, 'xp');
  // Não inventa quantidade de XP: o nome exibido é o do payload.
  assert.equal(xp.title, 'Bônus de XP');
  assert.equal(xp.hasArt, false);

  const item = rewardCeremonyDisplay({
    level: 4,
    itemName: 'Acessório de personagem',
    itemCode: null,
    track: 'pass',
    freeTickets: 0,
  });
  assert.equal(item.kind, 'item');
  assert.equal(item.title, 'Acessório de personagem');
  assert.equal(item.hasArt, false);
  assert.equal(item.trackLabel, 'Passe de Elite');
  assert.equal(item.announcement, 'Recompensa resgatada: Acessório de personagem. Nível 4.');
  // Nível ausente não inventa número no anúncio.
  assert.equal(
    rewardCeremonyDisplay({
      level: 0,
      itemName: 'Recompensa da temporada',
      itemCode: null,
      track: 'free',
      freeTickets: 0,
    }).announcement,
    'Recompensa resgatada: Recompensa da temporada.',
  );
});
