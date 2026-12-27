/**
 * Gate de prontidão e foco animado do tutorial (Q-171).
 *
 * Regras puras, sem React Native, para o teste em Node cobrir o contrato:
 * - o passo só "abre" o furo quando a transição terminou, a tela ativa não
 *   tem skeleton e a âncora da tela ativa está na área útil e estável por
 *   dois frames consecutivos;
 * - enquanto espera, o cartão fica sem furo e o avanço bloqueado ("Preparando…");
 * - se o alvo existe mas está fora da dobra, a tela rola até ele antes de abrir
 *   o furo (sem animação com redução de movimento);
 * - se o alvo não aparece em ~2 s, o fallback mostra o cartão sem furo e libera
 *   o avanço; quando a âncora aparece depois, o furo entra animado;
 * - mesma tela desliza o furo de um alvo para o outro; troca de tela/primeiro
 *   passo entra com fade/crescimento.
 */

import type { TutorialHole } from './tutorialGeometry.ts';

/** Duração do movimento do furo/cartão entre alvos (dentro de 240–280 ms). */
export const TUTORIAL_FOCUS_MS = 260;
/** Saída do furo quando a tela troca ou o passo entra em espera. */
export const TUTORIAL_FOCUS_EXIT_MS = 110;
/** Espera máxima pelo alvo antes do fallback sem furo. */
export const TUTORIAL_TARGET_TIMEOUT_MS = 2000;
/** O retângulo precisa se repetir por este número de frames seguidos. */
export const TUTORIAL_STABLE_FRAMES = 2;
/** Tolerância (dp) para considerar duas medições o mesmo retângulo. */
export const TUTORIAL_RECT_EPSILON = 0.75;
/** Intervalo de remedição depois que o passo já está pronto/em fallback. */
export const TUTORIAL_REMEASURE_INTERVAL_MS = 240;
/** Espera pela rolagem suave até a âncora antes de aceitar o recorte seguro. */
export const TUTORIAL_SCROLL_WAIT_MS = 450;

export type TutorialStepIdentity = { stepId: string; route: string };

export type TutorialFocusMode = 'initial' | 'same-screen' | 'screen-change' | 'move';

/**
 * Classifica a entrada do foco no passo atual em relação ao último furo
 * exibido com sucesso. `null` = ainda não havia furo (primeiro passo ou
 * passo que passou pelo fallback sem alvo).
 */
export function tutorialFocusMode(
  previous: (TutorialStepIdentity & { hole: TutorialHole }) | null,
  next: TutorialStepIdentity,
): TutorialFocusMode | null {
  if (!previous) {
    return null;
  }
  if (previous.stepId === next.stepId) {
    return previous.route === next.route ? 'move' : 'screen-change';
  }
  return previous.route === next.route ? 'same-screen' : 'screen-change';
}

export type TutorialStability = {
  hole: TutorialHole | null;
  frames: number;
};

export const EMPTY_STABILITY: TutorialStability = { hole: null, frames: 0 };

function close(a: number, b: number, epsilon: number): boolean {
  return Math.abs(a - b) <= epsilon;
}

export function sameTutorialHole(
  a: TutorialHole | null,
  b: TutorialHole | null,
  epsilon: number = TUTORIAL_RECT_EPSILON,
): boolean {
  if (!a || !b) {
    return a === b;
  }
  return (
    close(a.left, b.left, epsilon) &&
    close(a.top, b.top, epsilon) &&
    close(a.right, b.right, epsilon) &&
    close(a.bottom, b.bottom, epsilon)
  );
}

/**
 * Avança a estabilidade com a medição do frame atual. `null` (sem âncora,
 * skeleton ou transição) zera a contagem. O mesmo retângulo em frames
 * consecutivos incrementa `frames`; qualquer mudança recomeça em 1.
 */
export function nextTutorialStability(
  previous: TutorialStability,
  hole: TutorialHole | null,
  epsilon: number = TUTORIAL_RECT_EPSILON,
): TutorialStability {
  if (!hole) {
    return EMPTY_STABILITY;
  }
  if (previous.hole && sameTutorialHole(previous.hole, hole, epsilon)) {
    return { hole, frames: previous.frames + 1 };
  }
  return { hole, frames: 1 };
}

export function isTutorialStable(
  state: TutorialStability,
  requiredFrames: number = TUTORIAL_STABLE_FRAMES,
): boolean {
  return state.hole !== null && state.frames >= requiredFrames;
}

export type TutorialGatePhase = 'blocked' | 'waiting' | 'ready' | 'fallback';

export type TutorialGate = {
  phase: TutorialGatePhase;
  /** Há furo de spotlight para desenhar (só no `ready`). */
  showHole: boolean;
  /** O botão principal (Próximo/Concluir) pode avançar. */
  interactive: boolean;
  /** Texto do botão principal durante a espera. */
  busyLabel: string | null;
};

export type TutorialGateInput = {
  /** Transição de navegação ainda em curso. */
  transitioning: boolean;
  /** A rota do passo é a tela ativa/topo. */
  routeActive: boolean;
  /** A tela ativa ainda mostra skeleton. */
  skeleton: boolean;
  /** Furo medido e estável (2 frames); `null` sem alvo válido/estável. */
  stableHole: TutorialHole | null;
  /** Tempo desde que a transição terminou (início da espera pelo alvo). */
  elapsedMs: number;
  timeoutMs?: number;
};

export const TUTORIAL_BUSY_LABEL = 'Preparando…';

export function tutorialStepGate(input: TutorialGateInput): TutorialGate {
  if (input.transitioning) {
    return {
      phase: 'blocked',
      showHole: false,
      interactive: false,
      busyLabel: TUTORIAL_BUSY_LABEL,
    };
  }
  const canFocus =
    input.routeActive && !input.skeleton && input.stableHole !== null && input.elapsedMs >= 0;
  if (canFocus) {
    return { phase: 'ready', showHole: true, interactive: true, busyLabel: null };
  }
  const timeout = input.timeoutMs ?? TUTORIAL_TARGET_TIMEOUT_MS;
  if (input.elapsedMs >= timeout) {
    return { phase: 'fallback', showHole: false, interactive: true, busyLabel: null };
  }
  return { phase: 'waiting', showHole: false, interactive: false, busyLabel: TUTORIAL_BUSY_LABEL };
}

/** Primeiro/crescimento: começa um pouco menor em volta do centro do alvo. */
export function tutorialEnterHole(target: TutorialHole, scale = 0.9): TutorialHole {
  const safe = Math.max(0.5, Math.min(1, scale));
  const centerX = (target.left + target.right) / 2;
  const centerY = (target.top + target.bottom) / 2;
  const halfWidth = ((target.right - target.left) * safe) / 2;
  const halfHeight = ((target.bottom - target.top) * safe) / 2;
  return {
    left: centerX - halfWidth,
    top: centerY - halfHeight,
    right: centerX + halfWidth,
    bottom: centerY + halfHeight,
  };
}

/** Interpolação linear entre dois furos (usada para testar o deslize puro). */
export function interpolateTutorialHole(
  from: TutorialHole,
  to: TutorialHole,
  progress: number,
): TutorialHole {
  const t = Math.max(0, Math.min(1, progress));
  const mix = (a: number, b: number) => a + (b - a) * t;
  return {
    left: mix(from.left, to.left),
    top: mix(from.top, to.top),
    right: mix(from.right, to.right),
    bottom: mix(from.bottom, to.bottom),
  };
}
