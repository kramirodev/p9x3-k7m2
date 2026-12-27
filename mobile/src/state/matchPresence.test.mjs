import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  isMatchPresenceConfirmed,
  matchCheckInDeadline,
  matchCheckInState,
  matchPhase,
  participantPresence,
  participantPresenceLabel,
} from './matchPresence.ts';

const AT = Date.parse('2026-12-28T20:00:00Z');
const ISO = (offsetMinutes) => new Date(AT + offsetMinutes * 60_000).toISOString();

function match(patch = {}) {
  return {
    state: 'READY',
    scheduled_start_at: ISO(60),
    scheduled_end_at: ISO(120),
    check_in_opens_at: ISO(-30),
    check_in_deadline: ISO(30),
    substitution_deadline: ISO(45),
    my_status: 'confirmed',
    ...patch,
  };
}

function participant(patch = {}) {
  return {
    user_id: 'u1',
    display_name: 'Ana',
    tag: null,
    team: 1,
    level: 'intermediate',
    status: 'confirmed',
    is_substitute: false,
    confirmed_at: ISO(-60),
    checked_in_at: null,
    ...patch,
  };
}

test('estado real da partida acompanha servidor e janela de check-in', () => {
  assert.equal(matchPhase(match({ state: 'PENDING_CONFIRMATION' }), AT), 'Agendada');
  assert.equal(matchPhase(match(), AT - 40 * 60_000), 'Agendada');
  assert.equal(matchPhase(match(), AT), 'Check-in aberto');
  assert.equal(matchPhase(match({ state: 'IN_PROGRESS' }), AT), 'Em andamento');
  assert.equal(matchPhase(match({ state: 'RESULT_PENDING' }), AT), 'Resultado');
  assert.equal(matchPhase(match({ state: 'DISPUTED' }), AT), 'Resultado');
  assert.equal(matchPhase(match({ state: 'FINALIZED' }), AT), 'Encerrada');
  assert.equal(matchPhase(match({ state: 'CANCELLED' }), AT), 'Encerrada');
  assert.equal(matchPhase(match({ state: 'VOIDED' }), AT), 'Encerrada');
  assert.equal(matchPhase(null, AT), 'Encerrada');
  assert.equal(matchPhase(match({ state: 'READY' }), AT + 60 * 60_000), 'Em andamento');
});

test('prazo e estado do check-in seguem o servidor e o status real do jogador', () => {
  assert.equal(matchCheckInDeadline(match()), ISO(30));
  assert.equal(matchCheckInDeadline(match(), true), ISO(45));

  assert.equal(matchCheckInState(match(), participant(), AT), 'available');
  assert.equal(
    matchCheckInState(match(), participant({ status: 'checked_in', checked_in_at: ISO(0) }), AT),
    'confirmed',
  );
  assert.equal(
    matchCheckInState(match({ my_status: 'checked_in' }), participant(), AT),
    'confirmed',
  );
  assert.equal(matchCheckInState(match(), participant(), AT - 40 * 60_000), 'not_open');
  assert.equal(matchCheckInState(match(), participant(), AT + 40 * 60_000), 'closed');
  assert.equal(matchCheckInState(match({ state: 'IN_PROGRESS' }), participant(), AT), 'closed');
  assert.equal(
    matchCheckInState(match({ state: 'PENDING_CONFIRMATION' }), participant(), AT),
    'unavailable',
  );
  assert.equal(matchCheckInState(match(), participant({ status: 'invited' }), AT), 'unavailable');
  // Substituto não tem a trava de abertura e usa o próprio prazo.
  assert.equal(
    matchCheckInState(
      match({ my_status: 'confirmed' }),
      participant({ is_substitute: true }),
      AT - 40 * 60_000,
    ),
    'available',
  );
  assert.equal(
    matchCheckInState(
      match({ check_in_deadline: ISO(30), substitution_deadline: ISO(45) }),
      participant({ is_substitute: true }),
      AT + 50 * 60_000,
    ),
    'closed',
  );
  assert.equal(isMatchPresenceConfirmed(null, null), false);
});

test('status de presença por jogador vira Presente/Pendente/Ausente', () => {
  assert.equal(participantPresence(participant({ status: 'checked_in' })), 'presente');
  assert.equal(participantPresence(participant({ checked_in_at: ISO(0) })), 'presente');
  assert.equal(participantPresence(participant({ status: 'no_show' })), 'ausente');
  assert.equal(participantPresence(participant({ status: 'declined' })), 'ausente');
  assert.equal(participantPresence(participant({ status: 'confirmed' })), 'pendente');
  assert.equal(participantPresence(null), 'ausente');
  assert.equal(participantPresenceLabel('presente'), 'Presente');
  assert.equal(participantPresenceLabel('pendente'), 'Pendente');
  assert.equal(participantPresenceLabel('ausente'), 'Ausente');
});

test('MatchDetail e check-in unificado usam o contrato novo sem fallback de partida', () => {
  const venues = readFileSync(new URL('../screens/venues.tsx', import.meta.url), 'utf8');
  const core = readFileSync(new URL('../screens/core.tsx', import.meta.url), 'utf8');
  const honor = readFileSync(new URL('../screens/honor.tsx', import.meta.url), 'utf8');

  for (const source of [venues, core, honor]) {
    assert.doesNotMatch(source, /matches\[0\]/);
  }
  assert.doesNotMatch(
    venues,
    /CheckinPre\b|\bcheckin-pre\b|CheckinFallback|checkin-fallback|CheckinDenied|checkin-denied/,
  );
  assert.doesNotMatch(
    venues,
    /Pré-check-in|Pre-check-in|Intenção de presença|Pedir confirmação|fallback do estabelecimento|15 min antes|function NoShow/,
  );
  assert.doesNotMatch(core, /\bcheckin-pre\b/);
  assert.match(venues, /title="Confirmar presença"/);
  assert.match(venues, /Confirmar no local/);
  assert.match(venues, /Não foi possível confirmar pelo GPS/);
  assert.match(venues, /Tentar GPS novamente/);
  assert.match(venues, /Abrir configurações/);
  assert.match(venues, /Confirmar na recepção da quadra/);
  assert.match(venues, /MatchNotFound/);
  assert.match(venues, /matchCheckInState\(match, myParticipant, now\)/);
  assert.match(venues, /<PlayerRow/);
  assert.match(venues, /Presença confirmada/);
  assert.match(honor, /MatchNotFound/);
  // A rota de partida não pode ser trocada por outra partida em check-in,
  // disputa, voto ou revisão: os estados usam MatchNotFound.
  assert.match(
    readFileSync(new URL('../ui/MatchNotFound.tsx', import.meta.url), 'utf8'),
    /Partida não encontrada/,
  );
});
