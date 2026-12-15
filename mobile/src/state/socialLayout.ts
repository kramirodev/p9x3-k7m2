/**
 * Estabilidade de layout da aba Comunidade (`Friends`).
 *
 * Módulo puro (sem React Native): concentra as decisões que antes dependiam
 * de uma segunda medição/estado local e faziam a imagem e os textos pularem
 * ao entrar na aba.
 */

/** Altura fixa do herói editorial da Comunidade (não muda). */
export const SOCIAL_HERO_HEIGHT = 310;

/** Dimensões de referência da arte `socialAlt` (512x382) e foco horizontal. */
export const SOCIAL_ART_WIDTH = 512;
export const SOCIAL_ART_HEIGHT = 382;
export const SOCIAL_ART_FOCUS_X = 0.505;

export type SocialHeroGeometry = {
  width: number;
  height: number;
  scale: number;
  artWidth: number;
  artHeight: number;
  left: number;
  top: number;
};

/**
 * O herói é full-bleed dentro do gutter de 20 dp do `Page` (padding 20 em cada
 * lado + `marginHorizontal: -20`), então a largura real é a própria largura da
 * janela. Derivar daqui, sem `onLayout` + estado, dá a mesma geometria desde o
 * primeiro frame: antes o estado nascia com `screenWidth + 40` e só era
 * corrigido depois do primeiro layout, deslocando a arte em 20 dp.
 */
export function socialHeroGeometry(screenWidth: number): SocialHeroGeometry {
  const width = Number.isFinite(screenWidth) ? Math.max(0, screenWidth) : 0;
  const scale = Math.max(width / SOCIAL_ART_WIDTH, SOCIAL_HERO_HEIGHT / SOCIAL_ART_HEIGHT);
  const artWidth = SOCIAL_ART_WIDTH * scale;
  const artHeight = SOCIAL_ART_HEIGHT * scale;
  return {
    width,
    height: SOCIAL_HERO_HEIGHT,
    scale,
    artWidth,
    artHeight,
    left: width / 2 - SOCIAL_ART_FOCUS_X * artWidth,
    top: (SOCIAL_HERO_HEIGHT - artHeight) / 2,
  };
}

/**
 * O esqueleto bloqueante de Amigos só aparece enquanto a carga inicial da
 * sessão não terminou (`hydrated` falso). Depois disso a aba remonta com os
 * dados do contexto e atualiza em segundo plano, sem esqueleto → conteúdo.
 */
export function friendsInitialLoading(hydrated: boolean): boolean {
  return !hydrated;
}

export type FriendsChatsStatus = 'loading' | 'ready' | 'error';

export type FriendsChatsSnapshot<T> = {
  token: string | null;
  chats: T[];
  status: FriendsChatsStatus;
};

/**
 * Snapshot de conversas por conta. Ao remontar a aba (troca de aba inferior)
 * o mesmo token reaproveita a lista já confirmada, sem esqueleto piscando;
 * token diferente/nulo nunca herda dados da conta anterior.
 */
export function chatsSnapshotForToken<T>(
  snapshot: FriendsChatsSnapshot<T>,
  token: string | null,
): { chats: T[]; status: FriendsChatsStatus } {
  if (!token || snapshot.token !== token) {
    return { chats: [], status: 'loading' };
  }
  return { chats: snapshot.chats, status: snapshot.status };
}
