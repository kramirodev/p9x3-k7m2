import { useContext, useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';

import { useApp } from '../state/app';
import { ScreenActiveContext, useTheme } from '../state/context';
import {
  BALANCE_EVENT_TTL_MS,
  TICKET_ANIMATION_MS,
  TICKET_ANT_MS,
  TICKET_CONTOUR_END_MS,
  TICKET_COUNT_DELAY_MS,
  TICKET_COUNT_MS,
  TICKET_DELTA_IN_DURATION_MS,
  TICKET_DELTA_IN_MS,
  TICKET_DELTA_OUT_MS,
  TICKET_FLIP_END_MS,
  TICKET_FLIP_MS,
  TICKET_FLIP_START_MS,
  TICKET_GHOST_ANGLES,
  TICKET_GHOST_OPACITY,
  TICKET_LIFTOFF_MS,
  TICKET_RING_MS,
  TICKET_RING_START_MS,
  TICKET_SETTLE_HALF_MS,
  TICKET_SETTLE_START_MS,
  TICKET_SQUASH_END_MS,
  TICKET_SQUASH_START_MS,
  ticketBlur,
} from '../state/ceremonies';
import { AnimatedCountText } from './ceremonyKit';
import { Icon } from './icons';
import { ceremonyMotion, useReducedMotion } from './motion';
import { Text } from './text';
import { displayFamily } from './theme';

type Sample = { ms: number; value: number };

function outCubic(u: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, u)), 3);
}

function inCubic(u: number): number {
  const v = Math.max(0, Math.min(1, u));
  return v * v * v;
}

function inOutCubic(u: number): number {
  const v = Math.max(0, Math.min(1, u));
  return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
}

function sampleRanges(totalMs: number, samples: readonly Sample[]) {
  const sorted = [...samples].sort((a, b) => a.ms - b.ms);
  const inputRange: number[] = [];
  const outputRange: number[] = [];
  for (const sample of sorted) {
    const ratio = totalMs > 0 ? Math.max(0, Math.min(1, sample.ms / totalMs)) : 1;
    if (inputRange.length > 0 && ratio <= inputRange[inputRange.length - 1]) {
      outputRange[outputRange.length - 1] = sample.value;
      continue;
    }
    inputRange.push(ratio);
    outputRange.push(sample.value);
  }
  if (inputRange.length === 0) {
    inputRange.push(0, 1);
    outputRange.push(0, 0);
  } else if (inputRange.length === 1) {
    if (inputRange[0] === 0) {
      inputRange.push(1);
      outputRange.push(outputRange[0]);
    } else {
      inputRange.unshift(0);
      outputRange.unshift(outputRange[0]);
    }
  }
  return { inputRange, outputRange };
}

function numberInterp(
  progress: Animated.Value,
  samples: readonly Sample[],
  totalMs = TICKET_ANIMATION_MS,
) {
  const { inputRange, outputRange } = sampleRanges(totalMs, samples);
  return progress.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
}

function degreeInterp(
  progress: Animated.Value,
  samples: readonly Sample[],
  totalMs = TICKET_ANIMATION_MS,
) {
  const { inputRange, outputRange } = sampleRanges(totalMs, samples);
  return progress.interpolate({
    inputRange,
    outputRange: outputRange.map((value) => `${value}deg`),
    extrapolate: 'clamp',
  });
}

function linearSamples(startMs: number, durationMs: number, from: number, to: number): Sample[] {
  return [0, 0.25, 0.5, 0.75, 1].map((fraction) => ({
    ms: startMs + durationMs * fraction,
    value: from + (to - from) * fraction,
  }));
}

function outCubicSamples(startMs: number, durationMs: number, from: number, to: number): Sample[] {
  return [0, 0.25, 0.5, 0.75, 1].map((fraction) => ({
    ms: startMs + durationMs * fraction,
    value: from + (to - from) * outCubic(fraction),
  }));
}

function inCubicSamples(startMs: number, durationMs: number, from: number, to: number): Sample[] {
  return [0, 0.25, 0.5, 0.75, 1].map((fraction) => ({
    ms: startMs + durationMs * fraction,
    value: from + (to - from) * inCubic(fraction),
  }));
}

/**
 * Cena 6 — gasto/ganho de ingresso (inline, sem overlay).
 *
 * Anima no bloco onde o saldo já aparece (pílula da Home, linha da Carteira) e
 * consome a fila `ticketEvents` somente quando a tela é a camada visível do
 * topo (`ScreenActiveContext`). Total 1,8 s (Q-122): antecipação, flip de moeda
 * com 2 ghosts e anel breve, contagem 260–900 ms + assentamento visual 1,08,
 * delta seco 300–460 ms, hold até 1500 ms e liftoff até 1800 ms. Toque durante
 * a animação mostra o saldo final na hora; reduced motion mostra o valor direto.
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
  const [ghostState, setGhostState] = useState<{
    id: number | null;
    on: boolean;
    done: boolean;
  }>({ id: null, on: false, done: false });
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

  // Ghosts do flip: montados durante o blur (~130 ms), desmontados em 440 ms.
  useEffect(() => {
    if (!animating || !matchingId) {
      return;
    }
    const startTimer = setTimeout(
      () => setGhostState({ id: matchingId, on: true, done: false }),
      130,
    );
    const endTimer = setTimeout(
      () => setGhostState({ id: matchingId, on: true, done: true }),
      TICKET_FLIP_END_MS,
    );
    return () => {
      clearTimeout(startTimer);
      clearTimeout(endTimer);
    };
  }, [animating, matchingId]);

  const skip = () => {
    if (animating && matchingId != null) {
      dismissRef.current(matchingId);
      return;
    }
    onPressIdle?.();
  };

  const movement = matches && head ? head.movement : null;
  const direction = movement?.direction ?? 'gain';
  const deltaText = movement?.label ?? '';
  const deltaColor = direction === 'gain' ? palette.limeDeep : palette.ink;

  // Moeda: antecipação 0–60 (1→0.92), flip 60–440 (rotateY 0→360°, squash
  // 1→1.16→1 no meio). Ghosts atrasados em −24°/−48° com envelope de blur.
  const flipMidMs = TICKET_FLIP_START_MS + TICKET_FLIP_MS / 2;
  const flipSpeedRatioAt = (ms: number): number => {
    if (ms <= TICKET_FLIP_START_MS || ms >= TICKET_FLIP_END_MS) {
      return 0;
    }
    const u = (ms - TICKET_FLIP_START_MS) / TICKET_FLIP_MS;
    return u < 0.5 ? 6 * u * u : 6 * (1 - u) * (1 - u);
  };
  const iconScale = animating
    ? numberInterp(progress, [
        { ms: 0, value: 1 },
        ...outCubicSamples(0, Math.max(1, TICKET_ANT_MS - 5), 1, 0.92),
        { ms: TICKET_ANT_MS, value: 0.92 },
        ...outCubicSamples(TICKET_FLIP_START_MS, flipMidMs - TICKET_FLIP_START_MS, 0.92, 1.16),
        ...outCubicSamples(flipMidMs, TICKET_FLIP_END_MS - flipMidMs, 1.16, 1),
        { ms: TICKET_ANIMATION_MS, value: 1 },
      ])
    : 1;
  const iconRotate = animating
    ? degreeInterp(progress, [
        { ms: 0, value: 0 },
        { ms: TICKET_FLIP_START_MS, value: 0 },
        ...Array.from({ length: 21 }, (_, index) => {
          const u = index / 20;
          return {
            ms: TICKET_FLIP_START_MS + TICKET_FLIP_MS * u,
            value: 360 * inOutCubic(u),
          };
        }),
        { ms: TICKET_ANIMATION_MS, value: 360 },
      ])
    : '0deg';
  const showGhosts = animating && ghostState.id === matchingId && ghostState.on && !ghostState.done;
  const ghostRotates = TICKET_GHOST_ANGLES.map((offset) =>
    degreeInterp(progress, [
      { ms: 0, value: offset },
      { ms: TICKET_FLIP_START_MS, value: offset },
      ...Array.from({ length: 21 }, (_, index) => {
        const u = index / 20;
        return {
          ms: TICKET_FLIP_START_MS + TICKET_FLIP_MS * u,
          value: 360 * inOutCubic(u) + offset,
        };
      }),
      { ms: TICKET_ANIMATION_MS, value: 360 + offset },
    ]),
  );
  const ghostOpacityTimes = new Set<number>([
    0,
    TICKET_FLIP_START_MS,
    TICKET_FLIP_END_MS,
    TICKET_FLIP_END_MS + 1,
    TICKET_ANIMATION_MS,
  ]);
  for (let ms = TICKET_FLIP_START_MS; ms <= TICKET_FLIP_END_MS; ms += 10) {
    ghostOpacityTimes.add(ms);
  }
  const ghostOpacities = TICKET_GHOST_OPACITY.map((baseOpacity) =>
    numberInterp(
      progress,
      [...ghostOpacityTimes]
        .sort((a, b) => a - b)
        .map((ms) => ({
          ms,
          value: baseOpacity * ticketBlur(flipSpeedRatioAt(ms), 1),
        })),
    ),
  );
  const ringScale = animating
    ? numberInterp(progress, [
        { ms: 0, value: 0.8 },
        { ms: TICKET_RING_START_MS, value: 0.8 },
        ...outCubicSamples(TICKET_RING_START_MS, TICKET_RING_MS, 0.8, 1.25),
        { ms: TICKET_ANIMATION_MS, value: 1.25 },
      ])
    : 1;
  const ringOpacity = animating
    ? numberInterp(progress, [
        { ms: 0, value: 0.55 },
        { ms: TICKET_RING_START_MS, value: 0.55 },
        ...linearSamples(TICKET_RING_START_MS, TICKET_RING_MS, 0.55, 0),
        { ms: TICKET_ANIMATION_MS, value: 0 },
      ])
    : 0;

  // Número: squash-pulse na Carteira (200–440) e assentamento visual 1,08
  // (900–1060, 80+80), nunca overshoot numérico.
  const settleStart = TICKET_SETTLE_START_MS;
  const settleMid = settleStart + TICKET_SETTLE_HALF_MS;
  const settleEnd = settleMid + TICKET_SETTLE_HALF_MS;
  const numberScaleSamples: Sample[] = [
    { ms: 0, value: 1 },
    { ms: TICKET_ANIMATION_MS, value: 1 },
    { ms: settleStart, value: 1 },
    { ms: settleMid, value: 1.08 },
    { ms: settleEnd, value: 1 },
  ];
  if (variant === 'row') {
    numberScaleSamples.push(
      { ms: TICKET_SQUASH_START_MS, value: 1 },
      {
        ms: TICKET_SQUASH_START_MS + (TICKET_SQUASH_END_MS - TICKET_SQUASH_START_MS) / 2,
        value: 1.06,
      },
      { ms: TICKET_SQUASH_END_MS, value: 1 },
    );
  }
  const numberScale = animating ? numberInterp(progress, numberScaleSamples) : 1;

  // Delta: entrada seca 300–460 (160 ms), parado até 1500 e liftoff até 1800.
  const deltaInStart = TICKET_DELTA_IN_MS;
  const deltaOutStart = TICKET_DELTA_OUT_MS;
  const deltaOutEnd = deltaOutStart + TICKET_LIFTOFF_MS;
  const deltaStartY = direction === 'spend' ? 8 : -8;
  const deltaOpacity = animating
    ? numberInterp(progress, [
        { ms: 0, value: 0 },
        { ms: deltaInStart, value: 0 },
        ...outCubicSamples(deltaInStart, TICKET_DELTA_IN_DURATION_MS, 0, 1),
        { ms: deltaOutStart, value: 1 },
        ...inCubicSamples(deltaOutStart, TICKET_LIFTOFF_MS, 1, 0),
        { ms: TICKET_ANIMATION_MS, value: 0 },
      ])
    : 0;
  const deltaY = animating
    ? numberInterp(progress, [
        { ms: 0, value: deltaStartY },
        { ms: deltaInStart, value: deltaStartY },
        ...outCubicSamples(deltaInStart, TICKET_DELTA_IN_DURATION_MS, deltaStartY, 0),
        { ms: deltaOutStart, value: 0 },
        ...inCubicSamples(deltaOutStart, TICKET_LIFTOFF_MS, 0, -6),
        { ms: deltaOutEnd, value: -6 },
        { ms: TICKET_ANIMATION_MS, value: -6 },
      ])
    : 0;
  const contourOpacity = animating
    ? numberInterp(progress, [
        { ms: 0, value: 0 },
        { ms: 120, value: 0.9 },
        { ms: 320, value: 0.9 },
        { ms: TICKET_CONTOUR_END_MS, value: 0 },
        { ms: TICKET_ANIMATION_MS, value: 0 },
      ])
    : 0;

  const countFrom = movement?.from ?? balance ?? 0;
  const countTo = balance ?? 0;
  const label = balance == null ? 'Carteira' : `${balance} ingressos`;

  const iconSize = variant === 'pill' ? 14 : 16;
  const renderIcon = () => (
    <View
      style={{
        width: iconSize,
        height: iconSize,
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
      }}
    >
      {showGhosts
        ? TICKET_GHOST_ANGLES.map((_angle, layerIndex) => (
            <Animated.View
              key={`ticket-ghost-${layerIndex}`}
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: iconSize,
                height: iconSize,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: ghostOpacities[layerIndex],
                transform: [{ perspective: 600 }, { rotateY: ghostRotates[layerIndex] }],
              }}
            >
              <Icon name="wallet" size={iconSize} color={palette.limeDeep} />
            </Animated.View>
          ))
        : null}
      <Animated.View
        style={{
          width: iconSize,
          height: iconSize,
          alignItems: 'center',
          justifyContent: 'center',
          backfaceVisibility: 'visible',
          transform: [{ perspective: 600 }, { rotateY: iconRotate }, { scale: iconScale }],
        }}
      >
        <Icon name="wallet" size={iconSize} color={palette.limeDeep} />
      </Animated.View>
      {animating ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: (iconSize - 26) / 2,
            top: (iconSize - 26) / 2,
            width: 26,
            height: 26,
            borderRadius: 13,
            borderWidth: 1.5,
            borderColor: palette.limeDeep,
            opacity: ringOpacity,
            transform: [{ scale: ringScale }],
          }}
        />
      ) : null}
    </View>
  );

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
        {renderIcon()}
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
          <Animated.View style={{ transform: [{ scale: numberScale }] }}>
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
          </Animated.View>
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
      {renderIcon()}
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
