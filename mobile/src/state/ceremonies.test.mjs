import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BALANCE_EVENT_TTL_MS,
  CASUAL_NO_OP_NOTICE,
  CEREMONY_BREATH_MS,
  CEREMONY_ENTER_MS,
  CEREMONY_EXIT_MS,
  CEREMONY_FADE_MS,
  CEREMONY_REDUCED_HOLD_MS,
  CEREMONY_SKIP_FADE_MS,
  CEREMONY_SKIP_HOLD_MS,
  CEREMONY_TOUCH_GUARD_MS,
  CEREMONY_TOUCH_MS,
  ELO_FINAL_HOLD_MS,
  ELO_LADDER_TOP_DOWN,
  ELO_LENDA_CUT_MS,
  ELO_LENDA_HITSTOP_MS,
  ELO_LENDA_HOLD_MS,
  ELO_LENDA_LOCK_MS,
  ELO_LENDA_POST_CUT_MS,
  ELO_LENDA_POSTER_MS,
  ELO_REEL_ANT_MS,
  ELO_REEL_BLUR_LAGS,
  ELO_REEL_BLUR_LAGS_NORMAL,
  ELO_REEL_BLUR_OPACITY,
  ELO_REEL_CRUISE_MS,
  ELO_REEL_DECEL_MS,
  ELO_REEL_HITSTOP_MS,
  ELO_REEL_LAUNCH_MS,
  ELO_REEL_LOCK_MS,
  ELO_REEL_POST_REVEAL_END_MS,
  ELO_REEL_REVEAL_END_MS,
  ELO_REEL_ROW_STEP,
  ELO_REEL_ROW_STEP_COMPACT,
  KEY_GAIN_MS,
  KEY_HELD_MS,
  KEY_SPEND_MS,
  MATCH_FOUND_AVATAR_STAGGER_MS,
  MATCH_FOUND_BUTTON_MS,
  MATCH_FOUND_INFO_MS,
  MATCH_FOUND_TITLE_MS,
  PLACEMENT_MATCHES_TOTAL,
  POST_MATCH_BLOCK_HOLD_MS,
  POST_MATCH_BLOCK_MS,
  POST_MATCH_ELO_HOLD_MS,
  POST_MATCH_ELO_LENDA_HOLD_MS,
  POST_MATCH_FINAL_ENTER_MS,
  POST_MATCH_FINAL_FADE_MS,
  POST_MATCH_FINAL_HOLD_MS,
  POST_MATCH_OP_MS,
  POST_MATCH_PLACEMENT_MS,
  POST_MATCH_POSITION_MS,
  RANKING_CAMERA_MAX_MS,
  RANKING_CAMERA_MS,
  RANKING_ENTER_MS,
  RANKING_FADE_MS,
  RANKING_FINAL_HOLD_MS,
  RANKING_FOCUS_MS,
  RANKING_REDUCED_HOLD_MS,
  TICKET_ANIMATION_MS,
  TICKET_COUNT_DELAY_MS,
  TICKET_COUNT_MS,
  TICKET_DELTA_IN_MS,
  TICKET_DELTA_OUT_MS,
  ceremonyBlockUsesKickerLine,
  ceremonyFrame,
  ceremonyNextBlockTarget,
  ceremonyTouchDecision,
  countAt,
  eloBlockTiming,
  eloCeremonyPlan,
  eloDirectionWord,
  eloLadderIndex,
  eloReelAntDip,
  eloReelBlur,
  eloReelBlurLags,
  eloReelBlurOpacity,
  eloReelBlurSamples,
  eloReelOvershoot,
  eloReelPositionSamples,
  eloReelRowStep,
  eloReelSteps,
  eloReelTranco,
  eloReelVmax,
  finishCeremonyRun,
  initialCeremonyRun,
  keyMovement,
  keyMovementLabel,
  lendaPosterLayout,
  lobbyKeysBalanceOf,
  matchFoundFormatLabel,
  matchFoundFrame,
  matchFoundPlaceLabel,
  matchFoundTimeline,
  mergeKeyMovements,
  opDirectionWord,
  mergeTicketMovements,
  postMatchSummaryTiming,
  pruneBalanceEvents,
  pushBalanceEvent,
  rankingCameraMs,
  rankingCameraPath,
  rankingPositionChange,
  rankingSceneRows,
  rankingSceneStages,
  ratingBlocks,
  ratingCeremonyPlan,
  ratingEloKey,
  ratingEloLabel,
  removeBalanceEvent,
  skipCeremonyRun,
  startBalanceEvent,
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

test('cena 1: cada bloco tem movimento longo + hold e o resumo tem hold de 2,6 s', () => {
  const plan = ratingCeremonyPlan(
    rating({ op: 124, elo: 'COROADO', subdivision: 2, position: 12 }),
    rating({ op: 142, elo: 'COROADO', subdivision: 1, position: 9 }),
  );
  assert.equal(plan.kind, 'post-match');
  assert.equal(POST_MATCH_OP_MS, 1200);
  assert.equal(POST_MATCH_PLACEMENT_MS, 1200);
  assert.equal(POST_MATCH_POSITION_MS, 1400);
  assert.equal(POST_MATCH_BLOCK_MS, 1200);
  assert.equal(POST_MATCH_BLOCK_HOLD_MS, 1800);
  assert.equal(POST_MATCH_FINAL_ENTER_MS, 320);
  assert.equal(POST_MATCH_FINAL_HOLD_MS, 2600);
  assert.equal(POST_MATCH_FINAL_FADE_MS, 220);
  assert.deepEqual(
    plan.steps.map((step) => step.name),
    ['op', 'elo', 'position', 'final'],
  );
  // OP
  assert.equal(plan.steps[0].moveMs, 1200);
  assert.equal(plan.steps[0].holdMs, 1800);
  assert.equal(plan.steps[0].durationMs, 3000);
  // Elo em modo bloco (roleta pós-partida): movimento 2.360 + hold 2.000.
  assert.equal(plan.steps[1].moveMs, ELO_REEL_POST_REVEAL_END_MS);
  assert.equal(plan.steps[1].moveMs, 2360);
  assert.equal(plan.steps[1].holdMs, POST_MATCH_ELO_HOLD_MS);
  assert.equal(plan.steps[1].durationMs, 2360 + POST_MATCH_ELO_HOLD_MS);
  // Posição
  assert.equal(plan.steps[2].moveMs, 1400);
  assert.equal(plan.steps[2].holdMs, 1800);
  assert.equal(plan.steps[2].durationMs, 3200);
  // Resumo final
  assert.equal(plan.steps[3].moveMs, POST_MATCH_FINAL_ENTER_MS);
  assert.equal(plan.steps[3].holdMs, POST_MATCH_FINAL_HOLD_MS);
  assert.equal(plan.steps[3].durationMs, 320 + 2600 + 220);
  assert.equal(plan.finalHoldMs, 2600);
  assert.equal(plan.fadeMs, 220);
  assert.equal(plan.totalMs, 3000 + (2360 + POST_MATCH_ELO_HOLD_MS) + 3200 + (320 + 2600 + 220));
  // Um bloco só: OP + resumo.
  const one = ratingCeremonyPlan(rating({ op: 10 }), rating({ op: 20 }));
  assert.equal(one.steps.length, 2);
  assert.equal(one.totalMs, 3000 + 320 + 2600 + 220);
  assert.deepEqual(postMatchSummaryTiming(), {
    moveMs: 320,
    holdMs: 2600,
    fadeMs: 220,
    totalMs: 3140,
  });
});

test('cena 2: elo isolado usa roleta 3.340 ms + hold 2.600 ms', () => {
  const onlyElo = ratingCeremonyPlan(
    rating({ op: 100, elo: 'COMPETIDOR', subdivision: 1, position: 3 }),
    rating({ op: 100, elo: 'CAMPEAO', subdivision: 4, position: 3 }),
  );
  assert.equal(onlyElo.kind, 'elo');
  assert.equal(onlyElo.blocks.length, 1);
  assert.equal(onlyElo.blocks[0].kind, 'elo');
  assert.equal(ELO_REEL_REVEAL_END_MS, 3340);
  assert.equal(ELO_FINAL_HOLD_MS, 2600);
  assert.equal(onlyElo.totalMs, 3340 + 2600 + CEREMONY_FADE_MS);
  assert.ok(onlyElo.totalMs >= 6000);
  assert.deepEqual(
    onlyElo.steps.map((step) => step.name),
    ['elo', 'final'],
  );
  assert.equal(onlyElo.steps[0].durationMs, 3340);
  assert.equal(onlyElo.finalHoldMs, 2600);
});

test('cena 2: roleta dá o sorteio real (K passos cíclicos) em subida, queda e LENDA', () => {
  assert.deepEqual(ELO_LADDER_TOP_DOWN, ['lenda', 'coroado', 'campeao', 'competidor', 'iniciado']);
  assert.equal(eloLadderIndex('lenda'), 0);
  assert.equal(eloLadderIndex('iniciado'), 4);
  // Ordem cíclica: INICIADO(4) → COMPETIDOR(3) → CAMPEÃO(2) → COROADO(1) → LENDA(0).
  const fromIniciado = eloReelSteps('iniciado', 'competidor', 'isolated', false);
  assert.equal(fromIniciado.startIndex, 4);
  assert.equal(fromIniciado.endIndex, 3);
  assert.equal(fromIniciado.kMin, 1);
  assert.equal(fromIniciado.K, 11);
  assert.ok(fromIniciado.K >= 8 && fromIniciado.K <= 12);
  assert.equal((fromIniciado.startIndex - fromIniciado.K + 5 * 4) % 5, fromIniciado.endIndex);

  // K sempre ≡ (start − end) mod 5, ≥ mínimo do modo e ≤ 14.
  for (const from of ['lenda', 'coroado', 'campeao', 'competidor', 'iniciado', null]) {
    for (const to of ['lenda', 'coroado', 'campeao', 'competidor', 'iniciado']) {
      const lenda = to === 'lenda' && from !== 'lenda';
      for (const mode of ['isolated', 'post-match']) {
        const r = eloReelSteps(from, to, mode, lenda);
        assert.ok(r.K >= 1 && r.K <= 14);
        assert.equal(
          (((r.startIndex - r.K) % 5) + 5) % 5,
          r.endIndex,
          `K deve travar no destino (${from}→${to}, ${mode})`,
        );
        const minimum = lenda ? (mode === 'isolated' ? 11 : 9) : mode === 'isolated' ? 8 : 7;
        assert.ok(r.K >= minimum, `${from}→${to} ${mode}: K=${r.K} < ${minimum}`);
        if (from === null) {
          assert.equal(r.startIndex, 4, 'colocação começa em INICIADO');
        }
      }
    }
  }
  // Mesma divisão (COROADO III → II): volta completa em vez de 0 passos.
  const same = eloReelSteps('coroado', 'coroado', 'isolated', false);
  assert.equal(same.kMin, 5);
  assert.equal(same.K, 10);
  const samePost = eloReelSteps('coroado', 'coroado', 'post-match', false);
  assert.equal(samePost.K, 10);
  // Faixas da LENDA: 11..14 isolado, 9..13 pós-partida.
  assert.equal(eloReelSteps('coroado', 'lenda', 'isolated', true).K, 11);
  assert.equal(eloReelSteps('iniciado', 'lenda', 'isolated', true).K, 14);
  assert.equal(eloReelSteps('iniciado', 'lenda', 'post-match', true).K, 9);
  assert.equal(eloReelSteps('coroado', 'lenda', 'post-match', true).K, 11);
  assert.equal(eloReelSteps(null, 'lenda', 'isolated', true).K, 14);
  assert.equal(eloReelSteps(null, 'lenda', 'post-match', true).K, 9);
});

test('cena 2: fases da roleta, tranca, Lenda e pós-partida nos tempos do storyboard', () => {
  const isolatedBlock = {
    kind: 'elo',
    fromKey: 'competidor',
    toKey: 'campeao',
    fromLabel: 'COMPETIDOR I',
    toLabel: 'CAMPEÃO IV',
    op: 100,
    direction: 'up',
    inLegend: false,
    label: 'CAMPEÃO IV',
  };
  assert.equal(ELO_REEL_ROW_STEP_COMPACT, 336);
  assert.equal(ELO_REEL_ROW_STEP, 360);
  assert.equal(ELO_REEL_ANT_MS, 180);
  assert.equal(ELO_REEL_LAUNCH_MS, 220);
  assert.equal(ELO_REEL_CRUISE_MS, 930);
  assert.equal(ELO_REEL_DECEL_MS, 1450);
  assert.equal(ELO_REEL_LOCK_MS, 360);
  assert.equal(ELO_REEL_HITSTOP_MS, 100);
  const timing = eloBlockTiming(isolatedBlock, 'isolated');
  assert.equal(timing.lenda, false);
  assert.equal(timing.fromPlacement, false);
  assert.equal(timing.steps, 11);
  assert.equal(timing.antMs, 180);
  assert.equal(timing.launchMs, 220);
  assert.equal(timing.cruiseMs, 930);
  assert.equal(timing.spinMs, 1150);
  assert.equal(timing.spinEndMs, 1330);
  assert.equal(timing.decelMs, 1450);
  assert.equal(timing.lockStartMs, 2780);
  assert.equal(timing.hitStopMs, 100);
  assert.equal(timing.hitStopEndMs, 2880);
  assert.equal(timing.lockEndMs, 3140);
  assert.equal(timing.lockMs, 360);
  assert.equal(timing.reelMs, 3140);
  assert.equal(timing.revealStartMs, 2960);
  assert.equal(timing.moveMs, 3340);
  assert.equal(timing.holdMs, 2600);
  assert.equal(timing.blurEndMs, 1961);
  assert.equal(timing.blurUnmountMs, 2041);
  assert.equal(timing.bounceBack, -4);
  assert.equal(timing.cutMs, null);
  const isolated = eloCeremonyPlan(isolatedBlock);
  assert.equal(isolated.totalMs, 3340 + 2600 + 220);

  // Pós-partida (modo bloco, mais curto): 2.360 ms + hold 2.000 ms.
  const post = eloBlockTiming(isolatedBlock, 'post-match');
  assert.equal(post.antMs, 150);
  assert.equal(post.launchMs, 180);
  assert.equal(post.cruiseMs, 560);
  assert.equal(post.spinEndMs, 890);
  assert.equal(post.decelMs, 1000);
  assert.equal(post.lockStartMs, 1890);
  assert.equal(post.hitStopMs, 90);
  assert.equal(post.lockEndMs, 2190);
  assert.equal(post.revealStartMs, 2060);
  assert.equal(post.moveMs, 2360);
  assert.equal(post.holdMs, 2000);
  assert.equal(post.blurEndMs, 1325);

  // Queda: hit-stop 110, bounce amortecido até 3.190, sem bounce negativo.
  const downBlock = { ...isolatedBlock, direction: 'down' };
  const down = eloBlockTiming(downBlock, 'isolated');
  assert.equal(down.hitStopMs, 110);
  assert.equal(down.lockStartMs, 2780);
  assert.equal(down.bounceBack, 0);
  assert.equal(down.lockEndMs, 3190);
  assert.equal(down.moveMs, 3340);
  assert.equal(down.holdMs, 2600);
  assert.equal(eloReelOvershoot(true, 'down', false, 'isolated'), 6);
  assert.equal(eloReelOvershoot(false, 'down', false, 'isolated'), 8);
  assert.equal(eloReelOvershoot(true, 'up', false, 'isolated'), 14);
  assert.equal(eloReelOvershoot(false, 'up', false, 'isolated'), 16);
  assert.equal(eloReelOvershoot(true, 'up', false, 'post-match'), 10);
  assert.equal(eloReelOvershoot(false, 'up', false, 'post-match'), 12);
  assert.equal(eloReelTranco(true, 'up', false, 'isolated'), 5);
  assert.equal(eloReelTranco(true, 'down', false, 'isolated'), 8);
  assert.equal(eloReelTranco(false, 'down', false, 'isolated'), 9);
  assert.equal(eloReelTranco(true, 'lenda', true, 'isolated'), 7);
  assert.equal(eloReelTranco(true, 'lenda', true, 'post-match'), 6);

  // LENDA: roleta até R=3.150 (isolado) / 2.200 (pós) + cartaz 1.600 ms.
  const lendaBlock = {
    ...isolatedBlock,
    fromKey: 'coroado',
    toKey: 'lenda',
    direction: 'lenda',
    inLegend: true,
    label: 'LENDA',
  };
  assert.equal(ELO_LENDA_POSTER_MS, 1600);
  const lendaTiming = eloBlockTiming(lendaBlock, 'isolated');
  assert.equal(lendaTiming.lenda, true);
  assert.equal(lendaTiming.steps, 11);
  assert.equal(lendaTiming.antMs, 180);
  assert.equal(lendaTiming.spinEndMs, 1330);
  assert.equal(lendaTiming.decelMs, 1400);
  assert.equal(lendaTiming.lockStartMs, 2730);
  assert.equal(lendaTiming.hitStopMs, ELO_LENDA_HITSTOP_MS);
  assert.equal(lendaTiming.hitStopEndMs, 2870);
  assert.equal(lendaTiming.lockMs, ELO_LENDA_LOCK_MS);
  assert.equal(lendaTiming.cutMs, ELO_LENDA_CUT_MS);
  assert.equal(lendaTiming.cutMs, 3150);
  assert.equal(lendaTiming.posterMs, 1600);
  assert.equal(lendaTiming.posterMetaStartMs, 3150 + 860);
  assert.equal(lendaTiming.moveMs, 3150 + 1600);
  assert.equal(lendaTiming.moveMs, 4750);
  assert.equal(lendaTiming.holdMs, ELO_LENDA_HOLD_MS);
  assert.equal(lendaTiming.blurEndMs, 1940);
  assert.equal(lendaTiming.bounceBack, -5);
  const lendaPlan = eloCeremonyPlan(lendaBlock);
  assert.equal(lendaPlan.totalMs, 4750 + 3200 + 220);
  const postLenda = eloBlockTiming(lendaBlock, 'post-match');
  assert.equal(postLenda.antMs, 150);
  assert.equal(postLenda.spinEndMs, 890);
  assert.equal(postLenda.decelMs, 950);
  assert.equal(postLenda.lockStartMs, 1840);
  assert.equal(postLenda.hitStopMs, 120);
  assert.equal(postLenda.cutMs, ELO_LENDA_POST_CUT_MS);
  assert.equal(postLenda.cutMs, 2200);
  assert.equal(postLenda.moveMs, 2200 + 1600);
  assert.equal(postLenda.moveMs, 3800);
  assert.equal(postLenda.holdMs, POST_MATCH_ELO_LENDA_HOLD_MS);
  assert.equal(postLenda.holdMs, 2800);
  assert.equal(postLenda.revealStartMs, 2200);
  assert.equal(postLenda.blurEndMs, 1304);

  // Veio da colocação: mesma roleta começando em INICIADO (sem entrada sem roleta).
  const fromPlacementBlock = { ...isolatedBlock, fromKey: null };
  const entryIsolated = eloBlockTiming(fromPlacementBlock, 'isolated');
  assert.equal(entryIsolated.fromPlacement, true);
  assert.equal(entryIsolated.startIndex, 4);
  assert.equal(entryIsolated.moveMs, 3340);
  assert.equal(entryIsolated.holdMs, 2600);
  assert.equal(entryIsolated.steps, eloReelSteps(null, 'campeao', 'isolated', false).K);
  const entryPost = eloBlockTiming(fromPlacementBlock, 'post-match');
  assert.equal(entryPost.startIndex, 4);
  assert.equal(entryPost.moveMs, 2360);
  assert.equal(entryPost.holdMs, POST_MATCH_ELO_HOLD_MS);
  const lendaFromPlacement = eloBlockTiming({ ...lendaBlock, fromKey: null }, 'isolated');
  assert.equal(lendaFromPlacement.startIndex, 4);
  assert.equal(lendaFromPlacement.moveMs, 4750);
});

test('Q-121.1: blur por ghosts (envelope de velocidade, opacidades e amostras da tira)', () => {
  assert.deepEqual(ELO_REEL_BLUR_LAGS, [12, 28, 48, 72]);
  assert.deepEqual(ELO_REEL_BLUR_LAGS_NORMAL, [14, 32, 54, 80]);
  assert.deepEqual(ELO_REEL_BLUR_OPACITY, [0.55, 0.4, 0.28, 0.18]);
  assert.equal(eloReelBlur(0, 10), 0);
  assert.ok(Math.abs(eloReelBlur(0.18 * 10, 10) - 0) < 1e-9);
  assert.ok(Math.abs(eloReelBlur(0.63 * 10, 10) - 1) < 1e-9);
  assert.equal(eloReelBlur(10, 10), 1);
  assert.equal(eloReelBlur(20, 10), 1);
  assert.equal(eloReelBlur(10, 0), 0);
  assert.equal(eloReelBlurOpacity(1, 1), 0.55);
  assert.equal(eloReelBlurOpacity(0.5, 2), 0.2);
  assert.equal(eloReelBlurOpacity(0.5, 4), 0.09);
  assert.equal(eloReelBlurOpacity(1, 9), 0);
  assert.equal(eloReelBlurOpacity(0, 1), 0);

  const block = {
    kind: 'elo',
    fromKey: 'competidor',
    toKey: 'campeao',
    fromLabel: 'COMPETIDOR I',
    toLabel: 'CAMPEÃO IV',
    op: 100,
    direction: 'up',
    inLegend: false,
    label: 'CAMPEÃO IV',
  };
  const timing = eloBlockTiming(block, 'isolated');
  const rowStep = eloReelRowStep(true);
  assert.equal(rowStep, 336);
  assert.equal(eloReelRowStep(false), 360);
  assert.equal(eloReelAntDip(true), 14);
  assert.equal(eloReelAntDip(false), 16);
  assert.deepEqual(eloReelBlurLags(true), [12, 28, 48, 72]);
  assert.deepEqual(eloReelBlurLags(false), [14, 32, 54, 80]);
  const overshoot = eloReelOvershoot(true, 'up', false, 'isolated');
  const K = timing.steps;
  const vmax = eloReelVmax(timing, rowStep, K, overshoot);
  assert.ok(vmax > 0);
  const blurSamples = eloReelBlurSamples(timing, rowStep, K, overshoot);
  const blurAt = (ms) => {
    const sample = blurSamples.find((item) => item.ms === ms);
    assert.ok(sample, `amostra de blur em ${ms} ms`);
    return sample.value;
  };
  // Antecipação sem blur; cruzeiro saturado; desaceleração zera antes da tranca.
  assert.equal(blurAt(0), 0);
  assert.equal(blurAt(timing.antMs), 0);
  assert.equal(blurAt(timing.antMs + timing.launchMs), 1);
  assert.equal(blurAt(timing.spinEndMs), 1);
  assert.equal(blurAt(timing.lockStartMs), 0);
  assert.equal(blurAt(timing.moveMs), 0);
  assert.ok(blurSamples.every((sample) => sample.ms >= 0 && sample.ms <= timing.moveMs));
  assert.ok(blurSamples.every((sample) => sample.value >= 0 && sample.value <= 1));
  // A ~43% da desaceleração o blur já chegou a zero (comportamento suave).
  assert.ok(timing.blurEndMs < timing.lockStartMs);
  assert.ok(timing.blurEndMs > timing.spinEndMs);

  const position = eloReelPositionSamples(timing, rowStep, K, overshoot);
  const at = (ms) => {
    const sample = position.find((item) => item.ms === ms);
    assert.ok(sample, `amostra de posição em ${ms} ms`);
    return sample.value;
  };
  const base = K * rowStep;
  // Antecipação recua contra o giro (−14 dp compacto).
  assert.equal(at(0), 0);
  assert.equal(at(timing.antMs), -14);
  // No fim da desaceleração e no hit-stop a tira está em K·rowStep + overshoot.
  assert.ok(Math.abs(at(timing.lockStartMs) - (base + overshoot)) < 1e-6);
  assert.ok(Math.abs(at(timing.hitStopEndMs) - (base + overshoot)) < 1e-6);
  // Bounce: passa por −4 dp e assenta no centro (K·rowStep) antes do hold.
  assert.ok(Math.abs(at(timing.hitStopEndMs + timing.bounce1Ms) - (base - 4)) < 1e-6);
  assert.equal(at(timing.lockEndMs), base);
  assert.equal(at(timing.moveMs), base);
  assert.ok(position.every((sample) => sample.ms >= 0 && sample.ms <= timing.moveMs));
  // A tira desce sempre: o mínimo acontece na antecipação e o máximo na tranca.
  const maxValue = Math.max(...position.map((sample) => sample.value));
  assert.ok(Math.abs(maxValue - (base + overshoot)) < 1e-6);
});

test('toque: acelera movimento, respeita guarda de 150 ms no hold e fecha o final', () => {
  assert.equal(CEREMONY_TOUCH_MS, 240);
  assert.equal(CEREMONY_TOUCH_GUARD_MS, 150);
  assert.equal(CEREMONY_EXIT_MS, 240);
  assert.equal(CEREMONY_ENTER_MS, 320);
  assert.equal(CEREMONY_BREATH_MS, 120);
  assert.equal(CEREMONY_FADE_MS, 220);
  assert.equal(CEREMONY_SKIP_FADE_MS, 180);
  assert.equal(CEREMONY_SKIP_HOLD_MS, 800);
  assert.equal(CEREMONY_REDUCED_HOLD_MS, 2400);
  assert.equal(ceremonyTouchDecision('move', 0), 'accelerate');
  assert.equal(ceremonyTouchDecision('transition', 0), 'accelerate');
  assert.equal(ceremonyTouchDecision('hold', 0), 'ignore');
  assert.equal(ceremonyTouchDecision('hold', 149), 'ignore');
  assert.equal(ceremonyTouchDecision('hold', 150), 'advance');
  assert.equal(ceremonyTouchDecision('hold', 900), 'advance');
  assert.equal(ceremonyTouchDecision('final', 0), 'close');
  assert.equal(ceremonyTouchDecision('skipped', 0), 'close');
  assert.equal(ceremonyTouchDecision('done', 0), 'ignore');
});

test('timeline: quadro por tempo, pulo e reduced motion', () => {
  const plan = ratingCeremonyPlan(
    rating({ op: 124, elo: 'COROADO', subdivision: 2, position: 12 }),
    rating({ op: 142, elo: 'COROADO', subdivision: 1, position: 9 }),
  );
  const start = ceremonyFrame(plan, 0);
  assert.equal(start.step, 'op');
  assert.equal(start.progress, 0);
  assert.equal(start.holding, false);
  const midMove = ceremonyFrame(plan, 600);
  assert.equal(midMove.step, 'op');
  assert.ok(midMove.progress > 0.49 && midMove.progress < 0.51);
  const holding = ceremonyFrame(plan, 1200 + 400);
  assert.equal(holding.step, 'op');
  assert.equal(holding.progress, 1);
  assert.equal(holding.holding, true);
  const eloStep = ceremonyFrame(plan, 3000 + 1200);
  assert.equal(eloStep.step, 'elo');
  assert.ok(eloStep.progress > 0.5 && eloStep.progress < 0.52);
  const finalStep = ceremonyFrame(plan, plan.totalMs - 100);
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

test('cena 5: linhas com foto e nome reais; Você usa nome real com fallback', () => {
  const entries = [1, 2, 4, 5].map((position) => ({
    position,
    userId: `u${position}`,
    name: `Jogador ${position}`,
    avatarUrl: `https://cdn/${position}.webp`,
  }));
  const rows = rankingSceneRows(
    entries,
    {
      position: 3,
      userId: 'me',
      name: 'Maria Silva',
      avatarUrl: 'https://cdn/me.webp',
    },
    'me',
    {
      direction: 'entered',
      from: null,
      to: 3,
      positionText: '#3',
      label: 'Entrou no ranking',
    },
  );
  assert.equal(rows.length, 5);
  const meRow = rows.find((row) => row.isMe);
  assert.ok(meRow);
  assert.equal(meRow.position, 3);
  assert.equal(meRow.name, 'Maria Silva');
  assert.equal(meRow.avatarUrl, 'https://cdn/me.webp');
  assert.equal(rows[2].isMe, true);
  assert.equal(rows[0].avatarUrl, 'https://cdn/1.webp');
  const camera = rankingCameraPath(rows, null, {
    direction: 'entered',
    from: null,
    to: 3,
    positionText: '#3',
    label: 'Entrou no ranking',
  });
  // Entrou: começa 2 linhas acima e estaciona no Você.
  assert.equal(camera.moves, 'down');
  assert.equal(camera.startIndex, Math.max(0, camera.endIndex - 2));
  assert.equal(camera.endIndex, 2);
  assert.equal(rows[camera.endIndex].isMe, true);

  // Sem nome do servidor, Você cai no fallback; sem foto, avatarUrl null.
  const fallbackRows = rankingSceneRows(entries, null, 'me', {
    direction: 'entered',
    from: null,
    to: 3,
    positionText: '#3',
    label: 'Entrou no ranking',
  });
  const fallbackMe = fallbackRows.find((row) => row.isMe);
  assert.equal(fallbackMe.name, 'Você');
  assert.equal(fallbackMe.avatarUrl, null);
  const blankName = rankingSceneRows([], { position: 1, userId: 'me', name: '   ' }, 'me', {
    direction: 'entered',
    from: null,
    to: 1,
    positionText: '#1',
    label: 'Entrou no ranking',
  });
  assert.equal(blankName[0].name, 'Você');
});

test('cena 5: câmera sobe ao subir, desce ao cair e estaciona em Você ao entrar/sair', () => {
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
  assert.equal(entered.endIndex, 8);
  assert.equal(entered.startIndex, 6);
  assert.equal(entered.moves, 'down');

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
  assert.equal(left.moves, 'down');
  assert.equal(left.startIndex, Math.max(0, left.endIndex - 2));
  assert.equal(leftRows[left.endIndex].isMe, true);
  assert.equal(leftRows[left.endIndex].position, null);

  // Tempos: entrada 250 + câmera 2.400 (+180/linha extra, teto 3.600) +
  // foco 1.100 (150 sobrepostos) + hold 2.800 + fade 240.
  assert.equal(RANKING_ENTER_MS, 250);
  assert.equal(RANKING_CAMERA_MS, 2400);
  assert.equal(RANKING_FOCUS_MS, 1100);
  assert.equal(RANKING_FINAL_HOLD_MS, 2800);
  assert.equal(RANKING_FADE_MS, 240);
  assert.equal(RANKING_REDUCED_HOLD_MS, 2000);
  assert.equal(rankingCameraMs(0), 2400);
  assert.equal(rankingCameraMs(3), 2400);
  assert.equal(rankingCameraMs(4), 2580);
  assert.equal(rankingCameraMs(10), RANKING_CAMERA_MAX_MS);
  const stages = rankingSceneStages(false, 2);
  assert.equal(stages.enterMs, 250);
  assert.equal(stages.cameraMs, 2400);
  assert.equal(stages.focusMs, 1100);
  assert.equal(stages.holdMs, 2800);
  assert.equal(stages.fadeMs, 240);
  assert.equal(stages.totalMs, 250 + 2400 + 950 + 2800 + 240);
  assert.equal(rankingSceneStages(false, 5).cameraMs, 2760);
  assert.equal(rankingSceneStages(false, 20).cameraMs, 3600);
  assert.deepEqual(rankingSceneStages(true, 5), {
    enterMs: 0,
    cameraMs: 0,
    focusMs: 0,
    holdMs: 0,
    fadeMs: 0,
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
  assert.equal(TICKET_ANIMATION_MS, 1800);
  assert.equal(TICKET_COUNT_DELAY_MS, 200);
  assert.equal(TICKET_COUNT_MS, 800);
  assert.equal(TICKET_DELTA_IN_MS, 300);
  assert.equal(TICKET_DELTA_OUT_MS, 1500);
  assert.equal(CASUAL_NO_OP_NOTICE, 'Partida casual — sem OP/elo');
});

test('fila de ingressos: colapsa líquido antes de começar, enfileira a próxima depois', () => {
  const spend = ticketMovement(12, 11);
  const spend2 = ticketMovement(11, 10);
  const gain = ticketMovement(10, 12);
  assert.ok(spend && spend2 && gain);
  // Antes de começar: duas mudanças viram um único movimento líquido.
  const first = pushBalanceEvent(
    [],
    { id: 1, movement: spend, createdAt: 1000 },
    mergeTicketMovements,
  );
  assert.equal(first.length, 1);
  assert.equal(first[0].movement.from, 12);
  assert.equal(first[0].movement.to, 11);
  const collapsed = pushBalanceEvent(
    first,
    { id: 2, movement: spend2, createdAt: 1100 },
    mergeTicketMovements,
  );
  assert.equal(collapsed.length, 1);
  assert.equal(collapsed[0].id, 2);
  assert.deepEqual(collapsed[0].movement, {
    direction: 'spend',
    from: 12,
    to: 10,
    delta: -2,
    label: '-2 ingressos',
  });
  // Líquido zero: a fila some (nunca anima delta zero).
  const cancelled = pushBalanceEvent(
    collapsed,
    { id: 3, movement: ticketMovement(10, 12), createdAt: 1200 },
    mergeTicketMovements,
  );
  assert.deepEqual(cancelled, []);
  // Começou a animar: a próxima fica enfileirada (no máximo a próxima).
  const started = startBalanceEvent(first, 1);
  assert.equal(started[0].started, true);
  const queued = pushBalanceEvent(
    started,
    { id: 2, movement: spend2, createdAt: 1300 },
    mergeTicketMovements,
  );
  assert.equal(queued.length, 2);
  assert.equal(queued[0].id, 1);
  assert.equal(queued[1].movement.from, 11);
  assert.equal(queued[1].movement.to, 10);
  const queuedAgain = pushBalanceEvent(
    queued,
    { id: 3, movement: gain, createdAt: 1400 },
    mergeTicketMovements,
  );
  assert.equal(queuedAgain.length, 2);
  assert.equal(queuedAgain[1].id, 3);
  assert.equal(queuedAgain[1].movement.from, 11);
  assert.equal(queuedAgain[1].movement.to, 12);
  // Remoção por id e por TTL.
  assert.equal(removeBalanceEvent(queuedAgain, 3).length, 1);
  assert.equal(removeBalanceEvent(queuedAgain, 1)[0].id, 3);
  assert.deepEqual(removeBalanceEvent(queuedAgain), []);
  assert.equal(BALANCE_EVENT_TTL_MS, 120_000);
  assert.equal(pruneBalanceEvents(queuedAgain, 1400 + 1000).length, 2);
  assert.equal(pruneBalanceEvents(queuedAgain, 1400 + BALANCE_EVENT_TTL_MS + 1).length, 0);
});

test('chave de lobby: gasta, ganha/devolvida e reservada sem inventar delta', () => {
  assert.equal(KEY_SPEND_MS, 2140);
  assert.equal(KEY_HELD_MS, 1500);
  assert.equal(KEY_GAIN_MS, 2000);
  // Primeira leitura nunca anima.
  assert.equal(keyMovement(null, 3), null);
  assert.equal(keyMovement(undefined, 3), null);
  assert.equal(keyMovement(3, null), null);
  assert.equal(keyMovement(Number.NaN, 3), null);
  // Delta zero não anima (sem held).
  assert.equal(keyMovement(3, 3), null);
  const spend = keyMovement(3, 2);
  assert.deepEqual(spend, {
    direction: 'spend',
    from: 3,
    to: 2,
    delta: -1,
    held: false,
    returned: false,
    label: '-1 chave',
    detail: null,
  });
  const gain = keyMovement(2, 3);
  assert.deepEqual(gain, {
    direction: 'gain',
    from: 2,
    to: 3,
    delta: 1,
    held: false,
    returned: false,
    label: '+1 chave',
    detail: null,
  });
  const returned = keyMovement(2, 3, { returned: true });
  assert.equal(returned.direction, 'gain');
  assert.equal(returned.returned, true);
  assert.equal(returned.label, '+1 chave');
  assert.equal(returned.detail, 'devolvida');
  // Reservada (held): gira sem contagem e sem delta, mesmo com saldo igual.
  const held = keyMovement(3, 3, { held: true });
  assert.deepEqual(held, {
    direction: 'held',
    from: 3,
    to: 3,
    delta: 0,
    held: true,
    returned: false,
    label: '1 chave em uso',
    detail: null,
  });
  assert.equal(keyMovement(3, 2, { held: true }).label, '1 chave em uso');
  assert.equal(keyMovementLabel(-2), '-2 chaves');
  assert.equal(keyMovementLabel(1), '+1 chave');
  // Fila de chaves colapsa líquido e preserva devolução.
  const first = pushBalanceEvent(
    [],
    { id: 1, movement: spend, createdAt: 1000 },
    mergeKeyMovements,
  );
  const collapsed = pushBalanceEvent(
    startBalanceEvent(first, 1),
    { id: 2, movement: returned, createdAt: 1200 },
    mergeKeyMovements,
  );
  assert.equal(collapsed.length, 2);
  assert.equal(collapsed[1].movement.direction, 'gain');
  assert.equal(collapsed[1].movement.returned, true);
  const unstarted = pushBalanceEvent(
    first,
    { id: 2, movement: returned, createdAt: 1200 },
    mergeKeyMovements,
  );
  // 3 → 2 → 3: líquido zero, sem animação.
  assert.deepEqual(unstarted, []);
});

test('saldo de chaves do servidor: balance/available/keys com fallback', () => {
  assert.equal(lobbyKeysBalanceOf(null), null);
  assert.equal(lobbyKeysBalanceOf(undefined), null);
  assert.equal(lobbyKeysBalanceOf({ balance: 2 }), 2);
  assert.equal(lobbyKeysBalanceOf({ available: 1 }), 1);
  assert.equal(lobbyKeysBalanceOf({ balance: 0, available: 4 }), 0);
  assert.equal(
    lobbyKeysBalanceOf({
      keys: [{ status: 'available' }, { status: 'consumed' }, { status: 'available' }],
    }),
    2,
  );
  assert.equal(lobbyKeysBalanceOf({}), null);
  assert.equal(lobbyKeysBalanceOf({ balance: Number.NaN }), null);
});

test('Q-119: direção do OP e do elo tem palavra redundante', () => {
  assert.equal(opDirectionWord('up'), 'SUBIU');
  assert.equal(opDirectionWord('down'), 'DESCEU');
  assert.equal(opDirectionWord('stay'), 'MANTEVE');
  assert.equal(eloDirectionWord('up'), 'SUBIU');
  assert.equal(eloDirectionWord('down'), 'DESCEU');
  assert.equal(eloDirectionWord('lenda'), 'SUBIU');
});

test('pós-partida: bloco de elo (COROADO III → II) faz hold 2000 ms e avança sem depender do filete do kicker', () => {
  const prev = rating({
    op: 10,
    elo: 'COROADO',
    subdivision: 3,
    position: 1,
    in_placement: false,
    in_legend: false,
  });
  const next = rating({
    op: 55,
    elo: 'COROADO',
    subdivision: 2,
    position: 2,
    in_placement: false,
    in_legend: false,
  });
  const plan = ratingCeremonyPlan(prev, next);
  assert.equal(plan.kind, 'post-match');
  assert.deepEqual(
    plan.blocks.map((block) => block.kind),
    ['op', 'elo', 'position'],
  );
  assert.deepEqual(
    plan.steps.map((step) => step.name),
    ['op', 'elo', 'position', 'final'],
  );
  const eloBlock = plan.blocks[1];
  assert.equal(eloBlock.fromKey, 'coroado');
  assert.equal(eloBlock.toKey, 'coroado');
  assert.equal(eloBlock.direction, 'up');
  assert.equal(eloBlock.label, 'COROADO II');
  // Bloco de elo no modo pós-partida (roleta): movimento 2.360 + hold 2.000.
  assert.equal(plan.steps[1].moveMs, 2360);
  assert.equal(plan.steps[1].holdMs, 2000);
  assert.equal(plan.steps[1].durationMs, 4360);
  // A posição só começa depois do movimento + hold do elo.
  assert.equal(plan.steps[2].startMs, 3000 + 2360 + 2000);
  assert.equal(plan.steps[2].startMs, 7360);
  // Só OP e Posição usam o `kickerLine` animável; Elo/Colocação/Resumo não.
  assert.equal(ceremonyBlockUsesKickerLine('op'), true);
  assert.equal(ceremonyBlockUsesKickerLine('position'), true);
  assert.equal(ceremonyBlockUsesKickerLine('elo'), false);
  assert.equal(ceremonyBlockUsesKickerLine('placement'), false);
  assert.equal(ceremonyBlockUsesKickerLine('final'), false);
  // Sequência de alvos da máquina de fases: OP → Elo (sem filete) → Posição → resumo.
  assert.deepEqual(ceremonyNextBlockTarget(plan, 0), {
    index: 1,
    kind: 'elo',
    isSummary: false,
    usesKickerLine: false,
  });
  assert.deepEqual(ceremonyNextBlockTarget(plan, 1), {
    index: 2,
    kind: 'position',
    isSummary: false,
    usesKickerLine: true,
  });
  assert.deepEqual(ceremonyNextBlockTarget(plan, 2), {
    index: 3,
    kind: 'final',
    isSummary: true,
    usesKickerLine: false,
  });
  // Clamp para índices fora do intervalo.
  assert.equal(ceremonyNextBlockTarget(plan, 99).isSummary, true);
  assert.equal(ceremonyNextBlockTarget(plan, -1).index, 0);
});

test('Q-119: cartaz MANCHETE da Lenda segue a geometria do storyboard', () => {
  const compact = lendaPosterLayout(360, 640);
  assert.equal(compact.compact, true);
  assert.equal(compact.emblemSize, 281);
  assert.equal(compact.mastheadTop, 112);
  assert.equal(compact.mastheadFontSize, 124);
  assert.equal(compact.mastheadLineHeight, 114);
  assert.equal(compact.mastheadTracking, -3);
  assert.equal(compact.sliceHeight, 38);
  assert.equal(compact.stripHeight, 40);
  assert.equal(compact.stripTop, 144);
  assert.equal(compact.emblemTop, 240);
  assert.equal(compact.emblemBottom, 521);
  assert.equal(compact.posterCenterY, 380.5);
  assert.equal(compact.metaTop, 535);

  const normal756 = lendaPosterLayout(360, 756);
  assert.equal(normal756.compact, false);
  assert.equal(normal756.emblemSize, 281);
  assert.equal(normal756.mastheadTop, 132);
  assert.equal(normal756.mastheadFontSize, 148);
  assert.equal(normal756.mastheadLineHeight, 136);
  assert.equal(normal756.mastheadTracking, -3.5);
  assert.equal(normal756.stripHeight, 48);
  assert.equal(normal756.stripTop, 132 + 63 - 24);
  assert.equal(normal756.emblemTop, 282);
  assert.equal(normal756.emblemBottom, 563);

  const s8 = lendaPosterLayout(390, 844);
  assert.equal(s8.emblemSize, 304);
  assert.equal(s8.mastheadTop, 148);
  assert.equal(s8.stripTop, 187);
  assert.equal(s8.emblemTop, 298);
  assert.equal(s8.emblemBottom, 602);
  assert.equal(s8.metaTop, 618);
});
