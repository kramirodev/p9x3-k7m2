/**
 * Configuração de credencial por build. O backend não expõe flags públicas;
 * o app não infere a fase a partir de dados do usuário.
 *
 * Beta (padrão): e-mail primário, telefone dormente.
 * Lançamento: ligue `EXPO_PUBLIC_AUTH_PHONE_ENABLED=true` e
 * `EXPO_PUBLIC_AUTH_PHONE_REQUIRED=true` no build.
 */
function flag(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

const emailEnabled = flag(process.env.EXPO_PUBLIC_AUTH_EMAIL_ENABLED, true);
const phoneEnabled = flag(process.env.EXPO_PUBLIC_AUTH_PHONE_ENABLED, false);
const phoneRequired = flag(process.env.EXPO_PUBLIC_AUTH_PHONE_REQUIRED, false);

export type GoogleAuthConfig = {
  enabled: boolean;
  androidClientId: string | null;
  webClientId: string | null;
};

function optional(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Leituras estáticas: o inline do Expo/Babel só substitui acessos
 * `process.env.EXPO_PUBLIC_*` escritos literalmente. Ler via `env.EXPO_PUBLIC_*`
 * com `env = process.env` mantém os nomes no bundle de release e zera os IDs
 * (Q-195/#449). O objeto de build usa chaves curtas para que os nomes
 * `EXPO_PUBLIC_GOOGLE_*` não sobrem na string table do bundle.
 */
type GoogleBuildEnv = {
  enabled?: string;
  androidClientId?: string;
  webClientId?: string;
};

const googleBuildEnv: GoogleBuildEnv = {
  enabled: process.env.EXPO_PUBLIC_GOOGLE_AUTH_ENABLED,
  androidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
  webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
};

/**
 * O botão “Entrar com Google” só aparece quando a flag e os dois client IDs
 * públicos estão definidos no build. Nenhum segredo/Client Secret entra aqui.
 */
export function readGoogleAuthConfig(env: GoogleBuildEnv = googleBuildEnv): GoogleAuthConfig {
  const androidClientId = optional(env.androidClientId);
  const webClientId = optional(env.webClientId);
  const requested = flag(env.enabled, false);
  return {
    enabled: requested && Boolean(androidClientId && webClientId),
    androidClientId,
    webClientId,
  };
}

export const googleAuthConfig = readGoogleAuthConfig();

export const authConfig = {
  emailEnabled,
  phoneEnabled,
  phoneRequired,
  googleEnabled: googleAuthConfig.enabled,
  /** Cadastro usa telefone primeiro somente quando ele é obrigatório no lançamento. */
  signupMethod:
    !emailEnabled || (phoneEnabled && phoneRequired) ? ('phone' as const) : ('email' as const),
} as const;

export type AuthMethod = 'email' | 'phone';
