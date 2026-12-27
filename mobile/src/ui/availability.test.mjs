import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AVAILABILITY_COPY,
  AVAILABILITY_TIME_ZONE,
  appendWindows,
  availabilityFailureMessage,
  availabilityProblem,
  clockInput,
  conflictingWeekdays,
  expandWindow,
  formatAvailabilityGroup,
  formatAvailabilitySummary,
  formatWeekdayList,
  formatWindowLabel,
  groupAvailabilityWindows,
  normalizeApiTime,
  overlapMessage,
  parseClockSeconds,
  planAddWindow,
  planReplaceWindows,
  removeWindowAt,
  removeWindowsAt,
  toggleWeekday,
  windowsOverlap,
} from './availability.ts';

const window = (weekday, start, end, timezone = AVAILABILITY_TIME_ZONE) => ({
  weekday,
  start_time: start,
  end_time: end,
  timezone,
});

test('normaliza horário do formulário para o formato da API', () => {
  assert.equal(normalizeApiTime('9'), '09:00:00');
  assert.equal(normalizeApiTime('9:5'), '09:05:00');
  assert.equal(normalizeApiTime('19:00'), '19:00:00');
  assert.equal(normalizeApiTime('17:00:00'), '17:00:00');
  assert.equal(normalizeApiTime('1900'), null);
  assert.equal(normalizeApiTime('24:00'), null);
  assert.equal(normalizeApiTime('12:60'), null);
  assert.equal(normalizeApiTime(''), null);
  assert.equal(parseClockSeconds('00:00'), 0);
  assert.equal(parseClockSeconds('23:59'), 23 * 3600 + 59 * 60);
});

test('expande a mesma janela para vários dias, sem duplicatas e em ordem', () => {
  const windows = expandWindow([5, 1, 5, 9], '17:00', '19:00');
  assert.deepEqual(windows, [window(1, '17:00:00', '19:00:00'), window(5, '17:00:00', '19:00:00')]);
  assert.deepEqual(expandWindow([], '17:00', '19:00'), []);
  assert.deepEqual(expandWindow([1], '25:00', '19:00'), []);
});

test('alterna dias da multi-seleção mantendo a ordem da semana', () => {
  assert.deepEqual(toggleWeekday([2], 4), [2, 4]);
  assert.deepEqual(toggleWeekday([4, 2], 2), [4]);
  assert.deepEqual(toggleWeekday([3], 3), []);
  assert.deepEqual(toggleWeekday([2], 8), [2]);
});

test('formata listas de dias e rótulos de janela', () => {
  assert.equal(formatWeekdayList([3, 1, 3]), 'Seg, Qua');
  assert.equal(formatWeekdayList([]), '');
  assert.equal(formatWindowLabel(window(1, '17:00:00', '19:00:00')), '17:00–19:00');
  assert.equal(formatWindowLabel(window(1, '00:00:00', '23:59:00')), '00:00–23:59');
});

test('adjacência não é sobreposição; sobreposição parcial, contida e idêntica são', () => {
  assert.equal(windowsOverlap(window(1, '17:00', '19:00'), window(1, '19:00', '21:00')), false);
  assert.equal(windowsOverlap(window(1, '17:00', '19:00'), window(2, '17:00', '19:00')), false);
  assert.equal(windowsOverlap(window(1, '17:00', '19:00'), window(1, '18:00', '20:00')), true);
  assert.equal(windowsOverlap(window(1, '17:00', '19:00'), window(1, '00:00', '23:59')), true);
  assert.equal(windowsOverlap(window(1, '00:00', '23:59'), window(1, '17:00', '19:00')), true);
  assert.equal(windowsOverlap(window(1, '17:00', '19:00'), window(1, '17:00', '19:00')), true);
});

test('mensagem de conflito nomeia um ou vários dias', () => {
  assert.equal(overlapMessage([1]), 'Seg já tem um horário que se sobrepõe.');
  assert.equal(overlapMessage([1, 3]), 'Seg e Qua já têm horários que se sobrepõem.');
  assert.equal(overlapMessage([3, 1, 5]), 'Seg, Qua e Sex já têm horários que se sobrepõem.');
  assert.equal(overlapMessage([]), AVAILABILITY_COPY.overlap);
});

test('adiciona a mesma janela em vários dias de uma vez', () => {
  const plan = planAddWindow([], { days: [2, 3, 4], start: '19:00', end: '21:00' });
  assert.equal(plan.ok, true);
  if (plan.ok) {
    assert.deepEqual(plan.windows, [
      window(2, '19:00:00', '21:00:00'),
      window(3, '19:00:00', '21:00:00'),
      window(4, '19:00:00', '21:00:00'),
    ]);
  }
  const existing = [window(1, '17:00', '19:00')];
  const next = planAddWindow(existing, { days: [1, 2], start: '9', end: '10:30' });
  assert.equal(next.ok, true);
  if (next.ok) {
    assert.deepEqual(next.windows, [
      window(1, '09:00:00', '10:30:00'),
      window(2, '09:00:00', '10:30:00'),
    ]);
  }
  assert.deepEqual(appendWindows(existing, next.ok ? next.windows : []).length, 3);
});

test('adicionar bloqueia sobreposição em qualquer dia selecionado sem adicionar nada', () => {
  const existing = [window(1, '17:00', '19:00'), window(3, '00:00', '23:59')];
  const partial = planAddWindow(existing, { days: [1, 2], start: '18:00', end: '20:00' });
  assert.deepEqual(partial, {
    ok: false,
    error: 'Seg já tem um horário que se sobrepõe.',
  });
  const multiple = planAddWindow(existing, { days: [1, 2, 3], start: '17:00', end: '19:00' });
  assert.deepEqual(multiple, {
    ok: false,
    error: 'Seg e Qua já têm horários que se sobrepõem.',
  });
  const contained = planAddWindow(existing, { days: [3], start: '00:00', end: '23:59' });
  assert.deepEqual(contained, {
    ok: false,
    error: 'Qua já tem um horário que se sobrepõe.',
  });
  const touching = planAddWindow(existing, { days: [1], start: '19:00', end: '21:00' });
  assert.equal(touching.ok, true);
});

test('adicionar valida dia, formato, ordem e limite', () => {
  assert.deepEqual(planAddWindow([], { days: [], start: '17:00', end: '19:00' }), {
    ok: false,
    error: AVAILABILITY_COPY.noDay,
  });
  assert.deepEqual(planAddWindow([], { days: [1], start: '1900', end: '19:00' }), {
    ok: false,
    error: AVAILABILITY_COPY.format,
  });
  assert.deepEqual(planAddWindow([], { days: [1], start: '19:00', end: '19:00' }), {
    ok: false,
    error: AVAILABILITY_COPY.order,
  });
  assert.deepEqual(planAddWindow([], { days: [1], start: '20:00', end: '19:00' }), {
    ok: false,
    error: AVAILABILITY_COPY.order,
  });
  const full = Array.from({ length: 50 }, (_, index) =>
    window(1 + Math.floor(index / 2), '00:00', '01:00'),
  );
  const limited = planAddWindow(full, { days: [2, 3], start: '02:00', end: '03:00' });
  assert.deepEqual(limited, { ok: false, error: AVAILABILITY_COPY.limit });
});

test('estado da print: janelas sobrepostas no mesmo dia são detectadas', () => {
  const print = [
    window(1, '17:00:00', '19:00:00'),
    window(1, '00:00:00', '23:59:00'),
    window(2, '00:00:00', '23:59:00'),
  ];
  assert.equal(availabilityProblem(print), AVAILABILITY_COPY.overlap);
  assert.equal(availabilityProblem(removeWindowAt(print, 0)), null);
  assert.equal(availabilityProblem(removeWindowAt(print, 1)), null);
  assert.equal(availabilityProblem([]), null);
});

test('validação da lista inteira cobre janela inválida, ordem e limite', () => {
  assert.equal(
    availabilityProblem([window(1, '17:00', '19:00'), window(1, '19:00', '21:00')]),
    null,
  );
  assert.equal(
    availabilityProblem([window(1, '17:00', '19:00'), window(2, '00:00', '23:59')]),
    null,
  );
  assert.equal(availabilityProblem([window(1, '19:00', '19:00')]), AVAILABILITY_COPY.order);
  assert.equal(availabilityProblem([window(8, '10:00', '11:00')]), AVAILABILITY_COPY.invalidWindow);
  assert.equal(availabilityProblem([window(1, '99:00', '11:00')]), AVAILABILITY_COPY.invalidWindow);
  const full = Array.from({ length: 51 }, () => window(1, '00:00', '00:30'));
  assert.equal(availabilityProblem(full), AVAILABILITY_COPY.limit);
});

test('remove janela pelo índice sem mutar a lista', () => {
  const original = [window(1, '17:00', '19:00'), window(2, '10:00', '12:00')];
  const removed = removeWindowAt(original, 0);
  assert.deepEqual(removed, [window(2, '10:00', '12:00')]);
  assert.equal(original.length, 2);
  assert.deepEqual(removeWindowAt([window(1, '10:00', '11:00')], 0), []);
  assert.deepEqual(removeWindowAt(original, 5), original);
  assert.deepEqual(conflictingWeekdays(original, [window(2, '11:00', '13:00')]), [2]);
});

test('mapeia invalid_availability do servidor para mensagem clara', () => {
  assert.equal(
    availabilityFailureMessage({ code: 'invalid_availability', status: 400 }),
    AVAILABILITY_COPY.server,
  );
  assert.equal(availabilityFailureMessage({ code: 'network_unavailable' }), null);
  assert.equal(availabilityFailureMessage(new Error('x')), null);
  assert.equal(availabilityFailureMessage(null), null);
});

test('agrupa a mesma faixa em uma linha única com os dias em ordem', () => {
  const windows = [
    window(4, '19:00:00', '21:00:00'),
    window(1, '19:00:00', '21:00:00'),
    window(2, '19:00:00', '21:00:00'),
    window(3, '19:00:00', '21:00:00'),
    window(6, '08:00:00', '10:00:00'),
  ];
  const groups = groupAvailabilityWindows(windows);
  assert.equal(groups.length, 2);
  assert.equal(formatAvailabilityGroup(groups[0]), '08:00–10:00 · Sáb');
  assert.deepEqual(groups[1].days, [1, 2, 3, 4]);
  assert.deepEqual(groups[1].indices, [0, 1, 2, 3]);
  assert.equal(formatAvailabilityGroup(groups[1]), '19:00–21:00 · Seg, Ter, Qua, Qui');
  assert.equal(
    formatAvailabilitySummary(windows),
    '08:00–10:00 · Sáb; 19:00–21:00 · Seg, Ter, Qua, Qui',
  );
  assert.equal(formatAvailabilitySummary([]), '');
});

test('aplicar a outros dias substitui só o grupo e bloqueia sobreposição nomeando dias', () => {
  const existing = [
    window(1, '19:00:00', '21:00:00'),
    window(2, '19:00:00', '21:00:00'),
    window(4, '08:00:00', '10:00:00'),
  ];
  const applied = planReplaceWindows(existing, [0, 1], {
    days: [1, 2, 3, 4],
    start: '19:00',
    end: '21:00',
  });
  assert.equal(applied.ok, true);
  if (applied.ok) {
    assert.deepEqual(applied.windows, [
      window(4, '08:00:00', '10:00:00'),
      window(1, '19:00:00', '21:00:00'),
      window(2, '19:00:00', '21:00:00'),
      window(3, '19:00:00', '21:00:00'),
      window(4, '19:00:00', '21:00:00'),
    ]);
  }
  const conflict = planReplaceWindows(existing, [0, 1], {
    days: [1, 2, 4],
    start: '09:00',
    end: '11:00',
  });
  assert.deepEqual(conflict, { ok: false, error: 'Qui já tem um horário que se sobrepõe.' });

  // Remover um único dia (desselecionar Qua) preserva os demais com a faixa.
  const dropOne = planReplaceWindows(existing, [0, 1], {
    days: [1],
    start: '19:00',
    end: '21:00',
  });
  assert.equal(dropOne.ok, true);
  if (dropOne.ok) {
    assert.deepEqual(dropOne.windows, [
      window(4, '08:00:00', '10:00:00'),
      window(1, '19:00:00', '21:00:00'),
    ]);
  }
});

test('remove várias janelas por índice e formata horário para o formulário', () => {
  const windows = [window(1, '19:00:00', '21:00:00'), window(2, '19:00:00', '21:00:00')];
  assert.deepEqual(removeWindowsAt(windows, [0, 1]), []);
  assert.deepEqual(removeWindowsAt(windows, [1]), [window(1, '19:00:00', '21:00:00')]);
  assert.equal(clockInput('19:00:00'), '19:00');
  assert.equal(clockInput('9'), '09:00');
  assert.equal(clockInput('invalido'), 'invalido');
});
