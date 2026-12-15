import { DEFAULT_CARD_THEME_ID, resolveCardThemeId, type CardThemeId } from '../ui/themes.ts';

/**
 * `theme_id` do perfil → card do aparelho. Só existe o card padrão; qualquer
 * id antigo/removido (`sem-arte`, artes, `claro`/`escuro`, desconhecido) ou
 * `null` cai nele.
 */
export function cardThemeIdFor(stored: string | null | undefined): CardThemeId {
  return resolveCardThemeId(stored);
}

export type CardThemeSource = {
  /** `theme_id` do último `GET /me`; `undefined` = servidor ainda não respondeu. */
  serverThemeId?: string | null;
  /** Cache local (`joga.cardTheme`), usado só enquanto o servidor não respondeu. */
  cachedCardThemeId?: string | null;
};

/**
 * Fonte do card renderizado: servidor e cache (mesmo antigo) sempre resolvem
 * para o card padrão. A assinatura é mantida para os testes da política de
 * fallback; nenhum id escolhido é aceito ou propagado.
 */
export function resolveCardTheme({
  serverThemeId: _serverThemeId,
  cachedCardThemeId: _cachedCardThemeId,
}: CardThemeSource): CardThemeId {
  return DEFAULT_CARD_THEME_ID;
}
