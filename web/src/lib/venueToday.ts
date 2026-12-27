import type { EffectiveVenueHour, Venue } from "../types";
import { formatTime } from "./format";

/** Apresentação do status de hoje por estabelecimento (Q-190). */

export const WEEKDAY_SHORT = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"] as const;
const WEEKDAY_EN_TO_SHORT: Record<string, string> = {
  Sun: "dom",
  Mon: "seg",
  Tue: "ter",
  Wed: "qua",
  Thu: "qui",
  Fri: "sex",
  Sat: "sáb",
};

function clock(value: string): string {
  return value.slice(0, 5);
}

function safeTimeZone(timeZone: string | null | undefined): string | undefined {
  if (!timeZone) return undefined;
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone });
    return timeZone;
  } catch {
    return undefined;
  }
}

function weekdayIndex(weekday: number): number {
  return Math.min(7, Math.max(1, Math.round(weekday))) - 1;
}

function dayLabel(weekday: number): string {
  return WEEKDAY_SHORT[weekdayIndex(weekday)] ?? "Dia";
}

function windowsForDay(hours: readonly EffectiveVenueHour[], weekday: number): string {
  const rows = hours
    .filter((item) => item.weekday === weekday)
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  if (rows.length === 0) return "Fechado";
  return [...new Set(rows.map((item) => `${clock(item.start_time)}–${clock(item.end_time)}`))].join(
    ", ",
  );
}

function daySignature(hours: readonly EffectiveVenueHour[], weekday: number): string {
  return windowsForDay(hours, weekday);
}

/**
 * Resume o horário efetivo semanal por faixas contíguas de dias iguais.
 * Ex.: "Seg–Sex 08:00–22:00 · Sáb–Dom 09:00–18:00".
 */
export function effectiveHoursSummary(hours: readonly EffectiveVenueHour[]): string {
  if (hours.length === 0) return "Sem horário cadastrado";
  const groups: Array<{ start: number; end: number; label: string }> = [];
  for (let weekday = 1; weekday <= 7; weekday += 1) {
    const label = daySignature(hours, weekday);
    const previous = groups[groups.length - 1];
    if (previous && previous.label === label && previous.end === weekday - 1) {
      previous.end = weekday;
    } else {
      groups.push({ start: weekday, end: weekday, label });
    }
  }
  return groups
    .map((group) => {
      const days =
        group.start === group.end
          ? dayLabel(group.start)
          : `${dayLabel(group.start)}–${dayLabel(group.end)}`;
      return `${days} ${group.label}`;
    })
    .join(" · ");
}

function weekdayShortInZone(value: string, timeZone?: string | null): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  try {
    const name = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      timeZone: safeTimeZone(timeZone),
    }).format(date);
    return WEEKDAY_EN_TO_SHORT[name] ?? "";
  } catch {
    return "";
  }
}

function localDateKey(date: Date, timeZone?: string | null): string {
  const zone = safeTimeZone(timeZone);
  try {
    return new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: zone,
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function dayDifferenceInZone(
  target: string,
  timeZone?: string | null,
  now: Date = new Date(),
): number | null {
  const targetDate = new Date(target);
  if (Number.isNaN(targetDate.getTime())) return null;
  const targetKey = localDateKey(targetDate, timeZone);
  const nowKey = localDateKey(now, timeZone);
  const toUtc = (key: string) => {
    const [year, month, day] = key.split("-").map(Number);
    return Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1);
  };
  return Math.round((toUtc(targetKey) - toUtc(nowKey)) / 86_400_000);
}

export type VenueTodayStatus = {
  kind: "open" | "closed" | "unscheduled";
  label: string;
};

/** Estado de agora do estabelecimento, derivado do resumo do servidor. */
export function venueTodayStatus(
  venue: Pick<
    Venue,
    "schedule_source" | "effective_hours" | "open_now" | "closes_at" | "next_open_at" | "timezone"
  >,
): VenueTodayStatus {
  if (venue.schedule_source === "none" || venue.effective_hours.length === 0) {
    return { kind: "unscheduled", label: "Sem expediente cadastrado" };
  }
  if (venue.open_now && venue.closes_at) {
    return {
      kind: "open",
      label: `Aberto agora - fecha ${formatTime(venue.closes_at, venue.timezone)}`,
    };
  }
  if (!venue.open_now && venue.next_open_at) {
    const weekday = weekdayShortInZone(venue.next_open_at, venue.timezone);
    const time = formatTime(venue.next_open_at, venue.timezone);
    return {
      kind: "closed",
      label: `Fechado - abre ${weekday ? `${weekday}. ` : ""}${time}`,
    };
  }
  return { kind: "closed", label: venue.open_now ? "Aberto agora" : "Fechado" };
}

export function nextBookingTodayLabel(
  venue: Pick<Venue, "next_booking_today" | "timezone">,
): string {
  const booking = venue.next_booking_today;
  if (!booking) return "Sem reservas hoje";
  return `Próxima reserva hoje: ${formatTime(booking.starts_at, venue.timezone)} - ${
    booking.space_name
  }`;
}

export function scheduleSourceLabel(venue: Pick<Venue, "schedule_source">): string {
  if (venue.schedule_source === "business_hours") return "Expediente comercial";
  if (venue.schedule_source === "availability") return "Agenda das quadras";
  return "Sem expediente cadastrado";
}

export type UpcomingGroupLabel = "Hoje" | "Amanhã" | "Esta semana";

/** Agrupa uma reserva confirmada em Hoje/Amanhã/Esta semana pelo fuso do local. */
export function upcomingGroup(
  startsAt: string,
  timezone?: string | null,
  now: Date = new Date(),
): UpcomingGroupLabel | null {
  const diff = dayDifferenceInZone(startsAt, timezone, now);
  if (diff === null) return null;
  if (diff === 0) return "Hoje";
  if (diff === 1) return "Amanhã";
  if (diff > 1 && diff <= 7) return "Esta semana";
  return null;
}
