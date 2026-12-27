/**
 * Geometria do spotlight (pura, sem React Native).
 *
 * O overlay mede a si mesmo e cada âncora em coordenadas de janela; aqui as
 * âncoras viram coordenadas locais do overlay e o furo é recortado para a área
 * útil (acima da tab bar). Alvo fora da janela/área ou sem tamanho = sem furo.
 */
export type TutorialRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type TutorialHole = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * A âncora está inteira dentro da área útil (janela e acima da tab bar)?
 * Quando não está, o tutorial tenta rolar a tela antes de animar o furo.
 */
export function tutorialAnchorInUsableArea(
  overlay: TutorialRect,
  anchor: TutorialRect,
  usableHeight: number,
): boolean {
  if (overlay.width <= 0 || overlay.height <= 0 || usableHeight <= 0) {
    return false;
  }
  if (anchor.width <= 0 || anchor.height <= 0) {
    return false;
  }
  return (
    anchor.x >= overlay.x &&
    anchor.x + anchor.width <= overlay.x + overlay.width &&
    anchor.y >= overlay.y &&
    anchor.y + anchor.height <= overlay.y + usableHeight
  );
}

/**
 * Deslocamento vertical de rolagem para trazer a âncora ao centro da área útil.
 * `null` quando ela já está visível, quando o corte é horizontal (rolagem
 * vertical não resolve) ou quando não há geometria válida.
 */
export function tutorialAnchorScrollDelta(
  overlay: TutorialRect,
  anchor: TutorialRect,
  usableHeight: number,
): number | null {
  if (overlay.width <= 0 || overlay.height <= 0 || usableHeight <= 0) {
    return null;
  }
  if (anchor.width <= 0 || anchor.height <= 0) {
    return null;
  }
  const visibleHorizontally =
    anchor.x + anchor.width > overlay.x && anchor.x < overlay.x + overlay.width;
  if (!visibleHorizontally) {
    return null;
  }
  if (tutorialAnchorInUsableArea(overlay, anchor, usableHeight)) {
    return null;
  }
  const desiredCenter = overlay.y + usableHeight / 2;
  const anchorCenter = anchor.y + anchor.height / 2;
  const delta = anchorCenter - desiredCenter;
  if (!Number.isFinite(delta) || Math.abs(delta) < 1) {
    return null;
  }
  return delta;
}

export type TutorialCardPlacement = 'above' | 'below' | 'dock';

export type TutorialCardLayout = {
  /** Topo do cartão em coordenadas locais do overlay. */
  top: number;
  /** Lado do cartão em relação ao alvo; `dock` = sem alvo, apoiado no rodapé. */
  placement: TutorialCardPlacement;
  /** Furo visível depois de evitar que o cartão cubra o alvo. */
  visibleHole: TutorialHole | null;
  /** Centro horizontal da seta, relativo à borda esquerda do cartão. */
  arrowX: number | null;
};

/**
 * Posição do coach-mark compacto: acima ou abaixo do alvo, com o lado de maior
 * espaço quando os dois cabem. Se o cartão invadir o alvo, o furo visível é
 * encolhido para o lado oposto; sem recorte mínimo, o destaque some.
 */
export function tutorialCardLayout(input: {
  hole: TutorialHole | null;
  cardHeight: number;
  cardWidth: number;
  cardLeft: number;
  overlayHeight: number;
  safeBottom: number;
  edge?: number;
  gap?: number;
  minHole?: number;
  arrowInset?: number;
}): TutorialCardLayout {
  const edge = input.edge ?? 20;
  const gap = input.gap ?? 10;
  const minHole = input.minHole ?? 24;
  const arrowInset = input.arrowInset ?? 22;
  const availableBottom = Math.max(0, input.overlayHeight - input.safeBottom);
  const maxTop = Math.max(edge, availableBottom - edge - input.cardHeight);
  const dockTop = maxTop;
  const { hole, cardHeight, cardWidth, cardLeft } = input;

  if (!hole || cardHeight <= 0) {
    return { top: dockTop, placement: 'dock', visibleHole: hole, arrowX: null };
  }

  const spaceAbove = Math.max(0, hole.top - gap - edge);
  const spaceBelow = Math.max(0, availableBottom - edge - gap - hole.bottom);
  const fitsAbove = spaceAbove >= cardHeight;
  const fitsBelow = spaceBelow >= cardHeight;
  const placeAbove = fitsAbove && (!fitsBelow || spaceAbove >= spaceBelow);
  const top = placeAbove
    ? clamp(hole.top - gap - cardHeight, edge, maxTop)
    : clamp(hole.bottom + gap, edge, maxTop);

  let visibleHole: TutorialHole | null = hole;
  if (placeAbove) {
    const cardBottom = top + cardHeight;
    if (cardBottom + gap >= hole.top) {
      visibleHole = { ...hole, top: Math.max(hole.top, cardBottom + gap) };
    }
  } else {
    const cardTop = top;
    if (cardTop - gap <= hole.bottom) {
      visibleHole = { ...hole, bottom: Math.min(hole.bottom, cardTop - gap) };
    }
  }
  if (visibleHole && visibleHole.bottom - visibleHole.top < minHole) {
    visibleHole = null;
  }

  const placement: TutorialCardPlacement = visibleHole ? (placeAbove ? 'above' : 'below') : 'dock';
  let arrowX: number | null = null;
  if (visibleHole && cardWidth > 0) {
    const centerX = (visibleHole.left + visibleHole.right) / 2 - cardLeft;
    arrowX =
      cardWidth <= arrowInset * 2
        ? cardWidth / 2
        : clamp(centerX, arrowInset, cardWidth - arrowInset);
  }
  return { top, placement, visibleHole, arrowX };
}

/** Alvo baixo (botão, chip, tab, ícone) ganha raio de pill/círculo. */
export const TUTORIAL_HOLE_PILL_MAX_HEIGHT = 64;
/** Cards e blocos altos usam o raio dos cards do app. */
export const TUTORIAL_HOLE_CARD_RADIUS = 16;

/**
 * Raio do buraco arredondado: metade da altura para alvos em forma de pill
 * (botões, segmentos, ícones) e o raio de card para blocos altos, sempre
 * limitado à metade do menor lado para não deformar furos estreitos.
 */
export function tutorialHoleRadius(hole: TutorialHole): number {
  const width = Math.max(0, hole.right - hole.left);
  const height = Math.max(0, hole.bottom - hole.top);
  const radius = height <= TUTORIAL_HOLE_PILL_MAX_HEIGHT ? height / 2 : TUTORIAL_HOLE_CARD_RADIUS;
  return clamp(radius, 0, Math.min(width, height) / 2);
}

function pathNumber(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/**
 * Caminho SVG estático (regra `evenodd`) do escurecimento: o retângulo da tela
 * menos o buraco arredondado do alvo. Não depende de React Native nem anima
 * geometria — é recalculado só quando o furo muda.
 */
export function tutorialHolePath(
  hole: TutorialHole,
  overlayWidth: number,
  overlayHeight: number,
  radius: number,
): string {
  const width = Math.max(0, overlayWidth);
  const height = Math.max(0, overlayHeight);
  const screen = `M0 0 H${pathNumber(width)} V${pathNumber(height)} H0 Z`;
  const left = clamp(hole.left, 0, width);
  const right = clamp(hole.right, 0, width);
  const top = clamp(hole.top, 0, height);
  const bottom = clamp(hole.bottom, 0, height);
  const holeWidth = Math.max(0, right - left);
  const holeHeight = Math.max(0, bottom - top);
  if (holeWidth <= 0 || holeHeight <= 0) {
    return screen;
  }
  const r = clamp(radius, 0, Math.min(holeWidth, holeHeight) / 2);
  if (r <= 0) {
    return `${screen} M${pathNumber(left)} ${pathNumber(top)} H${pathNumber(right)} V${pathNumber(
      bottom,
    )} H${pathNumber(left)} Z`;
  }
  const n = pathNumber;
  const holePath = [
    `M${n(left + r)} ${n(top)}`,
    `H${n(right - r)}`,
    `A${n(r)} ${n(r)} 0 0 1 ${n(right)} ${n(top + r)}`,
    `V${n(bottom - r)}`,
    `A${n(r)} ${n(r)} 0 0 1 ${n(right - r)} ${n(bottom)}`,
    `H${n(left + r)}`,
    `A${n(r)} ${n(r)} 0 0 1 ${n(left)} ${n(bottom - r)}`,
    `V${n(top + r)}`,
    `A${n(r)} ${n(r)} 0 0 1 ${n(left + r)} ${n(top)}`,
    'Z',
  ].join(' ');
  return `${screen} ${holePath}`;
}

export function tutorialHoleRect(
  overlay: TutorialRect,
  anchor: TutorialRect,
  usableHeight: number,
  pad = 6,
): TutorialHole | null {
  if (overlay.width <= 0 || overlay.height <= 0 || usableHeight <= 0) {
    return null;
  }
  if (anchor.width <= 0 || anchor.height <= 0) {
    return null;
  }

  const left = anchor.x - overlay.x;
  const top = anchor.y - overlay.y;
  const right = left + anchor.width;
  const bottom = top + anchor.height;

  // Precisa aparecer na janela e na área útil (acima da tab bar).
  if (right <= 0 || left >= overlay.width || bottom <= 0 || top >= usableHeight) {
    return null;
  }

  const gap = Math.max(0, pad);
  const hole = {
    left: clamp(left - gap, 0, overlay.width),
    top: clamp(top - gap, 0, usableHeight),
    right: clamp(right + gap, 0, overlay.width),
    bottom: clamp(bottom + gap, 0, usableHeight),
  };
  if (hole.right - hole.left < 1 || hole.bottom - hole.top < 1) {
    return null;
  }
  return hole;
}
