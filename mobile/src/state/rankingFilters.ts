/**
 * Estado puro do ranking global (Q-86 UI): elo, posição e esporte.
 *
 * A tela de Ranking consulta `GET /rankings` sem `format_id` (global por
 * elo/OP) e combina os filtros por interseção no servidor. A posição é sempre
 * recalculada pelo backend dentro do conjunto filtrado — aqui só montamos a
 * query repetida (`elo`, `sport`, `format_id`) e o resumo exibido na tela.
 *
 * Sem imports de runtime: o módulo é testado direto no Node (`node --test`).
 */

export type RankingEloValue = 'INICIADO' | 'COMPETIDOR' | 'CAMPEAO' | 'COROADO' | 'LENDA';

export type RankingEloOption = { value: RankingEloValue; label: string };

/** Valores canônicos aceitos pelo backend, na ordem de exibição. */
export const RANKING_ELO_OPTIONS: readonly RankingEloOption[] = [
  { value: 'INICIADO', label: 'Iniciado' },
  { value: 'COMPETIDOR', label: 'Competidor' },
  { value: 'CAMPEAO', label: 'Campeão' },
  { value: 'COROADO', label: 'Coroado' },
  { value: 'LENDA', label: 'Lenda' },
];

const ELO_ALIASES: Record<string, RankingEloValue> = {
  INICIADO: 'INICIADO',
  BRONZE: 'INICIADO',
  COMPETIDOR: 'COMPETIDOR',
  PRATA: 'COMPETIDOR',
  SILVER: 'COMPETIDOR',
  CAMPEAO: 'CAMPEAO',
  OURO: 'CAMPEAO',
  GOLD: 'CAMPEAO',
  COROADO: 'COROADO',
  PLATINA: 'COROADO',
  PLATINUM: 'COROADO',
  LENDA: 'LENDA',
  DIAMANTE: 'LENDA',
  DIAMOND: 'LENDA',
};

function normalizeToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

/** Converte texto/divisão legada para o valor canônico do filtro de elo. */
export function canonicalRankingElo(value: string | null | undefined): RankingEloValue | null {
  if (!value) {
    return null;
  }
  return ELO_ALIASES[normalizeToken(value)] ?? null;
}

export function rankingEloLabel(value: string | null | undefined): string {
  const canonical = canonicalRankingElo(value);
  return RANKING_ELO_OPTIONS.find((option) => option.value === canonical)?.label ?? '';
}

/** Deduplica e ordena pela ordem canônica; descarta valores desconhecidos. */
export function normalizeRankingEloList(values: readonly string[]): RankingEloValue[] {
  const selected = new Set<RankingEloValue>();
  for (const value of values) {
    const canonical = canonicalRankingElo(value);
    if (canonical) {
      selected.add(canonical);
    }
  }
  return RANKING_ELO_OPTIONS.map((option) => option.value).filter((value) => selected.has(value));
}

export type RankingPositionKey = 'all' | 'top10' | '11-50' | '51-100' | '100+';

export type RankingPositionOption = {
  key: RankingPositionKey;
  label: string;
  min: number | null;
  max: number | null;
};

/** Faixas de posição recalculadas pelo backend dentro do conjunto filtrado. */
export const RANKING_POSITION_OPTIONS: readonly RankingPositionOption[] = [
  { key: 'all', label: 'Todas', min: null, max: null },
  { key: 'top10', label: 'Top 10', min: 1, max: 10 },
  { key: '11-50', label: '11–50', min: 11, max: 50 },
  { key: '51-100', label: '51–100', min: 51, max: 100 },
  { key: '100+', label: '100+', min: 101, max: null },
];

export function rankingPositionOption(key: RankingPositionKey): RankingPositionOption {
  return (
    RANKING_POSITION_OPTIONS.find((option) => option.key === key) ?? RANKING_POSITION_OPTIONS[0]
  );
}

export function positionRange(key: RankingPositionKey): { min: number | null; max: number | null } {
  const option = rankingPositionOption(key);
  return { min: option.min, max: option.max };
}

export function positionKeyFromRange(
  min: number | null | undefined,
  max: number | null | undefined,
): RankingPositionKey {
  const found = RANKING_POSITION_OPTIONS.find(
    (option) => option.min === (min ?? null) && option.max === (max ?? null),
  );
  return found?.key ?? 'all';
}

export type RankingFilters = {
  elo: RankingEloValue[];
  sports: string[];
  position: RankingPositionKey;
  formatIds: string[];
};

export const DEFAULT_RANKING_FILTERS: RankingFilters = {
  elo: [],
  sports: [],
  position: 'all',
  formatIds: [],
};

/** Sempre devolve um objeto novo: limpar não compartilha o default. */
export function clearRankingFilters(): RankingFilters {
  return { elo: [], sports: [], position: 'all', formatIds: [] };
}

function uniqueTrimmed(values: readonly string[] | null | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values ?? []) {
    if (typeof raw !== 'string') {
      continue;
    }
    const value = raw.trim();
    if (!value || seen.has(value)) {
      continue;
    }
    seen.add(value);
    out.push(value);
  }
  return out;
}

export function normalizeRankingFilters(
  filters: Partial<RankingFilters> | null | undefined,
): RankingFilters {
  return {
    elo: normalizeRankingEloList(filters?.elo ?? []),
    sports: uniqueTrimmed(filters?.sports),
    position: rankingPositionOption(filters?.position ?? 'all').key,
    formatIds: uniqueTrimmed(filters?.formatIds),
  };
}

export function isDefaultRankingFilters(filters: RankingFilters): boolean {
  const normalized = normalizeRankingFilters(filters);
  return (
    normalized.elo.length === 0 &&
    normalized.sports.length === 0 &&
    normalized.position === 'all' &&
    normalized.formatIds.length === 0
  );
}

/** Contagem exibida no botão "Filtros (N)": cada seleção conta uma vez. */
export function activeRankingFilterCount(filters: RankingFilters): number {
  const normalized = normalizeRankingFilters(filters);
  return (
    normalized.elo.length +
    normalized.sports.length +
    (normalized.position !== 'all' ? 1 : 0) +
    normalized.formatIds.length
  );
}

/**
 * Filtros que decidem se o usuário aparece no conjunto (`me`). A faixa de
 * posição não exclui `me`: o backend devolve `me` ignorando posição/offset.
 */
export function hasRankingMembershipFilters(filters: RankingFilters): boolean {
  const normalized = normalizeRankingFilters(filters);
  return (
    normalized.elo.length > 0 || normalized.sports.length > 0 || normalized.formatIds.length > 0
  );
}

export function toggleRankingValue<T>(values: readonly T[], value: T): T[] {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
}

export type RankingQueryParams = {
  formatIds?: readonly string[];
  elo?: readonly string[];
  sport?: readonly string[];
  positionMin?: number | null;
  positionMax?: number | null;
  limit?: number;
  offset?: number;
};

function positiveInt(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) {
    return null;
  }
  const int = Math.trunc(value);
  return int >= 1 ? int : null;
}

function nonNegativeInt(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) {
    return null;
  }
  const int = Math.trunc(value);
  return int >= 0 ? int : null;
}

/**
 * Query repetida e encodada do `GET /rankings`: nunca usa `format_id` no
 * ranking global e nunca inventa chaves fora do contrato.
 */
export function buildRankingQuery(params: RankingQueryParams = {}): string {
  const pairs: [string, string][] = [];
  for (const id of uniqueTrimmed(params.formatIds)) {
    pairs.push(['format_id', id]);
  }
  for (const elo of normalizeRankingEloList(params.elo ?? [])) {
    pairs.push(['elo', elo]);
  }
  for (const sport of uniqueTrimmed(params.sport)) {
    pairs.push(['sport', sport]);
  }
  const min = positiveInt(params.positionMin);
  const max = positiveInt(params.positionMax);
  if (min != null) {
    pairs.push(['position_min', String(min)]);
  }
  if (max != null) {
    pairs.push(['position_max', String(max)]);
  }
  const limit = positiveInt(params.limit);
  if (limit != null && params.limit !== undefined) {
    pairs.push(['limit', String(limit)]);
  }
  const offset = nonNegativeInt(params.offset);
  if (offset != null && params.offset !== undefined) {
    pairs.push(['offset', String(offset)]);
  }
  if (pairs.length === 0) {
    return '';
  }
  return `?${pairs
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&')}`;
}

export function rankingRequestParams(
  filters: RankingFilters,
  page: { limit?: number; offset?: number } = {},
): RankingQueryParams {
  const normalized = normalizeRankingFilters(filters);
  const { min, max } = positionRange(normalized.position);
  return {
    formatIds: normalized.formatIds,
    elo: normalized.elo,
    sport: normalized.sports,
    positionMin: min,
    positionMax: max,
    limit: page.limit,
    offset: page.offset,
  };
}

export function rankingFiltersQuery(
  filters: RankingFilters,
  page: { limit?: number; offset?: number } = {},
): string {
  return buildRankingQuery(rankingRequestParams(filters, page));
}

/** Resumo curto dos filtros ativos: "Competidor, Coroado · Futebol · Top 10". */
export function rankingFilterSummary(
  filters: RankingFilters,
  sportLabel?: (slug: string) => string | null | undefined,
): string {
  const normalized = normalizeRankingFilters(filters);
  const parts: string[] = [];
  if (normalized.elo.length > 0) {
    parts.push(normalized.elo.map((value) => rankingEloLabel(value)).join(', '));
  }
  if (normalized.sports.length > 0) {
    parts.push(normalized.sports.map((slug) => sportLabel?.(slug)?.trim() || slug).join(', '));
  }
  if (normalized.position !== 'all') {
    parts.push(rankingPositionOption(normalized.position).label);
  }
  return parts.join(' · ');
}

export function rankingMatchesLabel(matchesPlayed: number | null | undefined): string {
  const matches =
    matchesPlayed != null && Number.isFinite(matchesPlayed)
      ? Math.max(0, Math.trunc(matchesPlayed))
      : 0;
  return matches === 1 ? '1 partida' : `${matches} partidas`;
}

/** Winrate 0..1 do backend vira percentual inteiro; ausente vira "—". */
export function rankingWinrateLabel(winrate: number | null | undefined): string {
  if (winrate == null || !Number.isFinite(winrate)) {
    return '—';
  }
  const clamped = Math.max(0, Math.min(1, winrate));
  return `${Math.round(clamped * 100)}%`;
}

export function rankingPlayerStatsLabel(
  matchesPlayed: number | null | undefined,
  winrate: number | null | undefined,
): string {
  const base = rankingMatchesLabel(matchesPlayed);
  const percent = rankingWinrateLabel(winrate);
  return percent === '—' ? base : `${base} · ${percent} vitórias`;
}

/** Esporte do elo visível: "Futebol · Futebol 5x5" (sem repetir o nome). */
export function rankingSportLabel(
  sportName: string | null | undefined,
  formatName?: string | null,
): string {
  const sport = (sportName ?? '').trim();
  const format = (formatName ?? '').trim();
  if (sport && format && format.toLowerCase() !== sport.toLowerCase()) {
    return `${sport} · ${format}`;
  }
  return sport || format;
}

export function rankingEntryMetaLabel(
  eloLabel: string | null | undefined,
  sportName: string | null | undefined,
  formatName?: string | null,
): string {
  const parts = [(eloLabel ?? '').trim(), rankingSportLabel(sportName, formatName)].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : '—';
}

export type MeCardModel = {
  positionText: string;
  matchesText: string;
  detailText: string;
};

/**
 * Cartão "Você": usa `me` do conjunto filtrado (mesmo fora da página/faixa
 * de posição). Sem `me`, nunca inventa posição nem partidas.
 */
export function meCardModel(input: {
  me: {
    position: number;
    matches_played: number;
    sport_name?: string | null;
    format_name?: string | null;
  } | null;
  /** Rótulo de elo já resolvido (servidor ou legado por divisão). */
  eloLabel?: string | null;
  filterActive: boolean;
  ratingError?: boolean;
  loading?: boolean;
}): MeCardModel {
  const { me, eloLabel, filterActive, ratingError, loading } = input;
  if (me) {
    const parts = [
      (eloLabel ?? '').trim(),
      rankingSportLabel(me.sport_name, me.format_name),
    ].filter(Boolean);
    return {
      positionText: `#${me.position}`,
      matchesText: rankingMatchesLabel(me.matches_played),
      detailText: parts.length > 0 ? parts.join(' · ') : 'Sem partida ranqueada',
    };
  }
  return {
    positionText: '—',
    matchesText: '—',
    detailText: ratingError
      ? 'Posição indisponível'
      : loading
        ? 'Carregando colocação…'
        : filterActive
          ? 'Sem colocação nos filtros'
          : 'Sem partida ranqueada',
  };
}

export function hasMoreRankingEntries(loaded: number, total: number): boolean {
  return Number.isFinite(total) && total > loaded;
}
