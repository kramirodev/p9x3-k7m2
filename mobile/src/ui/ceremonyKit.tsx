import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { ceremonyTones, countAt } from '../state/ceremonies';
import { ceremonyMotion, easing } from './motion';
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

export function CeremonyKicker({
  children,
  lineProgress,
  lineColor = CEREMONY_RED_STRONG,
}: {
  children: ReactNode;
  /** Filete vermelho (16×2 dp) desenhando na entrada do bloco (scaleX 0→1). */
  lineProgress?: Animated.Value;
  lineColor?: string;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {lineProgress ? (
        <Animated.View
          style={{
            width: 16,
            height: 2,
            backgroundColor: lineColor,
            transformOrigin: 'left center',
            transform: [{ scaleX: lineProgress }],
          }}
        />
      ) : (
        <View style={{ width: 16, height: 2, backgroundColor: lineColor }} />
      )}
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
 * Camada de toque em tela cheia (fora de `Pular`): acelera movimento, encerra
 * hold, acelera entrada ou fecha o resumo. Fica atrás do conteúdo (que é
 * `pointerEvents="none"`), com alvo de tela inteira e sem roubar foco do leitor.
 */
export function CeremonyTouchSurface({
  onPress,
  disabled,
}: {
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessible={false}
      importantForAccessibility="no"
      style={StyleSheet.absoluteFill}
    />
  );
}

/** Leitura de um `Animated.Value` 0..1 com easing, para animações nativas. */
export function useMasterClock(
  active: boolean,
  durationMs: number,
  easingFn: (value: number) => number = easeLinear,
): Animated.Value {
  const [clock] = useState(() => new Animated.Value(active ? 0 : 1));
  useEffect(() => {
    clock.stopAnimation();
    if (!active) {
      clock.setValue(1);
      return;
    }
    clock.setValue(0);
    const run = Animated.timing(clock, {
      toValue: 1,
      duration: Math.max(0, durationMs),
      easing: easingFn,
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [active, clock, durationMs, easingFn]);
  return clock;
}

export function easeLinear(value: number): number {
  return value;
}

/** Ease-in-out suave para o assentamento de contagens com momentum. */
export function easeInOutSmooth(value: number): number {
  const v = Math.max(0, Math.min(1, value));
  return v * v * (3 - 2 * v);
}

/**
 * Texto numérico isolado (folha): só este nó re-renderiza durante a contagem.
 * O resto do bloco continua em `transform`/`opacity` no driver nativo.
 * `midTo`/`settleMs` habilitam contagem em duas fases (momentum: `from → midTo`
 * e depois `midTo → to` em `settleMs`); o número final é sempre `to`.
 */
export function AnimatedCountText({
  from,
  to,
  active,
  durationMs,
  delayMs = 0,
  midTo = null,
  settleMs = 0,
  easingFn = ceremonyMotion.count,
  settleEasing = easeInOutSmooth,
  style,
  maxFontSizeMultiplier = 1.1,
  numberOfLines = 1,
  prefix = '',
  suffix = '',
  onDone,
}: {
  from: number;
  to: number;
  active: boolean;
  durationMs: number;
  delayMs?: number;
  midTo?: number | null;
  settleMs?: number;
  easingFn?: (value: number) => number;
  settleEasing?: (value: number) => number;
  style?: StyleProp<TextStyle>;
  maxFontSizeMultiplier?: number;
  numberOfLines?: number;
  prefix?: string;
  suffix?: string;
  onDone?: () => void;
}) {
  const value = useAnimatedCount({
    from,
    to,
    active,
    durationMs,
    delayMs,
    midTo,
    settleMs,
    easingFn,
    settleEasing,
    onDone,
  });
  return (
    <Text numberOfLines={numberOfLines} maxFontSizeMultiplier={maxFontSizeMultiplier} style={style}>
      {`${prefix}${value}${suffix}`}
    </Text>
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
  midTo = null,
  settleMs = 0,
  easingFn = easing.enter,
  settleEasing = easeInOutSmooth,
  onDone,
}: {
  from: number;
  to: number;
  active: boolean;
  durationMs: number;
  delayMs?: number;
  midTo?: number | null;
  settleMs?: number;
  easingFn?: (value: number) => number;
  settleEasing?: (value: number) => number;
  onDone?: () => void;
}): number {
  const key = `${from}:${to}:${midTo ?? ''}:${settleMs}:${durationMs}:${delayMs}`;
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
    let activeAnimation: Animated.CompositeAnimation | null = null;
    let activeListenerId: string | null = null;
    const detach = () => {
      if (activeListenerId != null) {
        driver.removeListener(activeListenerId);
        activeListenerId = null;
      }
    };
    const runPhase = (
      startValue: number,
      endValue: number,
      dur: number,
      delay: number,
      ease: (value: number) => number,
      after?: () => void,
    ) => {
      if (!listening) {
        return;
      }
      detach();
      driver.setValue(0);
      activeListenerId = driver.addListener(({ value: progress }) => {
        if (listening) {
          setCount({ key, value: countAt(startValue, endValue, progress) });
        }
      });
      const animation = Animated.timing(driver, {
        toValue: 1,
        duration: dur,
        delay,
        easing: ease,
        // O contador é um componente-folha: só o texto re-renderiza com o valor;
        // o resto da cena usa transform/opacity no driver nativo.
        useNativeDriver: false,
      });
      activeAnimation = animation;
      animation.start(({ finished }) => {
        if (!listening) {
          return;
        }
        detach();
        if (!finished) {
          return;
        }
        if (after) {
          after();
        } else {
          setCount({ key, value: endValue });
          onDoneRef.current?.();
        }
      });
    };
    if (midTo != null && midTo !== to && settleMs > 0) {
      runPhase(from, midTo, durationMs, delayMs, easingFn, () => {
        setCount({ key, value: midTo });
        runPhase(midTo, to, settleMs, 0, settleEasing);
      });
    } else {
      runPhase(from, to, durationMs, delayMs, easingFn);
    }
    return () => {
      listening = false;
      activeAnimation?.stop();
      detach();
    };
  }, [active, delayMs, durationMs, easingFn, from, key, midTo, settleEasing, settleMs, to]);

  if (!active) {
    return to;
  }
  return count?.key === key ? count.value : from;
}
