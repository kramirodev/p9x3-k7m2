import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import {
  CEREMONY_TOUCH_MS,
  ELO_LADDER_TOP_DOWN,
  eloBlockTiming,
  eloDirectionWord,
  eloLadderMove,
  eloStageOpacity,
  eloStageScale,
  lendaPosterLayout,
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
 * Subida/queda: o emblema é a figura central (~74% da largura), a câmera
 * percorre a escada num palco recortado com máscaras pretas de 56 dp, e a
 * opacidade cai a 0 a um degrau de distância (sem resquício de vizinho).
 *
 * Lenda (seção 2.5): cartaz "MANCHETE" — manchete Anton em 3 fatias que
 * travam, faixa vermelha que inverte o terço médio para negativo, emblema
 * carimbado e metadados. Sem halo, raios, estrelas, brilho ou loops.
 */

type Sample = { ms: number; value: number };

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
  return clock.interpolate({ inputRange, outputRange, extrapolate });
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

const SWEEP_FRACTIONS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] as const;
const SWEEP_VALUES = [0, 0.025, 0.09, 0.21, 0.38, 0.58, 0.76, 0.89, 0.96, 0.99, 1] as const;
const RAMP_VALUES = [0, 0.006, 0.029, 0.071, 0.133, 0.218, 0.325, 0.456, 0.612, 0.793, 1] as const;
const OUT_CUBIC_FRACTIONS = [0, 0.25, 0.5, 0.75, 1] as const;
const OUT_CUBIC_VALUES = [0, 0.578, 0.875, 0.984, 1] as const;

function easeOutSamples(start: number, duration: number, from: number, to: number): Sample[] {
  return OUT_CUBIC_FRACTIONS.map((fraction, index) => ({
    ms: Math.round(start + duration * fraction),
    value: from + (to - from) * OUT_CUBIC_VALUES[index],
  }));
}

function cameraSamples(
  cameraMs: number,
  offsetStart: number,
  endOffset: number,
  direction: EloBlock['direction'],
  lenda: boolean,
): Sample[] {
  if (cameraMs <= 0 || (offsetStart === endOffset && !lenda)) {
    return [
      { ms: 0, value: endOffset },
      { ms: Math.max(0, cameraMs), value: endOffset },
    ];
  }
  const curve = lenda ? RAMP_VALUES : SWEEP_VALUES;
  const samples: Sample[] = SWEEP_FRACTIONS.map((fraction, index) => ({
    ms: Math.round(cameraMs * fraction),
    value: offsetStart + (endOffset - offsetStart) * curve[index],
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

export function EloLadderView({
  block,
  mode = 'isolated',
  reduceMotion,
  run,
  accelerateTick,
  startAtFinal,
  settled = false,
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
  /** Hold/resultado: só o emblema destino existe na tela. */
  settled?: boolean;
  onMoveDone?: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const maskIdBase = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const compact = height < 700;

  const emblemD = Math.min(
    Math.max(236, Math.min(300, Math.round(width * 0.74))),
    Math.floor(height * 0.42),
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
  const totalMs = Math.max(1, timing.moveMs);
  const cameraMs = timing.cameraMs;
  const isLenda = timing.lenda;
  const isDown = block.direction === 'down' && !isLenda;
  const fromPlacement = timing.fromPlacement;
  const staticFinal = reduceMotion || startAtFinal;
  const rampMs = timing.lendaRampMs ?? 1000;
  const poster = useMemo(() => lendaPosterLayout(width, height), [height, width]);

  const infoTop = anchorY + emblemD / 2 + 18;
  const stageBottom = isLenda ? height : Math.max(1, infoTop - 14);

  const [clock] = useState(() => new Animated.Value(staticFinal ? 1 : 0));
  const [cut, setCut] = useState(staticFinal || fromPlacement);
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
        return;
      }
      motionIdRef.current += 1;
      clock.stopAnimation();
      clock.setValue(0);
      return;
    }
    const id = ++motionIdRef.current;
    if (accelRef.current > 0) {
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
  }, [clock, isLenda, run, staticFinal, totalMs]);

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

  // Lenda: em R a escada é desmontada (nenhum vizinho sobra no cartaz).
  useEffect(() => {
    if (!isLenda || staticFinal || fromPlacement || !run || cut) {
      return;
    }
    const timer = setTimeout(() => setCut(true), Math.max(0, rampMs));
    return () => clearTimeout(timer);
  }, [cut, fromPlacement, isLenda, rampMs, run, staticFinal]);

  const hideStage = staticFinal || fromPlacement || (isLenda && (cut || accelerateTick > 0));

  // Câmera (translateY do palco inteiro).
  const offsetStart = (endIndex - startIndex) * rowStep;
  const lendaEndOffset = isLenda ? poster.posterCenterY - anchorY : 0;
  const camSamples = useMemo(
    () => cameraSamples(cameraMs, offsetStart, lendaEndOffset, block.direction, isLenda),
    [block.direction, cameraMs, isLenda, lendaEndOffset, offsetStart],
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

  const focusStart = fromPlacement ? timing.entryMs : Math.max(0, cameraMs - 100);
  const focusEnd = totalMs;
  const showOnlyDest = staticFinal || settled || fromPlacement;

  const lookTimes = useMemo(() => {
    const times = new Set<number>();
    times.add(0);
    for (const sample of camSamples) {
      times.add(Math.min(totalMs, sample.ms));
    }
    if (!isLenda) {
      times.add(Math.min(totalMs, focusStart));
      times.add(Math.min(totalMs, focusStart + 200));
      times.add(Math.min(totalMs, Math.round((focusStart + focusEnd) / 2)));
    }
    times.add(totalMs);
    return [...times].sort((a, b) => a - b);
  }, [camSamples, focusEnd, focusStart, isLenda, totalMs]);

  type EmblemAnim = {
    key: (typeof ELO_LADDER_TOP_DOWN)[number];
    index: number;
    size: number;
    isDest: boolean;
    opacity: Animated.AnimatedInterpolation<number> | number;
    scale: Animated.AnimatedInterpolation<number> | number;
  };

  const emblemAnims = useMemo<EmblemAnim[]>(() => {
    const result: EmblemAnim[] = [];
    const keys = ELO_LADDER_TOP_DOWN;
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index];
      const isDest = index === endIndex;
      if (isLenda && key === 'lenda') {
        // Na rampa o emblema Lenda da escada não é desenhado.
        continue;
      }
      if (showOnlyDest && !isDest) {
        continue;
      }
      if (isLenda) {
        if (hideStage) {
          continue;
        }
      } else if (hideStage && !isDest) {
        continue;
      }
      const size = emblemD;
      if (isLenda) {
        const offset = (index - endIndex) * rowStep;
        const opacitySamples: Sample[] = [];
        const scaleSamples: Sample[] = [];
        for (const time of lookTimes) {
          if (time >= rampMs) {
            opacitySamples.push({ ms: time, value: 0 });
            scaleSamples.push({ ms: time, value: 0.88 });
            continue;
          }
          const translate = sampleAt(cameraFullSamples, time);
          const d = Math.abs(offset + translate);
          opacitySamples.push({ ms: time, value: eloStageOpacity(d, rowStep, false) });
          scaleSamples.push({ ms: time, value: eloStageScale(d, rowStep) });
        }
        result.push({
          key,
          index,
          size,
          isDest,
          opacity: interpolateSamples(clock, totalMs, opacitySamples),
          scale: interpolateSamples(clock, totalMs, scaleSamples),
        });
        continue;
      }
      // Subida/queda normal.
      const offset = (index - endIndex) * rowStep;
      if (isDest && fromPlacement) {
        const opacitySamples: Sample[] = [
          { ms: 0, value: 0 },
          { ms: Math.max(1, timing.entryMs), value: 1 },
          { ms: totalMs, value: 1 },
        ];
        const scaleSamples: Sample[] = [
          { ms: 0, value: 0.86 },
          { ms: Math.max(1, timing.entryMs), value: 1 },
          { ms: totalMs, value: 1 },
        ];
        result.push({
          key,
          index,
          size,
          isDest,
          opacity: interpolateSamples(clock, totalMs, opacitySamples),
          scale: interpolateSamples(clock, totalMs, scaleSamples),
        });
        continue;
      }
      const opacitySamples: Sample[] = [];
      const scaleSamples: Sample[] = [];
      for (const time of lookTimes) {
        const translate = sampleAt(cameraFullSamples, time);
        const d = Math.abs(offset + translate);
        let opacity = eloStageOpacity(d, rowStep, isDown);
        let scale = eloStageScale(d, rowStep);
        if (isDest && time >= focusStart) {
          const focusRatio = Math.max(
            0,
            Math.min(1, (time - focusStart) / Math.max(1, focusEnd - focusStart)),
          );
          opacity = isDown ? 1 - 0.45 * focusRatio : 1;
          if (focusRatio <= 0) {
            scale = 0.92;
          } else if (focusRatio < 0.6) {
            scale = 0.92 + (1.015 - 0.92) * (focusRatio / 0.6);
          } else {
            scale = 1.015 - 0.015 * ((focusRatio - 0.6) / 0.4);
          }
        } else if (!isDest && time >= focusStart) {
          // Chegada/foco: resíduo dos outros vai a 0 em 200 ms.
          const vanish = Math.max(0, Math.min(1, (time - focusStart) / 200));
          const before = eloStageOpacity(
            Math.abs(offset + sampleAt(cameraFullSamples, focusStart)),
            rowStep,
            isDown,
          );
          opacity = before * (1 - vanish);
          scale = 0.88;
        }
        opacitySamples.push({ ms: time, value: opacity });
        scaleSamples.push({ ms: time, value: scale });
      }
      result.push({
        key,
        index,
        size,
        isDest,
        opacity: interpolateSamples(clock, totalMs, opacitySamples),
        scale: interpolateSamples(clock, totalMs, scaleSamples),
      });
    }
    return result;
  }, [
    cameraFullSamples,
    clock,
    emblemD,
    endIndex,
    focusEnd,
    focusStart,
    fromPlacement,
    hideStage,
    isDown,
    isLenda,
    lookTimes,
    rampMs,
    rowStep,
    showOnlyDest,
    timing.entryMs,
    totalMs,
  ]);

  const veilOpacity = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0 },
    { ms: focusStart, value: 0 },
    { ms: focusEnd, value: 1 },
    { ms: totalMs, value: 1 },
  ]);

  const centerX = width / 2;

  // ---------------------------------------------------------------------------
  // Lenda — cartaz "MANCHETE"
  // ---------------------------------------------------------------------------
  if (isLenda) {
    const W = poster.width;
    const H = poster.height;
    const sliceCount = 3;
    const stageOpacity = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 1 },
      { ms: Math.max(0, rampMs - 1), value: 1 },
      { ms: rampMs, value: 0 },
      { ms: totalMs, value: 0 },
    ]);
    const posterShiftSamples: Sample[] = [
      { ms: 0, value: 0 },
      { ms: Math.max(0, rampMs - 1), value: 0 },
      { ms: rampMs, value: 12 },
      ...easeOutSamples(rampMs, 140, 12, 0),
      { ms: totalMs, value: 0 },
    ];
    const posterShift = interpolateSamples(clock, totalMs, posterShiftSamples);

    const preScaleY = poster.stripHeight > 0 ? 8 / poster.stripHeight : 0.2;
    const stripScaleX = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 0 },
      { ms: rampMs, value: 1 },
      { ms: totalMs, value: 1 },
    ]);
    const stripScaleY = interpolateSamples(clock, totalMs, [
      { ms: 0, value: preScaleY },
      { ms: rampMs, value: preScaleY },
      ...easeOutSamples(rampMs, 260, preScaleY, 1),
      { ms: totalMs, value: 1 },
    ]);

    const stampOpacity = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 0 },
      { ms: rampMs, value: 0 },
      { ms: Math.min(totalMs, rampMs + 80), value: 1 },
      { ms: totalMs, value: 1 },
    ]);
    const stampScale = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 1.24 },
      { ms: rampMs, value: 1.24 },
      ...easeOutSamples(rampMs, 180, 1.24, 1),
      { ms: totalMs, value: 1 },
    ]);

    const negativeOpacity = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 0 },
      { ms: Math.min(totalMs, rampMs + 740), value: 0 },
      { ms: Math.min(totalMs, rampMs + 830), value: 1 },
      { ms: totalMs, value: 1 },
    ]);

    const metaStart = rampMs + 860;
    const metaEnd = Math.min(totalMs, rampMs + 1160);
    const metaOpacity = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 0 },
      { ms: Math.min(totalMs, metaStart), value: 0 },
      { ms: metaEnd, value: 1 },
      { ms: totalMs, value: 1 },
    ]);
    const metaY = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 10 },
      { ms: Math.min(totalMs, metaStart), value: 10 },
      { ms: metaEnd, value: 0 },
      { ms: totalMs, value: 0 },
    ]);
    const metaLineScaleX = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 0 },
      { ms: Math.min(totalMs, rampMs + 940), value: 0 },
      { ms: Math.min(totalMs, rampMs + 1160), value: 1 },
      { ms: totalMs, value: 1 },
    ]);

    const sliceStyles = Array.from({ length: sliceCount }, (_, index) => {
      const start = rampMs + 300 + index * 60;
      const fromX = index === 1 ? 64 : -64;
      return {
        top: poster.mastheadTop + index * poster.sliceHeight,
        textTop: -index * poster.sliceHeight,
        opacity: interpolateSamples(clock, totalMs, [
          { ms: 0, value: 0 },
          { ms: Math.min(totalMs, start), value: 0 },
          { ms: Math.min(totalMs, start + 100), value: 1 },
          { ms: totalMs, value: 1 },
        ]),
        translateX: interpolateSamples(clock, totalMs, [
          { ms: 0, value: fromX },
          { ms: Math.min(totalMs, start), value: fromX },
          ...easeOutSamples(start, 300, fromX, 0),
          { ms: totalMs, value: 0 },
        ]),
      };
    });

    const mastheadStyle = [
      ceremonyDisplay,
      {
        width: W - 24,
        textAlign: 'center' as const,
        fontSize: poster.mastheadFontSize,
        lineHeight: poster.mastheadLineHeight,
        letterSpacing: poster.mastheadTracking,
        includeFontPadding: false,
        color: CEREMONY_PAPER,
      },
    ];

    return (
      <View
        accessible
        accessibilityLabel={`Nova divisão: LENDA. ${block.op} OP. ${eloDirectionWord(block.direction)}.`}
        style={[styles.root, { backgroundColor: CEREMONY_BG }]}
      >
        {/* Palco da escada na rampa: recortado, com máscaras de 56 dp; some em R. */}
        {!hideStage && !staticFinal ? (
          <View pointerEvents="none" style={[styles.stageClip, { height: H }]}>
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                { opacity: stageOpacity, transform: [{ translateY: stageTranslateY }] },
              ]}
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
                </Animated.View>
              ))}
            </Animated.View>
            <StageMasks idBase={maskIdBase} height={H} />
          </View>
        ) : null}

        <View style={{ position: 'absolute', left: 20, top: compact ? 54 : 62 }}>
          <CeremonyKicker>Divisão</CeremonyKicker>
        </View>

        {/* Cartaz MANCHETE. */}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { transform: [{ translateX: posterShift }] }]}
        >
          {/* Faixa vermelha: filete de 8 dp na rampa que abre na vertical em R. */}
          <Animated.View
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: poster.stripTop,
              height: poster.stripHeight,
              backgroundColor: CEREMONY_RED_STRONG,
              transformOrigin: 'left center',
              transform: [{ scaleX: stripScaleX }, { scaleY: stripScaleY }],
            }}
          />

          {/* Manchete em 3 fatias horizontais fora de registro que travam. */}
          {sliceStyles.map((slice, index) => (
            <View
              key={`slice-${index}`}
              style={{
                position: 'absolute',
                left: 0,
                top: slice.top,
                width: W,
                height: poster.sliceHeight,
                overflow: 'hidden',
              }}
            >
              <Animated.View
                style={{
                  position: 'absolute',
                  left: 0,
                  top: slice.textTop,
                  width: W,
                  alignItems: 'center',
                  opacity: slice.opacity,
                  transform: [{ translateX: slice.translateX }],
                }}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}
                  maxFontSizeMultiplier={1.05}
                  style={mastheadStyle}
                >
                  Lenda
                </Text>
              </Animated.View>
            </View>
          ))}

          {/* Cópia negativa (preta) dentro da faixa: inverte o terço médio. */}
          <View
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: poster.stripTop,
              height: poster.stripHeight,
              overflow: 'hidden',
            }}
          >
            <Animated.View
              style={{
                position: 'absolute',
                left: 0,
                top: -(poster.stripTop - poster.mastheadTop),
                width: W,
                alignItems: 'center',
                opacity: negativeOpacity,
              }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
                maxFontSizeMultiplier={1.05}
                style={[mastheadStyle, { color: CEREMONY_BG }]}
              >
                Lenda
              </Text>
            </Animated.View>
          </View>

          {/* Emblema carimbado. */}
          <Animated.View
            style={{
              position: 'absolute',
              left: (W - poster.emblemSize) / 2,
              top: poster.emblemTop,
              width: poster.emblemSize,
              height: poster.emblemSize,
              opacity: stampOpacity,
              transform: [{ scale: stampScale }],
            }}
          >
            <Image
              source={ELO_ART.lenda}
              style={{ width: poster.emblemSize, height: poster.emblemSize }}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
          </Animated.View>

          {/* Metadados: OP + SUBIU + filete vermelho 20×2 dp. */}
          <Animated.View
            style={{
              position: 'absolute',
              left: 20,
              right: 20,
              top: poster.metaTop,
              alignItems: 'center',
              opacity: metaOpacity,
              transform: [{ translateY: metaY }],
            }}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              style={{
                fontSize: compact ? 13 : 14,
                lineHeight: compact ? 18 : 19,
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
                lineHeight: compact ? 15 : 16,
                fontWeight: '800',
                letterSpacing: 1.4,
                color: CEREMONY_PAPER,
                marginTop: 2,
              }}
            >
              {eloDirectionWord(block.direction)}
            </Text>
            <Animated.View
              style={{
                width: 20,
                height: 2,
                marginTop: 4,
                backgroundColor: CEREMONY_RED_STRONG,
                transformOrigin: 'left center',
                transform: [{ scaleX: metaLineScaleX }],
              }}
            />
          </Animated.View>
        </Animated.View>
      </View>
    );
  }

  // ---------------------------------------------------------------------------
  // Subida / queda / entrada da colocação
  // ---------------------------------------------------------------------------
  const nameStart = focusStart;
  const lineStart = focusStart + 100;
  const metaStart = focusStart + 120;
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
  const directionLabel = eloDirectionWord(block.direction);
  const showRed = !isDown;

  const accessibilityLabel = `Escada de divisões. Nova divisão: ${block.label}. ${block.op} OP. ${directionLabel}.`;

  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      style={[styles.root, { backgroundColor: CEREMONY_BG }]}
    >
      {/* Palco recortado em stageBottom = infoTop − 14 dp, com máscaras de 56 dp. */}
      <View pointerEvents="none" style={[styles.stageClip, { height: stageBottom }]}>
        <Animated.View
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
              {emblem.isDest && isDown ? (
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
        <StageMasks idBase={maskIdBase} height={stageBottom} />
      </View>

      <View style={{ position: 'absolute', left: 20, top: compact ? 54 : 62 }}>
        <CeremonyKicker lineColor={showRed ? CEREMONY_RED_STRONG : CEREMONY_MUTED}>
          Divisão
        </CeremonyKicker>
      </View>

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
    </View>
  );
}

/** Máscaras pretas estáticas de 56 dp no topo e na base do palco recortado. */
function StageMasks({ idBase, height }: { idBase: string; height: number }) {
  const topId = `elo-mask-top-${idBase}`;
  const bottomId = `elo-mask-bottom-${idBase}`;
  const maskHeight = Math.min(56, Math.max(0, height));
  if (maskHeight <= 0) {
    return null;
  }
  return (
    <>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          height: maskHeight,
        }}
      >
        <Svg width="100%" height={maskHeight} preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={topId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={CEREMONY_BG} stopOpacity="1" />
              <Stop offset="1" stopColor={CEREMONY_BG} stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${topId})`} />
        </Svg>
      </View>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: maskHeight,
        }}
      >
        <Svg width="100%" height={maskHeight} preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={bottomId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={CEREMONY_BG} stopOpacity="0" />
              <Stop offset="1" stopColor={CEREMONY_BG} stopOpacity="1" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${bottomId})`} />
        </Svg>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  stageClip: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    overflow: 'hidden',
  },
});
