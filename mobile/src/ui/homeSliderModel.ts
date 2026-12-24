/**
 * Regras puras do slider exibido no lugar do skeleton da Home (Q-142).
 *
 * O slider é transitório: aparece quando a Home ainda hidrata e sai em
 * crossfade para o conteúdo real via `SkeletonSwap`. Sem imagens novas: cada
 * slide usa só ícone, tipografia e cores do app, com recursos que existem.
 */

export type HomeSliderSlide = {
  id: string;
  icon: 'search' | 'trophy' | 'crown' | 'users';
  kicker: string;
  title: string;
  body: string;
};

export const HOME_SLIDER_SLIDES: readonly HomeSliderSlide[] = [
  {
    id: 'queue',
    icon: 'search',
    kicker: 'Fila de jogo',
    title: 'Encontre partida no seu ritmo',
    body: 'Escolha esporte, horário e raio. A fila avisa quando uma partida compatível aparece.',
  },
  {
    id: 'season',
    icon: 'trophy',
    kicker: 'Trilha da temporada',
    title: 'Jogue, ganhe XP e suba de nível',
    body: 'Missões semanais e níveis avançam sua trilha de recompensas.',
  },
  {
    id: 'pass',
    icon: 'crown',
    kicker: 'Passe de Elite',
    title: 'Mais jogos, mais vantagens',
    body: 'Trilha completa, cosméticos, busca por CEP e estatísticas da rede.',
  },
  {
    id: 'lobby',
    icon: 'users',
    kicker: 'Lobbies',
    title: 'Jogue com os amigos',
    body: 'Abra um lobby aberto ou só para convidados e combine a partida no grupo.',
  },
] as const;

/** Dwell inicial antes de revelar: mesma espera do skeleton (`dwell.skeleton`). */
export const HOME_SLIDER_REVEAL_MS = 120;
/** Tempo de cada slide antes de avançar. */
export const HOME_SLIDER_DWELL_MS = 3600;
/** Deslize/crossfade entre slides (dentro do teto de 320 ms do movimento). */
export const HOME_SLIDER_SLIDE_MS = 300;
/** Fade de entrada do slider quando o carregamento demora mais que o dwell. */
export const HOME_SLIDER_FADE_MS = 180;
/** Deslocamento horizontal (dp) entre slides, só em `translateX`. */
export const HOME_SLIDER_SHIFT = 20;

export type HomeSliderPlan = {
  /** `false` = sem animação de slides; troca direta (redução de movimento). */
  animate: boolean;
  /** Avanço automático só sem redução de movimento. */
  autoAdvance: boolean;
  revealMs: number;
  dwellMs: number;
  slideMs: number;
  fadeMs: number;
  shift: number;
};

/**
 * Plano de movimento do slider. Com redução de movimento ele não avança
 * sozinho nem desliza: os dots continuam trocando o slide na hora.
 */
export function homeSliderPlan(reduceMotion: boolean): HomeSliderPlan {
  if (reduceMotion) {
    return {
      animate: false,
      autoAdvance: false,
      revealMs: HOME_SLIDER_REVEAL_MS,
      dwellMs: 0,
      slideMs: 0,
      fadeMs: 0,
      shift: 0,
    };
  }
  return {
    animate: true,
    autoAdvance: true,
    revealMs: HOME_SLIDER_REVEAL_MS,
    dwellMs: HOME_SLIDER_DWELL_MS,
    slideMs: HOME_SLIDER_SLIDE_MS,
    fadeMs: HOME_SLIDER_FADE_MS,
    shift: HOME_SLIDER_SHIFT,
  };
}

/**
 * Quantidade de posições na trilha: um clone do primeiro slide no fim fecha o
 * loop sem voltar a trilha inteira (com 1 slide não há loop).
 */
export function homeSliderSlotCount(slideCount: number = HOME_SLIDER_SLIDES.length): number {
  const total = Math.max(0, Math.trunc(slideCount));
  return total > 1 ? total + 1 : total;
}

/** Índice do slide original exibido em uma posição da trilha (inclusive o clone). */
export function homeSliderSlideAt(
  slot: number,
  slideCount: number = HOME_SLIDER_SLIDES.length,
): number {
  if (slideCount <= 0) {
    return 0;
  }
  const index = ((Math.trunc(slot) % slideCount) + slideCount) % slideCount;
  return index;
}

/** Dot ativo: no clone do primeiro slide o primeiro dot acende. */
export function homeSliderDotIndex(
  slot: number,
  slideCount: number = HOME_SLIDER_SLIDES.length,
): number {
  return homeSliderSlideAt(slot, slideCount);
}

/** Próxima posição do avanço automático: depois do clone o primeiro slide assume. */
export function homeSliderNextSlot(
  slot: number,
  slideCount: number = HOME_SLIDER_SLIDES.length,
): number {
  const slots = homeSliderSlotCount(slideCount);
  if (slots <= 1) {
    return 0;
  }
  const current = Math.max(0, Math.min(slots - 1, Math.trunc(slot)));
  return current >= slideCount ? 0 : current + 1;
}
