/**
 * Geometria óptica das artes de insígnia (`assets/insignias/*.webp`).
 *
 * Todas as artes têm a mesma caixa 256×256, mas o desenho não ocupa a mesma
 * fração dela: `fundador` tem margem maior (altura útil 174/256) e
 * `o-honrado`/`trono` ocupam quase todo o quadro (203/256). Com o mesmo `size`
 * em px, o `o-honrado` parecia bem maior que os demais no perfil.
 *
 * As medidas abaixo são o bounding box dos pixels com alfa > 16 em cada WebP
 * 256×256. O fator de escala normaliza a altura visual para a altura da
 * maioria das artes (187/256), sem cortar nem distorcer: o quadrado que ocupa
 * espaço no layout continua sendo `size`, só o desenho interno cresce ou
 * diminui dentro dele.
 */
export const INSIGNIA_ART_KEYS = [
  'trono',
  'estandarte',
  'cacador-de-gigantes',
  'coringa',
  'palavra-dada',
  'fundador',
  'o-honrado',
] as const;

export type InsigniaArtKey = (typeof INSIGNIA_ART_KEYS)[number];

/** Altura visual medida de cada arte como fração da caixa de 256 px. */
export const INSIGNIA_VISUAL_HEIGHT: Record<InsigniaArtKey, number> = {
  trono: 203 / 256,
  estandarte: 187 / 256,
  'cacador-de-gigantes': 187 / 256,
  coringa: 187 / 256,
  'palavra-dada': 187 / 256,
  fundador: 174 / 256,
  'o-honrado': 203 / 256,
};

/** Altura visual alvo: a das quatro artes que já preenchem 187/256 da caixa. */
export const INSIGNIA_OPTICAL_TARGET_HEIGHT = 187 / 256;

/** Fator aplicado ao lado da imagem para igualar a altura visual. */
export const INSIGNIA_OPTICAL_SCALE: Record<InsigniaArtKey, number> = {
  trono: INSIGNIA_OPTICAL_TARGET_HEIGHT / INSIGNIA_VISUAL_HEIGHT.trono,
  estandarte: INSIGNIA_OPTICAL_TARGET_HEIGHT / INSIGNIA_VISUAL_HEIGHT.estandarte,
  'cacador-de-gigantes':
    INSIGNIA_OPTICAL_TARGET_HEIGHT / INSIGNIA_VISUAL_HEIGHT['cacador-de-gigantes'],
  coringa: INSIGNIA_OPTICAL_TARGET_HEIGHT / INSIGNIA_VISUAL_HEIGHT.coringa,
  'palavra-dada': INSIGNIA_OPTICAL_TARGET_HEIGHT / INSIGNIA_VISUAL_HEIGHT['palavra-dada'],
  fundador: INSIGNIA_OPTICAL_TARGET_HEIGHT / INSIGNIA_VISUAL_HEIGHT.fundador,
  'o-honrado': INSIGNIA_OPTICAL_TARGET_HEIGHT / INSIGNIA_VISUAL_HEIGHT['o-honrado'],
};

export function insigniaOpticalScale(key: string | null | undefined): number {
  if (key && key in INSIGNIA_OPTICAL_SCALE) {
    return INSIGNIA_OPTICAL_SCALE[key as InsigniaArtKey];
  }
  return 1;
}

export type InsigniaArtLayout = {
  /** Lado do quadrado reservado no layout (inalterado). */
  box: number;
  /** Lado desenhado da imagem, já ajustado pelo fator óptico. */
  art: number;
};

/**
 * Caixa fixa `size` com a imagem centralizada no lado ajustado. A arte
 * escalada continua dentro da caixa porque o ajuste máximo (~1,075) cabe na
 * margem transparente da arte.
 */
export function insigniaArtLayout(key: string | null | undefined, size: number): InsigniaArtLayout {
  const box = Number.isFinite(size) && size > 0 ? size : 24;
  const art = Math.max(1, Math.round(box * insigniaOpticalScale(key)));
  return { box, art };
}
