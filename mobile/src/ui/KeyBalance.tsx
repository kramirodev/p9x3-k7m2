import { useContext, useEffect, useRef, useState } from 'react';
import { Animated, Pressable, View } from 'react-native';

import { useApp } from '../state/app';
import { ScreenActiveContext, useTheme } from '../state/context';
import {
  BALANCE_EVENT_TTL_MS,
  KEY_GAIN_COUNT_DELAY_MS,
  KEY_GAIN_COUNT_MS,
  KEY_GAIN_COUNT_SETTLE_MS,
  KEY_GAIN_COUNT_SETTLE_START_MS,
  KEY_GAIN_DELTA_IN_DURATION_MS,
  KEY_GAIN_DELTA_IN_MS,
  KEY_GAIN_DELTA_LIFTOFF_END_MS,
  KEY_GAIN_DELTA_OUT_MS,
  KEY_GAIN_HITSTOP_END_MS,
  KEY_GAIN_HITSTOP_START_MS,
  KEY_GAIN_LIFTOFF_MS,
  KEY_GAIN_MS,
  KEY_GAIN_RING_END_MS,
  KEY_GAIN_SETTLE_END_MS,
  KEY_GAIN_TURN_MS,
  KEY_GHOST_OPACITY,
  KEY_HELD_HITSTOP_END_MS,
  KEY_HELD_LABEL_END_MS,
  KEY_HELD_LABEL_IN_MS,
  KEY_HELD_LABEL_OUT_END_MS,
  KEY_HELD_LABEL_OUT_MS,
  KEY_HELD_MS,
  KEY_HELD_RETURN_END_MS,
  KEY_HELD_RING_END_MS,
  KEY_HELD_TURN_MS,
  KEY_SPEND_COUNT_DELAY_MS,
  KEY_SPEND_COUNT_MS,
  KEY_SPEND_DELTA_HOLD_END_MS,
  KEY_SPEND_DELTA_IN_DURATION_MS,
  KEY_SPEND_DELTA_IN_MS,
  KEY_SPEND_DELTA_LIFTOFF_END_MS,
  KEY_SPEND_HITSTOP_END_MS,
  KEY_SPEND_LIFTOFF_MS,
  KEY_SPEND_MS,
  KEY_SPEND_RETURN_END_MS,
  KEY_SPEND_RING_END_MS,
  KEY_SPEND_SETTLE_MS,
  KEY_SPEND_SETTLE_START_MS,
  KEY_SPEND_SQUASH_PEAK_MS,
  KEY_TURN_MS,
  keyBlur,
  keyGhostAngles,
  type KeyMovement,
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

function numberInterp(progress: Animated.Value, totalMs: number, samples: readonly Sample[]) {
  const { inputRange, outputRange } = sampleRanges(totalMs, samples);
  return progress.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
}

function degreeInterp(progress: Animated.Value, totalMs: number, samples: readonly Sample[]) {
  const { inputRange, outputRange } = sampleRanges(totalMs, samples);
  return progress.interpolate({
    inputRange,
    outputRange: outputRange.map((value) => `${value}deg`),
    extrapolate: 'clamp',
  });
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

function linearSamples(startMs: number, durationMs: number, from: number, to: number): Sample[] {
  return [0, 0.25, 0.5, 0.75, 1].map((fraction) => ({
    ms: startMs + durationMs * fraction,
    value: from + (to - from) * fraction,
  }));
}

function shapeSamples(
  startMs: number,
  durationMs: number,
  from: number,
  to: number,
  steps: number,
  ease: (u: number) => number,
): Sample[] {
  return Array.from({ length: steps + 1 }, (_, index) => {
    const u = index / steps;
    return {
      ms: startMs + durationMs * u,
      value: from + (to - from) * ease(u),
    };
  });
}

/**
 * Seção 7 — chave de lobby (inline, sem overlay).
 *
 * Um componente só para Home (`pill`), Criar lobby (`chip`) e Chaves de lobby
 * (`card`). O saldo exibido é sempre o confirmado (`lobbyKeysBalance`) e a
 * animação nasce do evento `keyEvents` consumido pela camada visível
 * (`ScreenActiveContext`). Q-122: 3 ghosts de rotação do ícone `key`, hit-stop
 * no clique (70 ms gasta / 50 ms ganha), volta com pulso 1,12 + anel breve,
 * contagem com assentamento visual 1,07, delta seco + hold + liftoff; held
 * mantém só o rótulo, sem contagem e sem delta. Toque durante a animação mostra
 * o saldo final.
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
  const [ghostState, setGhostState] = useState<{
    id: number | null;
    on: boolean;
    done: boolean;
  }>({ id: null, on: false, done: false });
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
  const direction = movement?.direction ?? 'gain';
  const totalMs =
    direction === 'held' ? KEY_HELD_MS : direction === 'spend' ? KEY_SPEND_MS : KEY_GAIN_MS;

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
  }, [animating, matchingId, progress, totalMs]);

  // 3 ghosts de rotação: montados durante o giro, desmontados no fim do giro
  // (gasta/reservada 720 ms; ganha 560 ms) — bem antes do clique/hold.
  useEffect(() => {
    if (!animating || !matchingId) {
      return;
    }
    const isGain = direction === 'gain';
    const startTimer = setTimeout(
      () => setGhostState({ id: matchingId, on: true, done: false }),
      isGain ? 70 : 250,
    );
    const endMs = isGain ? KEY_GAIN_TURN_MS : direction === 'held' ? KEY_HELD_TURN_MS : KEY_TURN_MS;
    const endTimer = setTimeout(
      () => setGhostState({ id: matchingId, on: true, done: true }),
      endMs,
    );
    return () => {
      clearTimeout(startTimer);
      clearTimeout(endTimer);
    };
  }, [animating, direction, matchingId]);

  const skip = () => {
    if (animating && matchingId != null) {
      dismissRef.current(matchingId);
      return;
    }
    onPressIdle?.();
  };

  const isSpendLike = direction === 'spend' || direction === 'held';
  const turnEndMs = isSpendLike
    ? direction === 'held'
      ? KEY_HELD_TURN_MS
      : KEY_TURN_MS
    : KEY_GAIN_TURN_MS;
  const hitStopEndMs = isSpendLike
    ? direction === 'held'
      ? KEY_HELD_HITSTOP_END_MS
      : KEY_SPEND_HITSTOP_END_MS
    : KEY_GAIN_HITSTOP_END_MS;
  const returnEndMs = isSpendLike
    ? direction === 'held'
      ? KEY_HELD_RETURN_END_MS
      : KEY_SPEND_RETURN_END_MS
    : 0;

  // Rotação do ícone: gasta/reservada (0→−18° em 220 ms, −18°→+90° em 500 ms
  // ease-in-out, hit-stop em +90°, volta +90°→0° em 200 ms) ou ganha
  // (0→360° em 560 ms ease-out cúbico).
  const rotateSamples: Sample[] = isSpendLike
    ? [
        { ms: 0, value: 0 },
        ...outCubicSamples(0, 220, 0, -18),
        ...shapeSamples(220, turnEndMs - 220, -18, 90, 20, inOutCubic),
        { ms: turnEndMs, value: 90 },
        { ms: hitStopEndMs, value: 90 },
        ...outCubicSamples(hitStopEndMs, returnEndMs - hitStopEndMs, 90, 0),
        { ms: returnEndMs, value: 0 },
        { ms: totalMs, value: 0 },
      ]
    : [
        { ms: 0, value: 0 },
        ...shapeSamples(0, KEY_GAIN_TURN_MS, 0, 360, 20, outCubic),
        { ms: KEY_GAIN_TURN_MS, value: 360 },
        { ms: totalMs, value: 360 },
      ];
  const iconRotate = animating ? degreeInterp(progress, totalMs, rotateSamples) : '0deg';

  // Escala: gasta/reservada antecipação 1→1.18, gira de volta a 1, clique
  // congela, volta com pulso 1→1.12→1 (80+120 ms); ganha entra 0.7→1.12 em
  // 560 ms, hit-stop 50 ms, assenta 1.12→1 em 90 ms.
  const scaleSamples: Sample[] = isSpendLike
    ? [
        { ms: 0, value: 1 },
        ...outCubicSamples(0, 220, 1, 1.18),
        { ms: 220, value: 1.18 },
        ...shapeSamples(220, turnEndMs - 220, 1.18, 1, 10, inOutCubic),
        { ms: turnEndMs, value: 1 },
        { ms: hitStopEndMs, value: 1 },
        ...outCubicSamples(hitStopEndMs, 80, 1, 1.12),
        ...shapeSamples(KEY_SPEND_SQUASH_PEAK_MS, 120, 1.12, 1, 4, inOutCubic),
        { ms: returnEndMs, value: 1 },
        { ms: totalMs, value: 1 },
      ]
    : [
        { ms: 0, value: 0.7 },
        ...outCubicSamples(0, KEY_GAIN_TURN_MS, 0.7, 1.12),
        { ms: KEY_GAIN_HITSTOP_START_MS, value: 1.12 },
        { ms: KEY_GAIN_HITSTOP_END_MS, value: 1.12 },
        ...shapeSamples(
          KEY_GAIN_HITSTOP_END_MS,
          KEY_GAIN_SETTLE_END_MS - KEY_GAIN_HITSTOP_END_MS,
          1.12,
          1,
          4,
          inOutCubic,
        ),
        { ms: KEY_GAIN_SETTLE_END_MS, value: 1 },
        { ms: totalMs, value: 1 },
      ];
  const iconScale = animating ? numberInterp(progress, totalMs, scaleSamples) : 1;

  const showGhosts = animating && ghostState.id === matchingId && ghostState.on && !ghostState.done;
  const ghostAngles = [1, 2, 3].map((layer) =>
    keyGhostAngles(direction === 'gain' ? 'gain' : direction === 'held' ? 'held' : 'spend', layer),
  );
  const ghostRotates = ghostAngles.map((offset) =>
    degreeInterp(
      progress,
      totalMs,
      rotateSamples.map((sample) => ({ ms: sample.ms, value: sample.value + offset })),
    ),
  );
  const ghostBlurAt = (ms: number): number => {
    if (isSpendLike) {
      if (ms <= 220 || ms >= turnEndMs) {
        return 0;
      }
      const u = (ms - 220) / 500;
      const ratio = u < 0.5 ? 6 * u * u : 6 * (1 - u) * (1 - u);
      return keyBlur(ratio, 1);
    }
    if (ms <= 0 || ms >= KEY_GAIN_TURN_MS) {
      return 0;
    }
    const u = ms / KEY_GAIN_TURN_MS;
    return keyBlur(3 * (1 - u) * (1 - u), 1);
  };
  const ghostTimes = new Set<number>([0, 1, totalMs]);
  if (isSpendLike) {
    ghostTimes.add(220);
    ghostTimes.add(turnEndMs);
    ghostTimes.add(turnEndMs + 1);
    for (let ms = 230; ms <= turnEndMs; ms += 10) {
      ghostTimes.add(ms);
    }
  } else {
    ghostTimes.add(KEY_GAIN_TURN_MS);
    ghostTimes.add(KEY_GAIN_TURN_MS + 1);
    for (let ms = 10; ms <= KEY_GAIN_TURN_MS; ms += 10) {
      ghostTimes.add(ms);
    }
  }
  const sortedGhostTimes = [...ghostTimes].filter((ms) => ms >= 0).sort((a, b) => a - b);
  const ghostOpacities = KEY_GHOST_OPACITY.map((baseOpacity) =>
    numberInterp(
      progress,
      totalMs,
      sortedGhostTimes.map((ms) => ({
        ms,
        value: baseOpacity * ghostBlurAt(ms),
      })),
    ),
  );

  // Anel breve (1,5 dp no acento): gasta/reservada 790–1010; ganha 560–780.
  const ringStartMs = isSpendLike
    ? direction === 'held'
      ? KEY_HELD_HITSTOP_END_MS
      : KEY_SPEND_HITSTOP_END_MS
    : KEY_GAIN_HITSTOP_START_MS;
  const ringEndMs = isSpendLike
    ? direction === 'held'
      ? KEY_HELD_RING_END_MS
      : KEY_SPEND_RING_END_MS
    : KEY_GAIN_RING_END_MS;
  const ringDuration = Math.max(1, ringEndMs - ringStartMs);
  const ringScale = animating
    ? numberInterp(progress, totalMs, [
        { ms: 0, value: 1 },
        { ms: ringStartMs, value: 1 },
        ...outCubicSamples(ringStartMs, ringDuration, 1, 1.3),
        { ms: totalMs, value: 1.3 },
      ])
    : 1;
  const ringOpacity = animating
    ? numberInterp(progress, totalMs, [
        { ms: 0, value: 0.6 },
        { ms: ringStartMs, value: 0.6 },
        ...linearSamples(ringStartMs, ringDuration, 0.6, 0),
        { ms: totalMs, value: 0 },
      ])
    : 0;

  // Número: contagem (gasta 790–1300; ganha 250–900) + assentamento visual
  // 1→1.07→1 (gasta 1300–1460; ganha 900–1060), nunca overshoot numérico.
  let deltaOpacity: Animated.AnimatedInterpolation<number> | number = 0;
  let deltaY: Animated.AnimatedInterpolation<number> | number = 0;
  if (animating && movement) {
    if (direction === 'spend') {
      deltaOpacity = numberInterp(progress, totalMs, [
        { ms: 0, value: 0 },
        { ms: KEY_SPEND_DELTA_IN_MS, value: 0 },
        ...outCubicSamples(KEY_SPEND_DELTA_IN_MS, KEY_SPEND_DELTA_IN_DURATION_MS, 0, 1),
        { ms: KEY_SPEND_DELTA_HOLD_END_MS, value: 1 },
        ...inCubicSamples(KEY_SPEND_DELTA_HOLD_END_MS, KEY_SPEND_LIFTOFF_MS, 1, 0),
        { ms: KEY_SPEND_DELTA_LIFTOFF_END_MS, value: 0 },
        { ms: totalMs, value: 0 },
      ]);
      deltaY = numberInterp(progress, totalMs, [
        { ms: 0, value: 8 },
        { ms: KEY_SPEND_DELTA_IN_MS, value: 8 },
        ...outCubicSamples(KEY_SPEND_DELTA_IN_MS, KEY_SPEND_DELTA_IN_DURATION_MS, 8, 0),
        { ms: KEY_SPEND_DELTA_HOLD_END_MS, value: 0 },
        ...inCubicSamples(KEY_SPEND_DELTA_HOLD_END_MS, KEY_SPEND_LIFTOFF_MS, 0, -6),
        { ms: KEY_SPEND_DELTA_LIFTOFF_END_MS, value: -6 },
        { ms: totalMs, value: -6 },
      ]);
    } else if (direction === 'held') {
      deltaOpacity = numberInterp(progress, totalMs, [
        { ms: 0, value: 0 },
        { ms: KEY_HELD_LABEL_IN_MS, value: 0 },
        ...outCubicSamples(
          KEY_HELD_LABEL_IN_MS,
          KEY_HELD_LABEL_END_MS - KEY_HELD_LABEL_IN_MS,
          0,
          1,
        ),
        { ms: KEY_HELD_LABEL_OUT_MS, value: 1 },
        ...inCubicSamples(
          KEY_HELD_LABEL_OUT_MS,
          KEY_HELD_LABEL_OUT_END_MS - KEY_HELD_LABEL_OUT_MS,
          1,
          0,
        ),
        { ms: KEY_HELD_LABEL_OUT_END_MS, value: 0 },
        { ms: totalMs, value: 0 },
      ]);
      deltaY = numberInterp(progress, totalMs, [
        { ms: 0, value: 8 },
        { ms: KEY_HELD_LABEL_IN_MS, value: 8 },
        ...outCubicSamples(
          KEY_HELD_LABEL_IN_MS,
          KEY_HELD_LABEL_END_MS - KEY_HELD_LABEL_IN_MS,
          8,
          0,
        ),
        { ms: KEY_HELD_LABEL_OUT_MS, value: 0 },
        ...inCubicSamples(
          KEY_HELD_LABEL_OUT_MS,
          KEY_HELD_LABEL_OUT_END_MS - KEY_HELD_LABEL_OUT_MS,
          0,
          -6,
        ),
        { ms: KEY_HELD_LABEL_OUT_END_MS, value: -6 },
        { ms: totalMs, value: -6 },
      ]);
    } else {
      deltaOpacity = numberInterp(progress, totalMs, [
        { ms: 0, value: 0 },
        { ms: KEY_GAIN_DELTA_IN_MS, value: 0 },
        ...outCubicSamples(KEY_GAIN_DELTA_IN_MS, KEY_GAIN_DELTA_IN_DURATION_MS, 0, 1),
        { ms: KEY_GAIN_DELTA_OUT_MS, value: 1 },
        ...inCubicSamples(KEY_GAIN_DELTA_OUT_MS, KEY_GAIN_LIFTOFF_MS, 1, 0),
        { ms: KEY_GAIN_DELTA_LIFTOFF_END_MS, value: 0 },
        { ms: totalMs, value: 0 },
      ]);
      deltaY = numberInterp(progress, totalMs, [
        { ms: 0, value: -8 },
        { ms: KEY_GAIN_DELTA_IN_MS, value: -8 },
        ...outCubicSamples(KEY_GAIN_DELTA_IN_MS, KEY_GAIN_DELTA_IN_DURATION_MS, -8, 0),
        { ms: KEY_GAIN_DELTA_OUT_MS, value: 0 },
        ...inCubicSamples(KEY_GAIN_DELTA_OUT_MS, KEY_GAIN_LIFTOFF_MS, 0, -6),
        { ms: KEY_GAIN_DELTA_LIFTOFF_END_MS, value: -6 },
        { ms: totalMs, value: -6 },
      ]);
    }
  }
  const heldState = direction === 'held';
  const countActive = animating && !heldState && balance != null;
  const countFrom = movement?.from ?? balance ?? 0;
  const countTo = direction === 'held' ? (balance ?? 0) : (movement?.to ?? balance ?? 0);
  const countDuration = direction === 'spend' ? KEY_SPEND_COUNT_MS : KEY_GAIN_COUNT_MS;
  const countDelay = direction === 'spend' ? KEY_SPEND_COUNT_DELAY_MS : KEY_GAIN_COUNT_DELAY_MS;
  const countSettleStart =
    direction === 'spend' ? KEY_SPEND_SETTLE_START_MS : KEY_GAIN_COUNT_SETTLE_START_MS;
  const countSettleDur = direction === 'spend' ? KEY_SPEND_SETTLE_MS : KEY_GAIN_COUNT_SETTLE_MS;
  const numberScale =
    animating && !heldState
      ? numberInterp(progress, totalMs, [
          { ms: 0, value: 1 },
          { ms: totalMs, value: 1 },
          { ms: countSettleStart, value: 1 },
          { ms: countSettleStart + countSettleDur / 2, value: 1.07 },
          { ms: countSettleStart + countSettleDur, value: 1 },
        ])
      : 1;

  const deltaText = movement ? movement.label : '';
  const deltaDetail = movement?.detail ?? null;
  const deltaColor = direction === 'held' ? palette.ink : palette.limeDeep;
  const label = balance == null ? 'Chaves' : balance === 1 ? '1 chave' : `${balance} chaves`;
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

  const isPill = variant === 'pill';
  const iconSize = variant === 'card' ? 38 : isPill ? 14 : 16;
  const ringSize = iconSize + 12;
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
        ? ghostRotates.map((ghostRotate, layerIndex) => (
            <Animated.View
              key={`key-ghost-${layerIndex}`}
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
                transform: [{ rotate: ghostRotate }, { scale: iconScale }],
              }}
            >
              <Icon name="key" size={iconSize} color={palette.limeDeep} />
            </Animated.View>
          ))
        : null}
      <Animated.View
        style={{
          width: iconSize,
          height: iconSize,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ rotate: iconRotate }, { scale: iconScale }],
        }}
      >
        <Icon name="key" size={iconSize} color={palette.limeDeep} />
      </Animated.View>
      {animating ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: (iconSize - ringSize) / 2,
            top: (iconSize - ringSize) / 2,
            width: ringSize,
            height: ringSize,
            borderRadius: ringSize / 2,
            borderWidth: 1.5,
            borderColor: palette.limeDeep,
            opacity: ringOpacity,
            transform: [{ scale: ringScale }],
          }}
        />
      ) : null}
    </View>
  );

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
          <Animated.View
            style={{
              flexDirection: 'row',
              alignItems: 'baseline',
              gap: 8,
              transform: [{ scale: numberScale }],
            }}
          >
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
          </Animated.View>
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
        {renderIcon()}
      </View>
    );
  }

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
      {renderIcon()}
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
        <Animated.View style={{ transform: [{ scale: numberScale }] }}>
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
        </Animated.View>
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
