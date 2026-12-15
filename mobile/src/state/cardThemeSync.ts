import {
  cardThemeErrorState,
  normalizeOwnedThemeIds,
  resolveAppliedCardTheme,
  type CardThemeErrorState,
  type CardThemeId,
  type SeasonCardThemeId,
} from '../ui/themes.ts';

/**
 * Decisão de sincronização do card a partir do perfil do servidor
 * (`GET /me/profile` ou bloco `profile` do bootstrap).
 *
 * O servidor é a única fonte: `theme_id` define o card aplicado e
 * `owned_theme_ids` define quais cards da temporada ficam selecionáveis.
 * Cache local e pendência de upload antigos nunca viram posse nem PUT.
 */
export type CardThemeSyncDecision =
  | { kind: 'apply'; cardThemeId: CardThemeId; ownedThemeIds: SeasonCardThemeId[] }
  | { kind: 'keep' };

export type CardThemeSyncInput = {
  /** `theme_id` do perfil; `undefined` = o servidor ainda não respondeu. */
  serverThemeId: string | null | undefined;
  /** `owned_theme_ids` do perfil; ausente em cache antigo = nenhum card extra. */
  serverOwnedThemeIds?: readonly string[] | null;
  /** Cache antigo (`joga.cardTheme`), ignorado: posse e card vêm do servidor. */
  localCardThemeId?: string | null | undefined;
  /** Pendência antiga de PUT, ignorada: o app só reflete o servidor. */
  pendingUpload?: boolean;
};

export function decideCardThemeSync({
  serverThemeId,
  serverOwnedThemeIds,
}: CardThemeSyncInput): CardThemeSyncDecision {
  if (serverThemeId === undefined) {
    return { kind: 'keep' };
  }
  return {
    kind: 'apply',
    cardThemeId: resolveAppliedCardTheme({
      themeId: serverThemeId,
      ownedThemeIds: serverOwnedThemeIds,
    }),
    ownedThemeIds: normalizeOwnedThemeIds(serverOwnedThemeIds),
  };
}

export type CardThemeSelectionOutcome =
  | { ok: true; themeId: string | null }
  | { ok: false; code?: string | null; status?: number | null };

export type CardThemeSelectionDecision =
  | {
      kind: 'applied';
      cardThemeId: CardThemeId;
      /** `theme_id` exatamente como o servidor confirmou (pode ser `null`). */
      serverThemeId: string | null;
      ownedThemeIds: SeasonCardThemeId[];
      error: null;
      refreshProfile: false;
    }
  | {
      kind: 'reverted';
      /** Card confirmado anterior permanece; nunca há aplicação otimista. */
      cardThemeId: CardThemeId;
      ownedThemeIds: SeasonCardThemeId[];
      error: CardThemeErrorState;
      refreshProfile: boolean;
    };

/**
 * Resultado de `PUT /me/theme` → próximo estado do card.
 *
 * - Sucesso: aplica apenas o `theme_id` devolvido pelo servidor (não o pedido
 *   local), preservando a posse já confirmada.
 * - Erro: mantém o card confirmado anterior (reversão/nunca aplicado) e devolve
 *   a mensagem amigável. Em `theme_locked`, o card pedido sai da posse porque o
 *   servidor acabou de confirmar que não pertence ao jogador; quando indicado,
 *   a UI deve reler o perfil para alinhar a posse inteira ao servidor.
 */
export function decideCardThemeSelection(input: {
  currentCardThemeId: CardThemeId;
  requestedCardThemeId: CardThemeId;
  ownedThemeIds: readonly string[] | null | undefined;
  outcome: CardThemeSelectionOutcome;
}): CardThemeSelectionDecision {
  const ownedThemeIds = normalizeOwnedThemeIds(input.ownedThemeIds);

  if (input.outcome.ok) {
    return {
      kind: 'applied',
      cardThemeId: resolveAppliedCardTheme({
        themeId: input.outcome.themeId,
        ownedThemeIds,
      }),
      serverThemeId: input.outcome.themeId,
      ownedThemeIds,
      error: null,
      refreshProfile: false,
    };
  }

  const error = cardThemeErrorState(input.outcome);
  const nextOwned =
    error.kind === 'theme_locked'
      ? ownedThemeIds.filter((id) => id !== input.requestedCardThemeId)
      : ownedThemeIds;
  return {
    kind: 'reverted',
    cardThemeId: input.currentCardThemeId,
    ownedThemeIds: nextOwned,
    error,
    refreshProfile: error.refreshProfile,
  };
}
