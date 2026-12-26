/**
 * Último ExpoPushToken obtido neste processo.
 *
 * Fica fora de `src/notifications.ts` para o estado global (logout) conseguir
 * pedir a revogação no servidor sem importar `expo-notifications` em builds
 * sem o módulo nativo. A geração impede que um registro assíncrono iniciado
 * antes do logout grave o token depois que a sessão já saiu.
 */

let currentPushToken: string | null = null;
let generation = 0;

export function getCurrentPushToken(): string | null {
  return currentPushToken;
}

export function setCurrentPushToken(token: string | null): void {
  currentPushToken = token;
}

export function pushRegistrationGeneration(): number {
  return generation;
}

/** Invalida registros em andamento e devolve o token a revogar no logout. */
export function takeCurrentPushTokenForLogout(): string | null {
  generation += 1;
  const token = currentPushToken;
  currentPushToken = null;
  return token;
}
