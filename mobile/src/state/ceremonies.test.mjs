import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CASUAL_NO_OP_NOTICE,
  ELO_CAMERA_MS,
  ELO_FINAL_HOLD_MS,
  ELO_FOCUS_MS,
  ELO_LADDER_TOP_DOWN,
  MATCH_FOUND_AVATAR_STAGGER_MS,
  MATCH_FOUND_BUTTON_MS,
  MATCH_FOUND_INFO_MS,
  MATCH_FOUND_TITLE_MS,
  PLACEMENT_MATCHES_TOTAL,
  POST_MATCH_BLOCK_MS,
  POST_MATCH_FINAL_HOLD_MS,
  RANKING_SCENE_TOTAL_MS,
  TICKET_ANIMATION_MS,
  ceremonyFrame,
  countAt,
  eloCeremonyPlan,
  eloLadderIndex,
  eloLadderMove,
  finishCeremonyRun,
  initialCeremonyRun,
  matchFoundFormatLabel,
  matchFoundFrame,
  matchFoundPlaceLabel,
  matchFoundTimeline,
  rankingCameraPath,
  rankingPositionChange,
  rankingSceneRows,
  rankingSceneStages,
  ratingBlocks,
  ratingCeremonyPlan,
  ratingEloKey,
  ratingEloLabel,
  skipCeremonyRun,
  ticketMovement,
  ticketMovementLabel,
} from './ceremonies.ts';

function rating(overrides = {}) {
  return {
    op: 124,
    elo: 'COROADO',
    subdivision: 2,
    in_legend: false,
    in_placement: false,
    placement_matches_played: 0,
    position: 12,
    provisional: false,
    ...overrides,
  };
}

test('cena 1: só blocos que mudaram, na ordem OP → elo → posição', () => {
  const prev = rating({ op: 124, elo: 'COROADO', subdivision: 2, position: 12 });
  const next = rating({ op: 142, elo: 'COROADO', subdivision: 1, position: 9 });
  const blocks = ratingBlocks(prev, next);
  assert.deepEqual(
    blocks.map((block) => block.kind),
    ['op', 'elo', 'position'],
  );
  assert.equal(blocks[0].delta, 18);
  assert.equal(blocks[0].deltaLabel, '+18');
  assert.equal(blocks[0].fromLabel, 'OP 124');
  assert.equal(blocks[0].toLabel, 'OP 142');
  assert.equal(blocks[0].direction, 'up');
  assert.equal(blocks[1].toLabel, 'COROADO I');
  assert.equal(blocks[1].direction, 'up');
  assert.equal(blocks[1].op, 142);
  assert.equal(blocks[2].fromLabel, '#12');
  assert.equal(blocks[2].toLabel, '#9');
  assert.equal(blocks[2].direction, 'up');
});

test('cena 1: queda de OP desce e delta negativo', () => {
  const blocks = ratingBlocks(rating({ op: 124 }), rating({ op: 112 }));
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].kind, 'op');
  assert.equal(blocks[0].delta, -12);
  assert.equal(blocks[0].deltaLabel, '-12');
  assert.equal(blocks[0].direction, 'down');
});

test('cena 1: só blocos que mudaram de verdade; sem mudança não há cena', () => {
  const sameOp = ratingBlocks(
    rating({ op: 124, elo: 'COROADO', subdivision: 2 }),
    rating({ op: 124, elo: 'COROADO', subdivision: 1 }),
  );
  assert.deepEqual(
    sameOp.map((block) => block.kind),
    ['elo'],
  );
  // Mesmo valor de OP não vira bloco de OP (o bloco não mudou).
  assert.deepEqual(ratingBlocks(rating(), rating()), []);
  assert.equal(ratingCeremonyPlan(rating(), rating()), null);
});

test('cena 1: colocação sem OP usa EM COLOCAÇÃO 3/5 e barra de 5 traços', () => {
  const prev = rating({
    op: 0,
    elo: null,
    subdivision: null,
    in_placement: true,
    placement_matches_played: 2,
    position: null,
    provisional: true,
  });
  const next = rating({
    op: 0,
    elo: null,
    subdivision: null,
    in_placement: true,
    placement_matches_played: 3,
    position: null,
    provisional: true,
  });
  assert.equal(PLACEMENT_MATCHES_TOTAL, 5);
  const blocks = ratingBlocks(prev, next);
  assert.deepEqual(blocks, [{ kind: 'placement', from: 2, played: 3, total: 5 }]);
  assert.equal(ratingEloLabel(next), 'EM COLOCAÇÃO');
  assert.equal(ratingEloKey(next), null);
  const plan = ratingCeremonyPlan(prev, next);
  assert.equal(plan.kind, 'post-match');
});

test('cena 1: 5ª partida de colocação encerra com barra cheia e elo, sem bloco de OP', () => {
  const prev = rating({
    op: 0,
    elo: null,
    subdivision: null,
    in_placement: true,
    placement_matches_played: 4,
    position: null,
    provisional: true,
  });
  const next = rating({
    op: 0,
    elo: 'COMPETIDOR',
    subdivision: 3,
    in_placement: false,
    placement_matches_played: 5,
    position: 40,
    provisional: false,
  });
  const blocks = ratingBlocks(prev, next);
  assert.deepEqual(
    blocks.map((block) => block.kind),
    ['placement', 'elo', 'position'],
  );
  assert.equal(blocks[0].played, 5);
  assert.equal(blocks[0].total, 5);
  assert.equal(blocks[1].toLabel, 'COMPETIDOR III');
  assert.equal(blocks[1].direction, 'up');
  assert.equal(blocks[2].direction, 'entered');
});

test('cena 1: Lenda sobe até o topo e destaca LENDA', () => {
  const prev = rating({ op: 1650, elo: 'COROADO', subdivision: 1, in_legend: false });
  const next = rating({
    op: 1820,
    elo: 'LENDA',
    subdivision: null,
    in_legend: true,
  });
  const blocks = ratingBlocks(prev, next);
  const elo = blocks.find((block) => block.kind === 'elo');
  assert.equal(elo.toKey, 'lenda');
  assert.equal(elo.toLabel, 'LENDA');
  assert.equal(elo.direction, 'lenda');
  assert.equal(elo.inLegend, true);
  assert.equal(ratingEloLabel(next), 'LENDA');
  assert.equal(ratingEloKey(next), 'lenda');
});

test('cena 1: posição sobe ou desce e entrou/saiu usam — para ausente', () => {
  const up = ratingBlocks(rating({ op: 10, position: 12 }), rating({ op: 10, position: 9 }));
  assert.equal(up[0].kind, 'position');
  assert.equal(up[0].direction, 'up');
  const down = ratingBlocks(rating({ op: 10, position: 9 }), rating({ op: 10, position: 12 }));
  assert.equal(down[0].direction, 'down');
  const entered = ratingBlocks(rating({ op: 10, position: null }), rating({ op: 10, position: 4 }));
  assert.equal(entered[0].direction, 'entered');
  assert.equal(entered[0].fromLabel, '—');
  assert.equal(entered[0].toLabel, '#4');
  const left = ratingBlocks(rating({ op: 10, position: 4 }), rating({ op: 10, position: null }));
  assert.equal(left[0].direction, 'left');
  assert.equal(left[0].toLabel, '—');
});

test('cena 1: timeline tem ~0,5 s por bloco e fecha em ~2 s no máximo', () => {
  const plan = ratingCeremonyPlan(
    rating({ op: 124, elo: 'COROADO', subdivision: 2, position: 12 }),
    rating({ op: 142, elo: 'COROADO', subdivision: 1, position: 9 }),
  );
  assert.equal(plan.kind, 'post-match');
  assert.equal(POST_MATCH_BLOCK_MS, 500);
  assert.equal(plan.steps.length, 4);
  assert.deepEqual(
    plan.steps.map((step) => step.name),
    ['op', 'elo', 'position', 'final'],
  );
  assert.equal(plan.steps[0].durationMs, 500);
  assert.equal(plan.steps[1].durationMs, 500);
  assert.equal(plan.steps[2].durationMs, 500);
  assert.equal(plan.steps[3].durationMs, POST_MATCH_FINAL_HOLD_MS);
  assert.equal(plan.totalMs, 3 * 500 + POST_MATCH_FINAL_HOLD_MS);
  assert.ok(plan.totalMs <= 2000);
  // Um bloco só fica enxuto (~0,8 s).
  const one = ratingCeremonyPlan(rating({ op: 10 }), rating({ op: 20 }));
  assert.equal(one.totalMs, POST_MATCH_BLOCK_MS + POST_MATCH_FINAL_HOLD_MS);
});

test('cena 2: só elo mudou abre a cena dedicada de ~1 s com câmera e foco', () => {
  const onlyElo = ratingCeremonyPlan(
    rating({ op: 100, elo: 'COMPETIDOR', subdivision: 1, position: 3 }),
    rating({ op: 100, elo: 'CAMPEAO', subdivision: 4, position: 3 }),
  );
  assert.equal(onlyElo.kind, 'elo');
  assert.equal(onlyElo.blocks.length, 1);
  assert.equal(onlyElo.blocks[0].kind, 'elo');
  assert.equal(ELO_CAMERA_MS + ELO_FOCUS_MS + ELO_FINAL_HOLD_MS, onlyElo.totalMs);
  assert.ok(onlyElo.totalMs >= 900 && onlyElo.totalMs <= 1200);
  assert.deepEqual(
    onlyElo.steps.map((step) => step.name),
    ['elo', 'final'],
  );
  assert.equal(onlyElo.steps[0].durationMs, ELO_CAMERA_MS);
});

test('cena 2: câmera sobe na subida, desce na queda e para no topo em Lenda', () => {
  assert.deepEqual(ELO_LADDER_TOP_DOWN, ['lenda', 'coroado', 'campeao', 'competidor', 'iniciado']);
  assert.equal(eloLadderIndex('lenda'), 0);
  assert.equal(eloLadderIndex('iniciado'), 4);
  const up = eloLadderMove('competidor', 'campeao');
  assert.equal(up.moves, 'up');
  assert.ok(up.endIndex < up.startIndex);
  const down = eloLadderMove('campeao', 'competidor');
  assert.equal(down.moves, 'down');
  assert.ok(down.endIndex > down.startIndex);
  const lenda = eloLadderMove('coroado', 'lenda');
  assert.equal(lenda.moves, 'up');
  assert.equal(lenda.endIndex, 0);
  const unknown = eloLadderMove(null, 'lenda');
  assert.equal(unknown.startIndex, 0);
  assert.equal(unknown.endIndex, 0);
  assert.equal(unknown.moves, 'none');
  assert.equal(unknown.startsAtTop, true);
  const isolated = eloCeremonyPlan({
    kind: 'elo',
    fromKey: 'competidor',
    toKey: 'campeao',
    fromLabel: 'COMPETIDOR I',
    toLabel: 'CAMPEÃO IV',
    op: 100,
    direction: 'up',
    inLegend: false,
    label: 'CAMPEÃO IV',
  });
  assert.equal(isolated.kind, 'elo');
  assert.equal(isolated.totalMs, 1050);
});

test('timeline: quadro por tempo, pulo e reduced motion', () => {
  const plan = ratingCeremonyPlan(
    rating({ op: 124, elo: 'COROADO', subdivision: 2, position: 12 }),
    rating({ op: 142, elo: 'COROADO', subdivision: 1, position: 9 }),
  );
  const start = ceremonyFrame(plan, 0);
  assert.equal(start.step, 'op');
  assert.equal(start.progress, 0);
  const mid = ceremonyFrame(plan, 500 + 250);
  assert.equal(mid.step, 'elo');
  assert.ok(mid.progress > 0.49 && mid.progress < 0.51);
  const finalStep = ceremonyFrame(plan, 1500);
  assert.equal(finalStep.step, 'final');
  assert.equal(finalStep.final, true);
  assert.equal(finalStep.finished, false);
  const done = ceremonyFrame(plan, plan.totalMs);
  assert.equal(done.finished, true);
  // Redução de movimento: estado final direto em qualquer tempo.
  const reduced = ceremonyFrame(plan, 0, true);
  assert.equal(reduced.step, 'final');
  assert.equal(reduced.progress, 1);
  assert.equal(reduced.finished, true);
  // Pular/voltar em qualquer ponto leva ao estado final.
  const runStart = initialCeremonyRun(plan, false);
  assert.equal(runStart.finished, false);
  const skipped = skipCeremonyRun(plan, runStart);
  assert.deepEqual(skipped, { elapsedMs: plan.totalMs, skipped: true, finished: true });
  assert.equal(skipCeremonyRun(plan, skipped), skipped);
  assert.deepEqual(finishCeremonyRun(plan, runStart), {
    elapsedMs: plan.totalMs,
    skipped: false,
    finished: true,
  });
  const reducedRun = initialCeremonyRun(plan, true);
  assert.deepEqual(reducedRun, { elapsedMs: plan.totalMs, skipped: false, finished: true });
});

test('contagem textual: OP 124 → 142 sai de 124 e para em 142', () => {
  assert.equal(countAt(124, 142, 0), 124);
  assert.equal(countAt(124, 142, 0.5), 133);
  assert.equal(countAt(124, 142, 1), 142);
  assert.equal(countAt(12, 11, 0.5), 12);
  assert.equal(countAt(12, 11, 1), 11);
  assert.equal(countAt(5, 5, 0.4), 5);
  assert.equal(countAt(0, 40, 0.5), 20);
  assert.equal(countAt(0, 40, 9), 40);
});

test('cena 5: mudança de posição cobre subiu, desceu, entrou, saiu e sem mudança', () => {
  assert.equal(rankingPositionChange(9, 9), null);
  assert.equal(rankingPositionChange(null, null), null);
  assert.deepEqual(rankingPositionChange(12, 9), {
    direction: 'up',
    from: 12,
    to: 9,
    positionText: '#9',
    label: 'Subiu',
  });
  assert.deepEqual(rankingPositionChange(9, 12), {
    direction: 'down',
    from: 9,
    to: 12,
    positionText: '#12',
    label: 'Desceu',
  });
  assert.deepEqual(rankingPositionChange(null, 7), {
    direction: 'entered',
    from: null,
    to: 7,
    positionText: '#7',
    label: 'Entrou no ranking',
  });
  assert.deepEqual(rankingPositionChange(7, null), {
    direction: 'left',
    from: 7,
    to: null,
    positionText: '—',
    label: 'Sem posição no ranking',
  });
});

test('cena 5: linhas paradas com Você na posição confirmada', () => {
  const entries = [1, 2, 4, 5].map((position) => ({
    position,
    userId: `u${position}`,
    name: `Jogador ${position}`,
  }));
  const rows = rankingSceneRows(entries, null, 'me', {
    direction: 'entered',
    from: null,
    to: 3,
    positionText: '#3',
    label: 'Entrou no ranking',
  });
  assert.equal(rows.length, 5);
  // Entrou: a linha Você é injetada na posição confirmada.
  const meRow = rows.find((row) => row.isMe);
  assert.ok(meRow);
  assert.equal(meRow.position, 3);
  assert.equal(rows[2].isMe, true);
  const camera = rankingCameraPath(rows, null, {
    direction: 'entered',
    from: null,
    to: 3,
    positionText: '#3',
    label: 'Entrou no ranking',
  });
  assert.equal(camera.moves, 'none');
  assert.equal(rows[camera.endIndex].isMe, true);
});

test('cena 5: câmera sobe ao subir, desce ao cair e para em Você ao entrar/sair', () => {
  const rows = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((position) => ({
    position,
    userId: position === 9 ? 'me' : `u${position}`,
    name: position === 9 ? 'Você' : `Jogador ${position}`,
    isMe: position === 9,
  }));
  const up = rankingCameraPath(rows, 12, {
    direction: 'up',
    from: 12,
    to: 9,
    positionText: '#9',
    label: 'Subiu',
  });
  assert.equal(up.endIndex, 8);
  assert.equal(up.moves, 'up');
  assert.ok(up.endIndex < up.startIndex);

  const down = rankingCameraPath(rows, 6, {
    direction: 'down',
    from: 6,
    to: 9,
    positionText: '#9',
    label: 'Desceu',
  });
  assert.equal(down.endIndex, 8);
  assert.equal(down.moves, 'down');
  assert.ok(down.endIndex > down.startIndex);

  const entered = rankingCameraPath(rows, null, {
    direction: 'entered',
    from: null,
    to: 9,
    positionText: '#9',
    label: 'Entrou no ranking',
  });
  assert.equal(entered.moves, 'none');
  assert.equal(entered.startIndex, entered.endIndex);

  const leftRows = rankingSceneRows(
    [1, 2, 3, 4, 5, 6, 7, 8].map((position) => ({
      position,
      userId: `u${position}`,
      name: `Jogador ${position}`,
    })),
    null,
    'me',
    {
      direction: 'left',
      from: 9,
      to: null,
      positionText: '—',
      label: 'Sem posição no ranking',
    },
  );
  const left = rankingCameraPath(leftRows, 9, {
    direction: 'left',
    from: 9,
    to: null,
    positionText: '—',
    label: 'Sem posição no ranking',
  });
  assert.equal(left.moves, 'none');
  assert.equal(leftRows[left.endIndex].isMe, true);
  assert.equal(leftRows[left.endIndex].position, null);
  assert.ok(RANKING_SCENE_TOTAL_MS >= 900 && RANKING_SCENE_TOTAL_MS <= 1200);
  assert.equal(rankingSceneStages(false).totalMs, RANKING_SCENE_TOTAL_MS);
  assert.deepEqual(rankingSceneStages(true), {
    cameraMs: 0,
    focusMs: 0,
    holdMs: 0,
    totalMs: 0,
  });
});

test('cena 5: saiu mantém a linha Você sem posição no fim da lista', () => {
  const entries = [1, 2].map((position) => ({
    position,
    userId: `u${position}`,
    name: `Jogador ${position}`,
  }));
  const rows = rankingSceneRows(entries, null, 'me', {
    direction: 'left',
    from: 3,
    to: null,
    positionText: '—',
    label: 'Sem posição no ranking',
  });
  assert.equal(rows.length, 3);
  assert.equal(rows[2].isMe, true);
  assert.equal(rows[2].position, null);
});

test('cena 3: timeline título → info → avatares em fila → CTA', () => {
  assert.equal(MATCH_FOUND_TITLE_MS + MATCH_FOUND_INFO_MS, 500);
  const timeline = matchFoundTimeline(3, false);
  assert.equal(timeline.reduceMotion, false);
  assert.equal(timeline.playerCount, 3);
  assert.deepEqual(
    timeline.steps.map((step) => `${step.name}:${step.index ?? ''}`),
    ['title:', 'info:', 'avatar:0', 'avatar:1', 'avatar:2', 'button:'],
  );
  const avatars = timeline.steps.filter((step) => step.name === 'avatar');
  assert.equal(avatars[1].startMs - avatars[0].startMs, MATCH_FOUND_AVATAR_STAGGER_MS);
  assert.equal(avatars[2].startMs - avatars[1].startMs, MATCH_FOUND_AVATAR_STAGGER_MS);
  const button = timeline.steps.find((step) => step.name === 'button');
  assert.equal(button.startMs, avatars[2].endMs);
  assert.equal(button.durationMs, MATCH_FOUND_BUTTON_MS);
  assert.equal(timeline.totalMs, button.endMs);

  // Antes do último avatar terminar, o botão ainda não subiu.
  const almost = matchFoundFrame(timeline, avatars[2].endMs - 1);
  assert.equal(almost.allPlayersIn, false);
  assert.equal(almost.buttonProgress, 0);
  assert.equal(almost.avatarProgress[0], 1);
  assert.ok(almost.avatarProgress[2] > 0 && almost.avatarProgress[2] < 1);
  const ready = matchFoundFrame(timeline, avatars[2].endMs);
  assert.equal(ready.allPlayersIn, true);
  const end = matchFoundFrame(timeline, timeline.totalMs);
  assert.equal(end.finished, true);
  assert.equal(end.buttonProgress, 1);
});

test('cena 3: reduced motion mostra tudo no lugar sem deslizar', () => {
  const timeline = matchFoundTimeline(10, true);
  assert.equal(timeline.reduceMotion, true);
  assert.equal(timeline.totalMs, 0);
  assert.deepEqual(timeline.steps, []);
  const frame = matchFoundFrame(timeline, 0, true);
  assert.equal(frame.finished, true);
  assert.equal(frame.titleProgress, 1);
  assert.equal(frame.infoProgress, 1);
  assert.equal(frame.buttonProgress, 1);
  assert.equal(frame.allPlayersIn, true);
  assert.equal(frame.avatarProgress.length, 10);
  assert.ok(frame.avatarProgress.every((value) => value === 1));
});

test('cena 3: formato, local e limite de 11x11 (22 jogadores) não quebram', () => {
  assert.equal(matchFoundFormatLabel('Futevôlei', '3x3'), 'FUTEVÔLEI 3x3');
  assert.equal(matchFoundFormatLabel('Futevôlei', 'Futevôlei 2x2'), 'FUTEVÔLEI 2x2');
  assert.equal(matchFoundFormatLabel(null, '5x5'), '5x5');
  assert.equal(matchFoundFormatLabel('Futebol', null), 'FUTEBOL');
  assert.equal(matchFoundFormatLabel(null, null), 'PARTIDA');
  assert.equal(matchFoundPlaceLabel('PUBLIC_ONLY'), 'Quadra pública · local na reserva');
  assert.equal(matchFoundPlaceLabel('PRIVATE_ONLY'), 'Quadra particular · local na reserva');
  assert.equal(matchFoundPlaceLabel('ANY'), 'Local definido na reserva da quadra');
  const timeline = matchFoundTimeline(22, false);
  const lastAvatar = timeline.steps.filter((step) => step.name === 'avatar').pop();
  const button = timeline.steps.find((step) => step.name === 'button');
  assert.equal(button.startMs, lastAvatar.endMs);
  assert.ok(timeline.totalMs > 2000);
});

test('cena 6: gasto e ganho de ingresso geram movimento local', () => {
  assert.deepEqual(ticketMovement(12, 11), {
    direction: 'spend',
    from: 12,
    to: 11,
    delta: -1,
    label: '-1 ingresso',
  });
  assert.deepEqual(ticketMovement(11, 12), {
    direction: 'gain',
    from: 11,
    to: 12,
    delta: 1,
    label: '+1 ingresso',
  });
  assert.equal(ticketMovement(11, 11), null);
  assert.equal(ticketMovement(null, 12), null);
  assert.equal(ticketMovement(12, null), null);
  assert.equal(ticketMovement(Number.NaN, 12), null);
  assert.equal(ticketMovement(12, Number.NaN), null);
  assert.equal(ticketMovement(12, 9)?.label, '-3 ingressos');
  assert.equal(ticketMovement(9, 12)?.label, '+3 ingressos');
  assert.equal(ticketMovementLabel(-1), '-1 ingresso');
  assert.equal(ticketMovementLabel(2), '+2 ingressos');
  assert.ok(TICKET_ANIMATION_MS >= 400 && TICKET_ANIMATION_MS <= 600);
  assert.equal(CASUAL_NO_OP_NOTICE, 'Partida casual — sem OP/elo');
});
