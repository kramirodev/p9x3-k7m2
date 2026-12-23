/**
 * Geometria compartilhada dos avatares: vão vazado dos emblemas de elo
 * (`assets/emblemas/*.webp`) e ícone padrão de pessoa do avatar sem foto.
 *
 * Os WebPs têm 1024×1024 e um vão transparente quase circular, um pouco mais
 * largo que alto, com o centro um pouco abaixo do meio da caixa (coroa/placa/
 * troféu no topo). O avatar agora é desenhado ATRÁS da arte do emblema: o
 * círculo do avatar é maior que o vão (`fill`) para a borda ficar sob a moldura
 * (tuck/overscan), sem faixa clara entre o vermelho e o emblema e sem vazar
 * para fora da silhueta externa. O `fill` de cada elo cobre todo o vão medido
 * no canal alfa (alpha <= 16 como transparente) e fica abaixo do limite em que
 * o círculo apareceria fora da silhueta; em `em-colocacao`, aberto no topo, o
 * disco sobe o máximo que não alcança os recortes transparentes das asas.
 */
export type EmblemAvatarGeometry = {
  /** Diâmetro do disco do avatar (com tuck sob a moldura) dividido pela arte. */
  fill: number;
  /** Centro horizontal do vão (e do disco) dividido pela largura da arte. */
  centerX: number;
  /** Centro vertical do vão (e do disco) dividido pela altura da arte. */
  centerY: number;
  /** Diâmetro visível do vermelho usado para dimensionar o ícone de pessoa. */
  iconDiameter: number;
  /** Centro vertical do vermelho visível onde o ícone fica centralizado. */
  iconCenterY: number;
};

/** Medidas por elo na arte 1024×1024 (vão real medido no alfa). */
export const EMBLEM_AVATAR_GEOMETRY: Record<string, EmblemAvatarGeometry> = {
  iniciado: {
    fill: 0.505,
    centerX: 0.4995,
    centerY: 0.5229,
    iconDiameter: 0.4004,
    iconCenterY: 0.5229,
  },
  competidor: {
    fill: 0.505,
    centerX: 0.4995,
    centerY: 0.5229,
    iconDiameter: 0.4004,
    iconCenterY: 0.5229,
  },
  campeao: {
    fill: 0.505,
    centerX: 0.4995,
    centerY: 0.522,
    iconDiameter: 0.4023,
    iconCenterY: 0.522,
  },
  coroado: {
    fill: 0.498,
    centerX: 0.4995,
    centerY: 0.5254,
    iconDiameter: 0.3955,
    iconCenterY: 0.5254,
  },
  lenda: {
    fill: 0.497,
    centerX: 0.4995,
    centerY: 0.5259,
    iconDiameter: 0.3945,
    iconCenterY: 0.5259,
  },
  'em-colocacao': {
    fill: 0.51,
    centerX: 0.4995,
    centerY: 0.5017,
    iconDiameter: 0.4453,
    iconCenterY: 0.4849,
  },
};

/**
 * Fallback para chamada sem elo/elo desconhecido: usa as medidas de `lenda`
 * (menor vão fechado), que também cobrem o vão de `em-colocacao` sem vazar.
 */
export const EMBLEM_AVATAR_RATIO = 0.497;
export const EMBLEM_AVATAR_CENTER_X_RATIO = 0.4995;
export const EMBLEM_AVATAR_CENTER_Y_RATIO = 0.5259;
export const EMBLEM_AVATAR_ICON_DIAMETER_RATIO = 0.3945;

const FALLBACK_EMBLEM_AVATAR: EmblemAvatarGeometry = {
  fill: EMBLEM_AVATAR_RATIO,
  centerX: EMBLEM_AVATAR_CENTER_X_RATIO,
  centerY: EMBLEM_AVATAR_CENTER_Y_RATIO,
  iconDiameter: EMBLEM_AVATAR_ICON_DIAMETER_RATIO,
  iconCenterY: EMBLEM_AVATAR_CENTER_Y_RATIO,
};

function safeAvatarSize(size: number): number {
  return Number.isFinite(size) && size > 0 ? size : 36;
}

function emblemGeometryFor(emblemKey?: string | null): EmblemAvatarGeometry {
  const geometry = emblemKey ? EMBLEM_AVATAR_GEOMETRY[emblemKey] : undefined;
  return geometry && typeof geometry.fill === 'number' ? geometry : FALLBACK_EMBLEM_AVATAR;
}

export type EmblemAvatarLayout = {
  /** Lado do círculo do avatar em px (fracionário para não abrir folga). */
  inner: number;
  /** Distância do topo da caixa até o topo do círculo do avatar. */
  left: number;
  top: number;
};

/**
 * Retângulo (quadrado) onde o avatar deve ser desenhado atrás do emblema de
 * tamanho `size`. O centro usa `centerX`/`centerY` medidos, sem arredondar:
 * `left/top` fracionários evitam o deslocamento de meio pixel do `round`.
 */
export function emblemAvatarLayout(size: number, emblemKey?: string | null): EmblemAvatarLayout {
  const safe = safeAvatarSize(size);
  const geometry = emblemGeometryFor(emblemKey);
  const inner = safe * geometry.fill;
  return {
    inner,
    left: safe * geometry.centerX - inner / 2,
    top: safe * geometry.centerY - inner / 2,
  };
}

export type EmblemAvatarIconLayout = {
  /** Lado da caixa do `Icon` (Svg) em px. */
  size: number;
  /** Distância do topo da caixa do emblema até a caixa do ícone. */
  left: number;
  top: number;
  /** Deslocamento vertical do desenho dentro do viewBox (negativo = sobe). */
  offsetY: number;
};

/**
 * Caixa e centro do ícone de pessoa dentro do emblema. O tamanho usa o
 * diâmetro visível do vermelho (`iconDiameter`), não o disco interno maior que
 * fica parcialmente sob a moldura, e o centro visual usa `iconCenterY` medido
 * no vermelho visível (em `em-colocacao`, o disco sobe no vão aberto).
 */
export function emblemAvatarIconLayout(
  size: number,
  emblemKey?: string | null,
): EmblemAvatarIconLayout {
  const safe = safeAvatarSize(size);
  const geometry = emblemGeometryFor(emblemKey);
  const icon = avatarPersonIconLayout(safe * geometry.iconDiameter);
  return {
    size: icon.size,
    left: safe * geometry.centerX - icon.size / 2,
    top: safe * geometry.iconCenterY - icon.size / 2,
    offsetY: icon.offsetY,
  };
}

/** Caixa do ícone `user` em `icon-data.ts`: viewBox 0 0 24 24. */
export const AVATAR_PERSON_VIEWBOX = 24;
/**
 * Extensão visível do traço `user` com strokeWidth 2 e pontas redondas:
 * cabeça (cx 12, cy 8, r 3.5) + ombros (`M4 21a8 8 0 0 1 16 0`). Em unidades
 * do viewBox ocupa x 3..21 (18) e y 3.5..22 (18,5), com centro visual em
 * (12, 12.75) — 0,75 unidade abaixo do centro da caixa do Svg.
 */
const AVATAR_PERSON_LINE_HEIGHT = 16.5;
const AVATAR_PERSON_GLYPH_CENTER_Y = 12.75;
/**
 * Altura visível alvo do ícone em relação ao diâmetro do disco vermelho.
 * 0,70 preenche o disco (faixa medida de 65% a 75% após arredondar a caixa)
 * sem encostar na borda.
 */
export const AVATAR_PERSON_GLYPH_RATIO = 0.7;

export type AvatarPersonIconLayout = {
  /** Lado da caixa do `Icon` (Svg) em px. */
  size: number;
  /** Deslocamento vertical em px para centralizar o desenho no disco (negativo = sobe). */
  offsetY: number;
};

/**
 * Calcula a caixa do ícone de pessoa a partir do diâmetro real do disco
 * vermelho (não do lado externo do avatar, que inclui a moldura) e o ajuste
 * vertical do desenho dentro do viewBox.
 */
export function avatarPersonIconLayout(discSize: number, strokeWidth = 2): AvatarPersonIconLayout {
  const disc = Number.isFinite(discSize) && discSize > 0 ? discSize : 1;
  const stroke = Number.isFinite(strokeWidth) && strokeWidth > 0 ? strokeWidth : 2;
  // O traço cresce para fora da linha central; a altura visível acompanha o stroke.
  const glyphHeight = AVATAR_PERSON_LINE_HEIGHT + stroke;
  const ideal = Math.round(
    (AVATAR_PERSON_GLYPH_RATIO * disc * AVATAR_PERSON_VIEWBOX) / glyphHeight,
  );
  // Nunca passa de 75% do disco, mesmo em discos muito pequenos.
  const maxSize = Math.max(1, Math.floor((0.75 * disc * AVATAR_PERSON_VIEWBOX) / glyphHeight));
  const size = Math.max(1, Math.min(ideal, maxSize));
  const offsetY = -(
    ((AVATAR_PERSON_GLYPH_CENTER_Y - AVATAR_PERSON_VIEWBOX / 2) / AVATAR_PERSON_VIEWBOX) *
    size
  );
  return { size, offsetY };
}
