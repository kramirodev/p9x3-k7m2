import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ApiError,
  requestEmailCode,
  resetEmailPassword,
  verifyEmailChallenge,
  webEmailLogin,
  webEmailRegistration,
  webGoogleConfig,
  webGoogleLogin,
} from "../lib/api";
import { AuthContext } from "../lib/auth-context";
import { readGoogleCallback, startGoogleRedirect } from "../lib/googleAuth";
import type { WebSessionPayload } from "../types";
import { LoginPage } from "./LoginPage";

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    requestEmailCode: vi.fn(),
    verifyEmailChallenge: vi.fn(),
    webEmailLogin: vi.fn(),
    webEmailRegistration: vi.fn(),
    webGoogleConfig: vi.fn(),
    webGoogleLogin: vi.fn(),
    resetEmailPassword: vi.fn(),
  };
});

vi.mock("../lib/googleAuth", () => ({
  readGoogleCallback: vi.fn(),
  startGoogleRedirect: vi.fn(),
}));

vi.mocked(webGoogleConfig).mockResolvedValue({ enabled: false, client_id: null });
vi.mocked(readGoogleCallback).mockReturnValue(null);

const session: WebSessionPayload = {
  access_token: "access-1",
  access_expires_at: "2026-11-19T13:00:00Z",
  csrf_token: "csrf-1",
  user: { id: "user-1", status: "active" },
  capabilities: [],
};

function renderLogin(state?: { from?: unknown; expired?: unknown }, hash = "") {
  const signIn = vi.fn();
  render(
    <MemoryRouter initialEntries={[{ pathname: "/login", state, hash }]}>
      <AuthContext.Provider
        value={{
          user: null,
          capabilities: [],
          loading: false,
          sessionExpired: false,
          signIn,
          signOut: vi.fn(),
        }}
      >
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<div>Painel autenticado</div>} />
          <Route path="*" element={<div>Destino preservado</div>} />
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  return { signIn };
}

describe("LoginPage — fotografia do tema", () => {
  it("renderiza as duas imagens com dimensões e classes de alternância", () => {
    renderLogin();

    const light = document.querySelector<HTMLImageElement>(".login-editorial__image--light");
    const dark = document.querySelector<HTMLImageElement>(".login-editorial__image--dark");

    expect(light).not.toBeNull();
    expect(dark).not.toBeNull();
    expect(light).toHaveAttribute("src", "/login/quadra-light.webp");
    expect(dark).toHaveAttribute("src", "/login/arena-dark.webp");
    for (const image of [light, dark]) {
      expect(image).toHaveAttribute("alt", "");
      expect(image).toHaveAttribute("decoding", "async");
      expect(image).toHaveAttribute("width", "896");
      expect(image).toHaveAttribute("height", "1200");
    }
  });
});

async function login(
  user: ReturnType<typeof userEvent.setup>,
  email = "operador@example.com",
  password = "senha-segura-123",
) {
  await user.type(screen.getByLabelText("E-mail"), email);
  await user.type(screen.getByLabelText("Senha"), password);
  const form = document.querySelector("form");
  await user.click(within(form!).getByRole("button", { name: "Entrar" }));
}

async function requestCode(
  user: ReturnType<typeof userEvent.setup>,
  email = "operador@example.com",
) {
  await user.type(screen.getByLabelText("E-mail"), email);
  await user.click(screen.getByRole("button", { name: "Receber código" }));
  await screen.findByLabelText("Código de verificação");
  await user.type(screen.getByLabelText("Código de verificação"), "123456");
}

async function goToPasswordStep(
  user: ReturnType<typeof userEvent.setup>,
  mode: "register" | "reset",
) {
  if (mode === "register") {
    await user.click(screen.getByRole("tab", { name: "Criar conta" }));
  } else {
    await user.click(screen.getByRole("button", { name: "Esqueci minha senha" }));
  }
  await requestCode(user);
  const codeForm = document.querySelector("form");
  await user.click(within(codeForm!).getByRole("button", { name: "Continuar" }));
  const submit = await screen.findByRole("button", {
    name: mode === "register" ? "Criar conta e entrar" : "Redefinir senha",
  });
  await waitFor(() => expect(submit).toBeEnabled());
}

async function fillNewPassword(
  user: ReturnType<typeof userEvent.setup>,
  mode: "register" | "reset",
  password: string,
  confirmation = password,
) {
  await user.type(
    screen.getByLabelText(mode === "register" ? "Senha" : "Nova senha", { selector: "input" }),
    password,
  );
  await user.type(
    screen.getByLabelText(mode === "register" ? "Confirmar senha" : "Confirmar nova senha", {
      selector: "input",
    }),
    confirmation,
  );
}

describe("LoginPage", () => {
  beforeEach(() => {
    vi.mocked(requestEmailCode).mockReset();
    vi.mocked(verifyEmailChallenge).mockReset();
    vi.mocked(webEmailLogin).mockReset();
    vi.mocked(webEmailRegistration).mockReset();
    vi.mocked(resetEmailPassword).mockReset();
    vi.mocked(webGoogleConfig).mockReset();
    vi.mocked(webGoogleConfig).mockResolvedValue({ enabled: false, client_id: null });
    vi.mocked(webGoogleLogin).mockReset();
    vi.mocked(startGoogleRedirect).mockReset();
    vi.mocked(readGoogleCallback).mockReset();
    vi.mocked(readGoogleCallback).mockReturnValue(null);
  });

  it("faz login direto com e-mail e senha, sem etapa de código", async () => {
    vi.mocked(webEmailLogin).mockResolvedValue(session);
    const user = userEvent.setup();
    const { signIn } = renderLogin();

    expect(screen.queryByLabelText("Código de verificação")).not.toBeInTheDocument();
    await login(user);

    await waitFor(() =>
      expect(webEmailLogin).toHaveBeenCalledWith("operador@example.com", "senha-segura-123"),
    );
    expect(requestEmailCode).not.toHaveBeenCalled();
    expect(verifyEmailChallenge).not.toHaveBeenCalled();
    expect(signIn).toHaveBeenCalledWith(session);
    expect(await screen.findByText("Painel autenticado")).toBeInTheDocument();
  });

  it("mostra erro genérico de credenciais sem revelar existência da conta", async () => {
    vi.mocked(webEmailLogin).mockRejectedValue(new ApiError(401, "invalid_credentials"));
    const user = userEvent.setup();
    renderLogin();

    await login(user);

    expect(await screen.findByText("E-mail ou senha inválidos.")).toBeInTheDocument();
    expect(screen.queryByText(/não cadastrad/i)).not.toBeInTheDocument();
  });

  it("cadastra operador com e-mail, código e senha", async () => {
    vi.mocked(requestEmailCode).mockResolvedValue({
      challenge_id: "challenge-1",
      expires_at: "2026-11-19T12:10:00Z",
      resend_after_seconds: 60,
    });
    vi.mocked(verifyEmailChallenge).mockResolvedValue({
      challenge_id: "receipt-1",
      purpose: "email_verification",
      verified_at: "2026-11-19T12:01:00Z",
      receipt_expires_at: "2026-11-19T12:11:00Z",
    });
    vi.mocked(webEmailRegistration).mockResolvedValue(session);
    const user = userEvent.setup();
    const { signIn } = renderLogin();

    await goToPasswordStep(user, "register");
    await fillNewPassword(user, "register", "senha-segura-123");
    await user.click(screen.getByRole("button", { name: "Criar conta e entrar" }));

    await waitFor(() =>
      expect(webEmailRegistration).toHaveBeenCalledWith(
        "receipt-1",
        "operador@example.com",
        "senha-segura-123",
      ),
    );
    expect(requestEmailCode).toHaveBeenCalledWith("operador@example.com", "registration");
    expect(verifyEmailChallenge).toHaveBeenCalledWith("challenge-1", "123456");
    expect(signIn).toHaveBeenCalledWith(session);
    expect(await screen.findByText("Painel autenticado")).toBeInTheDocument();
  });

  it("recupera a senha com e-mail, código e nova senha e volta ao login", async () => {
    vi.mocked(requestEmailCode).mockResolvedValue({
      challenge_id: "challenge-2",
      expires_at: "2026-11-19T12:10:00Z",
      resend_after_seconds: 60,
    });
    vi.mocked(verifyEmailChallenge).mockResolvedValue({
      challenge_id: "receipt-2",
      purpose: "password_reset",
      verified_at: "2026-11-19T12:01:00Z",
      receipt_expires_at: "2026-11-19T12:11:00Z",
    });
    vi.mocked(resetEmailPassword).mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderLogin();

    await goToPasswordStep(user, "reset");
    await fillNewPassword(user, "reset", "nova-senha-123");
    await user.click(screen.getByRole("button", { name: "Redefinir senha" }));

    await waitFor(() =>
      expect(resetEmailPassword).toHaveBeenCalledWith(
        "receipt-2",
        "operador@example.com",
        "nova-senha-123",
      ),
    );
    expect(requestEmailCode).toHaveBeenCalledWith("operador@example.com", "password_reset");
    expect(webEmailLogin).not.toHaveBeenCalled();
    expect(await screen.findByText("Senha alterada. Entre com a nova senha.")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Entrar" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Senha")).toBeInTheDocument();
  });

  it("exige senha de pelo menos 10 caracteres no cadastro", async () => {
    vi.mocked(requestEmailCode).mockResolvedValue({
      challenge_id: "challenge-3",
      expires_at: "2026-11-19T12:10:00Z",
      resend_after_seconds: 60,
    });
    vi.mocked(verifyEmailChallenge).mockResolvedValue({
      challenge_id: "receipt-3",
      purpose: "email_verification",
      verified_at: "2026-11-19T12:01:00Z",
      receipt_expires_at: "2026-11-19T12:11:00Z",
    });
    const user = userEvent.setup();
    renderLogin();

    await goToPasswordStep(user, "register");
    await fillNewPassword(user, "register", "curta");
    await user.click(screen.getByRole("button", { name: "Criar conta e entrar" }));

    expect(
      await screen.findByText("A senha deve ter pelo menos 10 caracteres."),
    ).toBeInTheDocument();
    expect(webEmailRegistration).not.toHaveBeenCalled();
  });

  it("recusa confirmação de senha divergente", async () => {
    vi.mocked(requestEmailCode).mockResolvedValue({
      challenge_id: "challenge-4",
      expires_at: "2026-11-19T12:10:00Z",
      resend_after_seconds: 60,
    });
    vi.mocked(verifyEmailChallenge).mockResolvedValue({
      challenge_id: "receipt-4",
      purpose: "email_verification",
      verified_at: "2026-11-19T12:01:00Z",
      receipt_expires_at: "2026-11-19T12:11:00Z",
    });
    const user = userEvent.setup();
    renderLogin();

    await goToPasswordStep(user, "register");
    await fillNewPassword(user, "register", "senha-segura-123", "senha-segura-124");
    await user.click(screen.getByRole("button", { name: "Criar conta e entrar" }));

    expect(await screen.findByText("As senhas não coincidem.")).toBeInTheDocument();
    expect(webEmailRegistration).not.toHaveBeenCalled();
  });

  it("avisa que o 202 é enfileirado e não oferece telefone", async () => {
    vi.mocked(requestEmailCode).mockResolvedValue({
      challenge_id: "challenge-5",
      expires_at: "2026-11-19T12:10:00Z",
      resend_after_seconds: 60,
    });
    const user = userEvent.setup();
    renderLogin();

    await user.click(screen.getByRole("tab", { name: "Criar conta" }));
    await user.type(screen.getByLabelText("E-mail"), "operador@example.com");
    await user.click(screen.getByRole("button", { name: "Receber código" }));

    expect(await screen.findByText(/Enviamos um código de seis dígitos para/)).toBeInTheDocument();
    expect(screen.getByText(/pode levar alguns minutos/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Telefone")).not.toBeInTheDocument();
    expect(screen.queryByText(/SMS/)).not.toBeInTheDocument();
  });

  it("mostra o Retry-After de 429 e mantém o usuário no passo de e-mail", async () => {
    vi.mocked(requestEmailCode).mockRejectedValue(
      new ApiError(429, "rate_limited", undefined, null, [], 45),
    );
    const user = userEvent.setup();
    renderLogin();

    await user.click(screen.getByRole("tab", { name: "Criar conta" }));
    await user.type(screen.getByLabelText("E-mail"), "operador@example.com");
    await user.click(screen.getByRole("button", { name: "Receber código" }));

    expect(
      await screen.findByText("Muitas tentativas. Tente novamente em 45 segundos."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("E-mail")).toBeInTheDocument();
  });

  it("explica cadastro fechado no registro", async () => {
    vi.mocked(requestEmailCode).mockRejectedValue(new ApiError(403, "signup_closed"));
    const user = userEvent.setup();
    renderLogin();

    await user.click(screen.getByRole("tab", { name: "Criar conta" }));
    await user.type(screen.getByLabelText("E-mail"), "operador@example.com");
    await user.click(screen.getByRole("button", { name: "Receber código" }));

    expect(
      await screen.findByText("O cadastro está fechado no momento. Entre com uma conta existente."),
    ).toBeInTheDocument();
  });

  it("trata 503 de e-mail desabilitado sem falar em telefone", async () => {
    vi.mocked(webEmailLogin).mockRejectedValue(new ApiError(503, "email_auth_disabled"));
    const user = userEvent.setup();
    renderLogin();

    await login(user);

    expect(
      await screen.findByText(
        "O acesso por e-mail está indisponível no momento. Tente novamente mais tarde.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/telefone/i)).not.toBeInTheDocument();
  });

  it("reenvia o código respeitando o intervalo do servidor", async () => {
    vi.mocked(requestEmailCode).mockResolvedValue({
      challenge_id: "challenge-6",
      expires_at: "2026-11-19T12:10:00Z",
      resend_after_seconds: 0,
    });
    const user = userEvent.setup();
    renderLogin();

    await user.click(screen.getByRole("tab", { name: "Criar conta" }));
    await requestCode(user);
    await user.click(screen.getByRole("button", { name: "Reenviar código" }));

    await waitFor(() => expect(requestEmailCode).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByText("Novo código solicitado. Use apenas o código mais recente."),
    ).toBeInTheDocument();
  });

  it("valida o formato do e-mail antes de chamar o servidor", async () => {
    const user = userEvent.setup();
    renderLogin();

    await login(user, "sem-arroba", "senha-segura-123");

    expect(
      await screen.findByText("Informe um e-mail válido, como nome@exemplo.com."),
    ).toBeInTheDocument();
    expect(webEmailLogin).not.toHaveBeenCalled();
  });

  it("avisa sessão expirada e retorna ao destino original", async () => {
    vi.mocked(webEmailLogin).mockResolvedValue(session);
    const user = userEvent.setup();
    renderLogin({ from: "/organizations/org-1?tab=bookings", expired: true });

    expect(await screen.findByText(/Sua sessão expirou/)).toBeInTheDocument();

    await login(user);

    expect(await screen.findByText("Destino preservado")).toBeInTheDocument();
  });

  it("alterna Entrar e Criar conta por clique com transição e sem vazar estado sensível", async () => {
    const user = userEvent.setup();
    renderLogin();

    const loginTab = screen.getByRole("tab", { name: "Entrar" });
    const registerTab = screen.getByRole("tab", { name: "Criar conta" });
    expect(loginTab).toHaveAttribute("aria-selected", "true");
    expect(loginTab).toHaveAttribute("tabindex", "0");
    expect(registerTab).toHaveAttribute("aria-selected", "false");
    expect(registerTab).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("heading", { name: "Entrar no painel" })).toBeInTheDocument();
    expect(screen.queryByText(/Passo \d de 3/)).not.toBeInTheDocument();
    // Título e conteúdo dinâmico têm a própria camada de animação.
    expect(document.querySelectorAll(".login-access__step")).toHaveLength(2);

    await user.type(screen.getByLabelText("E-mail"), "operador@example.com");
    await user.type(screen.getByLabelText("Senha"), "senha-segura-123");

    await user.click(registerTab);
    expect(registerTab).toHaveAttribute("aria-selected", "true");
    expect(registerTab).toHaveAttribute("tabindex", "0");
    expect(loginTab).toHaveAttribute("aria-selected", "false");
    expect(loginTab).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("heading", { name: "Criar conta" })).toBeInTheDocument();
    expect(screen.getAllByText("Passo 1 de 3")).toHaveLength(1);
    expect(screen.getByLabelText("E-mail")).toHaveValue("operador@example.com");
    expect(screen.queryByLabelText("Senha")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Receber código" })).toBeInTheDocument();
    expect(screen.getByText(/O código confirma que o endereço é seu/)).toBeInTheDocument();

    await user.click(loginTab);
    expect(loginTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Entrar no painel" })).toBeInTheDocument();
    expect(screen.queryByText(/Passo \d de 3/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Senha")).toHaveValue("");
  });

  it("navega entre as abas com ArrowLeft/ArrowRight/Home/End mantendo foco e conteúdo", async () => {
    const user = userEvent.setup();
    renderLogin();

    const loginTab = screen.getByRole("tab", { name: "Entrar" });
    const registerTab = screen.getByRole("tab", { name: "Criar conta" });
    loginTab.focus();

    await user.keyboard("{ArrowRight}");
    expect(registerTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Criar conta" })).toBeInTheDocument();
    await waitFor(() => expect(registerTab).toHaveFocus());

    await user.keyboard("{ArrowLeft}");
    expect(loginTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Entrar no painel" })).toBeInTheDocument();
    await waitFor(() => expect(loginTab).toHaveFocus());

    await user.keyboard("{End}");
    expect(registerTab).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(registerTab).toHaveFocus());

    await user.keyboard("{Home}");
    expect(loginTab).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(loginTab).toHaveFocus());
  });

  it("transiciona pelos passos do cadastro e limpa código e senha ao trocar de aba", async () => {
    vi.mocked(requestEmailCode).mockResolvedValue({
      challenge_id: "challenge-step",
      expires_at: "2026-11-19T12:10:00Z",
      resend_after_seconds: 60,
    });
    vi.mocked(verifyEmailChallenge).mockResolvedValue({
      challenge_id: "receipt-step",
      purpose: "email_verification",
      verified_at: "2026-11-19T12:01:00Z",
      receipt_expires_at: "2026-11-19T12:11:00Z",
    });
    const user = userEvent.setup();
    renderLogin();

    await user.click(screen.getByRole("tab", { name: "Criar conta" }));
    await requestCode(user);
    expect(screen.getByText("Passo 2 de 3")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Confirmar código" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByRole("heading", { name: "Definir senha" })).toBeInTheDocument();
    expect(screen.getByText("Passo 3 de 3")).toBeInTheDocument();
    await fillNewPassword(user, "register", "senha-segura-123");

    await user.click(screen.getByRole("tab", { name: "Entrar" }));
    expect(screen.getByRole("heading", { name: "Entrar no painel" })).toBeInTheDocument();
    expect(screen.queryByText(/Passo \d de 3/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Código de verificação")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Senha")).toHaveValue("");

    await user.click(screen.getByRole("tab", { name: "Criar conta" }));
    expect(screen.getByRole("heading", { name: "Criar conta" })).toBeInTheDocument();
    expect(screen.getByText("Passo 1 de 3")).toBeInTheDocument();
    expect(screen.queryByLabelText("Código de verificação")).not.toBeInTheDocument();
  });

  it("mantém a troca funcionando e sem animação com prefers-reduced-motion", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    try {
      const user = userEvent.setup();
      renderLogin();

      await user.click(screen.getByRole("tab", { name: "Criar conta" }));
      expect(screen.getByRole("heading", { name: "Criar conta" })).toBeInTheDocument();
      expect(screen.getByText("Passo 1 de 3")).toBeInTheDocument();
      screen.getByRole("tab", { name: "Criar conta" }).focus();
      await user.keyboard("{ArrowLeft}");
      expect(screen.getByRole("heading", { name: "Entrar no painel" })).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("LoginPage — Google", () => {
  beforeEach(() => {
    vi.mocked(webGoogleConfig).mockReset();
    vi.mocked(webGoogleConfig).mockResolvedValue({
      enabled: true,
      client_id: "web-client.apps.googleusercontent.com",
    });
    vi.mocked(webGoogleLogin).mockReset();
    vi.mocked(startGoogleRedirect).mockReset();
    vi.mocked(readGoogleCallback).mockReset();
    vi.mocked(readGoogleCallback).mockReturnValue(null);
  });

  it("esconde o botão quando o servidor não configurou o Google", async () => {
    vi.mocked(webGoogleConfig).mockResolvedValue({ enabled: false, client_id: null });
    renderLogin();

    await waitFor(() => expect(webGoogleConfig).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: /Google/ })).not.toBeInTheDocument();
  });

  it("mostra Entrar/Criar conta com Google e inicia o redirecionamento OAuth", async () => {
    vi.mocked(startGoogleRedirect).mockReturnValue("https://accounts.google.com/o/oauth2/v2/auth");
    const user = userEvent.setup();
    renderLogin({ from: "/organizations/org-1" });

    const enter = await screen.findByRole("button", { name: "Entrar com Google" });
    expect(screen.getByText("ou use e-mail")).toBeInTheDocument();
    await user.click(enter);
    expect(startGoogleRedirect).toHaveBeenCalledWith({
      clientId: "web-client.apps.googleusercontent.com",
      returnTo: "/organizations/org-1",
    });

    await user.click(screen.getByRole("tab", { name: "Criar conta" }));
    const register = await screen.findByRole("button", { name: "Criar conta com Google" });
    await user.click(register);
    expect(startGoogleRedirect).toHaveBeenLastCalledWith({
      clientId: "web-client.apps.googleusercontent.com",
      returnTo: "/organizations/org-1",
    });
  });

  it("mostra erro e mantém o formulário quando o redirecionamento não inicia", async () => {
    vi.mocked(startGoogleRedirect).mockImplementation(() => {
      throw new Error("sem storage");
    });
    const user = userEvent.setup();
    renderLogin();

    await user.click(await screen.findByRole("button", { name: "Entrar com Google" }));

    expect(
      await screen.findByText("Não foi possível iniciar a entrada com Google. Tente novamente."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Entrar" })).toBeInTheDocument();
  });

  it("troca o ID token do retorno pelo sessão do painel e navega ao destino", async () => {
    vi.mocked(readGoogleCallback).mockReturnValue({
      kind: "id_token",
      idToken: "id-token-1",
      nonce: "nonce-1",
      returnTo: "/organizations/org-1?tab=bookings",
    });
    vi.mocked(webGoogleLogin).mockResolvedValue(session);
    const { signIn } = renderLogin(undefined, "#id_token=id-token-1&state=state-1");

    await waitFor(() => expect(webGoogleLogin).toHaveBeenCalledWith("id-token-1", "nonce-1"));
    expect(readGoogleCallback).toHaveBeenCalledWith("#id_token=id-token-1&state=state-1");
    expect(signIn).toHaveBeenCalledWith(session);
    expect(await screen.findByText("Destino preservado")).toBeInTheDocument();
  });

  it("explica erro de conta restrita no retorno do Google sem entrar", async () => {
    vi.mocked(readGoogleCallback).mockReturnValue({
      kind: "id_token",
      idToken: "id-token-2",
      nonce: "nonce-2",
      returnTo: "/",
    });
    vi.mocked(webGoogleLogin).mockRejectedValue(new ApiError(403, "account_restricted"));
    const { signIn } = renderLogin(undefined, "#id_token=id-token-2&state=state-2");

    expect(
      await screen.findByText("Sua conta tem uma restrição ativa. Fale com o suporte."),
    ).toBeInTheDocument();
    expect(signIn).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Entrar" })).toBeInTheDocument();
  });

  it("mostra erro de token inválido e permite tentar novamente", async () => {
    vi.mocked(readGoogleCallback).mockReturnValue({
      kind: "id_token",
      idToken: "id-token-3",
      nonce: "nonce-3",
      returnTo: "/",
    });
    vi.mocked(webGoogleLogin).mockRejectedValue(new ApiError(401, "invalid_google_token"));
    renderLogin(undefined, "#id_token=id-token-3&state=state-3");

    expect(
      await screen.findByText("Não foi possível confirmar sua conta Google. Tente novamente."),
    ).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Entrar com Google" })).toBeInTheDocument();
  });

  it("explica o cancelamento do Google sem chamar o backend", async () => {
    vi.mocked(readGoogleCallback).mockReturnValue({
      kind: "error",
      message: "Entrada com Google cancelada.",
    });
    renderLogin(undefined, "#error=access_denied");

    expect(await screen.findByText("Entrada com Google cancelada.")).toBeInTheDocument();
    expect(webGoogleLogin).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Entrar" })).toBeInTheDocument();
  });
});
