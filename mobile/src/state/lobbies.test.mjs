import assert from 'node:assert/strict';
import test from 'node:test';

import { readFileSync } from 'node:fs';
import {
  DEFAULT_LOBBY_FILTERS,
  activeOwnedLobbyId,
  discoverableLobby,
  forgetLobbyForUser,
  lobbyAcceptsInvites,
  lobbyActiveFilterCount,
  lobbyEnded,
  lobbyCourtLabel,
  lobbyCreateFailure,
  lobbyErrorCopy,
  lobbyFilterParams,
  lobbyMatchesTime,
  lobbyModesForFilter,
  lobbyModeLabel,
  lobbyRequestStatusLabel,
  lobbySpotsLabel,
  lobbyStatusLabel,
  lobbyTimeParams,
  mergeLobbies,
  profileWindowRanges,
  rememberLobbyForUser,
  rememberedLobbiesForUser,
  todayKeyInZone,
  zonedWallClockToInstant,
} from './lobbies.ts';
import {
  LOBBY_CHAT_MESSAGE_MAX,
  insertLobbyChatRow,
  lobbyChatErrorCopy,
  lobbyChatMessageFromEvent,
  lobbyChatReportResultOpen,
  lobbyChatResultAction,
  lobbyChatRowsFromMessages,
  lobbyChatSenderName,
  lobbyChatTrimmedBody,
  markLobbyChatSendFailed,
  markLobbyChatSendRetrying,
  mergeLobbyChatRows,
  reconcileLobbyChatSend,
} from './lobbyChat.ts';

const NOW = new Date('2026-12-08T12:00:00.000Z');

function lobby(overrides = {}) {
  return {
    id: 'lobby-1',
    type: 'closed',
    court_type: 'PUBLIC',
    payment_split: 'OWNER_100',
    status: 'OPEN',
    queue_join_mode: 'AUTO',
    level: 'intermediate',
    scheduled_start_at: '2026-12-08T18:00:00.000Z',
    scheduled_end_at: '2026-12-08T19:00:00.000Z',
    duration_minutes: 60,
    min_players: 2,
    max_players: 10,
    participant_count: 4,
    spots_left: 6,
    tickets_required_min: null,
    sport: { id: 'sport-1', slug: 'futebol', name: 'Futebol' },
    format: {
      id: 'format-1',
      slug: 'futebol-5',
      name: '5x5',
      team_size: 5,
      total_participants: 10,
    },
    owner: { user_id: 'owner-1', display_name: 'Ana', tag: '#AB12', avatar_url: null },
    ...overrides,
  };
}

test('lobby cancelado/encerrado não conta como ativo para o dono (Q-194)', () => {
  const now = new Date('2026-12-08T12:00:00.000Z').getTime();
  const base = {
    id: 'lobby-1',
    status: 'OPEN',
    scheduled_end_at: '2026-12-08T19:00:00.000Z',
    owner: { user_id: 'owner-1' },
  };
  assert.equal(activeOwnedLobbyId(base, 'owner-1', now), 'lobby-1');
  // Cancelado no servidor: some o bloqueio e o "Ver lobby ativo".
  assert.equal(activeOwnedLobbyId({ ...base, status: 'CANCELLED' }, 'owner-1', now), null);
  // Já terminou: mesma regra do servidor.
  assert.equal(
    activeOwnedLobbyId({ ...base, scheduled_end_at: '2026-12-08T11:59:00.000Z' }, 'owner-1', now),
    null,
  );
  // Lobby de outra pessoa nunca bloqueia a criação.
  assert.equal(activeOwnedLobbyId(base, 'outro', now), null);
  assert.equal(lobbyEnded({ status: 'CANCELLED' }, now), true);
  assert.equal(
    lobbyEnded({ status: 'OPEN', scheduled_end_at: '2026-12-08T19:00:00.000Z' }, now),
    false,
  );

  assert.equal(lobbyAcceptsInvites('OPEN'), true);
  assert.equal(lobbyAcceptsInvites('FULL'), true);
  assert.equal(lobbyAcceptsInvites('CANCELLED'), false);
  assert.equal(lobbyAcceptsInvites('CONFIRMED'), false);

  // Regressão: "Criar lobby" relê o detalhe canônico ao voltar ao foco; a tela
  // do lobby encerrado esconde convites/ações de lobby aberto.
  const core = readFileSync(new URL('../screens/core.tsx', import.meta.url), 'utf8');
  assert.match(core, /useScreenFocus\('lobby-create', \(\) => \{/);
  assert.match(core, /activeOwnedLobbyId\(detail, session\.userId, Date\.now\(\)\)/);
  assert.match(core, /api\.closedLobbies\.get\(session\.accessToken, activeLobbyId\)/);
  const lobbies = readFileSync(new URL('../screens/lobbies.tsx', import.meta.url), 'utf8');
  assert.match(lobbies, /const lobbyAccepts = lobbyAcceptsInvites\(detail\.status\)/);
  assert.match(lobbies, /lobbyAccepts &&\s*\(isOwner \|\| isMember\)/);
  assert.match(lobbies, /!lobbyEnded\(lobby\)/);
});

test('filtros usam só parâmetros que o servidor aceita', () => {
  assert.deepEqual(lobbyFilterParams(DEFAULT_LOBBY_FILTERS, NOW), {});
  assert.deepEqual(
    lobbyFilterParams(
      {
        sportId: 'sport-1',
        time: { mode: 'custom', date: '2026-12-08', start: '18:00', end: '22:00' },
        courtType: 'PRIVATE',
        level: 'beginner',
        mode: 'AUTO',
      },
      NOW,
    ),
    {
      sport_id: 'sport-1',
      court_type: 'PRIVATE',
      level: 'beginner',
      // 18:00–22:00 em America/Sao_Paulo (UTC-3).
      starts_after: '2026-12-08T21:00:00.000Z',
      starts_before: '2026-12-09T01:00:00.000Z',
    },
  );
});

test('janela própria não inventa limite quando está desligada ou incompleta', () => {
  assert.deepEqual(lobbyTimeParams({ mode: 'off' }, NOW), {});
  assert.deepEqual(
    lobbyTimeParams({ mode: 'custom', date: '2026-12-08', start: '18:00', end: '' }, NOW),
    {},
  );
  assert.deepEqual(
    lobbyTimeParams({ mode: 'custom', date: '2026-12-99', start: '18:00', end: '22:00' }, NOW),
    {},
  );
});

test('janela própria que vira o dia termina no dia seguinte', () => {
  assert.deepEqual(
    lobbyTimeParams({ mode: 'custom', date: '2026-12-08', start: '22:00', end: '02:00' }, NOW),
    {
      // 22:00 do dia 8 até 02:00 do dia 9, no fuso de São Paulo.
      starts_after: '2026-12-09T01:00:00.000Z',
      starts_before: '2026-12-09T05:00:00.000Z',
    },
  );
});

test('horário do perfil usa o envelope das janelas da semana', () => {
  const availability = [
    {
      weekday: 2,
      start_time: '18:00:00',
      end_time: '22:00:00',
      timezone: 'America/Sao_Paulo',
    },
  ];
  const ranges = profileWindowRanges(availability, NOW);
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].after.toISOString(), '2026-12-08T21:00:00.000Z');
  assert.equal(ranges[0].before.toISOString(), '2026-12-09T01:00:00.000Z');
  assert.deepEqual(lobbyTimeParams({ mode: 'profile' }, NOW, availability), {
    starts_after: '2026-12-08T21:00:00.000Z',
    starts_before: '2026-12-09T01:00:00.000Z',
  });

  const twoDays = [
    ...availability,
    {
      weekday: 4,
      start_time: '07:00:00',
      end_time: '09:00:00',
      timezone: 'America/Sao_Paulo',
    },
  ];
  assert.deepEqual(lobbyTimeParams({ mode: 'profile' }, NOW, twoDays), {
    starts_after: '2026-12-08T21:00:00.000Z',
    starts_before: '2026-12-10T12:00:00.000Z',
  });
});

test('horário do perfil sem janelas não vira consulta com data inventada', () => {
  assert.deepEqual(lobbyTimeParams({ mode: 'profile' }, NOW, []), {});
  assert.deepEqual(profileWindowRanges([], NOW), []);
});

test('lobby fora das janelas do perfil não passa na conferência local', () => {
  const availability = [
    {
      weekday: 2,
      start_time: '18:00:00',
      end_time: '22:00:00',
      timezone: 'America/Sao_Paulo',
    },
  ];
  assert.equal(
    lobbyMatchesTime({ mode: 'profile' }, '2026-12-08T23:00:00.000Z', availability, NOW),
    true,
  );
  assert.equal(
    lobbyMatchesTime({ mode: 'profile' }, '2026-12-09T02:00:00.000Z', availability, NOW),
    false,
  );
  assert.equal(
    lobbyMatchesTime(
      { mode: 'custom', date: '2026-12-08', start: '18:00', end: '22:00' },
      '2026-12-09T02:00:00.000Z',
      availability,
      NOW,
    ),
    true,
  );
  assert.equal(lobbyMatchesTime({ mode: 'off' }, 'sem-data', [], NOW), true);
});

test('dia local respeita a virada de data do fuso', () => {
  assert.equal(
    todayKeyInZone('America/Sao_Paulo', new Date('2026-12-09T02:00:00.000Z')),
    '2026-12-08',
  );
  assert.equal(
    todayKeyInZone('America/Sao_Paulo', new Date('2026-12-09T03:00:00.000Z')),
    '2026-12-09',
  );
});

test('conversão de relógio local acerta o horário de verão', () => {
  assert.equal(
    zonedWallClockToInstant('2026-03-08', '01:30', 'America/New_York').toISOString(),
    '2026-03-08T06:30:00.000Z',
  );
  assert.equal(
    zonedWallClockToInstant('2026-03-08', '03:30', 'America/New_York').toISOString(),
    '2026-03-08T07:30:00.000Z',
  );
  assert.equal(zonedWallClockToInstant('2026-12-99', '18:00'), null);
});

test('contador de filtros só conta o que está válido', () => {
  assert.equal(lobbyActiveFilterCount(DEFAULT_LOBBY_FILTERS), 0);
  assert.equal(
    lobbyActiveFilterCount({
      sportId: 'sport-1',
      time: { mode: 'custom', date: '2026-12-08', start: '18:00', end: '' },
      courtType: 'PRIVATE',
      level: 'any',
      mode: 'all',
    }),
    2,
  );
  assert.equal(
    lobbyActiveFilterCount({
      sportId: 'sport-1',
      time: { mode: 'profile' },
      courtType: 'PRIVATE',
      level: 'beginner',
      mode: 'AUTO',
    }),
    5,
  );
});

test('modo "todos" consulta as duas listas; modo específico consulta uma', () => {
  assert.deepEqual(lobbyModesForFilter('all'), ['AUTO', 'APPROVAL']);
  assert.deepEqual(lobbyModesForFilter('AUTO'), ['AUTO']);
  assert.deepEqual(lobbyModesForFilter('APPROVAL'), ['APPROVAL']);
});

test('só AUTO/APPROVAL abertos com vaga são descobríveis', () => {
  assert.equal(discoverableLobby(lobby()), true);
  assert.equal(discoverableLobby(lobby({ queue_join_mode: 'CLOSED' })), false);
  assert.equal(discoverableLobby(lobby({ status: 'FULL' })), false);
  assert.equal(discoverableLobby(lobby({ spots_left: 0 })), false);
});

test('rótulos de modo, status, quadra e pedido são pt-BR', () => {
  assert.equal(lobbyModeLabel('AUTO'), 'Entrar direto');
  assert.equal(lobbyModeLabel('APPROVAL'), 'Pedir entrada');
  assert.equal(lobbyModeLabel('CLOSED'), 'Só convidados');
  assert.equal(lobbyModeLabel('outro'), 'Lobby');
  assert.equal(lobbyStatusLabel('OPEN'), 'Aberto');
  assert.equal(lobbyStatusLabel('FULL'), 'Cheio');
  assert.equal(lobbyStatusLabel('CONFIRMED'), 'Confirmado');
  assert.equal(lobbyStatusLabel('COURT_PENDING'), 'Aguardando rateio');
  assert.equal(lobbyStatusLabel('CANCELLED'), 'Cancelado');
  assert.equal(lobbyCourtLabel('PUBLIC'), 'Quadra pública');
  assert.equal(lobbyCourtLabel('PRIVATE'), 'Quadra privada');
  assert.equal(lobbyRequestStatusLabel('PENDING'), 'Pedido pendente');
  assert.equal(lobbyRequestStatusLabel('DECLINED'), 'Pedido recusado');
  assert.equal(lobbySpotsLabel(lobby({ spots_left: 1 })), '1 vaga');
  assert.equal(lobbySpotsLabel(lobby({ spots_left: 0 })), 'Sem vagas');
});

test('mergeLobbies deduplica e ordena pelo início', () => {
  const merged = mergeLobbies([
    [lobby({ id: 'b', scheduled_start_at: '2026-12-08T20:00:00.000Z' })],
    [
      lobby({ id: 'a', scheduled_start_at: '2026-12-08T18:00:00.000Z' }),
      lobby({ id: 'b', scheduled_start_at: '2026-12-08T20:00:00.000Z' }),
    ],
  ]);
  assert.deepEqual(
    merged.map((item) => item.id),
    ['a', 'b'],
  );
});

test('erros de lobby viram texto curto sem código cru', () => {
  assert.match(lobbyErrorCopy('lobby_key_required'), /Chave de Lobby/);
  assert.match(lobbyErrorCopy('active_lobby_exists'), /já tem um lobby ativo/);
  assert.match(lobbyErrorCopy('lobby_full'), /encheu/);
  assert.match(lobbyErrorCopy('approval_required'), /aprova pedidos/);
  assert.match(lobbyErrorCopy('already_joined'), /já está/);
  assert.match(lobbyErrorCopy('insufficient_tickets'), /ingressos/);
  assert.match(lobbyErrorCopy('poll_needs_participants'), /2 participantes/);
  assert.match(lobbyErrorCopy('poll_window_open'), /ainda está aberta/);
  assert.match(lobbyErrorCopy('court_space_unavailable'), /não está mais disponível/);
  assert.match(lobbyErrorCopy('court_already_selected'), /já foi escolhida/);
  assert.match(lobbyErrorCopy('poll_without_category'), /sem uma categoria/);
  assert.match(lobbyErrorCopy('poll_not_eligible'), /entrou depois da abertura/);
  assert.equal(lobbyErrorCopy('codigo_novo'), 'Não foi possível agora. Tente de novo.');
  assert.doesNotMatch(lobbyErrorCopy('codigo_novo'), /codigo_novo/);
});

test('criar lobby distingue indisponível, rede, validação e conflito', () => {
  const unavailable = lobbyCreateFailure('', 404);
  assert.equal(unavailable.kind, 'unavailable');
  assert.equal(unavailable.retry, false);
  assert.match(unavailable.message, /não está disponível nesta versão/i);

  const offline = lobbyCreateFailure('network_unavailable', 0);
  assert.equal(offline.kind, 'network');
  assert.equal(offline.retry, true);
  assert.match(offline.message, /conexão/i);

  const validation = lobbyCreateFailure('invalid_start_time', 400);
  assert.equal(validation.kind, 'validation');
  assert.equal(validation.retry, true);
  assert.match(validation.message, /horário futuro/);
  assert.doesNotMatch(validation.message, /slot|30 min/);

  const key = lobbyCreateFailure('lobby_key_required', 409);
  assert.equal(key.kind, 'conflict');
  assert.equal(key.retry, false);
  assert.equal(key.cta, 'keys');
  assert.match(key.message, /Chave de Lobby/);

  const active = lobbyCreateFailure('active_lobby_exists', 409);
  assert.equal(active.cta, 'lobbies');
  assert.match(active.message, /já tem um lobby ativo/);

  const unknown = lobbyCreateFailure('codigo_novo', 418);
  assert.equal(unknown.kind, 'unknown');
  assert.equal(unknown.retry, true);
  assert.doesNotMatch(unknown.message, /codigo_novo/);
  assert.match(unknown.message, /criar o lobby/i);
});

test('status 404 vira indisponível mesmo sem código conhecido', () => {
  assert.equal(lobbyCreateFailure('request_failed', 404).kind, 'unavailable');
  assert.equal(lobbyCreateFailure('request_failed', 405).kind, 'unavailable');
  assert.equal(lobbyCreateFailure('request_failed', 501).kind, 'unavailable');
  assert.equal(lobbyCreateFailure('request_failed', 422).kind, 'validation');
  assert.equal(lobbyCreateFailure('request_failed', 500).kind, 'network');
});

test('memória de lobbies é por conta e não duplica ids', () => {
  rememberLobbyForUser('user-a', 'lobby-1');
  rememberLobbyForUser('user-a', 'lobby-1');
  rememberLobbyForUser('user-a', 'lobby-2');
  rememberLobbyForUser('user-b', 'lobby-3');
  assert.deepEqual(rememberedLobbiesForUser('user-a'), ['lobby-1', 'lobby-2']);
  assert.deepEqual(rememberedLobbiesForUser('user-b'), ['lobby-3']);
  forgetLobbyForUser('user-a', 'lobby-1');
  assert.deepEqual(rememberedLobbiesForUser('user-a'), ['lobby-2']);
  assert.deepEqual(rememberedLobbiesForUser('user-c'), []);
});

test('resultado do lobby só aparece depois que a partida é encerrada', () => {
  for (const state of [
    'PENDING_CONFIRMATION',
    'READY',
    'IN_PROGRESS',
    'CANCELLED',
    'EXPIRED',
    'VOIDED',
    null,
    undefined,
    '',
  ]) {
    assert.equal(lobbyChatResultAction(state), null);
    assert.equal(lobbyChatReportResultOpen(state), false);
  }
  for (const state of ['RESULT_PENDING', 'DISPUTED', 'FINALIZED']) {
    assert.deepEqual(lobbyChatResultAction(state), {
      label: 'Ver resultado',
      target: 'result-review',
    });
  }
  assert.equal(lobbyChatReportResultOpen('RESULT_PENDING'), true);
  assert.equal(lobbyChatReportResultOpen('DISPUTED'), false);
  assert.equal(lobbyChatReportResultOpen('FINALIZED'), false);
});

test('mensagem do lobby aceita só texto não vazio até 2.000 caracteres', () => {
  assert.equal(lobbyChatTrimmedBody('  boa jogada  '), 'boa jogada');
  assert.equal(lobbyChatTrimmedBody('   '), null);
  assert.equal(lobbyChatTrimmedBody(''), null);
  const limit = 'a'.repeat(LOBBY_CHAT_MESSAGE_MAX);
  assert.equal(lobbyChatTrimmedBody(` ${limit} `), limit);
  assert.equal(lobbyChatTrimmedBody('a'.repeat(LOBBY_CHAT_MESSAGE_MAX + 1)), null);
});

function chatMessage(overrides = {}) {
  return {
    id: 'msg-1',
    lobby_id: 'lobby-1',
    sender_id: 'user-a',
    body: 'Boa',
    created_at: '2026-12-17T18:00:00.000Z',
    ...overrides,
  };
}

test('linhas do chat do lobby ordenam por data e id', () => {
  const rows = lobbyChatRowsFromMessages([
    chatMessage({ id: 'b', created_at: '2026-12-17T18:01:00.000Z' }),
    chatMessage({ id: 'a', created_at: '2026-12-17T18:00:00.000Z' }),
    chatMessage({ id: 'c', created_at: 'invalida' }),
  ]);
  assert.deepEqual(
    rows.map((row) => row.key),
    ['c', 'a', 'b'],
  );
  assert.equal(rows[1].status, 'sent');
  assert.equal(rows[1].serverId, 'a');
});

test('merge não duplica mensagem confirmada nem rebaixa para enviando', () => {
  const confirmed = lobbyChatRowsFromMessages([chatMessage({ id: 'msg-1' })]);
  const local = {
    key: 'local-1',
    serverId: null,
    senderId: 'me',
    body: 'oi',
    createdAt: '2026-12-17T18:00:01.000Z',
    status: 'sending',
  };
  const withLocal = insertLobbyChatRow(confirmed, local);
  assert.equal(withLocal.length, 2);
  const merged = mergeLobbyChatRows(withLocal, [
    { ...local, key: 'msg-1', body: 'antiga', status: 'failed' },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((row) => row.key === 'msg-1')?.body, 'Boa');
  assert.equal(merged.find((row) => row.key === 'msg-1')?.status, 'sent');
});

test('envio otimista reconcilia pelo id do servidor e mantém a chave de idempotência', () => {
  const local = {
    key: 'local-1',
    serverId: null,
    senderId: 'me',
    body: 'oi',
    createdAt: '2026-12-17T18:00:00.000Z',
    status: 'sending',
    idempotencyKey: 'idem-1',
  };
  const saved = chatMessage({ id: 'server-1', sender_id: 'me', body: 'oi' });
  // O WS pode entregar a confirmação antes do POST: o merge deduplica pelo id.
  const withWs = mergeLobbyChatRows([local], lobbyChatRowsFromMessages([saved]));
  assert.equal(withWs.length, 2);
  const reconciled = reconcileLobbyChatSend(withWs, local.key, saved);
  assert.equal(reconciled.length, 1);
  assert.equal(reconciled[0].key, 'server-1');
  assert.equal(reconciled[0].status, 'sent');

  const failed = markLobbyChatSendFailed(reconciled, 'server-1', 'Sem conexão');
  assert.equal(failed[0].status, 'failed');
  const retrying = markLobbyChatSendRetrying(failed, 'server-1');
  assert.equal(retrying[0].status, 'sending');
  assert.equal(retrying[0].errorText, undefined);
});

test('evento do WS só é aceito com o formato do contrato', () => {
  const message = lobbyChatMessageFromEvent({
    id: 'msg-1',
    lobby_id: 'lobby-1',
    sender_id: 'user-a',
    body: 'Boa',
    created_at: '2026-12-17T18:00:00.000Z',
  });
  assert.equal(message?.id, 'msg-1');
  assert.equal(lobbyChatMessageFromEvent({ id: 'msg-1' }), null);
  assert.equal(lobbyChatMessageFromEvent(null), null);
});

test('erro do chat vira copy curta sem vazar código', () => {
  assert.equal(lobbyChatErrorCopy('rate_limited'), 'Muitas mensagens em pouco tempo. Aguarde.');
  assert.equal(lobbyChatErrorCopy('chat_closed'), 'O chat deste lobby foi encerrado.');
  assert.match(lobbyChatErrorCopy('codigo_desconhecido'), /Tente de novo/);
  assert.doesNotMatch(lobbyChatErrorCopy('codigo_desconhecido'), /codigo_desconhecido/);
});

test('REST do lobby preenche nome e avatar públicos do remetente', () => {
  const rows = lobbyChatRowsFromMessages([
    chatMessage({
      id: 'msg-1',
      display_name: 'ANA SOUZA',
      sender_avatar_url: '/api/v1/users/user-a/avatar/content',
    }),
    chatMessage({ id: 'msg-2', sender_id: 'user-b' }),
  ]);
  const withProfile = rows.find((row) => row.key === 'msg-1');
  assert.equal(withProfile?.senderDisplayName, 'ANA SOUZA');
  assert.equal(withProfile?.senderAvatarUrl, '/api/v1/users/user-a/avatar/content');
  const withoutProfile = rows.find((row) => row.key === 'msg-2');
  assert.equal(withoutProfile?.senderDisplayName, null);
  assert.equal(withoutProfile?.senderAvatarUrl, null);
});

test('evento WS do lobby aceita nome/avatar e mantém compatível o formato antigo', () => {
  const rich = lobbyChatMessageFromEvent({
    id: 'msg-2',
    lobby_id: 'lobby-1',
    sender_id: 'user-b',
    display_name: 'BRUNO LIMA',
    sender_avatar_url: '/api/v1/users/user-b/avatar/content',
    body: 'Boa',
    created_at: '2026-12-17T18:00:00.000Z',
  });
  assert.equal(rich?.display_name, 'BRUNO LIMA');
  assert.equal(rich?.sender_avatar_url, '/api/v1/users/user-b/avatar/content');

  const legacy = lobbyChatMessageFromEvent({
    id: 'msg-3',
    lobby_id: 'lobby-1',
    sender_id: 'user-c',
    body: 'Oi',
    created_at: '2026-12-17T18:00:01.000Z',
  });
  assert.equal(legacy?.id, 'msg-3');
  assert.equal(legacy?.display_name, null);
  assert.equal(legacy?.sender_avatar_url, null);
});

test('merge preserva nome/avatar já resolvidos quando o evento vem sem eles', () => {
  const resolved = lobbyChatRowsFromMessages([
    chatMessage({
      id: 'msg-1',
      display_name: 'ANA SOUZA',
      sender_avatar_url: '/api/v1/users/user-a/avatar/content',
    }),
  ]);
  const fromLegacyEvent = lobbyChatRowsFromMessages([chatMessage({ id: 'msg-1', body: 'Boa' })]);
  const merged = mergeLobbyChatRows(resolved, fromLegacyEvent);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].senderDisplayName, 'ANA SOUZA');
  assert.equal(merged[0].senderAvatarUrl, '/api/v1/users/user-a/avatar/content');

  // Um payload mais novo com nome/avatar atualizados sobrescreve o anterior.
  const updated = lobbyChatRowsFromMessages([
    chatMessage({
      id: 'msg-1',
      display_name: 'ANA PEREIRA',
      sender_avatar_url: '/api/v1/users/user-a/avatar/content?v=2',
    }),
  ]);
  const mergedUpdate = mergeLobbyChatRows(merged, updated);
  assert.equal(mergedUpdate[0].senderDisplayName, 'ANA PEREIRA');
  assert.equal(mergedUpdate[0].senderAvatarUrl, '/api/v1/users/user-a/avatar/content?v=2');
});

test('reconciliação do envio preserva nome/avatar devolvidos pelo servidor', () => {
  const local = {
    key: 'local-1',
    serverId: null,
    senderId: 'user-a',
    body: 'oi',
    createdAt: '2026-12-17T18:00:00.000Z',
    status: 'sending',
    idempotencyKey: 'idem-1',
  };
  const saved = chatMessage({
    id: 'server-1',
    sender_id: 'user-a',
    display_name: 'ANA SOUZA',
    sender_avatar_url: '/api/v1/users/user-a/avatar/content',
  });
  const reconciled = reconcileLobbyChatSend([local], local.key, saved);
  assert.equal(reconciled.length, 1);
  assert.equal(reconciled[0].senderDisplayName, 'ANA SOUZA');
  assert.equal(reconciled[0].senderAvatarUrl, '/api/v1/users/user-a/avatar/content');

  // Sem os campos públicos no POST, o row fica nulo e cai no fallback.
  const anonymous = reconcileLobbyChatSend(
    [local],
    local.key,
    chatMessage({ id: 'server-2', sender_id: 'user-b' }),
  );
  assert.equal(anonymous[0].senderDisplayName, null);
  assert.equal(anonymous[0].senderAvatarUrl, null);
});

test('nome na bolha: Você para si, nome público quando houver e Jogador como fallback', () => {
  assert.equal(lobbyChatSenderName({ senderDisplayName: 'ANA SOUZA' }, true), 'Você');
  assert.equal(lobbyChatSenderName({ senderDisplayName: 'ANA SOUZA' }, false), 'ANA SOUZA');
  assert.equal(lobbyChatSenderName({ senderDisplayName: '  ' }, false), 'Jogador');
  assert.equal(lobbyChatSenderName({ senderDisplayName: '' }, false), 'Jogador');
  assert.equal(lobbyChatSenderName({ senderDisplayName: null }, false), 'Jogador');
  assert.equal(lobbyChatSenderName({}, false), 'Jogador');
});
