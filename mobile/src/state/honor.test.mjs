import assert from 'node:assert/strict';
import test from 'node:test';

import {
  HONOR_MAX,
  HONOR_WINDOW_HOURS,
  clearHonorRecord,
  honorRecordFor,
  honorRecordFromServer,
  honorSkipConfirmed,
  honorSubmissionConfirmed,
  honorWindowStatus,
  saveHonorRecord,
  toggleHonorSelection,
} from './honor.ts';

test('honra: janela de 48h só abre em partida finalizada', () => {
  const end = '2026-12-07T20:00:00Z';
  const base = { state: 'FINALIZED', scheduled_end_at: end };
  const at = Date.parse(end);
  assert.equal(honorWindowStatus(base, at), 'open');
  assert.equal(honorWindowStatus(base, at + HONOR_WINDOW_HOURS * 3_600_000), 'open');
  assert.equal(honorWindowStatus(base, at + HONOR_WINDOW_HOURS * 3_600_000 + 1), 'expired');
  assert.equal(honorWindowStatus({ ...base, state: 'CANCELLED' }, at), 'unavailable');
});

test('honra: seleção limita a 2, não inclui você e alterna', () => {
  assert.deepEqual(toggleHonorSelection([], 'u1', 'me'), ['u1']);
  assert.deepEqual(toggleHonorSelection(['u1'], 'u1', 'me'), []);
  assert.deepEqual(toggleHonorSelection(['u1', 'u2'], 'u3', 'me'), ['u1', 'u2']);
  assert.deepEqual(toggleHonorSelection([], 'me', 'me'), []);
  assert.equal(HONOR_MAX, 2);
});

test('honra: registro local guarda envio/pulo sem inventar contagem pública', () => {
  const sent = saveHonorRecord('m1', ['u1', 'u2', 'u3'], 'sent');
  assert.deepEqual(sent.playerIds, ['u1', 'u2']);
  assert.equal(honorRecordFor('m1')?.status, 'sent');
  saveHonorRecord('m2', [], 'skipped');
  assert.equal(honorRecordFor('m2')?.status, 'skipped');
  clearHonorRecord('m2');
  assert.equal(honorRecordFor('m2'), null);
});

test('honra: só confirma envio quando o servidor devolve exatamente a lista pedida', () => {
  const ok = {
    match_id: 'm1',
    submitted: true,
    skipped: false,
    my_honoree_ids: ['u1', 'u2'],
    window_open: true,
    window_closes_at: '2026-12-09T20:00:00Z',
  };
  assert.equal(honorSubmissionConfirmed(ok, ['u2', 'u1']), true);
  assert.equal(honorSubmissionConfirmed(ok, ['u1']), false);
  assert.equal(
    honorSubmissionConfirmed({ ...ok, skipped: true, my_honoree_ids: [] }, ['u1']),
    false,
  );
  assert.equal(honorSubmissionConfirmed({ ...ok, submitted: false }, ['u1']), false);
  assert.equal(honorSubmissionConfirmed(ok, []), false);
  assert.deepEqual(honorRecordFromServer(ok)?.playerIds, ['u1', 'u2']);
  assert.equal(honorRecordFromServer({ ...ok, submitted: false }), null);
});

test('honra: pulo só é confirmado quando o servidor registra submissão vazia pulada', () => {
  const skipped = {
    match_id: 'm1',
    submitted: true,
    skipped: true,
    my_honoree_ids: [],
    window_open: true,
    window_closes_at: '2026-12-09T20:00:00Z',
  };
  assert.equal(honorSkipConfirmed(skipped), true);
  assert.equal(honorSkipConfirmed({ ...skipped, skipped: false }), false);
  assert.equal(honorSkipConfirmed({ ...skipped, my_honoree_ids: ['u1'] }), false);
  assert.equal(honorRecordFromServer(skipped)?.status, 'skipped');
});
