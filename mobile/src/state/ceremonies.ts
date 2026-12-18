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
export const POST_MATCH_ELO_HOLD_MS = 2000;
export const POST_MATCH_ELO_LENDA_HOLD_MS = 2800;
export const POST_MATCH_FINAL_ENTER_MS = 320;
export const POST_MATCH_FINAL_HOLD_MS = 2600;
export const POST_MATCH_FINAL_FADE_MS = 220;

/* -------------------------------------------------------------------------- */
/* Q-122 — sub-fases e helpers de juice (OP, posição, resumo)                 */
/* -------------------------------------------------------------------------- */

/** OP: pop/contagem com momentum/hit-stop/golpe/filete (total 1.200 ms). */
export const OP_FADE_MS = 140;
export const OP_POP_END_MS = 360;
export const OP_COUNT_START_MS = 360;
export const OP_MOMENTUM_MS = 500;
export const OP_SETTLE_MS = 140;
export const OP_WEDGE_START_MS = 380;
export const OP_WEDGE_MS = 220;
export const OP_HITSTOP_START_MS = 600;
export const OP_HITSTOP_MS = 60;
export const OP_STRIKE_START_MS = 660;
export const OP_STRIKE_PEAK_MS = 70;
export const OP_STRIKE_END_MS = 160;
export const OP_WORD_START_MS = 660;
export const OP_WORD_MS = 240;
export const OP_LINE_START_MS = 680;
export const OP_LINE_MS = 220;
export const OP_HIGHLIGHT_START_MS = 900;
export const OP_HIGHLIGHT_MS = 160;
/** Atraso (dp) e opacidade dos 2 ghosts de rastro da cunha. */
export const OP_GHOST_LAGS = [8, 16] as const;
export const OP_GHOST_LAGS_NORMAL = [9, 18] as const;
export const OP_GHOST_OPACITY = [0.45, 0.25] as const;

/**
 * Momentum da contagem do OP: alvo intermediário `to + sinal·k` (k = 1..2),
 * ou `null` quando o overshoot cruzaria 0 (ex.: OP 45 → 0) — nesse caso o
 * assentamento é só visual (pulso de escala na linha).
 */
export function opCounterOvershoot(delta: number, to: number): number | null {
  if (!Number.isFinite(delta) || !Number.isFinite(to) || delta === 0) {
    return null;
  }
  const k = Math.max(1, Math.min(2, Math.round(Math.abs(delta) * 0.05)));
  const target = Math.trunc(to) + (delta > 0 ? k : -k);
  return target < 0 ? null : target;
}

/** Odômetro vertical da posição (bloco de 1.400 ms). */
export const POSITION_ANT_MS = 140;
export const POSITION_LAUNCH_MS = 160;
export const POSITION_CRUISE_MS = 100;
export const POSITION_DECEL_MS = 360;
export const POSITION_ROLL_END_MS = 760;
export const POSITION_HITSTOP_MS = 80;
export const POSITION_BOUNCE1_MS = 80;
export const POSITION_BOUNCE2_MS = 60;
export const POSITION_GHOST_LAGS = [8, 18, 30] as const;
export const POSITION_GHOST_LAGS_NORMAL = [9, 20, 34] as const;
export const POSITION_GHOST_OPACITY = [0.45, 0.28, 0.16] as const;
export const POSITION_OVERSHOOT_COMPACT = 8;
export const POSITION_OVERSHOOT = 10;

export const POSITION_ODO_CELLS_MAX = 8;

/**
 * Células da tira do odômetro de posição (de cima para baixo; a tira sempre
 * desce até `to`). `left` não tem odômetro (tratamento próprio: `—` entra de
 * baixo). Nunca retorna posição < 1; no máximo 8 células.
 */
export function positionOdometerCells(
  from: number | null | undefined,
  to: number | null | undefined,
  direction: PositionBlock['direction'],
): number[] {
  if (direction === 'left' || to == null || !Number.isFinite(to)) {
    return [];
  }
  const target = Math.max(1, Math.trunc(to));
  const fromValue =
    from != null && Number.isFinite(from) && direction !== 'entered'
      ? Math.max(1, Math.trunc(from))
      : null;
  if (direction === 'entered' || fromValue == null) {
    return Array.from({ length: 7 }, (_, index) => target + 6 - index);
  }
  const diff = Math.abs(target - fromValue);
  if (diff <= 7) {
    const step = target < fromValue ? -1 : 1;
    return Array.from({ length: diff + 1 }, (_, index) => fromValue + step * index);
  }
  if (target < fromValue) {
    return Array.from({ length: 7 }, (_, index) => target + 6 - index).filter(
      (value) => value >= 1,
    );
  }
  const start = Math.max(1, target - 6);
  return Array.from({ length: target - start + 1 }, (_, index) => start + index);
}

/** Fecho do resumo: stagger por linha, filete do centro e pulso único (900 ms). */
export const SUMMARY_ROW_STAGGER_MS = 70;
export const SUMMARY_ROW_START_MS = 80;
export const SUMMARY_ROW_MS = 260;
export const SUMMARY_LINE_START_MS = 520;
export const SUMMARY_LINE_MS = 240;
export const SUMMARY_PULSE_START_MS = 700;
export const SUMMARY_PULSE_DOWN_MS = 80;
export const SUMMARY_PULSE_UP_MS = 120;
export const SUMMARY_ENTER_MS = 900;

/** Elo — roleta vertical de divisões (Q-121.1). */
export const ELO_REEL_ROW_STEP_COMPACT = 336;
export const ELO_REEL_ROW_STEP = 360;
export const ELO_REEL_ANT_MS = 180;
export const ELO_REEL_LAUNCH_MS = 220;
export const ELO_REEL_CRUISE_MS = 930;
export const ELO_REEL_DECEL_MS = 1450;
export const ELO_REEL_LOCK_MS = 360;
export const ELO_REEL_HITSTOP_MS = 100;
export const ELO_REEL_REVEAL_END_MS = 3340;
export const ELO_REEL_POST_ANT_MS = 150;
export const ELO_REEL_POST_LAUNCH_MS = 180;
export const ELO_REEL_POST_CRUISE_MS = 560;
export const ELO_REEL_POST_DECEL_MS = 1000;
export const ELO_REEL_POST_LOCK_MS = 300;
export const ELO_REEL_POST_HITSTOP_MS = 90;
export const ELO_REEL_POST_REVEAL_END_MS = 2360;
export const ELO_LENDA_ANT_MS = 180;
export const ELO_LENDA_SPIN_MS = 1150;
export const ELO_LENDA_DECEL_MS = 1400;
export const ELO_LENDA_LOCK_MS = 420;
export const ELO_LENDA_HITSTOP_MS = 140;
export const ELO_LENDA_CUT_MS = 3150;
export const ELO_LENDA_POST_ANT_MS = 150;
export const ELO_LENDA_POST_SPIN_MS = 740;
export const ELO_LENDA_POST_DECEL_MS = 950;
export const ELO_LENDA_POST_LOCK_MS = 360;
export const ELO_LENDA_POST_HITSTOP_MS = 120;
export const ELO_LENDA_POST_CUT_MS = 2200;
export const ELO_LENDA_POSTER_MS = 1600;
export const ELO_FINAL_HOLD_MS = 2600;
export const ELO_LENDA_HOLD_MS = 3200;
/** Atraso (dp) das 4 ghost layers acima da tira que desce. */
export const ELO_REEL_BLUR_LAGS = [12, 28, 48, 72] as const;
export const ELO_REEL_BLUR_LAGS_NORMAL = [14, 32, 54, 80] as const;
/** Opacidade de cada ghost layer (× envelope de blur). */
export const ELO_REEL_BLUR_OPACITY = [0.55, 0.4, 0.28, 0.18] as const;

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

export type EloReelSample = { ms: number; value: number };

export type EloBlockTiming = {
  lenda: boolean;
  fromPlacement: boolean;
  mode: EloTimingMode;
  /** K: número de passos da roleta (células percorridas). */
  steps: number;
  startIndex: number;
  endIndex: number;
  antMs: number;
  launchMs: number;
  cruiseMs: number;
  /** launchMs + cruiseMs. */
  spinMs: number;
  /** Fim do giro / início da desaceleração. */
  spinEndMs: number;
  decelMs: number;
  decelEndMs: number;
  lockStartMs: number;
  hitStopMs: number;
  hitStopEndMs: number;
  bounce1Ms: number;
  bounce2Ms: number;
  lockEndMs: number;
  lockMs: number;
  /** Tempo total até a roleta travar (lockEnd; na Lenda = cutMs). */
  reelMs: number;
  revealStartMs: number;
  revealEndMs: number;
  /** Lenda: fim da tranca em que a roleta é desmontada e o cartaz começa (R). */
  cutMs: number | null;
  /** Lenda: duração do cartaz MANCHETE (1.600 ms). */
  posterMs: number | null;
  posterMetaStartMs: number | null;
  blurEndMs: number;
  blurUnmountMs: number;
  /** Posição do bounce depois de passar do centro (-4 subida; 0 queda; -5/-4 Lenda). */
  bounceBack: number;
  trancoInMs: number;
  trancoOutMs: number;
  moveMs: number;
  holdMs: number;
};

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function outCubic(value: number): number {
  const u = clamp01(value);
  return 1 - Math.pow(1 - u, 3);
}

function mod5(value: number): number {
  return ((value % 5) + 5) % 5;
}

export type EloReelSteps = {
  startIndex: number;
  endIndex: number;
  /** K efetivo (sempre ≥ 1 volta completa e ≤ 14). */
  K: number;
  kMin: number;
};

/**
 * Sorteio real da roleta (seção 2.3): K passos cíclicos da divisão atual até a
 * destino. `fromKey = null` (colocação) começa em INICIADO. K mínimo:
 * normal isolado 8 (K 8..12), normal pós-partida 7 (7..11), LENDA isolado
 * `kMin + 10` (11..14), LENDA pós-partida ≥ 9 (9..13); teto 14.
 */
export function eloReelSteps(
  fromKey: EloKey | null | undefined,
  toKey: EloKey,
  mode: EloTimingMode = 'isolated',
  lenda?: boolean,
): EloReelSteps {
  const startIndex = eloLadderIndex(fromKey ?? 'iniciado') ?? ELO_LADDER_TOP_DOWN.length - 1;
  const endIndex = eloLadderIndex(toKey) ?? ELO_LADDER_TOP_DOWN.length - 1;
  const rawMin = mod5(startIndex - endIndex);
  const kMin = rawMin === 0 ? 5 : rawMin;
  const isLenda = lenda ?? toKey === 'lenda';
  let K = kMin;
  if (isLenda && mode === 'isolated') {
    K = kMin + 10;
  } else {
    const min = isLenda ? 9 : mode === 'isolated' ? 8 : 7;
    while (K < min) {
      K += 5;
    }
  }
  K = Math.max(1, Math.min(14, K));
  return { startIndex, endIndex, K, kMin };
}

export function eloReelRowStep(compact: boolean): number {
  return compact ? ELO_REEL_ROW_STEP_COMPACT : ELO_REEL_ROW_STEP;
}

export function eloReelBlurLags(compact: boolean): readonly number[] {
  return compact ? ELO_REEL_BLUR_LAGS : ELO_REEL_BLUR_LAGS_NORMAL;
}

export function eloReelAntDip(compact: boolean): number {
  return compact ? 14 : 16;
}

/** Overshoot (dp) da tranca: subida 14/16 (pós 10/12), queda 6/8, Lenda 16/18. */
export function eloReelOvershoot(
  compact: boolean,
  direction: EloBlock['direction'],
  lenda: boolean,
  mode: EloTimingMode = 'isolated',
): number {
  if (lenda) {
    return compact ? 16 : 18;
  }
  if (direction === 'down') {
    return compact ? 6 : 8;
  }
  if (mode === 'post-match') {
    return compact ? 10 : 12;
  }
  return compact ? 14 : 16;
}

/** Tranco do palco (dp) na tranca (um golpe para baixo). */
export function eloReelTranco(
  compact: boolean,
  direction: EloBlock['direction'],
  lenda: boolean,
  mode: EloTimingMode = 'isolated',
): number {
  if (lenda) {
    return mode === 'isolated' ? (compact ? 7 : 8) : compact ? 6 : 7;
  }
  if (direction === 'down') {
    return mode === 'isolated' ? (compact ? 8 : 9) : compact ? 5 : 6;
  }
  return mode === 'isolated' ? (compact ? 5 : 6) : compact ? 4 : 5;
}

/**
 * Envelope de blur proporcional à velocidade:
 * `clamp01((v/vmax − 0,18) / 0,45)`.
 */
export function eloReelBlur(speed: number, vmax: number): number {
  if (!Number.isFinite(speed) || !Number.isFinite(vmax) || vmax <= 0) {
    return 0;
  }
  return clamp01((speed / vmax - 0.18) / 0.45);
}

/** Opacidade de uma ghost layer (1..4) = envelope de blur × 0,55/0,40/0,28/0,18. */
export function eloReelBlurOpacity(blur: number, layer: number): number {
  const base = ELO_REEL_BLUR_OPACITY[layer - 1] ?? 0;
  return clamp01(Number.isFinite(blur) ? blur : 0) * base;
}

/** Velocidade máxima de cruzeiro (dp/ms) para K passos e overshoot. */
export function eloReelVmax(
  timing: Pick<EloBlockTiming, 'launchMs' | 'cruiseMs' | 'decelMs' | 'antMs'>,
  rowStep: number,
  K: number,
  overshoot: number,
): number {
  const antDip = rowStep <= ELO_REEL_ROW_STEP_COMPACT ? 14 : 16;
  const denominator = timing.launchMs / 3 + timing.cruiseMs + timing.decelMs / 4;
  if (denominator <= 0 || K <= 0 || rowStep <= 0) {
    return 0;
  }
  return (K * rowStep + overshoot + antDip) / denominator;
}

function reelSpeedAt(
  timing: Pick<
    EloBlockTiming,
    'antMs' | 'launchMs' | 'cruiseMs' | 'decelMs' | 'spinEndMs' | 'lockStartMs'
  >,
  vmax: number,
  ms: number,
): number {
  const launchStart = timing.antMs;
  const launchEnd = launchStart + timing.launchMs;
  const decelStart = timing.spinEndMs;
  if (ms <= launchStart || ms >= timing.lockStartMs) {
    return 0;
  }
  if (ms < launchEnd) {
    const u = (ms - launchStart) / Math.max(1, timing.launchMs);
    return vmax * u * u;
  }
  if (ms < decelStart) {
    return vmax;
  }
  const u = (ms - decelStart) / Math.max(1, timing.decelMs);
  return vmax * Math.pow(1 - clamp01(u), 3);
}

/**
 * Amostras do envelope de blur no relógio mestre: 0 na antecipação, sobe no
 * lançamento (≈90 ms), 1 no cruzeiro, cai na desaceleração até 0 em ~43%.
 */
export function eloReelBlurSamples(
  timing: EloBlockTiming,
  rowStep: number,
  K: number,
  overshoot: number,
): EloReelSample[] {
  const vmax = eloReelVmax(timing, rowStep, K, overshoot);
  const launchStart = timing.antMs;
  const launchEnd = launchStart + timing.launchMs;
  const decelStart = timing.spinEndMs;
  const decelEnd = timing.lockStartMs;
  const times = new Set<number>([0, launchStart, timing.moveMs]);
  for (let index = 1; index <= 10; index += 1) {
    times.add(Math.round(launchStart + (timing.launchMs * index) / 10));
  }
  times.add(launchEnd);
  times.add(decelStart);
  for (let index = 1; index <= 20; index += 1) {
    times.add(Math.round(decelStart + (timing.decelMs * index) / 20));
  }
  times.add(decelEnd);
  times.add(timing.hitStopEndMs);
  times.add(timing.lockEndMs);
  return [...times]
    .filter((ms) => Number.isFinite(ms) && ms >= 0 && ms <= timing.moveMs)
    .sort((a, b) => a - b)
    .map((ms) => ({
      ms,
      value: eloReelBlur(reelSpeedAt(timing, vmax, ms), vmax),
    }));
}

/**
 * Posição vertical S(t) da tira em dp (amostras para o relógio mestre linear):
 * antecipação (0 → −antDip) → lançamento ease-in (v ∝ u²) → cruzeiro linear →
 * desaceleração ease-out cúbico até `K·rowStep + overshoot` → hit-stop →
 * bounce `+overshoot → bounceBack → 0` → repouso em `K·rowStep`.
 */
export function eloReelPositionSamples(
  timing: EloBlockTiming,
  rowStep: number,
  K: number,
  overshoot: number,
): EloReelSample[] {
  const antDip = rowStep <= ELO_REEL_ROW_STEP_COMPACT ? 14 : 16;
  const launchStart = timing.antMs;
  const launchEnd = launchStart + timing.launchMs;
  const decelStart = timing.spinEndMs;
  const vmax =
    timing.launchMs / 3 + timing.cruiseMs + timing.decelMs / 4 > 0
      ? (K * rowStep + overshoot + antDip) /
        (timing.launchMs / 3 + timing.cruiseMs + timing.decelMs / 4)
      : 0;
  const base = K * rowStep;
  const target = base + overshoot;
  const samples: EloReelSample[] = [];
  const push = (ms: number, value: number) => {
    samples.push({
      ms: Math.max(0, Math.round(ms)),
      value: Object.is(value, -0) ? 0 : value,
    });
  };
  // 1. Antecipação (ease-out cúbico).
  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    push(timing.antMs * fraction, -antDip * outCubic(fraction));
  }
  // 2. Lançamento (v ∝ u² ⇒ deslocamento vmax·L·u³/3).
  const launchDistance = (vmax * timing.launchMs) / 3;
  for (const fraction of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
    const u = fraction;
    push(launchStart + timing.launchMs * u, -antDip + launchDistance * u * u * u);
  }
  // 3. Cruzeiro linear.
  const cruiseStartValue = -antDip + launchDistance;
  const cruiseEndValue = cruiseStartValue + vmax * timing.cruiseMs;
  push(launchEnd, cruiseStartValue);
  push(decelStart, cruiseEndValue);
  // 4. Desaceleração ease-out cúbico de velocidade: ∫(1−u)³ = (1−(1−u)^4)/4.
  const decelDistance = (vmax * timing.decelMs) / 4;
  for (let step = 0; step <= 10; step += 1) {
    const u = step / 10;
    const fraction = 1 - Math.pow(1 - u, 4);
    push(decelStart + timing.decelMs * u, cruiseEndValue + decelDistance * fraction);
  }
  // 5. Hit-stop congelado no overshoot.
  push(timing.lockStartMs, target);
  push(timing.hitStopEndMs, target);
  // 6. Bounce: +overshoot → bounceBack (ease-out) → 0 (ease-in-out).
  const bounce1End = timing.hitStopEndMs + timing.bounce1Ms;
  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    const offset = overshoot + (timing.bounceBack - overshoot) * outCubic(fraction);
    push(timing.hitStopEndMs + timing.bounce1Ms * fraction, base + offset);
  }
  const bounce2End = bounce1End + timing.bounce2Ms;
  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    const smooth = fraction * fraction * (3 - 2 * fraction);
    const offset = timing.bounceBack * (1 - smooth);
    push(bounce1End + timing.bounce2Ms * fraction, base + offset);
  }
  push(bounce2End, base);
  push(timing.lockEndMs, base);
  push(timing.moveMs, base);
  return samples
    .filter((sample) => Number.isFinite(sample.ms) && sample.ms <= timing.moveMs)
    .sort((a, b) => a.ms - b.ms);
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

/** Tempos de um bloco de elo (roleta/Lenda), isolado ou bloco da pós-partida. */
export function eloBlockTiming(block: EloBlock, mode: EloTimingMode = 'isolated'): EloBlockTiming {
  const isolated = mode === 'isolated';
  const lenda = block.toKey === 'lenda' || block.inLegend || block.direction === 'lenda';
  const fromPlacement = block.fromKey == null;
  const isDown = block.direction === 'down' && !lenda;
  const reel = eloReelSteps(block.fromKey, block.toKey, mode, lenda);
  const antMs = lenda
    ? isolated
      ? ELO_LENDA_ANT_MS
      : ELO_LENDA_POST_ANT_MS
    : isolated
      ? ELO_REEL_ANT_MS
      : ELO_REEL_POST_ANT_MS;
  const launchMs = isolated ? ELO_REEL_LAUNCH_MS : ELO_REEL_POST_LAUNCH_MS;
  const cruiseMs = isolated ? ELO_REEL_CRUISE_MS : ELO_REEL_POST_CRUISE_MS;
  const spinMs = launchMs + cruiseMs;
  const spinEndMs = antMs + spinMs;
  // (decelEndMs é só o lockStartMs; mantido explícito abaixo)
  const decelMs = lenda
    ? isolated
      ? ELO_LENDA_DECEL_MS
      : ELO_LENDA_POST_DECEL_MS
    : isolated
      ? ELO_REEL_DECEL_MS
      : ELO_REEL_POST_DECEL_MS;
  const decelEndMs = spinEndMs + decelMs;
  const lockStartMs = decelEndMs;
  const hitStopMs = lenda
    ? isolated
      ? ELO_LENDA_HITSTOP_MS
      : ELO_LENDA_POST_HITSTOP_MS
    : isDown
      ? isolated
        ? 110
        : 100
      : isolated
        ? ELO_REEL_HITSTOP_MS
        : ELO_REEL_POST_HITSTOP_MS;

  let bounce1Ms: number;
  let bounce2Ms: number;
  let bounceBack: number;
  let replayRevealStartMs: number;
  let cutMs: number | null = null;
  let posterMs: number | null = null;
  let posterMetaStartMs: number | null = null;
  let moveMs: number;
  let holdMs: number;
  let trancoInMs: number;
  let trancoOutMs: number;

  if (lenda) {
    bounce1Ms = isolated ? 180 : 140;
    bounce2Ms = isolated ? 100 : 100;
    bounceBack = isolated ? -5 : -4;
    replayRevealStartMs = lockStartMs;
    holdMs = isolated ? ELO_LENDA_HOLD_MS : POST_MATCH_ELO_LENDA_HOLD_MS;
    trancoInMs = isolated ? 90 : 70;
    trancoOutMs = isolated ? 160 : 120;
  } else if (isDown) {
    bounce1Ms = isolated ? 200 : 180;
    bounce2Ms = isolated ? 100 : 80;
    bounceBack = 0;
    replayRevealStartMs = isolated ? 2960 : 2060;
    holdMs = isolated ? ELO_FINAL_HOLD_MS : POST_MATCH_ELO_HOLD_MS;
    trancoInMs = isolated ? 90 : 70;
    trancoOutMs = isolated ? 180 : 140;
  } else {
    bounce1Ms = isolated ? 160 : 120;
    bounce2Ms = isolated ? 100 : 90;
    bounceBack = -4;
    replayRevealStartMs = isolated ? 2960 : 2060;
    holdMs = isolated ? ELO_FINAL_HOLD_MS : POST_MATCH_ELO_HOLD_MS;
    trancoInMs = isolated ? 80 : 60;
    trancoOutMs = isolated ? 140 : 100;
  }
  const lockMs = lenda
    ? isolated
      ? ELO_LENDA_LOCK_MS
      : ELO_LENDA_POST_LOCK_MS
    : hitStopMs + bounce1Ms + bounce2Ms;
  const hitStopEndMs = lockStartMs + hitStopMs;
  const lockEndMs = lockStartMs + lockMs;
  const reelMs = lockEndMs;
  if (lenda) {
    cutMs = lockEndMs;
    replayRevealStartMs = cutMs;
    posterMs = ELO_LENDA_POSTER_MS;
    posterMetaStartMs = cutMs + 860;
    moveMs = cutMs + ELO_LENDA_POSTER_MS;
  } else {
    moveMs = isolated ? ELO_REEL_REVEAL_END_MS : ELO_REEL_POST_REVEAL_END_MS;
  }
  const revealEndMs = moveMs;
  const blurEndMs = Math.round(spinEndMs + decelMs * (1 - Math.cbrt(0.18)));
  return {
    lenda,
    fromPlacement,
    mode,
    steps: reel.K,
    startIndex: reel.startIndex,
    endIndex: reel.endIndex,
    antMs,
    launchMs,
    cruiseMs,
    spinMs,
    spinEndMs,
    decelMs,
    decelEndMs,
    lockStartMs,
    hitStopMs,
    hitStopEndMs,
    bounce1Ms,
    bounce2Ms,
    lockEndMs,
    lockMs,
    reelMs,
    revealStartMs: replayRevealStartMs,
    revealEndMs,
    cutMs,
    posterMs,
    posterMetaStartMs,
    blurEndMs,
    blurUnmountMs: blurEndMs + 80,
    bounceBack,
    trancoInMs,
    trancoOutMs,
    moveMs,
    holdMs,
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
export const RANKING_CAMERA_LAUNCH_MS = 400;
export const RANKING_CAMERA_DECEL_MS = 600;
export const RANKING_FOCUS_MS = 1100;
export const RANKING_FOCUS_OVERLAP_MS = 0;
export const RANKING_LOCK_HITSTOP_MS = 70;
export const RANKING_LOCK_BOUNCE1_MS = 80;
export const RANKING_LOCK_BOUNCE2_MS = 70;
export const RANKING_LOCK_BOUNCE_MS = 150;
export const RANKING_LOCK_TOTAL_MS = 220;
export const RANKING_OVERSHOOT_COMPACT = 10;
export const RANKING_OVERSHOOT = 12;
export const RANKING_TRANCO_COMPACT = 4;
export const RANKING_TRANCO = 5;
export const RANKING_TRANCO_IN_MS = 60;
export const RANKING_TRANCO_OUT_MS = 100;
export const RANKING_GHOST_LAGS = [10, 22] as const;
export const RANKING_GHOST_LAGS_NORMAL = [12, 26] as const;
export const RANKING_GHOST_OPACITY = [0.4, 0.22] as const;
export const RANKING_TICK_FADE_MS = 180;
export const RANKING_TICK_AUX_OFFSET = 36;
export const RANKING_PULSE_START_MS = 550;
export const RANKING_PULSE_UP_MS = 160;
export const RANKING_PULSE_DOWN_MS = 200;
export const RANKING_PULSE_SCALE = 1.06;
export const RANKING_NUMBER_OVERSHOOT = 1.04;
export const RANKING_AVATAR_OVERSHOOT = 1.03;
export const RANKING_STATUS_DELAY_MS = 520;
export const RANKING_COUNT_DELAY_MS = 600;
export const RANKING_COUNT_MS = 220;
export const RANKING_RING_PULSE_MS = 200;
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

/** Envelope de blur da câmera do ranking: `clamp01((v/vmax − 0,25)/0,45)`. */
export function rankingBlur(speed: number, vmax: number): number {
  if (!Number.isFinite(speed) || !Number.isFinite(vmax) || vmax <= 0) {
    return 0;
  }
  return clamp01((Math.abs(speed) / vmax - 0.25) / 0.45);
}

export function rankingGhostLags(compact: boolean): readonly number[] {
  return compact ? RANKING_GHOST_LAGS : RANKING_GHOST_LAGS_NORMAL;
}

export type RankingCameraSample = { ms: number; value: number };

/**
 * Amostras da câmera do ranking no relógio mestre (deslocamento relativo ao
 * alvo, no sentido do movimento): lançamento 0–400 ms (ease-in quadrático) +
 * cruzeiro + desaceleração 600 ms `(1−u)³` até `+overshoot`; hit-stop 70 ms;
 * bounce `+O → −3 dp (80 ms) → 0 (70 ms)`. `distance = 0` não tem viagem
 * (sem overshoot/bounce/ghosts).
 */
export function rankingCameraSamples(
  distance: number,
  cameraMs: number,
  overshoot: number,
): RankingCameraSample[] {
  const totalDistance = Math.abs(distance);
  const lockHitStop = RANKING_LOCK_HITSTOP_MS;
  if (!Number.isFinite(totalDistance) || totalDistance <= 0 || cameraMs <= 0) {
    return [
      { ms: 0, value: 0 },
      { ms: cameraMs + lockHitStop, value: 0 },
    ];
  }
  const launchMs = Math.min(RANKING_CAMERA_LAUNCH_MS, Math.max(1, cameraMs / 3));
  const decelMs = Math.min(RANKING_CAMERA_DECEL_MS, Math.max(1, cameraMs - launchMs));
  const cruiseMs = Math.max(0, cameraMs - launchMs - decelMs);
  const vmax = (totalDistance + overshoot) / (launchMs / 2 + cruiseMs + decelMs / 4 || 1);
  const samples: RankingCameraSample[] = [];
  const push = (ms: number, value: number) => {
    samples.push({
      ms: Math.round(Math.max(0, ms)),
      value: Object.is(value, -0) ? 0 : value,
    });
  };
  push(0, -totalDistance);
  const launchDistance = (vmax * launchMs) / 2;
  for (const fraction of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
    push(launchMs * fraction, -totalDistance + launchDistance * fraction * fraction);
  }
  const launchEndValue = -totalDistance + launchDistance;
  const cruiseEndValue = launchEndValue + vmax * cruiseMs;
  push(launchMs, launchEndValue);
  push(launchMs + cruiseMs, cruiseEndValue);
  const decelDistance = (vmax * decelMs) / 4;
  for (let step = 0; step < 10; step += 1) {
    const u = step / 10;
    const fraction = 1 - Math.pow(1 - u, 4);
    push(launchMs + cruiseMs + decelMs * u, cruiseEndValue + decelDistance * fraction);
  }
  // Hit-stop congelado em +overshoot (valor exato no fim da desaceleração).
  push(cameraMs, overshoot);
  push(cameraMs + lockHitStop, overshoot);
  // Bounce: +O → −3 dp (80 ms, ease-out) → 0 (70 ms, ease-in-out).
  const outFractions = [0, 0.25, 0.5, 0.75, 1];
  const outValues = [0, 0.578, 0.875, 0.984, 1];
  const smoothValues = [0, 0.15625, 0.5, 0.84375, 1];
  const bounce1Start = cameraMs + lockHitStop;
  for (let index = 0; index < outFractions.length; index += 1) {
    push(
      bounce1Start + RANKING_LOCK_BOUNCE1_MS * outFractions[index],
      overshoot + (-3 - overshoot) * outValues[index],
    );
  }
  const bounce2Start = bounce1Start + RANKING_LOCK_BOUNCE1_MS;
  for (let index = 0; index < outFractions.length; index += 1) {
    push(
      bounce2Start + RANKING_LOCK_BOUNCE2_MS * outFractions[index],
      -3 * (1 - smoothValues[index]),
    );
  }
  push(bounce2Start + RANKING_LOCK_BOUNCE2_MS, 0);
  return samples.sort((a, b) => a.ms - b.ms);
}

export type RankingSceneStages = {
  enterMs: number;
  cameraMs: number;
  lockMs: number;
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
    return { enterMs: 0, cameraMs: 0, lockMs: 0, focusMs: 0, holdMs: 0, fadeMs: 0, totalMs: 0 };
  }
  const cameraMs = rankingCameraMs(cameraDistance);
  const totalMs =
    cameraMs + RANKING_LOCK_HITSTOP_MS + RANKING_FOCUS_MS + RANKING_FINAL_HOLD_MS + RANKING_FADE_MS;
  return {
    enterMs: RANKING_ENTER_MS,
    cameraMs,
    lockMs: RANKING_LOCK_TOTAL_MS,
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
export const TICKET_ANT_MS = 60;
export const TICKET_FLIP_START_MS = 60;
export const TICKET_FLIP_MS = 380;
export const TICKET_FLIP_END_MS = 440;
export const TICKET_RING_START_MS = 60;
export const TICKET_RING_MS = 360;
export const TICKET_RING_END_MS = 420;
export const TICKET_GHOST_ANGLES = [-24, -48] as const;
export const TICKET_GHOST_OPACITY = [0.4, 0.2] as const;
export const TICKET_COUNT_DELAY_MS = 260;
export const TICKET_COUNT_MS = 640;
export const TICKET_COUNT_END_MS = 900;
export const TICKET_SETTLE_START_MS = 900;
export const TICKET_SETTLE_MS = 160;
export const TICKET_SETTLE_HALF_MS = 80;
export const TICKET_DELTA_IN_MS = 300;
export const TICKET_DELTA_IN_DURATION_MS = 160;
export const TICKET_DELTA_DELAY_MS = 300;
export const TICKET_DELTA_OUT_MS = 1500;
export const TICKET_LIFTOFF_MS = 300;
export const TICKET_CONTOUR_END_MS = 520;
export const TICKET_SQUASH_START_MS = 200;
export const TICKET_SQUASH_END_MS = 440;

/** Envelope de blur do flip do ingresso: `clamp01((|ω|/ωmax − 0,30)/0,45)`. */
export function ticketBlur(speed: number, vmax: number): number {
  if (!Number.isFinite(speed) || !Number.isFinite(vmax) || vmax <= 0) {
    return 0;
  }
  return clamp01((Math.abs(speed) / vmax - 0.3) / 0.45);
}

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
export const KEY_SPEND_HITSTOP_MS = 70;
export const KEY_SPEND_HITSTOP_END_MS = 790;
export const KEY_SPEND_RETURN_MS = 200;
export const KEY_SPEND_RETURN_END_MS = 990;
export const KEY_SPEND_RING_END_MS = 1010;
export const KEY_SPEND_SQUASH_PEAK_MS = 870;
export const KEY_SPEND_COUNT_DELAY_MS = 790;
export const KEY_SPEND_COUNT_MS = 510;
export const KEY_SPEND_COUNT_END_MS = 1300;
export const KEY_SPEND_SETTLE_START_MS = 1300;
export const KEY_SPEND_SETTLE_MS = 160;
export const KEY_SPEND_DELTA_IN_MS = 780;
export const KEY_SPEND_DELTA_IN_DURATION_MS = 160;
export const KEY_SPEND_DELTA_HOLD_END_MS = 1660;
export const KEY_SPEND_DELTA_OUT_MS = 1660;
export const KEY_SPEND_LIFTOFF_MS = 240;
export const KEY_SPEND_DELTA_LIFTOFF_END_MS = 1900;
export const KEY_HELD_TURN_MS = 720;
export const KEY_HELD_HITSTOP_END_MS = 790;
export const KEY_HELD_RETURN_MS = 200;
export const KEY_HELD_RETURN_END_MS = 990;
export const KEY_HELD_RING_END_MS = 1010;
export const KEY_HELD_LABEL_IN_MS = 700;
export const KEY_HELD_LABEL_END_MS = 860;
export const KEY_HELD_LABEL_OUT_MS = 1240;
export const KEY_HELD_LABEL_OUT_END_MS = 1500;
export const KEY_GAIN_TURN_MS = 560;
export const KEY_GAIN_HITSTOP_START_MS = 560;
export const KEY_GAIN_HITSTOP_MS = 50;
export const KEY_GAIN_HITSTOP_END_MS = 610;
export const KEY_GAIN_SETTLE_MS = 90;
export const KEY_GAIN_SETTLE_END_MS = 700;
export const KEY_GAIN_RING_END_MS = 780;
export const KEY_GAIN_COUNT_DELAY_MS = 250;
export const KEY_GAIN_COUNT_MS = 650;
export const KEY_GAIN_COUNT_END_MS = 900;
export const KEY_GAIN_COUNT_SETTLE_START_MS = 900;
export const KEY_GAIN_COUNT_SETTLE_MS = 160;
export const KEY_GAIN_DELTA_IN_MS = 460;
export const KEY_GAIN_DELTA_IN_DURATION_MS = 160;
export const KEY_GAIN_DELTA_OUT_MS = 1500;
export const KEY_GAIN_LIFTOFF_MS = 300;
export const KEY_GAIN_DELTA_LIFTOFF_END_MS = 1800;
export const KEY_RING_MS = 220;
export const KEY_SETTLE_MS = 160;
export const KEY_LIFTOFF_MS = 240;
export const KEY_GHOST_ANGLES_SPEND = [-10, -20, -32] as const;
export const KEY_GHOST_ANGLES_GAIN = [-12, -26, -42] as const;
export const KEY_GHOST_OPACITY = [0.45, 0.28, 0.16] as const;

/** Ângulo atrasado (graus) da ghost layer 1..3 do ícone `key`. */
export function keyGhostAngles(kind: 'spend' | 'gain' | 'held', layer: number): number {
  const index = Math.trunc(layer) - 1;
  if (index < 0 || index > 2) {
    return 0;
  }
  const angles = kind === 'gain' ? KEY_GHOST_ANGLES_GAIN : KEY_GHOST_ANGLES_SPEND;
  return angles[index];
}

/** Envelope de blur dos ghosts de rotação da chave: `clamp01((|ω|/ωmax − 0,25)/0,40)`. */
export function keyBlur(speed: number, vmax: number): number {
  if (!Number.isFinite(speed) || !Number.isFinite(vmax) || vmax <= 0) {
    return 0;
  }
  return clamp01((Math.abs(speed) / vmax - 0.25) / 0.4);
}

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
