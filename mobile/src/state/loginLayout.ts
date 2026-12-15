/**
 * Layout responsivo da tela de boas-vindas/login (Welcome).
 *
 * Módulo puro (sem React Native): recebe o tamanho da janela e os insets da
 * safe area e devolve todas as medidas usadas pelo componente, para que o
 * posicionamento do wordmark, do recorte da arte, do scrim e do bloco de CTA
 * possam ser verificados em testes Node (360x640, moto g7 play 360x756, S8
 * 360x740, 360x800+ e insets variados).
 *
 * Regras:
 * - o Shell (`App.tsx`) já aplica `paddingTop: insets.top` no container raiz.
 *   O Welcome começa abaixo dessa faixa: a altura útil local é
 *   `height - insets.top` e o wordmark fica em `top = 8` local (inset aplicado
 *   uma única vez), alinhado ao gutter 20 dos textos/botões;
 * - o wordmark é "JOGA." (ponto vermelho como período, na linha de base);
 * - a arte sobe um pouco em relação ao original (6% a 10%) sem cortar as
 *   letras grandes JOGA (o topo da arte é majoritariamente faixa escura);
 * - o scrim começa abaixo do topo do título (alpha 0, na altura do título real
 *   do print), faz uma rampa em S de 48–72 px sobre o título/subtítulo e
 *   chega a preto sólido (alpha 1) antes dos botões, permanecendo opaco até a
 *   base; acima do início do scrim a arte permanece sem véu;
 * - a tipografia/espaçamentos encolhem um pouco apenas em alturas úteis
 *   pequenas; em telas maiores permanecem os valores originais.
 */

/** Proporção altura/largura do recorte editorial (mesma da arte auth.webp). */
export const WELCOME_ART_RATIO = 1376 / 768;

/** Gutter lateral único do Welcome (mesmo `space.screenX` do restante do app). */
export const WELCOME_GUTTER = 20;

/** Folga entre o topo útil (já abaixo da status bar via Shell) e o wordmark. */
export const WELCOME_LOGO_TOP_GAP = 8;

/** Folga mínima entre a base do wordmark e o topo do bloco de conteúdo. */
export const WELCOME_LOGO_CONTENT_GAP = 16;

/** Wordmark oficial da tela: JOGA seguido de ponto final vermelho. */
export const WELCOME_WORDMARK_BASE = 'JOGA';
export const WELCOME_WORDMARK_PERIOD = '.';
export const WELCOME_WORDMARK = `${WELCOME_WORDMARK_BASE}${WELCOME_WORDMARK_PERIOD}`;

/** Respiro mínimo quando o inset inferior não é informado (fallback legado). */
const FALLBACK_BOTTOM_INSET = 24;

/**
 * Posição e comprimento do fade do scrim, ambos proporcionais à altura útil:
 * - o fade começa `startBelow` px ABAIXO de `content.top` (que no proxy fica
 *   ~25 px acima do título real do print): ~24 px no S8 → início em ~399 local
 *   (~57% físico), na altura do título real; ~25 px no moto, ~21 px em 360x640;
 * - dura `fadePx` px (~59 px no S8 → alpha 1 em ~458 local / ~65% físico, na
 *   altura do subtítulo/pré-botão), chegando a preto sólido antes dos botões e
 *   da borda inferior da arte.
 */
export const WELCOME_SCRIM_START_FRACTION = 0.035;
export const WELCOME_SCRIM_START_MIN = 16;
export const WELCOME_SCRIM_START_MAX = 32;
export const WELCOME_SCRIM_FADE_FRACTION = 0.085;
export const WELCOME_SCRIM_FADE_MIN = 48;
export const WELCOME_SCRIM_FADE_MAX = 72;

export type WelcomeScrimStop = {
  offset: number;
  opacity: number;
};

/**
 * Forma normalizada da rampa (t = 0 no início do fade → t = 1 no fim do fade):
 * curva em S suave, sem degrau. O alpha sobe devagar no início, acelera no
 * miolo e fecha em 1.0 exato no fim do fade (na altura do subtítulo/pré-botão);
 * daí até a base fica preto sólido (alpha 1.0). Em cada layout os offsets são
 * multiplicados por `fadeOffset` (fadePx dividido pela altura do scrim), então
 * o fade ocupa sempre exatamente os 48–72 px entre `scrim.top` e `opaqueY`.
 */
export const WELCOME_SCRIM_FADE_SHAPE: readonly WelcomeScrimStop[] = [
  { offset: 0, opacity: 0 },
  { offset: 0.15, opacity: 0.08 },
  { offset: 0.375, opacity: 0.3 },
  { offset: 0.6, opacity: 0.6 },
  { offset: 0.775, opacity: 0.85 },
  { offset: 0.9, opacity: 0.97 },
  { offset: 1, opacity: 1 },
];

/** Escala a curva em S para a zona de fade real e completa o resto com preto. */
function buildScrimStops(fadeOffset: number): WelcomeScrimStop[] {
  const stops = WELCOME_SCRIM_FADE_SHAPE.map((stop) => ({
    offset: stop.offset * fadeOffset,
    opacity: stop.opacity,
  }));
  if (fadeOffset < 1) {
    stops.push({ offset: 1, opacity: 1 });
  }
  return stops;
}

export type WelcomeInsets = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

export type WelcomeLayoutInput = {
  /** Largura da janela (`useWindowDimensions`). */
  width: number;
  /** Altura da janela (`useWindowDimensions`), incluindo a faixa da status bar. */
  height: number;
  /** Insets da safe area da janela inteira (`useSafeAreaInsets`). */
  insets: WelcomeInsets;
  /** true quando os dois botões de cadastro (e-mail + telefone) aparecem. */
  secondaryButton?: boolean;
};

export type WelcomeLayout = {
  width: number;
  /** Altura do container local do Welcome (janela menos o paddingTop do Shell). */
  height: number;
  windowHeight: number;
  usableHeight: number;
  compact: number;
  artRise: number;
  gutter: number;
  contentWidth: number;
  logo: {
    /** Posição local ao container do Welcome (o Shell já aplicou insets.top). */
    left: number;
    top: number;
    /** Posição física a partir do topo da tela (insets.top + top). */
    screenTop: number;
    fontSize: number;
    lineHeight: number;
    letterSpacing: number;
    bottom: number;
  };
  art: {
    left: number;
    top: number;
    width: number;
    height: number;
    shiftUp: number;
    shiftFraction: number;
    /** Fração do topo da arte escondida acima do container (0 = nada cortado). */
    topCropFraction: number;
  };
  artBottom: number;
  scrim: {
    top: number;
    height: number;
    /** Distância (px) de `content.top` até o início do fade (para baixo). */
    startBelow: number;
    /** Comprimento da zona de fade em px (scrim.top → opaqueY). */
    fadePx: number;
    /** Fração da altura do scrim ocupada pelo fade (fadePx / height). */
    fadeOffset: number;
    stops: readonly WelcomeScrimStop[];
    opaqueOffset: number;
    /** Y local em que o scrim já está 100% opaco (scrim.top + fadePx). */
    opaqueY: number;
  };
  content: {
    paddingTop: number;
    paddingBottom: number;
    paddingLeft: number;
    paddingRight: number;
    top: number;
    bottom: number;
    height: number;
    gap: number;
    titleGap: number;
    buttonGap: number;
    title: { fontSize: number; lineHeight: number; letterSpacing: number };
    subtitle: { fontSize: number; lineHeight: number };
    buttons: {
      primaryHeight: number;
      secondaryHeight: number;
      gap: number;
      fontSize: number;
      lineHeight: number;
    };
    terms: { fontSize: number; lineHeight: number };
    loginLink: { fontSize: number; lineHeight: number; paddingVertical: number };
    passkeyLink: { fontSize: number; lineHeight: number; paddingVertical: number };
    linksGap: number;
    secondaryButton: boolean;
  };
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

function round(value: number): number {
  return Math.round(value);
}

/** Interpolação linear (mesma curva dos stops) para consultar o alpha do scrim. */
export function welcomeScrimOpacityAt(layout: WelcomeLayout, y: number): number {
  const { top, height, stops } = layout.scrim;
  if (height <= 0) {
    return 1;
  }
  const fraction = clamp((y - top) / height, 0, 1);
  for (let index = 1; index < stops.length; index += 1) {
    const previous = stops[index - 1];
    const current = stops[index];
    if (fraction <= current.offset) {
      const span = current.offset - previous.offset;
      const local = span <= 0 ? 1 : (fraction - previous.offset) / span;
      return lerp(previous.opacity, current.opacity, clamp(local, 0, 1));
    }
  }
  return stops[stops.length - 1].opacity;
}

export function welcomeLayout({
  width,
  height,
  insets,
  secondaryButton = true,
}: WelcomeLayoutInput): WelcomeLayout {
  const safeWidth = Math.max(0, width);
  const windowHeight = Math.max(0, height);
  const insetTop = Math.max(0, insets.top);
  const insetLeft = Math.max(0, insets.left);
  const insetRight = Math.max(0, insets.right);
  const insetBottom = insets.bottom > 0 ? insets.bottom : FALLBACK_BOTTOM_INSET;

  // O Shell aplica paddingTop: insets.top no container raiz; o Welcome já
  // começa abaixo da status bar e não deve somar insets.top de novo.
  const safeHeight = Math.max(0, windowHeight - insetTop);
  const usableHeight = Math.max(0, safeHeight - insetBottom);

  const gutter = WELCOME_GUTTER;
  const contentWidth = Math.max(0, safeWidth - insetLeft - insetRight - gutter * 2);

  // Tipografia: compacta em alturas úteis <= 600, original a partir de 700.
  const compact = clamp((usableHeight - 600) / 100, 0, 1);
  // Arte: sobe um pouco mais que o original (10% em telas pequenas, 6% em
  // grandes), sem cortar as letras grandes JOGA (que começam a ~15% do topo).
  const artRise = clamp((usableHeight - 600) / 160, 0, 1);
  const artShiftFraction = lerp(0.1, 0.06, artRise);

  const logoTracking = 0.8;
  const logo = {
    left: insetLeft + gutter,
    top: WELCOME_LOGO_TOP_GAP,
    screenTop: insetTop + WELCOME_LOGO_TOP_GAP,
    fontSize: 30,
    lineHeight: 32,
    letterSpacing: logoTracking,
    bottom: WELCOME_LOGO_TOP_GAP + 32,
  };

  const artRatio = WELCOME_ART_RATIO;
  const artWidth = Math.max(safeWidth, safeHeight / artRatio);
  const artHeight = artWidth * artRatio;
  const artShiftUp = round(artHeight * artShiftFraction);
  const artTop = (safeHeight - artHeight) / 2 - artShiftUp;
  const art = {
    left: (safeWidth - artWidth) / 2,
    top: artTop,
    width: artWidth,
    height: artHeight,
    shiftUp: artShiftUp,
    shiftFraction: artShiftFraction,
    topCropFraction: clamp(-artTop / artHeight, 0, 1),
  };
  const artBottom = art.top + art.height;

  const blockGap = round(lerp(16, 20, compact));
  const titleGap = round(lerp(6, 8, compact));
  const buttonGap = round(lerp(10, 12, compact));
  const title = {
    fontSize: Math.round(lerp(40, 48, compact) * 10) / 10,
    lineHeight: Math.round(lerp(38, 44, compact) * 10) / 10,
    letterSpacing: Math.round(lerp(-0.6, -0.8, compact) * 100) / 100,
  };
  const subtitle = {
    fontSize: Math.round(lerp(14, 15, compact) * 10) / 10,
    lineHeight: Math.round(lerp(20, 22, compact) * 10) / 10,
  };
  const buttons = {
    primaryHeight: round(lerp(48, 52, compact)),
    secondaryHeight: round(lerp(46, 50, compact)),
    gap: buttonGap,
    fontSize: 15,
    lineHeight: 20,
  };
  const terms = {
    fontSize: Math.round(lerp(11.5, 12, compact) * 10) / 10,
    lineHeight: Math.round(lerp(17, 18, compact) * 10) / 10,
  };
  const loginLink = {
    fontSize: 13.5,
    lineHeight: 18,
    paddingVertical: round(lerp(4, 6, compact)),
  };
  const passkeyLink = {
    fontSize: 12,
    lineHeight: 16,
    paddingVertical: round(lerp(3, 4, compact)),
  };
  const linksGap = 4;

  // Estimativa de quebra por largura disponível (em 360 dp o título Anton
  // "CRIE SUA CONTA" cabe em 1 linha; em larguras menores quebra em 2).
  const titleWidthEstimate = title.fontSize * 6.48 + title.letterSpacing * 13;
  const titleLines = titleWidthEstimate <= contentWidth - 8 ? 1 : 2;
  const subtitleLines = Math.max(
    1,
    Math.ceil((subtitle.fontSize * 0.5 * 46) / Math.max(1, contentWidth)),
  );
  const termsLines = Math.max(
    1,
    Math.ceil((terms.fontSize * 0.5 * 75) / Math.max(1, contentWidth)),
  );
  const titleHeight = title.lineHeight * titleLines;
  const subtitleHeight = subtitle.lineHeight * subtitleLines;
  const buttonsHeight =
    buttons.primaryHeight + (secondaryButton ? buttons.gap + buttons.secondaryHeight : 0);
  const termsHeight = terms.lineHeight * termsLines;
  const linksHeight =
    loginLink.paddingVertical * 2 +
    loginLink.lineHeight +
    linksGap +
    passkeyLink.paddingVertical * 2 +
    passkeyLink.lineHeight;
  const heightEstimate =
    titleHeight +
    titleGap +
    subtitleHeight +
    blockGap +
    buttonsHeight +
    blockGap +
    termsHeight +
    blockGap +
    linksHeight;

  const paddingTop = logo.bottom + WELCOME_LOGO_CONTENT_GAP;
  const paddingBottom = insetBottom + round(lerp(14, 16, compact));
  const contentTop = safeHeight - paddingBottom - heightEstimate;

  // Scrim só na base: começa `startBelow` px abaixo de content.top (alpha 0,
  // na altura do título real), faz o fade em S sobre título/subtítulo e chega
  // a preto sólido (alpha 1) antes dos botões; daí para baixo permanece opaco.
  const startBelow = clamp(
    round(usableHeight * WELCOME_SCRIM_START_FRACTION),
    WELCOME_SCRIM_START_MIN,
    WELCOME_SCRIM_START_MAX,
  );
  const preferredFade = clamp(
    round(usableHeight * WELCOME_SCRIM_FADE_FRACTION),
    WELCOME_SCRIM_FADE_MIN,
    WELCOME_SCRIM_FADE_MAX,
  );
  const scrimTop = Math.min(contentTop + startBelow, Math.max(0, safeHeight - 1));
  const scrimHeight = Math.max(0, safeHeight - scrimTop);
  const fadePx = Math.min(preferredFade, scrimHeight);
  const fadeOffset = scrimHeight > 0 ? clamp(fadePx / scrimHeight, 0.001, 1) : 1;
  const scrim = {
    top: scrimTop,
    height: scrimHeight,
    startBelow: scrimTop - contentTop,
    fadePx,
    fadeOffset,
    stops: buildScrimStops(fadeOffset),
    opaqueOffset: fadeOffset,
    opaqueY: scrimTop + scrimHeight * fadeOffset,
  };

  return {
    width: safeWidth,
    height: safeHeight,
    windowHeight,
    usableHeight,
    compact,
    artRise,
    gutter,
    contentWidth,
    logo,
    art,
    artBottom,
    scrim,
    content: {
      paddingTop,
      paddingBottom,
      paddingLeft: insetLeft + gutter,
      paddingRight: insetRight + gutter,
      top: contentTop,
      bottom: safeHeight - paddingBottom,
      height: heightEstimate,
      gap: blockGap,
      titleGap,
      buttonGap,
      title,
      subtitle,
      buttons,
      terms,
      loginLink,
      passkeyLink,
      linksGap,
      secondaryButton,
    },
  };
}
