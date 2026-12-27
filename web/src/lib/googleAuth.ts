import { safeReturnPath } from "./redirect";

/**
 * OAuth OIDC do Google no painel: redirecionamento de página inteira para o
 * endpoint público com `response_type=id_token` (sem Client Secret e sem
 * script de terceiros). O ID token volta no fragmento, é validado pelo backend
 * (assinatura, audiência, validade, e-mail verificado e nonce) e o state é
 * conferido contra o valor guardado em `sessionStorage`.
 */
export const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_OAUTH_STORAGE_KEY = "joga_google_oauth";
export const GOOGLE_OAUTH_TTL_MS = 10 * 60 * 1000;

export interface GoogleAuthRedirectParams {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
}

interface GoogleOAuthPending {
  state: string;
  nonce: string;
  returnTo: string;
  createdAt: number;
}

export type GoogleCallbackResult =
  | { kind: "id_token"; idToken: string; nonce: string; returnTo: string }
  | { kind: "error"; message: string };

export function googleRedirectUri(): string {
  return `${window.location.origin}/login`;
}

export function buildGoogleAuthUrl({
  clientId,
  redirectUri,
  state,
  nonce,
}: GoogleAuthRedirectParams): string {
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "id_token",
    scope: "openid email profile",
    state,
    nonce,
    prompt: "select_account",
  });
  return `${GOOGLE_AUTH_ENDPOINT}?${query.toString()}`;
}

function randomUrlSafeToken(bytes = 32): string {
  const buffer = new Uint8Array(bytes);
  window.crypto.getRandomValues(buffer);
  let binary = "";
  for (const byte of buffer) binary += String.fromCharCode(byte);
  return window.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function readPending(): GoogleOAuthPending | null {
  try {
    const raw = window.sessionStorage.getItem(GOOGLE_OAUTH_STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<GoogleOAuthPending>;
    if (
      typeof value.state !== "string" ||
      typeof value.nonce !== "string" ||
      typeof value.returnTo !== "string" ||
      typeof value.createdAt !== "number"
    ) {
      return null;
    }
    return {
      state: value.state,
      nonce: value.nonce,
      returnTo: value.returnTo,
      createdAt: value.createdAt,
    };
  } catch {
    return null;
  }
}

function clearPending(): void {
  try {
    window.sessionStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEY);
  } catch {
    // sessionStorage indisponível: nada a limpar.
  }
}

export function startGoogleRedirect({
  clientId,
  returnTo,
  redirectUri = googleRedirectUri(),
  now = Date.now(),
  assign = (url: string) => window.location.assign(url),
}: {
  clientId: string;
  returnTo: string;
  redirectUri?: string;
  now?: number;
  assign?: (url: string) => void;
}): string {
  const state = randomUrlSafeToken();
  const nonce = randomUrlSafeToken();
  const pending: GoogleOAuthPending = {
    state,
    nonce,
    returnTo: safeReturnPath(returnTo),
    createdAt: now,
  };
  window.sessionStorage.setItem(GOOGLE_OAUTH_STORAGE_KEY, JSON.stringify(pending));
  const url = buildGoogleAuthUrl({ clientId, redirectUri, state, nonce });
  assign(url);
  return url;
}

export function readGoogleCallback(hash: string, now = Date.now()): GoogleCallbackResult | null {
  if (!hash) return null;
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  if (!params.has("id_token") && !params.has("error") && !params.has("state")) {
    return null;
  }
  const pending = readPending();
  clearPending();
  const oauthError = params.get("error");
  if (oauthError) {
    return {
      kind: "error",
      message:
        oauthError === "access_denied"
          ? "Entrada com Google cancelada."
          : "Não foi possível entrar com o Google. Tente novamente.",
    };
  }
  const state = params.get("state");
  const idToken = params.get("id_token");
  if (!pending || !state || !idToken || state !== pending.state) {
    return {
      kind: "error",
      message: "Não foi possível confirmar o retorno do Google. Tente novamente.",
    };
  }
  const age = now - pending.createdAt;
  if (age < 0 || age > GOOGLE_OAUTH_TTL_MS) {
    return {
      kind: "error",
      message: "A entrada com Google expirou. Tente novamente.",
    };
  }
  return {
    kind: "id_token",
    idToken,
    nonce: pending.nonce,
    returnTo: safeReturnPath(pending.returnTo),
  };
}
