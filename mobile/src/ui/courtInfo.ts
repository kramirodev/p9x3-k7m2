import type { ChosenCourtView } from '../api/types';
import { cents, zonedShortDateTime, zonedTimeOnly } from './datetime.ts';

/**
 * Regras puras de apresentação da quadra escolhida pelo matchmaking (Q-155).
 * O servidor manda os dados; aqui só formatamos endereço, mapa e custo sem
 * inventar campo nem exibir coordenadas na tela.
 */

export const COURT_MAP_BUTTON_LABEL = 'Abrir no mapa';

function text(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

/** Nome da quadra + espaço, sem duplicar quando o espaço repete o nome. */
export function courtVenueLabel(court: Pick<ChosenCourtView, 'venue_name' | 'space_name'>): string {
  const venue = text(court.venue_name);
  const space = text(court.space_name);
  if (venue && space && space !== venue) {
    return `${venue} · ${space}`;
  }
  return venue || space;
}

/** Endereço completo com os campos que existirem, sem separador sobrando. */
export function courtAddressText(
  court: Pick<ChosenCourtView, 'address_line' | 'city' | 'state' | 'postal_code'>,
): string {
  const parts: string[] = [];
  const street = text(court.address_line);
  if (street) {
    parts.push(street);
  }
  const city = text(court.city);
  const state = text(court.state);
  const locality = [city, state].filter(Boolean).join('/');
  if (locality) {
    parts.push(locality);
  }
  const postal = text(court.postal_code);
  if (postal) {
    parts.push(`CEP ${postal}`);
  }
  return parts.join(' · ');
}

function validCoordinates(latitude: unknown, longitude: unknown): boolean {
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return false;
  }
  // (0, 0) é ausência de coordenada no cadastro, não um destino útil.
  return !(latitude === 0 && longitude === 0);
}

/**
 * Link do mapa: coordenadas quando válidas; senão busca pelo endereço/nome.
 * Sem coordenadas e sem endereço, devolve `null` para o botão não aparecer.
 */
export function courtMapUrl(
  court: Pick<
    ChosenCourtView,
    'venue_name' | 'address_line' | 'city' | 'state' | 'postal_code' | 'latitude' | 'longitude'
  >,
): string | null {
  if (validCoordinates(court.latitude, court.longitude)) {
    const coords = `${court.latitude},${court.longitude}`;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(coords)}`;
  }
  const address = courtAddressText(court);
  if (!address) {
    return null;
  }
  const query = [text(court.venue_name), address].filter(Boolean).join(' · ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** Rótulo curto da quadra: pública é grátis; privada mostra o custo ou a ausência. */
export function courtKindLabel(court: Pick<ChosenCourtView, 'is_public'>): string {
  return court.is_public ? 'Quadra pública' : 'Quadra privada';
}

export function courtCostLabel(court: Pick<ChosenCourtView, 'is_public' | 'price_cents'>): string {
  if (court.is_public) {
    return 'Grátis';
  }
  if (
    typeof court.price_cents === 'number' &&
    Number.isFinite(court.price_cents) &&
    court.price_cents > 0
  ) {
    return cents(court.price_cents);
  }
  return 'Valor não informado';
}

/** Texto curto para chamadas/cabeçalhos: nome, espaço, cidade/UF e tipo. */
export function courtPlaceLabel(
  court:
    | Pick<ChosenCourtView, 'venue_name' | 'space_name' | 'is_public' | 'city' | 'state'>
    | null
    | undefined,
  fallback: string,
): string {
  if (!court) {
    return fallback;
  }
  const locality = [text(court.city), text(court.state)].filter(Boolean).join('/');
  const parts = [courtVenueLabel(court), locality, courtKindLabel(court)].filter(Boolean);
  return parts.length ? parts.join(' · ') : fallback;
}

/** Dados e horário da partida no fuso da quadra, quando a data for válida. */
export function courtScheduleText(
  court: Pick<ChosenCourtView, 'timezone'>,
  startsAt: string | null | undefined,
  endsAt?: string | null,
): string | null {
  if (!startsAt || !Number.isFinite(Date.parse(startsAt))) {
    return null;
  }
  const timezone = text(court.timezone) || null;
  const startLabel = zonedShortDateTime(startsAt, timezone);
  if (!endsAt || !Number.isFinite(Date.parse(endsAt))) {
    return startLabel;
  }
  return `${startLabel} – ${zonedTimeOnly(endsAt, timezone)}`;
}

export type CourtDisplay = {
  venueLabel: string;
  address: string;
  kind: string;
  cost: string;
  mapUrl: string | null;
};

/** Campos já formatados para o cartão de quadra; `null` quando não há quadra. */
export function courtDisplay(court: ChosenCourtView | null | undefined): CourtDisplay | null {
  if (!court) {
    return null;
  }
  return {
    venueLabel: courtVenueLabel(court),
    address: courtAddressText(court),
    kind: courtKindLabel(court),
    cost: courtCostLabel(court),
    mapUrl: courtMapUrl(court),
  };
}
