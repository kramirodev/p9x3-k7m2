import { useContext, useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet } from 'react-native';

import { useApp } from '../state/app';
import { ScreenActiveContext, useTheme } from '../state/context';
import {
  BALANCE_EVENT_TTL_MS,
  TICKET_ANIMATION_MS,
  TICKET_COUNT_DELAY_MS,
  TICKET_COUNT_MS,
  TICKET_DELTA_IN_MS,
  TICKET_DELTA_OUT_MS,
  TICKET_ICON_MS,
} from '../state/ceremonies';
import { AnimatedCountText } from './ceremonyKit';
import { Icon } from './icons';
import { ceremonyMotion, useReducedMotion } from './motion';
import { Text } from './text';
import { displayFamily } from './theme';

/**
 * Cena 6 — gasto/ganho de ingresso (inline, sem overlay).
 *
 * Anima no bloco onde o saldo já aparece (pílula da Home, linha da Carteira) e
 * consome a fila `ticketEvents` somente quando a tela é a camada visível do
 * topo (`ScreenActiveContext`). Total 1,8 s: ícone pulsa/inclina, número conta
 * de 200–1000 ms e o delta fica visível de 300–1500 ms. Toque durante a
 * animação mostra o saldo final na hora; reduced motion mostra o valor direto.
 */
export function TicketBalance({
  balance,
  active = true,
  variant = 'row',
  onPressIdle,
}: {
  balance: number | null;
  /** Só a tela realmente visível consome o evento e anima. */
  active?: boolean;
  variant?: 'pill' | 'row';
  onPressIdle?: () => void;
}) {
  const { palette } = useTheme();
  const layerActive = useContext(ScreenActiveContext);
  const { ticketEvents, startTicketEvent, dismissTicketEvent } = useApp();
  const reduceMotion = useReducedMotion();
  const head = ticketEvents[0] ?? null;
  const isActive = active && layerActive;
  const matches = isActive && head != null && balance != null && head.movement.to === balance;
  const animating = matches && !reduceMotion;
  const matchingId = matches && head ? head.id : null;
  const [progress] = useState(() => new Animated.Value(0));
  const dismissRef = useRef(dismissTicketEvent);
  const startRef = useRef(startTicketEvent);
  useEffect(() => {
    dismissRef.current = dismissTicketEvent;
    startRef.current = startTicketEvent;
  }, [dismissTicketEvent, startTicketEvent]);

  // Evento sem correspondência transitória espera o saldo novo; se ficar velho
  // sem casar, é descartado para nunca animar dado fora de contexto.
  useEffect(() => {
    if (!isActive || !head || matches) {
      return;
    }
    const age = Date.now() - head.createdAt;
    const remaining = Math.max(0, BALANCE_EVENT_TTL_MS - age);
    const timer = setTimeout(() => dismissRef.current(head.id), remaining);
    return () => clearTimeout(timer);
  }, [head, isActive, matches]);

  useEffect(() => {
    if (!matchingId) {
      return;
    }
    if (reduceMotion) {
      const timer = setTimeout(() => dismissRef.current(matchingId), 0);
      return () => clearTimeout(timer);
    }
    return;
  }, [matchingId, reduceMotion]);

  useEffect(() => {
    if (!animating || !matchingId) {
      progress.stopAnimation();
      progress.setValue(0);
      return;
    }
    startRef.current(matchingId);
    progress.stopAnimation();
    progress.setValue(0);
    const run = Animated.timing(progress, {
      toValue: 1,
      duration: TICKET_ANIMATION_MS,
      easing: (value) => value,
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (finished) {
        dismissRef.current(matchingId);
      }
    });
    return () => run.stop();
  }, [animating, matchingId, progress]);

  const skip = () => {
    if (animating && matchingId != null) {
      dismissRef.current(matchingId);
      return;
    }
    onPressIdle?.();
  };

  const movement = matches && head ? head.movement : null;
  const deltaText = movement?.label ?? '';
  const deltaColor = movement?.direction === 'gain' ? palette.limeDeep : palette.ink;
  const deltaOpacity = animating
    ? progress.interpolate({
        inputRange: [
          0,
          TICKET_DELTA_IN_MS / TICKET_ANIMATION_MS,
          (TICKET_DELTA_IN_MS + 150) / TICKET_ANIMATION_MS,
          TICKET_DELTA_OUT_MS / TICKET_ANIMATION_MS,
          1,
        ],
        outputRange: [0, 0, 1, 1, 0],
        extrapolate: 'clamp',
      })
    : 0;
  const deltaY = animating
    ? progress.interpolate({
        inputRange: [
          0,
          TICKET_DELTA_IN_MS / TICKET_ANIMATION_MS,
          (TICKET_DELTA_IN_MS + 150) / TICKET_ANIMATION_MS,
          1,
        ],
        outputRange: [
          movement?.direction === 'spend' ? 8 : -8,
          movement?.direction === 'spend' ? 8 : -8,
          0,
          0,
        ],
        extrapolate: 'clamp',
      })
    : 0;
  const iconScale = animating
    ? progress.interpolate({
        inputRange: [
          0,
          TICKET_ICON_MS / 2 / TICKET_ANIMATION_MS,
          TICKET_ICON_MS / TICKET_ANIMATION_MS,
          1,
        ],
        outputRange: [1, 1.18, 1, 1],
        extrapolate: 'clamp',
      })
    : 1;
  const iconRotate = animating
    ? progress.interpolate({
        inputRange: [
          0,
          TICKET_ICON_MS / 2 / TICKET_ANIMATION_MS,
          TICKET_ICON_MS / TICKET_ANIMATION_MS,
          1,
        ],
        outputRange:
          movement?.direction === 'spend'
            ? ['0deg', '-12deg', '0deg', '0deg']
            : ['0deg', '0deg', '0deg', '0deg'],
        extrapolate: 'clamp',
      })
    : '0deg';
  const iconY = animating
    ? progress.interpolate({
        inputRange: [
          0,
          TICKET_ICON_MS / 2 / TICKET_ANIMATION_MS,
          TICKET_ICON_MS / TICKET_ANIMATION_MS,
          1,
        ],
        outputRange: movement?.direction === 'gain' ? [0, -4, 0, 0] : [0, 0, 0, 0],
        extrapolate: 'clamp',
      })
    : 0;
  const numberScale = animating
    ? progress.interpolate({
        inputRange: [
          0,
          TICKET_ICON_MS / 2 / TICKET_ANIMATION_MS,
          TICKET_ICON_MS / TICKET_ANIMATION_MS,
          1,
        ],
        outputRange: [1, 1.08, 1, 1],
        extrapolate: 'clamp',
      })
    : 1;
  const contourOpacity = animating
    ? progress.interpolate({
        inputRange: [0, 0.12, 0.72, 1],
        outputRange: [0, 1, 1, 0],
        extrapolate: 'clamp',
      })
    : 0;

  const countFrom = movement?.from ?? balance ?? 0;
  const countTo = balance ?? 0;
  const label = balance == null ? 'Carteira' : `${balance} ingressos`;

  if (variant === 'pill') {
    return (
      <Pressable
        onPress={skip}
        accessibilityRole="button"
        accessibilityLabel={
          animating && movement ? `${label}. ${movement.label}. Toque para atualizar.` : label
        }
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: 999,
          backgroundColor: palette.surface2,
          opacity: pressed ? 0.85 : 1,
          position: 'relative',
          zIndex: 2,
        })}
      >
        {animating ? (
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                borderRadius: 999,
                borderWidth: 1,
                borderColor: palette.limeDeep,
                opacity: contourOpacity,
              },
            ]}
          />
        ) : null}
        <Animated.View
          style={{
            transform: [{ scale: iconScale }, { rotate: iconRotate }, { translateY: iconY }],
          }}
        >
          <Icon name="wallet" size={14} color={palette.limeDeep} />
        </Animated.View>
        {balance == null ? (
          <Text
            style={{
              fontSize: 12,
              lineHeight: 14,
              fontWeight: '800',
              color: palette.ink,
            }}
          >
            Carteira
          </Text>
        ) : (
          <AnimatedCountText
            from={countFrom}
            to={countTo}
            active={animating}
            durationMs={TICKET_COUNT_MS}
            delayMs={TICKET_COUNT_DELAY_MS}
            easingFn={ceremonyMotion.count}
            suffix=" ingressos"
            maxFontSizeMultiplier={1.2}
            style={{
              fontSize: 12,
              lineHeight: 14,
              fontWeight: '800',
              color: palette.ink,
              fontVariant: ['tabular-nums'],
            }}
          />
        )}
        {animating && movement ? (
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: '100%',
              right: 0,
              marginTop: 4,
              opacity: deltaOpacity,
              transform: [{ translateY: deltaY }],
              zIndex: 10,
            }}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={{
                fontSize: 13,
                lineHeight: 17,
                fontWeight: '800',
                color: deltaColor,
                fontVariant: ['tabular-nums'],
              }}
            >
              {deltaText}
            </Text>
          </Animated.View>
        ) : null}
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={skip}
      disabled={!animating && !onPressIdle}
      accessibilityRole={animating || onPressIdle ? 'button' : undefined}
      accessibilityLabel={animating && movement ? `${label}. ${movement.label}.` : label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minHeight: 32,
        alignSelf: 'flex-start',
        position: 'relative',
      }}
    >
      <Animated.View
        style={{ transform: [{ scale: iconScale }, { rotate: iconRotate }, { translateY: iconY }] }}
      >
        <Icon name="wallet" size={16} color={palette.limeDeep} />
      </Animated.View>
      <Animated.View
        style={{
          flexDirection: 'row',
          alignItems: 'baseline',
          gap: 5,
          transform: [{ scale: numberScale }],
        }}
      >
        {balance == null ? (
          <Text
            style={{
              fontFamily: displayFamily,
              fontSize: 24,
              lineHeight: 26,
              color: palette.ink,
              includeFontPadding: false,
            }}
          >
            —
          </Text>
        ) : (
          <AnimatedCountText
            from={countFrom}
            to={countTo}
            active={animating}
            durationMs={TICKET_COUNT_MS}
            delayMs={TICKET_COUNT_DELAY_MS}
            easingFn={ceremonyMotion.count}
            maxFontSizeMultiplier={1.05}
            style={{
              fontFamily: displayFamily,
              fontSize: 24,
              lineHeight: 26,
              color: palette.ink,
              fontVariant: ['tabular-nums'],
              includeFontPadding: false,
            }}
          />
        )}
        <Text style={{ fontSize: 12, lineHeight: 16, fontWeight: '700', color: palette.muted }}>
          {balance == null ? 'saldo indisponível' : 'ingressos'}
        </Text>
      </Animated.View>
      {animating && movement ? (
        <Animated.View
          pointerEvents="none"
          style={{
            flexShrink: 0,
            marginLeft: 2,
            opacity: deltaOpacity,
            transform: [{ translateY: deltaY }],
          }}
        >
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            style={{
              fontSize: 13,
              lineHeight: 17,
              fontWeight: '800',
              color: deltaColor,
              fontVariant: ['tabular-nums'],
            }}
          >
            {deltaText}
          </Text>
        </Animated.View>
      ) : null}
    </Pressable>
  );
}
