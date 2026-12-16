import { cardThemeForItemCode, type CardTheme } from '../ui/themes.ts';
import type { RewardClaimPayload } from './progression.ts';

/**
 * Cerimônia de recompensa da trilha (Q-96, Tier 2): lógica pura.
 *
 * A sequência aprovada é `idle → touch → charge → snap → burst → reveal → settle`.
 * Q-100: a cerimônia ganhou respiro para o olho acompanhar cada fase; o total
 * dos sete estágios fica em ~2,8 s (2,6–3,0 s), precedido por um fade curto do
 * backdrop (~300 ms) e uma pequena espera de entrada (~140 ms).
 * Com redução de movimento, o estado final aparece direto (sem burst nem
 * deslocamento) e o backdrop já nasce opaco; pular em qualquer fase cai no
 * mesmo estado final.
 */
export const REWARD_CEREMONY_STAGES = [
  'idle',
  'touch',
  'charge',
  'snap',
  'burst',
  'reveal',
  'settle',
] as const;

export type RewardCeremonyStage = (typeof REWARD_CEREMONY_STAGES)[number];

/**
 * Durações por estágio (ms). `idle`/`touch`/`snap` seguem relativamente curtos,
 * mas sem pressa: `charge` prepara a linha, `burst` abre os raios, `reveal`
 * assenta o prêmio e o texto lado a lado, e `settle` fecha selo/detalhes/ações.
 * Soma = 2.800 ms (Q-100, 2,6–3,0 s).
 */
export const REWARD_CEREMONY_STAGE_MS: Record<RewardCeremonyStage, number> = {
  idle: 300,
  touch: 190,
  charge: 480,
  snap: 220,
  burst: 580,
  reveal: 570,
  settle: 460,
};

/** Fade de opacidade do backdrop full-screen (0 → 1) antes/durante a entrada. */
export const REWARD_CEREMONY_BACKDROP_MS = 300;

/** Espera curta para o backdrop aparecer antes de a linha de preparação surgir. */
export const REWARD_CEREMONY_BACKDROP_LEAD_MS = 140;

export type RewardCeremonyStep = {
  stage: RewardCeremonyStage;
  startMs: number;
  endMs: number;
  durationMs: number;
};

export type RewardCeremonyTimeline = {
  reduceMotion: boolean;
  /** Duração total; 0 com movimento reduzido (estado final direto). */
  totalMs: number;
  /** Estágios na ordem; vazio com movimento reduzido. */
  steps: RewardCeremonyStep[];
};

function buildCeremonyTimeline(): RewardCeremonyTimeline {
  let cursor = 0;
  const steps = REWARD_CEREMONY_STAGES.map((stage) => {
    const durationMs = REWARD_CEREMONY_STAGE_MS[stage];
    const startMs = cursor;
    cursor += durationMs;
    return { stage, startMs, endMs: cursor, durationMs };
  });
  return { reduceMotion: false, totalMs: cursor, steps };
}

export const REWARD_CEREMONY_TIMELINE: RewardCeremonyTimeline = buildCeremonyTimeline();

export const REWARD_CEREMONY_TOTAL_MS = REWARD_CEREMONY_TIMELINE.totalMs;

/** Linha do tempo efetiva: com redução, não há estágios nem duração. */
export function rewardCeremonyTimeline(reduceMotion: boolean): RewardCeremonyTimeline {
  if (reduceMotion) {
    return { reduceMotion: true, totalMs: 0, steps: [] };
  }
  return REWARD_CEREMONY_TIMELINE;
}

/** Estágio correspondente ao tempo decorrido; reduced motion já é o final. */
export function ceremonyStageAt(elapsedMs: number, reduceMotion = false): RewardCeremonyStage {
  if (reduceMotion || !Number.isFinite(elapsedMs) || elapsedMs >= REWARD_CEREMONY_TOTAL_MS) {
    return 'settle';
  }
  if (elapsedMs <= 0) {
    return 'idle';
  }
  const step = REWARD_CEREMONY_TIMELINE.steps.find((item) => elapsedMs < item.endMs);
  return step?.stage ?? 'settle';
}

export type RewardCeremonyState = {
  stage: RewardCeremonyStage;
  reduceMotion: boolean;
  /** O jogador pulou/voltou antes do fim natural. */
  skipped: boolean;
  /** Estado final alcançado (natural, pulado ou reduced motion). */
  finished: boolean;
};

export function initialRewardCeremonyState(reduceMotion: boolean): RewardCeremonyState {
  if (reduceMotion) {
    return { stage: 'settle', reduceMotion: true, skipped: false, finished: true };
  }
  return { stage: 'idle', reduceMotion: false, skipped: false, finished: false };
}

/** Avança um estágio; chamar em `settle` conclui a cerimônia. */
export function advanceRewardCeremonyState(state: RewardCeremonyState): RewardCeremonyState {
  if (state.finished || state.reduceMotion) {
    return state;
  }
  const index = REWARD_CEREMONY_STAGES.indexOf(state.stage);
  if (index < 0 || index >= REWARD_CEREMONY_STAGES.length - 1) {
    return { ...state, stage: 'settle', finished: true };
  }
  return { ...state, stage: REWARD_CEREMONY_STAGES[index + 1] };
}

/** Pular/voltar em qualquer fase leva direto ao estado final, sem perder o resgate. */
export function skipRewardCeremonyState(state: RewardCeremonyState): RewardCeremonyState {
  if (state.finished) {
    return state;
  }
  return { ...state, stage: 'settle', skipped: true, finished: true };
}

export type RewardCeremonySnapshot = {
  stage: RewardCeremonyStage;
  /** Marca/linha de preparação e marcações de toque/carga no palco. */
  showMark: boolean;
  showTouch: boolean;
  showCharge: boolean;
  showBurst: boolean;
  /** Prêmio + nome/nível visíveis. */
  showReward: boolean;
  /** Ações e selo "Resgatado" liberados. */
  actionsReady: boolean;
  finished: boolean;
};

export function rewardCeremonySnapshot(state: RewardCeremonyState): RewardCeremonySnapshot {
  const { stage } = state;
  if (state.finished) {
    return {
      stage: 'settle',
      showMark: false,
      showTouch: false,
      showCharge: false,
      showBurst: false,
      showReward: true,
      actionsReady: true,
      finished: true,
    };
  }
  return {
    stage,
    showMark: stage === 'idle' || stage === 'touch' || stage === 'charge' || stage === 'snap',
    showTouch: stage === 'touch' || stage === 'charge',
    showCharge: stage === 'charge' || stage === 'snap',
    showBurst: stage === 'burst',
    showReward: stage === 'reveal' || stage === 'settle',
    actionsReady: false,
    finished: false,
  };
}

export type RewardClaimRoute = RewardClaimPayload & { ticketsOnly: boolean };

/**
 * Lê os parâmetros da rota `reward-claimed` sem confiar em tipos: só o que a
 * resposta confirmada gravou nos parâmetros vira payload da cerimônia.
 */
export function rewardClaimFromParams(params: Record<string, unknown>): RewardClaimRoute {
  const level =
    typeof params.level === 'number' && Number.isFinite(params.level)
      ? Math.max(0, Math.trunc(params.level))
      : 0;
  const itemName =
    typeof params.itemName === 'string' && params.itemName.trim().length > 0
      ? params.itemName
      : 'Recompensa da temporada';
  const itemCode =
    typeof params.itemCode === 'string' && params.itemCode.trim().length > 0
      ? params.itemCode
      : null;
  const track = params.track === 'pass' ? 'pass' : 'free';
  const freeTickets =
    typeof params.freeTickets === 'number' && Number.isFinite(params.freeTickets)
      ? Math.max(0, Math.trunc(params.freeTickets))
      : 0;
  const ticketsOnly = params.ticketsOnly === true;
  return { level, itemName, itemCode, track, freeTickets, ticketsOnly };
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const BADGE_KEYS = [
  'fundador',
  'trono',
  'estandarte',
  'cacador-de-gigantes',
  'coringa',
  'palavra-dada',
  'o-honrado',
] as const;

function badgeKeyFor(text: string): string | null {
  const normalized = normalize(text);
  for (const key of BADGE_KEYS) {
    if (normalized === key || normalized.includes(key)) {
      return key;
    }
  }
  return null;
}

export type RewardCeremonyKind = 'card' | 'badge' | 'key' | 'tickets' | 'xp' | 'item';

export type RewardCeremonyDisplay = {
  kind: RewardCeremonyKind;
  level: number;
  /** Nome exibido, derivado do payload confirmado (sem inventar prêmio). */
  title: string;
  track: 'pass' | 'free';
  trackLabel: string;
  originLabel: string;
  /** Card real da temporada quando `item_code` corresponde a um card. */
  card: CardTheme | null;
  /** Insígnia reconhecida pelo código/nome; `null` cai no ícone geométrico. */
  badgeKey: string | null;
  freeTickets: number;
  /** O que entrou na conta: nome + ingressos quando ambos vieram do servidor. */
  entryLabel: string;
  where: 'Carteira' | 'Inventário';
  ticketsOnly: boolean;
  /** Há arte real (card/insígnia); falso usa fallback tipográfico + ícone. */
  hasArt: boolean;
  /** Texto para leitor de tela no reveal. */
  announcement: string;
};

/**
 * Traduz o payload confirmado do resgate no item que a cerimônia mostra.
 *
 * Regra de honestidade: nada é criado aqui — card sai de `cardThemeForItemCode`,
 * insígnia de código/nome conhecidos, ingressos de `freeTickets`, e o resto cai
 * no nome e no ícone existente do app.
 */
export function rewardCeremonyDisplay(
  payload: RewardClaimPayload,
  options: { ticketsOnly?: boolean } = {},
): RewardCeremonyDisplay {
  const track: 'pass' | 'free' = payload.track === 'pass' ? 'pass' : 'free';
  const trackLabel = track === 'pass' ? 'Passe de Elite' : 'Grátis';
  const originLabel = track === 'pass' ? 'Trilha do Passe de Elite' : 'Trilha gratuita';
  const freeTickets = Math.max(
    0,
    Math.trunc(Number.isFinite(payload.freeTickets) ? payload.freeTickets : 0),
  );
  const ticketsWord = freeTickets === 1 ? 'ingresso' : 'ingressos';
  const normalizedName = normalize(payload.itemName);
  const normalizedCode = normalize(payload.itemCode ?? '');
  const card = cardThemeForItemCode(payload.itemCode);
  const ticketsOnly =
    options.ticketsOnly === true ||
    (!card && !payload.itemCode && freeTickets > 0 && normalizedName.startsWith('ingresso'));

  let kind: RewardCeremonyKind = 'item';
  let title = payload.itemName;
  let badgeKey: string | null = null;

  if (card) {
    kind = 'card';
    title = `Card ${card.name}`;
  } else if (
    normalizedCode.startsWith('badge') ||
    normalizedName.includes('insignia') ||
    normalizedName.includes('badge')
  ) {
    kind = 'badge';
    badgeKey = badgeKeyFor(`${payload.itemCode ?? ''} ${payload.itemName}`);
  } else if (ticketsOnly) {
    kind = 'tickets';
    title = freeTickets > 0 ? `${freeTickets} ${ticketsWord}` : payload.itemName;
  } else if (
    normalizedCode.includes('chave') ||
    normalizedName.includes('chave') ||
    normalizedCode.includes('lobby-key') ||
    normalizedCode.includes('-key') ||
    normalizedCode === 'key'
  ) {
    kind = 'key';
  } else if (/(^|-)xp($|-)/.test(normalizedName) || /(^|-)xp($|-)/.test(normalizedCode)) {
    kind = 'xp';
  }

  const entryLabel = ticketsOnly
    ? `${freeTickets} ${ticketsWord} na carteira`
    : freeTickets > 0
      ? `${title} · ${freeTickets} ${ticketsWord}`
      : title;
  const where: RewardCeremonyDisplay['where'] = ticketsOnly ? 'Carteira' : 'Inventário';
  const level = Number.isFinite(payload.level) ? Math.max(0, Math.trunc(payload.level)) : 0;
  const announcement =
    level > 0
      ? `Recompensa resgatada: ${title}. Nível ${level}.`
      : `Recompensa resgatada: ${title}.`;

  return {
    kind,
    level,
    title,
    track,
    trackLabel,
    originLabel,
    card,
    badgeKey,
    freeTickets,
    entryLabel,
    where,
    ticketsOnly,
    hasArt: !!card || (kind === 'badge' && badgeKey != null),
    announcement,
  };
}

/** Identidade estável de uma recompensa na fila (evita cerimônia duplicada). */
export function rewardKey(reward: RewardClaimPayload): string {
  return [
    reward.level,
    reward.track,
    reward.itemCode ?? '',
    reward.itemName,
    reward.freeTickets,
  ].join(':');
}

export type RewardQueue<T> = {
  active: T;
  pending: T[];
};

export function createRewardQueue<T>(active: T): RewardQueue<T> {
  return { active, pending: [] };
}

/**
 * Enfileira sem sobrepor: a cerimônia ativa nunca é trocada no meio; duplicatas
 * (mesma chave) são ignoradas.
 */
export function enqueueReward<T>(
  queue: RewardQueue<T>,
  item: T,
  keyOf: (item: T) => string,
): RewardQueue<T> {
  const key = keyOf(item);
  if (keyOf(queue.active) === key || queue.pending.some((entry) => keyOf(entry) === key)) {
    return queue;
  }
  return { active: queue.active, pending: [...queue.pending, item] };
}

/** Fim natural da cerimônia ativa: a próxima da fila vira a ativa, se houver. */
export function promoteReward<T>(queue: RewardQueue<T>): RewardQueue<T> {
  if (!queue.pending.length) {
    return queue;
  }
  const [next, ...rest] = queue.pending;
  return { active: next, pending: rest };
}

/**
 * Pular a cerimônia ativa descarta as próximas da fila: o resgate já foi
 * confirmado no servidor e a tela fica no estado final sem mais animações.
 */
export function clearPendingRewards<T>(queue: RewardQueue<T>): RewardQueue<T> {
  if (!queue.pending.length) {
    return queue;
  }
  return { active: queue.active, pending: [] };
}
