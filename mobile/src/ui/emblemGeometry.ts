/**
 * Geometria compartilhada dos avatares: vão vazado dos emblemas de elo
 * (`assets/emblemas/*.webp`) e ícone padrão de pessoa do avatar sem foto.
 *
 * Os WebPs têm 1024×1024 e um vão transparente quase circular, um pouco mais
 * largo que alto, com o centro abaixo do meio da caixa (coroa/placa/troféu no
 * topo). O diâmetro útil de cada arte foi medido no canal alfa (alpha <= 16
 * como transparente): os cinco elos fechados têm vão de 404,5 a 412,5 px e
 * `em-colocacao`, aberto no topo, tem 448,9 px. Cada elo usa o círculo inscrito
 * no próprio vão com uma pequena folga para não encostar na moldura.
 */
export type EmblemAvatarGeometry = {
  /** Diâmetro do círculo do avatar dividido pelo lado da arte (1 = caixa). */
  ratio: number;
  /** Centro vertical do vão dividido pela altura da arte. */
  centerY: number;
};

/** Medidas por elo (arte 1024×1024), ~6 px de folga no diâmetro. */
export const EMBLEM_AVATAR_GEOMETRY: Record<string, EmblemAvatarGeometry> = {
  iniciado: { ratio: 0.395, centerY: 0.5229 },
  competidor: { ratio: 0.394, centerY: 0.5227 },
  campeao: { ratio: 0.397, centerY: 0.5217 },
  coroado: { ratio: 0.39, centerY: 0.5254 },
  lenda: { ratio: 0.389, centerY: 0.5256 },
  'em-colocacao': { ratio: 0.432, centerY: 0.5017 },
};

/**
 * Fallback para chamada sem elo/elo desconhecido: usa o menor vão (lenda),
 * que também cabe em `em-colocacao` sem cobrir a moldura.
 */
export const EMBLEM_AVATAR_RATIO = 0.389;
export const EMBLEM_AVATAR_CENTER_Y_RATIO = 0.5256;

export type EmblemAvatarLayout = {
  /** Lado do círculo do avatar em px. */
  inner: number;
  /** Distância do topo da caixa até o topo do círculo do avatar. */
  left: number;
  top: number;
};

/**
 * Retângulo (quadrado) onde o avatar deve ser desenhado dentro do emblema de
 * tamanho `size`. Com `emblemKey`, usa o vão medido do elo; sem ele, o fallback
 * conservador. `left`/`top` ficam fracionários para o centro cair exatamente
 * no eixo do vão (arredondar deslocava o círculo em meio pixel).
 */
export function emblemAvatarLayout(size: number, emblemKey?: string | null): EmblemAvatarLayout {
  const safe = Number.isFinite(size) && size > 0 ? size : 36;
  const geometry = emblemKey ? EMBLEM_AVATAR_GEOMETRY[emblemKey] : undefined;
  const ratio = typeof geometry?.ratio === 'number' ? geometry.ratio : EMBLEM_AVATAR_RATIO;
  const centerY =
    typeof geometry?.centerY === 'number' ? geometry.centerY : EMBLEM_AVATAR_CENTER_Y_RATIO;
  // Piso: em tamanhos pequenos o arredondamento para cima faria o círculo
  // encostar na moldura (ex.: 5 px em 12 ocupam 0,42 da caixa).
  const inner = Math.max(1, Math.floor(safe * ratio));
  return {
    inner,
    left: (safe - inner) / 2,
    top: safe * centerY - inner / 2,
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
