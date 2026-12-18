import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import {
  CEREMONY_TOUCH_MS,
  ELO_LADDER_TOP_DOWN,
  eloBlockTiming,
  eloDirectionWord,
  eloReelBlurLags,
  eloReelBlurOpacity,
  eloReelBlurSamples,
  eloReelOvershoot,
  eloReelPositionSamples,
  eloReelRowStep,
  eloReelTranco,
  lendaPosterLayout,
  type EloBlock,
  type EloReelSample,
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
 * Cena 2 (elo isolado) e bloco de elo da cena 1 — Q-121.1.
 *
 * Roleta vertical de divisões: tira cíclica descendo K passos (sorteio real
 * por todas as 5 divisões), blur por 4 ghost layers atrasadas (só durante o
 * giro), desaceleração longa, tranco com hit-stop/overshoot/bounce, anel e
 * revelação. No hold/`Pular`/calma só o emblema destino + anel + ticks + info.
 *
 * LENDA: a mesma roleta gira e trava em LENDA; no corte R a roleta é
 * desmontada e entra o cartaz "MANCHETE" aprovado na Q-119.
 */

function interpolateSamples(
  clock: Animated.Value,
  totalMs: number,
  samples: readonly EloReelSample[],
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
  return clock.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
}

const OUT_CUBIC_FRACTIONS = [0, 0.25, 0.5, 0.75, 1] as const;
const OUT_CUBIC_VALUES = [0, 0.578, 0.875, 0.984, 1] as const;
const SMOOTH_FRACTIONS = [0, 0.25, 0.5, 0.75, 1] as const;
const SMOOTH_VALUES = [0, 0.15625, 0.5, 0.84375, 1] as const;

function easeOutSamples(
  start: number,
  duration: number,
  from: number,
  to: number,
): EloReelSample[] {
  return OUT_CUBIC_FRACTIONS.map((fraction, index) => ({
    ms: Math.round(start + duration * fraction),
    value: from + (to - from) * OUT_CUBIC_VALUES[index],
  }));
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
  const rowStep = eloReelRowStep(compact);
  const anchorY = Math.round(height * (compact ? 0.43 : 0.44));

  const timing = useMemo(() => eloBlockTiming(block, mode), [block, mode]);
  const poster = useMemo(() => lendaPosterLayout(width, height), [height, width]);
  const isLenda = timing.lenda;
  const isDown = block.direction === 'down' && !isLenda;
  const staticFinal = reduceMotion || startAtFinal;
  const posterCutMs = timing.cutMs ?? 0;
  const totalMs = Math.max(1, timing.moveMs);
  const K = timing.steps;
  const overshoot = eloReelOvershoot(compact, block.direction, isLenda, mode);
  const lags = eloReelBlurLags(compact);

  const infoTop = anchorY + emblemD / 2 + 18;
  const stageBottom = Math.max(1, infoTop - 14);
  const centerX = width / 2;

  const [clock] = useState(() => new Animated.Value(staticFinal ? 1 : 0));
  const [ghostsOn, setGhostsOn] = useState(false);
  const [ghostsDone, setGhostsDone] = useState(staticFinal || settled);
  const [cut, setCut] = useState(staticFinal || settled);
  const [posterStampGhostsDone, setPosterStampGhostsDone] = useState(staticFinal || settled);
  const [posterSliceGhostsDone, setPosterSliceGhostsDone] = useState<boolean[]>(() => [
    staticFinal || settled,
    staticFinal || settled,
    staticFinal || settled,
  ]);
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

  // Relógio mestre do bloco (roleta + tranca + revelação/cartaz).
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

  // Ghosts montados só quando o blur começa (v ≥ 0,18·vmax no lançamento) e
  // desmontados em blurEnd + 80 ms (bem antes da tranca).
  const blurStartMs = Math.round(timing.antMs + timing.launchMs * Math.sqrt(0.18));
  useEffect(() => {
    if (!run || staticFinal || settled || ghostsDone) {
      return;
    }
    const startTimer = setTimeout(() => setGhostsOn(true), Math.max(0, blurStartMs));
    const endTimer = setTimeout(() => setGhostsDone(true), Math.max(0, timing.blurUnmountMs));
    return () => {
      clearTimeout(startTimer);
      clearTimeout(endTimer);
    };
  }, [blurStartMs, ghostsDone, run, settled, staticFinal, timing.blurUnmountMs]);

  // Lenda: em R (cutMs) a roleta inteira é desmontada e fica só o cartaz.
  useEffect(() => {
    if (!isLenda || staticFinal || settled || cut || !run) {
      return;
    }
    const timer = setTimeout(() => setCut(true), Math.max(0, timing.cutMs ?? 0));
    return () => clearTimeout(timer);
  }, [cut, isLenda, run, settled, staticFinal, timing.cutMs]);

  // Lenda (Q-122): ghosts de impacto do carimbo somem até R+150; cada fatia
  // desmonta o próprio ghost de impacto ao travar (R+600/660/720).
  useEffect(() => {
    if (!isLenda || staticFinal || settled || !run || posterCutMs <= 0) {
      return;
    }
    const stampTimer = setTimeout(
      () => setPosterStampGhostsDone(true),
      Math.max(0, posterCutMs + 150),
    );
    const sliceTimers = [0, 1, 2].map((index) =>
      setTimeout(
        () => {
          setPosterSliceGhostsDone((previous) => {
            if (previous[index]) {
              return previous;
            }
            const next = [...previous];
            next[index] = true;
            return next;
          });
        },
        Math.max(0, posterCutMs + 300 + index * 60 + 300),
      ),
    );
    return () => {
      clearTimeout(stampTimer);
      sliceTimers.forEach((timer) => clearTimeout(timer));
    };
  }, [isLenda, posterCutMs, run, settled, staticFinal]);

  const reelVisible = !staticFinal && !settled && (isLenda ? !cut && accelerateTick === 0 : true);
  const showGhosts =
    reelVisible &&
    run &&
    ghostsOn &&
    !ghostsDone &&
    accelerateTick === 0 &&
    !staticFinal &&
    !settled;

  // Posição S(t) da tira, blur e células cíclicas (K + 2: linhas −K..+1).
  const positionSamples = useMemo(
    () => eloReelPositionSamples(timing, rowStep, K, overshoot),
    [K, overshoot, rowStep, timing],
  );
  const stripTranslateY = useMemo(
    () => interpolateSamples(clock, totalMs, positionSamples),
    [clock, positionSamples, totalMs],
  );
  const blurSamples = useMemo(
    () => eloReelBlurSamples(timing, rowStep, K, overshoot),
    [K, overshoot, rowStep, timing],
  );
  const ghostOpacities = useMemo(
    () =>
      [1, 2, 3, 4].map((layer) =>
        interpolateSamples(
          clock,
          totalMs,
          blurSamples.map((sample) => ({
            ms: sample.ms,
            value: eloReelBlurOpacity(sample.value, layer),
          })),
        ),
      ),
    [blurSamples, clock, totalMs],
  );
  const reelCells = useMemo(
    () =>
      Array.from({ length: K + 2 }, (_, index) => {
        const r = -K + index;
        const symbolIndex = (((timing.startIndex + r) % 5) + 5) % 5;
        return {
          key: `row-${r}`,
          r,
          symbol: ELO_LADDER_TOP_DOWN[symbolIndex],
          top: anchorY + r * rowStep - emblemD / 2,
          isDest: r === -K,
        };
      }),
    [K, anchorY, emblemD, rowStep, timing.startIndex],
  );

  // Tranca: anel, pulso, véu da queda, tranco do palco.
  const ringMs = isLenda ? (mode === 'isolated' ? 180 : 150) : mode === 'isolated' ? 160 : 140;
  const ringOpacity = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0 },
    { ms: timing.lockStartMs, value: 0 },
    { ms: timing.lockStartMs + ringMs, value: 1 },
    { ms: totalMs, value: 1 },
  ]);
  const ringScale = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 1.06 },
    { ms: timing.lockStartMs, value: 1.06 },
    ...easeOutSamples(timing.lockStartMs, ringMs, 1.06, 1),
    { ms: totalMs, value: 1 },
  ]);
  const pulsePeak = isLenda ? 1.1 : isDown ? 1.04 : 1.08;
  const pulseMs = isLenda
    ? mode === 'isolated'
      ? 320
      : 240
    : isDown
      ? mode === 'isolated'
        ? 260
        : 220
      : mode === 'isolated'
        ? 280
        : 240;
  const pulseEnd = Math.min(totalMs, timing.lockStartMs + pulseMs);
  const pulseScale = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 1 },
    { ms: timing.lockStartMs, value: 1 },
    { ms: timing.hitStopEndMs, value: pulsePeak },
    { ms: pulseEnd, value: 1 },
    { ms: totalMs, value: 1 },
  ]);
  const destOpacity = isDown
    ? interpolateSamples(clock, totalMs, [
        { ms: 0, value: 1 },
        { ms: timing.lockStartMs, value: 1 },
        { ms: timing.lockStartMs + 220, value: 0.55 },
        { ms: totalMs, value: 0.55 },
      ])
    : 1;
  const veilOpacity = isDown
    ? interpolateSamples(clock, totalMs, [
        { ms: 0, value: 0 },
        { ms: timing.lockStartMs, value: 0 },
        { ms: timing.lockStartMs + 220, value: 1 },
        { ms: totalMs, value: 1 },
      ])
    : 0;
  const trancoAmp = eloReelTranco(compact, block.direction, isLenda, mode);
  const trancoInEnd = timing.lockStartMs + timing.trancoInMs;
  const trancoSamples: EloReelSample[] = [
    { ms: 0, value: 0 },
    { ms: timing.lockStartMs, value: 0 },
    ...easeOutSamples(timing.lockStartMs, timing.trancoInMs, 0, trancoAmp),
    ...SMOOTH_FRACTIONS.map((fraction, index) => ({
      ms: Math.round(trancoInEnd + timing.trancoOutMs * fraction),
      value: trancoAmp * (1 - SMOOTH_VALUES[index]),
    })),
    { ms: totalMs, value: 0 },
  ];
  const trancoY = interpolateSamples(clock, totalMs, trancoSamples);

  const centralTickRedOpacity = isDown
    ? interpolateSamples(clock, totalMs, [
        { ms: 0, value: 1 },
        { ms: timing.lockStartMs, value: 1 },
        { ms: timing.lockStartMs + 160, value: 0 },
        { ms: totalMs, value: 0 },
      ])
    : 1;
  const centralTickMutedOpacity = isDown
    ? interpolateSamples(clock, totalMs, [
        { ms: 0, value: 0 },
        { ms: timing.lockStartMs, value: 0 },
        { ms: timing.lockStartMs + 160, value: 1 },
        { ms: totalMs, value: 1 },
      ])
    : 0;

  // Revelação (subida/queda): nome, filete, OP e direção.
  const isPost = mode === 'post-match';
  const nameStart = timing.revealStartMs;
  const nameDuration = isPost ? 240 : 300;
  const lineStart = nameStart + (isPost ? 30 : 100);
  const lineDuration = isPost ? 200 : 260;
  const metaStart = nameStart + (isPost ? 100 : 140);
  const metaDuration = isPost ? 200 : 240;
  const nameOpacity = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0 },
    { ms: nameStart, value: 0 },
    { ms: Math.min(totalMs, nameStart + nameDuration), value: 1 },
    { ms: totalMs, value: 1 },
  ]);
  const nameTranslateY = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 10 },
    { ms: nameStart, value: 10 },
    { ms: Math.min(totalMs, nameStart + nameDuration), value: 0 },
    { ms: totalMs, value: 0 },
  ]);
  const lineScale = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0 },
    { ms: lineStart, value: 0 },
    { ms: Math.min(totalMs, lineStart + lineDuration), value: 1 },
    { ms: totalMs, value: 1 },
  ]);
  const metaOpacity = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0 },
    { ms: metaStart, value: 0 },
    { ms: Math.min(totalMs, metaStart + metaDuration), value: 1 },
    { ms: totalMs, value: 1 },
  ]);
  const metaLineScale = interpolateSamples(clock, totalMs, [
    { ms: 0, value: 0 },
    { ms: metaStart, value: 0 },
    { ms: Math.min(totalMs, metaStart + metaDuration), value: 1 },
    { ms: totalMs, value: 1 },
  ]);

  const directionLabel = eloDirectionWord(block.direction);
  const showRed = !isDown;
  const ringSize = emblemD + 14;

  const renderTicks = () => {
    const offsets = compact ? [-96, 0, 96] : [-104, 0, 104];
    const tickStyle = (left: number, offset: number) => ({
      position: 'absolute' as const,
      left,
      top: anchorY + offset - 1,
      width: 18,
      height: 2,
    });
    return (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {offsets.map((offset, index) => {
          const central = index === 1;
          if (!central) {
            return (
              <View key={`tick-${offset}`}>
                <View
                  style={[tickStyle(12, offset), { backgroundColor: 'rgba(245,245,247,0.45)' }]}
                />
                <View
                  style={[
                    tickStyle(width - 30, offset),
                    { backgroundColor: 'rgba(245,245,247,0.45)' },
                  ]}
                />
              </View>
            );
          }
          if (isLenda) {
            return (
              <View key={`tick-${offset}`}>
                <View style={[tickStyle(12, offset), { backgroundColor: CEREMONY_RED_STRONG }]} />
                <View
                  style={[tickStyle(width - 30, offset), { backgroundColor: CEREMONY_RED_STRONG }]}
                />
              </View>
            );
          }
          return (
            <View key={`tick-${offset}`}>
              <Animated.View
                style={[
                  tickStyle(12, offset),
                  { backgroundColor: CEREMONY_RED_STRONG, opacity: centralTickRedOpacity },
                ]}
              />
              <Animated.View
                style={[
                  tickStyle(width - 30, offset),
                  { backgroundColor: CEREMONY_RED_STRONG, opacity: centralTickRedOpacity },
                ]}
              />
              <Animated.View
                style={[
                  tickStyle(12, offset),
                  { backgroundColor: CEREMONY_MUTED, opacity: centralTickMutedOpacity },
                ]}
              />
              <Animated.View
                style={[
                  tickStyle(width - 30, offset),
                  { backgroundColor: CEREMONY_MUTED, opacity: centralTickMutedOpacity },
                ]}
              />
            </View>
          );
        })}
      </View>
    );
  };

  const renderRing = () => (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: centerX - ringSize / 2,
        top: anchorY - ringSize / 2,
        width: ringSize,
        height: ringSize,
        borderRadius: ringSize / 2,
        borderWidth: isDown ? 1 : 2,
        borderColor: isDown ? 'rgba(161,161,170,0.35)' : CEREMONY_RED_STRONG,
        opacity: ringOpacity,
        transform: [{ scale: ringScale }],
      }}
    />
  );

  const renderStripCells = (ghost: boolean) =>
    reelCells.map((cell) => {
      const isBaseDest = cell.isDest && !ghost;
      if (!isBaseDest) {
        return (
          <Image
            key={`${ghost ? 'g' : 'b'}-${cell.key}`}
            source={ELO_ART[cell.symbol]}
            style={{
              position: 'absolute',
              left: centerX - emblemD / 2,
              top: cell.top,
              width: emblemD,
              height: emblemD,
            }}
            resizeMode="contain"
            accessibilityIgnoresInvertColors
          />
        );
      }
      return (
        <View
          key={`base-${cell.key}`}
          style={{
            position: 'absolute',
            left: centerX - emblemD / 2,
            top: cell.top,
            width: emblemD,
            height: emblemD,
          }}
        >
          <Animated.View
            style={{
              width: emblemD,
              height: emblemD,
              opacity: destOpacity,
              transform: [{ scale: pulseScale }],
            }}
          >
            <Image
              source={ELO_ART[cell.symbol]}
              style={{ width: emblemD, height: emblemD }}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
            {isDown ? (
              <Animated.View
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  borderRadius: emblemD / 2,
                  backgroundColor: 'rgba(161,161,170,0.28)',
                  opacity: veilOpacity,
                }}
              />
            ) : null}
          </Animated.View>
        </View>
      );
    });

  const renderReelStage = () => (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { transform: [{ translateY: trancoY }] }]}
    >
      <View style={[styles.stageClip, { height: stageBottom }]}>
        <Animated.View
          style={[StyleSheet.absoluteFill, { transform: [{ translateY: stripTranslateY }] }]}
        >
          {renderStripCells(false)}
          {showGhosts
            ? lags.map((lag, layerIndex) => (
                <Animated.View
                  key={`ghost-${layerIndex}`}
                  style={[
                    StyleSheet.absoluteFill,
                    {
                      opacity: ghostOpacities[layerIndex],
                      transform: [{ translateY: -lag }],
                    },
                  ]}
                >
                  {renderStripCells(true)}
                </Animated.View>
              ))
            : null}
        </Animated.View>
        <StageMasks idBase={maskIdBase} height={stageBottom} />
      </View>
      {renderRing()}
    </Animated.View>
  );

  // ---------------------------------------------------------------------------
  // LENDA — roleta trava em LENDA e entra o cartaz "MANCHETE"
  // ---------------------------------------------------------------------------
  if (isLenda) {
    const W = poster.width;
    const R = posterCutMs;
    const sliceCount = 3;
    const posterGhostsActive = run && !staticFinal && !settled && accelerateTick === 0;
    const posterShiftSamples: EloReelSample[] = [
      { ms: 0, value: 0 },
      { ms: Math.max(0, R - 1), value: 0 },
      { ms: R, value: 12 },
      { ms: Math.min(totalMs, R + 40), value: 12 },
      ...easeOutSamples(R + 40, 140, 12, 0),
      { ms: totalMs, value: 0 },
    ];
    const posterShift = interpolateSamples(clock, totalMs, posterShiftSamples);

    const preScaleY = poster.stripHeight > 0 ? 8 / poster.stripHeight : 0.2;
    // Filete de 8 dp cresce da esquerda para a direita DURANTE A TRANCA da roleta.
    const stripScaleX = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 0 },
      { ms: timing.lockStartMs, value: 0 },
      { ms: R, value: 1 },
      { ms: totalMs, value: 1 },
    ]);
    const stripScaleY = interpolateSamples(clock, totalMs, [
      { ms: 0, value: preScaleY },
      { ms: R, value: preScaleY },
      ...easeOutSamples(R, 260, preScaleY, 1),
      { ms: totalMs, value: 1 },
    ]);

    const stampOpacity = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 0 },
      { ms: R, value: 0 },
      { ms: Math.min(totalMs, R + 40), value: 1 },
      { ms: totalMs, value: 1 },
    ]);
    // Carimbo com hit-stop curto: R→R+50 já em scale 1,30; assenta em 130 ms.
    const stampScale = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 1.3 },
      { ms: R, value: 1.3 },
      { ms: Math.min(totalMs, R + 50), value: 1.3 },
      ...easeOutSamples(R + 50, 130, 1.3, 1),
      { ms: totalMs, value: 1 },
    ]);
    const stampGhostOpacities = [0.28, 0.14].map((peakOpacity) =>
      interpolateSamples(clock, totalMs, [
        { ms: 0, value: 0 },
        { ms: R, value: 0 },
        { ms: Math.min(totalMs, R + 40), value: peakOpacity },
        { ms: Math.min(totalMs, R + 150), value: 0 },
        { ms: totalMs, value: 0 },
      ]),
    );

    const negativeOpacity = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 0 },
      { ms: Math.min(totalMs, R + 740), value: 0 },
      { ms: Math.min(totalMs, R + 830), value: 1 },
      { ms: totalMs, value: 1 },
    ]);

    const metaStartMs = R + 860;
    const metaEndMs = Math.min(totalMs, R + 1160);
    const metaOpacityPoster = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 0 },
      { ms: Math.min(totalMs, metaStartMs), value: 0 },
      { ms: metaEndMs, value: 1 },
      { ms: totalMs, value: 1 },
    ]);
    const metaY = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 10 },
      { ms: Math.min(totalMs, metaStartMs), value: 10 },
      { ms: metaEndMs, value: 0 },
      { ms: totalMs, value: 0 },
    ]);
    const metaLineScaleX = interpolateSamples(clock, totalMs, [
      { ms: 0, value: 0 },
      { ms: Math.min(totalMs, R + 940), value: 0 },
      { ms: Math.min(totalMs, R + 1160), value: 1 },
      { ms: totalMs, value: 1 },
    ]);

    const sliceStyles = Array.from({ length: sliceCount }, (_, index) => {
      const start = R + 300 + index * 60;
      const lockMs = start + 300;
      const fromX = index === 1 ? 64 : -64;
      const recoilX = fromX < 0 ? 2 : -2;
      const ghostLagX = fromX < 0 ? -14 : 14;
      const translateSamples: EloReelSample[] = [
        { ms: 0, value: fromX },
        { ms: Math.min(totalMs, start), value: fromX },
        ...easeOutSamples(start, 300, fromX, 0),
        { ms: Math.min(totalMs, lockMs), value: 0 },
        // Toque curto ao travar: 0 → ∓2 dp → 0 (40 + 40 ms, antes de R+830).
        ...easeOutSamples(lockMs, 40, 0, recoilX),
        ...SMOOTH_FRACTIONS.map((fraction, sampleIndex) => ({
          ms: Math.min(totalMs, lockMs + 40 + 40 * fraction),
          value: recoilX * (1 - SMOOTH_VALUES[sampleIndex]),
        })),
        { ms: totalMs, value: 0 },
      ];
      const ghostOpacitySamples: EloReelSample[] = [
        { ms: 0, value: 0 },
        { ms: Math.max(0, start - 1), value: 0 },
        { ms: start, value: 0 },
      ];
      for (let ms = start; ms <= start + 300; ms += 10) {
        const u = Math.min(1, (ms - start) / 300);
        const speedRatio = 3 * (1 - u) * (1 - u);
        const blur = Math.max(0, Math.min(1, (speedRatio - 0.35) / 0.4));
        const fadeIn = Math.max(0, Math.min(1, (ms - start) / 100));
        ghostOpacitySamples.push({ ms: Math.min(totalMs, ms), value: 0.3 * blur * fadeIn });
      }
      ghostOpacitySamples.push({ ms: totalMs, value: 0 });
      return {
        top: poster.mastheadTop + index * poster.sliceHeight,
        textTop: -index * poster.sliceHeight,
        opacity: interpolateSamples(clock, totalMs, [
          { ms: 0, value: 0 },
          { ms: Math.min(totalMs, start), value: 0 },
          { ms: Math.min(totalMs, start + 100), value: 1 },
          { ms: totalMs, value: 1 },
        ]),
        translateX: interpolateSamples(clock, totalMs, translateSamples),
        ghostOpacity: interpolateSamples(clock, totalMs, ghostOpacitySamples),
        ghostTranslateX: interpolateSamples(
          clock,
          totalMs,
          translateSamples.map((sample) => ({
            ms: sample.ms,
            value: sample.value + ghostLagX,
          })),
        ),
        showGhost: posterGhostsActive && !posterSliceGhostsDone[index],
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
        {reelVisible ? renderReelStage() : null}
        {reelVisible ? renderTicks() : null}

        <View style={{ position: 'absolute', left: 20, top: compact ? 54 : 62 }}>
          <CeremonyKicker>Divisão</CeremonyKicker>
        </View>

        {/* Cartaz MANCHETE. */}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { transform: [{ translateX: posterShift }] }]}
        >
          {/* Faixa vermelha: filete de 8 dp na tranca que abre na vertical em R. */}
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
              {slice.showGhost ? (
                <Animated.View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: slice.textTop,
                    width: W,
                    alignItems: 'center',
                    opacity: slice.ghostOpacity,
                    transform: [{ translateX: slice.ghostTranslateX }],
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
              ) : null}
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

          {/* Emblema carimbado: 2 ghosts de impacto atrás do carimbo. */}
          {posterGhostsActive && !posterStampGhostsDone
            ? [1.48, 1.38].map((ghostScale, ghostIndex) => (
                <Animated.View
                  key={`stamp-ghost-${ghostIndex}`}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: (W - poster.emblemSize) / 2,
                    top: poster.emblemTop,
                    width: poster.emblemSize,
                    height: poster.emblemSize,
                    opacity: stampGhostOpacities[ghostIndex === 0 ? 1 : 0],
                    transform: [{ scale: ghostScale }],
                  }}
                >
                  <Image
                    source={ELO_ART.lenda}
                    style={{ width: poster.emblemSize, height: poster.emblemSize }}
                    resizeMode="contain"
                    accessibilityIgnoresInvertColors
                  />
                </Animated.View>
              ))
            : null}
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
              opacity: metaOpacityPoster,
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
  // Subida / queda / colocação — roleta + resultado limpo
  // ---------------------------------------------------------------------------
  const finalEmblem = (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: centerX - emblemD / 2,
        top: anchorY - emblemD / 2,
        width: emblemD,
        height: emblemD,
        opacity: isDown ? 0.55 : 1,
      }}
    >
      <Image
        source={ELO_ART[block.toKey]}
        style={{ width: emblemD, height: emblemD }}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
      {isDown ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            borderRadius: emblemD / 2,
            backgroundColor: 'rgba(161,161,170,0.28)',
          }}
        />
      ) : null}
    </View>
  );

  return (
    <View
      accessible
      accessibilityLabel={`Roleta de divisões. Nova divisão: ${block.label}. ${block.op} OP. ${directionLabel}.`}
      style={[styles.root, { backgroundColor: CEREMONY_BG }]}
    >
      {reelVisible ? (
        renderReelStage()
      ) : (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {finalEmblem}
          {renderRing()}
        </View>
      )}
      {renderTicks()}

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
              width: 115,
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
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {showRed ? (
              <Animated.View
                style={{
                  width: 18,
                  height: 2,
                  backgroundColor: CEREMONY_RED_STRONG,
                  transformOrigin: 'left center',
                  transform: [{ scaleX: metaLineScale }],
                }}
              />
            ) : null}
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
          </View>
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
