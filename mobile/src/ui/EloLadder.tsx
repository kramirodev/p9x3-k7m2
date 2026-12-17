import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import {
  CEREMONY_TOUCH_MS,
  ELO_LADDER_TOP_DOWN,
  eloBlockTiming,
  eloLadderMove,
  type EloBlock,
  type EloTimingMode,
} from '../state/ceremonies';
import {
  CEREMONY_BG,
  CEREMONY_MUTED,
  CEREMONY_PAPER,
  CEREMONY_RED_STRONG,
  CeremonyKicker,
  ceremonyDisplay,
} from './ceremonyKit';
import { ceremonyMotion } from './motion';
import { Text } from './text';
import { ELO_ART } from './tierArt';

/**
 * Cena 2 (elo isolado) e bloco de elo da cena 1.
 *
 * O emblema é a figura central: ocupa ~74% da largura (Lenda ~82%) e a câmera
 * percorre a escada vertical com um único relógio mestre, desacelerando até o
 * novo elo. Tudo em `transform`/`opacity` no driver nativo, sem loop.
 */

type Sample = { ms: number; value: number };

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function sampleAt(samples: readonly Sample[], ms: number): number {
  if (samples.length === 0) {
    return 0;
  }
  if (ms <= samples[0].ms) {
    return samples[0].value;
  }
  const last = samples[samples.length - 1];
  if (ms >= last.ms) {
    return last.value;
  }
  for (let index = 1; index < samples.length; index += 1) {
    const a = samples[index - 1];
    const b = samples[index];
    if (ms <= b.ms) {
      const span = b.ms - a.ms;
      const ratio = span > 0 ? (ms - a.ms) / span : 1;
      return a.value + (b.value - a.value) * ratio;
    }
  }
  return last.value;
}

/** Interpolação nativa a partir de amostras em ms (relógio linear 0..totalMs). */
function interpolateSamples(
  clock: Animated.Value,
  totalMs: number,
  samples: readonly Sample[],
  extrapolate: 'clamp' | 'extend' = 'clamp',
): Animated.AnimatedInterpolation<number> {
  const sorted = [...samples].sort((a, b) => a.ms - b.ms);
  const inputRange: number[] = [];
  const outputRange: number[] = [];
  for (const sample of sorted) {
    const ratio = totalMs > 0 ? clamp01(sample.ms / totalMs) : 1;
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
  return clock.interpolate({ inputRange, outputRange, extrapolate });
}

const SWEEP_FRACTIONS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] as const;
const SWEEP_VALUES = [0, 0.025, 0.09, 0.21, 0.38, 0.58, 0.76, 0.89, 0.96, 0.99, 1] as const;
const RAMP_VALUES = [0, 0.006, 0.029, 0.071, 0.133, 0.218, 0.325, 0.456, 0.612, 0.793, 1] as const;

function cameraSamples(
  cameraMs: number,
  offsetStart: number,
  direction: EloBlock['direction'],
  lenda: boolean,
): Sample[] {
  if (cameraMs <= 0 || offsetStart === 0) {
    return [{ ms: 0, value: 0 }];
  }
  const curve = lenda ? RAMP_VALUES : SWEEP_VALUES;
  const samples: Sample[] = SWEEP_FRACTIONS.map((fraction, index) => ({
    ms: Math.round(cameraMs * fraction),
    value: offsetStart * (1 - curve[index]),
  }));
  if (!lenda && direction === 'down') {
    // Queda: o palco passa 10 dp do centro e volta em 200 ms.
    const overshoot = offsetStart > 0 ? -10 : 10;
    samples.push(
      { ms: cameraMs, value: 0 },
      { ms: cameraMs + 100, value: overshoot },
      { ms: cameraMs + 200, value: 0 },
    );
  }
  return samples;
}

function emblemLook(dist: number, rowStep: number): { opacity: number; scale: number } {
  const closeness = clamp01(1 - Math.abs(dist) / (rowStep * 0.55));
  return {
    opacity: 0.28 + 0.72 * closeness,
    scale: 0.86 + 0.14 * closeness,
  };
}

export function EloLadderView({
  block,
  mode = 'isolated',
  reduceMotion,
  run,
  accelerateTick,
  startAtFinal,
  onMoveDone,
}: {
  block: EloBlock;
  mode?: EloTimingMode;
  reduceMotion: boolean;
  /** `true` quando o movimento principal pode começar (após entrada do bloco). */
  run: boolean;
  /** Incrementa a cada toque que acelera o movimento atual até o resultado. */
  accelerateTick: number;
  /** `Pular`/versão calma: estado final estático direto. */
  startAtFinal: boolean;
  onMoveDone?: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const gradientId = `elo-band-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const compact = height < 700;

  const emblemD = Math.min(
    Math.max(236, Math.min(300, Math.round(width * 0.74))),
    Math.round(height * 0.42),
  );
  const lendaD = Math.min(
    Math.max(260, Math.min(330, Math.round(width * 0.82))),
    Math.round(height * 0.46),
  );
  const rowStep = compact ? 340 : 380;
  const anchorY = Math.round(height * (compact ? 0.43 : 0.44));

  const timing = useMemo(() => eloBlockTiming(block, mode), [block, mode]);
  const move = useMemo(
    () => eloLadderMove(block.fromKey, block.toKey),
    [block.fromKey, block.toKey],
  );
  const endIndex = move.endIndex;
  const startIndex = move.startIndex;
  const offsetStart = (endIndex - startIndex) * rowStep;
  const totalMs = Math.max(1, timing.moveMs);
  const cameraMs = timing.cameraMs;
  const isLenda = timing.lenda;
  const isDown = block.direction === 'down' && !isLenda;
  const fromPlacement = timing.fromPlacement;
  const endSize = isLenda ? lendaD : emblemD;
  const cameraEnd = cameraMs > 0 ? cameraMs : 0;
  const focusStart = fromPlacement ? timing.entryMs : Math.max(0, cameraEnd - 100);
  const focusEnd = totalMs;

  const staticFinal = reduceMotion || startAtFinal;
  const [clock] = useState(() => new Animated.Value(staticFinal ? 1 : 0));
  const onMoveDoneRef = useRef(onMoveDone);
  useEffect(() => {
    onMoveDoneRef.current = onMoveDone;
  }, [onMoveDone]);
  const accelRef = useRef(accelerateTick);
  useEffect(() => {
    accelRef.current = accelerateTick;
  }, [accelerateTick]);
  const motionIdRef = useRef(0);
  const prevAccelRef = useRef(accelerateTick);
  const completedRef = useRef(staticFinal);

  useEffect(() => {
    if (staticFinal) {
      motionIdRef.current += 1;
      completedRef.current = true;
      clock.stopAnimation();
      clock.setValue(1);
      return;
    }
    if (!run) {
      if (completedRef.current) {
        // Hold após a chegada: mantém o resultado parado.
        return;
      }
      motionIdRef.current += 1;
      clock.stopAnimation();
      clock.setValue(0);
      return;
    }
    const id = ++motionIdRef.current;
    if (accelRef.current > 0) {
      // Entrou acelerado pela transição: vai ao resultado em 240 ms.
      clock.stopAnimation();
      const fast = Animated.timing(clock, {
        toValue: 1,
        duration: CEREMONY_TOUCH_MS,
        easing: ceremonyMotion.touch,
        useNativeDriver: true,
      });
      fast.start(({ finished }) => {
        if (finished && id === motionIdRef.current) {
          completedRef.current = true;
          onMoveDoneRef.current?.();
        }
      });
      return () => fast.stop();
    }
    if (!completedRef.current) {
      clock.setValue(0);
    }
    const animation = Animated.timing(clock, {
      toValue: 1,
      duration: totalMs,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished && id === motionIdRef.current) {
        completedRef.current = true;
        onMoveDoneRef.current?.();
      }
    });
    return () => animation.stop();
  }, [clock, run, staticFinal, totalMs]);

  useEffect(() => {
    if (accelerateTick === prevAccelRef.current) {
      return;
    }
    prevAccelRef.current = accelerateTick;
    if (staticFinal || !run || accelerateTick <= 0) {
      return;
    }
    const id = ++motionIdRef.current;
    clock.stopAnimation();
    const fast = Animated.timing(clock, {
      toValue: 1,
      duration: isLenda ? 300 : CEREMONY_TOUCH_MS,
      easing: ceremonyMotion.touch,
      useNativeDriver: true,
    });
    fast.start(({ finished }) => {
      if (finished && id === motionIdRef.current) {
        completedRef.current = true;
        onMoveDoneRef.current?.();
      }
    });
    return () => fast.stop();
  }, [accelerateTick, clock, isLenda, run, staticFinal]);

  const hideBurst = staticFinal || accelerateTick > 0;

  // Câmera (translateY do palco inteiro).
  const camSamples = useMemo(
    () => cameraSamples(cameraMs, offsetStart, block.direction, isLenda),
    [block.direction, cameraMs, isLenda, offsetStart],
  );
  const cameraFullSamples = useMemo<Sample[]>(() => {
    const last = camSamples[camSamples.length - 1];
    if (!last || last.ms >= totalMs) {
      return camSamples;
    }
    return [...camSamples, { ms: totalMs, value: last.value }];
  }, [camSamples, totalMs]);
  const stageTranslateY = useMemo(
    () => interpolateSamples(clock, totalMs, cameraFullSamples),
    [cameraFullSamples, clock, totalMs],
  );

  // Amostras de tempo usadas para opacidade/escala dos emblemas.
  const lookTimes = useMemo(() => {
    const times = new Set<number>();
    times.add(0);
    if (!fromPlacement) {
      for (const sample of camSamples) {
        times.add(Math.min(totalMs, sample.ms));
      }
    }
    times.add(Math.min(totalMs, focusStart));
    times.add(Math.min(totalMs, Math.round((focusStart + focusEnd) / 2)));
    times.add(focusEnd);
    return [...times].sort((a, b) => a - b);
  }, [camSamples, focusEnd, focusStart, fromPlacement, totalMs]);

  const emblemAnims = ELO_LADDER_TOP_DOWN.map((key, index) => {
    const isEnd = index === endIndex;
    const size = key === 'lenda' ? lendaD : emblemD;
    const offset = (index - endIndex) * rowStep;
    if (isEnd && isLenda) {
      const ramp = timing.lendaRampMs ?? 1000;
      const opacity = interpolateSamples(clock, totalMs, [
        { ms: 0, value: 0 },
        { ms: Math.max(0, ramp - 140), value: 0 },
        { ms: ramp, value: 1 },
        { ms: totalMs, value: 1 },
      ]);
      const scale = interpolateSamples(clock, totalMs, [
        { ms: 0, value: 1 },
        { ms: Math.max(0, ramp - 80), value: 1 },
        { ms: ramp, value: 1.1 },
        { ms: ramp + 220, value: 0.94 },
        { ms: ramp + 650, value: 1 },
        { ms: totalMs, value: 1 },
      ]);
      return { key, index, size, isEnd, opacity, scale };
    }
    const opacitySamples: Sample[] = [];
    const scaleSamples: Sample[] = [];
    for (const time of lookTimes) {
      const translate = fromPlacement ? 0 : sampleAt(cameraFullSamples, time);
      const look =
        isEnd && fromPlacement
          ? { opacity: 0, scale: 0.86 }
          : emblemLook(offset + translate, rowStep);
      let opacity = look.opacity;
      let scale = look.scale;
      if (fromPlacement) {
        const entryRatio = clamp01(time / Math.max(1, timing.entryMs));
        opacity = entryRatio;
        scale = 0.86 + 0.14 * entryRatio;
      }
      if (isEnd && time >= focusStart) {
        opacity = 1;
        if (isDown) {
          const focusRatio = clamp01((time - focusStart) / Math.max(1, focusEnd - focusStart));
          opacity = 1 - 0.45 * focusRatio;
        }
        const focusRatio = clamp01((time - focusStart) / Math.max(1, focusEnd - focusStart));
        if (focusRatio <= 0) {
          scale = 0.92;
        } else if (focusRatio < 0.6) {
          scale = 0.92 + (1.015 - 0.92) * (focusRatio / 0.6);
        } else {
          scale = 1.015 - 0.015 * ((focusRatio - 0.6) / 0.4);
        }
      } else if (!isEnd && time >= focusStart) {
        opacity = isDown ? 0.24 : 0.12;
        scale = 0.86;
      }
      opacitySamples.push({ ms: time, value: opacity });
      scaleSamples.push({ ms: time, value: scale });
    }
    return {
      key,
      index,
      size,
      isEnd,
      opacity: interpolateSamples(clock, totalMs, opacitySamples),
      scale: interpolateSamples(clock, totalMs, scaleSamples),
    };
  });

  // Bloco de informação (entra só na chegada).
  const nameStart = isLenda ? (timing.lendaRampMs ?? 1000) + 900 : focusStart;
  const lineStart = isLenda ? (timing.lendaRampMs ?? 1000) + 1300 : focusStart + 100;
  const metaStart = isLenda ? (timing.lendaRampMs ?? 1000) + 1500 : focusStart + 120;
  const nameOpacity = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0 },
    { ms: nameStart, value: 0 },
    { ms: Math.min(totalMs, nameStart + 300), value: 1 },
    { ms: totalMs, value: 1 },
  ]);
  const nameTranslateY = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 10 },
    { ms: nameStart, value: 10 },
    { ms: Math.min(totalMs, nameStart + 300), value: 0 },
    { ms: totalMs, value: 0 },
  ]);
  const nameScale = isLenda
    ? interpolateSamples(clock, totalMs, [
        { ms: 0, value: 1.18 },
        { ms: nameStart, value: 1.18 },
        { ms: Math.min(totalMs, nameStart + 600), value: 1 },
        { ms: totalMs, value: 1 },
      ])
    : interpolateSamples(clock, totalMs, [
        { ms: 0, value: 1 },
        { ms: totalMs, value: 1 },
      ]);
  const lineScale = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0 },
    { ms: lineStart, value: 0 },
    { ms: Math.min(totalMs, lineStart + 320), value: 1 },
    { ms: totalMs, value: 1 },
  ]);
  const metaOpacity = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0 },
    { ms: metaStart, value: 0 },
    { ms: Math.min(totalMs, metaStart + 240), value: 1 },
    { ms: totalMs, value: 1 },
  ]);
  const veilOpacity = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0 },
    { ms: focusStart, value: 0 },
    { ms: focusEnd, value: 1 },
    { ms: totalMs, value: 1 },
  ]);

  // Lenda: halo, filete de tensão, raios e estrelas.
  const rampMs = timing.lendaRampMs ?? 1000;
  const haloOpacity = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0 },
    { ms: rampMs, value: 0 },
    { ms: rampMs + 450, value: 1 },
    { ms: rampMs + 1000, value: 1 },
    { ms: rampMs + 1500, value: 0.55 },
    { ms: rampMs + 1950, value: 0.9 },
    { ms: totalMs, value: 0.65 },
  ]);
  const tensionScaleX = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0 },
    { ms: rampMs, value: 1 },
    { ms: totalMs, value: 1 },
  ]);
  const tensionOpacity = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 1 },
    { ms: rampMs, value: 1 },
    { ms: Math.min(totalMs, rampMs + 200), value: 0 },
    { ms: totalMs, value: 0 },
  ]);
  const rayScale = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0.15 },
    { ms: rampMs + 450, value: 0.15 },
    { ms: Math.min(totalMs, rampMs + 910), value: 1 },
    { ms: totalMs, value: 1 },
  ]);
  const rayOpacity = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0 },
    { ms: rampMs + 450, value: 0 },
    { ms: rampMs + 650, value: 1 },
    { ms: rampMs + 1350, value: 0 },
    { ms: totalMs, value: 0 },
  ]);

  const directionLabel = isLenda
    ? 'SUBIU'
    : isDown
      ? 'DESCEU'
      : block.direction === 'up'
        ? 'SUBIU'
        : 'SUBIU';
  const showRed = !isDown;
  const centerX = width / 2;
  const infoTop = anchorY + endSize / 2 + (isLenda ? 10 : 18);
  const bandTop = Math.max(0, infoTop - 30);
  const bandHeight = Math.max(120, height - bandTop);
  const rayLengths = compact ? [96, 132] : [112, 150];
  const starSizes = [10, 12, 14, 16, 10, 14, 12, 16, 10, 12];

  const accessibilityLabel = `Escada de divisões. Nova divisão: ${block.label}. ${block.op} OP. ${directionLabel}.`;

  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      style={[styles.root, { backgroundColor: CEREMONY_BG }]}
    >
      <View style={{ position: 'absolute', left: 20, top: compact ? 54 : 62 }}>
        <CeremonyKicker lineColor={showRed ? CEREMONY_RED_STRONG : CEREMONY_MUTED}>
          Divisão
        </CeremonyKicker>
      </View>

      {/* Palco da escada: só a câmera se move. */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { transform: [{ translateY: stageTranslateY }] }]}
      >
        {emblemAnims.map((emblem) => (
          <Animated.View
            key={emblem.key}
            style={{
              position: 'absolute',
              left: centerX - emblem.size / 2,
              top: anchorY + (emblem.index - endIndex) * rowStep - emblem.size / 2,
              width: emblem.size,
              height: emblem.size,
              opacity: emblem.opacity,
              transform: [{ scale: emblem.scale }],
            }}
          >
            <Image
              source={ELO_ART[emblem.key]}
              style={{ width: emblem.size, height: emblem.size }}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
            {emblem.isEnd && isDown ? (
              <View
                style={[
                  StyleSheet.absoluteFill,
                  { borderRadius: emblem.size / 2, overflow: 'hidden' },
                ]}
              >
                <Animated.View
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    borderRadius: emblem.size / 2,
                    backgroundColor: 'rgba(161,161,170,0.28)',
                    opacity: veilOpacity,
                  }}
                />
              </View>
            ) : null}
          </Animated.View>
        ))}
      </Animated.View>

      {/* Faixa de apoio preta em gradiente para o texto não competir com o vizinho. */}
      <View
        pointerEvents="none"
        style={{ position: 'absolute', left: 0, right: 0, top: bandTop, height: bandHeight }}
      >
        <Svg width="100%" height={bandHeight} preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={CEREMONY_BG} stopOpacity="0" />
              <Stop offset="0.18" stopColor={CEREMONY_BG} stopOpacity="0.92" />
              <Stop offset="0.32" stopColor={CEREMONY_BG} stopOpacity="1" />
              <Stop offset="1" stopColor={CEREMONY_BG} stopOpacity="1" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${gradientId})`} />
        </Svg>
      </View>

      {isLenda ? (
        <>
          {/* Halo em círculos concêntricos. */}
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: centerX - (lendaD * 1.25) / 2,
              top: anchorY - (lendaD * 1.25) / 2,
              width: lendaD * 1.25,
              height: lendaD * 1.25,
              borderRadius: (lendaD * 1.25) / 2,
              borderWidth: 1,
              borderColor: 'rgba(245,245,247,0.18)',
              opacity: haloOpacity,
            }}
          />
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: centerX - (lendaD * 1.1) / 2,
              top: anchorY - (lendaD * 1.1) / 2,
              width: lendaD * 1.1,
              height: lendaD * 1.1,
              borderRadius: (lendaD * 1.1) / 2,
              borderWidth: 2,
              borderColor: 'rgba(239,68,68,0.55)',
              opacity: haloOpacity,
            }}
          />
          {/* 12 raios finos (2 dp), alternando papel e vermelho. */}
          {!hideBurst
            ? Array.from({ length: 12 }, (_, index) => {
                const angle = index * 30;
                const length = rayLengths[index % 2];
                return (
                  <Animated.View
                    key={`ray-${index}`}
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      left: centerX - 1,
                      top: anchorY - length,
                      width: 2,
                      height: length,
                      backgroundColor: index % 2 === 0 ? CEREMONY_PAPER : CEREMONY_RED_STRONG,
                      transformOrigin: 'center bottom',
                      opacity: rayOpacity,
                      transform: [{ rotate: `${angle}deg` }, { scaleY: rayScale }],
                    }}
                  />
                );
              })
            : null}
          {/* 10 estrelas de quatro pontas voando para fora, um único disparo. */}
          {!hideBurst
            ? starSizes.map((size, index) => {
                const angle = ((index * 36 + 8) * Math.PI) / 180;
                const startRadius = 0.33 * lendaD;
                const endRadius = 0.62 * lendaD;
                const startMs = rampMs + 450 + index * 45;
                const endMs = Math.min(totalMs, startMs + 700);
                const midMs = Math.min(endMs, startMs + 350);
                const opacity = interpolateSamples(clock, totalMs, [
                  { ms: 0, value: 0 },
                  { ms: startMs, value: 0 },
                  { ms: midMs, value: 1 },
                  { ms: endMs, value: 0 },
                  { ms: totalMs, value: 0 },
                ]);
                const translateX = interpolateSamples(clock, totalMs, [
                  { ms: 0, value: startRadius * Math.cos(angle) },
                  { ms: startMs, value: startRadius * Math.cos(angle) },
                  { ms: endMs, value: endRadius * Math.cos(angle) },
                  { ms: totalMs, value: endRadius * Math.cos(angle) },
                ]);
                const translateY = interpolateSamples(clock, totalMs, [
                  { ms: 0, value: startRadius * Math.sin(angle) },
                  { ms: startMs, value: startRadius * Math.sin(angle) },
                  { ms: endMs, value: endRadius * Math.sin(angle) },
                  { ms: totalMs, value: endRadius * Math.sin(angle) },
                ]);
                const rotate = interpolateSamples(clock, totalMs, [
                  { ms: 0, value: 0 },
                  { ms: startMs, value: 0 },
                  { ms: endMs, value: 45 },
                  { ms: totalMs, value: 45 },
                ]);
                const barColor = index % 2 === 0 ? CEREMONY_PAPER : CEREMONY_RED_STRONG;
                return (
                  <Animated.View
                    key={`star-${index}`}
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      left: centerX - size / 2,
                      top: anchorY - size / 2,
                      width: size,
                      height: size,
                      opacity,
                      transform: [
                        { translateX },
                        { translateY },
                        {
                          rotate: rotate.interpolate({
                            inputRange: [0, 45],
                            outputRange: ['0deg', '45deg'],
                          }),
                        },
                      ],
                    }}
                  >
                    <View
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        top: size / 2 - 0.75,
                        height: 1.5,
                        backgroundColor: barColor,
                      }}
                    />
                    <View
                      style={{
                        position: 'absolute',
                        top: 0,
                        bottom: 0,
                        left: size / 2 - 0.75,
                        width: 1.5,
                        backgroundColor: barColor,
                      }}
                    />
                  </Animated.View>
                );
              })
            : null}
          {/* Filete de tensão na base durante a rampa. */}
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: insets.bottom + 20,
              height: 2,
              backgroundColor: CEREMONY_RED_STRONG,
              opacity: tensionOpacity,
              transform: [{ scaleX: tensionScaleX }],
            }}
          />
        </>
      ) : null}

      {/* Bloco de informação da divisão (fixo; entra só na chegada). */}
      {isLenda ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 20,
            right: 20,
            top: infoTop,
            alignItems: 'center',
          }}
        >
          <Animated.View
            style={{
              opacity: nameOpacity,
              transform: [{ translateY: nameTranslateY }, { scale: nameScale }],
            }}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.05}
              style={[
                ceremonyDisplay,
                {
                  fontSize: compact ? 76 : 92,
                  lineHeight: compact ? 68 : 84,
                  letterSpacing: -1.5,
                  textTransform: 'uppercase',
                  textAlign: 'center',
                  color: CEREMONY_PAPER,
                },
              ]}
            >
              Lenda
            </Text>
          </Animated.View>
          <Animated.View
            style={{
              width: 96,
              height: 3,
              marginTop: 6,
              backgroundColor: CEREMONY_RED_STRONG,
              transformOrigin: 'left center',
              transform: [{ scaleX: lineScale }],
            }}
          />
          <Animated.View
            style={{
              marginTop: 10,
              alignItems: 'center',
              gap: 4,
              opacity: metaOpacity,
            }}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={{
                fontSize: compact ? 13 : 14,
                lineHeight: 18,
                fontWeight: '800',
                letterSpacing: 1.2,
                color: CEREMONY_PAPER,
                fontVariant: ['tabular-nums'],
              }}
            >
              {`${block.op} OP`}
            </Text>
            <Text
              maxFontSizeMultiplier={1.2}
              style={{
                fontSize: compact ? 11 : 12,
                lineHeight: 15,
                fontWeight: '800',
                letterSpacing: 1.3,
                color: CEREMONY_PAPER,
              }}
            >
              SUBIU
            </Text>
          </Animated.View>
        </View>
      ) : (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 20,
            right: 20,
            top: infoTop,
            alignItems: 'center',
          }}
        >
          <Animated.View
            style={{
              opacity: nameOpacity,
              transform: [{ translateY: nameTranslateY }],
            }}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.62}
              maxFontSizeMultiplier={1.05}
              style={[
                ceremonyDisplay,
                {
                  fontSize: compact ? 44 : 52,
                  lineHeight: compact ? 40 : 48,
                  letterSpacing: -0.8,
                  textTransform: 'uppercase',
                  textAlign: 'center',
                  color: isDown ? 'rgba(245,245,247,0.85)' : CEREMONY_PAPER,
                },
              ]}
            >
              {block.label}
            </Text>
          </Animated.View>
          {showRed ? (
            <Animated.View
              style={{
                width: 118,
                height: 3,
                marginTop: 6,
                backgroundColor: CEREMONY_RED_STRONG,
                transformOrigin: 'left center',
                transform: [{ scaleX: lineScale }],
              }}
            />
          ) : (
            <View style={{ height: 9 }} />
          )}
          <Animated.View
            style={{
              marginTop: 8,
              alignItems: 'center',
              gap: 4,
              opacity: metaOpacity,
            }}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={{
                fontSize: compact ? 13 : 14,
                lineHeight: 18,
                fontWeight: '800',
                letterSpacing: 1.2,
                color: isDown ? CEREMONY_MUTED : CEREMONY_PAPER,
                fontVariant: ['tabular-nums'],
              }}
            >
              {`${block.op} OP`}
            </Text>
            <Text
              maxFontSizeMultiplier={1.2}
              style={{
                fontSize: compact ? 11 : 12,
                lineHeight: 15,
                fontWeight: '800',
                letterSpacing: 1.3,
                color: isDown ? CEREMONY_MUTED : CEREMONY_PAPER,
              }}
            >
              {directionLabel}
            </Text>
          </Animated.View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
});
