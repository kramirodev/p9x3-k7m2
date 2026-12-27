import assert from 'node:assert/strict';
import test from 'node:test';

import {
  LOBBY_DURATION_MINUTES,
  LOBBY_ENTRY_OPTIONS,
  lobbyCreateCtaLabel,
  lobbyCreateSummary,
  lobbyDateLabel,
  lobbyEntryCostLabel,
  lobbyEntryLocked,
  lobbyFormatSummary,
  lobbyProfileLevelLabel,
  lobbyScheduleLabel,
  lobbyScheduleRange,
} from './lobbyCreate.ts';

test('linha do formato e nível do perfil são legíveis', () => {
  assert.equal(
    lobbyFormatSummary({ team_size: 5, total_participants: 10 }),
    '5x5 - até 10 jogadores',
  );
  assert.equal(
    lobbyFormatSummary({ team_size: 3, total_participants: 6 }),
    '3x3 - até 6 jogadores',
  );
  assert.equal(lobbyProfileLevelLabel('intermediate'), 'Do meu perfil (Intermediário)');
  assert.equal(lobbyProfileLevelLabel('beginner'), 'Do meu perfil (Iniciante)');
  assert.equal(lobbyProfileLevelLabel(null), 'Do meu perfil');
  assert.equal(lobbyProfileLevelLabel('desconhecido'), 'Do meu perfil');
});

test('duração do lobby é fixa em 60 minutos', () => {
  assert.equal(LOBBY_DURATION_MINUTES, 60);
});

test('horário ao vivo arredonda para cima e calcula o término com 60 minutos', () => {
  assert.deepEqual(lobbyScheduleRange('19:30'), { start: '19:30', end: '20:30' });
  assert.equal(lobbyScheduleLabel('19:31'), 'Começa 20:00 - termina 21:00');
  assert.equal(lobbyScheduleLabel('23:30'), 'Começa 23:30 - termina 00:30');
  assert.equal(lobbyScheduleLabel('99:99'), null);
});

test('resumo segue o formato pedido e não repete o esporte', () => {
  assert.equal(lobbyDateLabel('2026-12-25'), 'Sex 25/12');
  assert.equal(lobbyDateLabel('2026-12-27'), 'Dom 27/12');
  assert.equal(
    lobbyCreateSummary({
      sportName: 'Futebol',
      formatName: 'Futebol 5x5',
      dateKey: '2026-12-25',
      time: '19:30',
      entry: 'invited',
    }),
    'Futebol 5x5 - Sex 25/12 - 19:30-20:30 - Só convidados',
  );
  assert.equal(
    lobbyCreateSummary({
      sportName: 'Futebol',
      formatName: 'Futebol 5x5',
      dateKey: '2026-12-25',
      time: '19:30',
      entry: 'direct',
    }),
    'Futebol 5x5 - Sex 25/12 - 19:30-20:30 - Entrar direto',
  );
  assert.equal(
    lobbyCreateSummary({
      sportName: 'Vôlei',
      formatName: '6x6',
      dateKey: '2026-12-25',
      time: '19:30',
      entry: 'approval',
    }),
    'Vôlei 6x6 - Sex 25/12 - 19:30-20:30 - Aprovar pedidos',
  );
});

test('quem pode entrar mostra custo único, bloqueio e selo do Passe', () => {
  const invited = LOBBY_ENTRY_OPTIONS.find((option) => option.id === 'invited');
  const direct = LOBBY_ENTRY_OPTIONS.find((option) => option.id === 'direct');
  assert.ok(invited);
  assert.ok(direct);
  assert.equal(lobbyEntryCostLabel(invited, false), 'Grátis');
  assert.equal(lobbyEntryCostLabel(direct, false), '1 chave');
  assert.equal(lobbyEntryCostLabel(direct, true), 'Incluído no Passe');
  assert.equal(lobbyEntryLocked(invited, true), false);
  assert.equal(lobbyEntryLocked(direct, true), true);
  assert.equal(lobbyEntryLocked(direct, false), false);
});

test('CTA só cita a chave quando ela será consumida', () => {
  assert.equal(lobbyCreateCtaLabel('invited', false), 'Criar lobby');
  assert.equal(lobbyCreateCtaLabel('invited', true), 'Criar lobby');
  assert.equal(lobbyCreateCtaLabel('direct', false), 'Criar lobby - usar 1 chave');
  assert.equal(lobbyCreateCtaLabel('approval', false), 'Criar lobby - usar 1 chave');
  assert.equal(lobbyCreateCtaLabel('direct', true), 'Criar lobby');
  assert.equal(lobbyCreateCtaLabel('approval', true), 'Criar lobby');
});
