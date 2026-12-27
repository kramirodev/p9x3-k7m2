import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildGoogleAuthUrl,
  GOOGLE_AUTH_ENDPOINT,
  GOOGLE_OAUTH_STORAGE_KEY,
  GOOGLE_OAUTH_TTL_MS,
  readGoogleCallback,
  startGoogleRedirect,
} from "./googleAuth";

const NOW = 1_800_000_000_000;

describe("googleAuth", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("monta a URL OIDC pública do Google sem segredo", () => {
    const url = new URL(
      buildGoogleAuthUrl({
        clientId: "web-client.apps.googleusercontent.com",
        redirectUri: "https://painel.example/login",
        state: "state-1",
        nonce: "nonce-1",
      }),
    );
    expect(`${url.origin}${url.pathname}`).toBe(GOOGLE_AUTH_ENDPOINT);
    expect(url.searchParams.get("client_id")).toBe("web-client.apps.googleusercontent.com");
    expect(url.searchParams.get("redirect_uri")).toBe("https://painel.example/login");
    expect(url.searchParams.get("response_type")).toBe("id_token");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("state")).toBe("state-1");
    expect(url.searchParams.get("nonce")).toBe("nonce-1");
    expect(url.searchParams.get("prompt")).toBe("select_account");
    expect(url.searchParams.has("client_secret")).toBe(false);
  });

  it("guarda state, nonce e retorno antes de redirecionar e sanitiza o retorno", () => {
    const assign = vi.fn();
    const url = startGoogleRedirect({
      clientId: "web-client.apps.googleusercontent.com",
      returnTo: "//evil.example",
      redirectUri: "https://painel.example/login",
      now: NOW,
      assign,
    });
    expect(assign).toHaveBeenCalledWith(url);
    const stored = JSON.parse(window.sessionStorage.getItem(GOOGLE_OAUTH_STORAGE_KEY) ?? "{}");
    expect(stored.returnTo).toBe("/");
    expect(stored.createdAt).toBe(NOW);
    expect(stored.state).toHaveLength(43);
    expect(stored.nonce).toHaveLength(43);
    expect(new URL(url).searchParams.get("state")).toBe(stored.state);
    expect(new URL(url).searchParams.get("nonce")).toBe(stored.nonce);
  });

  it("lê o callback válido, devolve o nonce guardado e limpa o armazenamento", () => {
    startGoogleRedirect({
      clientId: "web-client.apps.googleusercontent.com",
      returnTo: "/organizations/org-1?tab=bookings",
      redirectUri: "https://painel.example/login",
      now: NOW,
      assign: vi.fn(),
    });
    const stored = JSON.parse(window.sessionStorage.getItem(GOOGLE_OAUTH_STORAGE_KEY) ?? "{}");

    const result = readGoogleCallback(
      `#id_token=token-123&state=${encodeURIComponent(stored.state)}&token_type=Bearer`,
      NOW + 1000,
    );

    expect(result).toEqual({
      kind: "id_token",
      idToken: "token-123",
      nonce: stored.nonce,
      returnTo: "/organizations/org-1?tab=bookings",
    });
    expect(window.sessionStorage.getItem(GOOGLE_OAUTH_STORAGE_KEY)).toBeNull();
  });

  it("recusa state divergente, retorno expirado e ausência de pending", () => {
    startGoogleRedirect({
      clientId: "web-client.apps.googleusercontent.com",
      returnTo: "/",
      redirectUri: "https://painel.example/login",
      now: NOW,
      assign: vi.fn(),
    });
    expect(readGoogleCallback("#id_token=t&state=errado", NOW + 1000)).toEqual({
      kind: "error",
      message: "Não foi possível confirmar o retorno do Google. Tente novamente.",
    });

    startGoogleRedirect({
      clientId: "web-client.apps.googleusercontent.com",
      returnTo: "/",
      redirectUri: "https://painel.example/login",
      now: NOW,
      assign: vi.fn(),
    });
    const stored = JSON.parse(window.sessionStorage.getItem(GOOGLE_OAUTH_STORAGE_KEY) ?? "{}");
    expect(
      readGoogleCallback(
        `#id_token=t&state=${encodeURIComponent(stored.state)}`,
        NOW + GOOGLE_OAUTH_TTL_MS + 1,
      ),
    ).toEqual({
      kind: "error",
      message: "A entrada com Google expirou. Tente novamente.",
    });

    expect(readGoogleCallback("#id_token=t&state=qualquer", NOW)).toEqual({
      kind: "error",
      message: "Não foi possível confirmar o retorno do Google. Tente novamente.",
    });
  });

  it("trata cancelamento do Google e ignora hash sem parâmetros OAuth", () => {
    expect(readGoogleCallback("", NOW)).toBeNull();
    expect(readGoogleCallback("#secao=topo", NOW)).toBeNull();
    expect(readGoogleCallback("#error=access_denied", NOW)).toEqual({
      kind: "error",
      message: "Entrada com Google cancelada.",
    });
    expect(readGoogleCallback("#error=server_error&state=x", NOW)).toEqual({
      kind: "error",
      message: "Não foi possível entrar com o Google. Tente novamente.",
    });
  });
});
