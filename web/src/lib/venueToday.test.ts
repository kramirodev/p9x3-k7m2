import { describe, expect, it } from "vitest";

import type { EffectiveVenueHour } from "../types";
import {
  effectiveHoursSummary,
  nextBookingTodayLabel,
  scheduleSourceLabel,
  upcomingGroup,
  venueTodayStatus,
} from "./venueToday";

const week = (start: string, end: string): EffectiveVenueHour[] =>
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
    weekday,
    start_time: start,
    end_time: end,
  }));

describe("venueToday", () => {
  it("resume o horário efetivo por faixas de dias iguais", () => {
    expect(effectiveHoursSummary([])).toBe("Sem horário cadastrado");
    expect(effectiveHoursSummary(week("08:00:00", "22:00:00"))).toBe("Seg–Dom 08:00–22:00");

    const mixed: EffectiveVenueHour[] = [
      ...week("08:00:00", "22:00:00").slice(0, 5),
      { weekday: 6, start_time: "09:00:00", end_time: "18:00:00" },
      { weekday: 7, start_time: "09:00:00", end_time: "18:00:00" },
    ];
    expect(effectiveHoursSummary(mixed)).toBe("Seg–Sex 08:00–22:00 · Sáb–Dom 09:00–18:00");
  });

  it("mantém múltiplas janelas no mesmo dia", () => {
    const hours: EffectiveVenueHour[] = [
      { weekday: 1, start_time: "08:00:00", end_time: "12:00:00" },
      { weekday: 1, start_time: "14:00:00", end_time: "20:00:00" },
    ];
    expect(effectiveHoursSummary(hours)).toBe("Seg 08:00–12:00, 14:00–20:00 · Ter–Dom Fechado");
  });

  it("descreve aberto, fechado e sem expediente no fuso do estabelecimento", () => {
    const base = {
      schedule_source: "business_hours" as const,
      effective_hours: week("08:00:00", "22:00:00"),
      timezone: "America/Sao_Paulo",
    };
    expect(
      venueTodayStatus({
        ...base,
        open_now: true,
        closes_at: "2026-12-28T01:00:00Z", // 22:00 em São Paulo
        next_open_at: null,
      }),
    ).toEqual({ kind: "open", label: "Aberto agora - fecha 22:00" });

    expect(
      venueTodayStatus({
        ...base,
        open_now: false,
        closes_at: null,
        next_open_at: "2026-12-29T09:00:00Z", // terça 06:00 em São Paulo
      }),
    ).toEqual({ kind: "closed", label: "Fechado - abre ter. 06:00" });

    expect(
      venueTodayStatus({
        schedule_source: "none",
        effective_hours: [],
        open_now: false,
        closes_at: null,
        next_open_at: null,
        timezone: "America/Sao_Paulo",
      }),
    ).toEqual({ kind: "unscheduled", label: "Sem expediente cadastrado" });
  });

  it("mostra a próxima reserva de hoje com horário local e quadra", () => {
    const booking = {
      id: "booking-1",
      starts_at: "2026-12-28T22:00:00Z", // 19:00 em São Paulo
      ends_at: "2026-12-28T23:00:00Z",
      space_id: "space-1",
      space_name: "Quadra 1",
    };
    expect(
      nextBookingTodayLabel({ timezone: "America/Sao_Paulo", next_booking_today: booking }),
    ).toBe("Próxima reserva hoje: 19:00 - Quadra 1");
    expect(nextBookingTodayLabel({ timezone: "America/Sao_Paulo", next_booking_today: null })).toBe(
      "Sem reservas hoje",
    );
  });

  it("agrupa reservas em Hoje, Amanhã e Esta semana pelo fuso do estabelecimento", () => {
    const now = new Date("2026-12-28T15:00:00Z"); // segunda 12:00 em São Paulo
    expect(upcomingGroup("2026-12-28T22:00:00Z", "America/Sao_Paulo", now)).toBe("Hoje");
    // 23:00 de segunda em São Paulo, embora já seja terça em UTC.
    expect(upcomingGroup("2026-12-29T02:00:00Z", "America/Sao_Paulo", now)).toBe("Hoje");
    expect(upcomingGroup("2026-12-29T15:00:00Z", "America/Sao_Paulo", now)).toBe("Amanhã");
    expect(upcomingGroup("2026-12-31T15:00:00Z", "America/Sao_Paulo", now)).toBe("Esta semana");
    expect(upcomingGroup("2027-01-06T15:00:00Z", "America/Sao_Paulo", now)).toBeNull();
    expect(upcomingGroup("2026-12-27T15:00:00Z", "America/Sao_Paulo", now)).toBeNull();
    expect(upcomingGroup("inválida", "America/Sao_Paulo", now)).toBeNull();
  });

  it("rotula a origem do horário efetivo", () => {
    expect(scheduleSourceLabel({ schedule_source: "business_hours" })).toBe("Expediente comercial");
    expect(scheduleSourceLabel({ schedule_source: "availability" })).toBe("Agenda das quadras");
    expect(scheduleSourceLabel({ schedule_source: "none" })).toBe("Sem expediente cadastrado");
  });
});
