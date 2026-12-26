/**
 * Contrato puro do registro de push no app.
 *
 * O backend envia pelo Expo Push Service (`ADR 0074`), então o app precisa
 * registrar o `ExpoPushToken` obtido com `getExpoPushTokenAsync({ projectId })`.
 * O token nativo cru de FCM/APNs não é aceito pelo servidor.
 */

export type PushPlatform = 'android' | 'ios';

/** Mesmo formato aceito no backend (`app/modules/push/service.py`). */
const EXPO_PUSH_TOKEN = /^(?:ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/;
const MAX_PUSH_TOKEN_LENGTH = 255;

export function isExpoPushToken(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_PUSH_TOKEN_LENGTH &&
    EXPO_PUSH_TOKEN.test(value)
  );
}

type ConstantsLike = {
  expoConfig?: { extra?: { eas?: { projectId?: unknown } } | null } | null;
  easConfig?: { projectId?: unknown } | null;
};

/**
 * Lê o projectId do Expo como a documentação do SDK recomenda:
 * `Constants.easConfig.projectId` e depois `Constants.expoConfig.extra.eas.projectId`.
 */
export function expoProjectIdFrom(source: ConstantsLike | null | undefined): string | null {
  const candidates = [source?.expoConfig?.extra?.eas?.projectId, source?.easConfig?.projectId];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }
  return null;
}

/** O app do jogador é Android/iOS; web não recebe push remoto nativo. */
export function pushPlatformFor(os: string): PushPlatform | null {
  return os === 'android' || os === 'ios' ? os : null;
}
