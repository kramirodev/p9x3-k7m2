import { ELO_LABEL, eloForDivision, type EloKey } from '../state/elo.ts';
import { cardThemeName } from './themes.ts';

/**
 * Regras puras do card do perfil. O `ProfileCard` só desenha; variante,
 * proporção 4:5 e textos do tema ficam aqui para o teste em Node cobrir a
 * diferença entre `own` e `shared`.
 */

export type ProfileCardVariant = 'own' | 'shared';

/** Desenho de referência: 360×450 = 4:5. */
export const PROFILE_CARD_DESIGN_WIDTH = 360;
export const PROFILE_CARD_DESIGN_HEIGHT = 450;
export const PROFILE_CARD_ASPECT_RATIO = 4 / 5;

/** Coluna sem dado real; nunca preenchemos com número inventado. */
export const PROFILE_CARD_EMPTY_VALUE = '—';

export const PROFILE_CARD_CHECKIN_LABEL = 'Check-in';
export const PROFILE_CARD_SEE_ALL_LABEL = 'Ver todas →';
export const PROFILE_CARD_BADGE_EMPTY_LABEL = 'Nenhuma insígnia equipada';

/** Altura 4:5 da largura disponível; 1080 → 1350. */
export function profileCardHeightForWidth(width: number): number {
  const safe = Number.isFinite(width) && width > 0 ? width : PROFILE_CARD_DESIGN_WIDTH;
  return Math.round(safe * (PROFILE_CARD_DESIGN_HEIGHT / PROFILE_CARD_DESIGN_WIDTH));
}

/**
 * Rótulo de temporada a partir do código canônico do servidor
 * (`progress.season.code` / `track.season.code`).
 *
 * - `T1` … `T12` → `T1` … `T12` (o card mostra "TEMPORADA 1").
 * - Legado `2026-Q4` → `T4 2026` (o card mostra "TEMPORADA 4").
 * - Vazio/ausente → `null` (o card mostra "TEMPORADA", nunca um trimestre
 *   inventado pela data local).
 */
export function seasonLabelFromCode(code: string | null | undefined): string | null {
  const clean = (code ?? '').trim();
  if (!clean) {
    return null;
  }
  const current = clean.match(/^T\s*(\d+)$/i);
  if (current) {
    return `T${Number(current[1])}`;
  }
  const legacy = clean.match(/^(\d{4})\s*[-_ ]?\s*Q\s*([1-4])$/i);
  if (legacy) {
    return `T${Number(legacy[2])} ${legacy[1]}`;
  }
  const quarterFirst = clean.match(/^Q\s*([1-4])\s*[-_/ ]?\s*(\d{4})$/i);
  if (quarterFirst) {
    return `T${Number(quarterFirst[1])} ${quarterFirst[2]}`;
  }
  return clean.toUpperCase();
}

/** Rótulo do card: prefere `progress.season.code` e cai em `track.season.code`. */
export function profileCardSeasonLabel(input: {
  progressCode?: string | null;
  trackCode?: string | null;
}): string | null {
  return seasonLabelFromCode(input.progressCode) ?? seasonLabelFromCode(input.trackCode);
}

/**
 * Topo direito: "TEMPORADA 1" para `T1`/`T1 2026`/`2026-Q1`; sem código
 * válido mostra só "TEMPORADA" (nunca inventa trimestre).
 */
export function profileCardSeasonBadge(seasonLabel: string | null | undefined): string {
  const clean = (seasonLabel ?? '').trim();
  if (!clean) {
    return 'TEMPORADA';
  }
  const match =
    clean.match(/^T\s*(\d+)(?:\s+\d{4})?$/i) ??
    clean.match(/^\d{4}\s*[-_ ]?\s*Q\s*([1-4])$/i) ??
    clean.match(/^Q\s*([1-4])(?:\s*[-_/ ]?\s*\d{4})?$/i);
  return match ? `TEMPORADA ${Number(match[1])}` : clean.toUpperCase();
}

/** Rodapé do card: nome do card atual; o padrão aparece como "PADRÃO". */
export function profileCardThemeLabel(themeId: string | null | undefined): string {
  return cardThemeName(themeId).toUpperCase();
}

/**
 * Rótulo do bloco do elo com o esporte/formato do elo, quando o servidor
 * fornece: "SEU ELO · FUTEVÔLEI 2x2" (ou "ELO" no perfil observado).
 */
export function profileCardEloLabel(input: {
  isSelf?: boolean | null;
  sportLabel?: string | null;
}): string {
  const base = input.isSelf === false ? 'ELO' : 'SEU ELO';
  const sport = (input.sportLabel ?? '').trim();
  return sport ? `${base} · ${sport.toUpperCase()}` : base;
}

/**
 * Posição geral do jogador no servidor, compacta no rodapé do card.
 * `position` nulo nunca vira número: em colocação mostra "EM COLOCAÇÃO" e,
 * sem estado de ranking, não mostra nada.
 */
export function profileCardPositionLabel(input: {
  position: number | null | undefined;
  inPlacement: boolean | null | undefined;
}): string | null {
  if (input.position != null && Number.isFinite(input.position)) {
    return `#${Math.trunc(input.position)} GERAL`;
  }
  if (input.inPlacement === true) {
    return 'EM COLOCAÇÃO';
  }
  return null;
}

const SUBDIVISION_LABELS: Record<number, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };
const PLACEMENT_MATCHES_TOTAL = 5;

function normalizedToken(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
}

export function isPlacementLabel(value: string | null | undefined): boolean {
  const token = normalizedToken(value);
  return (
    token === 'PROVISORIO' ||
    token === 'PROVISIONAL' ||
    token === 'EM COLOCACAO' ||
    token.startsWith('EM COLOCACAO ') ||
    token.startsWith('EM COLOCACAO(')
  );
}

/**
 * Colocação/sem posição canônica do card: qualquer marcador de colocação
 * (flag canônica, provisório ou rótulo "PROVISÓRIO"/"EM COLOCAÇÃO (N/5)")
 * vence um elo/divisão antigo que tenha sobrado no mesmo payload.
 */
export function profileCardInPlacement(input: {
  elo?: string | null;
  qualifier?: string | null;
  fallbackLabel?: string | null;
  inPlacement?: boolean | null;
  provisional?: boolean | null;
}): boolean {
  return (
    input.inPlacement === true ||
    input.provisional === true ||
    isPlacementLabel(input.elo) ||
    isPlacementLabel(input.qualifier) ||
    isPlacementLabel(input.fallbackLabel)
  );
}

export type ProfileEmblemKey = EloKey | 'em-colocacao';

/**
 * Emblema determinístico do perfil/card a partir do elo/divisão confirmados
 * do formato principal.
 *
 * Não usa `in_legend` como atalho: uma flag antiga/inconsistente de outro
 * formato ou cache não pode transformar COROADO em LENDA. LENDA só aparece
 * quando o próprio elo/divisão resolve para `lenda`. Colocação/sem posição
 * (`in_placement`, provisório, `PROVISÓRIO` ou `EM COLOCAÇÃO (N/5)`) sempre
 * usa o emblema de colocação, mesmo que um `elo` antigo tenha sobrado no
 * payload. Sem elo/divisão válidos devolve `null` (sem emblema inventado).
 */
export function resolveProfileEmblemKey(input: {
  elo?: string | null;
  qualifier?: string | null;
  fallbackLabel?: string | null;
  inPlacement?: boolean | null;
  provisional?: boolean | null;
}): ProfileEmblemKey | null {
  if (profileCardInPlacement(input)) {
    return 'em-colocacao';
  }
  const fromElo = eloForDivision(input.elo);
  if (fromElo) {
    return fromElo;
  }
  const fromQualifier = eloForDivision(input.qualifier);
  if (fromQualifier) {
    return fromQualifier;
  }
  const fallback = (input.fallbackLabel ?? '').trim();
  if (fallback) {
    if (normalizedToken(fallback).startsWith('SEM COLOCACAO')) {
      return null;
    }
    const first = fallback.split(/[\s(]/)[0];
    const fromLabel = eloForDivision(first);
    if (fromLabel) {
      return fromLabel;
    }
  }
  return null;
}

/**
 * Emblema do card do perfil (próprio ou observado) a partir do mesmo
 * `ProfileCardData`: o qualificador `PROVISÓRIO`/`EM COLOCAÇÃO` também conta
 * como colocação quando `inPlacement` chega ausente ou falso de um cache
 * antigo, em vez de deixar um `elo` defasado escolher um emblema de divisão.
 */
export function resolveProfileCardEmblem(input: {
  elo?: string | null;
  qualifier?: string | null;
  fallbackLabel?: string | null;
  tier?: string | null;
  inPlacement?: boolean | null;
  provisional?: boolean | null;
}): ProfileEmblemKey | null {
  const placementQualifier = isPlacementLabel(input.qualifier);
  return resolveProfileEmblemKey({
    elo: input.elo,
    qualifier: input.qualifier,
    fallbackLabel: input.fallbackLabel ?? input.qualifier ?? input.tier,
    inPlacement: input.inPlacement === true || placementQualifier,
    provisional: input.provisional === true || placementQualifier,
  });
}

export type ProfileCardEloBlock = {
  /** "COMPETIDOR III", "LENDA" ou "EM COLOCAÇÃO (N/5)". */
  title: string;
  /** Número de OP como texto; `—` na colocação e `null` quando não veio. */
  op: string | null;
};

/**
 * Bloco "SEU ELO": usa o estado canônico do servidor (`elo`, `subdivision`,
 * `in_placement`, `op`) e só recorre ao rótulo legado quando o contrato novo
 * não veio. `in_legend` é mantido no tipo por compatibilidade, mas não decide
 * sozinho: LENDA só quando o elo/divisão confirmados são Lenda de fato.
 * Nunca deriva OP de MMR/RD nem subdivisão de progresso.
 */
export function profileCardEloBlock(input: {
  fallbackLabel: string | null | undefined;
  elo: string | null | undefined;
  /** Divisão legada do card público ("COROADO") ou rótulo do próprio perfil. */
  qualifier?: string | null;
  subdivision: number | null | undefined;
  op: number | null | undefined;
  inPlacement: boolean | null | undefined;
  provisional?: boolean | null;
  placementMatchesPlayed: number | null | undefined;
  inLegend: boolean | null | undefined;
}): ProfileCardEloBlock {
  const inPlacement =
    input.inPlacement === true ||
    input.provisional === true ||
    isPlacementLabel(input.elo) ||
    isPlacementLabel(input.qualifier) ||
    isPlacementLabel(input.fallbackLabel);
  let title: string;
  if (inPlacement) {
    const played =
      input.placementMatchesPlayed != null && Number.isFinite(input.placementMatchesPlayed)
        ? Math.max(0, Math.min(PLACEMENT_MATCHES_TOTAL, Math.trunc(input.placementMatchesPlayed)))
        : null;
    title = played != null ? `EM COLOCAÇÃO (${played}/5)` : 'EM COLOCAÇÃO';
  } else {
    const key = resolveProfileEmblemKey({
      elo: input.elo,
      qualifier: input.qualifier,
      inPlacement: false,
    });
    if (key && key !== 'em-colocacao') {
      const subdivision =
        input.subdivision != null ? SUBDIVISION_LABELS[Math.trunc(input.subdivision)] : null;
      title = subdivision && key !== 'lenda' ? `${ELO_LABEL[key]} ${subdivision}` : ELO_LABEL[key];
    } else {
      title =
        input.fallbackLabel?.trim() || (key === 'em-colocacao' ? 'EM COLOCAÇÃO' : 'SEM COLOCAÇÃO');
    }
  }
  const op = inPlacement
    ? '—'
    : input.op != null && Number.isFinite(input.op)
      ? String(Math.trunc(input.op))
      : null;
  return { title, op };
}

/** Número de slots de insígnia no card do perfil. */
export const PROFILE_CARD_BADGE_SLOTS = 3;

/**
 * Slots de insígnia do card: até 3 nomes, sem espaços nas pontas nem vazios,
 * preservando o nome como o servidor entrega (para o card quebrar em até 2
 * linhas sem truncar). Espaços sem insígnia viram `null`.
 */
export function profileCardBadges(
  badges: readonly (string | null | undefined)[] | null | undefined,
): (string | null)[] {
  const names = (badges ?? [])
    .map((name) => (name ?? '').trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .slice(0, PROFILE_CARD_BADGE_SLOTS);
  return Array.from({ length: PROFILE_CARD_BADGE_SLOTS }, (_, index) => names[index] ?? null);
}

/** Resumo de insígnias da variante `own`. */
export function profileCardBadgeSummary(
  badgeCount: number | null | undefined,
  equipped: number,
): string {
  if (badgeCount != null && badgeCount > 0) {
    return `${badgeCount} ${badgeCount === 1 ? 'insígnia conquistada' : 'insígnias conquistadas'}`;
  }
  if (equipped > 0) {
    return `${equipped} ${equipped === 1 ? 'insígnia equipada' : 'insígnias equipadas'}`;
  }
  return PROFILE_CARD_BADGE_EMPTY_LABEL;
}

export type ProfileCardChrome = {
  /** "Nenhuma insígnia equipada" (ou a contagem); só no `own`. */
  badgeSummary: string | null;
  /** "Check-in 92%"; só no `own`. */
  checkin: string | null;
  /** "0 ingressos na carteira"; só no `own`. */
  wallet: string | null;
  /** "Ver todas →"; só no `own`. */
  seeAll: string | null;
};

/**
 * Textos que existem apenas na aba do próprio perfil. `shared` devolve tudo
 * `null`, garantindo que card compartilhável e perfil observado não os exibam.
 */
export function profileCardChrome(
  variant: ProfileCardVariant,
  input: {
    badgeSummary: string;
    presence: string;
    walletLine: string;
  },
): ProfileCardChrome {
  if (variant === 'shared') {
    return { badgeSummary: null, checkin: null, wallet: null, seeAll: null };
  }
  return {
    badgeSummary: input.badgeSummary,
    checkin: `${PROFILE_CARD_CHECKIN_LABEL} ${input.presence}`,
    wallet: input.walletLine.trim() || null,
    seeAll: PROFILE_CARD_SEE_ALL_LABEL,
  };
}

export type ProfileCardMetric = {
  label: string;
  value: string;
}; /**
 * Três colunas do card. Valor ausente vira "—"; não derivamos vitórias de
 * sequência nem preenchemos presença que o contrato não devolveu.
 */
export function profileCardMetrics(input: {
  record: number | null | undefined;
  wins: number | null | undefined;
  presence: string | null | undefined;
}): ProfileCardMetric[] {
  const matches = input.record != null ? String(input.record) : PROFILE_CARD_EMPTY_VALUE;
  const presence = input.presence?.trim() || PROFILE_CARD_EMPTY_VALUE;
  const winRate =
    input.record != null && input.record > 0 && input.wins != null
      ? `${Math.round((input.wins / input.record) * 100)}%`
      : PROFILE_CARD_EMPTY_VALUE;
  return [
    { label: 'Partidas', value: matches },
    { label: 'Presença', value: presence },
    { label: 'Vitórias', value: winRate },
  ];
}
