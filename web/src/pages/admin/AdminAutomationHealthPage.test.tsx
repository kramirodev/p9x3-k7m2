import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  AutomationHealthResponse,
  AutomationRoutineHealth,
  AutomationRoutineStatus,
} from "../../types";
import { AdminAutomationHealthPage } from "./AdminAutomationHealthPage";

const CHECKED_AT = "2026-12-26T15:10:00Z";

function routine(
  name: string,
  title: string,
  overrides: Partial<AutomationRoutineHealth> = {},
): AutomationRoutineHealth {
  return {
    name,
    title,
    job: `cycle.${name}`,
    runner: "cycle",
    status: "finished",
    last_event_at: "2026-12-26T15:08:00Z",
    last_run_at: "2026-12-26T15:08:00Z",
    duration_ms: 120,
    error_code: null,
    stale: false,
    stale_after_seconds: 900,
    details: {},
    ...overrides,
  };
}

function healthPayload(
  overrides: Partial<AutomationHealthResponse> = {},
): AutomationHealthResponse {
  return {
    status: "ok",
    checked_at: CHECKED_AT,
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
      details: { routines_total: 3, routines_finished: 3 },
    },
    routines: [
      routine("advance_bookings", "Reservas, presenças e reembolsos"),
      routine("matchmaking", "Matchmaking"),
      routine("advance_matches", "Partidas e resultados"),
      routine("notifications", "Avisos push (worker dedicado)", {
        job: "notification.worker",
        runner: "dedicated",
        status: "finished",
      }),
    ],
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

type FetchHandler = (url: URL, init?: RequestInit) => Response | Promise<Response>;

function stubFetch(handler: FetchHandler) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(new URL(String(input), "http://joga.local"), init),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/admin/automation"]}>
        <Routes>
          <Route path="/admin/automation" element={<AdminAutomationHealthPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function cycleSection(): HTMLElement {
  const heading = screen.getByRole("heading", { name: "Rotinas do ciclo" });
  return heading.closest("section") as HTMLElement;
}

function rowTitles(): string[] {
  return Array.from(cycleSection().querySelectorAll("ul > li")).map(
    (li) => li.querySelector("strong")?.textContent ?? "",
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AdminAutomationHealthPage", () => {
  it("mostra resumo do servidor, intervalo e quando cada rotina rodou", async () => {
    const fetchMock = stubFetch(() => jsonResponse(healthPayload()));
    renderPage();

    expect(await screen.findByText("Ciclo em dia")).toBeInTheDocument();
    expect(screen.getByText("Última execução há 2 min.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Processos automáticos" })).toBeInTheDocument();
    expect(document.title).toContain("Processos automáticos");
    expect(document.title).toContain("JOGA y GESTÃO");
    expect(screen.getByText("A cada 5 min")).toBeInTheDocument();
    expect(screen.getByText("45 s")).toBeInTheDocument();
    expect(screen.getByText("15 min sem concluir")).toBeInTheDocument();

    expect(rowTitles()).toEqual([
      "Reservas, presenças e reembolsos",
      "Matchmaking",
      "Partidas e resultados",
    ]);

    const cycle = cycleSection();
    expect(within(cycle).getAllByText("Em dia")).toHaveLength(3);
    expect(within(cycle).queryByText("Avisos push (worker dedicado)")).not.toBeInTheDocument();

    const dedicatedHeading = screen.getByRole("heading", { name: "Processos dedicados" });
    const dedicatedSection = dedicatedHeading.closest("section") as HTMLElement;
    expect(within(dedicatedSection).getByText("Avisos push (worker dedicado)")).toBeInTheDocument();

    const link = screen.getByRole("link", { name: "Ver registros" });
    expect(link).toHaveAttribute("href", "/admin/observability/events?category=job");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/v1/admin/automation/health");
    expect((init.method ?? "GET").toUpperCase()).toBe("GET");
  });

  it("põe falhas e atrasos primeiro e não vaza campos livres dos detalhes", async () => {
    stubFetch(() =>
      jsonResponse(
        healthPayload({
          status: "attention",
          cycle: {
            ...healthPayload().cycle,
            status: "failed",
            details: { routines_total: 3, routines_failed: 1, message: "token=segredo-jwt" },
          },
          routines: [
            routine("advance_bookings", "Reservas, presenças e reembolsos"),
            routine("matchmaking", "Matchmaking", {
              status: "failed",
              error_code: "matchmaking_failed",
              duration_ms: 77,
              details: {
                reason: "matchmaking_failed",
                message: "senha=segredo-jwt",
                stack: "Traceback segredo-jwt",
              },
            }),
            routine("advance_matches", "Partidas e resultados", { stale: true }),
          ],
        }),
      ),
    );
    renderPage();

    expect(await screen.findByText("Atenção: rotina atrasada")).toBeInTheDocument();
    expect(rowTitles()).toEqual([
      "Matchmaking",
      "Partidas e resultados",
      "Reservas, presenças e reembolsos",
    ]);
    expect(screen.getByText("Falhou")).toBeInTheDocument();
    expect(screen.getByText("Atrasada")).toBeInTheDocument();
    expect(screen.getByText("matchmaking_failed")).toBeInTheDocument();
    expect(screen.getByText(/1 rotina do ciclo precisa de atenção/)).toBeInTheDocument();

    expect(document.body.textContent).not.toContain("segredo-jwt");
    expect(document.body.textContent).not.toContain("Traceback");
  });

  it("não deixa avisos push nunca executado derrubarem o status geral do ciclo", async () => {
    stubFetch(() =>
      jsonResponse(
        healthPayload({
          routines: [
            routine("matchmaking", "Matchmaking"),
            routine("notifications", "Avisos push (worker dedicado)", {
              job: "notification.worker",
              runner: "dedicated",
              status: "never" as AutomationRoutineStatus,
              last_event_at: null,
              last_run_at: null,
              duration_ms: null,
              stale: true,
            }),
          ],
        }),
      ),
    );
    renderPage();

    expect(await screen.findByText("Ciclo em dia")).toBeInTheDocument();
    expect(cycleSection()).not.toHaveTextContent("Avisos push (worker dedicado)");
    const dedicatedSection = screen
      .getByRole("heading", { name: "Processos dedicados" })
      .closest("section") as HTMLElement;
    expect(within(dedicatedSection).getByText("Nunca rodou")).toBeInTheDocument();
    expect(within(dedicatedSection).getByText("Sem registro")).toBeInTheDocument();
  });

  it("trata analytics sem provedor configurado como rotina em dia sem alarme", async () => {
    stubFetch(() =>
      jsonResponse(
        healthPayload({
          routines: [
            routine("analytics_outbox", "Analytics (Outbox -> PostHog)", {
              details: { skipped: true, reason: "provider_not_configured" },
            }),
          ],
        }),
      ),
    );
    renderPage();

    expect(await screen.findByText("Ciclo em dia")).toBeInTheDocument();
    expect(screen.getByText("Em dia")).toBeInTheDocument();
    expect(screen.getByText("Integração de analytics não configurada")).toBeInTheDocument();
  });

  it("mostra estado restrito em 403 sem botão de atualizar inútil", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({ detail: { code: "platform_admin_required", message: "restrito" } }, 403),
    );
    renderPage();

    expect(await screen.findByText("Acesso restrito")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Atualizar" })).not.toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it("permite tentar novamente após falha inicial e recarregar pelo botão Atualizar", async () => {
    let calls = 0;
    stubFetch(() => {
      calls += 1;
      if (calls === 1) {
        return jsonResponse({ detail: { code: "request_failed", message: "erro" } }, 500);
      }
      return jsonResponse(healthPayload());
    });
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText("Ciclo em dia")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Atualizar" }));
    await waitFor(() => expect(calls).toBe(3));
    expect(screen.getByText("Ciclo em dia")).toBeInTheDocument();
  });

  it("lidera com 'Sem execução recente' quando o ciclo está atrasado", async () => {
    stubFetch(() =>
      jsonResponse(
        healthPayload({
          status: "attention",
          cycle: {
            ...healthPayload().cycle,
            status: "finished",
            stale: true,
            last_event_at: "2026-12-26T14:00:00Z",
            last_run_at: "2026-12-26T14:00:00Z",
          },
        }),
      ),
    );
    renderPage();

    const lead = (await screen.findByText("Sem execução recente")).closest(
      ".admin-automation__lead",
    ) as HTMLElement;
    expect(within(lead).getByText(/Último sinal em/)).toBeInTheDocument();
    // A manchete do ciclo aparece antes da lista de rotinas.
    const routinesHeading = screen.getByRole("heading", { name: "Rotinas do ciclo" });
    expect(
      lead.compareDocumentPosition(routinesHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("mostra 'Sem execução recente' quando o ciclo nunca rodou", async () => {
    stubFetch(() =>
      jsonResponse(
        healthPayload({
          status: "attention",
          cycle: {
            ...healthPayload().cycle,
            status: "never",
            stale: true,
            last_event_at: null,
            last_run_at: null,
            duration_ms: null,
          },
        }),
      ),
    );
    renderPage();

    const lead = (await screen.findByText("Sem execução recente")).closest(
      ".admin-automation__lead",
    ) as HTMLElement;
    expect(within(lead).getByText("O ciclo automático ainda não rodou.")).toBeInTheDocument();
  });

  it("mantém os dados visíveis quando a atualização periódica falha", async () => {
    let failNext = false;
    stubFetch(() => {
      if (failNext) {
        return jsonResponse({ detail: { code: "request_failed", message: "erro" } }, 503);
      }
      return jsonResponse(healthPayload());
    });
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Ciclo em dia")).toBeInTheDocument();
    failNext = true;
    await user.click(screen.getByRole("button", { name: "Atualizar" }));

    expect(await screen.findByText(/última leitura concluída com sucesso/)).toBeInTheDocument();
    expect(screen.getByText("Matchmaking")).toBeInTheDocument();
    expect(screen.getByText("Ciclo em dia")).toBeInTheDocument();
  });
});
