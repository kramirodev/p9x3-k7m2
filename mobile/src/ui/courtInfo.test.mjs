import assert from 'node:assert/strict';
import test from 'node:test';

import {
  COURT_MAP_BUTTON_LABEL,
  courtAddressText,
  courtCostLabel,
  courtDisplay,
  courtMapUrl,
  courtPlaceLabel,
  courtScheduleText,
  courtVenueLabel,
} from './courtInfo.ts';

const court = {
  venue_id: 'v1',
  space_id: 's1',
  venue_name: 'Arena Praia',
  space_name: 'Quadra 2',
  is_public: false,
  address_line: 'Av. Atlântica, 1200',
  city: 'Santos',
  state: 'SP',
  postal_code: '11060-001',
  latitude: -23.9644,
  longitude: -46.3333,
  timezone: 'America/Sao_Paulo',
  price_cents: 12000,
  photos: [{ id: 'p1', caption: 'Quadra', content_type: 'image/jpeg', content_url: '/foto/1' }],
};

test('endereço e nome usam só campos presentes, sem separador sobrando', () => {
  assert.equal(courtVenueLabel(court), 'Arena Praia · Quadra 2');
  assert.equal(
    courtVenueLabel({ venue_name: 'Arena Praia', space_name: 'Arena Praia' }),
    'Arena Praia',
  );
  assert.equal(courtAddressText(court), 'Av. Atlântica, 1200 · Santos/SP · CEP 11060-001');
  assert.equal(
    courtAddressText({ address_line: null, city: 'Santos', state: null, postal_code: '11060-001' }),
    'Santos · CEP 11060-001',
  );
  assert.equal(
    courtAddressText({ address_line: '  ', city: null, state: 'SP', postal_code: null }),
    'SP',
  );
  assert.equal(
    courtAddressText({ address_line: null, city: null, state: null, postal_code: null }),
    '',
  );
});

test('mapa usa coordenadas válidas e cai para endereço; sem dados some o botão', () => {
  assert.equal(COURT_MAP_BUTTON_LABEL, 'Abrir no mapa');
  assert.equal(
    courtMapUrl(court),
    'https://www.google.com/maps/search/?api=1&query=-23.9644%2C-46.3333',
  );
  assert.equal(
    courtMapUrl({ ...court, latitude: null, longitude: null }),
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Arena Praia · Av. Atlântica, 1200 · Santos/SP · CEP 11060-001')}`,
  );
  // Coordenada fora da faixa ou (0,0) não vira mapa por coordenada.
  assert.match(
    courtMapUrl({ ...court, latitude: 200, longitude: 0 }) ?? '',
    /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/,
  );
  assert.equal(
    courtMapUrl({
      ...court,
      latitude: 0,
      longitude: 0,
      address_line: null,
      city: null,
      state: null,
      postal_code: null,
    }),
    null,
  );
  assert.equal(
    courtMapUrl({
      ...court,
      latitude: null,
      longitude: null,
      address_line: null,
      city: null,
      state: null,
      postal_code: null,
    }),
    null,
  );
});

test('pública é grátis; privada mostra preço do servidor e nunca inventa valor', () => {
  assert.equal(courtCostLabel({ is_public: true, price_cents: 0 }), 'Grátis');
  assert.equal(courtCostLabel({ is_public: true, price_cents: 9999 }), 'Grátis');
  assert.match(courtCostLabel({ is_public: false, price_cents: 12000 }), /120,00/);
  assert.equal(courtCostLabel({ is_public: false, price_cents: 0 }), 'Valor não informado');
  assert.equal(
    courtCostLabel({ is_public: false, price_cents: Number.NaN }),
    'Valor não informado',
  );
});

test('rótulo curto e agendamento no fuso da quadra', () => {
  assert.equal(
    courtPlaceLabel(court, 'Local definido na reserva da quadra'),
    'Arena Praia · Quadra 2 · Santos/SP · Quadra privada',
  );
  assert.equal(
    courtPlaceLabel(null, 'Local definido na reserva da quadra'),
    'Local definido na reserva da quadra',
  );
  assert.equal(
    courtPlaceLabel({ ...court, is_public: true }, 'x'),
    'Arena Praia · Quadra 2 · Santos/SP · Quadra pública',
  );
  // 2026-12-26T22:00Z = 19:00 em São Paulo (UTC-3).
  assert.equal(
    courtScheduleText(
      { timezone: 'America/Sao_Paulo' },
      '2026-12-26T22:00:00Z',
      '2026-12-26T23:00:00Z',
    ),
    'sáb, 26 dez · 19:00 – 20:00',
  );
  assert.equal(courtScheduleText({ timezone: 'America/Sao_Paulo' }, null, null), null);
  assert.equal(courtScheduleText({ timezone: 'America/Sao_Paulo' }, 'invalido', null), null);
});

test('display reúne os campos formatados e devolve null sem quadra', () => {
  assert.equal(courtDisplay(null), null);
  assert.equal(courtDisplay(undefined), null);
  assert.deepEqual(courtDisplay(court), {
    venueLabel: 'Arena Praia · Quadra 2',
    address: 'Av. Atlântica, 1200 · Santos/SP · CEP 11060-001',
    kind: 'Quadra privada',
    cost: courtCostLabel(court),
    mapUrl: 'https://www.google.com/maps/search/?api=1&query=-23.9644%2C-46.3333',
  });
});
