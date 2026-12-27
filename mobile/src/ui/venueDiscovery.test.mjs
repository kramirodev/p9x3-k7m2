import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  availabilityDayLabel,
  availabilityDayWindows,
  availabilitySlotTimeRange,
  venueAddressLine,
  venueCardFormatNames,
  venueDetailFormatNames,
  venueIsPublic,
  venueMapUrl,
  venueOpenStatus,
  venuePriceLabel,
  venueTypeLabel,
} from './venueDiscovery.ts';

const BRT = 'America/Sao_Paulo';

test('status real usa open_now/closes_at/next_open_at do servidor no fuso da quadra', () => {
  // 22:00 em São Paulo (01:00 UTC do dia seguinte).
  assert.equal(
    venueOpenStatus({ open_now: true, closes_at: '2026-12-28T01:00:00Z' }, BRT),
    'Aberto agora - fecha às 22:00',
  );
  // Terça 06:00 em São Paulo (09:00 UTC).
  assert.equal(
    venueOpenStatus({ open_now: false, next_open_at: '2026-12-29T09:00:00Z' }, BRT),
    'Fechado - abre ter. 06:00',
  );
  assert.equal(venueOpenStatus({ open_now: true, closes_at: null }, BRT), 'Aberto agora');
  assert.equal(venueOpenStatus({ open_now: false, next_open_at: null }, BRT), 'Fechado');
  assert.equal(venueOpenStatus({ closes_at: '2026-12-28T01:00:00Z' }, BRT), null);
  assert.equal(venueOpenStatus({ open_now: false, next_open_at: 'inválido' }, BRT), 'Fechado');
});

test('tipo e preço seguem uma única forma e nunca expõem configuração ausente', () => {
  assert.equal(venueTypeLabel(true), 'Pública');
  assert.equal(venueTypeLabel(false), 'Particular');
  assert.equal(venueTypeLabel(undefined), 'Particular');
  assert.equal(venueIsPublic({ is_public: true }), true);
  assert.equal(venueIsPublic({}), false);

  assert.equal(venuePriceLabel({ is_public: true, min_tickets: 0 }), 'Grátis');
  assert.equal(venuePriceLabel({ is_public: false, min_tickets: 0 }), 'Grátis');
  assert.equal(venuePriceLabel({ is_public: false, min_tickets: 1 }), 'a partir de 1 ingresso');
  assert.equal(venuePriceLabel({ is_public: false, min_tickets: 3 }), 'a partir de 3 ingressos');
  assert.equal(venuePriceLabel({ is_public: false, min_tickets: null }), null);
  assert.equal(venuePriceLabel({ is_public: false, min_tickets: undefined }), null);
});

test('endereço curto e mapa usam os campos do servidor', () => {
  assert.equal(
    venueAddressLine({
      address_line: 'Rua do Centro, 10',
      neighborhood: 'Centro',
      city: 'São Paulo',
      state: 'SP',
    }),
    'Rua do Centro, 10 · Centro · São Paulo · SP',
  );
  assert.equal(
    venueAddressLine({ address_line: 'Rua A', neighborhood: null, city: 'Santos', state: 'SP' }),
    'Rua A · Santos · SP',
  );
  assert.equal(
    venueMapUrl({ name: 'Arena', latitude: -23.55, longitude: -46.63 }),
    'https://www.google.com/maps/search/?api=1&query=-23.55,-46.63',
  );
  assert.equal(
    venueMapUrl({
      name: 'Arena',
      latitude: null,
      longitude: null,
      address_line: 'Rua A',
      city: 'Santos',
    }),
    'https://www.google.com/maps/search/?api=1&query=Rua%20A%20%C2%B7%20Santos',
  );
  assert.equal(
    venueMapUrl({ name: 'Arena' }),
    'https://www.google.com/maps/search/?api=1&query=Arena',
  );
});

test('formatos vêm do card ou dos espaços do detalhe, sem repetir', () => {
  assert.deepEqual(
    venueCardFormatNames({
      sports: [
        { sport_id: 's1', sport_name: 'Futebol', format_id: 'f1', name: 'Futebol 5x5' },
        { sport_id: 's1', sport_name: 'Futebol', format_id: 'f1', name: 'Futebol 5x5' },
        { sport_id: 's2', sport_name: 'Vôlei', format_id: 'f2', name: 'Vôlei 6x6' },
      ],
    }),
    ['Futebol 5x5', 'Vôlei 6x6'],
  );
  assert.deepEqual(
    venueDetailFormatNames({
      spaces: [
        {
          id: 'sp1',
          name: 'Quadra 1',
          is_covered: true,
          availability: [],
          next_slots: [],
          sports: [
            {
              id: 's1',
              slug: 'futebol',
              name: 'Futebol',
              formats: [
                {
                  id: 'f1',
                  slug: 'futebol-5x5',
                  name: 'Futebol 5x5',
                  team_size: 5,
                  total_participants: 10,
                  tickets_by_band: {},
                },
              ],
            },
            {
              id: 's2',
              slug: 'volei',
              name: 'Vôlei',
              formats: [
                {
                  id: 'f2',
                  slug: 'volei-6x6',
                  name: 'Vôlei 6x6',
                  team_size: 6,
                  total_participants: 12,
                  tickets_by_band: {},
                },
              ],
            },
          ],
        },
      ],
    }),
    ['Futebol 5x5', 'Vôlei 6x6'],
  );
});

test('chips de dia, janelas e horários formatam a disponibilidade do servidor', () => {
  assert.equal(availabilityDayLabel('2026-12-28', 0), 'Hoje');
  assert.equal(availabilityDayLabel('2026-12-29', 1), 'Amanhã');
  assert.equal(availabilityDayLabel('2026-12-30', 2), 'Qua 30/12');
  assert.equal(availabilityDayWindows([{ start: '06:00:00', end: '22:00:00' }]), '06:00–22:00');
  assert.equal(availabilityDayWindows([]), 'Fechado');
  assert.equal(
    availabilitySlotTimeRange(
      {
        starts_at: '2026-12-28T23:00:00Z',
        ends_at: '2026-12-29T00:00:00Z',
      },
      BRT,
    ),
    '20:00–21:00',
  );
});

test('Explorar e detalhe consomem o contrato novo e removem textos técnicos do beta', () => {
  const screen = readFileSync(new URL('../screens/venues.tsx', import.meta.url), 'utf8');
  const explore = readFileSync(new URL('../screens/explore.tsx', import.meta.url), 'utf8');
  const client = readFileSync(new URL('../api/client.ts', import.meta.url), 'utf8');

  assert.match(screen, /<Page brandHeader>/);
  assert.doesNotMatch(screen, /<Page brandHeader title="Quadras">/);
  assert.match(screen, /q: appliedQuery \|\| undefined/);
  assert.doesNotMatch(screen, /VENUE_SEARCH_CAP|VENUE_SEARCH_PAGE_SIZE/);
  assert.doesNotMatch(screen, /Ingressos não configurados/);
  assert.doesNotMatch(screen, /Espaços reserváveis|confirmada na reserva/);
  assert.doesNotMatch(screen, /detail\.timezone\s*\]/);
  assert.match(screen, /Reserva particular ainda não está disponível\. Veja horários e valores\./);
  assert.match(screen, /Sem horários neste dia/);
  assert.match(screen, /Ver todos os dias/);
  assert.match(screen, /venueTodayHoursLabel\(venue\.hours, venue\.timezone\)/);
  assert.match(screen, /bookableVenueAvailability\(session\.accessToken, venueId\)/);
  assert.match(client, /bookableVenueAvailability/);
  assert.match(client, /bookable-venues\/\$\{encodeURIComponent\(venueId\)\}\/availability/);
  assert.match(explore, /<Venues onOpenNetwork=\{openNetwork\} \/>/);
  assert.match(explore, /setSegment\('rede'\)/);
  assert.doesNotMatch(explore, /go="stats"/);
});
