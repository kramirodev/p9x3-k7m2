/**
 * Regras puras da sessão de compartilhar o cartão do perfil: dimensões de
 * captura, URI de arquivo, tamanho da prévia e textos de status. O componente
 * só executa efeitos nativos; o teste em Node cobre o cálculo e as mensagens.
 */

/** Saída fixa do feed: 1080×1350 (4:5). */
export const SHARE_IMAGE_WIDTH = 1080;
export const SHARE_IMAGE_HEIGHT = 1350;

/** Story vertical: 1080×1920 (9:16), com as áreas seguras do Instagram. */
export const STORY_IMAGE_WIDTH = 1080;
export const STORY_IMAGE_HEIGHT = 1920;
export const STORY_LAYOUT_WIDTH = 360;
export const STORY_LAYOUT_HEIGHT = 640;

/** Largura máxima da prévia do cartão dentro do sheet. */
export const SHARE_PREVIEW_MAX_WIDTH = 220;
export const SHARE_PREVIEW_MIN_WIDTH = 150;

export type CardShareStatusKind = 'info' | 'success' | 'error';
export type CardShareStatus = { text: string; kind: CardShareStatusKind };

export const CARD_SHARE_MESSAGES = {
  previewNotReady: 'A prévia ainda não está pronta. Feche e abra de novo.',
  generating: 'Gerando imagem…',
  captureFailed: 'Não foi possível gerar a imagem. Tente de novo.',
  sharingUnavailable: 'Compartilhar não está disponível neste aparelho.',
  shareFailed: 'Não foi possível abrir o compartilhamento.',
  saved: 'Imagem salva na galeria.',
  savePermissionDenied:
    'Permissão para salvar na galeria negada. Use Feed 4:5 para compartilhar ou salvar.',
  saveUnavailable: 'Salvar na galeria não está disponível neste aparelho.',
  saveFailed: 'Não foi possível salvar na galeria. Tente de novo.',
} as const;

/**
 * `react-native-view-shot` devolve caminho ou `file://`; o `expo-sharing` e o
 * `expo-media-library` esperam uma URI `file://` completa.
 */
export function capturedFileUri(uri: string): string {
  const clean = uri.trim();
  return clean.startsWith('file://') ? clean : `file://${clean}`;
}

/**
 * Dimensões passadas ao `captureRef`. No Android são pixels físicos; no iOS
 * o renderer multiplica pontos pela escala da tela, então dividimos pelo
 * `PixelRatio` para o PNG sair no tamanho final pedido.
 */
export function captureOutputSize(
  widthPx: number,
  heightPx: number,
  pixelRatio: number,
  platform: string,
): { width: number; height: number } {
  const safeWidth = Number.isFinite(widthPx) && widthPx > 0 ? widthPx : SHARE_IMAGE_WIDTH;
  const safeHeight = Number.isFinite(heightPx) && heightPx > 0 ? heightPx : SHARE_IMAGE_HEIGHT;
  if (platform === 'ios') {
    const ratio = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
    return {
      width: Math.max(1, Math.round(safeWidth / ratio)),
      height: Math.max(1, Math.round(safeHeight / ratio)),
    };
  }
  return { width: Math.round(safeWidth), height: Math.round(safeHeight) };
}

/**
 * Prévia do cartão 4:5: cabe na largura útil do sheet (gutter 20 de cada
 * lado) e encolhe em telas baixas para a prévia, o título e as ações caberem
 * sem rolagem escondida. O sheet ocupa até 92% da altura da janela.
 */
export function sharePreviewWidth(input: { windowWidth: number; windowHeight: number }): number {
  const width = Number.isFinite(input.windowWidth) ? input.windowWidth : 360;
  const height = Number.isFinite(input.windowHeight) ? input.windowHeight : 756;
  const horizontal = Math.max(
    SHARE_PREVIEW_MIN_WIDTH,
    Math.min(SHARE_PREVIEW_MAX_WIDTH, width - 40),
  );
  const maxSheetHeight = Math.max(240, Math.round(height * 0.92));
  // Altura aproximada de cabeçalho + rodapé do sheet; o restante vira prévia.
  const nonPreviewHeight = height < 640 ? 280 : 250;
  const heightFit = Math.max(
    SHARE_PREVIEW_MIN_WIDTH,
    Math.floor(((maxSheetHeight - nonPreviewHeight) * 5) / 4),
  );
  return Math.max(SHARE_PREVIEW_MIN_WIDTH, Math.min(horizontal, heightFit));
}

function errorText(error: unknown): string {
  if (typeof error === 'string') {
    return error;
  }
  if (error && typeof error === 'object') {
    const record = error as { code?: unknown; message?: unknown };
    return `${typeof record.code === 'string' ? record.code : ''} ${
      typeof record.message === 'string' ? record.message : ''
    }`;
  }
  return '';
}

/** Traduz a falha de salvar na galeria em mensagem clara, sem código cru. */
export function cardShareSaveErrorStatus(error: unknown): CardShareStatus {
  const text = errorText(error).toLowerCase();
  if (
    text.includes('permission') ||
    text.includes('e_no_permissions') ||
    text.includes('write_external_storage')
  ) {
    return { text: CARD_SHARE_MESSAGES.savePermissionDenied, kind: 'error' };
  }
  if (
    text.includes('unavailable') ||
    text.includes('not available') ||
    text.includes('native module')
  ) {
    return { text: CARD_SHARE_MESSAGES.saveUnavailable, kind: 'error' };
  }
  return { text: CARD_SHARE_MESSAGES.saveFailed, kind: 'error' };
}

/** Rótulos e estado dos botões da sessão de compartilhar. */
export function cardShareActionState(input: { busy: 'story' | 'feed' | 'save' | null }): {
  disabled: boolean;
  saveBusy: boolean;
  feedBusy: boolean;
  storyBusy: boolean;
  storyLabel: string;
} {
  const busy = input.busy;
  return {
    disabled: busy !== null,
    saveBusy: busy === 'save',
    feedBusy: busy === 'feed',
    storyBusy: busy === 'story',
    storyLabel: busy === 'story' ? 'Gerando story…' : 'Story 9:16',
  };
}
