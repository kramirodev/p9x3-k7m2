import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { AuthContext } from "../lib/auth-context";
import { ToastProvider } from "../components/ui/Toast";
import type { Organization, Role, Venue, VenuePhoto, VenueSpace } from "../types";
import { VenuePage } from "./VenuePage";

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
  name: "Arena Centro",
  city: "Rio de Janeiro",
  state: "RJ",
  address_line: null,
  latitude: -22.9,
  longitude: -43.2,
  postal_code: null,
  geocoding_source: null,
  geocoding_precision: "manual",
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

const space: VenueSpace = {
  id: "space-1",
  venue_id: "venue-1",
  name: "Quadra 1",
  description: "Coberta",
  is_covered: true,
  status: "active",
  sports: [{ id: "sport-1", slug: "futebol", name: "Futebol" }],
  created_at: "2026-11-01T12:00:00Z",
  updated_at: "2026-11-01T12:00:00Z",
};

const photo: VenuePhoto = {
  id: "photo-1",
  venue_id: "venue-1",
  space_id: "space-1",
  status: "PENDING",
  content_type: "image/jpeg",
  size_bytes: 1200,
  width: 800,
  height: 600,
  caption: "Quadra coberta",
  rejection_reason: null,
  reviewed_by: null,
  reviewed_at: null,
  created_at: "2026-11-01T12:00:00Z",
  content_url: "/api/v1/organizations/org-1/venues/venue-1/photos/photo-1/content",
  can_review: false,
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function stubApi(role: Role, canReview: boolean) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/photos/photo-1/content")) {
      return new Response(new Blob([Uint8Array.from([0xff, 0xd8, 0xff])]), {
        status: 200,
        headers: { "Content-Type": "image/jpeg" },
      });
    }
    if (url.endsWith("/api/v1/organizations/org-1")) {
      return jsonResponse({ ...organization, role });
    }
    if (url.endsWith("/api/v1/organizations/org-1/venues/venue-1")) {
      return jsonResponse(venue);
    }
    if (url.endsWith("/venues/venue-1/spaces")) {
      return jsonResponse({ spaces: [space] });
    }
    if (url.endsWith("/api/v1/sports")) {
      return jsonResponse({
        sports: [
          {
            id: "sport-1",
            slug: "futebol",
            name: "Futebol",
            formats: [{ id: "format-1", slug: "futebol-5x5", name: "Futebol 5x5" }],
          },
        ],
      });
    }
    if (url.endsWith("/venues/venue-1/photos")) {
      return jsonResponse({ photos: [photo], can_review: canReview });
    }
    if (url.includes("/availability")) return jsonResponse({ availability: [] });
    if (url.includes("/blackouts")) return jsonResponse({ blackouts: [] });
    if (url.endsWith("/business-hours")) {
      return jsonResponse({
        business_hours: [{ id: "hour-1", weekday: 1, opens_at: "08:00:00", closes_at: "22:00:00" }],
      });
    }
    if (url.endsWith("/closures")) return jsonResponse({ closures: [] });
    if (url.endsWith("/api/v1/pricing/bands")) return jsonResponse({ bands: [] });
    return jsonResponse({ detail: { code: "not_found" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderPage(initialEntry = "/organizations/org-1/venues/venue-1") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <AuthContext.Provider
            value={{
              user: { id: "user-1", status: "active" },
              capabilities: [],
              loading: false,
              sessionExpired: false,
              signIn: vi.fn(),
              signOut: vi.fn(),
            }}
          >
            <Routes>
              <Route
                path="/organizations/:organizationId/venues/:venueId"
                element={<VenuePage />}
              />
            </Routes>
          </AuthContext.Provider>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("VenuePage — quadras, agenda e fotos", () => {
  it("operador vê quadras/agenda e não vê controles de revisão", async () => {
    stubApi("OPERATOR", false);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("heading", { name: "Arena Centro" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Quadra 1/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar modalidades" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Agenda semanal" })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Fotos/ }));
    expect((await screen.findAllByText("Em revisão")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Aprovar" })).not.toBeInTheDocument();
  });

  it("proprietário vê aprovação e rejeição de fotos", async () => {
    stubApi("OWNER", true);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("heading", { name: "Arena Centro" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Fotos/ }));

    expect(await screen.findByRole("button", { name: "Aprovar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rejeitar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remover" })).toBeInTheDocument();
  });

  it("mostra o horário efetivo no cabeçalho e foca o expediente pelo atalho", async () => {
    stubApi("OWNER", true);
    const user = userEvent.setup();
    renderPage();

    expect(
      await screen.findByText("Horário de funcionamento: Seg–Dom 08:00–22:00"),
    ).toBeInTheDocument();
    const shortcut = screen.getByRole("link", { name: "Editar expediente" });
    expect(shortcut).toHaveAttribute(
      "href",
      "/organizations/org-1/venues/venue-1?tab=spaces&section=hours",
    );

    await user.click(shortcut);
    const hours = document.getElementById("venue-business-hours") as HTMLElement;
    await waitFor(() => expect(hours).toHaveFocus());
    expect(hours).toHaveClass("card--focused");
    expect(
      screen.getByRole("heading", {
        name: "Horário de funcionamento (expediente e fechamentos)",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Como funciona").closest("details")).not.toHaveAttribute("open");
  });
});
