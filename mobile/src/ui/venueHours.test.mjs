import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  VENUE_HOURS_LABEL,
  normalizeVenueHours,
  venueHourLabel,
  venueHoursLabel,
  venueWeekdayLabel,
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
  assert.ok(source.includes('${VENUE_HOURS_LABEL}: ${venueHoursLabel(venue.hours)}'));
  assert.ok(source.includes('const hours = normalizeVenueHours(detail.hours)'));
  assert.ok(source.includes('<Txt variant="label">{VENUE_HOURS_LABEL}</Txt>'));
  assert.doesNotMatch(source, /Agenda semanal/);
});
