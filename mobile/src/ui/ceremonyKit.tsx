import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { ceremonyTones, countAt } from '../state/ceremonies';
import { easing } from './motion';
import { Text } from './text';
import { displayFamily } from './theme';

/**
 * Peças visuais comuns às cerimônias de tela cheia (cenas 1, 2, 3 e 5).
 * Paleta fixa editorial preto/papel/vermelho, sem card, sem caixa, sem sombra
 * e sem asset novo.
 */
export const CEREMONY_BG = ceremonyTones.bg;
export const CEREMONY_PAPER = ceremonyTones.paper;
export const CEREMONY_MUTED = ceremonyTones.muted;
export const CEREMONY_LINE = ceremonyTones.line;
export const CEREMONY_RED = ceremonyTones.red;
export const CEREMONY_RED_STRONG = ceremonyTones.redStrong;

export const ceremonyDisplay = {
  fontFamily: displayFamily,
  color: CEREMONY_PAPER,
  includeFontPadding: false,
} as const;

/** Fundo preto de tela cheia; ocupa toda a área útil, sem cartão. */
export function CeremonyBackdrop({
  children,
  style,
  absolute = false,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  absolute?: boolean;
}) {
  return (
    <View
      style={[
        {
          flex: absolute ? undefined : 1,
          backgroundColor: CEREMONY_BG,
          paddingHorizontal: 20,
          position: absolute ? 'absolute' : 'relative',
          ...(absolute
            ? { top: 0, left: 0, right: 0, bottom: 0, zIndex: 80, elevation: 80 }
            : null),
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function CeremonySkip({
  onPress,
  label = 'Pular',
  disabled,
}: {
  onPress: () => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: 12, bottom: 12, left: 16, right: 16 }}
      style={({ pressed }) => ({
        position: 'absolute',
        top: 10,
        right: 20,
        zIndex: 90,
        minHeight: 44,
        minWidth: 64,
        alignItems: 'flex-end',
        justifyContent: 'center',
        opacity: pressed ? 0.65 : disabled ? 0.4 : 1,
      })}
    >
      <Text
        maxFontSizeMultiplier={1.2}
        style={{
          fontSize: 13,
          lineHeight: 18,
          fontWeight: '800',
          letterSpacing: 0.4,
          color: CEREMONY_PAPER,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function CeremonyKicker({ children }: { children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ width: 16, height: 2, backgroundColor: CEREMONY_RED_STRONG }} />
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}
        style={{
          fontSize: 11,
          lineHeight: 15,
          fontWeight: '800',
          letterSpacing: 1.4,
          textTransform: 'uppercase',
          color: CEREMONY_MUTED,
        }}
      >
        {children}
      </Text>
    </View>
  );
}

/**
 * Contagem textual one-shot (OP, saldo de ingresso). O número é o único estado
 * que reage por quadro; o resto das cenas usa `transform`/`opacity` no driver
 * nativo. Sem loop e sem layout animado.
 */
export function useAnimatedCount({
  from,
  to,
  active,
  durationMs,
  delayMs = 0,
  onDone,
}: {
  from: number;
  to: number;
  active: boolean;
  durationMs: number;
  delayMs?: number;
  onDone?: () => void;
}): number {
  const key = `${from}:${to}:${durationMs}:${delayMs}`;
  const [count, setCount] = useState<{ key: string; value: number } | null>(null);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    if (!active) {
      return;
    }
    const driver = new Animated.Value(0);
    let listening = true;
    const listener = driver.addListener(({ value: progress }) => {
      if (listening) {
        setCount({ key, value: countAt(from, to, progress) });
      }
    });
    const animation = Animated.timing(driver, {
      toValue: 1,
      duration: durationMs,
      delay: delayMs,
      easing: easing.enter,
      // Igual ao contador de XP da missão: o texto reage ao valor; a barra e os
      // elementos visuais continuam em transform/opacity no driver nativo.
      useNativeDriver: false,
    });
    animation.start(({ finished }) => {
      if (!listening) {
        return;
      }
      listening = false;
      driver.removeListener(listener);
      if (finished) {
        setCount({ key, value: to });
        onDoneRef.current?.();
      }
    });
    return () => {
      if (listening) {
        listening = false;
        driver.removeListener(listener);
      }
      animation.stop();
    };
  }, [active, delayMs, durationMs, from, key, to]);

  if (!active) {
    return to;
  }
  return count?.key === key ? count.value : from;
}
