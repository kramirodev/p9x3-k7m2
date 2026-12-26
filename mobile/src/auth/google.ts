/** Helpers puros do fluxo “Entrar com Google” (Q-170). */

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
