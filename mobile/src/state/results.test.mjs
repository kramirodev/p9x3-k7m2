import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canConfirmCaptainNow,
  canContestResult,
  isResultOutcome,
  RESULT_OUTCOMES,
  resultOutcomeAt,
  resultOutcomeIndex,
  resultVoteRoute,
  shouldConfirmCaptain,
} from './results.ts';

const baseResult = {
  match_id: 'm1',
  state: 'RESULT_PENDING',
  round: 1,
  round_status: 'OPEN',
  opens_at: '2026-12-26T20:00:00Z',
  deadline: '2026-12-26T20:10:00Z',
  eligible_count: 10,
  quorum: 5,
  valid_votes: 0,
  can_vote: true,
  is_captain: false,
  can_confirm: false,
  my_confirmation: null,
  my_vote: null,
  aggregate_visible: false,
  aggregate: null,
  captain_confirmations_visible: false,
  final_result: null,
  dispute_id: null,
  review: null,
};

test('voto: rodada 1 aberta vai para o relato e rodada 2 aberta para a segunda votação', () => {
  assert.equal(resultVoteRoute(baseResult), 'report-result');
  assert.equal(
    resultVoteRoute({ ...baseResult, round: 2, my_vote: { outcome: 'TEAM_1' } }),
    'result-second-round',
  );
  assert.equal(resultVoteRoute({ ...baseResult, can_vote: false }), null);
  assert.equal(resultVoteRoute({ ...baseResult, round_status: 'CLOSED' }), null);
  assert.equal(resultVoteRoute(null), null);
});

test('voto: opções mapeiam Time A, Empate e Time B nos dois sentidos', () => {
  assert.deepEqual([0, 1, 2].map(resultOutcomeAt), RESULT_OUTCOMES);
  assert.equal(resultOutcomeIndex('TEAM_1'), 0);
  assert.equal(resultOutcomeIndex('DRAW'), 1);
  assert.equal(resultOutcomeIndex('TEAM_2'), 2);
  assert.equal(resultOutcomeIndex(null), 0);
  assert.equal(isResultOutcome('TEAM_1'), true);
  assert.equal(isResultOutcome('DRAW'), true);
  assert.equal(isResultOutcome('TEAM_3'), false);
  assert.equal(isResultOutcome(null), false);
});

test('contestação só aparece com disputa aberta e revisão pendente', () => {
  const disputed = {
    ...baseResult,
    state: 'DISPUTED',
    round_status: 'CLOSED',
    can_vote: false,
    dispute_id: 'd1',
    review: { pending: true, reason: 'DIVERGENCE' },
  };
  assert.equal(canContestResult(disputed), true);
  assert.equal(canContestResult(baseResult), false);
  assert.equal(canContestResult({ ...disputed, dispute_id: null }), false);
  assert.equal(canContestResult({ ...disputed, review: { pending: false, reason: 'x' } }), false);
  assert.equal(canContestResult({ ...disputed, state: 'FINALIZED' }), false);
});

test('capitão: confirmação só é enviada quando o servidor indica que falta', () => {
  const captain = {
    ...baseResult,
    is_captain: true,
    can_confirm: true,
  };
  assert.equal(shouldConfirmCaptain(captain, 1), true);
  assert.equal(shouldConfirmCaptain(captain, 2), false);
  assert.equal(shouldConfirmCaptain({ ...captain, is_captain: false }, 1), false);
  assert.equal(shouldConfirmCaptain({ ...captain, can_confirm: false }, 1), false);
  assert.equal(
    shouldConfirmCaptain(
      { ...captain, my_confirmation: { outcome: 'TEAM_1', submitted_at: 'x' } },
      1,
    ),
    false,
  );
  assert.equal(shouldConfirmCaptain(null, 1), false);
  assert.equal(
    canConfirmCaptainNow({ ...captain, my_vote: { outcome: 'TEAM_1', submitted_at: 'x' } }),
    true,
  );
  assert.equal(canConfirmCaptainNow(captain), false);
  assert.equal(canConfirmCaptainNow({ ...captain, can_confirm: false }), false);
});
