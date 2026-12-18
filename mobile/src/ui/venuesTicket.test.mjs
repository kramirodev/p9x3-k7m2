import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../screens/venues.tsx', import.meta.url), 'utf8');

function functionSource(name) {
  const marker = `function ${name}()`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `função ${name} ausente em venues.tsx`);
  const next = source.indexOf('\nfunction ', start + marker.length);
  return next === -1 ? source.slice(start) : source.slice(start, next);
}

test('telas de reserva montam TicketBalance inline no bloco existente', () => {
  for (const name of ['BookingT1T2', 'BookingConfirmed', 'BookingPayment']) {
    const body = functionSource(name);
    const uses = body.match(/<TicketBalance\b/g) ?? [];
    assert.equal(uses.length, 1, `${name} deve montar exatamente um TicketBalance`);
    assert.match(
      body,
      /<TicketBalance balance=\{wallet\?\.balance \?\? null\} variant="row" \/>/,
      `${name} deve usar o saldo da carteira e a variante row`,
    );
  }
});
