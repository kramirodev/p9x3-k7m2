/**
 * Regras puras dos skeletons: transição de saída/entrada e forma das linhas
 * da trilha. Sem React Native, para o teste em Node cobrir o contrato.
 */

export type SkeletonTransitionPlan = {
  /** `false` = troca direta, sem animação. */
  animate: boolean;
  durationMs: number;
};

/**
 * Plano de crossfade skeleton → conteúdo real. Com redução de movimento a
 * troca é direta (0 ms), sem loop nem transição longa.
 */
export function skeletonTransitionPlan(reduceMotion: boolean): SkeletonTransitionPlan {
  if (reduceMotion) {
    return { animate: false, durationMs: 0 };
  }
  return { animate: true, durationMs: 180 };
}

export type TrackSkeletonRow = {
  level: number;
  side: 'left' | 'right';
  milestone: boolean;
};

/**
 * Linhas do skeleton da trilha: espelham o layout real (cartões alternando
 * esquerda/direita, nó central e marcos maiores), para o placeholder ter a
 * mesma forma e largura do conteúdo que vai substituir.
 */
export function trackSkeletonRows(count = 10): TrackSkeletonRow[] {
  const total = Math.max(0, Math.min(30, Math.trunc(count)));
  return Array.from({ length: total }, (_, index) => ({
    level: index + 1,
    side: index % 2 === 0 ? 'left' : 'right',
    milestone: index === 3 || index === 8,
  }));
}
