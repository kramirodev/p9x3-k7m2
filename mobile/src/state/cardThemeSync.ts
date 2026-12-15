import type { CardThemeId } from '../ui/themes.ts';
import { resolveCardTheme } from './themeMapping.ts';

/**
 * Decisão de sincronização do card a partir do `theme_id` de `GET /me/profile`.
 * Só existe o card padrão e não há mais troca: nunca há upload de tema.
 */
export type CardThemeSyncDecision = { kind: 'apply'; cardThemeId: CardThemeId } | { kind: 'keep' };

export type CardThemeSyncInput = {
  /** `theme_id` do perfil; `undefined` = o servidor ainda não respondeu. */
  serverThemeId: string | null | undefined;
  /** Cache antigo (`joga.cardTheme`), ignorado: o card é sempre o padrão. */
  localCardThemeId?: string | null | undefined;
  /** Pendência antiga de PUT, ignorada: nenhum tema removido é reenviado. */
  pendingUpload?: boolean;
};

/**
 * Política:
 * - sem resposta do servidor, mantém o estado atual (já é o card padrão);
 * - depois que o servidor responde, qualquer valor — `null`, o card padrão,
 *   arte removida, `claro`/`escuro` ou id desconhecido — aplica o padrão,
 *   sem PUT e sem reutilizar cache ou pendência antigos.
 */
export function decideCardThemeSync({ serverThemeId }: CardThemeSyncInput): CardThemeSyncDecision {
  if (serverThemeId === undefined) {
    return { kind: 'keep' };
  }

  return { kind: 'apply', cardThemeId: resolveCardTheme({ serverThemeId }) };
}
