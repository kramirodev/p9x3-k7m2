/** Helpers puros do fluxo “Entrar com Google” nativo (Q-198). */

export type GoogleDeviceInfo = {
  name: string;
  platform: 'android' | 'ios' | 'unknown';
};

export type PendingGoogleSignup = {
  idToken: string;
  displayName: string | null;
};

/**
 * O seletor nativo de contas só aparece no Android fora do Expo Go, com a
 * flag e os client IDs públicos definidos no build (mesma regra da Q-170).
 */
export function googleSignInAvailable(input: {
  platform: string;
  enabled: boolean;
  isExpoGo: boolean;
}): boolean {
  return input.platform === 'android' && input.enabled && !input.isExpoGo;
}

export type GoogleSignInResponseLike =
  | {
      type?: string | null;
      data?: {
        idToken?: string | null;
        user?: { name?: string | null } | null;
      } | null;
    }
  | null
  | undefined;

/** Extrai o ID token do retorno do GoogleSignin.signIn() nativo (v17). */
export function googleIdTokenFromResponse(response: GoogleSignInResponseLike): string | null {
  if (response?.type !== 'success') {
    return null;
  }
  const token = response.data?.idToken;
  return typeof token === 'string' && token.trim() ? token.trim() : null;
}

/** Nome da conta Google usado apenas como sugestão inicial do campo de nome. */
export function googleDisplayNameFromResponse(response: GoogleSignInResponseLike): string | null {
  if (response?.type !== 'success') {
    return null;
  }
  const name = response.data?.user?.name;
  return typeof name === 'string' && name.trim() ? name.trim() : null;
}

/** O backend devolve 409 google_signup_required quando não existe conta JOGA. */
export function isGoogleSignupRequired(
  error: { code?: string | null; status?: number | null } | null | undefined,
): boolean {
  return Boolean(error && error.code === 'google_signup_required');
}

/** Mensagens amigáveis para erros de API do login/criação com Google. */
export function googleApiErrorMessage(
  error: { code?: string | null; status?: number | null } | null | undefined,
): string | null {
  if (!error) {
    return null;
  }
  switch (error.code) {
    case 'google_auth_disabled':
    case 'google_auth_unavailable':
      return 'O login com Google está indisponível agora. Use e-mail e senha.';
    case 'account_restricted':
      return 'Sua conta tem uma restrição ativa. Fale com o suporte.';
    case 'signup_closed':
    case 'email_registration_disabled':
      return 'O cadastro está fechado neste beta.';
    case 'rate_limited':
      return 'Muitas tentativas. Aguarde um pouco e tente de novo.';
    case 'invalid_google_token':
      return 'Não foi possível confirmar sua conta Google. Tente novamente.';
    default:
      break;
  }
  if (error.status === 401) {
    return 'Não foi possível confirmar sua conta Google. Tente novamente.';
  }
  return null;
}

/** Mensagem do endpoint de criação (quesitos locais já validam o nome). */
export function googleRegisterErrorMessage(
  error: { code?: string | null; status?: number | null } | null | undefined,
): string | null {
  const known = googleApiErrorMessage(error);
  if (known) {
    return known;
  }
  if (error?.status === 422) {
    return 'Confira o nome de exibição e tente novamente.';
  }
  return null;
}

/** Código de erro lançado pelo módulo nativo (string ou número). */
export function googleNativeErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object' || !('code' in error)) {
    return null;
  }
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string' && code.trim()) {
    return code.trim();
  }
  if (typeof code === 'number' && Number.isFinite(code)) {
    return String(code);
  }
  return null;
}

/** Cancelar o seletor nativo não é erro: o app fica na tela sem aviso. */
export function isGoogleCancelCode(code: string | null | undefined): boolean {
  return code === '12501' || code === 'SIGN_IN_CANCELLED';
}

export function googleNativeErrorMessage(code: string | null | undefined): string | null {
  if (!code || isGoogleCancelCode(code)) {
    return null;
  }
  switch (code) {
    case 'PLAY_SERVICES_NOT_AVAILABLE':
      return 'O Google Play Services não está disponível ou está desatualizado neste aparelho. Atualize e tente de novo, ou use e-mail e senha.';
    case 'NULL_PRESENTER':
      return 'Não foi possível abrir o seletor de contas do Google agora. Tente de novo.';
    case 'IN_PROGRESS':
      return 'O seletor de contas do Google já está aberto.';
    case 'DEVELOPER_ERROR':
    case '10':
      return 'Não foi possível abrir o seletor de contas do Google. Tente de novo ou use e-mail e senha.';
    default:
      return 'Não foi possível entrar com o Google. Tente novamente ou use e-mail e senha.';
  }
}

/** Ações da tela inicial na ordem exigida (Google primeiro, e-mail depois). */
export type WelcomeSignupAction = {
  id: 'google' | 'email' | 'phone';
  label: string;
  primary: boolean;
};

export function welcomeSignupActions(input: {
  googleAvailable: boolean;
  emailEnabled: boolean;
  phoneEnabled: boolean;
  signupMethod: 'email' | 'phone';
}): WelcomeSignupAction[] {
  const email: WelcomeSignupAction = {
    id: 'email',
    label: 'Criar conta com e-mail',
    primary: false,
  };
  const phone: WelcomeSignupAction = {
    id: 'phone',
    label: 'Criar conta com telefone',
    primary: false,
  };
  if (input.googleAvailable) {
    const actions: WelcomeSignupAction[] = [
      { id: 'google', label: 'Entrar com Google', primary: true },
    ];
    if (input.emailEnabled) {
      actions.push(email);
    }
    if (input.phoneEnabled) {
      actions.push(phone);
    }
    return actions;
  }
  const emailFirst = input.signupMethod !== 'phone';
  const primary = emailFirst
    ? input.emailEnabled
      ? email
      : input.phoneEnabled
        ? phone
        : null
    : input.phoneEnabled
      ? phone
      : input.emailEnabled
        ? email
        : null;
  if (!primary) {
    return [];
  }
  const secondary = emailFirst
    ? input.phoneEnabled
      ? phone
      : null
    : input.emailEnabled
      ? email
      : null;
  return [
    { ...primary, primary: true },
    ...(secondary && secondary.id !== primary.id ? [secondary] : []),
  ];
}

/**
 * ID token do Google fica apenas em memória entre o 409 e a tela de criação.
 * Nunca entra em params de navegação, storage ou logs; é limpo ao sair.
 */
let pendingGoogleSignup: PendingGoogleSignup | null = null;

export function beginGoogleSignup(input: {
  idToken: string;
  displayName?: string | null;
}): PendingGoogleSignup {
  const idToken = input.idToken.trim();
  const name = typeof input.displayName === 'string' ? input.displayName.trim() : '';
  pendingGoogleSignup = { idToken, displayName: name || null };
  return { ...pendingGoogleSignup };
}

export function getPendingGoogleSignup(): PendingGoogleSignup | null {
  return pendingGoogleSignup ? { ...pendingGoogleSignup } : null;
}

export function clearPendingGoogleSignup(): void {
  pendingGoogleSignup = null;
}

/**
 * Limpa a seleção de conta Google feita pelo app (Q-199). NÃO é logout da
 * conta Google do aparelho: nunca chama revokeAccess. No-op em iOS/web/Expo Go
 * ou quando o módulo nativo não existe; falha é silenciosa.
 */
export async function signOutGoogleNativeSession(input: {
  platform: string;
  isExpoGo?: boolean;
  webClientId?: string | null;
  load: () => Promise<
    | {
        GoogleSignin?: {
          configure?: (options: { webClientId?: string; scopes?: string[] }) => unknown;
          signOut?: () => unknown;
        } | null;
      }
    | null
    | undefined
  >;
}): Promise<boolean> {
  if (input.platform !== 'android' || input.isExpoGo) {
    return false;
  }
  try {
    const mod = await input.load();
    const googleSignin = mod?.GoogleSignin;
    if (!googleSignin || typeof googleSignin.signOut !== 'function') {
      return false;
    }
    // O client nativo nasce nulo após reiniciar o app; configurar antes garante
    // que o signOut consiga limpar a seleção mesmo sem um signIn neste processo.
    if (typeof googleSignin.configure === 'function') {
      googleSignin.configure({
        webClientId: input.webClientId ?? undefined,
        scopes: ['openid', 'email', 'profile'],
      });
    }
    await googleSignin.signOut();
    return true;
  } catch {
    return false;
  }
}
