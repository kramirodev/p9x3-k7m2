import { describe, expect, it } from "vitest";

import type { AutomationHealthResponse } from "../types";
import { cycleLead } from "./automation";

function health(overrides: Partial<AutomationHealthResponse> = {}): AutomationHealthResponse {
  return {
    status: "ok",
    checked_at: "2026-12-26T15:10:00Z",
    interval_seconds: 300,
    routine_timeout_seconds: 45,
    stale_after_seconds: 900,
    cycle: {
      job: "cycle.run",
      status: "finished",
      last_event_at: "2026-12-26T15:08:00Z",
      last_run_at: "2026-12-26T15:08:00Z",
      duration_ms: 800,
      stale: false,
      stale_after_seconds: 900,
      details: {},
    },
    routines: [],
    ...overrides,
  };
}

describe("cycleLead", () => {
  it("lidera com o ciclo em dia e o tempo desde a última execução", () => {
    expect(cycleLead(health())).toEqual({
      title: "Ciclo em dia",
      detail: "Última execução há 2 min.",
      tone: "success",
    });
  });

  it("destaca atenção quando o servidor marca o ciclo com pendência", () => {
    expect(cycleLead(health({ status: "attention" }))).toEqual({
      title: "Atenção: rotina atrasada",
      detail: "Última execução há 2 min.",
      tone: "warning",
    });
  });

  it("avisa sem execução recente quando o ciclo está atrasado", () => {
    const lead = cycleLead(
      health({
        status: "attention",
        cycle: { ...health().cycle, stale: true, last_run_at: "2026-12-26T15:00:00Z" },
      }),
    );
    expect(lead.title).toBe("Sem execução recente");
    expect(lead.tone).toBe("warning");
    expect(lead.detail).toMatch(/^Último sinal em /);
  });

  it("avisa sem execução recente quando o ciclo nunca rodou", () => {
    const lead = cycleLead(
      health({
        status: "attention",
        cycle: {
          ...health().cycle,
          status: "never",
          stale: true,
          last_event_at: null,
          last_run_at: null,
        },
      }),
    );
    expect(lead).toEqual({
      title: "Sem execução recente",
      detail: "O ciclo automático ainda não rodou.",
      tone: "warning",
    });
  });

  it("formata execuções com horas e dias de distância", () => {
    expect(cycleLead(health({ checked_at: "2026-12-26T18:10:00Z" })).detail).toBe(
      "Última execução há 3 h 2 min.",
    );
    expect(cycleLead(health({ checked_at: "2026-12-29T15:10:00Z" })).detail).toBe(
      "Última execução há 3 dias.",
    );
  });
});
