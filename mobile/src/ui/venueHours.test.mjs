import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  VENUE_HOURS_LABEL,
  allVenueWeekDays,
  formatWeekdayRange,
  groupVenueHours,
  normalizeVenueHours,
  venueDayWindows,
  venueHourLabel,
  venueHoursLabel,
  venueTodayHoursLabel,
  venueWeekdayLabel,
  venueWindowsLabel,
  weekdayInTimeZone,
} from './venueHours.ts';

const hour = (weekday, start, end) => ({
  weekday,
  start_time: start,
  end_time: end,
});

test('normaliza, remove duplicatas e ordena horários de funcionamento', () => {
  const rows = normalizeVenueHours([
    hour(3, '18:00:00', '22:00:00'),
    hour(1, '17:00:00', '23:00:00'),
    hour(3, '18:00:00', '22:00:00'),
    hour(0, '08:00:00', '12:00:00'),
    hour(2, '', '12:00:00'),
  ]);
  assert.deepEqual(rows, [hour(1, '17:00:00', '23:00:00'), hour(3, '18:00:00', '22:00:00')]);
  assert.deepEqual(normalizeVenueHours(undefined), []);
  assert.deepEqual(normalizeVenueHours([]), []);
});

test('rótulo único é Horário de funcionamento', () => {
  assert.equal(VENUE_HOURS_LABEL, 'Horário de funcionamento');
});

test('formata dia e janela sem segundos', () => {
  assert.equal(venueWeekdayLabel(1), 'Seg');
  assert.equal(venueWeekdayLabel(7), 'Dom');
  assert.equal(venueWeekdayLabel(9), 'Dia');
  assert.equal(venueHourLabel(hour(2, '17:00:00', '23:00:00')), 'Ter · 17:00–23:00');
});

test('resumo do card limita itens e indica o restante', () => {
  const rows = [
    hour(1, '17:00:00', '23:00:00'),
    hour(2, '17:00:00', '23:00:00'),
    hour(3, '17:00:00', '23:00:00'),
    hour(4, '17:00:00', '23:00:00'),
  ];
  assert.equal(venueHoursLabel(rows, 2), 'Seg · 17:00–23:00 · Ter · 17:00–23:00 · +2');
  assert.equal(
    venueHoursLabel(rows),
    'Seg · 17:00–23:00 · Ter · 17:00–23:00 · Qua · 17:00–23:00 · +1',
  );
  assert.equal(venueHoursLabel([]), '');
});

test('vitrine e detalhe exibem o horário efetivo do servidor sob o rótulo único', () => {
  const source = readFileSync(new URL('../screens/venues.tsx', import.meta.url), 'utf8');
  assert.ok(source.includes('venueTodayHoursLabel(venue.hours, venue.timezone)'));
  assert.ok(source.includes('const hours = normalizeVenueHours(detail.hours)'));
  assert.ok(source.includes('<Txt variant="label">{VENUE_HOURS_LABEL}</Txt>'));
  assert.doesNotMatch(source, /Agenda semanal/);
});

test('agrupa dias consecutivos com a mesma faixa e lista todos os dias', () => {
  const week = [1, 2, 3, 4, 5].map((weekday) => hour(weekday, '06:00:00', '22:00:00'));
  const weekend = [hour(6, '08:00:00', '12:00:00'), hour(7, '08:00:00', '12:00:00')];
  const groups = groupVenueHours([...week, ...weekend]);
  assert.deepEqual(groups, [
    { days: [1, 2, 3, 4, 5], label: 'Seg a Sex', windows: '06:00–22:00' },
    { days: [6, 7], label: 'Sáb e Dom', windows: '08:00–12:00' },
  ]);
  const all = allVenueWeekDays([hour(1, '06:00:00', '22:00:00')]);
  assert.equal(all.length, 7);
  assert.equal(all[0].windows, '06:00–22:00');
  assert.equal(all[1].windows, 'Fechado');
  assert.deepEqual(groupVenueHours([]), []);
});

test('formata intervalos de dias e janelas de hoje sem fuso técnico', () => {
  assert.equal(formatWeekdayRange([1, 2, 3, 4]), 'Seg a Qui');
  assert.equal(formatWeekdayRange([1, 2, 3, 4, 5]), 'Seg a Sex');
  assert.equal(formatWeekdayRange([6, 7]), 'Sáb e Dom');
  assert.equal(formatWeekdayRange([1, 3, 5]), 'Seg, Qua e Sex');
  assert.equal(formatWeekdayRange([2]), 'Ter');
  assert.equal(formatWeekdayRange([]), '');

  const windows = [
    hour(1, '06:00:00', '12:00:00'),
    hour(1, '14:00:00', '22:00:00'),
    hour(2, '06:00:00', '22:00:00'),
  ];
  assert.equal(venueWindowsLabel(venueDayWindows(windows, 1)), '06:00–12:00 · 14:00–22:00');
  assert.equal(venueWindowsLabel(venueDayWindows(windows, 2)), '06:00–22:00');
  assert.equal(venueWindowsLabel([]), '');

  // Segunda 10:00 em São Paulo é segunda 13:00 UTC.
  const monday = new Date('2026-12-28T13:00:00Z');
  assert.equal(weekdayInTimeZone('America/Sao_Paulo', monday), 1);
  assert.equal(
    venueTodayHoursLabel(windows, 'America/Sao_Paulo', monday),
    'Hoje 06:00–12:00 · 14:00–22:00',
  );
  assert.equal(venueTodayHoursLabel([], 'America/Sao_Paulo', monday), 'Hoje fechado');
});
