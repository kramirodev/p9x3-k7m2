/**
 * Geometria do vão vazado dos emblemas de elo (`assets/emblemas/*.webp`).
 *
 * Os PNGs/WebPs têm 1024×1024 e um vão transparente em formato levemente
 * oval, com o centro um pouco abaixo do meio da caixa (a coroa/placa superior
 * ocupa a parte de cima). A foto/ícone do avatar é um círculo: precisa caber
 * inteiro dentro desse vão, sem cobrir a moldura, por isso o diâmetro é menor
 * que a largura total do vão e o centro acompanha o deslocamento vertical.
 */

/** Fração da largura da arte ocupada pelo vão transparente (medida nos 6 WebPs). */
export const EMBLEM_HOLE_WIDTH_RATIO = 0.444;
/** Centro vertical do vão em relação à altura da caixa. */
export const EMBLEM_HOLE_CENTER_Y_RATIO = 0.515;
/**
 * Diâmetro do círculo do avatar dentro do vão. 0,37 cabe por inteiro no
 * menor eixo do vão (altura útil ~0,394) com respiro em todos os emblemas,
 * inclusive nos que têm coroa/troféu mais altos.
 */
export const EMBLEM_AVATAR_RATIO = 0.37;
/** O círculo do avatar fica centralizado no eixo vertical do vão. */
export const EMBLEM_AVATAR_CENTER_Y_RATIO = 0.518;

export type EmblemAvatarLayout = {
  /** Lado do círculo do avatar em px. */
  inner: number;
  /** Distância do topo da caixa até o topo do círculo do avatar. */
  left: number;
  top: number;
};

/**
 * Retângulo (quadrado) onde o avatar deve ser desenhado dentro do emblema de
 * tamanho `size`. Independe do tema e do emblema: todos usam a mesma arte de
 * referência 1024×1024.
 */
export function emblemAvatarLayout(size: number): EmblemAvatarLayout {
  const safe = Number.isFinite(size) && size > 0 ? size : 36;
  const inner = Math.max(1, Math.round(safe * EMBLEM_AVATAR_RATIO));
  return {
    inner,
    left: Math.round((safe - inner) / 2),
    top: Math.round(safe * EMBLEM_AVATAR_CENTER_Y_RATIO - inner / 2),
  };
}
