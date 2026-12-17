import assert from 'node:assert/strict';
import test from 'node:test';

import { MATCH_TABS, matchParticipantCountLabel, matchTabFor, matchesForTab } from './matchList.ts';

const NOW = new Date('2026-12-17T21:00:00.000Z').getTime();
const FUTURE = '2026-12-17T21:37:00.000Z';
const PAST = '2026-12-17T20:30:00.000Z';

const match = (state, scheduled = FUTURE, id = `${state}-${scheduled}`) => ({
  id,
  state,
  scheduled_start_at: scheduled,
});

test('PENDING_CONFIRMATION fica só em Em andamento, mesmo com horário futuro', () => {
  const pending = match('PENDING_CONFIRMATION');
  assert.equal(matchTabFor(pending, NOW), 'Em andamento');
  for (const tab of MATCH_TABS) {
    assert.equal(matchesForTab([pending], tab, NOW).length, tab === 'Em andamento' ? 1 : 0);
  }
});

test('READY futuro fica em Próximas e READY vencido fica em Em andamento', () => {
  assert.equal(matchTabFor(match('READY', FUTURE), NOW), 'Próximas');
  assert.equal(matchTabFor(match('READY', PAST), NOW), 'Em andamento');
});

test('IN_PROGRESS, RESULT_PENDING e DISPUTED ficam em Em andamento', () => {
  assert.equal(matchTabFor(match('IN_PROGRESS', PAST), NOW), 'Em andamento');
  assert.equal(matchTabFor(match('RESULT_PENDING', PAST), NOW), 'Em andamento');
  assert.equal(matchTabFor(match('DISPUTED', PAST), NOW), 'Em andamento');
});

test('FINALIZED, CANCELLED, EXPIRED e VOIDED ficam em Histórico mesmo com horário futuro', () => {
  for (const state of ['FINALIZED', 'CANCELLED', 'EXPIRED', 'VOIDED']) {
    assert.equal(matchTabFor(match(state, FUTURE), NOW), 'Histórico');
    assert.equal(matchTabFor(match(state, PAST), NOW), 'Histórico');
  }
});

test('cada partida aparece em exatamente uma aba, sem duplicação', () => {
  const matches = [
    match('PENDING_CONFIRMATION', FUTURE, 'a'),
    match('READY', FUTURE, 'b'),
    match('READY', PAST, 'c'),
    match('IN_PROGRESS', PAST, 'd'),
    match('RESULT_PENDING', PAST, 'e'),
    match('DISPUTED', PAST, 'f'),
    match('FINALIZED', PAST, 'g'),
    match('CANCELLED', FUTURE, 'h'),
    match('EXPIRED', PAST, 'i'),
    match('VOIDED', PAST, 'j'),
  ];
  const idsPerTab = MATCH_TABS.map((tab) => matchesForTab(matches, tab, NOW).map((m) => m.id));
  const all = idsPerTab.flat();
  assert.equal(all.length, matches.length);
  assert.equal(new Set(all).size, matches.length);
  assert.deepEqual(idsPerTab[0], ['b']);
  assert.deepEqual(idsPerTab[1], ['a', 'c', 'd', 'e', 'f']);
  assert.deepEqual(idsPerTab[2], ['g', 'h', 'i', 'j']);
});

test('contagem de jogadores não inventa zero quando a lista omite participantes', () => {
  assert.equal(matchParticipantCountLabel(null), '—');
  assert.equal(matchParticipantCountLabel(undefined), '—');
  assert.equal(matchParticipantCountLabel([]), '0 jogadores');
  assert.equal(matchParticipantCountLabel([{}]), '1 jogador');
  assert.equal(matchParticipantCountLabel([{}, {}, {}]), '3 jogadores');
});
