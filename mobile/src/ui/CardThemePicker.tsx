import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { useNav, useTheme } from '../state/context';
import { Icon } from './icons';
import { InlineNotice } from './kit';
import { Text } from './text';
import { ThemeArt } from './themeArtView';
import {
  CARD_THEMES,
  cardThemeArtwork,
  cardThemeUnlockHint,
  isCardThemeLocked,
  resolveCardThemeId,
  type CardTheme,
} from './themes';

const THUMB_WIDTH = 48;
const THUMB_HEIGHT = 60;

function optionSubtitle(card: CardTheme, selected: boolean, locked: boolean): string {
  if (selected && locked) {
    return 'Card aplicado no seu perfil';
  }
  if (card.level == null) {
    return 'Usa as cores do tema (claro/escuro)';
  }
  if (locked) {
    return cardThemeUnlockHint(card);
  }
  return `Conquistado · Nível ${card.level}`;
}

function optionAccessibilityLabel(card: CardTheme, selected: boolean, locked: boolean): string {
  const base = `Card ${card.name}`;
  if (selected) {
    return `${base}, selecionado`;
  }
  if (locked) {
    return `${base}, bloqueado, ${cardThemeUnlockHint(card)}`;
  }
  return base;
}

/**
 * Seletor do card do perfil: card padrão + os seis cards reais da temporada.
 * O padrão e os cards em `owned_theme_ids` (servidor) são selecionáveis; os
 * demais aparecem bloqueados com o nível correspondente. A troca envia
 * `PUT /me/theme` e a marcação só muda quando o servidor confirma; em
 * `theme_locked`/erro o card anterior permanece e a mensagem é amigável.
 */
export function CardThemePicker() {
  const nav = useNav();
  const { palette, cardThemeId, ownedThemeIds, selectCardTheme } = useTheme();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const selectedId = resolveCardThemeId(cardThemeId);

  const select = async (card: CardTheme) => {
    if (busyId !== null) {
      return;
    }
    setFeedback(null);
    setBusyId(card.id);
    const result = await selectCardTheme(card.id);
    if (!mountedRef.current) {
      return;
    }
    setBusyId(null);
    if (!result.ok) {
      setFeedback(result.message);
      nav.toast(result.message, 'error');
    }
  };

  return (
    <View style={{ gap: 10 }}>
      <View style={{ gap: 8 }}>
        {CARD_THEMES.map((card) => {
          const locked = isCardThemeLocked(card.id, ownedThemeIds);
          const selected = card.id === selectedId;
          const busy = busyId === card.id;
          const disabled = busyId !== null || (locked && !selected);
          const artwork = cardThemeArtwork(card);
          return (
            <Pressable
              key={card.id}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityState={{
                selected,
                checked: selected,
                disabled,
                busy,
              }}
              accessibilityLabel={optionAccessibilityLabel(card, selected, locked)}
              onPress={() => void select(card)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                padding: 8,
                minHeight: THUMB_HEIGHT + 18,
                borderRadius: 12,
                borderWidth: 1.5,
                borderColor: selected ? palette.brand : palette.line,
                backgroundColor: selected ? palette.surface2 : palette.surface,
                opacity: pressed ? 0.9 : 1,
              })}
            >
              <View
                style={{
                  width: THUMB_WIDTH,
                  height: THUMB_HEIGHT,
                  borderRadius: 8,
                  overflow: 'hidden',
                  backgroundColor: palette.surface2,
                  borderWidth: 1,
                  borderColor: palette.line,
                  opacity: locked && !selected ? 0.55 : 1,
                }}
              >
                {artwork ? (
                  <ThemeArt art={artwork} />
                ) : (
                  <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={{
                      flex: 1,
                      backgroundColor: palette.bg,
                      padding: 7,
                      justifyContent: 'space-between',
                    }}
                  >
                    <View
                      style={{
                        width: 14,
                        height: 2,
                        borderRadius: 1,
                        backgroundColor: palette.lime,
                      }}
                    />
                    <View style={{ gap: 3 }}>
                      <View
                        style={{
                          height: 4,
                          width: '78%',
                          borderRadius: 2,
                          backgroundColor: palette.ink,
                        }}
                      />
                      <View
                        style={{
                          height: 3,
                          width: '55%',
                          borderRadius: 2,
                          backgroundColor: palette.muted,
                        }}
                      />
                    </View>
                    <View style={{ height: 1, backgroundColor: palette.line }} />
                  </View>
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  numberOfLines={1}
                  style={{ fontSize: 14, lineHeight: 19, fontWeight: '800', color: palette.ink }}
                >
                  {card.name}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{ fontSize: 12, lineHeight: 17, color: palette.muted, marginTop: 1 }}
                >
                  {optionSubtitle(card, selected, locked)}
                </Text>
              </View>
              <View
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  borderWidth: 1.5,
                  borderColor: selected ? palette.brand : palette.line,
                  backgroundColor: selected ? palette.brand : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {busy ? (
                  <ActivityIndicator
                    size="small"
                    color={selected ? palette.brandInk : palette.muted}
                  />
                ) : selected ? (
                  <Icon name="check" size={15} color={palette.brandInk} />
                ) : locked ? (
                  <Icon name="lock" size={14} color={palette.muted} />
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      {feedback ? (
        <View accessibilityLiveRegion="polite">
          <InlineNotice tone="orange" icon="lock">
            {feedback}
          </InlineNotice>
        </View>
      ) : null}
    </View>
  );
}
