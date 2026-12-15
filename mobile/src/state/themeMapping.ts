import { DEFAULT_CARD_THEME_ID, resolveCardThemeId, type CardThemeId } from '../ui/themes.ts';

/**
 * `theme_id` do servidor → card do aparelho. Aceita apenas os cards canônicos
 * (padrão + seis da temporada); qualquer id antigo/removido (`sem-arte`, artes
 * legadas, `claro`/`escuro`, desconhecido) ou `null` cai no card padrão.
 */
export function cardThemeIdFor(stored: string | null | undefined): CardThemeId {
  return resolveCardThemeId(stored);
}

export type CardThemeSource = {
  /** `theme_id` do último `GET /me`; `undefined` = servidor ainda não respondeu. */
  serverThemeId?: string | null;
  /**
   * Cache local antigo (`joga.cardTheme`). O card e a posse são da conta no
   * servidor; nenhum valor local é aceito como card aplicado ou posse.
   */
  cachedCardThemeId?: string | null;
};

/**
 * Fonte do card renderizado: o `theme_id` confirmado pelo servidor manda
 * (id canônico é aplicado, legado/desconhecido/nulo cai no padrão). Sem
 * resposta do servidor, mantém o padrão e ignora o cache local antigo.
 */
export function resolveCardTheme({
  serverThemeId,
  cachedCardThemeId: _cachedCardThemeId,
}: CardThemeSource): CardThemeId {
  if (serverThemeId === undefined) {
    return DEFAULT_CARD_THEME_ID;
  }
  return resolveCardThemeId(serverThemeId);
}
