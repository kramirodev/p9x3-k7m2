import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  Booking,
  CommissionResponse,
  Organization,
  OrganizationFinancialSummary,
  Receivable,
  Venue,
} from "../../types";
import { queryKeys } from "../../lib/query";
import { OverviewPanel } from "./OverviewPanel";

const organization: Organization = {
  id: "org-1",
  name: "Arena Tijuca",
  status: "active",
  role: "OWNER",
  cnpj: "11222333000181",
  cnpj_status: "ATIVA",
  verification_status: "verified",
  cnpj_verified_at: "2026-11-01T12:00:00Z",
  cnpj_next_check_at: "2026-11-08T12:00:00Z",
  payout_ready: true,
  payout_status: "active",
  pix_key_type: "cnpj",
  pix_key_masked: "****0001",
  created_at: "2026-11-01T12:00:00Z",
  updated_at: "2026-11-01T12:00:00Z",
};

const venue: Venue = {
  id: "venue-1",
  organization_id: "org-1",
  venue_id: null,
  name: "Quadra Central",
  city: "Rio de Janeiro",
  state: "RJ",
  address_line: null,
  latitude: null,
  longitude: null,
  postal_code: null,
  geocoding_source: null,
  geocoding_precision: null,
  geocoded_at: null,
  timezone: "America/Sao_Paulo",
  status: "active",
  schedule_source: "business_hours",
  effective_hours: [
    { weekday: 1, start_time: "08:00:00", end_time: "22:00:00" },
    { weekday: 2, start_time: "08:00:00", end_time: "22:00:00" },
    { weekday: 3, start_time: "08:00:00", end_time: "22:00:00" },
    { weekday: 4, start_time: "08:00:00", end_time: "22:00:00" },
    { weekday: 5, start_time: "08:00:00", end_time: "22:00:00" },
    { weekday: 6, start_time: "08:00:00", end_time: "22:00:00" },
    { weekday: 7, start_time: "08:00:00", end_time: "22:00:00" },
  ],
  open_now: true,
  closes_at: "2026-12-15T22:00:00Z",
  next_open_at: null,
  next_booking_today: null,
  created_at: "2026-11-01T12:00:00Z",
  updated_at: "2026-11-01T12:00:00Z",
};

function booking(overrides: Partial<Booking>): Booking {
  return {
    id: "booking-1",
    lobby_id: "lobby-1",
    organization_id: "org-1",
    organization_venue_id: "venue-1",
    venue_space_id: "space-1",
    organization_venue_name: "Quadra Central",
    venue_space_name: "Quadra 1",
    format_id: "format-1",
    format_name: "Futebol 2x2",
    band_code: "economica_dia",
    band_label: "Econômica dia",
    tickets_per_seat: 6,
    status: "REQUESTED",
    starts_at: "2026-12-15T18:00:00Z",
    ends_at: "2026-12-15T19:00:00Z",
    price_cents: 40000,
    currency: "BRL",
    seats: 4,
    policy_version: "v1",
    cancellation_policy: "full_refund_until_confirmed",
    response_due_at: null,
    payment_due_at: null,
    hold_expires_at: null,
    accepted_at: null,
    confirmed_at: null,
    cancelled_at: null,
    expired_at: null,
    completed_at: null,
    presence_closed_at: null,
    players_per_team: null,
    formation_note: null,
    cancellation_reason: null,
    created_at: "2026-12-01T12:00:00Z",
    updated_at: "2026-12-01T12:00:00Z",
    participants: [],
    timers: [],
    hold: null,
    payments: [],
    timezone: "America/Sao_Paulo",
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const nextRelease: Receivable = {
  booking_id: "booking-3",
  release_id: "release-3",
  amount_cents: 40000,
  status: "PENDING",
  eligible_at: "2099-12-12T18:00:00Z",
  released_at: null,
  starts_at: "2099-12-12T16:00:00Z",
  ends_at: "2099-12-12T18:00:00Z",
  has_open_dispute: false,
  dispute_id: null,
  venue_price_cents: 40000,
  fee_cents: 0,
  total_cents: 40000,
  receipt_reference: null,
  dispute_deadline: "2099-12-15T18:00:00Z",
  reason: null,
  timezone: "America/Sao_Paulo",
};

function stubApi({
  org = organization,
  requestedTotal = 2,
  confirmedTotal = 3,
  commissionError = false,
  failedCents = 0,
  pendingReleaseCents = 40000,
  nextPendingRelease = nextRelease,
  failAll = false,
  venues = [venue],
  upcomingBookings,
}: {
  org?: Organization;
  requestedTotal?: number;
  confirmedTotal?: number;
  commissionError?: boolean;
  failedCents?: number;
  pendingReleaseCents?: number;
  nextPendingRelease?: Receivable | null;
  failAll?: boolean;
  venues?: Venue[];
  upcomingBookings?: Booking[];
} = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://joga.local");
    if (failAll) return jsonResponse({ detail: { code: "boom" } }, 500);
    if (url.pathname === "/api/v1/organizations/org-1") return jsonResponse(org);
    if (url.pathname.endsWith("/members")) return jsonResponse({ members: [] });
    if (url.pathname.endsWith("/venues")) return jsonResponse({ venues });
    if (url.pathname.endsWith("/bookings")) {
      const status = url.searchParams.get("status");
      const total = status === "CONFIRMED" ? confirmedTotal : requestedTotal;
      const bookings =
        status === "CONFIRMED" && upcomingBookings
          ? upcomingBookings
          : total === 0
            ? []
            : status === "CONFIRMED"
              ? [booking({ id: "booking-2", status: "CONFIRMED" })]
              : [booking({ id: "booking-1", status: "REQUESTED" })];
      return jsonResponse({
        bookings,
        total,
        limit: 50,
        offset: 0,
      });
    }
    if (url.pathname.endsWith("/financial/commission")) {
      if (commissionError) return jsonResponse({ detail: { code: "boom" } }, 500);
      return jsonResponse({
        rows: [],
        totals: {
          bookings: 1,
          venue_price_cents: 40000,
          total_cents: 48000,
        },
        limit: 1,
        offset: 0,
      });
    }
    if (url.pathname.endsWith("/financial/summary")) {
      return jsonResponse({
        charged_cents: 48000,
        paid_cents: 48000,
        refunded_cents: 0,
        pending_cents: 0,
        released_cents: 12000,
        pending_release_cents: pendingReleaseCents,
        reversed_cents: 0,
        failed_cents: failedCents,
        disputed_cents: 5000,
        venue_price_cents: 40000,
        payments: 1,
        refunds: 0,
      });
    }
    if (url.pathname.endsWith("/financial/receivables")) {
      const limit = Number(url.searchParams.get("limit") ?? 50);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const receivables = nextPendingRelease ? [nextPendingRelease] : [];
      return jsonResponse({
        receivables: offset >= receivables.length ? [] : receivables.slice(offset, offset + limit),
        total: receivables.length,
        limit,
        offset,
      });
    }
    return jsonResponse({ detail: { code: "not_found" } }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderOverview(
  props: Partial<Parameters<typeof OverviewPanel>[0]> = {},
  seed?: (client: QueryClient) => void,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  seed?.(queryClient);
  const onOpenTab = vi.fn();
  const onVerify = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <OverviewPanel
          organization={props.organization ?? organization}
          canVerify={props.canVerify ?? true}
          onVerify={props.onVerify ?? onVerify}
          onOpenTab={props.onOpenTab ?? onOpenTab}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onOpenTab, onVerify };
}

describe("OverviewPanel — visão geral da organização", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mostra os quatro KPIs com dados do servidor", async () => {
    stubApi();
    renderOverview();

    const requested = await screen.findByRole("button", { name: /Solicitações para responder/ });
    expect(await within(requested).findByText("2")).toBeInTheDocument();
    const confirmed = screen.getByRole("button", { name: /Reservas confirmadas/ });
    expect(await within(confirmed).findByText("3")).toBeInTheDocument();
    const revenue = screen.getByRole("button", { name: /Valor do espaço confirmado em/ });
    expect(await within(revenue).findByText("R$ 400,00")).toBeInTheDocument();
    const pending = screen.getByRole("button", { name: /Repasses a liberar/ });
    expect(await within(pending).findByText("R$ 400,00")).toBeInTheDocument();
    expect(within(pending).getByText(/Próximo em .*12\/12\/2099/)).toBeInTheDocument();
    expect(screen.queryByText("A receber")).not.toBeInTheDocument();
  });

  it("mostra 'Sem repasse agendado' quando não há saldo pendente", async () => {
    stubApi({ pendingReleaseCents: 0, nextPendingRelease: null });
    renderOverview();

    const pending = await screen.findByRole("button", { name: /Repasses a liberar/ });
    expect(await within(pending).findByText(/Sem repasse agendado/)).toBeInTheDocument();
    expect(within(pending).getByText("R$ 0,00")).toBeInTheDocument();
  });

  it("não promete data futura para um repasse que já está elegível", async () => {
    stubApi({
      nextPendingRelease: { ...nextRelease, eligible_at: "2020-01-10T12:00:00Z" },
    });
    renderOverview();

    const pending = await screen.findByRole("button", { name: /Repasses a liberar/ });
    expect(await within(pending).findByText(/Elegível desde .*10\/01\/2020/)).toBeInTheDocument();
    expect(within(pending).queryByText(/Próximo em/)).not.toBeInTheDocument();
  });

  it("nomeia o KPI com o indicador e o número e expõe a definição à parte", async () => {
    stubApi();
    renderOverview();

    const requested = await screen.findByRole("button", {
      name: "Solicitações para responder 2",
    });
    expect(requested).toHaveAccessibleDescription("Reservas aguardando a sua resposta");
  });

  it("mostra o horário da última atualização e o estado de refetch acessível", async () => {
    stubApi();
    renderOverview();

    expect((await screen.findAllByText(/Atualizado às \d{2}:\d{2}/)).length).toBeGreaterThan(0);
    for (const status of screen.getAllByRole("status")) {
      expect(status).toHaveAttribute("aria-live", "polite");
    }
  });

  it("não inventa horário de atualização quando nenhuma consulta responde", async () => {
    stubApi({ failAll: true });
    renderOverview();

    const revenue = await screen.findByRole("button", {
      name: /Valor do espaço confirmado em/,
    });
    await waitFor(() => expect(within(revenue).getByText("—")).toBeInTheDocument());
    expect(screen.queryByText(/Atualizado às/)).not.toBeInTheDocument();
  });

  it("não repete solicitações na fila de atenção: elas ficam só no KPI acionável", async () => {
    stubApi({ requestedTotal: 2, failedCents: 18000 });
    renderOverview();

    const requested = await screen.findByRole("button", {
      name: "Solicitações para responder 2",
    });
    expect(requested).toBeInTheDocument();
    expect(screen.queryByText(/solicitações aguardando resposta/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Responder" })).not.toBeInTheDocument();

    const attention = document.querySelector(".overview-attention") as HTMLElement;
    expect(within(attention).getByText("R$ 180,00 em repasse com falha")).toBeInTheDocument();
    expect(within(attention).queryByText(/solicita/)).not.toBeInTheDocument();
  });

  it("abre a aba de reservas ao acionar o KPI de solicitações, já com o filtro", async () => {
    stubApi();
    const { onOpenTab } = renderOverview();
    const user = userEvent.setup();

    const requested = await screen.findByRole("button", { name: /Solicitações para responder/ });
    await user.click(requested);
    expect(onOpenTab).toHaveBeenCalledWith("bookings", { status: "REQUESTED" });
  });

  it("leva o período das confirmadas e o filtro dos repasses para a URL", async () => {
    stubApi();
    const { onOpenTab } = renderOverview();
    const user = userEvent.setup();

    const confirmed = await screen.findByRole("button", { name: /Reservas confirmadas/ });
    await user.click(confirmed);
    expect(onOpenTab).toHaveBeenCalledWith("bookings", {
      status: "CONFIRMED",
      from: expect.any(String),
      to: expect.any(String),
    });

    const pending = screen.getByRole("button", { name: /Repasses a liberar/ });
    await waitFor(() => expect(pending).toBeEnabled());
    await user.click(pending);
    expect(onOpenTab).toHaveBeenCalledWith("financial", {
      receivableStatus: "PENDING",
      receivableFocus: "1",
    });
    expect(within(pending).getByText("Ver datas de liberação")).toBeInTheDocument();
  });

  it("abre as próximas reservas já filtradas por período e status", async () => {
    stubApi();
    const { onOpenTab } = renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Ver todas" }));

    expect(onOpenTab).toHaveBeenCalledWith("bookings", {
      status: "CONFIRMED",
      from: expect.any(String),
      to: expect.any(String),
    });
  });

  it("usa o frescor da consulta de cada bloco, não o maior carimbo global", async () => {
    const at = (hour: number, minute: number) => new Date(2020, 0, 1, hour, minute).getTime();
    const summaryData: OrganizationFinancialSummary = {
      charged_cents: 48000,
      paid_cents: 48000,
      refunded_cents: 0,
      pending_cents: 0,
      released_cents: 12000,
      pending_release_cents: 40000,
      reversed_cents: 0,
      failed_cents: 0,
      disputed_cents: 5000,
      venue_price_cents: 40000,
      payments: 1,
      refunds: 0,
    };
    const commissionData: CommissionResponse = {
      rows: [],
      totals: {
        bookings: 1,
        venue_price_cents: 40000,
        total_cents: 48000,
      },
      limit: 1,
      offset: 0,
    };
    stubApi();
    renderOverview({}, (client) => {
      const now = new Date();
      const monthFrom = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).toISOString();
      const monthTo = new Date(
        now.getFullYear(),
        now.getMonth() + 1,
        0,
        23,
        59,
        59,
        999,
      ).toISOString();
      client.setQueryData(queryKeys.financialSummary("org-1"), summaryData, {
        updatedAt: at(9, 2),
      });
      client.setQueryData(
        [...queryKeys.commission("org-1", monthFrom, monthTo), 1],
        commissionData,
        { updatedAt: at(9, 0) },
      );
    });

    await screen.findByText(/Tudo em dia/);

    const kpis = document.querySelector(".overview-kpis") as HTMLElement;
    // O KPI agrega três consultas: vale o carimbo mais antigo (comissão, 09:00),
    // nunca o mais novo delas (resumo, 09:02).
    expect(await within(kpis).findByText("Atualizado às 09:00")).toBeInTheDocument();
    expect(within(kpis).queryByText("Atualizado às 09:02")).not.toBeInTheDocument();

    const summaryHeading = screen.getByRole("heading", { name: "Resumo financeiro da quadra" });
    const summaryActions = summaryHeading
      .closest(".section-heading")
      ?.querySelector(".section-heading__actions") as HTMLElement;
    expect(await within(summaryActions).findByText("Atualizado às 09:02")).toBeInTheDocument();
  });

  it("mostra traço no KPI quando a consulta falha sem derrubar a página", async () => {
    stubApi({ commissionError: true });
    renderOverview();

    const revenue = await screen.findByRole("button", {
      name: /Valor do espaço confirmado em/,
    });
    await waitFor(() => expect(within(revenue).getByText("—")).toBeInTheDocument());
    expect(screen.getByRole("heading", { name: "Próximas reservas" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Estabelecimentos" })).toBeInTheDocument();
  });

  it("lista pendências de repasse e CNPJ e permite iniciar a verificação", async () => {
    const pendingOrg: Organization = {
      ...organization,
      payout_ready: false,
      verification_status: "pending",
      cnpj: null,
      cnpj_status: null,
    };
    stubApi({ org: pendingOrg });
    const { onVerify } = renderOverview({ organization: pendingOrg });
    const user = userEvent.setup();

    expect(await screen.findByText("Destino de repasse não configurado")).toBeInTheDocument();
    expect(screen.getByText("CNPJ ainda não verificado")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Verificar CNPJ" }));
    expect(onVerify).toHaveBeenCalled();
  });

  it("mostra 'Tudo em dia' quando não há pendências", async () => {
    stubApi({ requestedTotal: 0 });
    renderOverview();

    expect(await screen.findByText(/Tudo em dia/)).toBeInTheDocument();
  });

  it("inclui repasse com falha na atenção e leva o filtro FAILED", async () => {
    stubApi({ requestedTotal: 0, failedCents: 18000 });
    const { onOpenTab } = renderOverview();
    const user = userEvent.setup();

    expect(await screen.findByText("R$ 180,00 em repasse com falha")).toBeInTheDocument();
    expect(screen.queryByText(/Tudo em dia/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Conferir no financeiro" }));
    expect(onOpenTab).toHaveBeenCalledWith("financial", { receivableStatus: "FAILED" });
  });

  it("não anuncia repasse com falha quando o valor é zero", async () => {
    stubApi({ requestedTotal: 0, failedCents: 0 });
    renderOverview();

    expect(await screen.findByText(/Tudo em dia/)).toBeInTheDocument();
    expect(screen.queryByText(/em repasse com falha/)).not.toBeInTheDocument();
  });

  it("leva às contestações abertas a partir do resumo financeiro", async () => {
    stubApi();
    const { onOpenTab } = renderOverview();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Ver contestações" }));
    expect(onOpenTab).toHaveBeenCalledWith("financial", { disputeStatus: "OPEN" });
  });

  it("no celular mostra atenção, depois Hoje e o resumo", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    stubApi();
    renderOverview();

    expect(await screen.findByText(/Tudo em dia/)).toBeInTheDocument();

    const attention = document.querySelector(".overview-attention");
    const today = document.querySelector(".overview-today");
    const kpis = document.querySelector(".overview-kpis");
    expect(attention).not.toBeNull();
    expect(today).not.toBeNull();
    expect(kpis).not.toBeNull();
    expect(
      attention!.compareDocumentPosition(today!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(today!.compareDocumentPosition(kpis!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("no desktop mantém o resumo antes de Hoje e da fila de atenção", async () => {
    stubApi();
    renderOverview();

    expect(await screen.findByText(/Tudo em dia/)).toBeInTheDocument();

    const attention = document.querySelector(".overview-attention");
    const today = document.querySelector(".overview-today");
    const kpis = document.querySelector(".overview-kpis");
    expect(attention).not.toBeNull();
    expect(today).not.toBeNull();
    expect(kpis).not.toBeNull();
    expect(
      kpis!.compareDocumentPosition(attention!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      today!.compareDocumentPosition(attention!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  function spDateTime(daysFromNow: number, hour: number): string {
    const todayKey = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const [year, month, day] = todayKey.split("-").map(Number);
    // America/Sao_Paulo é UTC-3 (sem horário de verão desde 2019).
    return new Date(Date.UTC(year!, month! - 1, day! + daysFromNow, hour + 3, 0, 0)).toISOString();
  }

  it("mostra Hoje por estabelecimento com status, próxima reserva e atalho para definir", async () => {
    const todayBooking = booking({
      id: "booking-today",
      status: "CONFIRMED",
      starts_at: "2026-12-28T22:00:00Z",
      ends_at: "2026-12-28T23:00:00Z",
    });
    const venues: Venue[] = [
      {
        ...venue,
        id: "open",
        name: "Arena Aberta",
        open_now: true,
        closes_at: "2026-12-28T01:00:00Z",
        next_open_at: null,
        next_booking_today: {
          id: todayBooking.id,
          starts_at: todayBooking.starts_at,
          ends_at: todayBooking.ends_at,
          space_id: todayBooking.venue_space_id,
          space_name: "Quadra 1",
        },
      },
      {
        ...venue,
        id: "closed",
        name: "Arena Fechada",
        open_now: false,
        closes_at: null,
        next_open_at: "2026-12-29T09:00:00Z",
        next_booking_today: null,
      },
      {
        ...venue,
        id: "none",
        name: "Arena Sem Horário",
        status: "inactive",
        schedule_source: "none",
        effective_hours: [],
        open_now: false,
        closes_at: null,
        next_open_at: null,
        next_booking_today: null,
      },
    ];
    stubApi({ venues });
    renderOverview();

    const todaySection = (await screen.findByRole("heading", { name: "Hoje" })).closest(
      "section",
    ) as HTMLElement;
    expect(await within(todaySection).findByText("Aberto agora - fecha 22:00")).toBeInTheDocument();
    expect(
      within(todaySection).getByText("Próxima reserva hoje: 19:00 - Quadra 1"),
    ).toBeInTheDocument();
    expect(within(todaySection).getByText("Fechado - abre ter. 06:00")).toBeInTheDocument();
    expect(within(todaySection).getByText("Sem expediente cadastrado")).toBeInTheDocument();
    expect(within(todaySection).getAllByText("Sem reservas hoje")).toHaveLength(2);
    const defineLink = within(todaySection).getByRole("link", { name: "Definir" });
    expect(defineLink).toHaveAttribute(
      "href",
      "/organizations/org-1/venues/none?tab=spaces&section=hours",
    );

    // A lista de estabelecimentos usa o mesmo status de hoje e deixa Ativo/Inativo secundário.
    const venuesSection = screen
      .getByRole("heading", { name: "Estabelecimentos" })
      .closest("section") as HTMLElement;
    expect(within(venuesSection).getByText("Aberto agora - fecha 22:00")).toBeInTheDocument();
    expect(within(venuesSection).getAllByText("Ativo")).toHaveLength(2);
    expect(within(venuesSection).getByText("Inativo")).toBeInTheDocument();
  });

  it("agrupa próximas reservas em Hoje, Amanhã e Esta semana sem coluna Status", async () => {
    const upcoming: Booking[] = [
      booking({
        id: "week",
        status: "CONFIRMED",
        starts_at: spDateTime(3, 12),
        ends_at: spDateTime(3, 13),
        organization_venue_name: "Arena da Semana",
      }),
      booking({
        id: "today",
        status: "CONFIRMED",
        starts_at: spDateTime(0, 12),
        ends_at: spDateTime(0, 13),
        organization_venue_name: "Arena Hoje",
      }),
      booking({
        id: "tomorrow",
        status: "CONFIRMED",
        starts_at: spDateTime(1, 12),
        ends_at: spDateTime(1, 13),
        organization_venue_name: "Arena Amanhã",
      }),
      booking({
        id: "outside",
        status: "CONFIRMED",
        starts_at: spDateTime(9, 12),
        ends_at: spDateTime(9, 13),
        organization_venue_name: "Arena Fora da Semana",
      }),
    ];
    stubApi({ upcomingBookings: upcoming, confirmedTotal: upcoming.length });
    renderOverview();

    const section = (await screen.findByRole("heading", { name: "Próximas reservas" })).closest(
      "section",
    ) as HTMLElement;
    await within(section).findByText("Arena Hoje");

    const groups = Array.from(section.querySelectorAll(".upcoming-group__title")).map(
      (item) => item.textContent,
    );
    expect(groups).toEqual(["Hoje", "Amanhã", "Esta semana"]);
    expect(within(section).getByText("Arena Hoje")).toBeInTheDocument();
    expect(within(section).getByText("Arena Amanhã")).toBeInTheDocument();
    expect(within(section).getByText("Arena da Semana")).toBeInTheDocument();
    expect(within(section).queryByText("Arena Fora da Semana")).not.toBeInTheDocument();
    expect(within(section).queryByRole("columnheader", { name: "Status" })).not.toBeInTheDocument();
  });
});
