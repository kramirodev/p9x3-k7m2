/** Helpers puros do fluxo “Entrar com Google” (Q-170). */

/**
 * O botão nativo só aparece no Android fora do Expo Go. O APK próprio inclui
 * o scheme `com.jogaapp.mobile` para receber `com.jogaapp.mobile:/oauthredirect`;
 * no Expo Go o retorno nativo do build próprio não pode ser comprovado.
 */
export function googleSignInAvailable(input: {
  platform: string;
  enabled: boolean;
  isExpoGo: boolean;
}): boolean {
  return input.platform === 'android' && input.enabled && !input.isExpoGo;
}

export type GoogleAuthResponseLike =
  | {
      params?: Record<string, string | undefined> | null;
      authentication?: { idToken?: string | null } | null;
    }
  | null
  | undefined;

/**
 * Extrai o ID token tanto do retorno implícito (`params.id_token`) quanto do
 * resultado da troca automática do código (`authentication.idToken`).
 */
export function googleIdTokenFromResponse(response: GoogleAuthResponseLike): string | null {
  const direct = response?.params?.id_token;
  if (typeof direct === 'string' && direct.trim()) {
    return direct.trim();
  }
  const exchanged = response?.authentication?.idToken;
  if (typeof exchanged === 'string' && exchanged.trim()) {
    return exchanged.trim();
  }
  return null;
}
