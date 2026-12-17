import { useContext, useEffect, useRef, useState } from 'react';
import { Animated, Pressable, View } from 'react-native';

import { useApp } from '../state/app';
import { ScreenActiveContext, useTheme } from '../state/context';
import {
  BALANCE_EVENT_TTL_MS,
  KEY_GAIN_COUNT_DELAY_MS,
  KEY_GAIN_COUNT_MS,
  KEY_GAIN_DELTA_IN_MS,
  KEY_GAIN_DELTA_OUT_MS,
  KEY_GAIN_MS,
  KEY_HELD_LABEL_OUT_MS,
  KEY_HELD_MS,
  KEY_SPEND_COUNT_DELAY_MS,
  KEY_SPEND_COUNT_MS,
  KEY_SPEND_DELTA_IN_MS,
  KEY_SPEND_DELTA_OUT_MS,
  KEY_SPEND_MS,
  KEY_TURN_MS,
  type KeyMovement,
} from '../state/ceremonies';
import { AnimatedCountText } from './ceremonyKit';
import { Icon } from './icons';
import { ceremonyMotion, useReducedMotion } from './motion';
import { Text } from './text';
import { displayFamily } from './theme';

/**
 * Seção 7 — chave de lobby (inline, sem overlay).
 *
 * Um componente só para Home (`pill`), Criar lobby (`chip`) e Chaves de lobby
 * (`card`). O saldo exibido é sempre o confirmado (`lobbyKeysBalance`) e a
 * animação nasce do evento `keyEvents` consumido pela camada visível
 * (`ScreenActiveContext`). Toque durante a animação mostra o saldo final.
 */
export function KeyBalance({
  balance,
  active = true,
  variant = 'pill',
  onPressIdle,
}: {
  balance: number | null;
  active?: boolean;
  variant?: 'pill' | 'chip' | 'card';
  onPressIdle?: () => void;
}) {
  const { palette } = useTheme();
  const layerActive = useContext(ScreenActiveContext);
  const { keyEvents, startKeyEvent, dismissKeyEvent } = useApp();
  const reduceMotion = useReducedMotion();
  const head = keyEvents[0] ?? null;
  const isActive = active && layerActive;
  const matches =
    isActive &&
    head != null &&
    (head.movement.held || (balance != null && head.movement.to === balance));
  const animating = matches && !reduceMotion;
  const matchingId = matches && head ? head.id : null;
  const [progress] = useState(() => new Animated.Value(0));
  const dismissRef = useRef(dismissKeyEvent);
  const startRef = useRef(startKeyEvent);
  useEffect(() => {
    dismissRef.current = dismissKeyEvent;
    startRef.current = startKeyEvent;
  }, [dismissKeyEvent, startKeyEvent]);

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

  const movement: KeyMovement | null = matches && head ? head.movement : null;
  const totalMs =
    movement?.direction === 'held'
      ? KEY_HELD_MS
      : movement?.direction === 'spend'
        ? KEY_SPEND_MS
        : KEY_GAIN_MS;

  useEffect(() => {
    if (!animating || !matchingId || !movement) {
      progress.stopAnimation();
      progress.setValue(0);
      return;
    }
    startRef.current(matchingId);
    progress.stopAnimation();
    progress.setValue(0);
    const run = Animated.timing(progress, {
      toValue: 1,
      duration: totalMs,
      easing: (value) => value,
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (finished) {
        dismissRef.current(matchingId);
      }
    });
    return () => run.stop();
  }, [animating, matchingId, movement, progress, totalMs]);

  const skip = () => {
    if (animating && matchingId != null) {
      dismissRef.current(matchingId);
      return;
    }
    onPressIdle?.();
  };

  const direction = movement?.direction ?? 'gain';
  const ratio = (ms: number) => Math.max(0, Math.min(1, ms / Math.max(1, totalMs)));

  // Giro/escala do ícone.
  let rotateInput: number[];
  let rotateOutput: string[];
  let scaleInput: number[];
  let scaleOutput: number[];
  if (direction === 'spend') {
    rotateInput = [0, ratio(220), ratio(KEY_TURN_MS), ratio(980), 1];
    rotateOutput = ['0deg', '-18deg', '90deg', '0deg', '0deg'];
    scaleInput = [0, ratio(220), ratio(KEY_TURN_MS), ratio(850), ratio(980), 1];
    scaleOutput = [1, 1.18, 1, 1.12, 1, 1];
  } else if (direction === 'held') {
    rotateInput = [0, ratio(180), ratio(520), ratio(KEY_TURN_MS), 1];
    rotateOutput = ['0deg', '-18deg', '90deg', '0deg', '0deg'];
    scaleInput = [0, ratio(180), ratio(520), ratio(640), 1];
    scaleOutput = [1, 1.18, 1, 1.08, 1];
  } else {
    rotateInput = [
      0,
      ratio(KEY_GAIN_MS * 0.25),
      ratio(KEY_GAIN_MS * 0.5),
      ratio(KEY_GAIN_MS * 0.75),
      ratio(700),
      1,
    ];
    rotateOutput = ['0deg', '198deg', '295deg', '338deg', '360deg', '360deg'];
    scaleInput = [0, ratio(210), ratio(420), ratio(560), ratio(700), 1];
    scaleOutput = [0.7, 1, 1.08, 1, 1, 1];
  }
  const iconRotate = animating
    ? progress.interpolate({
        inputRange: rotateInput,
        outputRange: rotateOutput,
        extrapolate: 'clamp',
      })
    : '0deg';
  const iconScale = animating
    ? progress.interpolate({
        inputRange: scaleInput,
        outputRange: scaleOutput,
        extrapolate: 'clamp',
      })
    : 1;

  // Delta / rótulo.
  let deltaOpacity: Animated.AnimatedInterpolation<number> | number = 0;
  let deltaY: Animated.AnimatedInterpolation<number> | number = 0;
  if (animating && movement) {
    if (direction === 'spend') {
      deltaOpacity = progress.interpolate({
        inputRange: [
          0,
          ratio(KEY_SPEND_DELTA_IN_MS),
          ratio(KEY_SPEND_DELTA_IN_MS + 120),
          ratio(KEY_SPEND_DELTA_OUT_MS),
          1,
        ],
        outputRange: [0, 0, 1, 1, 0],
        extrapolate: 'clamp',
      });
      deltaY = progress.interpolate({
        inputRange: [0, ratio(KEY_SPEND_DELTA_IN_MS), ratio(KEY_SPEND_DELTA_IN_MS + 120), 1],
        outputRange: [8, 8, 0, 0],
        extrapolate: 'clamp',
      });
    } else if (direction === 'held') {
      deltaOpacity = progress.interpolate({
        inputRange: [
          0,
          ratio(KEY_TURN_MS),
          ratio(KEY_TURN_MS + 140),
          ratio(KEY_HELD_LABEL_OUT_MS),
          1,
        ],
        outputRange: [0, 0, 1, 1, 0],
        extrapolate: 'clamp',
      });
      deltaY = progress.interpolate({
        inputRange: [0, ratio(KEY_TURN_MS), ratio(KEY_TURN_MS + 140), 1],
        outputRange: [6, 6, 0, 0],
        extrapolate: 'clamp',
      });
    } else {
      deltaOpacity = progress.interpolate({
        inputRange: [
          0,
          ratio(KEY_GAIN_DELTA_IN_MS),
          ratio(KEY_GAIN_DELTA_IN_MS + 180),
          ratio(KEY_GAIN_DELTA_OUT_MS),
          1,
        ],
        outputRange: [0, 0, 1, 1, 0],
        extrapolate: 'clamp',
      });
      deltaY = progress.interpolate({
        inputRange: [0, ratio(KEY_GAIN_DELTA_IN_MS), ratio(KEY_GAIN_DELTA_IN_MS + 180), 1],
        outputRange: [-8, -8, 0, 0],
        extrapolate: 'clamp',
      });
    }
  }

  const deltaText = movement ? movement.label : '';
  const deltaDetail = movement?.detail ?? null;
  const deltaColor = direction === 'held' ? palette.ink : palette.limeDeep;
  const label = balance == null ? 'Chaves' : balance === 1 ? '1 chave' : `${balance} chaves`;
  const countActive =
    animating && (direction === 'spend' || direction === 'gain') && balance != null;
  const countFrom = movement?.from ?? balance ?? 0;
  const countTo = direction === 'held' ? (balance ?? 0) : (movement?.to ?? balance ?? 0);
  const countDuration = direction === 'spend' ? KEY_SPEND_COUNT_MS : KEY_GAIN_COUNT_MS;
  const countDelay = direction === 'spend' ? KEY_SPEND_COUNT_DELAY_MS : KEY_GAIN_COUNT_DELAY_MS;
  const accessibilityLabel =
    animating && movement
      ? `${label}. ${deltaText}${deltaDetail ? ` ${deltaDetail}` : ''}. Toque para atualizar.`
      : label;

  const deltaNode =
    animating && movement ? (
      <Animated.View
        pointerEvents="none"
        style={{
          opacity: deltaOpacity,
          transform: [{ translateY: deltaY }],
          flexDirection: 'row',
          alignItems: 'baseline',
          gap: 4,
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
        {deltaDetail ? (
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            style={{
              fontSize: 11,
              lineHeight: 15,
              fontWeight: '800',
              letterSpacing: 0.6,
              textTransform: 'uppercase',
              color: palette.muted,
            }}
          >
            {deltaDetail}
          </Text>
        ) : null}
      </Animated.View>
    ) : null;

  if (variant === 'card') {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={{
              fontSize: 11,
              lineHeight: 15,
              fontWeight: '800',
              letterSpacing: 0.4,
              textTransform: 'uppercase',
              color: palette.muted,
            }}
          >
            Saldo de chaves
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            {balance == null ? (
              <Text
                style={{
                  marginTop: 2,
                  fontFamily: displayFamily,
                  fontSize: 58,
                  lineHeight: 60,
                  color: palette.ink,
                }}
              >
                —
              </Text>
            ) : (
              <AnimatedCountText
                from={countFrom}
                to={countTo}
                active={countActive}
                durationMs={countDuration}
                delayMs={countDelay}
                easingFn={ceremonyMotion.count}
                maxFontSizeMultiplier={1.05}
                style={{
                  marginTop: 2,
                  fontFamily: displayFamily,
                  fontSize: 58,
                  lineHeight: 60,
                  color: palette.ink,
                  fontVariant: ['tabular-nums'],
                  includeFontPadding: false,
                }}
              />
            )}
            {deltaNode ? <View style={{ flexShrink: 0 }}>{deltaNode}</View> : null}
          </View>
          <Text
            style={{
              fontSize: 12,
              lineHeight: 17,
              color: palette.muted,
            }}
          >
            {balance == null
              ? 'Sem saldo registrado'
              : balance === 1
                ? '1 chave disponível'
                : `${balance} chaves disponíveis`}
          </Text>
        </View>
        <Animated.View style={{ transform: [{ rotate: iconRotate }, { scale: iconScale }] }}>
          <Icon name="key" size={38} color={palette.limeDeep} />
        </Animated.View>
      </View>
    );
  }

  const isPill = variant === 'pill';
  return (
    <Pressable
      onPress={skip}
      disabled={!animating && !onPressIdle}
      accessibilityRole={animating || onPressIdle ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: isPill ? 5 : 6,
        paddingHorizontal: isPill ? 10 : 10,
        paddingVertical: isPill ? 8 : 6,
        borderRadius: 999,
        backgroundColor: palette.surface2,
        opacity: pressed ? 0.85 : 1,
        position: 'relative',
        zIndex: isPill ? 4 : 3,
      })}
    >
      <Animated.View style={{ transform: [{ rotate: iconRotate }, { scale: iconScale }] }}>
        <Icon name="key" size={isPill ? 14 : 16} color={palette.limeDeep} />
      </Animated.View>
      {balance == null ? (
        <Text
          numberOfLines={1}
          style={{
            fontSize: 12,
            lineHeight: 14,
            fontWeight: '800',
            color: palette.ink,
          }}
        >
          Chaves
        </Text>
      ) : (
        <AnimatedCountText
          from={countFrom}
          to={countTo}
          active={countActive}
          durationMs={countDuration}
          delayMs={countDelay}
          easingFn={ceremonyMotion.count}
          suffix={balance === 1 ? ' chave' : ' chaves'}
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
      {deltaNode ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: '100%',
            ...(isPill ? { right: 0 } : { left: 0 }),
            marginTop: 4,
            zIndex: 10,
            elevation: 10,
          }}
        >
          {deltaNode}
        </View>
      ) : null}
    </Pressable>
  );
}
