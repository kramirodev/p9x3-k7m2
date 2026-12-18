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

/** Palavra de direção do OP (três pistas: sinal, cunha e palavra). */
export function opDirectionWord(direction: OpBlock['direction']): 'SUBIU' | 'DESCEU' | 'MANTEVE' {
  if (direction === 'up') {
    return 'SUBIU';
  }
  if (direction === 'down') {
    return 'DESCEU';
  }
  return 'MANTEVE';
}

/** Palavra de direção do bloco de elo (Lenda entra como subida). */
export function eloDirectionWord(direction: EloBlock['direction']): 'SUBIU' | 'DESCEU' {
  return direction === 'down' ? 'DESCEU' : 'SUBIU';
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

/* -------------------------------------------------------------------------- */
/* Regras gerais de tempo (storyboard Q-114)                                  */
/* -------------------------------------------------------------------------- */

/** Toque durante movimento acelera até o resultado em 240 ms. */
export const CEREMONY_TOUCH_MS = 240;
/** Guarda após a chegada de um bloco (toque residual ignorado). */
export const CEREMONY_TOUCH_GUARD_MS = 150;
/** Transição entre blocos: saída 240 ms + entrada 320 ms. */
export const CEREMONY_EXIT_MS = 240;
export const CEREMONY_ENTER_MS = 320;
/** Respiro antes do movimento principal do próximo bloco. */
export const CEREMONY_BREATH_MS = 120;
/** Fade de fechamento da cena. */
export const CEREMONY_FADE_MS = 220;
/** Pular: crossfade 180 ms, auto-fecha em 800 ms. */
export const CEREMONY_SKIP_FADE_MS = 180;
export const CEREMONY_SKIP_HOLD_MS = 800;
/** Versão calma (reduced motion): estado final estático por 2,4 s. */
export const CEREMONY_REDUCED_HOLD_MS = 2400;
/** Filete vermelho do kicker na entrada do bloco. */
export const CEREMONY_KICKER_LINE_MS = 220;

/** Pós-partida — tempos por bloco (movimento + hold). */
export const POST_MATCH_OP_MS = 1200;
export const POST_MATCH_BLOCK_MS = POST_MATCH_OP_MS;
export const POST_MATCH_PLACEMENT_MS = 1200;
export const POST_MATCH_POSITION_MS = 1400;
export const POST_MATCH_BLOCK_HOLD_MS = 1800;
export const POST_MATCH_POSITION_HOLD_MS = 1800;
export const POST_MATCH_ELO_CAMERA_MS = 2400;
export const POST_MATCH_ELO_HOLD_MS = 2000;
export const POST_MATCH_ELO_LENDA_HOLD_MS = 2800;
export const POST_MATCH_ELO_ENTRY_MS = 700;
export const POST_MATCH_FINAL_ENTER_MS = 320;
export const POST_MATCH_FINAL_HOLD_MS = 2600;
export const POST_MATCH_FINAL_FADE_MS = 220;

/** Elo isolado — câmera longa + foco 800 ms + hold. */
export const ELO_CAMERA_MS = 2600;
export const ELO_CAMERA_EXTRA_STEP_MS = 650;
export const ELO_CAMERA_MAX_MS = 4600;
export const ELO_FOCUS_MS = 800;
export const ELO_FINAL_HOLD_MS = 2600;
export const ELO_ENTRY_MS = 900;
/** Lenda: rampa (até a câmera chegar ao topo) + coreografia de 2,4 s. */
export const ELO_LENDA_RAMP_BASE_MS = 1000;
export const ELO_LENDA_RAMP_STEP_MS = 180;
export const ELO_LENDA_RAMP_MAX_MS = 1540;
export const ELO_LENDA_AFTER_RAMP_MS = 1600;
export const ELO_LENDA_HOLD_MS = 3200;

export type CeremonyKind = 'post-match' | 'elo';
export type CeremonyStepName = 'op' | 'placement' | 'elo' | 'position' | 'final';

export type CeremonyStep = {
  name: CeremonyStepName;
  blockIndex: number | null;
  startMs: number;
  durationMs: number;
  endMs: number;
  /** Movimento (câmera/contagem/entrada) antes do hold. */
  moveMs: number;
  /** Pausa no resultado antes de avançar/fechar. */
  holdMs: number;
};

export type CeremonyPlan = {
  kind: CeremonyKind;
  blocks: RatingBlock[];
  steps: CeremonyStep[];
  totalMs: number;
  finalHoldMs: number;
  fadeMs: number;
};

export type CeremonyBlockKind = RatingBlock['kind'] | 'final';

/**
 * Só os blocos OP e Posição desenham o filete animável do kicker
 * (`CeremonyKicker lineProgress`). Em Elo/Colocação/Resumo o `kickerLine` não
 * tem view nativa conectada — a transição de entrada não pode depender dele.
 */
export function ceremonyBlockUsesKickerLine(kind: CeremonyBlockKind): boolean {
  return kind === 'op' || kind === 'position';
}

export type CeremonyNextTarget = {
  index: number;
  kind: CeremonyBlockKind;
  isSummary: boolean;
  usesKickerLine: boolean;
};

/** Próximo alvo da máquina de fases: bloco seguinte ou resumo final. */
export function ceremonyNextBlockTarget(
  plan: CeremonyPlan,
  currentIndex: number,
): CeremonyNextTarget {
  const nextIndex = Math.max(0, Math.min(plan.blocks.length, currentIndex + 1));
  if (nextIndex >= plan.blocks.length) {
    return {
      index: plan.blocks.length,
      kind: 'final',
      isSummary: true,
      usesKickerLine: false,
    };
  }
  const kind = plan.blocks[nextIndex].kind;
  return {
    index: nextIndex,
    kind,
    isSummary: false,
    usesKickerLine: ceremonyBlockUsesKickerLine(kind),
  };
}

export type EloTimingMode = 'isolated' | 'post-match';

export type EloBlockTiming = {
  lenda: boolean;
  fromPlacement: boolean;
  /** Degraus atravessados na escada (0 quando veio da colocação). */
  steps: number;
  /** Duração da câmera (ou da rampa na Lenda; 0 quando veio da colocação). */
  cameraMs: number;
  /** Entrada sem câmera quando veio da colocação. */
  entryMs: number;
  focusMs: number;
  /** Movimento total até o resultado (câmera/rampa + foco/coreografia). */
  moveMs: number;
  holdMs: number;
  lendaRampMs: number | null;
};

export function eloLadderSteps(block: Pick<EloBlock, 'fromKey' | 'toKey'>): number {
  const move = eloLadderMove(block.fromKey, block.toKey);
  return Math.abs(move.endIndex - move.startIndex);
}

/** Câmera da escada: 2,6 s para 1 degrau, +650 ms por degrau extra, teto 4,6 s. */
export function eloCameraMs(steps: number, baseMs = ELO_CAMERA_MS): number {
  const count = Number.isFinite(steps) ? Math.max(1, Math.trunc(steps)) : 1;
  return Math.min(ELO_CAMERA_MAX_MS, baseMs + ELO_CAMERA_EXTRA_STEP_MS * (count - 1));
}

/** Rampa da Lenda: 1.000 ms + 180 ms por degrau extra, teto 1.540 ms. */
export function lendaRampMs(steps: number): number {
  const count = Number.isFinite(steps) ? Math.max(1, Math.trunc(steps)) : 1;
  return Math.min(
    ELO_LENDA_RAMP_MAX_MS,
    Math.max(ELO_LENDA_RAMP_BASE_MS, ELO_LENDA_RAMP_BASE_MS + ELO_LENDA_RAMP_STEP_MS * (count - 1)),
  );
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Opacidade de um emblema da escada pela distância ao foco (seção 2.2):
 * `v = clamp01(1 − d/rowStep)`, `opacity = v^0.85` (×0.85 na queda). A um
 * degrau inteiro de distância a opacidade é exatamente 0.
 */
export function eloStageOpacity(distance: number, rowStep: number, down = false): number {
  if (!Number.isFinite(distance) || !Number.isFinite(rowStep) || rowStep <= 0) {
    return 0;
  }
  const v = clamp01(1 - Math.abs(distance) / rowStep);
  const opacity = Math.pow(v, 0.85);
  return down ? opacity * 0.85 : opacity;
}

/** Escala de um emblema da escada pela distância ao foco (seção 2.2). */
export function eloStageScale(distance: number, rowStep: number): number {
  if (!Number.isFinite(distance) || !Number.isFinite(rowStep) || rowStep <= 0) {
    return 0.88;
  }
  return 0.88 + 0.12 * clamp01(1 - Math.abs(distance) / (0.55 * rowStep));
}

export type LendaPosterLayout = {
  compact: boolean;
  width: number;
  height: number;
  emblemSize: number;
  mastheadTop: number;
  mastheadFontSize: number;
  mastheadLineHeight: number;
  mastheadTracking: number;
  sliceHeight: number;
  mastheadBottom: number;
  stripHeight: number;
  stripTop: number;
  emblemTop: number;
  emblemBottom: number;
  posterCenterY: number;
  metaTop: number;
};

/**
 * Geometria do cartaz "MANCHETE" da Lenda (seção 2.5). Em 360×640:
 * emblema 281, manchete top 112/124/114, faixa 144–184, emblema 240–521,
 * meta em 535. Em 390×844: emblema 304, manchete top 148/148/136,
 * faixa 187–235, emblema 298–602, meta em 618.
 */
export function lendaPosterLayout(width: number, height: number): LendaPosterLayout {
  const W = Math.max(1, Math.round(width));
  const H = Math.max(1, Math.round(height));
  const compact = H < 700;
  const emblemSize = Math.min(
    Math.max(260, Math.min(312, Math.round(W * 0.78))),
    Math.floor(H * 0.44),
  );
  const mastheadTop = compact ? 112 : Math.round(H * 0.175);
  const mastheadFontSize = compact ? 124 : 148;
  const mastheadLineHeight = compact ? 114 : 136;
  const mastheadTracking = compact ? -3 : -3.5;
  const mastheadBottom = mastheadTop + mastheadLineHeight;
  const stripHeight = compact ? 40 : 48;
  const stripTop =
    mastheadTop + Math.round(mastheadLineHeight * 0.46) - Math.round(stripHeight / 2);
  const emblemTop = mastheadBottom + 14;
  const emblemBottom = emblemTop + emblemSize;
  const metaTop = emblemBottom + (compact ? 14 : 16);
  return {
    compact,
    width: W,
    height: H,
    emblemSize,
    mastheadTop,
    mastheadFontSize,
    mastheadLineHeight,
    mastheadTracking,
    sliceHeight: mastheadLineHeight / 3,
    mastheadBottom,
    stripHeight,
    stripTop,
    emblemTop,
    emblemBottom,
    posterCenterY: emblemTop + emblemSize / 2,
    metaTop,
  };
}

/** Tempos de um bloco de elo, na cena isolada ou como bloco da pós-partida. */
export function eloBlockTiming(block: EloBlock, mode: EloTimingMode = 'isolated'): EloBlockTiming {
  const fromPlacement = block.fromKey == null;
  const steps = fromPlacement ? 0 : eloLadderSteps(block);
  const lenda = block.toKey === 'lenda' || block.inLegend || block.direction === 'lenda';
  const holdMs =
    mode === 'isolated'
      ? lenda
        ? ELO_LENDA_HOLD_MS
        : ELO_FINAL_HOLD_MS
      : lenda
        ? POST_MATCH_ELO_LENDA_HOLD_MS
        : POST_MATCH_ELO_HOLD_MS;
  if (lenda) {
    const ramp = lendaRampMs(fromPlacement ? 1 : steps);
    const moveMs = ramp + ELO_LENDA_AFTER_RAMP_MS;
    return {
      lenda: true,
      fromPlacement,
      steps,
      cameraMs: ramp,
      entryMs: 0,
      focusMs: 0,
      moveMs,
      holdMs,
      lendaRampMs: ramp,
    };
  }
  if (fromPlacement) {
    const entryMs = mode === 'isolated' ? ELO_ENTRY_MS : POST_MATCH_ELO_ENTRY_MS;
    const moveMs = entryMs + ELO_FOCUS_MS;
    return {
      lenda: false,
      fromPlacement: true,
      steps: 0,
      cameraMs: 0,
      entryMs,
      focusMs: ELO_FOCUS_MS,
      moveMs,
      holdMs,
      lendaRampMs: null,
    };
  }
  const cameraMs = eloCameraMs(
    steps,
    mode === 'isolated' ? ELO_CAMERA_MS : POST_MATCH_ELO_CAMERA_MS,
  );
  return {
    lenda: false,
    fromPlacement: false,
    steps,
    cameraMs,
    entryMs: 0,
    focusMs: ELO_FOCUS_MS,
    moveMs: cameraMs + ELO_FOCUS_MS,
    holdMs,
    lendaRampMs: null,
  };
}

function blockStepTiming(block: RatingBlock): { moveMs: number; holdMs: number } {
  if (block.kind === 'op') {
    return { moveMs: POST_MATCH_OP_MS, holdMs: POST_MATCH_BLOCK_HOLD_MS };
  }
  if (block.kind === 'placement') {
    return { moveMs: POST_MATCH_PLACEMENT_MS, holdMs: POST_MATCH_BLOCK_HOLD_MS };
  }
  if (block.kind === 'position') {
    return { moveMs: POST_MATCH_POSITION_MS, holdMs: POST_MATCH_POSITION_HOLD_MS };
  }
  const timing = eloBlockTiming(block, 'post-match');
  return { moveMs: timing.moveMs, holdMs: timing.holdMs };
}

function blockStepName(block: RatingBlock): CeremonyStepName {
  return block.kind;
}

/**
 * Monta a cena a partir dos blocos que mudaram:
 * - só elo mudou → cena 2 (câmera pela escada, foco e hold longos);
 * - qualquer outra combinação → cena 1 em sequência (OP/colocação → elo →
 *   posição → resumo final), cada bloco com movimento + hold próprios.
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
  if (kind === 'elo') {
    const block = blocks[0];
    if (block.kind !== 'elo') {
      return null;
    }
    return eloCeremonyPlan(block);
  }
  const steps: CeremonyStep[] = [];
  let cursor = 0;
  blocks.forEach((block, index) => {
    const timing = blockStepTiming(block);
    const durationMs = timing.moveMs + timing.holdMs;
    steps.push({
      name: blockStepName(block),
      blockIndex: index,
      startMs: cursor,
      durationMs,
      endMs: cursor + durationMs,
      moveMs: timing.moveMs,
      holdMs: timing.holdMs,
    });
    cursor += durationMs;
  });
  const finalMoveMs = POST_MATCH_FINAL_ENTER_MS;
  const finalHoldMs = POST_MATCH_FINAL_HOLD_MS;
  const fadeMs = POST_MATCH_FINAL_FADE_MS;
  const finalDuration = finalMoveMs + finalHoldMs + fadeMs;
  steps.push({
    name: 'final',
    blockIndex: null,
    startMs: cursor,
    durationMs: finalDuration,
    endMs: cursor + finalDuration,
    moveMs: finalMoveMs,
    holdMs: finalHoldMs,
  });
  cursor += finalDuration;
  return {
    kind,
    blocks,
    steps,
    totalMs: cursor,
    finalHoldMs,
    fadeMs,
  };
}

/** Cena 2 isolada: câmera/foco longos + hold + fade final. */
export function eloCeremonyPlan(block: EloBlock): CeremonyPlan {
  const timing = eloBlockTiming(block, 'isolated');
  const fadeMs = CEREMONY_FADE_MS;
  const holdMs = timing.holdMs;
  const eloEnd = timing.moveMs;
  const total = eloEnd + holdMs + fadeMs;
  return {
    kind: 'elo',
    blocks: [block],
    steps: [
      {
        name: 'elo',
        blockIndex: 0,
        startMs: 0,
        durationMs: eloEnd,
        endMs: eloEnd,
        moveMs: eloEnd,
        holdMs: 0,
      },
      {
        name: 'final',
        blockIndex: 0,
        startMs: eloEnd,
        durationMs: holdMs + fadeMs,
        endMs: total,
        moveMs: 0,
        holdMs,
      },
    ],
    totalMs: total,
    finalHoldMs: holdMs,
    fadeMs,
  };
}

export type CeremonyFrame = {
  step: CeremonyStepName;
  blockIndex: number | null;
  progress: number;
  localMs: number;
  final: boolean;
  finished: boolean;
  /** `true` depois do movimento do bloco (pausa no resultado). */
  holding: boolean;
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
      holding: true,
    };
  }
  const time = Math.max(0, elapsedMs);
  const step = plan.steps.find((item) => time < item.endMs) ?? plan.steps[plan.steps.length - 1];
  const localMs = Math.max(0, Math.min(step.durationMs, time - step.startMs));
  const progress = step.moveMs > 0 ? Math.min(1, localMs / step.moveMs) : 1;
  return {
    step: step.name,
    blockIndex: step.blockIndex,
    progress,
    localMs,
    final: step.name === 'final',
    finished: false,
    holding: localMs >= step.moveMs,
  };
}

/** Decisão do toque na cena (fora de `Pular`). */
export type CeremonyTouchPhase = 'move' | 'hold' | 'transition' | 'final' | 'skipped' | 'done';
export type CeremonyTouchDecision = 'ignore' | 'accelerate' | 'advance' | 'close';

export function ceremonyTouchDecision(
  phase: CeremonyTouchPhase,
  sinceArrivalMs: number,
): CeremonyTouchDecision {
  if (phase === 'move' || phase === 'transition') {
    return 'accelerate';
  }
  if (phase === 'hold') {
    if (
      Number.isFinite(sinceArrivalMs) &&
      sinceArrivalMs >= 0 &&
      sinceArrivalMs < CEREMONY_TOUCH_GUARD_MS
    ) {
      return 'ignore';
    }
    return 'advance';
  }
  if (phase === 'final' || phase === 'skipped') {
    return 'close';
  }
  return 'ignore';
}

export function postMatchSummaryTiming(): {
  moveMs: number;
  holdMs: number;
  fadeMs: number;
  totalMs: number;
} {
  return {
    moveMs: POST_MATCH_FINAL_ENTER_MS,
    holdMs: POST_MATCH_FINAL_HOLD_MS,
    fadeMs: POST_MATCH_FINAL_FADE_MS,
    totalMs: POST_MATCH_FINAL_ENTER_MS + POST_MATCH_FINAL_HOLD_MS + POST_MATCH_FINAL_FADE_MS,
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
  avatarUrl?: string | null;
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
  /** Foto real do servidor (`avatar_url`); `null` usa o avatar padrão do app. */
  avatarUrl: string | null;
  isMe: boolean;
  eloLabel: string | null;
  opLabel: string | null;
  metaLabel: string | null;
  statsLabel: string | null;
};

function sceneRowName(name: string | null | undefined, fallback: string): string {
  const trimmed = (name ?? '').trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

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
      name: sceneRowName(entry.name, isMe ? 'Você' : 'Jogador'),
      avatarUrl: entry.avatarUrl ?? null,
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
        name: sceneRowName(me?.name, 'Você'),
        avatarUrl: me?.avatarUrl ?? null,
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
        name: sceneRowName(me?.name, 'Você'),
        avatarUrl: me?.avatarUrl ?? null,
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
    // Entrou/saiu: a câmera começa 2 linhas acima do Você e estaciona nele.
    const startIndex = Math.max(0, endIndex - 2);
    const moves = endIndex > startIndex ? 'down' : endIndex < startIndex ? 'up' : 'none';
    return {
      startIndex,
      endIndex,
      direction: moves === 'none' ? 'stay' : moves,
      moves,
    };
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

export const RANKING_ENTER_MS = 250;
export const RANKING_CAMERA_MS = 2400;
export const RANKING_CAMERA_EXTRA_ROW_MS = 180;
export const RANKING_CAMERA_MAX_MS = 3600;
export const RANKING_FOCUS_MS = 1100;
export const RANKING_FOCUS_OVERLAP_MS = 150;
export const RANKING_FINAL_HOLD_MS = 2800;
export const RANKING_FADE_MS = 240;
export const RANKING_REDUCED_HOLD_MS = 2000;

/** Câmera da cena 5: 2,4 s até 3 linhas, +180 ms por linha extra, teto 3,6 s. */
export function rankingCameraMs(distance: number): number {
  const rows = Number.isFinite(distance) ? Math.max(0, Math.trunc(distance)) : 0;
  return Math.min(
    RANKING_CAMERA_MAX_MS,
    RANKING_CAMERA_MS + RANKING_CAMERA_EXTRA_ROW_MS * Math.max(0, rows - 3),
  );
}

export type RankingSceneStages = {
  enterMs: number;
  cameraMs: number;
  focusMs: number;
  holdMs: number;
  fadeMs: number;
  totalMs: number;
};

/**
 * Cena 5 com movimento reduzido não tem câmera, foco nem contagem (o
 * componente fecha em `RANKING_REDUCED_HOLD_MS`). `cameraDistance` é a
 * distância em linhas entre o início e o fim da câmera.
 */
export function rankingSceneStages(reduceMotion: boolean, cameraDistance = 0): RankingSceneStages {
  if (reduceMotion) {
    return { enterMs: 0, cameraMs: 0, focusMs: 0, holdMs: 0, fadeMs: 0, totalMs: 0 };
  }
  const cameraMs = rankingCameraMs(cameraDistance);
  const focusEffective = RANKING_FOCUS_MS - RANKING_FOCUS_OVERLAP_MS;
  const totalMs =
    RANKING_ENTER_MS + cameraMs + focusEffective + RANKING_FINAL_HOLD_MS + RANKING_FADE_MS;
  return {
    enterMs: RANKING_ENTER_MS,
    cameraMs,
    focusMs: RANKING_FOCUS_MS,
    holdMs: RANKING_FINAL_HOLD_MS,
    fadeMs: RANKING_FADE_MS,
    totalMs,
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

/** Total do movimento inline de ingressos (1,8 s). */
export const TICKET_ANIMATION_MS = 1800;
export const TICKET_ICON_MS = 220;
export const TICKET_COUNT_DELAY_MS = 200;
export const TICKET_COUNT_MS = 800;
export const TICKET_DELTA_IN_MS = 300;
export const TICKET_DELTA_OUT_MS = 1500;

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

/* -------------------------------------------------------------------------- */
/* Fila de eventos de saldo (ingressos e chaves)                              */
/* -------------------------------------------------------------------------- */

/** Evento sem consumo visível expira para nunca animar dado fora de contexto. */
export const BALANCE_EVENT_TTL_MS = 120_000;

export type BalanceQueueEvent<M> = {
  id: number;
  movement: M;
  createdAt: number;
  /** `true` quando a camada visível já começou a animar este evento. */
  started?: boolean;
};

export type BalanceEventMerge<M> = (from: M, to: M) => M | null;

/**
 * Enfileira um movimento confirmado, colapsando o líquido quando a animação
 * ainda não começou e mantendo no máximo a próxima quando já está rodando.
 */
export function pushBalanceEvent<M>(
  queue: readonly BalanceQueueEvent<M>[],
  event: BalanceQueueEvent<M>,
  merge: BalanceEventMerge<M>,
): BalanceQueueEvent<M>[] {
  if (queue.length === 0) {
    return [event];
  }
  const [head, ...rest] = queue;
  if (!head.started) {
    const merged = merge(head.movement, event.movement);
    return merged ? [{ id: event.id, movement: merged, createdAt: event.createdAt }] : [];
  }
  const tail = rest[rest.length - 1];
  if (!tail) {
    return [head, event];
  }
  const merged = merge(tail.movement, event.movement);
  return merged
    ? [head, ...rest.slice(0, -1), { id: event.id, movement: merged, createdAt: event.createdAt }]
    : [head, ...rest.slice(0, -1)];
}

export function startBalanceEvent<M>(
  queue: readonly BalanceQueueEvent<M>[],
  id: number,
): BalanceQueueEvent<M>[] {
  if (!queue.some((event) => event.id === id && !event.started)) {
    return queue as BalanceQueueEvent<M>[];
  }
  return queue.map((event) => (event.id === id ? { ...event, started: true } : event));
}

export function removeBalanceEvent<M>(
  queue: readonly BalanceQueueEvent<M>[],
  id?: number,
): BalanceQueueEvent<M>[] {
  if (id == null) {
    return [];
  }
  if (!queue.some((event) => event.id === id)) {
    return queue as BalanceQueueEvent<M>[];
  }
  return queue.filter((event) => event.id !== id);
}

/** Remove eventos vencidos (TTL) que ficaram sem consumidor visível. */
export function pruneBalanceEvents<M>(
  queue: readonly BalanceQueueEvent<M>[],
  now: number,
  ttlMs = BALANCE_EVENT_TTL_MS,
): BalanceQueueEvent<M>[] {
  if (!Number.isFinite(now) || !Number.isFinite(ttlMs) || ttlMs <= 0) {
    return queue as BalanceQueueEvent<M>[];
  }
  const next = queue.filter((event) => now - event.createdAt <= ttlMs);
  return next.length === queue.length ? (queue as BalanceQueueEvent<M>[]) : next;
}

/** Colapso líquido de dois movimentos de ingresso (do início do primeiro ao fim do último). */
export function mergeTicketMovements(a: TicketMovement, b: TicketMovement): TicketMovement | null {
  return ticketMovement(a.from, b.to);
}

/* -------------------------------------------------------------------------- */
/* Chave de lobby (seção 7)                                                   */
/* -------------------------------------------------------------------------- */

export const KEY_SPEND_MS = 2140;
export const KEY_HELD_MS = 1500;
export const KEY_GAIN_MS = 2000;
export const KEY_TURN_MS = 720;
export const KEY_SPEND_COUNT_DELAY_MS = 720;
export const KEY_SPEND_COUNT_MS = 580;
export const KEY_SPEND_DELTA_IN_MS = 720;
export const KEY_SPEND_DELTA_OUT_MS = 1900;
export const KEY_HELD_LABEL_OUT_MS = 1260;
export const KEY_GAIN_TURN_MS = 700;
export const KEY_GAIN_COUNT_DELAY_MS = 250;
export const KEY_GAIN_COUNT_MS = 650;
export const KEY_GAIN_DELTA_IN_MS = 500;
export const KEY_GAIN_DELTA_OUT_MS = 1700;

export type KeyMovementDirection = 'spend' | 'gain' | 'held';

export type KeyMovement = {
  direction: KeyMovementDirection;
  from: number | null;
  to: number;
  delta: number;
  /** Chave apenas reservada (held): sem contagem e sem delta. */
  held: boolean;
  /** Devolvida ao cancelar o lobby (ganho com rótulo `devolvida`). */
  returned: boolean;
  /** Ex.: `-1 chave`, `+1 chave`, `1 chave em uso`. */
  label: string;
  /** Rótulo secundário opcional (`devolvida`). */
  detail: string | null;
};

export function keyMovementLabel(delta: number): string {
  const count = Math.abs(Math.trunc(Number.isFinite(delta) ? delta : 0));
  const word = count === 1 ? 'chave' : 'chaves';
  return `${delta < 0 ? '-' : '+'}${count} ${word}`;
}

/**
 * Movimento confirmado de chaves. Nunca anima na primeira leitura (`previous`
 * desconhecido) nem com delta zero, exceto quando o servidor confirmou o lobby
 * com a chave reservada (`held: true`), caso em que só gira sem contagem.
 */
export function keyMovement(
  previous: number | null | undefined,
  next: number | null | undefined,
  options: { held?: boolean; returned?: boolean } = {},
): KeyMovement | null {
  const nextValue =
    typeof next === 'number' && Number.isFinite(next) ? Math.max(0, Math.trunc(next)) : null;
  if (nextValue == null) {
    return null;
  }
  const prevValue =
    typeof previous === 'number' && Number.isFinite(previous)
      ? Math.max(0, Math.trunc(previous))
      : null;
  if (options.held) {
    return {
      direction: 'held',
      from: prevValue,
      to: nextValue,
      delta: 0,
      held: true,
      returned: false,
      label: '1 chave em uso',
      detail: null,
    };
  }
  if (prevValue == null) {
    return null;
  }
  const delta = nextValue - prevValue;
  if (delta === 0) {
    return null;
  }
  if (delta < 0) {
    return {
      direction: 'spend',
      from: prevValue,
      to: nextValue,
      delta,
      held: false,
      returned: false,
      label: keyMovementLabel(delta),
      detail: null,
    };
  }
  return {
    direction: 'gain',
    from: prevValue,
    to: nextValue,
    delta,
    held: false,
    returned: options.returned === true,
    label: keyMovementLabel(delta),
    detail: options.returned ? 'devolvida' : null,
  };
}

/** Colapso líquido de dois movimentos de chave (mantém ganho como devolução). */
export function mergeKeyMovements(a: KeyMovement, b: KeyMovement): KeyMovement | null {
  if (b.direction === 'held') {
    return b;
  }
  const from = a.direction === 'held' ? a.to : a.from;
  return keyMovement(from, b.to, { returned: b.direction === 'gain' && b.returned });
}

/** Saldo confirmado de `GET /me/lobby-keys` (balance/available/keys). */
export function lobbyKeysBalanceOf(
  data:
    | {
        balance?: number | null;
        available?: number | null;
        keys?: readonly { status?: string | null }[];
      }
    | null
    | undefined,
): number | null {
  if (!data) {
    return null;
  }
  const value = data.balance ?? data.available;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.trunc(value));
  }
  if (Array.isArray(data.keys)) {
    return data.keys.filter((key) => key.status === 'available').length;
  }
  return null;
}
