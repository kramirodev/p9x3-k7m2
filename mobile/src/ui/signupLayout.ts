/**
 * Medidas puras do bloco de consentimento do cadastro por e-mail. Módulo sem
 * React Native para ser verificado em Node.
 *
 * Regras:
 * - o gutter único do app é 20 dp (`space.screenX`); o aviso de privacidade,
 *   as caixas de aceite e os links de documentos começam e terminam nele;
 * - a caixa de aceite fica alinhada à borda esquerda do gutter e o rótulo
 *   começa na coluna de texto (caixa 22 + respiro 10);
 * - os links de documentos não têm padding horizontal (o texto não desloca
 *   para dentro/fora do gutter);
 * - as linhas de aceite têm altura pelo conteúdo + padding vertical, então o
 *   intervalo visual entre duas linhas é sempre o mesmo, mesmo quando o rótulo
 *   quebra em 2 ou 3 linhas; o alvo de toque mínimo é garantido por hitSlop;
 * - os links usam altura compacta com hitSlop vertical para continuar com alvo
 *   de toque confortável sem os 48–56 dp vazios de um botão de texto isolado.
 * - os dois modos (alvo padrão e alvo grande) mantêm os mesmos alinhamentos
 *   horizontais; só o padding/altura vertical muda.
 */

/** Gutter lateral único do app (espelha `space.screenX` em `theme.ts`). */
export const SIGNUP_GUTTER = 20;

export const SIGNUP_CONSENT = {
  gutter: SIGNUP_GUTTER,
  /** Respiro entre o aviso de privacidade, as caixas e os links. */
  blockGap: 12,
  /** Espaço entre uma linha de aceite e a seguinte. */
  checkGap: 4,
  check: {
    boxSize: 22,
    boxGap: 10,
    paddingY: 4,
    paddingYLarge: 6,
    hitSlopY: 8,
    /** Altura da linha de texto do rótulo (`Check`). */
    lineHeight: 20,
  },
  link: {
    minHeight: 32,
    minHeightLarge: 40,
    hitSlopY: 6,
    hitSlopYLarge: 4,
    paddingX: 0,
    /** Altura da linha de texto do link (`TextBtn`). */
    lineHeight: 18,
  },
  /** Alvo de toque mínimo recomendado (dp), somando altura + hitSlop. */
  minTarget: 44,
} as const;

export type SignupConsentMetrics = {
  gutter: number;
  contentWidth: number;
  notice: {
    left: number;
    right: number;
    width: number;
  };
  check: {
    boxLeft: number;
    labelLeft: number;
    boxSize: number;
    boxGap: number;
  };
  link: {
    textLeft: number;
    paddingX: number;
  };
};

function checkPaddingY(largeTargets: boolean): number {
  return largeTargets ? SIGNUP_CONSENT.check.paddingYLarge : SIGNUP_CONSENT.check.paddingY;
}

/** Altura da linha de aceite para `lineCount` linhas de rótulo. */
export function consentCheckRowHeight(lineCount: number, largeTargets = false): number {
  const lines = Math.max(1, lineCount);
  const content = Math.max(SIGNUP_CONSENT.check.boxSize, lines * SIGNUP_CONSENT.check.lineHeight);
  return content + checkPaddingY(largeTargets) * 2;
}

/** Alvo de toque efetivo da linha de aceite (altura + hitSlop vertical). */
export function consentCheckTargetHeight(lineCount: number, largeTargets = false): number {
  return consentCheckRowHeight(lineCount, largeTargets) + SIGNUP_CONSENT.check.hitSlopY * 2;
}

/** Intervalo visual entre o texto de uma linha de aceite e o da seguinte. */
export function consentCheckVisualGap(largeTargets = false): number {
  return checkPaddingY(largeTargets) * 2 + SIGNUP_CONSENT.checkGap;
}

export function consentLinkHeight(largeTargets = false): number {
  return largeTargets ? SIGNUP_CONSENT.link.minHeightLarge : SIGNUP_CONSENT.link.minHeight;
}

export function consentLinkHitSlopY(largeTargets = false): number {
  return largeTargets ? SIGNUP_CONSENT.link.hitSlopYLarge : SIGNUP_CONSENT.link.hitSlopY;
}

/** Alvo de toque efetivo do link de documento (altura + hitSlop vertical). */
export function consentLinkTargetHeight(largeTargets = false): number {
  return consentLinkHeight(largeTargets) + consentLinkHitSlopY(largeTargets) * 2;
}

/** Intervalo visual entre a linha de um link e a do link seguinte. */
export function consentLinkVisualGap(largeTargets = false): number {
  return consentLinkHeight(largeTargets) - SIGNUP_CONSENT.link.lineHeight;
}

/**
 * Borda esquerda/direita de cada bloco dentro da tela. A largura útil é a
 * mesma para o aviso, os aceites e os links: `screenWidth - 2 * gutter`.
 */
export function signupConsentMetrics(screenWidth: number): SignupConsentMetrics {
  const width = Math.max(0, screenWidth);
  const gutter = SIGNUP_GUTTER;
  const contentWidth = Math.max(0, width - gutter * 2);
  return {
    gutter,
    contentWidth,
    notice: {
      left: gutter,
      right: gutter,
      width: contentWidth,
    },
    check: {
      boxLeft: gutter,
      labelLeft: gutter + SIGNUP_CONSENT.check.boxSize + SIGNUP_CONSENT.check.boxGap,
      boxSize: SIGNUP_CONSENT.check.boxSize,
      boxGap: SIGNUP_CONSENT.check.boxGap,
    },
    link: {
      textLeft: gutter + SIGNUP_CONSENT.link.paddingX,
      paddingX: SIGNUP_CONSENT.link.paddingX,
    },
  };
}
