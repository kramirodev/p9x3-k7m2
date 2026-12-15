/**
 * Layout responsivo da tela de boas-vindas/login (Welcome).
 *
 * Módulo puro (sem React Native): recebe o tamanho da janela e os insets da
 * safe area e devolve todas as medidas usadas pelo componente, para que o
 * posicionamento do wordmark, do recorte da arte, do scrim e do bloco de CTA
 * possam ser verificados em testes Node (360x640, moto g7 play 360x756,
 * 360x800+ e insets variados).
 *
 * Regras:
 * - o wordmark JOGA fica no canto superior esquerdo útil (inset + gutter),
 *   alinhado ao mesmo gutter dos textos/botões;
 * - a arte sobe mais em telas pequenas e o scrim começa logo abaixo do
 *   wordmark, ficando opaco antes da borda inferior da arte e cobrindo o CTA;
 * - a tipografia/espaçamentos encolhem um pouco apenas em alturas úteis
 *   pequenas; em telas maiores permanecem os valores originais.
 */

/** Proporção altura/largura do recorte editorial (mesma da arte auth.webp). */
export const WELCOME_ART_RATIO = 1376 / 768;

/** Gutter lateral único do Welcome (mesmo `space.screenX` do restante do app). */
export const WELCOME_GUTTER = 20;

/** Folga entre o topo útil e o wordmark. */
export const WELCOME_LOGO_TOP_GAP = 8;

/** Folga mínima entre a base do wordmark e o topo do bloco de conteúdo. */
export const WELCOME_LOGO_CONTENT_GAP = 16;

/** Respiro mínimo quando o inset inferior não é informado (fallback legado). */
const FALLBACK_BOTTOM_INSET = 24;

export type WelcomeScrimStop = {
  offset: number;
  opacity: number;
};

/** Stops do gradiente do scrim (offset 0 = topo do scrim, 1 = base da tela). */
export const WELCOME_SCRIM_STOPS: readonly WelcomeScrimStop[] = [
  { offset: 0, opacity: 0 },
  { offset: 0.1, opacity: 0.5 },
  { offset: 0.2, opacity: 0.8 },
  { offset: 0.35, opacity: 0.92 },
  { offset: 0.5, opacity: 1 },
  { offset: 1, opacity: 1 },
] as const;

/** Onde, no gradiente, o scrim já está totalmente opaco (stop 0.5). */
export const WELCOME_SCRIM_OPAQUE_OFFSET = 0.5;

export type WelcomeInsets = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

export type WelcomeLayoutInput = {
  width: number;
  height: number;
  insets: WelcomeInsets;
  /** true quando os dois botões de cadastro (e-mail + telefone) aparecem. */
  secondaryButton?: boolean;
};

export type WelcomeLayout = {
  width: number;
  height: number;
  usableHeight: number;
  compact: number;
  artRise: number;
  gutter: number;
  contentWidth: number;
  logo: {
    left: number;
    top: number;
    fontSize: number;
    lineHeight: number;
    letterSpacing: number;
    dotSize: number;
    dotGap: number;
    bottom: number;
  };
  art: {
    left: number;
    top: number;
    width: number;
    height: number;
    shiftUp: number;
    shiftFraction: number;
  };
  artBottom: number;
  scrim: {
    top: number;
    height: number;
    stops: readonly WelcomeScrimStop[];
    opaqueOffset: number;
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
  const safeHeight = Math.max(0, height);
  const insetTop = Math.max(0, insets.top);
  const insetLeft = Math.max(0, insets.left);
  const insetRight = Math.max(0, insets.right);
  const insetBottom = insets.bottom > 0 ? insets.bottom : FALLBACK_BOTTOM_INSET;
  const usableHeight = Math.max(0, safeHeight - insetTop - insetBottom);

  const gutter = WELCOME_GUTTER;
  const contentWidth = Math.max(0, safeWidth - insetLeft - insetRight - gutter * 2);

  // Tipografia: compacta em alturas úteis <= 600, original a partir de 700.
  const compact = clamp((usableHeight - 600) / 100, 0, 1);
  // Arte: sobe mais em telas pequenas (19%) e menos em telas grandes (8%).
  const artRise = clamp((usableHeight - 640) / 120, 0, 1);
  const artShiftFraction = lerp(0.19, 0.08, artRise);

  const logoTracking = 0.8;
  const logo = {
    left: insetLeft + gutter,
    top: insetTop + WELCOME_LOGO_TOP_GAP,
    fontSize: 30,
    lineHeight: 32,
    letterSpacing: logoTracking,
    dotSize: 8,
    dotGap: 7,
    bottom: insetTop + WELCOME_LOGO_TOP_GAP + 32,
  };

  const artRatio = WELCOME_ART_RATIO;
  const artWidth = Math.max(safeWidth, safeHeight / artRatio);
  const artHeight = artWidth * artRatio;
  const artShiftUp = round(artHeight * artShiftFraction);
  const art = {
    left: (safeWidth - artWidth) / 2,
    top: (safeHeight - artHeight) / 2 - artShiftUp,
    width: artWidth,
    height: artHeight,
    shiftUp: artShiftUp,
    shiftFraction: artShiftFraction,
  };

  const scrimTop = Math.min(logoBottomForScrim(logo.bottom), Math.round(safeHeight * 0.4));
  const scrim = {
    top: scrimTop,
    height: Math.max(0, safeHeight - scrimTop),
    stops: WELCOME_SCRIM_STOPS,
    opaqueOffset: WELCOME_SCRIM_OPAQUE_OFFSET,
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

  // Estimativa conservadora (pior caso de quebra em 360 dp): título em 2
  // linhas, subtítulo em 2, termos em 3 e os dois links visíveis.
  const titleHeight = title.lineHeight * 2;
  const subtitleHeight = subtitle.lineHeight * 2;
  const buttonsHeight =
    buttons.primaryHeight + (secondaryButton ? buttons.gap + buttons.secondaryHeight : 0);
  const termsHeight = terms.lineHeight * 3;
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

  return {
    width: safeWidth,
    height: safeHeight,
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

function logoBottomForScrim(logoBottom: number): number {
  return round(logoBottom + 10);
}
