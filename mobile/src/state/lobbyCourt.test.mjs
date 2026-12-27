import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canOpenLobbyPoll,
  chosenCourtFromLobbyCourt,
  courtCandidateCostLabel,
  courtCandidateDistanceLabel,
  courtCandidateScheduleLabel,
  lobbyCourtContextLabel,
  lobbyCourtCta,
  lobbyCourtHint,
  lobbyCourtPerSeatLabel,
  lobbyCourtStage,
  lobbyCourtStageBadge,
  lobbyCourtTimeRangeLabel,
  lobbyFormatLabel,
  myPollVote,
  pollCategoryVotes,
  pollCountdownLabel,
  pollOptionCostLabel,
  pollOptionLabel,
  pollOutcomeDetail,
  pollOutcomeTitle,
  pollStatusLabel,
  pollWhoDecidesVotes,
  whoDecidesLabel,
} from './lobbyCourt.ts';

const OPTIONS = [
  {
    code: 'PUBLIC',
    label: 'Pública — grátis',
    tickets_per_seat: 0,
    is_public: true,
    is_eligible: true,
  },
  {
    code: 'economica_dia',
    label: 'Econômica dia',
    tickets_per_seat: 5,
    is_public: false,
    is_eligible: true,
  },
];

const VOTE_OWNER = {
  user_id: 'owner-1',
  display_name: 'Dona',
  tag: '#AAAA',
  avatar_url: null,
  category: 'PUBLIC',
  who_decides: 'SYSTEM',
  voted_at: '2026-12-26T15:01:00Z',
};

const VOTE_MEMBER = {
  user_id: 'member-1',
  display_name: 'Membro',
  tag: '#BBBB',
  avatar_url: null,
  category: 'economica_dia',
  who_decides: 'USERS',
  voted_at: '2026-12-26T15:02:00Z',
};

function poll(overrides = {}) {
  return {
    id: 'poll-1',
    lobby_id: 'lobby-1',
    status: 'OPEN',
    opened_by: 'owner-1',
    opened_at: '2026-12-26T15:00:00Z',
    closes_at: '2026-12-26T15:10:00Z',
    duration_minutes: 10,
    options: OPTIONS,
    votes: [],
    viewer: {
      is_owner: true,
      can_vote: true,
      tickets_balance: 20,
      eligible_categories: { PUBLIC: true, economica_dia: true },
    },
    quorum: {
      eligible_participants: 2,
      category_eligible: 2,
      category_quorum: 1,
      who_decides_quorum: 1,
      category_votes: 0,
      who_decides_votes: 0,
      quorum_met: false,
    },
    result: null,
    ...overrides,
  };
}

function executed(decision, overrides = {}) {
  return poll({
    status: 'EXECUTED',
    result: {
      decision,
      category: decision === 'DECIDED' ? 'economica_dia' : null,
      who_decides: decision === 'DECIDED' ? 'USERS' : null,
      reason: decision === 'DECIDED' ? null : 'sem_decisao',
      executed_at: '2026-12-26T15:10:05Z',
      category_tally:
        decision === 'DECIDED'
          ? [
              { code: 'PUBLIC', votes: 0 },
              { code: 'economica_dia', votes: 2 },
            ]
          : [
              { code: 'PUBLIC', votes: 1 },
              { code: 'economica_dia', votes: 1 },
            ],
      who_decides_tally:
        decision === 'DECIDED'
          ? [
              { code: 'SYSTEM', votes: 0 },
              { code: 'USERS', votes: 2 },
            ]
          : [
              { code: 'SYSTEM', votes: 1 },
              { code: 'USERS', votes: 1 },
            ],
    },
    ...overrides,
  });
}

test('etapa da quadra deriva do estado canônico do servidor', () => {
  const base = { lobbyStatus: 'OPEN', poll: null, court: null };
  assert.equal(lobbyCourtStage(base), 'no_poll');
  assert.equal(lobbyCourtStage({ ...base, lobbyStatus: 'CANCELLED' }), 'cancelled');
  assert.equal(lobbyCourtStage({ ...base, poll: poll() }), 'poll_open');
  assert.equal(lobbyCourtStage({ ...base, poll: poll({ status: 'CLOSED' }) }), 'poll_closed');
  assert.equal(
    lobbyCourtStage({
      ...base,
      poll: executed('DECIDED', {
        result: { ...executed('DECIDED').result, who_decides: 'SYSTEM' },
      }),
    }),
    'choose_system',
  );
  assert.equal(lobbyCourtStage({ ...base, poll: executed('DECIDED') }), 'choose_users');
  assert.equal(lobbyCourtStage({ ...base, poll: executed('NO_QUORUM') }), 'poll_undecided');
  assert.equal(lobbyCourtStage({ ...base, poll: executed('NO_MAJORITY') }), 'poll_undecided');
  assert.equal(
    lobbyCourtStage({
      ...base,
      court: {
        lobby_id: 'lobby-1',
        status: 'CONFIRMED',
        poll_id: 'poll-1',
        category: 'PUBLIC',
        chooser: 'SYSTEM',
        selected_at: '2026-12-26T15:11:00Z',
        court: { space_id: 'space-1' },
        booking: null,
      },
    }),
    'confirmed',
  );
  assert.equal(
    lobbyCourtStage({
      ...base,
      court: {
        lobby_id: 'lobby-1',
        status: 'COURT_PENDING',
        poll_id: 'poll-1',
        category: 'economica_dia',
        chooser: 'USERS',
        selected_at: '2026-12-26T15:11:00Z',
        court: { space_id: 'space-1' },
        booking: { id: 'booking-1' },
      },
    }),
    'court_pending',
  );
  assert.equal(
    lobbyCourtStage({
      ...base,
      lobbyStatus: 'CANCELLED',
      poll: poll(),
    }),
    'cancelled',
  );
});

test('rótulos e custos da votação são em português e sem código cru', () => {
  assert.equal(pollStatusLabel('OPEN'), 'Votação aberta');
  assert.equal(pollStatusLabel('CLOSED'), 'Votação encerrada');
  assert.equal(pollStatusLabel('EXECUTED'), 'Votação apurada');
  assert.equal(pollStatusLabel('outro'), 'Votação');
  assert.equal(whoDecidesLabel('SYSTEM'), 'Sistema escolhe');
  assert.equal(whoDecidesLabel('USERS'), 'Participantes escolhem');
  assert.equal(whoDecidesLabel(null), 'A definir');
  assert.equal(pollOptionLabel(poll(), 'PUBLIC'), 'Pública — grátis');
  assert.equal(pollOptionLabel(poll(), 'economica_dia'), 'Econômica dia');
  assert.equal(pollOptionLabel(poll(), 'coberta'), 'coberta');
  assert.equal(pollOptionLabel(poll(), null), 'A definir');
  assert.equal(pollOptionCostLabel(OPTIONS[0]), 'Grátis · sem ingressos');
  assert.equal(pollOptionCostLabel(OPTIONS[1]), '5 ingressos por vaga');
});

test('votos e placar usam votos atuais ou o congelado após apurar', () => {
  const open = poll({ votes: [VOTE_OWNER, VOTE_MEMBER] });
  assert.deepEqual(pollCategoryVotes(open), { PUBLIC: 1, economica_dia: 1 });
  assert.deepEqual(pollWhoDecidesVotes(open), { SYSTEM: 1, USERS: 1 });
  assert.equal(myPollVote(open, 'member-1')?.category, 'economica_dia');
  assert.equal(myPollVote(open, 'outsider'), null);

  const decided = executed('DECIDED', { votes: [VOTE_OWNER] });
  assert.deepEqual(pollCategoryVotes(decided), { PUBLIC: 0, economica_dia: 2 });
  assert.deepEqual(pollWhoDecidesVotes(decided), { SYSTEM: 0, USERS: 2 });
});

test('texto do resultado distingue decisão, sem quórum e sem maioria', () => {
  const decided = executed('DECIDED');
  assert.equal(pollOutcomeTitle(decided), 'Categoria decidida');
  assert.equal(pollOutcomeDetail(decided), 'Econômica dia · Participantes escolhem');

  const noQuorum = executed('NO_QUORUM');
  assert.equal(pollOutcomeTitle(noQuorum), 'Sem quórum');
  assert.match(pollOutcomeDetail(noQuorum), /votos suficientes/);

  const noMajority = executed('NO_MAJORITY');
  assert.equal(pollOutcomeTitle(noMajority), 'Sem maioria');
  assert.match(pollOutcomeDetail(noMajority), /maioria/);

  assert.equal(pollOutcomeTitle(poll()), 'Votação encerrada');
  assert.equal(pollOutcomeDetail(poll()), '');
});

test('dono só abre ou reabre com 2+ participantes e rodada anterior sem decisão', () => {
  assert.equal(
    canOpenLobbyPoll({ isOwner: true, lobbyStatus: 'OPEN', participantCount: 2, poll: null }),
    true,
  );
  assert.equal(
    canOpenLobbyPoll({ isOwner: true, lobbyStatus: 'FULL', participantCount: 2, poll: null }),
    true,
  );
  assert.equal(
    canOpenLobbyPoll({ isOwner: false, lobbyStatus: 'OPEN', participantCount: 2, poll: null }),
    false,
  );
  assert.equal(
    canOpenLobbyPoll({ isOwner: true, lobbyStatus: 'OPEN', participantCount: 1, poll: null }),
    false,
  );
  assert.equal(
    canOpenLobbyPoll({
      isOwner: true,
      lobbyStatus: 'COURT_PENDING',
      participantCount: 2,
      poll: null,
    }),
    false,
  );
  assert.equal(
    canOpenLobbyPoll({ isOwner: true, lobbyStatus: 'OPEN', participantCount: 2, poll: poll() }),
    false,
  );
  assert.equal(
    canOpenLobbyPoll({
      isOwner: true,
      lobbyStatus: 'OPEN',
      participantCount: 2,
      poll: poll({ status: 'CLOSED' }),
    }),
    false,
  );
  assert.equal(
    canOpenLobbyPoll({
      isOwner: true,
      lobbyStatus: 'OPEN',
      participantCount: 2,
      poll: executed('NO_QUORUM'),
    }),
    true,
  );
  assert.equal(
    canOpenLobbyPoll({
      isOwner: true,
      lobbyStatus: 'OPEN',
      participantCount: 2,
      poll: executed('NO_MAJORITY'),
    }),
    true,
  );
  assert.equal(
    canOpenLobbyPoll({
      isOwner: true,
      lobbyStatus: 'OPEN',
      participantCount: 2,
      poll: executed('DECIDED'),
    }),
    false,
  );
});

test('CTA e dica do lobby acompanham a etapa e o papel', () => {
  assert.equal(lobbyCourtCta('no_poll', true, false), 'Abrir votação');
  assert.equal(lobbyCourtCta('no_poll', false, false), 'Aguardar o dono');
  assert.equal(lobbyCourtCta('poll_open', false, true), 'Confirmar voto');
  assert.equal(lobbyCourtCta('poll_open', false, false), 'Aguardar votação');
  assert.equal(lobbyCourtCta('poll_closed', false, false), 'Apurar votação');
  assert.equal(lobbyCourtCta('poll_undecided', true, false), 'Abrir nova votação');
  assert.equal(lobbyCourtCta('choose_system', true, true), 'Confirmar quadra');
  assert.equal(lobbyCourtCta('choose_system', false, true), 'Aguardar o dono');
  assert.equal(lobbyCourtCta('choose_users', false, true), 'Escolher');
  assert.equal(lobbyCourtCta('court_pending', true, true), 'Aguardando rateio');
  assert.equal(lobbyCourtCta('confirmed', false, true), 'Ver partida');
  assert.match(lobbyCourtHint('court_pending', true), /Aguardando rateio/);
  assert.match(lobbyCourtHint('court_pending', true), /pagamento em grupo/);
  assert.match(lobbyCourtHint('choose_users', true), /quadras disponíveis/);
  assert.match(lobbyCourtHint('no_poll', false), /dono/);
});

test('selo de estado do bloco é único por etapa', () => {
  assert.equal(lobbyCourtStageBadge('no_poll'), null);
  assert.deepEqual(lobbyCourtStageBadge('poll_open'), { label: 'Na votação', tone: 'lime' });
  assert.deepEqual(lobbyCourtStageBadge('poll_closed'), {
    label: 'Votação encerrada',
    tone: 'orange',
  });
  assert.deepEqual(lobbyCourtStageBadge('choose_users'), {
    label: 'Escolhendo quadra',
    tone: 'blue',
  });
  assert.deepEqual(lobbyCourtStageBadge('court_pending'), {
    label: 'Aguardando rateio',
    tone: 'orange',
  });
  assert.deepEqual(lobbyCourtStageBadge('confirmed'), {
    label: 'Quadra confirmada',
    tone: 'green',
  });
  assert.deepEqual(lobbyCourtStageBadge('cancelled'), {
    label: 'Lobby cancelado',
    tone: 'red',
  });
});

test('contexto, faixa de horário e contagem da votação', () => {
  const start = new Date(2026, 11, 25, 19, 30, 0);
  const end = new Date(2026, 11, 25, 21, 0, 0);
  assert.equal(
    lobbyCourtTimeRangeLabel(start.toISOString(), end.toISOString()),
    'Sex 25/12 19:30-21:00',
  );
  assert.equal(lobbyCourtTimeRangeLabel('inválido', end.toISOString()), null);
  assert.equal(lobbyFormatLabel('Futebol', 'Futebol 5x5'), 'Futebol 5x5');
  assert.equal(lobbyFormatLabel('Futebol', '5x5'), 'Futebol 5x5');
  assert.equal(
    lobbyCourtContextLabel({
      sportName: 'Futebol',
      formatName: 'Futebol 5x5',
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
    }),
    'Futebol 5x5 - Sex 25/12 19:30-21:00',
  );
  const closesAt = new Date(2026, 11, 25, 20, 0, 0).toISOString();
  const nowMs = new Date(2026, 11, 25, 19, 50, 48).toISOString();
  assert.equal(pollCountdownLabel(closesAt, new Date(nowMs).getTime()), '09:12');
  assert.equal(pollCountdownLabel(closesAt, new Date(closesAt).getTime()), '00:00');
  assert.equal(
    courtCandidateScheduleLabel({
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
    }),
    'Sex 25/12 19:30-21:00',
  );
  assert.equal(courtCandidateScheduleLabel({}), null);
});

test('quadra escolhida usa court_info e tem fallback seguro', () => {
  const candidate = {
    venue_id: 'venue-1',
    venue_name: 'Arena Sul',
    city: 'São Paulo',
    space_id: 'space-1',
    space_name: 'Quadra 2',
    is_public: false,
    price_cents: 10000,
    price_per_seat_cents: 5000,
    tickets_per_seat: 5,
    distance_km: 2.25,
  };
  const court = {
    lobby_id: 'lobby-1',
    status: 'COURT_PENDING',
    poll_id: 'poll-1',
    category: 'economica_dia',
    chooser: 'USERS',
    selected_at: '2026-12-26T15:11:00Z',
    court: candidate,
    booking: null,
  };
  const info = {
    venue_id: 'venue-1',
    space_id: 'space-1',
    venue_name: 'Arena Sul',
    space_name: 'Quadra 2',
    is_public: false,
    address_line: 'Rua A, 10',
    city: 'São Paulo',
    state: 'SP',
    postal_code: '01000-000',
    latitude: -23.55,
    longitude: -46.63,
    timezone: 'America/Sao_Paulo',
    price_cents: 10000,
    photos: [],
  };

  assert.equal(chosenCourtFromLobbyCourt(null), null);
  assert.equal(chosenCourtFromLobbyCourt({ ...court, court: null }), null);
  assert.deepEqual(chosenCourtFromLobbyCourt({ ...court, court_info: info }), info);

  const fallback = chosenCourtFromLobbyCourt(court);
  assert.equal(fallback?.venue_name, 'Arena Sul');
  assert.equal(fallback?.city, 'São Paulo');
  assert.equal(fallback?.address_line, null);
  assert.deepEqual(fallback?.photos, []);

  assert.match(lobbyCourtPerSeatLabel(court) ?? '', /R\$\s*50,00/);
  assert.match(lobbyCourtPerSeatLabel(court) ?? '', /5 ingressos por vaga/);
  assert.equal(
    lobbyCourtPerSeatLabel({ ...court, court: { ...candidate, is_public: true } }),
    null,
  );
  assert.equal(
    lobbyCourtPerSeatLabel({ ...court, booking: { ...court, tickets_per_seat: 7 } }),
    lobbyCourtPerSeatLabel(court),
  );
});

test('custo e distância dos candidatos são legíveis', () => {
  const privateCandidate = {
    venue_id: 'venue-1',
    venue_name: 'Arena Sul',
    city: 'São Paulo',
    space_id: 'space-1',
    space_name: 'Quadra 2',
    is_public: false,
    price_cents: 10000,
    price_per_seat_cents: 5000,
    tickets_per_seat: 5,
    distance_km: 2.25,
  };
  const publicCandidate = {
    ...privateCandidate,
    venue_name: 'Praça Central',
    space_name: 'Praça Central',
    is_public: true,
    price_cents: 0,
    price_per_seat_cents: 0,
    tickets_per_seat: null,
    distance_km: null,
  };
  assert.match(courtCandidateCostLabel(privateCandidate), /R\$\s*50,00 por jogador/);
  assert.match(courtCandidateCostLabel(privateCandidate), /5 ingressos por vaga/);
  assert.equal(courtCandidateCostLabel(publicCandidate), 'Grátis · sem ingressos');
  assert.equal(courtCandidateDistanceLabel(2.25), '2,3 km');
  assert.equal(courtCandidateDistanceLabel(null), null);
});
