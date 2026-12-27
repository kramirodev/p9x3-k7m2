/**
 * Decisões puras da transição de navegação (Q-109).
 *
 * Mantém o mapeamento fase/movimento -> token de duração/curva e o papel de
 * cada camada da pilha fora do React Native, para ser testável sem renderizar.
 * O `Shell` só traduz o plano em `Animated.timing` com `useNativeDriver`.
 */
export type ScreenPhase = 'idle' | 'enter' | 'exit';
export type ScreenMotion = 'push' | 'pop' | 'tab';

export type LayerRole = 'incoming' | 'covered' | 'outgoing' | 'revealed' | 'fade' | 'static';

export type DurationToken = 'instant' | 'fast' | 'base' | 'medium' | 'exit';
export type EasingToken = 'standard' | 'enter' | 'exit';

export type TransitionPlan = {
  animated: boolean;
  durationToken: DurationToken;
  easingToken: EasingToken;
};

/**
 * Plano da transição em curso.
 *
 * - `reduceMotion`: troca direta, sem animação nem deslocamento.
 * - `push` (entrada): a tela nova entra pela direita em `medium`.
 * - `pop` (saída): a tela do topo sai pela direita em `exit` (mais curta que a
 *   entrada, como manda o motion brief) enquanto a de baixo volta pela esquerda.
 * - `tab`: fade curto em `base`, sem deslizar (modelo espacial do brief).
 */
export function transitionPlan(
  motion: ScreenMotion,
  phase: ScreenPhase,
  reduceMotion: boolean,
): TransitionPlan {
  if (reduceMotion || phase === 'idle') {
    return { animated: false, durationToken: 'instant', easingToken: 'standard' };
  }
  if (motion === 'push') {
    return phase === 'exit'
      ? { animated: true, durationToken: 'exit', easingToken: 'exit' }
      : { animated: true, durationToken: 'medium', easingToken: 'enter' };
  }
  if (motion === 'pop') {
    return phase === 'exit'
      ? { animated: true, durationToken: 'exit', easingToken: 'exit' }
      : { animated: true, durationToken: 'base', easingToken: 'enter' };
  }
  return { animated: true, durationToken: 'base', easingToken: 'enter' };
}

/**
 * Papel de uma camada da pilha durante a transição. Só o topo e a camada
 * imediatamente abaixo dele se movem; as demais ficam paradas e cobertas.
 */
export function layerRole(
  index: number,
  count: number,
  phase: ScreenPhase,
  motion: ScreenMotion,
  reduceMotion = false,
): LayerRole {
  if (reduceMotion || phase === 'idle' || count <= 0 || index < 0 || index >= count) {
    return 'static';
  }
  const isTop = index === count - 1;
  const isBelow = index === count - 2;
  if (motion === 'tab') {
    return isTop ? 'fade' : 'static';
  }
  if (motion === 'pop' && phase === 'enter') {
    // Volta para uma rota que já estava na pilha (`popTo`): a tela de destino
    // é revelada vindo da esquerda, sem camada de saída por cima.
    return isTop ? 'revealed' : 'static';
  }
  if (phase === 'exit') {
    if (isTop) {
      return 'outgoing';
    }
    if (isBelow) {
      return 'revealed';
    }
    return 'static';
  }
  if (isTop) {
    return 'incoming';
  }
  if (isBelow) {
    return 'covered';
  }
  return 'static';
}

/**
 * Movimento de cada papel como fração da largura da tela / intervalo de
 * opacidade entre progresso 0 e 1. O topo e a camada de baixo se movem em
 * sentido oposto para dar profundidade direcional ao push/pop.
 */
export type LayerMotion = {
  translateX?: readonly [number, number];
  opacity?: readonly [number, number];
};

const STATIC_MOTION: LayerMotion = {};
const LAYER_MOTIONS: Record<LayerRole, LayerMotion> = {
  /** Push: a nova tela entra pela direita. */
  incoming: { translateX: [1, 0], opacity: [0.78, 1] },
  /** Push: a tela anterior recua para a esquerda. */
  covered: { translateX: [0, -0.22], opacity: [1, 0.9] },
  /** Pop: a tela do topo sai pela direita. */
  outgoing: { translateX: [0, 1], opacity: [1, 0.88] },
  /** Pop: a tela anterior volta pela esquerda. */
  revealed: { translateX: [-0.22, 0], opacity: [0.88, 1] },
  /** Aba: crossfade curto sobre o fundo, sem deslizar. */
  fade: { opacity: [0, 1] },
  static: STATIC_MOTION,
};

export function layerMotion(role: LayerRole): LayerMotion {
  return LAYER_MOTIONS[role];
}

/**
 * Faixas sempre definidas para o `Animated.View` de cada camada (Q-194).
 *
 * Camadas estáticas usam translateX 0 e opacidade 1 explícitos em vez de
 * remover as props animadas: no driver nativo, trocar de papel
 * (`covered`/`revealed` → `static`) precisa escrever o valor neutro de volta,
 * senão o transform/opacity antigo pode ficar preso na view nativa.
 */
export function layerRanges(role: LayerRole): {
  translateX: readonly [number, number];
  opacity: readonly [number, number];
} {
  const spec = LAYER_MOTIONS[role];
  return {
    translateX: spec.translateX ?? [0, 0],
    opacity: spec.opacity ?? [1, 1],
  };
}

/**
 * A rolagem só é zerada quando a tela já está coberta e a transição terminou:
 * durante o push ela ainda aparece na faixa esquerda, então zerar ali daria um
 * pulo visível. Na tela ativa (inclusive em refresh de dados) nunca zera.
 */
export function shouldResetPageScroll(
  active: boolean,
  transitioning: boolean,
  offset: number,
): boolean {
  return !active && !transitioning && offset > 0;
}
