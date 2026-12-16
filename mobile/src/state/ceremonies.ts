import { ELO_LABEL, ELO_ORDER, eloForDivision, type EloKey } from './elo.ts';

/**
 * Lógica pura das cerimônias do storyboard (Q-98).
 *
 * Nada aqui fala com React, rede ou storage: recebe somente snapshots já
 * confirmados pelo servidor (o último valor confirmado no cliente e o novo
 * valor confirmado) e devolve blocos, timelines, câmera e rótulos. As cenas
 * 1, 2, 3, 5 e 6 consomem estes helpers.
 */

export const PLACEMENT_MATCHES_TOTAL = 5;
export const CASUAL_NO_OP_NOTICE = 'Partida casual — sem OP/elo';

/** Cores editoriais fixas das cenas de tela cheia: preto, papel e vermelho. */
export const ceremonyTones = {
  bg: '#0E0E10',
  paper: '#F5F5F7',
  muted: '#A1A1AA',
  line: '#27272D',
  red: '#C62828',
  redStrong: '#EF4444',
} as const;

export type RatingSnapshot = {
  op?: number | null;
  elo?: string | null;
  subdivision?: number | null;
  in_legend?: boolean | null;
  in_placement?: boolean | null;
  placement_matches_played?: number | null;
  position?: number | null;
  provisional?: boolean | null;
  division?: string | null;
};

function intOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : null;
}

function nonNegativeInt(value: number | null | undefined, fallback = 0): number {
  const parsed = intOrNull(value);
  return parsed == null ? fallback : Math.max(0, parsed);
}

const SUBDIVISION_ROMAN: Record<number, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };

export function subdivisionRoman(subdivision: number | null | undefined): string | null {
  const value = intOrNull(subdivision);
  return value != null ? (SUBDIVISION_ROMAN[value] ?? null) : null;
}

export function ratingInPlacement(rating: RatingSnapshot | null | undefined): boolean {
  if (!rating) {
    return false;
  }
  if (typeof rating.in_placement === 'boolean') {
    return rating.in_placement;
  }
  return ratingEloKey(rating) == null && nonNegativeInt(rating.op) === 0;
}

/** Elo canônico da leitura (`LENDA` quando `in_legend` está ligado). */
export function ratingEloKey(rating: RatingSnapshot | null | undefined): EloKey | null {
  if (!rating || rating.in_placement === true) {
    return null;
  }
  if (rating.in_legend === true) {
    return 'lenda';
  }
  const direct = eloForDivision(rating.elo ?? rating.division);
  return direct;
}

/** Rótulo de exibição da divisão, ex.: `COROADO II`, `LENDA`, `EM COLOCAÇÃO`. */
export function ratingEloLabel(rating: RatingSnapshot | null | undefined): string {
  if (!rating) {
    return '—';
  }
  const key = ratingEloKey(rating);
  if (!key) {
    return ratingInPlacement(rating) ? 'EM COLOCAÇÃO' : '—';
  }
  if (key === 'lenda') {
    return ELO_LABEL.lenda;
  }
  const roman = subdivisionRoman(rating.subdivision);
  return roman ? `${ELO_LABEL[key]} ${roman}` : ELO_LABEL[key];
}

export type OpBlock = {
  kind: 'op';
  from: number;
  to: number;
  delta: number;
  direction: 'up' | 'down' | 'stay';
  /** Rótulo com sinal, ex.: `+18`, `-12`, `0`. */
  deltaLabel: string;
  /** Texto resumido `OP 124 → 142` (o número final conta na cena). */
  fromLabel: string;
  toLabel: string;
};

export type PlacementBlock = {
  kind: 'placement';
  from: number;
  played: number;
  total: number;
};

export type EloBlock = {
  kind: 'elo';
  fromKey: EloKey | null;
  toKey: EloKey;
  fromLabel: string;
  toLabel: string;
  op: number;
  direction: 'up' | 'down' | 'lenda';
  inLegend: boolean;
  /** Rótulo curto usado no destaque, ex.: `COROADO II`. */
  label: string;
};

export type PositionBlock = {
  kind: 'position';
  from: number | null;
  to: number | null;
  direction: 'up' | 'down' | 'entered' | 'left';
  fromLabel: string;
  toLabel: string;
};

export type RatingBlock = OpBlock | PlacementBlock | EloBlock | PositionBlock;

function formatPosition(position: number | null): string {
  return position == null ? '—' : `#${position}`;
}

function eloRankIndex(key: EloKey): number {
  return ELO_ORDER.indexOf(key);
}

function subdivisionRank(subdivision: number | null): number | null {
  return subdivision == null ? null : subdivision;
}

function eloDirection(
  prevKey: EloKey | null,
  prevSub: number | null,
  nextKey: EloKey,
  nextSub: number | null,
): 'up' | 'down' | 'lenda' {
  if (nextKey === 'lenda' && prevKey !== 'lenda') {
    return 'lenda';
  }
  if (prevKey == null) {
    return 'up';
  }
  const prevIndex = eloRankIndex(prevKey);
  const nextIndex = eloRankIndex(nextKey);
  if (nextIndex > prevIndex) {
    return 'up';
  }
  if (nextIndex < prevIndex) {
    return 'down';
  }
  // Em Lenda não há subdivisão; a queda para qualquer elo anterior já caiu acima.
  if (nextKey === 'lenda') {
    return 'up';
  }
  const a = subdivisionRank(prevSub);
  const b = subdivisionRank(nextSub);
  if (a != null && b != null && a !== b) {
    // 1 = I é o topo da subdivisão; número menor é subida.
    return b < a ? 'up' : 'down';
  }
  return 'up';
}

/**
 * Blocos que realmente mudaram entre o último snapshot confirmado e o novo,
 * sempre na ordem OP/colocação → elo → posição. Sem mudança devolve `[]`.
 */
export function ratingBlocks(
  previous: RatingSnapshot | null | undefined,
  next: RatingSnapshot | null | undefined,
): RatingBlock[] {
  if (!previous || !next) {
    return [];
  }
  const blocks: RatingBlock[] = [];
  const prevKey = ratingEloKey(previous);
  const nextKey = ratingEloKey(next);
  const prevPlaced = prevKey != null;
  const nextPlaced = nextKey != null;
  const prevPlacement = ratingInPlacement(previous);
  const nextPlacement = ratingInPlacement(next) && !nextPlaced;
  const prevOp = nonNegativeInt(previous.op);
  const nextOp = nonNegativeInt(next.op);
  const prevPlayed = Math.max(
    0,
    Math.min(PLACEMENT_MATCHES_TOTAL, nonNegativeInt(previous.placement_matches_played)),
  );
  const nextPlayed = Math.max(
    0,
    Math.min(PLACEMENT_MATCHES_TOTAL, nonNegativeInt(next.placement_matches_played)),
  );

  const prevSub = intOrNull(previous.subdivision);
  const nextSub = intOrNull(next.subdivision);
  const prevLegend = previous.in_legend === true || prevKey === 'lenda';
  const nextLegend = next.in_legend === true || nextKey === 'lenda';
  const eloChanged =
    nextPlaced &&
    (prevKey !== nextKey ||
      (nextKey !== 'lenda' && prevSub !== nextSub) ||
      prevLegend !== nextLegend);

  // Colocação: sem OP, a barra de 5 traços é o bloco principal.
  if (prevPlacement && nextPlacement && nextPlayed !== prevPlayed) {
    blocks.push({
      kind: 'placement',
      from: prevPlayed,
      played: nextPlayed,
      total: PLACEMENT_MATCHES_TOTAL,
    });
  } else if (prevPlacement && !nextPlacement && nextPlaced) {
    const played = nextPlayed > 0 ? nextPlayed : Math.min(PLACEMENT_MATCHES_TOTAL, prevPlayed + 1);
    blocks.push({ kind: 'placement', from: prevPlayed, played, total: PLACEMENT_MATCHES_TOTAL });
  }

  // OP: entra grande no centro quando o jogador já estava colocado e o OP mudou.
  if (prevPlaced && nextPlaced && nextOp !== prevOp) {
    const delta = nextOp - prevOp;
    blocks.push({
      kind: 'op',
      from: prevOp,
      to: nextOp,
      delta,
      direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'stay',
      deltaLabel: delta > 0 ? `+${delta}` : String(delta),
      fromLabel: `OP ${prevOp}`,
      toLabel: `OP ${nextOp}`,
    });
  }

  // Elo: escada/câmera quando a divisão (ou subdivisão/Lenda) mudou.
  if (eloChanged && nextKey) {
    const direction = eloDirection(prevKey, prevSub, nextKey, nextSub);
    blocks.push({
      kind: 'elo',
      fromKey: prevKey,
      toKey: nextKey,
      fromLabel: prevKey ? ratingEloLabel(previous) : 'EM COLOCAÇÃO',
      toLabel: ratingEloLabel(next),
      op: nextOp,
      direction,
      inLegend: nextKey === 'lenda' || nextLegend,
      label: ratingEloLabel(next),
    });
  }

  // Posição no ranking.
  const prevPos = intOrNull(previous.position);
  const nextPos = intOrNull(next.position);
  if (prevPos !== nextPos) {
    const direction: PositionBlock['direction'] =
      prevPos == null && nextPos != null
        ? 'entered'
        : prevPos != null && nextPos == null
          ? 'left'
          : nextPos != null && prevPos != null && nextPos < prevPos
            ? 'up'
            : 'down';
    blocks.push({
      kind: 'position',
      from: prevPos,
      to: nextPos,
      direction,
      fromLabel: formatPosition(prevPos),
      toLabel: formatPosition(nextPos),
    });
  }

  return blocks;
}

export const POST_MATCH_BLOCK_MS = 500;
export const POST_MATCH_FINAL_HOLD_MS = 300;

export const ELO_CAMERA_MS = 600;
export const ELO_FOCUS_MS = 200;
export const ELO_FINAL_HOLD_MS = 250;

export type CeremonyKind = 'post-match' | 'elo';
export type CeremonyStepName = 'op' | 'placement' | 'elo' | 'position' | 'final';

export type CeremonyStep = {
  name: CeremonyStepName;
  blockIndex: number | null;
  startMs: number;
  durationMs: number;
  endMs: number;
};

export type CeremonyPlan = {
  kind: CeremonyKind;
  blocks: RatingBlock[];
  steps: CeremonyStep[];
  totalMs: number;
  finalHoldMs: number;
};

function blockStepName(block: RatingBlock): CeremonyStepName {
  return block.kind;
}

/**
 * Monta a cena a partir dos blocos que mudaram:
 * - só elo mudou → cena 2 (câmera pela escada, ~1 s);
 * - qualquer outra combinação → cena 1 em sequência (~0,5 s por bloco).
 */
export function ratingCeremonyPlan(
  previous: RatingSnapshot | null | undefined,
  next: RatingSnapshot | null | undefined,
): CeremonyPlan | null {
  const blocks = ratingBlocks(previous, next);
  if (blocks.length === 0) {
    return null;
  }
  const kind: CeremonyKind = blocks.length === 1 && blocks[0].kind === 'elo' ? 'elo' : 'post-match';
  const steps: CeremonyStep[] = [];
  let cursor = 0;
  if (kind === 'elo') {
    const add = (name: CeremonyStepName, blockIndex: number | null, durationMs: number) => {
      steps.push({
        name,
        blockIndex,
        startMs: cursor,
        durationMs,
        endMs: cursor + durationMs,
      });
      cursor += durationMs;
    };
    add('elo', 0, ELO_CAMERA_MS);
    add('final', 0, ELO_FOCUS_MS + ELO_FINAL_HOLD_MS);
    return {
      kind,
      blocks,
      steps,
      totalMs: cursor,
      finalHoldMs: ELO_FINAL_HOLD_MS,
    };
  }
  blocks.forEach((block, index) => {
    steps.push({
      name: blockStepName(block),
      blockIndex: index,
      startMs: cursor,
      durationMs: POST_MATCH_BLOCK_MS,
      endMs: cursor + POST_MATCH_BLOCK_MS,
    });
    cursor += POST_MATCH_BLOCK_MS;
  });
  steps.push({
    name: 'final',
    blockIndex: null,
    startMs: cursor,
    durationMs: POST_MATCH_FINAL_HOLD_MS,
    endMs: cursor + POST_MATCH_FINAL_HOLD_MS,
  });
  cursor += POST_MATCH_FINAL_HOLD_MS;
  return { kind, blocks, steps, totalMs: cursor, finalHoldMs: POST_MATCH_FINAL_HOLD_MS };
}

/** Cena 2 isolada: mesma timeline de `ratingCeremonyPlan` para um bloco de elo. */
export function eloCeremonyPlan(block: EloBlock): CeremonyPlan {
  const cameraEnd = ELO_CAMERA_MS;
  const focusEnd = cameraEnd + ELO_FOCUS_MS;
  const total = focusEnd + ELO_FINAL_HOLD_MS;
  return {
    kind: 'elo',
    blocks: [block],
    steps: [
      { name: 'elo', blockIndex: 0, startMs: 0, durationMs: cameraEnd, endMs: cameraEnd },
      {
        name: 'final',
        blockIndex: 0,
        startMs: cameraEnd,
        durationMs: ELO_FOCUS_MS + ELO_FINAL_HOLD_MS,
        endMs: total,
      },
    ],
    totalMs: total,
    finalHoldMs: ELO_FINAL_HOLD_MS,
  };
}

export type CeremonyFrame = {
  step: CeremonyStepName;
  blockIndex: number | null;
  progress: number;
  localMs: number;
  final: boolean;
  finished: boolean;
};

/** Quadro da timeline; com redução de movimento já é o estado final direto. */
export function ceremonyFrame(
  plan: CeremonyPlan,
  elapsedMs: number,
  reduceMotion = false,
): CeremonyFrame {
  if (reduceMotion || !Number.isFinite(elapsedMs) || elapsedMs >= plan.totalMs) {
    return {
      step: 'final',
      blockIndex: null,
      progress: 1,
      localMs: plan.finalHoldMs,
      final: true,
      finished: true,
    };
  }
  const time = Math.max(0, elapsedMs);
  const step = plan.steps.find((item) => time < item.endMs) ?? plan.steps[plan.steps.length - 1];
  const localMs = Math.max(0, Math.min(step.durationMs, time - step.startMs));
  const progress = step.durationMs > 0 ? localMs / step.durationMs : 1;
  return {
    step: step.name,
    blockIndex: step.blockIndex,
    progress,
    localMs,
    final: step.name === 'final',
    finished: false,
  };
}

/** Estado de exibição da cena: pular/voltar leva direto ao estado final. */
export type CeremonyRun = {
  elapsedMs: number;
  skipped: boolean;
  finished: boolean;
};

export function initialCeremonyRun(plan: CeremonyPlan, reduceMotion: boolean): CeremonyRun {
  if (reduceMotion) {
    return { elapsedMs: plan.totalMs, skipped: false, finished: true };
  }
  return { elapsedMs: 0, skipped: false, finished: false };
}

export function skipCeremonyRun(plan: CeremonyPlan, run: CeremonyRun): CeremonyRun {
  if (run.finished) {
    return run;
  }
  return { elapsedMs: plan.totalMs, skipped: true, finished: true };
}

export function finishCeremonyRun(plan: CeremonyPlan, run: CeremonyRun): CeremonyRun {
  if (run.finished) {
    return run;
  }
  return { elapsedMs: plan.totalMs, skipped: false, finished: true };
}

/** Contagem textual (OP, saldo): valor inteiro correspondente ao progresso 0..1. */
export function countAt(from: number, to: number, progress: number): number {
  const a = Number.isFinite(from) ? Math.trunc(from) : 0;
  const b = Number.isFinite(to) ? Math.trunc(to) : 0;
  const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 1;
  return Math.round(a + (b - a) * p);
}

/**
 * Escada de elos exibida de cima para baixo: Lenda no topo. A câmera sobe
 * quando o índice final é menor que o inicial.
 */
export const ELO_LADDER_TOP_DOWN: readonly EloKey[] = [
  'lenda',
  'coroado',
  'campeao',
  'competidor',
  'iniciado',
];

export function eloLadderIndex(key: EloKey | null | undefined): number | null {
  if (!key) {
    return null;
  }
  const index = ELO_LADDER_TOP_DOWN.indexOf(key);
  return index >= 0 ? index : null;
}

export type EloLadderMove = {
  startIndex: number;
  endIndex: number;
  moves: 'up' | 'down' | 'none';
  /** Posição já no topo quando a origem é desconhecida. */
  startsAtTop: boolean;
};

export function eloLadderMove(fromKey: EloKey | null | undefined, toKey: EloKey): EloLadderMove {
  const endIndex = eloLadderIndex(toKey) ?? ELO_LADDER_TOP_DOWN.length - 1;
  const fromIndex = eloLadderIndex(fromKey);
  if (fromIndex == null) {
    return { startIndex: endIndex, endIndex, moves: 'none', startsAtTop: endIndex === 0 };
  }
  const moves = endIndex < fromIndex ? 'up' : endIndex > fromIndex ? 'down' : 'none';
  return { startIndex: fromIndex, endIndex, moves, startsAtTop: fromIndex === 0 };
}

export type RankingPositionChange = {
  direction: 'up' | 'down' | 'entered' | 'left';
  from: number | null;
  to: number | null;
  /** Rótulo da nova posição em Anton, ex.: `#9`; `—` quando ausente. */
  positionText: string;
  /** `Subiu`, `Desceu`, `Entrou no ranking` ou `Sem posição no ranking`. */
  label: string;
};

function positivePosition(value: number | null | undefined): number | null {
  const parsed = intOrNull(value);
  return parsed != null && parsed > 0 ? parsed : null;
}

/** Mudança de posição no ranking global; sem mudança devolve `null`. */
export function rankingPositionChange(
  previous: number | null | undefined,
  next: number | null | undefined,
): RankingPositionChange | null {
  const from = positivePosition(previous);
  const to = positivePosition(next);
  if (from === to) {
    return null;
  }
  if (from == null && to != null) {
    return {
      direction: 'entered',
      from: null,
      to,
      positionText: `#${to}`,
      label: 'Entrou no ranking',
    };
  }
  if (from != null && to == null) {
    return {
      direction: 'left',
      from,
      to: null,
      positionText: '—',
      label: 'Sem posição no ranking',
    };
  }
  if (from != null && to != null) {
    if (to < from) {
      return { direction: 'up', from, to, positionText: `#${to}`, label: 'Subiu' };
    }
    return { direction: 'down', from, to, positionText: `#${to}`, label: 'Desceu' };
  }
  return null;
}

export type RankingSceneRowInput = {
  position: number | null;
  userId: string;
  name: string;
  eloLabel?: string | null;
  opLabel?: string | null;
  metaLabel?: string | null;
  statsLabel?: string | null;
};

export type RankingSceneRow = {
  key: string;
  position: number | null;
  userId: string;
  name: string;
  isMe: boolean;
  eloLabel: string | null;
  opLabel: string | null;
  metaLabel: string | null;
  statsLabel: string | null;
};

/**
 * Monta a lista parada da cena 5: entradas reais do servidor + a linha `Você`
 * (inserida na posição confirmada quando não veio na página; anexada ao fim
 * quando saiu, para mostrar `Sem posição no ranking`).
 */
export function rankingSceneRows(
  entries: readonly RankingSceneRowInput[],
  me: RankingSceneRowInput | null,
  selfUserId: string | null,
  change: RankingPositionChange,
): RankingSceneRow[] {
  const rows: RankingSceneRow[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry.userId) {
      continue;
    }
    const isMe = selfUserId != null && entry.userId === selfUserId;
    if (isMe && change.direction === 'left') {
      continue;
    }
    const key = `${entry.userId}|${entry.position ?? 'x'}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    rows.push({
      key,
      position: positivePosition(entry.position),
      userId: entry.userId,
      name: entry.name,
      isMe,
      eloLabel: entry.eloLabel ?? null,
      opLabel: entry.opLabel ?? null,
      metaLabel: entry.metaLabel ?? null,
      statsLabel: entry.statsLabel ?? null,
    });
  }
  const meAlready = rows.some((row) => row.isMe);
  if (!meAlready) {
    if (change.direction === 'left' || (!me && change.to == null)) {
      const id = selfUserId ?? me?.userId ?? 'me';
      rows.push({
        key: `${id}|left`,
        position: null,
        userId: id,
        name: 'Você',
        isMe: true,
        eloLabel: null,
        opLabel: null,
        metaLabel: null,
        statsLabel: null,
      });
    } else {
      const meRow: RankingSceneRow = {
        key: `${me?.userId ?? selfUserId ?? 'me'}|${me?.position ?? change.to ?? 'x'}`,
        position: positivePosition(me?.position ?? change.to),
        userId: me?.userId ?? selfUserId ?? 'me',
        name: me?.name || 'Você',
        isMe: true,
        eloLabel: me?.eloLabel ?? null,
        opLabel: me?.opLabel ?? null,
        metaLabel: me?.metaLabel ?? null,
        statsLabel: me?.statsLabel ?? null,
      };
      const insertAt = rows.findIndex(
        (row) => row.position != null && meRow.position != null && row.position > meRow.position,
      );
      if (insertAt >= 0) {
        rows.splice(insertAt, 0, meRow);
      } else {
        rows.push(meRow);
      }
    }
  }
  return rows;
}

export type RankingCameraPath = {
  startIndex: number;
  endIndex: number;
  direction: 'up' | 'down' | 'stay';
  moves: 'up' | 'down' | 'none';
};

/**
 * Câmera da cena 5 sobre a lista parada. Subiu → sobe até a nova posição;
 * caiu → desce; entrou/saiu → para em `Você`. `prevPosition` é a última
 * posição confirmada antes desta leitura.
 */
export function rankingCameraPath(
  rows: readonly { position: number | null; isMe?: boolean }[],
  previousPosition: number | null | undefined,
  change: RankingPositionChange,
): RankingCameraPath {
  const meIndex = rows.findIndex((row) => row.isMe);
  const endIndex = rows.length === 0 ? 0 : meIndex >= 0 ? meIndex : rows.length - 1;
  if (change.direction === 'entered' || change.direction === 'left') {
    return { startIndex: endIndex, endIndex, direction: 'stay', moves: 'none' };
  }
  const prev = positivePosition(previousPosition);
  let startIndex = endIndex;
  if (prev != null) {
    const exact = rows.findIndex((row) => row.position === prev);
    if (exact >= 0) {
      startIndex = exact;
    } else {
      const nextRow = rows.findIndex((row) => row.position != null && row.position >= prev);
      startIndex = nextRow >= 0 ? nextRow : Math.max(0, rows.length - 1);
    }
  }
  const moves = endIndex < startIndex ? 'up' : endIndex > startIndex ? 'down' : 'none';
  return {
    startIndex,
    endIndex,
    direction: moves === 'none' ? 'stay' : moves,
    moves,
  };
}

export const RANKING_CAMERA_MS = 600;
export const RANKING_FOCUS_MS = 200;
export const RANKING_FINAL_HOLD_MS = 250;
export const RANKING_SCENE_TOTAL_MS = RANKING_CAMERA_MS + RANKING_FOCUS_MS + RANKING_FINAL_HOLD_MS;

export type RankingSceneStages = {
  cameraMs: number;
  focusMs: number;
  holdMs: number;
  totalMs: number;
};

/** Cena 5 com movimento reduzido não tem câmera, foco nem contagem. */
export function rankingSceneStages(reduceMotion: boolean): RankingSceneStages {
  if (reduceMotion) {
    return { cameraMs: 0, focusMs: 0, holdMs: 0, totalMs: 0 };
  }
  return {
    cameraMs: RANKING_CAMERA_MS,
    focusMs: RANKING_FOCUS_MS,
    holdMs: RANKING_FINAL_HOLD_MS,
    totalMs: RANKING_SCENE_TOTAL_MS,
  };
}

/* -------------------------------------------------------------------------- */
/* Cena 3 — Partida encontrada                                                */
/* -------------------------------------------------------------------------- */

export const MATCH_FOUND_TITLE_MS = 280;
export const MATCH_FOUND_INFO_MS = 220;
export const MATCH_FOUND_AVATAR_STAGGER_MS = 90;
export const MATCH_FOUND_AVATAR_MS = 180;
export const MATCH_FOUND_BUTTON_MS = 220;

export type MatchFoundStepName = 'title' | 'info' | 'avatar' | 'button' | 'final';

export type MatchFoundStep = {
  name: MatchFoundStepName;
  index: number | null;
  startMs: number;
  durationMs: number;
  endMs: number;
};

export type MatchFoundTimeline = {
  reduceMotion: boolean;
  steps: MatchFoundStep[];
  totalMs: number;
  playerCount: number;
};

/** Timeline da cena 3: título (~0,28 s), info (0,22 s), avatares em fila, CTA. */
export function matchFoundTimeline(playerCount: number, reduceMotion = false): MatchFoundTimeline {
  const count = Number.isFinite(playerCount) ? Math.max(0, Math.trunc(playerCount)) : 0;
  if (reduceMotion) {
    return { reduceMotion: true, steps: [], totalMs: 0, playerCount: count };
  }
  const steps: MatchFoundStep[] = [];
  let cursor = 0;
  const add = (name: MatchFoundStepName, index: number | null, durationMs: number) => {
    steps.push({
      name,
      index,
      startMs: cursor,
      durationMs,
      endMs: cursor + durationMs,
    });
    cursor += durationMs;
  };
  add('title', null, MATCH_FOUND_TITLE_MS);
  add('info', null, MATCH_FOUND_INFO_MS);
  if (count === 0) {
    add('button', null, MATCH_FOUND_BUTTON_MS);
  } else {
    for (let index = 0; index < count; index += 1) {
      const startMs = cursor + index * MATCH_FOUND_AVATAR_STAGGER_MS;
      steps.push({
        name: 'avatar',
        index,
        startMs,
        durationMs: MATCH_FOUND_AVATAR_MS,
        endMs: startMs + MATCH_FOUND_AVATAR_MS,
      });
    }
    const last = steps[steps.length - 1];
    cursor = last.endMs;
    add('button', null, MATCH_FOUND_BUTTON_MS);
  }
  return { reduceMotion: false, steps, totalMs: cursor, playerCount: count };
}

export type MatchFoundFrame = {
  titleProgress: number;
  infoProgress: number;
  /** Progresso 0..1 de cada avatar (na ordem dos jogadores). */
  avatarProgress: number[];
  buttonProgress: number;
  /** Todos os lugares preenchidos e CTA liberado. */
  allPlayersIn: boolean;
  finished: boolean;
};

function rangeProgress(elapsed: number, start: number, duration: number): number {
  if (duration <= 0) {
    return elapsed >= start ? 1 : 0;
  }
  return Math.max(0, Math.min(1, (elapsed - start) / duration));
}

/** Estado visual da cena 3 no tempo decorrido; reduced motion já é o final. */
export function matchFoundFrame(
  timeline: MatchFoundTimeline,
  elapsedMs: number,
  reduceMotion = false,
): MatchFoundFrame {
  const count = timeline.playerCount;
  if (
    reduceMotion ||
    timeline.reduceMotion ||
    !Number.isFinite(elapsedMs) ||
    elapsedMs >= timeline.totalMs
  ) {
    return {
      titleProgress: 1,
      infoProgress: 1,
      avatarProgress: Array.from({ length: count }, () => 1),
      buttonProgress: 1,
      allPlayersIn: true,
      finished: true,
    };
  }
  const time = Math.max(0, elapsedMs);
  const progressOf = (name: MatchFoundStepName, index: number | null = null) => {
    const step = timeline.steps.find(
      (item) => item.name === name && (index == null || item.index === index),
    );
    return step ? rangeProgress(time, step.startMs, step.durationMs) : 0;
  };
  const avatarProgress = Array.from({ length: count }, (_, index) => progressOf('avatar', index));
  const allPlayersIn =
    count === 0
      ? time >= (timeline.steps.find((item) => item.name === 'button')?.startMs ?? 0)
      : avatarProgress.every((value) => value >= 1);
  return {
    titleProgress: progressOf('title'),
    infoProgress: progressOf('info'),
    avatarProgress,
    buttonProgress: progressOf('button'),
    allPlayersIn,
    finished: false,
  };
}

function upperKeepingFormatX(value: string): string {
  return value.toUpperCase().replace(/(\d)\s*X\s*(\d)/g, '$1x$2');
}

export function matchFoundFormatLabel(
  sportName: string | null | undefined,
  formatName: string | null | undefined,
): string {
  const sport = (sportName ?? '').trim();
  const format = (formatName ?? '').trim();
  if (!sport && !format) {
    return 'PARTIDA';
  }
  if (!sport) {
    return upperKeepingFormatX(format);
  }
  const normalize = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  if (format && normalize(format).includes(normalize(sport))) {
    return upperKeepingFormatX(format);
  }
  if (!format) {
    return upperKeepingFormatX(sport);
  }
  return `${upperKeepingFormatX(sport)} ${upperKeepingFormatX(format)}`;
}

/** Local na cena 3: só o que a preferência confirmada permite afirmar. */
export function matchFoundPlaceLabel(courtPreference: string | null | undefined): string {
  if (courtPreference === 'PUBLIC_ONLY') {
    return 'Quadra pública · local na reserva';
  }
  if (courtPreference === 'PRIVATE_ONLY') {
    return 'Quadra particular · local na reserva';
  }
  return 'Local definido na reserva da quadra';
}

/* -------------------------------------------------------------------------- */
/* Cena 6 — Gasto e ganho de ingresso                                         */
/* -------------------------------------------------------------------------- */

export const TICKET_ANIMATION_MS = 500;
export const TICKET_DELTA_HOLD_MS = 250;

export type TicketMovement = {
  direction: 'spend' | 'gain';
  from: number;
  to: number;
  delta: number;
  /** Ex.: `-1 ingresso`, `+1 ingresso`. */
  label: string;
};

/** Movimento confirmado do saldo; erro/saldo insuficiente/igual devolve `null`. */
export function ticketMovement(
  previous: number | null | undefined,
  next: number | null | undefined,
): TicketMovement | null {
  if (typeof previous !== 'number' || !Number.isFinite(previous)) {
    return null;
  }
  if (typeof next !== 'number' || !Number.isFinite(next)) {
    return null;
  }
  const from = Math.max(0, Math.trunc(previous));
  const to = Math.max(0, Math.trunc(next));
  const delta = to - from;
  if (delta === 0) {
    return null;
  }
  const count = Math.abs(delta);
  const word = count === 1 ? 'ingresso' : 'ingressos';
  return {
    direction: delta < 0 ? 'spend' : 'gain',
    from,
    to,
    delta,
    label: `${delta < 0 ? '-' : '+'}${count} ${word}`,
  };
}

/** Texto do delta com sinal e plural; usado também ao pular para o estado final. */
export function ticketMovementLabel(delta: number): string {
  const count = Math.abs(Math.trunc(Number.isFinite(delta) ? delta : 0));
  const word = count === 1 ? 'ingresso' : 'ingressos';
  return `${delta < 0 ? '-' : '+'}${count} ${word}`;
}
