import assert from 'node:assert/strict';
import test from 'node:test';

import {
  LOBBY_ENTRY_OPTIONS,
  lobbyCreateCtaLabel,
  lobbyCreateSummary,
  lobbyDateLabel,
  lobbyEffectiveDurationMinutes,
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

test('duração usa chip, Outro ou padrão do formato e recusa valores inválidos', () => {
  assert.equal(
    lobbyEffectiveDurationMinutes({ choice: null, customMinutes: '', formatDefaultMinutes: 60 }),
    60,
  );
  assert.equal(
    lobbyEffectiveDurationMinutes({ choice: 90, customMinutes: '', formatDefaultMinutes: 60 }),
    90,
  );
  assert.equal(
    lobbyEffectiveDurationMinutes({
      choice: 'custom',
      customMinutes: '75',
      formatDefaultMinutes: 60,
    }),
    75,
  );
  assert.equal(
    lobbyEffectiveDurationMinutes({
      choice: 'custom',
      customMinutes: '',
      formatDefaultMinutes: 60,
    }),
    null,
  );
  assert.equal(
    lobbyEffectiveDurationMinutes({
      choice: 'custom',
      customMinutes: '241',
      formatDefaultMinutes: 60,
    }),
    null,
  );
  assert.equal(
    lobbyEffectiveDurationMinutes({ choice: 0, customMinutes: '', formatDefaultMinutes: 60 }),
    null,
  );
});

test('horário ao vivo arredonda para cima e calcula o término', () => {
  assert.deepEqual(lobbyScheduleRange('19:30', 90), { start: '19:30', end: '21:00' });
  assert.equal(lobbyScheduleLabel('19:31', 60), 'Começa 20:00 - termina 21:00');
  assert.equal(lobbyScheduleLabel('23:30', 90), 'Começa 23:30 - termina 01:00');
  assert.equal(lobbyScheduleLabel('99:99', 60), null);
  assert.equal(lobbyScheduleLabel('19:30', null), null);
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
      durationMinutes: 90,
      entry: 'invited',
    }),
    'Futebol 5x5 - Sex 25/12 - 19:30-21:00 - Só convidados',
  );
  assert.equal(
    lobbyCreateSummary({
      sportName: 'Futebol',
      formatName: 'Futebol 5x5',
      dateKey: '2026-12-25',
      time: '19:30',
      durationMinutes: 90,
      entry: 'direct',
    }),
    'Futebol 5x5 - Sex 25/12 - 19:30-21:00 - Entrar direto',
  );
  assert.equal(
    lobbyCreateSummary({
      sportName: 'Vôlei',
      formatName: '6x6',
      dateKey: '2026-12-25',
      time: '19:30',
      durationMinutes: 60,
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
