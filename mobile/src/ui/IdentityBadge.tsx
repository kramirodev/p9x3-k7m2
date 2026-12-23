import { Image, View } from 'react-native';

import type { VisualCatalog, VisualIdentity } from '../api/types';
import { AVATAR_PERSON_BACKGROUND, AVATAR_PERSON_ICON } from '../state/avatar';

import {
  avatarPersonIconLayout,
  emblemAvatarIconLayout,
  emblemAvatarLayout,
} from './emblemGeometry';
import { Icon } from './icons';
import { DEFAULT_IDENTITY, itemColor, LOCAL_VISUAL_CATALOG, visualItem } from './identity';
import type { Palette } from './theme';
import { EMBLEM_ART, emblemKeyForTier } from './tierArt';

export type IdentityBadgeProps = {
  size?: number;
  identity?: Partial<VisualIdentity> | null;
  catalog?: VisualCatalog;
  palette: Palette;
  /** Emblema de perfil novo (iniciado…em-colocacao); ausente = moldura atual. */
  emblemTier?: string | null;
};

/**
 * Cor da moldura do avatar (frame_color da identidade). A foto e o ícone padrão
 * usam a mesma moldura para o perfil não perder o elo.
 */
export function identityFrameColor(
  identity: Partial<VisualIdentity> | null | undefined,
  catalog: VisualCatalog | undefined,
  palette: Palette,
): string {
  const source = catalog ?? LOCAL_VISUAL_CATALOG;
  const current = { ...DEFAULT_IDENTITY, ...(identity ?? {}) };
  const frame = visualItem(source, current.frame_key);
  return frame?.asset_ref
    ? itemColor(source, current.frame_key, palette.lineStrong)
    : palette.surface2;
}

/**
 * Avatar sem foto: ícone padrão de pessoa no disco vermelho da marca, dentro da
 * moldura/elo quando existe `emblemTier`. Não consulta o catálogo de ícones.
 */
export function IdentityBadge({
  size = 48,
  identity,
  catalog = LOCAL_VISUAL_CATALOG,
  palette,
  emblemTier,
}: IdentityBadgeProps) {
  const emblemKey = emblemKeyForTier(emblemTier);
  if (emblemKey) {
    // O PNG do emblema é a moldura vazada e fica POR CIMA do avatar: o disco
    // vermelho é maior que o vão (tuck sob a moldura, sem anel/padding legado)
    // e a arte recorta a borda, sem faixa clara nem vazamento para fora.
    const layout = emblemAvatarLayout(size, emblemKey);
    const personIcon = emblemAvatarIconLayout(size, emblemKey);
    return (
      <View
        accessibilityRole="image"
        accessibilityLabel={`Avatar com emblema ${emblemKey.replace(/-/g, ' ')}`}
        style={{
          width: size,
          height: size,
          flexShrink: 0,
        }}
      >
        <View
          style={{
            position: 'absolute',
            left: layout.left,
            top: layout.top,
            width: layout.inner,
            height: layout.inner,
            borderRadius: layout.inner / 2,
            backgroundColor: AVATAR_PERSON_BACKGROUND,
            overflow: 'hidden',
          }}
        />
        <View
          style={{
            position: 'absolute',
            left: personIcon.left,
            top: personIcon.top,
            width: personIcon.size,
            height: personIcon.size,
            transform: [{ translateY: personIcon.offsetY }],
          }}
        >
          <Icon
            name={AVATAR_PERSON_ICON}
            size={personIcon.size}
            color={palette.brandInk}
            strokeWidth={2}
          />
        </View>
        <Image
          source={EMBLEM_ART[emblemKey]}
          style={{
            position: 'absolute',
            width: size,
            height: size,
            left: 0,
            top: 0,
          }}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
      </View>
    );
  }
  const frameColor = identityFrameColor(identity, catalog, palette);
  const padding = Math.max(2, Math.round(size * 0.045));
  // O ícone é dimensionado pelo disco vermelho (caixa menos o anel da
  // moldura) e sobe o pequeno deslocamento do desenho dentro do viewBox para
  // ficar centralizado no disco, sem encostar na borda.
  const discSize = Math.max(1, size - padding * 2);
  const personIcon = avatarPersonIconLayout(discSize);
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel="Avatar padrão do jogador"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        padding,
        backgroundColor: frameColor,
        flexShrink: 0,
      }}
    >
      <View
        style={{
          flex: 1,
          borderRadius: discSize / 2,
          backgroundColor: AVATAR_PERSON_BACKGROUND,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        <View
          style={{
            width: personIcon.size,
            height: personIcon.size,
            transform: [{ translateY: personIcon.offsetY }],
          }}
        >
          <Icon
            name={AVATAR_PERSON_ICON}
            size={personIcon.size}
            color={palette.brandInk}
            strokeWidth={2}
          />
        </View>
      </View>
    </View>
  );
}
