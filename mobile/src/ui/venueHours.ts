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

/** Janelas de um dia da semana, já normalizadas e ordenadas. */
export function venueDayWindows(
  hours: readonly VenueHourWindow[] | undefined | null,
  weekday: number,
): VenueHourWindow[] {
  return normalizeVenueHours(hours).filter((item) => item.weekday === weekday);
}

/** `06:00–22:00` ou `06:00–12:00 · 14:00–22:00`; vazio quando fechado. */
export function venueWindowsLabel(windows: readonly VenueHourWindow[]): string {
  return normalizeVenueHours(windows)
    .map((item) => `${clock(item.start_time)}–${clock(item.end_time)}`)
    .join(' · ');
}

/** `Seg a Sex`, `Sáb e Dom`, `Seg, Qua e Sex` ou `Seg`. */
export function formatWeekdayRange(days: readonly number[]): string {
  const unique = [...new Set(days)]
    .filter((day) => Number.isInteger(day) && day >= 1 && day <= 7)
    .sort((a, b) => a - b);
  if (unique.length === 0) {
    return '';
  }
  const labels = unique.map(venueWeekdayLabel);
  if (labels.length === 1) {
    return labels[0];
  }
  const contiguous = unique.every((day, index) => index === 0 || day === unique[index - 1] + 1);
  if (contiguous) {
    return labels.length === 2
      ? `${labels[0]} e ${labels[1]}`
      : `${labels[0]} a ${labels[labels.length - 1]}`;
  }
  return `${labels.slice(0, -1).join(', ')} e ${labels[labels.length - 1]}`;
}

export type VenueHoursGroup = {
  days: number[];
  label: string;
  windows: string;
};

/**
 * Agrupa dias consecutivos com a mesma faixa (ex.: `Seg a Sex · 06:00–22:00`).
 * Dias fechados ficam de fora do resumo; "Ver todos os dias" usa `allVenueWeekDays`.
 */
export function groupVenueHours(
  hours: readonly VenueHourWindow[] | undefined | null,
): VenueHoursGroup[] {
  const normalized = normalizeVenueHours(hours);
  if (normalized.length === 0) {
    return [];
  }
  const byDay = new Map<number, VenueHourWindow[]>();
  for (const item of normalized) {
    byDay.set(item.weekday, [...(byDay.get(item.weekday) ?? []), item]);
  }
  const groups: VenueHoursGroup[] = [];
  for (let weekday = 1; weekday <= 7; weekday += 1) {
    const windows = venueWindowsLabel(byDay.get(weekday) ?? []);
    if (!windows) {
      continue;
    }
    const last = groups[groups.length - 1];
    const lastDay = last?.days[last.days.length - 1];
    if (last && last.windows === windows && lastDay === weekday - 1) {
      last.days.push(weekday);
      last.label = formatWeekdayRange(last.days);
    } else {
      groups.push({ days: [weekday], label: venueWeekdayLabel(weekday), windows });
    }
  }
  return groups;
}

/** Os sete dias da semana para a lista expandida; fechados aparecem como "Fechado". */
export function allVenueWeekDays(
  hours: readonly VenueHourWindow[] | undefined | null,
): { weekday: number; label: string; windows: string }[] {
  const normalized = normalizeVenueHours(hours);
  return Array.from({ length: 7 }, (_, index) => {
    const weekday = index + 1;
    const windows = venueWindowsLabel(normalized.filter((item) => item.weekday === weekday));
    return { weekday, label: venueWeekdayLabel(weekday), windows: windows || 'Fechado' };
  });
}

/** Dia da semana (1=Seg..7=Dom) no fuso da quadra; fallback para o fuso local. */
export function weekdayInTimeZone(
  timeZone: string | null | undefined,
  now: Date = new Date(),
): number {
  if (timeZone) {
    try {
      const short = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(now);
      const index = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(short);
      if (index >= 0) {
        return index === 0 ? 7 : index;
      }
    } catch {
      // Fuso inválido cai no fuso local.
    }
  }
  const local = now.getDay();
  return local === 0 ? 7 : local;
}

/** Linha curta do card: `Hoje 06:00–22:00` ou `Hoje fechado`. */
export function venueTodayHoursLabel(
  hours: readonly VenueHourWindow[] | undefined | null,
  timeZone?: string | null,
  now: Date = new Date(),
): string {
  const weekday = weekdayInTimeZone(timeZone, now);
  const windows = venueWindowsLabel(venueDayWindows(hours, weekday));
  return windows ? `Hoje ${windows}` : 'Hoje fechado';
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
