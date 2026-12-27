import type { BookableVenue, BookableVenueDetail, VenueAvailabilityDay } from '../api/types';

/**
 * Regras puras de apresentação das quadras no Explorar e no detalhe.
 * Status, preço e disponibilidade vêm do servidor; aqui só formatamos.
 */

const WEEKDAY_ABBR = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'] as const;
const WEEKDAY_SHORT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'] as const;
const WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

type ClockParts = {
  weekday: number;
  clock: string;
};

function clockParts(value: string, timeZone?: string | null): ClockParts | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const fallback = (): ClockParts => ({
    weekday: date.getDay() === 0 ? 7 : date.getDay(),
    clock: `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`,
  });
  if (timeZone) {
    try {
      const weekdayPart = new Intl.DateTimeFormat('en-US', {
        timeZone,
        weekday: 'short',
      }).format(date);
      const index = WEEKDAY_EN.indexOf(weekdayPart as (typeof WEEKDAY_EN)[number]);
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(date);
      const hour = parts.find((part) => part.type === 'hour')?.value;
      const minute = parts.find((part) => part.type === 'minute')?.value;
      if (index >= 0 && hour && minute) {
        return { weekday: index === 0 ? 7 : index, clock: `${hour}:${minute}` };
      }
    } catch {
      // Fuso inválido cai no horário local.
    }
  }
  return fallback();
}

/** Horário `HH:MM` de um instante no fuso informado; `null` se inválido. */
export function clockInTimeZone(
  value: string | null | undefined,
  timeZone?: string | null,
): string | null {
  if (!value) {
    return null;
  }
  return clockParts(value, timeZone)?.clock ?? null;
}

/**
 * Texto de status real vindo do servidor: `Aberto agora - fecha às 22:00` ou
 * `Fechado - abre ter. 06:00`. Sem `open_now` booleano, não inventa status.
 */
export function venueOpenStatus(
  venue: {
    open_now?: boolean | null;
    closes_at?: string | null;
    next_open_at?: string | null;
  },
  timeZone?: string | null,
): string | null {
  if (venue.open_now === true) {
    const closes = clockInTimeZone(venue.closes_at, timeZone);
    return closes ? `Aberto agora - fecha às ${closes}` : 'Aberto agora';
  }
  if (venue.open_now === false) {
    if (!venue.next_open_at) {
      return 'Fechado';
    }
    const next = clockParts(venue.next_open_at, timeZone);
    return next ? `Fechado - abre ${WEEKDAY_ABBR[next.weekday - 1]}. ${next.clock}` : 'Fechado';
  }
  return null;
}

export function venueTypeLabel(isPublic: boolean | undefined): 'Pública' | 'Particular' {
  return isPublic === true ? 'Pública' : 'Particular';
}

export function venueIsPublic(venue: { is_public?: boolean }): boolean {
  return venue.is_public === true;
}

function ticketLabel(count: number): string {
  return `${count} ${count === 1 ? 'ingresso' : 'ingressos'}`;
}

/**
 * Preço único do card/detalhe: `Grátis` na pública, `a partir de N ingressos`
 * na particular e `null` quando não configurado (nunca "Ingressos não configurados").
 */
export function venuePriceLabel(
  venue: Pick<BookableVenue, 'is_public' | 'min_tickets'>,
): string | null {
  if (venue.is_public === true || venue.min_tickets === 0) {
    return 'Grátis';
  }
  if (venue.min_tickets != null && venue.min_tickets > 0) {
    return `a partir de ${ticketLabel(venue.min_tickets)}`;
  }
  return null;
}

type AddressLike = {
  address_line?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
};

/** Endereço curto para card e detalhe (bairro só aparece quando existir). */
export function venueAddressLine(venue: AddressLike): string {
  return [venue.address_line, venue.neighborhood, venue.city, venue.state]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(' · ');
}

/** URL de mapa a partir das coordenadas arredondadas do servidor; fallback endereço. */
export function venueMapUrl(
  venue: {
    name?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  } & AddressLike,
): string | null {
  if (
    typeof venue.latitude === 'number' &&
    Number.isFinite(venue.latitude) &&
    typeof venue.longitude === 'number' &&
    Number.isFinite(venue.longitude)
  ) {
    return `https://www.google.com/maps/search/?api=1&query=${venue.latitude},${venue.longitude}`;
  }
  const query = venueAddressLine(venue) || venue.name?.trim();
  return query
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
    : null;
}

export function venueCardFormatNames(venue: Pick<BookableVenue, 'sports'>): string[] {
  return [
    ...new Set(
      (venue.sports ?? []).map((sport) => sport.name.trim()).filter((name) => name.length > 0),
    ),
  ];
}

export function venueDetailFormatNames(detail: Pick<BookableVenueDetail, 'spaces'>): string[] {
  const names: string[] = [];
  for (const space of detail.spaces) {
    for (const sport of space.sports) {
      if (sport.formats.length > 0) {
        for (const format of sport.formats) {
          if (format.name.trim()) {
            names.push(format.name.trim());
          }
        }
      } else if (sport.name.trim()) {
        names.push(sport.name.trim());
      }
    }
  }
  return [...new Set(names)];
}

function isoWeekday(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) {
    return 0;
  }
  const parsed = new Date(Date.UTC(year, month - 1, day));
  const weekday = parsed.getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

/** Chip de dia da disponibilidade: `Hoje`, `Amanhã` ou `Qua 31/12`. */
export function availabilityDayLabel(date: string, index: number): string {
  if (index === 0) {
    return 'Hoje';
  }
  if (index === 1) {
    return 'Amanhã';
  }
  const [, month, day] = date.split('-');
  const weekday = isoWeekday(date);
  const prefix = weekday >= 1 ? WEEKDAY_SHORT[weekday - 1] : '';
  if (!month || !day) {
    return prefix || date;
  }
  return `${prefix} ${day}/${month}`.trim();
}

export function availabilityWindowsLabel(
  windows: readonly { start: string; end: string }[],
): string {
  return windows
    .map((window) => `${window.start.slice(0, 5)}–${window.end.slice(0, 5)}`)
    .join(' · ');
}

export function availabilitySlotTimeRange(
  slot: Pick<VenueAvailabilityDay['slots'][number], 'starts_at' | 'ends_at'>,
  timeZone?: string | null,
): string {
  const start = clockInTimeZone(slot.starts_at, timeZone) ?? slot.starts_at.slice(11, 16);
  const end = clockInTimeZone(slot.ends_at, timeZone) ?? slot.ends_at.slice(11, 16);
  return `${start}–${end}`;
}

/** Horário do dia da disponibilidade: `06:00–22:00` ou `Fechado`. */
export function availabilityDayWindows(hours: { start: string; end: string }[]): string {
  return availabilityWindowsLabel(hours) || 'Fechado';
}
