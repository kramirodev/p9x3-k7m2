import { useEffect } from 'react';
import { Image, type ImageSourcePropType } from 'react-native';

import type { ThemeArtKey } from './themes';

/**
 * Artes dos temas e dos cards de perfil. As artes antigas são WebP 1080×810
 * (~9–26 KB); os seis cards da temporada (Q-88) são JPEG 896×1200 (4:5, mesma
 * proporção do card 1080×1350). Todas cobrem o cartão com `resizeMode="cover"`;
 * Android (Fresco) e iOS 14+ (ImageIO) decodificam WebP e JPEG.
 */
const THEME_IMAGES: Record<ThemeArtKey, ImageSourcePropType> = {
  'noite-quadra': require('../../assets/themes/noite-quadra.webp'),
  'golden-hour': require('../../assets/themes/golden-hour.webp'),
  'dia-de-jogo': require('../../assets/themes/dia-de-jogo.webp'),
  'ceu-vermelho': require('../../assets/themes/ceu-vermelho.webp'),
  'ceu-claro': require('../../assets/themes/ceu-claro.webp'),
  basquete: require('../../assets/themes/basquete.jpg'),
  'praia-sunset': require('../../assets/themes/praia-sunset.jpg'),
  futebol: require('../../assets/themes/futebol.jpg'),
  'ceu-branco': require('../../assets/themes/ceu-branco.jpg'),
  volei: require('../../assets/themes/volei.jpg'),
  'ceu-preto': require('../../assets/themes/ceu-preto.jpg'),
};

/** Artes já aquecidas nesta sessão; evita repetir o prefetch a cada render. */
const prefetchedArts = new Set<ThemeArtKey>();

/**
 * Aquece a arte do card quando o tema é conhecido, sem bloquear a UI. A URI é
 * a do asset local resolvida pelo Metro: nenhuma URL de API ou token passa por
 * aqui. Falha é silenciosa (o asset continua carregando no render normal) e a
 * arte é tentada uma única vez por sessão.
 */
export function prefetchThemeArt(art: ThemeArtKey): void {
  if (prefetchedArts.has(art)) {
    return;
  }
  prefetchedArts.add(art);
  try {
    const uri = Image.resolveAssetSource(THEME_IMAGES[art])?.uri;
    if (!uri) {
      return;
    }
    void Image.prefetch(uri).catch(() => {});
  } catch {
    // Prefetch é best-effort; a imagem carrega no render normal.
  }
}

/** Dispara o prefetch quando a arte do tema/card muda. */
export function useThemeArtPrefetch(art: ThemeArtKey | null | undefined): void {
  useEffect(() => {
    if (art) {
      prefetchThemeArt(art);
    }
  }, [art]);
}

export function ThemeArt({ art }: { art: ThemeArtKey }) {
  return (
    <Image
      source={THEME_IMAGES[art]}
      resizeMode="cover"
      accessible={false}
      style={{ width: '100%', height: '100%' }}
    />
  );
}
