import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';
import { PixelRatio, Platform, View, useWindowDimensions } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { useTheme } from '../state/context';
import { BottomSheetFrame } from './BottomSheetFrame';
import {
  CARD_SHARE_MESSAGES,
  SHARE_IMAGE_HEIGHT,
  SHARE_IMAGE_WIDTH,
  STORY_IMAGE_HEIGHT,
  STORY_IMAGE_WIDTH,
  STORY_LAYOUT_HEIGHT,
  STORY_LAYOUT_WIDTH,
  cardShareActionState,
  cardShareSaveErrorStatus,
  captureOutputSize,
  capturedFileUri,
  sharePreviewWidth,
  type CardShareStatus,
} from './cardShareModel';
import { Btn, BtnRow } from './kit';
import { ProfileCard, type ProfileCardData } from './ProfileCard';
import { Text } from './text';
import { ThemeArt } from './themeArtView';
import { resolveCardSurface, resolveCardThemeAppearance } from './themes';

export {
  SHARE_IMAGE_HEIGHT,
  SHARE_IMAGE_WIDTH,
  STORY_IMAGE_HEIGHT,
  STORY_IMAGE_WIDTH,
  STORY_LAYOUT_HEIGHT,
  STORY_LAYOUT_WIDTH,
} from './cardShareModel';

type Busy = 'story' | 'feed' | 'save' | null;

const CAPTURE_TIMEOUT_MS = 20_000;
const WRITE = { save: 'save', feed: 'feed', story: 'story' } as const;

/**
 * Story card 9:16 montado no tema do jogador. O conteúdo fica entre 84px e
 * 500px (no desenho de 640px), longe dos ~250px do topo e ~420px do rodapé que
 * o Instagram cobre com a interface. O card padrão usa as cores do tema do
 * app, sem arte.
 */
export function StoryShareCard({ data }: { data: ProfileCardData }) {
  const { cardThemeId, palette: appPalette, dark: appDark } = useTheme();
  // O story usa o mesmo card confirmado do próprio jogador; o card interno
  // recebe o tema por prop para a captura sair coerente.
  const appearance = resolveCardThemeAppearance(cardThemeId, {
    palette: appPalette,
    dark: appDark,
  });
  const surface = resolveCardSurface(appearance);
  const art = appearance.art;
  return (
    <View
      style={{
        width: STORY_LAYOUT_WIDTH,
        height: STORY_LAYOUT_HEIGHT,
        backgroundColor: surface.background,
        overflow: 'hidden',
      }}
    >
      {art ? (
        <>
          <View
            pointerEvents="none"
            style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
          >
            <ThemeArt art={art} />
          </View>
          {surface.storyVeil ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: 0,
                right: 0,
                bottom: 0,
                left: 0,
                backgroundColor: surface.storyVeil.color,
                opacity: surface.storyVeil.opacity,
              }}
            />
          ) : null}
        </>
      ) : null}
      {/* Área segura do story: topo ~83px e rodapé ~500px no desenho 640.
          O card 4:5 fica em 36..324 × 96..456, longe das duas zonas. */}
      <View style={{ position: 'absolute', top: 96, left: 36 }}>
        <ProfileCard
          data={data}
          variant="shared"
          imageMode
          width={288}
          height={360}
          themeId={cardThemeId}
        />
      </View>
    </View>
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error('capture_timeout')), ms);
    }),
  ]).finally(() => {
    if (timer !== null) {
      clearTimeout(timer);
    }
  });
}

/**
 * Prévia do cartão e ações de compartilhar/salvar. A captura usa uma instância
 * fora da tela do MESMO `ProfileCard`, para a imagem sair em 1080×1350 sem
 * depender do espaço disponível no sheet. O story usa outro alvo 360×640,
 * ampliado para 1080×1920. "Salvar" grava na galeria via expo-media-library
 * (com permissão quando necessária); "Feed" e "Story" abrem o compartilhamento.
 */
export function CardShareSheet({
  visible,
  data,
  captureTarget,
  storyTarget,
  onClose,
}: {
  visible: boolean;
  data: ProfileCardData;
  captureTarget: RefObject<ComponentRef<typeof View> | null>;
  storyTarget: RefObject<ComponentRef<typeof View> | null>;
  onClose: () => void;
}) {
  const { palette, cardThemeId } = useTheme();
  const { width, height } = useWindowDimensions();
  const [busy, setBusy] = useState<Busy>(null);
  const [status, setStatus] = useState<CardShareStatus | null>(null);
  const visibleRef = useRef(visible);
  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);
  const previewWidth = sharePreviewWidth({ windowWidth: width, windowHeight: height });
  const actions = cardShareActionState({ busy });

  const close = () => {
    if (busy !== null) {
      return;
    }
    setStatus(null);
    onClose();
  };

  const captureImage = async (
    target: ComponentRef<typeof View> | null,
    widthPx: number,
    heightPx: number,
  ): Promise<string | null> => {
    if (!target) {
      setStatus({ text: CARD_SHARE_MESSAGES.previewNotReady, kind: 'error' });
      return null;
    }
    try {
      // Garante que o cartão oculto já passou pelo layout antes de capturar.
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      const size = captureOutputSize(widthPx, heightPx, PixelRatio.get(), Platform.OS);
      const uri = await withTimeout(
        captureRef(target, {
          format: 'png',
          quality: 1,
          result: 'tmpfile',
          width: size.width,
          height: size.height,
        }),
        CAPTURE_TIMEOUT_MS,
      );
      if (typeof uri !== 'string' || !uri.trim()) {
        throw new Error('empty_capture_uri');
      }
      return capturedFileUri(uri);
    } catch (error) {
      if (__DEV__) {
        console.warn('Falha ao capturar o cartão', error);
      }
      setStatus({ text: CARD_SHARE_MESSAGES.captureFailed, kind: 'error' });
      return null;
    }
  };

  const shareImage = async (mode: 'story' | 'feed') => {
    if (busy !== null) {
      return;
    }
    setBusy(mode);
    setStatus({ text: CARD_SHARE_MESSAGES.generating, kind: 'info' });
    try {
      const uri =
        mode === 'story'
          ? await captureImage(storyTarget.current, STORY_IMAGE_WIDTH, STORY_IMAGE_HEIGHT)
          : await captureImage(captureTarget.current, SHARE_IMAGE_WIDTH, SHARE_IMAGE_HEIGHT);
      if (!uri || !visibleRef.current) {
        return;
      }
      try {
        if (!(await Sharing.isAvailableAsync())) {
          if (visibleRef.current) {
            setStatus({ text: CARD_SHARE_MESSAGES.sharingUnavailable, kind: 'error' });
          }
          return;
        }
        // Cancelar o seletor do sistema resolve a promise sem erro; só uma
        // falha real cai no catch.
        await Sharing.shareAsync(uri, {
          mimeType: 'image/png',
          dialogTitle: mode === 'story' ? 'Compartilhar story 9:16' : 'Compartilhar cartão 4:5',
        });
        if (visibleRef.current) {
          setStatus(null);
        }
      } catch (error) {
        if (__DEV__) {
          console.warn('Falha ao compartilhar o cartão', error);
        }
        if (visibleRef.current) {
          setStatus({ text: CARD_SHARE_MESSAGES.shareFailed, kind: 'error' });
        }
      }
    } finally {
      setBusy(null);
    }
  };

  const saveImage = async () => {
    if (busy !== null) {
      return;
    }
    setBusy(WRITE.save);
    setStatus({ text: CARD_SHARE_MESSAGES.generating, kind: 'info' });
    try {
      const uri = await captureImage(captureTarget.current, SHARE_IMAGE_WIDTH, SHARE_IMAGE_HEIGHT);
      if (!uri || !visibleRef.current) {
        return;
      }
      try {
        // A API por namespace em `expo-media-library/legacy` é a disponível no
        // Expo Go SDK 58 (`ExpoMediaLibrary`); a API nova por classes exige
        // dev build com o módulo `ExpoMediaLibraryNext`. No Android 13+ o
        // MediaStore dispensa permissão de escrita.
        const needsPermission = Platform.OS !== 'android' || Number(Platform.Version) < 33;
        if (needsPermission) {
          const permission = await MediaLibrary.requestPermissionsAsync(true);
          if (!permission?.granted) {
            if (visibleRef.current) {
              setStatus({
                text: CARD_SHARE_MESSAGES.savePermissionDenied,
                kind: 'error',
              });
            }
            return;
          }
        }
        await MediaLibrary.saveToLibraryAsync(uri);
        if (visibleRef.current) {
          setStatus({ text: CARD_SHARE_MESSAGES.saved, kind: 'success' });
        }
      } catch (error) {
        if (__DEV__) {
          console.warn('Falha ao salvar o cartão na galeria', error);
        }
        if (visibleRef.current) {
          setStatus(cardShareSaveErrorStatus(error));
        }
      }
    } finally {
      setBusy(null);
    }
  };

  const statusColor =
    status?.kind === 'error'
      ? palette.danger
      : status?.kind === 'success'
        ? palette.green
        : palette.muted;

  return (
    <BottomSheetFrame
      visible={visible}
      onClose={close}
      title="Compartilhar cartão"
      subtitle="Story vertical para o Instagram ou cartão 4:5 para o feed."
      accessibilityLabel="Compartilhar cartão"
      showCloseButton
      paddingHorizontal={20}
      footerBottomExtra={4}
      footer={
        <View style={{ gap: 8 }}>
          {status ? (
            <Text
              accessibilityLiveRegion="polite"
              style={{
                fontSize: 12.5,
                lineHeight: 17,
                fontWeight: '700',
                textAlign: 'center',
                color: statusColor,
              }}
            >
              {status.text}
            </Text>
          ) : null}
          <BtnRow>
            <Btn
              tone="ghost"
              icon="download"
              disabled={actions.disabled}
              busy={actions.saveBusy}
              onPress={() => void saveImage()}
            >
              Salvar 4:5
            </Btn>
            <Btn
              tone="ghost"
              icon="share"
              disabled={actions.disabled}
              busy={actions.feedBusy}
              onPress={() => void shareImage('feed')}
            >
              Feed 4:5
            </Btn>
          </BtnRow>
          <Btn
            tone="primary"
            icon="share"
            disabled={actions.disabled}
            busy={actions.storyBusy}
            onPress={() => void shareImage('story')}
          >
            {actions.storyLabel}
          </Btn>
        </View>
      }
    >
      <View style={{ alignItems: 'center', paddingBottom: 2 }}>
        <ProfileCard
          data={data}
          variant="shared"
          imageMode
          width={previewWidth}
          themeId={cardThemeId}
        />
      </View>
    </BottomSheetFrame>
  );
}
