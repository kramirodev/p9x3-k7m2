/**
 * Horários de funcionamento exibidos na vitrine e no detalhe da quadra.
 *
 * O servidor já envia o horário efetivo em `hours`: quando o local tem
 * expediente comercial cadastrado, ele substitui a agenda semanal da quadra
 * para disponibilidade; sem expediente, a agenda semanal da quadra é o
 * fallback (Q-169/Q-177). Aqui só normalizamos, removemos duplicatas e
 * formatamos sob o rótulo único "Horário de funcionamento".
 */

export const VENUE_HOURS_LABEL = 'Horário de funcionamento';

export type VenueHourWindow = {
  weekday: number;
  start_time: string;
  end_time: string;
};

const WEEKDAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'] as const;

export function venueWeekdayLabel(weekday: number): string {
  return WEEKDAYS[weekday - 1] ?? 'Dia';
}

function clock(value: string): string {
  return value.slice(0, 5);
}

export function normalizeVenueHours(
  hours: readonly VenueHourWindow[] | undefined | null,
): VenueHourWindow[] {
  if (!hours?.length) {
    return [];
  }
  const unique = new Map<string, VenueHourWindow>();
  for (const item of hours) {
    if (!Number.isInteger(item.weekday) || item.weekday < 1 || item.weekday > 7) {
      continue;
    }
    if (!item.start_time || !item.end_time) {
      continue;
    }
    const key = `${item.weekday}|${item.start_time}|${item.end_time}`;
    unique.set(key, {
      weekday: item.weekday,
      start_time: item.start_time,
      end_time: item.end_time,
    });
  }
  return [...unique.values()].sort(
    (a, b) =>
      a.weekday - b.weekday ||
      a.start_time.localeCompare(b.start_time) ||
      a.end_time.localeCompare(b.end_time),
  );
}

export function venueHourLabel(item: VenueHourWindow): string {
  return `${venueWeekdayLabel(item.weekday)} · ${clock(item.start_time)}–${clock(item.end_time)}`;
}

/** Resumo curto para o card; `limit` evita lista longa e indica itens restantes. */
export function venueHoursLabel(
  hours: readonly VenueHourWindow[] | undefined | null,
  limit = 3,
): string {
  const rows = normalizeVenueHours(hours);
  if (!rows.length) {
    return '';
  }
  const safeLimit = Math.max(1, limit);
  const labels = rows.slice(0, safeLimit).map(venueHourLabel);
  if (rows.length > safeLimit) {
    labels.push(`+${rows.length - safeLimit}`);
  }
  return labels.join(' · ');
}
