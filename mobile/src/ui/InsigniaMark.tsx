import { Image, View } from 'react-native';
import { memo, type ReactNode } from 'react';

import { insigniaArtLayout } from './insigniaGeometry';
import { insigniaKeyForArtRef, insigniaKeyForBadge, INSIGNIA_ART } from './tierArt';

type InsigniaMarkProps = {
  code?: string | null;
  name?: string | null;
  artRef?: string | null;
  size?: number;
  locked?: boolean;
  fallback?: ReactNode;
};

/**
 * Fora da lista de props comparadas está o `fallback`, que só importa quando
 * não há arte local: assim o cartão do perfil, que recria o fallback a cada
 * render, não força o `Image` a atualizar quando a arte já está resolvida.
 */
function insigniaMarkPropsEqual(prev: InsigniaMarkProps, next: InsigniaMarkProps): boolean {
  if (
    prev.code !== next.code ||
    prev.name !== next.name ||
    prev.artRef !== next.artRef ||
    (prev.size ?? 24) !== (next.size ?? 24) ||
    (prev.locked ?? false) !== (next.locked ?? false)
  ) {
    return false;
  }
  const prevKey = insigniaKeyForArtRef(prev.artRef) ?? insigniaKeyForBadge(prev.code ?? prev.name);
  const nextKey = insigniaKeyForArtRef(next.artRef) ?? insigniaKeyForBadge(next.code ?? next.name);
  if (prevKey !== nextKey) {
    return false;
  }
  return prevKey ? true : prev.fallback === next.fallback;
}

/**
 * Arte da insígnia a partir do `art_ref` do servidor (ou do código/nome,
 * quando a tela só tem o badge antigo). Quando nenhuma arte local corresponde,
 * devolve o fallback sem inventar imagem. Bloqueadas usam a mesma arte em
 * opacidade baixa.
 */
export const InsigniaMark = memo(function InsigniaMark({
  code,
  name,
  artRef,
  size = 24,
  locked = false,
  fallback = null,
}: InsigniaMarkProps) {
  const key = insigniaKeyForArtRef(artRef) ?? insigniaKeyForBadge(code ?? name);
  if (!key) {
    return fallback;
  }
  const layout = insigniaArtLayout(key, size);
  return (
    <View
      style={{
        width: layout.box,
        height: layout.box,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Image
        source={INSIGNIA_ART[key]}
        style={{ width: layout.art, height: layout.art, opacity: locked ? 0.3 : 1 }}
        resizeMode="contain"
        // Arte estática pequena: o fade padrão de 300ms só adiava a pintura e
        // animava cada ícone durante a entrada da tela.
        fadeDuration={0}
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}, insigniaMarkPropsEqual);
