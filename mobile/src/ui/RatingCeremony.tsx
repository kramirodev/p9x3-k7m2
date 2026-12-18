import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Easing,
  Image,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { Defs, LinearGradient, Polygon, Rect, Stop } from 'react-native-svg';

import {
  CEREMONY_BREATH_MS,
  CEREMONY_ENTER_MS,
  CEREMONY_EXIT_MS,
  CEREMONY_FADE_MS,
  CEREMONY_KICKER_LINE_MS,
  CEREMONY_REDUCED_HOLD_MS,
  CEREMONY_TOUCH_GUARD_MS,
  CEREMONY_TOUCH_MS,
  OP_COUNT_START_MS,
  OP_FADE_MS,
  OP_GHOST_LAGS,
  OP_GHOST_LAGS_NORMAL,
  OP_GHOST_OPACITY,
  OP_HIGHLIGHT_MS,
  OP_HIGHLIGHT_START_MS,
  OP_LINE_MS,
  OP_LINE_START_MS,
  OP_MOMENTUM_MS,
  OP_POP_END_MS,
  OP_SETTLE_MS,
  OP_STRIKE_END_MS,
  OP_STRIKE_PEAK_MS,
  OP_STRIKE_START_MS,
  OP_WEDGE_MS,
  OP_WEDGE_START_MS,
  OP_WORD_MS,
  OP_WORD_START_MS,
  POSITION_ANT_MS,
  POSITION_BOUNCE1_MS,
  POSITION_BOUNCE2_MS,
  POSITION_CRUISE_MS,
  POSITION_DECEL_MS,
  POSITION_GHOST_LAGS,
  POSITION_GHOST_LAGS_NORMAL,
  POSITION_GHOST_OPACITY,
  POSITION_HITSTOP_MS,
  POSITION_LAUNCH_MS,
  POSITION_OVERSHOOT,
  POSITION_OVERSHOOT_COMPACT,
  POSITION_ROLL_END_MS,
  POST_MATCH_FINAL_HOLD_MS,
  POST_MATCH_OP_MS,
  POST_MATCH_PLACEMENT_MS,
  POST_MATCH_POSITION_MS,
  SUMMARY_ENTER_MS,
  SUMMARY_LINE_MS,
  SUMMARY_LINE_START_MS,
  SUMMARY_PULSE_DOWN_MS,
  SUMMARY_PULSE_START_MS,
  SUMMARY_PULSE_UP_MS,
  SUMMARY_ROW_MS,
  SUMMARY_ROW_STAGGER_MS,
  SUMMARY_ROW_START_MS,
  ceremonyBlockUsesKickerLine,
  ceremonyNextBlockTarget,
  eloDirectionWord,
  opCounterOvershoot,
  opDirectionWord,
  positionOdometerCells,
  type CeremonyPlan,
  type EloBlock,
  type OpBlock,
  type PlacementBlock,
  type PositionBlock,
  type RatingBlock,
} from '../state/ceremonies';
import { EloLadderView } from './EloLadder';
import {
  CEREMONY_LINE,
  CEREMONY_MUTED,
  CEREMONY_PAPER,
  CEREMONY_RED_STRONG,
  AnimatedCountText,
  CeremonyBackdrop,
  CeremonyKicker,
  CeremonySkip,
  CeremonyTouchSurface,
  ceremonyDisplay,
} from './ceremonyKit';
import { ceremonyMotion, useReducedMotion } from './motion';
import { Text } from './text';
import { ELO_ART } from './tierArt';

const SKIP_FADE_MS = 180;
const SKIP_HOLD_MS = 800;
export type RatingCeremonyEvent = {
  id: number;
  formatId: string;
  plan: CeremonyPlan;
};

type ScenePhase =
  | 'move'
  | 'hold'
  | 'exit'
  | 'enter'
  | 'finalEnter'
  | 'finalHold'
  | 'skipped'
  | 'reduced'
  | 'closing'
  | 'done';

function at(ms: number, totalMs: number): number {
  if (totalMs <= 0) {
    return 1;
  }
  return Math.max(0, Math.min(1, ms / totalMs));
}

function opAnnouncement(block: OpBlock): string {
  const word = opDirectionWord(block.direction).toLowerCase();
  return `OP ${block.from} para ${block.to}, ${block.deltaLabel}, ${word}.`;
}

function blockAnnouncement(block: RatingBlock): string {
  if (block.kind === 'op') {
    return opAnnouncement(block);
  }
  if (block.kind === 'placement') {
    return `Em colocação ${block.played} de ${block.total}.`;
  }
  if (block.kind === 'elo') {
    const word = eloDirectionWord(block.direction);
    const sentence = `${word.charAt(0)}${word.slice(1).toLowerCase()}`;
    return `Nova divisão: ${block.label}, ${block.op} OP. ${sentence}.`;
  }
  return block.direction === 'left'
    ? 'Sem posição no ranking.'
    : block.direction === 'entered'
      ? `Entrou no ranking em ${block.toLabel}.`
      : `Posição ${block.toLabel}.`;
}

const OUT_CUBIC_FRACTIONS = [0, 0.25, 0.5, 0.75, 1] as const;
const OUT_CUBIC_VALUES = [0, 0.578, 0.875, 0.984, 1] as const;

/** Interpolação ease-out cúbica em cima do relógio linear do bloco. */
function easeOutInterp(
  progress: Animated.Value,
  moveMs: number,
  startMs: number,
  durationMs: number,
  from: number,
  to: number,
): Animated.AnimatedInterpolation<number> {
  return progress.interpolate({
    inputRange: OUT_CUBIC_FRACTIONS.map((fraction) => at(startMs + durationMs * fraction, moveMs)),
    outputRange: OUT_CUBIC_FRACTIONS.map(
      (_fraction, index) => from + (to - from) * OUT_CUBIC_VALUES[index],
    ),
    extrapolate: 'clamp',
  });
}

type AnimSample = { ms: number; value: number };

function interpSamples(
  progress: Animated.Value,
  moveMs: number,
  samples: readonly AnimSample[],
): Animated.AnimatedInterpolation<number> {
  const sorted = [...samples].sort((a, b) => a.ms - b.ms);
  const inputRange: number[] = [];
  const outputRange: number[] = [];
  for (const sample of sorted) {
    const ratio = at(sample.ms, moveMs);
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
  return progress.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
}

function outCubicFraction(
  fraction: number,
  durationMs: number,
  from: number,
  to: number,
): AnimSample[] {
  return OUT_CUBIC_FRACTIONS.map((fractionValue, index) => ({
    ms: fraction + durationMs * fractionValue,
    value: from + (to - from) * OUT_CUBIC_VALUES[index],
  }));
}

function smoothFraction(
  startMs: number,
  durationMs: number,
  from: number,
  to: number,
): AnimSample[] {
  const fractions = [0, 0.25, 0.5, 0.75, 1];
  const values = [0, 0.15625, 0.5, 0.84375, 1];
  return fractions.map((fraction, index) => ({
    ms: startMs + durationMs * fraction,
    value: from + (to - from) * values[index],
  }));
}

/**
 * Cunha de direção do OP (seção 1.1): triângulo sólido para cima/baixo ou
 * barra horizontal no neutro, desenhada em Svg (sem ícone novo).
 */
function DirectionWedge({
  direction,
  slotWidth,
  slotHeight,
}: {
  direction: OpBlock['direction'];
  slotWidth: number;
  slotHeight: number;
}) {
  const barWidth = Math.round(slotWidth * 0.86);
  const barHeight = slotHeight >= 36 ? 7 : slotHeight <= 24 ? 5 : 6;
  if (direction === 'stay') {
    return (
      <Svg width={slotWidth} height={slotHeight}>
        <Rect
          x={(slotWidth - barWidth) / 2}
          y={(slotHeight - barHeight) / 2}
          width={barWidth}
          height={barHeight}
          fill={CEREMONY_MUTED}
        />
      </Svg>
    );
  }
  const base = Math.round(slotWidth * 0.86);
  const triHeight = Math.round(slotHeight * 0.66);
  const left = (slotWidth - base) / 2;
  const right = (slotWidth + base) / 2;
  const topY = (slotHeight - triHeight) / 2;
  const bottomY = (slotHeight + triHeight) / 2;
  const points =
    direction === 'up'
      ? `${slotWidth / 2},${topY} ${right},${bottomY} ${left},${bottomY}`
      : `${left},${topY} ${right},${topY} ${slotWidth / 2},${bottomY}`;
  return (
    <Svg width={slotWidth} height={slotHeight}>
      <Polygon
        points={points}
        fill={direction === 'up' ? CEREMONY_RED_STRONG : 'rgba(245,245,247,0.85)'}
      />
    </Svg>
  );
}

function summaryAnnouncement(plan: CeremonyPlan): string {
  const parts: string[] = [];
  for (const block of plan.blocks) {
    parts.push(blockAnnouncement(block));
  }
  return parts.join(' ');
}

/* -------------------------------------------------------------------------- */
/* Blocos                                                                     */
/* -------------------------------------------------------------------------- */

function useBlockClock({
  run,
  fast,
  moveMs,
  onMoveDone,
}: {
  run: boolean;
  fast: boolean;
  moveMs: number;
  onMoveDone: () => void;
}) {
  const [progress] = useState(() => new Animated.Value(0));
  const idRef = useRef(0);
  const startedRef = useRef(false);
  const onDoneRef = useRef(onMoveDone);
  useEffect(() => {
    onDoneRef.current = onMoveDone;
  }, [onMoveDone]);
  useEffect(() => {
    if (!run) {
      return;
    }
    const id = ++idRef.current;
    if (!startedRef.current) {
      startedRef.current = true;
      progress.setValue(0);
    }
    const duration = fast ? CEREMONY_TOUCH_MS : Math.max(1, moveMs);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration,
      easing: fast ? ceremonyMotion.touch : Easing.linear,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished && id === idRef.current) {
        onDoneRef.current();
      }
    });
    return () => animation.stop();
  }, [fast, moveMs, progress, run]);
  return { progress, countActive: run && !fast };
}

function OpBlockView({
  block,
  moveMs,
  run,
  fast,
  kickerLine,
  onMoveDone,
}: {
  block: OpBlock;
  moveMs: number;
  run: boolean;
  fast: boolean;
  kickerLine: Animated.Value;
  onMoveDone: () => void;
}) {
  const { height, width } = useWindowDimensions();
  const compact = height < 700;
  const { progress, countActive } = useBlockClock({ run, fast, moveMs, onMoveDone });
  const [ghostsOn, setGhostsOn] = useState(false);
  const [ghostsDone, setGhostsDone] = useState(false);
  const wedgeWidth = compact ? 28 : 32;
  const wedgeHeight = compact ? 32 : 36;
  const gap = compact ? 12 : 14;
  const slotHeight = compact ? 112 : 124;
  const deltaMaxWidth = Math.max(120, width - 40 - wedgeWidth - gap);
  const direction = block.direction;
  const word = opDirectionWord(direction);
  const positive = direction === 'up';
  const neutral = direction === 'stay';
  const momentumTarget = opCounterOvershoot(block.delta, block.to);
  const hasMomentum = momentumTarget != null;
  const contentOpacity = easeOutInterp(progress, moveMs, 0, OP_FADE_MS, 0, 1);
  const deltaScale = interpSamples(progress, moveMs, [
    ...outCubicFraction(0, 280, 1.14, 0.985),
    ...smoothFraction(280, OP_POP_END_MS - 280, 0.985, 1),
    { ms: OP_POP_END_MS, value: 1 },
    { ms: OP_STRIKE_START_MS, value: 1 },
    { ms: OP_STRIKE_START_MS + OP_STRIKE_PEAK_MS, value: 1.05 },
    { ms: OP_STRIKE_START_MS + OP_STRIKE_END_MS, value: 1 },
    { ms: moveMs, value: 1 },
  ]);
  const wedgeOpacity = progress.interpolate({
    inputRange: [0, at(OP_WEDGE_START_MS, moveMs), at(470, moveMs), 1],
    outputRange: [0, 0, 1, 1],
    extrapolate: 'clamp',
  });
  const wedgeTranslateX = neutral
    ? 0
    : easeOutInterp(progress, moveMs, OP_WEDGE_START_MS, OP_WEDGE_MS, -64, 0);
  const wedgeBarScaleX = neutral
    ? easeOutInterp(progress, moveMs, OP_WEDGE_START_MS, OP_WEDGE_MS, 0, 1)
    : 1;
  const ghostLags = compact ? OP_GHOST_LAGS : OP_GHOST_LAGS_NORMAL;
  const showGhosts = run && !fast && !neutral && ghostsOn && !ghostsDone;
  useEffect(() => {
    if (!run || fast || neutral) {
      return;
    }
    const startTimer = setTimeout(() => setGhostsOn(true), OP_WEDGE_START_MS);
    const endTimer = setTimeout(() => setGhostsDone(true), OP_WEDGE_START_MS + OP_WEDGE_MS);
    return () => {
      clearTimeout(startTimer);
      clearTimeout(endTimer);
    };
  }, [fast, neutral, run]);
  const wedgeBlurAt = (ms: number) => {
    const u = at(Math.max(0, Math.min(OP_WEDGE_MS, ms - OP_WEDGE_START_MS)), OP_WEDGE_MS);
    const speed = u <= 0 || u >= 1 ? 0 : Math.pow(1 - u, 2);
    const blur = Math.max(0, Math.min(1, (speed - 0.15) / 0.4));
    const fadeIn = Math.max(0, Math.min(1, (ms - OP_WEDGE_START_MS) / 90));
    return blur * fadeIn;
  };
  const ghostTimes = [0, 380, 390, 400, 420, 440, 460, 480, 500, 510, 520, 600];
  const ghostOpacities = OP_GHOST_OPACITY.map((baseOpacity) =>
    interpSamples(
      progress,
      moveMs,
      ghostTimes.map((ms) => ({ ms, value: baseOpacity * wedgeBlurAt(ms) })),
    ),
  );
  const ghostTranslateX = ghostLags.map((lag) =>
    easeOutInterp(progress, moveMs, OP_WEDGE_START_MS, OP_WEDGE_MS, -64 - lag, -lag),
  );
  const linePulseScale = hasMomentum
    ? 1
    : interpSamples(progress, moveMs, [
        { ms: 0, value: 1 },
        { ms: OP_COUNT_START_MS + OP_MOMENTUM_MS, value: 1 },
        { ms: OP_COUNT_START_MS + OP_MOMENTUM_MS + 70, value: 1.03 },
        { ms: OP_COUNT_START_MS + OP_MOMENTUM_MS + OP_SETTLE_MS, value: 1 },
        { ms: moveMs, value: 1 },
      ]);
  const wordOpacity = easeOutInterp(progress, moveMs, OP_WORD_START_MS, OP_WORD_MS, 0, 1);
  const wordTranslateX = easeOutInterp(progress, moveMs, OP_WORD_START_MS, OP_WORD_MS, -10, 0);
  const lineScaleX = easeOutInterp(progress, moveMs, OP_LINE_START_MS, OP_LINE_MS, 0, 1);
  const lineHighlight = progress.interpolate({
    inputRange: [
      0,
      at(OP_HIGHLIGHT_START_MS, moveMs),
      at(OP_HIGHLIGHT_START_MS + 60, moveMs),
      at(OP_HIGHLIGHT_START_MS + OP_HIGHLIGHT_MS, moveMs),
      1,
    ],
    outputRange: [1, 1, 1.6, 1, 1],
    extrapolate: 'clamp',
  });
  const lineColor = positive ? CEREMONY_RED_STRONG : CEREMONY_MUTED;
  const opLineStyle = {
    fontSize: compact ? 17 : 19,
    lineHeight: compact ? 24 : 26,
    fontWeight: '800' as const,
    letterSpacing: 0.3,
    color: CEREMONY_PAPER,
    fontVariant: ['tabular-nums' as const],
  };
  return (
    <View accessible accessibilityLabel={opAnnouncement(block)} style={{ flex: 1 }}>
      <View style={{ position: 'absolute', left: 0, top: compact ? 54 : 62 }}>
        <CeremonyKicker lineProgress={kickerLine}>OP</CeremonyKicker>
      </View>
      <Animated.View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: contentOpacity,
        }}
      >
        <View style={{ alignItems: 'center', width: '100%' }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              alignSelf: 'stretch',
              height: slotHeight,
              gap,
            }}
          >
            <View
              style={{
                width: wedgeWidth,
                height: wedgeHeight,
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
              }}
            >
              {showGhosts
                ? ghostLags.map((_lag, layerIndex) => (
                    <Animated.View
                      key={`op-wedge-ghost-${layerIndex}`}
                      pointerEvents="none"
                      style={{
                        position: 'absolute',
                        left: 0,
                        top: 0,
                        width: wedgeWidth,
                        height: wedgeHeight,
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: ghostOpacities[layerIndex],
                        transform: [{ translateX: ghostTranslateX[layerIndex] }],
                      }}
                    >
                      <DirectionWedge
                        direction={direction}
                        slotWidth={wedgeWidth}
                        slotHeight={wedgeHeight}
                      />
                    </Animated.View>
                  ))
                : null}
              <Animated.View
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: wedgeWidth,
                  height: wedgeHeight,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: wedgeOpacity,
                  transform: [{ translateX: wedgeTranslateX }],
                }}
              >
                {neutral ? (
                  <Animated.View
                    style={{
                      transformOrigin: 'left center',
                      transform: [{ scaleX: wedgeBarScaleX }],
                    }}
                  >
                    <DirectionWedge
                      direction={direction}
                      slotWidth={wedgeWidth}
                      slotHeight={wedgeHeight}
                    />
                  </Animated.View>
                ) : (
                  <DirectionWedge
                    direction={direction}
                    slotWidth={wedgeWidth}
                    slotHeight={wedgeHeight}
                  />
                )}
              </Animated.View>
            </View>
            <Animated.View
              style={{
                maxWidth: deltaMaxWidth,
                flexShrink: 1,
                transform: [{ scale: deltaScale }],
              }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                maxFontSizeMultiplier={1.05}
                style={[
                  ceremonyDisplay,
                  {
                    fontSize: compact ? 96 : 108,
                    lineHeight: compact ? 104 : 116,
                    letterSpacing: -1.5,
                    color: CEREMONY_PAPER,
                    fontVariant: ['tabular-nums'],
                    textAlign: 'center',
                  },
                ]}
              >
                {block.deltaLabel}
              </Text>
            </Animated.View>
          </View>
          <Animated.View
            style={{
              marginTop: compact ? 16 : 18,
              height: compact ? 24 : 26,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              transform: [{ scale: linePulseScale }],
            }}
          >
            <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={opLineStyle}>
              {`OP ${block.from} → `}
            </Text>
            <AnimatedCountText
              from={block.from}
              to={block.to}
              active={countActive}
              durationMs={OP_MOMENTUM_MS}
              delayMs={OP_COUNT_START_MS}
              midTo={momentumTarget}
              settleMs={hasMomentum ? OP_SETTLE_MS : 0}
              easingFn={ceremonyMotion.count}
              maxFontSizeMultiplier={1.15}
              style={opLineStyle}
            />
          </Animated.View>
          <Animated.View
            style={{
              marginTop: compact ? 10 : 12,
              height: compact ? 17 : 18,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              opacity: wordOpacity,
              transform: [{ translateX: wordTranslateX }],
            }}
          >
            {direction !== 'down' ? (
              <Animated.View
                style={{
                  width: 18,
                  height: 2,
                  backgroundColor: lineColor,
                  transformOrigin: 'left center',
                  transform: [{ scaleX: lineScaleX }, { scaleY: lineHighlight }],
                }}
              />
            ) : null}
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={{
                fontSize: compact ? 12 : 13,
                lineHeight: compact ? 17 : 18,
                fontWeight: '800',
                letterSpacing: 1.4,
                color: positive ? CEREMONY_PAPER : CEREMONY_MUTED,
              }}
            >
              {word}
            </Text>
          </Animated.View>
        </View>
      </Animated.View>
    </View>
  );
}

function PlacementBlockView({
  block,
  moveMs,
  run,
  fast,
  onMoveDone,
}: {
  block: PlacementBlock;
  moveMs: number;
  run: boolean;
  fast: boolean;
  onMoveDone: () => void;
}) {
  const { height } = useWindowDimensions();
  const compact = height < 700;
  const { progress } = useBlockClock({ run, fast, moveMs, onMoveDone });
  const enterOpacity = progress.interpolate({
    inputRange: [0, at(360, moveMs)],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const enterScale = progress.interpolate({
    inputRange: [0, at(360, moveMs)],
    outputRange: [0.94, 1],
    extrapolate: 'clamp',
  });
  const traces = Array.from({ length: block.total }, (_, index) => index);
  return (
    <View
      accessible
      accessibilityLabel={`Em colocação ${block.played} de ${block.total}.`}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
    >
      <Animated.View
        style={{
          alignItems: 'center',
          gap: compact ? 18 : 24,
          alignSelf: 'stretch',
          opacity: enterOpacity,
          transform: [{ scale: enterScale }],
        }}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          maxFontSizeMultiplier={1.05}
          style={[
            ceremonyDisplay,
            {
              fontSize: compact ? 40 : 48,
              lineHeight: compact ? 37 : 45,
              letterSpacing: -0.8,
              textTransform: 'uppercase',
              textAlign: 'center',
              color: CEREMONY_PAPER,
            },
          ]}
        >
          Em colocação
        </Text>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.05}
          style={[
            ceremonyDisplay,
            {
              fontSize: compact ? 96 : 112,
              lineHeight: compact ? 90 : 104,
              letterSpacing: -2,
              color: CEREMONY_PAPER,
              fontVariant: ['tabular-nums'],
              textAlign: 'center',
            },
          ]}
        >
          {`${block.played}/${block.total}`}
        </Text>
        <View style={{ flexDirection: 'row', alignSelf: 'stretch', gap: 8 }}>
          {traces.map((index) => {
            const filled = index < block.played;
            const startMs = 320 + index * 60;
            const endMs = startMs + 170;
            const scaleX = filled
              ? progress.interpolate({
                  inputRange: [at(startMs, moveMs), at(endMs, moveMs)],
                  outputRange: [0, 1],
                  extrapolate: 'clamp',
                })
              : 0;
            return (
              <View
                key={index}
                style={{
                  flex: 1,
                  height: 6,
                  backgroundColor: CEREMONY_LINE,
                  overflow: 'hidden',
                }}
              >
                {filled ? (
                  <Animated.View
                    style={{
                      height: 6,
                      width: '100%',
                      backgroundColor: CEREMONY_RED_STRONG,
                      transformOrigin: 'left center',
                      transform: [{ scaleX }],
                    }}
                  />
                ) : null}
              </View>
            );
          })}
        </View>
      </Animated.View>
    </View>
  );
}

function PositionBlockView({
  block,
  moveMs,
  run,
  fast,
  kickerLine,
  settled,
  onMoveDone,
}: {
  block: PositionBlock;
  moveMs: number;
  run: boolean;
  fast: boolean;
  kickerLine: Animated.Value;
  settled: boolean;
  onMoveDone: () => void;
}) {
  const { height, width } = useWindowDimensions();
  const compact = height < 700;
  const { progress } = useBlockClock({ run, fast, moveMs, onMoveDone });
  const maskId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [ghostsOn, setGhostsOn] = useState(false);
  const [ghostsDone, setGhostsDone] = useState(false);
  const direction = block.direction;
  const isLeft = direction === 'left';
  const positive = direction === 'up' || direction === 'entered';
  const isDown = direction === 'down';
  const statusLabel =
    direction === 'entered'
      ? 'ENTROU NO RANKING'
      : direction === 'left'
        ? 'SEM POSIÇÃO NO RANKING'
        : direction === 'up'
          ? 'SUBIU'
          : 'DESCEU';
  const cells = positionOdometerCells(block.from, block.to, direction);
  const viewportHeight = compact ? 124 : 140;
  const overshoot = compact ? POSITION_OVERSHOOT_COMPACT : POSITION_OVERSHOOT;
  const antDip = compact ? 10 : 12;
  const lags = compact ? POSITION_GHOST_LAGS : POSITION_GHOST_LAGS_NORMAL;
  const targetDistance = Math.max(0, (cells.length - 1) * viewportHeight);
  const finalCell = cells.length > 0 ? cells[cells.length - 1] : null;

  useEffect(() => {
    if (!run || fast || settled || isLeft || cells.length <= 1) {
      return;
    }
    const startTimer = setTimeout(() => setGhostsOn(true), 150);
    const endTimer = setTimeout(() => setGhostsDone(true), 620);
    return () => {
      clearTimeout(startTimer);
      clearTimeout(endTimer);
    };
  }, [cells.length, fast, isLeft, run, settled]);
  const showGhosts =
    run && !fast && !settled && !isLeft && cells.length > 1 && ghostsOn && !ghostsDone;

  const numberFontSize = compact ? 112 : 128;
  const numberLineHeight = compact ? 106 : 120;
  const numberStyle = (color: string) => [
    ceremonyDisplay,
    {
      fontSize: numberFontSize,
      lineHeight: numberLineHeight,
      letterSpacing: -1.6,
      color,
      fontVariant: ['tabular-nums' as const],
      textAlign: 'center' as const,
    },
  ];

  // ---- odômetro (subiu/desceu/entrou) ----
  const O = overshoot;
  const L = POSITION_LAUNCH_MS;
  const C = POSITION_CRUISE_MS;
  const D = POSITION_DECEL_MS;
  const launchStart = POSITION_ANT_MS;
  const cruiseStart = launchStart + L;
  const decelStart = cruiseStart + C;
  const decelEnd = POSITION_ROLL_END_MS;
  const hitStopEnd = decelEnd + POSITION_HITSTOP_MS;
  const bounce1End = hitStopEnd + POSITION_BOUNCE1_MS;
  const bounce2End = bounce1End + POSITION_BOUNCE2_MS;
  const vmax = L / 2 + C + D / 4 > 0 ? (targetDistance + O + antDip) / (L / 2 + C + D / 4) : 0;
  const odoSamples: AnimSample[] = [];
  const pushOdo = (ms: number, value: number) => {
    odoSamples.push({
      ms: Math.max(0, Math.round(ms)),
      value: Object.is(value, -0) ? 0 : value,
    });
  };
  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    const eased = 1 - Math.pow(1 - fraction, 3);
    pushOdo(POSITION_ANT_MS * fraction, -antDip * eased);
  }
  const launchDistance = (vmax * L) / 2;
  for (const fraction of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
    pushOdo(launchStart + L * fraction, -antDip + launchDistance * fraction * fraction);
  }
  const cruiseStartValue = -antDip + launchDistance;
  const cruiseEndValue = cruiseStartValue + vmax * C;
  pushOdo(cruiseStart, cruiseStartValue);
  pushOdo(decelStart, cruiseEndValue);
  const decelDistance = (vmax * D) / 4;
  for (let step = 0; step <= 10; step += 1) {
    const u = step / 10;
    const fraction = 1 - Math.pow(1 - u, 4);
    pushOdo(decelStart + D * u, cruiseEndValue + decelDistance * fraction);
  }
  const targetWithOvershoot = targetDistance + O;
  pushOdo(decelEnd, targetWithOvershoot);
  pushOdo(hitStopEnd, targetWithOvershoot);
  const bounce1From = O;
  const bounce1To = -3;
  OUT_CUBIC_FRACTIONS.forEach((fraction, index) => {
    pushOdo(
      hitStopEnd + POSITION_BOUNCE1_MS * fraction,
      targetDistance + bounce1From + (bounce1To - bounce1From) * OUT_CUBIC_VALUES[index],
    );
  });
  const smoothValues = [0, 0.15625, 0.5, 0.84375, 1];
  const smoothFractions = [0, 0.25, 0.5, 0.75, 1];
  smoothFractions.forEach((fraction, index) => {
    pushOdo(
      bounce1End + POSITION_BOUNCE2_MS * fraction,
      targetDistance + bounce1To * (1 - smoothValues[index]),
    );
  });
  pushOdo(bounce2End, targetDistance);
  pushOdo(moveMs, targetDistance);
  const stripTranslateY = interpSamples(progress, moveMs, odoSamples);

  const positionBlurAt = (ms: number) => {
    let ratio = 0;
    if (ms > launchStart && ms < launchStart + L) {
      ratio = (ms - launchStart) / L;
    } else if (ms >= launchStart + L && ms < decelStart) {
      ratio = 1;
    } else if (ms >= decelStart && ms < decelEnd) {
      const u = (ms - decelStart) / D;
      ratio = Math.pow(1 - u, 3);
    }
    return Math.max(0, Math.min(1, (ratio - 0.18) / 0.42));
  };
  const blurTimes = [
    0,
    140,
    160,
    180,
    200,
    220,
    240,
    260,
    300,
    400,
    420,
    440,
    460,
    480,
    500,
    520,
    540,
    560,
    580,
    600,
    620,
    760,
    moveMs,
  ];
  const ghostOpacities = POSITION_GHOST_OPACITY.map((baseOpacity) =>
    interpSamples(
      progress,
      moveMs,
      blurTimes.map((ms) => ({ ms, value: baseOpacity * positionBlurAt(ms) })),
    ),
  );

  const tagOpacity = easeOutInterp(progress, moveMs, 0, 120, 0, 1);
  const oldSlashScale = easeOutInterp(progress, moveMs, 140, 300, 0, 1);
  const pulsePeak = isDown ? 1.03 : 1.05;
  const pulseScale = interpSamples(progress, moveMs, [
    { ms: 0, value: 1 },
    { ms: 900, value: 1 },
    { ms: 970, value: pulsePeak },
    { ms: 1040, value: 1 },
    { ms: moveMs, value: 1 },
  ]);
  // Tranco da coluna do odômetro: 3/4 dp em 60 ms e volta em 90 ms (840–990).
  const trancoAmp = compact ? 3 : 4;
  const trancoY = interpSamples(progress, moveMs, [
    { ms: 0, value: 0 },
    { ms: hitStopEnd, value: 0 },
    ...outCubicFraction(hitStopEnd, 60, 0, trancoAmp),
    ...smoothFraction(hitStopEnd + 60, 90, trancoAmp, 0),
    { ms: moveMs, value: 0 },
  ]);
  const numberLineScale = easeOutInterp(progress, moveMs, 900, 180, 0, 1);
  const labelOpacity = easeOutInterp(progress, moveMs, 860, 240, 0, 1);
  const labelY = easeOutInterp(progress, moveMs, 860, 240, 8, 0);
  const labelLineScale = easeOutInterp(progress, moveMs, 880, 200, 0, 1);

  // ---- saiu (to = null): fluxo próprio, sem odômetro/ghosts ----
  const leftOldOpacity = interpSamples(progress, moveMs, [
    { ms: 0, value: 0 },
    { ms: 200, value: 1 },
    { ms: 420, value: 1 },
    { ms: 700, value: 0 },
    { ms: moveMs, value: 0 },
  ]);
  const leftOldScale = interpSamples(progress, moveMs, [
    { ms: 0, value: 0.94 },
    { ms: 200, value: 1 },
    { ms: moveMs, value: 1 },
  ]);
  const leftOldX = interpSamples(progress, moveMs, [
    { ms: 0, value: 0 },
    { ms: 420, value: 0 },
    { ms: 700, value: -36 },
    { ms: moveMs, value: -36 },
  ]);
  const leftSlashScale = easeOutInterp(progress, moveMs, 180, 260, 0, 1);
  const leftSlashOpacity = interpSamples(progress, moveMs, [
    { ms: 0, value: 0 },
    { ms: 180, value: 1 },
    { ms: 420, value: 1 },
    { ms: 700, value: 0 },
    { ms: moveMs, value: 0 },
  ]);
  const dashOpacity = interpSamples(progress, moveMs, [
    { ms: 0, value: 0 },
    { ms: 480, value: 0 },
    { ms: 560, value: 1 },
    { ms: moveMs, value: 1 },
  ]);
  const dashY = interpSamples(progress, moveMs, [
    { ms: 0, value: 14 },
    { ms: 480, value: 14 },
    ...outCubicFraction(480, 180, 14, -3),
    ...smoothFraction(660, 80, -3, 0),
    { ms: moveMs, value: 0 },
  ]);
  const dashPulseScale = interpSamples(progress, moveMs, [
    { ms: 0, value: 1 },
    { ms: 760, value: 1 },
    { ms: 830, value: 1.03 },
    { ms: 900, value: 1 },
    { ms: moveMs, value: 1 },
  ]);
  const leftLabelOpacity = easeOutInterp(progress, moveMs, 760, 240, 0, 1);
  const leftLabelY = easeOutInterp(progress, moveMs, 760, 240, 8, 0);

  const renderStrip = (ghost: boolean): ReactNode =>
    cells.map((value, index) => (
      <View
        key={`${ghost ? 'g' : 'b'}-${value}-${index}`}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: -index * viewportHeight,
          height: viewportHeight,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {(() => {
          const text = (
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.05}
              style={[numberStyle(CEREMONY_PAPER), { opacity: isDown ? 0.85 : 1 }]}
            >
              {`#${value}`}
            </Text>
          );
          if (!ghost && index === cells.length - 1) {
            return (
              <Animated.View style={{ transform: [{ scale: pulseScale }] }}>{text}</Animated.View>
            );
          }
          return text;
        })()}
      </View>
    ));

  const staticFinalNumber =
    finalCell != null ? (
      <Animated.View style={{ transform: [{ scale: 1 }] }}>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.05}
          style={[numberStyle(CEREMONY_PAPER), { opacity: isDown ? 0.85 : 1 }]}
        >
          {`#${finalCell}`}
        </Text>
      </Animated.View>
    ) : null;

  return (
    <View
      accessible
      accessibilityLabel={`Posição ${block.fromLabel} para ${block.toLabel}. ${statusLabel}.`}
      style={{ flex: 1 }}
    >
      <View style={{ position: 'absolute', left: 0, top: compact ? 54 : 62 }}>
        <CeremonyKicker lineProgress={kickerLine}>Ranking global</CeremonyKicker>
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: width - 40, alignItems: 'center' }}>
          <View
            style={{
              width: width - 40,
              height: isLeft ? viewportHeight : viewportHeight,
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
            }}
          >
            {/* Tag do antigo (#from riscado) acima do odômetro (subiu/desceu). */}
            {(direction === 'up' || direction === 'down') && (
              <Animated.View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: -((compact ? 48 : 56) + (compact ? 10 : 12)),
                  alignItems: 'center',
                  opacity: tagOpacity,
                  zIndex: 4,
                }}
              >
                <View
                  style={{ alignItems: 'center', justifyContent: 'center', position: 'relative' }}
                >
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.05}
                    style={[
                      ceremonyDisplay,
                      {
                        fontSize: compact ? 56 : 64,
                        lineHeight: compact ? 48 : 56,
                        letterSpacing: -1,
                        color: CEREMONY_MUTED,
                        fontVariant: ['tabular-nums'],
                        includeFontPadding: false,
                      },
                    ]}
                  >
                    {block.fromLabel}
                  </Text>
                  <Animated.View
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      top: (compact ? 48 : 56) / 2 - 1.5,
                      height: 3,
                      backgroundColor: CEREMONY_RED_STRONG,
                      transformOrigin: 'left center',
                      transform: [{ scaleX: oldSlashScale }],
                    }}
                  />
                </View>
              </Animated.View>
            )}

            {isLeft ? (
              <>
                <Animated.View
                  style={{
                    position: 'absolute',
                    opacity: leftOldOpacity,
                    transform: [{ translateX: leftOldX }, { scale: leftOldScale }],
                  }}
                >
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={1.05}
                    style={numberStyle(CEREMONY_MUTED)}
                  >
                    {block.fromLabel}
                  </Text>
                </Animated.View>
                {block.fromLabel !== '—' ? (
                  <Animated.View
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      width: Math.max(120, (width - 40) * 0.62),
                      height: 3,
                      backgroundColor: CEREMONY_RED_STRONG,
                      transformOrigin: 'left center',
                      opacity: leftSlashOpacity,
                      transform: [{ scaleX: leftSlashScale }],
                    }}
                  />
                ) : null}
                <Animated.View
                  style={{
                    opacity: dashOpacity,
                    transform: [{ translateY: dashY }, { scale: dashPulseScale }],
                  }}
                >
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={1.05}
                    style={numberStyle(CEREMONY_MUTED)}
                  >
                    —
                  </Text>
                </Animated.View>
              </>
            ) : (
              <>
                {settled ? (
                  <View
                    style={{
                      width: width - 40,
                      height: viewportHeight,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {staticFinalNumber}
                  </View>
                ) : (
                  <View
                    style={{
                      width: width - 40,
                      height: viewportHeight,
                      overflow: 'hidden',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Animated.View
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        top: 0,
                        height: viewportHeight,
                        transform: [{ translateY: trancoY }],
                      }}
                    >
                      <Animated.View
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          top: 0,
                          height: viewportHeight,
                          transform: [{ translateY: stripTranslateY }],
                        }}
                      >
                        {renderStrip(false)}
                        {showGhosts
                          ? lags.map((lag, layerIndex) => (
                              <Animated.View
                                key={`pos-ghost-${layerIndex}`}
                                pointerEvents="none"
                                style={{
                                  position: 'absolute',
                                  left: 0,
                                  right: 0,
                                  top: 0,
                                  height: viewportHeight,
                                  opacity: ghostOpacities[layerIndex],
                                  transform: [{ translateY: -lag }],
                                }}
                              >
                                {renderStrip(true)}
                              </Animated.View>
                            ))
                          : null}
                      </Animated.View>
                    </Animated.View>
                    {/* Máscaras pretas de 14 dp (topo/base) do viewport. */}
                    <View
                      pointerEvents="none"
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        top: 0,
                        height: 14,
                      }}
                    >
                      <Svg width="100%" height={14} preserveAspectRatio="none">
                        <Defs>
                          <LinearGradient id={`${maskId}-top`} x1="0" y1="0" x2="0" y2="1">
                            <Stop offset="0" stopColor="#0E0E10" stopOpacity="1" />
                            <Stop offset="1" stopColor="#0E0E10" stopOpacity="0" />
                          </LinearGradient>
                        </Defs>
                        <Rect width="100%" height="100%" fill={`url(#${maskId}-top)`} />
                      </Svg>
                    </View>
                    <View
                      pointerEvents="none"
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: 0,
                        height: 14,
                      }}
                    >
                      <Svg width="100%" height={14} preserveAspectRatio="none">
                        <Defs>
                          <LinearGradient id={`${maskId}-bottom`} x1="0" y1="0" x2="0" y2="1">
                            <Stop offset="0" stopColor="#0E0E10" stopOpacity="0" />
                            <Stop offset="1" stopColor="#0E0E10" stopOpacity="1" />
                          </LinearGradient>
                        </Defs>
                        <Rect width="100%" height="100%" fill={`url(#${maskId}-bottom)`} />
                      </Svg>
                    </View>
                  </View>
                )}
                {positive ? (
                  <Animated.View
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      bottom: 0,
                      left: (width - 40) / 2 - 42,
                      width: 84,
                      height: 3,
                      backgroundColor: CEREMONY_RED_STRONG,
                      transformOrigin: 'center center',
                      transform: [{ scaleX: numberLineScale }],
                    }}
                  />
                ) : null}
              </>
            )}
          </View>

          <Animated.View
            style={{
              marginTop: compact ? 10 : 12,
              alignItems: 'center',
              opacity: isLeft ? leftLabelOpacity : labelOpacity,
              transform: [{ translateY: isLeft ? leftLabelY : labelY }],
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {positive ? (
                <Animated.View
                  style={{
                    width: 18,
                    height: 2,
                    backgroundColor: CEREMONY_RED_STRONG,
                    transformOrigin: 'left center',
                    transform: [{ scaleX: labelLineScale }],
                  }}
                />
              ) : null}
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={{
                  fontSize: compact ? 12 : 13,
                  lineHeight: 17,
                  fontWeight: '800',
                  letterSpacing: 1.3,
                  textTransform: 'uppercase',
                  color: positive ? CEREMONY_PAPER : CEREMONY_MUTED,
                }}
              >
                {statusLabel}
              </Text>
            </View>
          </Animated.View>
        </View>
      </View>
    </View>
  );
}

function EloBlockView({
  block,
  mode,
  reduceMotion,
  run,
  accelerateTick,
  settled,
  onMoveDone,
}: {
  block: EloBlock;
  mode: 'isolated' | 'post-match';
  reduceMotion: boolean;
  run: boolean;
  accelerateTick: number;
  settled: boolean;
  onMoveDone: () => void;
}) {
  return (
    <View style={{ flex: 1, marginHorizontal: -20 }}>
      <EloLadderView
        block={block}
        mode={mode}
        reduceMotion={reduceMotion}
        run={run}
        accelerateTick={accelerateTick}
        startAtFinal={false}
        settled={settled}
        onMoveDone={onMoveDone}
      />
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Resumo final                                                               */
/* -------------------------------------------------------------------------- */

function FinalSummary({
  plan,
  compact,
  staticFinal,
}: {
  plan: CeremonyPlan;
  compact: boolean;
  staticFinal: boolean;
}) {
  const { height } = useWindowDimensions();
  const isCompact = compact || height < 700;
  const [clock] = useState(() => new Animated.Value(staticFinal ? 1 : 0));
  useEffect(() => {
    if (staticFinal) {
      clock.stopAnimation();
      clock.setValue(1);
      return;
    }
    clock.setValue(0);
    const run = Animated.timing(clock, {
      toValue: 1,
      duration: SUMMARY_ENTER_MS,
      easing: (value) => value,
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [clock, staticFinal]);

  if (plan.kind === 'elo') {
    const block = plan.blocks[0];
    if (block?.kind !== 'elo') {
      return null;
    }
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <Image
          source={ELO_ART[block.toKey]}
          style={{ width: isCompact ? 150 : 176, height: isCompact ? 150 : 176 }}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            ceremonyDisplay,
            {
              fontSize: isCompact ? 40 : 48,
              lineHeight: isCompact ? 38 : 46,
              letterSpacing: -0.8,
              textTransform: 'uppercase',
              color: CEREMONY_PAPER,
              textAlign: 'center',
            },
          ]}
        >
          {block.label}
        </Text>
        <Text
          style={{
            fontSize: 13,
            lineHeight: 18,
            fontWeight: '800',
            letterSpacing: 1.2,
            color: CEREMONY_PAPER,
            fontVariant: ['tabular-nums'],
          }}
        >
          {`${block.op} OP`}
        </Text>
        {block.direction !== 'down' ? (
          <View style={{ width: 96, height: 3, backgroundColor: CEREMONY_RED_STRONG }} />
        ) : null}
      </View>
    );
  }

  const lineScaleX = easeOutInterp(
    clock,
    SUMMARY_ENTER_MS,
    SUMMARY_LINE_START_MS,
    SUMMARY_LINE_MS,
    0,
    1,
  );
  const pulseScale = interpSamples(clock, SUMMARY_ENTER_MS, [
    { ms: 0, value: 1 },
    { ms: SUMMARY_PULSE_START_MS, value: 1 },
    { ms: SUMMARY_PULSE_START_MS + SUMMARY_PULSE_DOWN_MS, value: 1.015 },
    {
      ms: SUMMARY_PULSE_START_MS + SUMMARY_PULSE_DOWN_MS + SUMMARY_PULSE_UP_MS,
      value: 1,
    },
    { ms: SUMMARY_ENTER_MS, value: 1 },
  ]);

  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 6,
      }}
    >
      <Animated.View
        style={{
          width: '100%',
          alignItems: 'center',
          justifyContent: 'center',
          gap: isCompact ? 14 : 20,
          transform: [{ scale: pulseScale }],
        }}
      >
        {plan.blocks.map((block, index) => {
          const rowStart = SUMMARY_ROW_START_MS + index * SUMMARY_ROW_STAGGER_MS;
          const rowOpacity = easeOutInterp(clock, SUMMARY_ENTER_MS, rowStart, SUMMARY_ROW_MS, 0, 1);
          const rowY = easeOutInterp(clock, SUMMARY_ENTER_MS, rowStart, SUMMARY_ROW_MS, 10, 0);
          const rowScale = easeOutInterp(
            clock,
            SUMMARY_ENTER_MS,
            rowStart,
            SUMMARY_ROW_MS,
            0.98,
            1,
          );
          let rowBody: ReactNode;
          if (block.kind === 'op') {
            rowBody = (
              <View style={{ alignItems: 'center', gap: 2 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                  }}
                >
                  <DirectionWedge direction={block.direction} slotWidth={20} slotHeight={24} />
                  <Text
                    maxFontSizeMultiplier={1.05}
                    style={[
                      ceremonyDisplay,
                      {
                        fontSize: isCompact ? 54 : 68,
                        lineHeight: isCompact ? 60 : 74,
                        letterSpacing: -1.2,
                        color: CEREMONY_PAPER,
                        fontVariant: ['tabular-nums'],
                      },
                    ]}
                  >
                    {block.deltaLabel}
                  </Text>
                </View>
                <Text
                  style={{
                    fontSize: 15,
                    lineHeight: 20,
                    fontWeight: '800',
                    color: CEREMONY_PAPER,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {`OP ${block.from} → ${block.to}`}
                </Text>
              </View>
            );
          } else if (block.kind === 'placement') {
            rowBody = (
              <View style={{ alignItems: 'center', gap: 8 }}>
                <Text
                  style={[
                    ceremonyDisplay,
                    {
                      fontSize: isCompact ? 34 : 40,
                      lineHeight: isCompact ? 32 : 38,
                      textTransform: 'uppercase',
                      color: CEREMONY_PAPER,
                      textAlign: 'center',
                    },
                  ]}
                >
                  {`EM COLOCAÇÃO ${block.played}/${block.total}`}
                </Text>
                <View style={{ flexDirection: 'row', alignSelf: 'stretch', gap: 6 }}>
                  {Array.from({ length: block.total }, (_, trace) => (
                    <View
                      key={trace}
                      style={{
                        flex: 1,
                        height: 4,
                        backgroundColor: trace < block.played ? CEREMONY_RED_STRONG : CEREMONY_LINE,
                      }}
                    />
                  ))}
                </View>
              </View>
            );
          } else if (block.kind === 'elo') {
            rowBody = (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Image
                  source={ELO_ART[block.toKey]}
                  style={{ width: isCompact ? 76 : 84, height: isCompact ? 76 : 84 }}
                  resizeMode="contain"
                  accessibilityIgnoresInvertColors
                />
                <View style={{ gap: 1 }}>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      ceremonyDisplay,
                      {
                        fontSize: isCompact ? 28 : 32,
                        lineHeight: isCompact ? 28 : 32,
                        letterSpacing: -0.5,
                        textTransform: 'uppercase',
                        color: CEREMONY_PAPER,
                      },
                    ]}
                  >
                    {block.label}
                  </Text>
                  <Text
                    style={{
                      fontSize: 12,
                      lineHeight: 16,
                      fontWeight: '800',
                      letterSpacing: 1,
                      color: CEREMONY_PAPER,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {`${block.op} OP`}
                  </Text>
                </View>
              </View>
            );
          } else {
            rowBody = (
              <View style={{ alignItems: 'center', gap: 2 }}>
                <Text
                  maxFontSizeMultiplier={1.05}
                  style={[
                    ceremonyDisplay,
                    {
                      fontSize: isCompact ? 48 : 58,
                      lineHeight: isCompact ? 46 : 56,
                      letterSpacing: -1,
                      color: CEREMONY_PAPER,
                      fontVariant: ['tabular-nums'],
                    },
                  ]}
                >
                  {block.direction === 'entered'
                    ? block.toLabel
                    : block.direction === 'left'
                      ? '—'
                      : `${block.fromLabel} → ${block.toLabel}`}
                </Text>
                <Text
                  style={{
                    fontSize: 12,
                    lineHeight: 16,
                    fontWeight: '800',
                    letterSpacing: 1.1,
                    textTransform: 'uppercase',
                    color: CEREMONY_MUTED,
                  }}
                >
                  {block.direction === 'entered'
                    ? 'Entrou no ranking'
                    : block.direction === 'left'
                      ? 'Sem posição no ranking'
                      : block.direction === 'up'
                        ? 'Subiu'
                        : 'Desceu'}
                </Text>
              </View>
            );
          }
          return (
            <Animated.View
              key={index}
              style={{
                width: '100%',
                alignItems: 'center',
                opacity: rowOpacity,
                transform: [{ translateY: rowY }, { scale: rowScale }],
              }}
            >
              {rowBody}
            </Animated.View>
          );
        })}
        <Animated.View
          style={{
            alignSelf: 'stretch',
            height: 2,
            marginTop: 4,
            backgroundColor: CEREMONY_RED_STRONG,
            transformOrigin: 'center center',
            transform: [{ scaleX: lineScaleX }],
          }}
        />
      </Animated.View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Overlay                                                                    */
/* -------------------------------------------------------------------------- */

export function RatingCeremonyOverlay({
  plan,
  onDone,
}: {
  plan: CeremonyPlan;
  onDone: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const { height } = useWindowDimensions();
  const compact = height < 700;
  const isEloScene = plan.kind === 'elo';
  const blocks = plan.blocks;
  const blockCount = blocks.length;
  const summaryIndex = blockCount;

  const onDoneRef = useRef(onDone);
  const finishedRef = useRef(false);
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  const [phase, setPhaseState] = useState<ScenePhase>(reduceMotion ? 'reduced' : 'move');
  const phaseRef = useRef<ScenePhase>(reduceMotion ? 'reduced' : 'move');
  const setPhase = useCallback((next: ScenePhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);
  const [fast, setFast] = useState(false);
  const [accelerateTick, setAccelerateTick] = useState(0);
  const arrivedAtRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [skipOverlay, setSkipOverlay] = useState(false);
  const summaryAnnouncedRef = useRef(false);

  const [overlayOpacity] = useState(() => new Animated.Value(1));
  const [enterAnim] = useState(() => new Animated.Value(1));
  const [exitAnim] = useState(() => new Animated.Value(0));
  const [kickerLine] = useState(() => new Animated.Value(1));
  const [skippedFade] = useState(() => new Animated.Value(0));

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  const finishNow = useCallback(() => {
    if (finishedRef.current) {
      return;
    }
    finishedRef.current = true;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    onDoneRef.current();
  }, []);

  const setTimer = useCallback((fn: () => void, ms: number) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      fn();
    }, ms);
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    [],
  );

  const announce = useCallback((message: string) => {
    AccessibilityInfo.announceForAccessibility(message);
  }, []);

  const beginClose = useCallback(
    (fadeMs: number) => {
      if (finishedRef.current) {
        return;
      }
      clearTimer();
      setPhase('closing');
      overlayOpacity.stopAnimation();
      const run = Animated.timing(overlayOpacity, {
        toValue: 0,
        duration: Math.max(0, fadeMs),
        easing: ceremonyMotion.exit,
        useNativeDriver: true,
      });
      run.start(({ finished }) => {
        if (finished) {
          finishNow();
        }
      });
    },
    [clearTimer, finishNow, overlayOpacity, setPhase],
  );

  const blockHoldMs = useCallback(
    (blockIndex: number): number => {
      if (plan.kind === 'elo') {
        return plan.finalHoldMs;
      }
      return plan.steps[blockIndex]?.holdMs ?? 0;
    },
    [plan],
  );

  const blockMoveMs = useCallback(
    (blockIndex: number): number => {
      if (plan.kind === 'elo') {
        return plan.steps[0]?.moveMs ?? 0;
      }
      return plan.steps[blockIndex]?.moveMs ?? 0;
    },
    [plan],
  );

  const enterFinalHold = useCallback(() => {
    setPhase('finalHold');
    if (!summaryAnnouncedRef.current) {
      summaryAnnouncedRef.current = true;
      announce(summaryAnnouncement(plan));
    }
    setTimer(() => beginClose(plan.fadeMs || CEREMONY_FADE_MS), POST_MATCH_FINAL_HOLD_MS);
  }, [announce, beginClose, plan, setPhase, setTimer]);

  const startExitTo = useCallback(
    (target: number, isSummary: boolean) => {
      clearTimer();
      setPhase('exit');
      exitAnim.stopAnimation();
      exitAnim.setValue(0);
      const run = Animated.timing(exitAnim, {
        toValue: 1,
        duration: CEREMONY_EXIT_MS,
        easing: ceremonyMotion.exit,
        useNativeDriver: true,
      });
      run.start(({ finished }) => {
        if (!finished || phaseRef.current !== 'exit') {
          return;
        }
        setIndex(target);
        indexRef.current = target;
        setFast(false);
        setAccelerateTick(0);
        // A entrada (e o filete do kicker, quando o bloco tem) é iniciada no
        // efeito pós-commit — nunca antes de a view nativa do bloco montar.
        enterAnim.stopAnimation();
        enterAnim.setValue(0);
        setPhase(isSummary ? 'finalEnter' : 'enter');
      });
    },
    [clearTimer, enterAnim, exitAnim, setPhase],
  );

  // Entrada do próximo bloco: só o `enterAnim` (wrapper sempre montado) comanda
  // a fase; o filete do kicker anima em paralelo apenas nos blocos que o
  // desenham (OP/Posição). Em Elo/Colocação o `kickerLine` não tem view nativa
  // e não pode travar a respiração/avanço para `move`.
  useEffect(() => {
    if (reduceMotion) {
      return;
    }
    if (phase === 'finalEnter') {
      enterAnim.stopAnimation();
      enterAnim.setValue(0);
      const enter = Animated.timing(enterAnim, {
        toValue: 1,
        duration: CEREMONY_ENTER_MS,
        easing: ceremonyMotion.enter,
        useNativeDriver: true,
      });
      enter.start(({ finished }) => {
        if (!finished || phaseRef.current !== 'finalEnter') {
          return;
        }
        // A cascata do resumo dura 900 ms; o hold de 2.600 ms começa aos 900 ms.
        setTimer(
          () => {
            if (phaseRef.current === 'finalEnter') {
              enterFinalHold();
            }
          },
          Math.max(0, SUMMARY_ENTER_MS - CEREMONY_ENTER_MS),
        );
      });
      return () => enter.stop();
    }
    if (phase !== 'enter') {
      return;
    }
    enterAnim.stopAnimation();
    enterAnim.setValue(0);
    const enter = Animated.timing(enterAnim, {
      toValue: 1,
      duration: CEREMONY_ENTER_MS,
      easing: ceremonyMotion.enter,
      useNativeDriver: true,
    });
    enter.start(({ finished }) => {
      if (!finished || phaseRef.current !== 'enter') {
        return;
      }
      setTimer(() => {
        if (phaseRef.current === 'enter') {
          setPhase('move');
        }
      }, CEREMONY_BREATH_MS);
    });
    let line: Animated.CompositeAnimation | null = null;
    const block = blocks[index];
    if (block && ceremonyBlockUsesKickerLine(block.kind)) {
      kickerLine.stopAnimation();
      kickerLine.setValue(0);
      line = Animated.timing(kickerLine, {
        toValue: 1,
        duration: CEREMONY_KICKER_LINE_MS,
        easing: ceremonyMotion.enter,
        useNativeDriver: true,
      });
      line.start();
    }
    return () => {
      enter.stop();
      line?.stop();
    };
  }, [
    blocks,
    enterAnim,
    enterFinalHold,
    index,
    kickerLine,
    phase,
    reduceMotion,
    setPhase,
    setTimer,
  ]);

  const enterHold = useCallback(() => {
    if (phaseRef.current !== 'move') {
      return;
    }
    clearTimer();
    const currentIndex = indexRef.current;
    arrivedAtRef.current = Date.now();
    setPhase('hold');
    const block = blocks[currentIndex];
    if (block) {
      announce(blockAnnouncement(block));
    }
    setTimer(() => {
      if (isEloScene) {
        beginClose(plan.fadeMs || CEREMONY_FADE_MS);
        return;
      }
      const next = ceremonyNextBlockTarget(plan, currentIndex);
      startExitTo(next.index, next.isSummary);
    }, blockHoldMs(currentIndex));
  }, [
    announce,
    beginClose,
    blockHoldMs,
    blocks,
    clearTimer,
    isEloScene,
    plan,
    setPhase,
    setTimer,
    startExitTo,
  ]);

  const skip = useCallback(() => {
    if (finishedRef.current) {
      return;
    }
    const current = phaseRef.current;
    if (current === 'skipped' || current === 'reduced' || current === 'finalHold') {
      finishNow();
      return;
    }
    if (current === 'closing' || current === 'done') {
      return;
    }
    clearTimer();
    setSkipOverlay(true);
    setPhase('skipped');
    if (!summaryAnnouncedRef.current) {
      summaryAnnouncedRef.current = true;
      announce(summaryAnnouncement(plan));
    }
    skippedFade.stopAnimation();
    skippedFade.setValue(0);
    const fade = Animated.timing(skippedFade, {
      toValue: 1,
      duration: SKIP_FADE_MS,
      easing: ceremonyMotion.enter,
      useNativeDriver: true,
    });
    fade.start();
    setTimer(() => beginClose(SKIP_FADE_MS), SKIP_HOLD_MS);
  }, [announce, beginClose, clearTimer, finishNow, plan, setPhase, setTimer, skippedFade]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      skip();
      return true;
    });
    return () => subscription.remove();
  }, [skip]);

  // Versão calma: estado final estático direto, sem transição nem contagem.
  useEffect(() => {
    if (!reduceMotion) {
      return;
    }
    phaseRef.current = 'reduced';
    if (!summaryAnnouncedRef.current) {
      summaryAnnouncedRef.current = true;
      announce(summaryAnnouncement(plan));
    }
    const timer = setTimeout(() => {
      if (!finishedRef.current) {
        finishNow();
      }
    }, CEREMONY_REDUCED_HOLD_MS);
    return () => clearTimeout(timer);
  }, [announce, finishNow, plan, reduceMotion]);

  const fastEnterBlock = useCallback(
    (target: number) => {
      clearTimer();
      setIndex(target);
      indexRef.current = target;
      setPhase('move');
      setFast(true);
      setAccelerateTick((value) => value + 1);
      enterAnim.stopAnimation();
      enterAnim.setValue(1);
      const targetBlock = blocks[target];
      if (targetBlock && ceremonyBlockUsesKickerLine(targetBlock.kind)) {
        kickerLine.stopAnimation();
        kickerLine.setValue(1);
      }
    },
    [blocks, clearTimer, enterAnim, kickerLine, setPhase],
  );

  const fastEnterSummary = useCallback(() => {
    clearTimer();
    setIndex(summaryIndex);
    indexRef.current = summaryIndex;
    setFast(false);
    enterAnim.stopAnimation();
    enterAnim.setValue(1);
    enterFinalHold();
  }, [clearTimer, enterAnim, enterFinalHold, summaryIndex]);

  const handleTouch = useCallback(() => {
    const current = phaseRef.current;
    if (current === 'move') {
      if (fast) {
        return;
      }
      setFast(true);
      setAccelerateTick((value) => value + 1);
      return;
    }
    if (current === 'hold') {
      if (Date.now() - arrivedAtRef.current < CEREMONY_TOUCH_GUARD_MS) {
        return;
      }
      const currentIndex = indexRef.current;
      clearTimer();
      if (isEloScene) {
        beginClose(plan.fadeMs || CEREMONY_FADE_MS);
        return;
      }
      const next = ceremonyNextBlockTarget(plan, currentIndex);
      startExitTo(next.index, next.isSummary);
      return;
    }
    if (current === 'exit') {
      const next = ceremonyNextBlockTarget(plan, indexRef.current);
      if (next.isSummary) {
        fastEnterSummary();
      } else {
        fastEnterBlock(next.index);
      }
      return;
    }
    if (current === 'enter') {
      enterAnim.stopAnimation();
      enterAnim.setValue(1);
      const currentBlock = blocks[indexRef.current];
      if (currentBlock && ceremonyBlockUsesKickerLine(currentBlock.kind)) {
        kickerLine.stopAnimation();
        kickerLine.setValue(1);
      }
      setPhase('move');
      setFast(true);
      setAccelerateTick((value) => value + 1);
      return;
    }
    if (current === 'finalEnter') {
      enterAnim.stopAnimation();
      const run = Animated.timing(enterAnim, {
        toValue: 1,
        duration: CEREMONY_TOUCH_MS,
        easing: ceremonyMotion.touch,
        useNativeDriver: true,
      });
      run.start(({ finished }) => {
        if (finished && phaseRef.current === 'finalEnter') {
          enterFinalHold();
        }
      });
      return;
    }
    if (current === 'finalHold') {
      beginClose(plan.fadeMs || CEREMONY_FADE_MS);
      return;
    }
    if (current === 'skipped' || current === 'reduced') {
      finishNow();
    }
  }, [
    beginClose,
    blocks,
    clearTimer,
    enterAnim,
    enterFinalHold,
    fast,
    fastEnterBlock,
    fastEnterSummary,
    finishNow,
    isEloScene,
    kickerLine,
    plan,
    setPhase,
    startExitTo,
  ]);

  const renderFinal = (staticFinal: boolean): ReactNode => {
    if (isEloScene) {
      const block = blocks[0];
      if (block?.kind !== 'elo') {
        return null;
      }
      return (
        <View style={{ flex: 1, marginHorizontal: -20 }}>
          <EloLadderView
            block={block}
            mode="isolated"
            reduceMotion={staticFinal}
            run={false}
            accelerateTick={0}
            startAtFinal
          />
        </View>
      );
    }
    return (
      <View style={{ flex: 1, paddingHorizontal: 0 }}>
        <FinalSummary plan={plan} compact={compact} staticFinal={staticFinal} />
      </View>
    );
  };

  const renderBlock = (blockIndex: number): ReactNode => {
    const block = blocks[blockIndex];
    if (!block) {
      return null;
    }
    const run = phase === 'move';
    const key = `${blockIndex}-${block.kind}`;
    if (block.kind === 'op') {
      return (
        <OpBlockView
          key={key}
          block={block}
          moveMs={blockMoveMs(blockIndex) || POST_MATCH_OP_MS}
          run={run}
          fast={fast}
          kickerLine={kickerLine}
          onMoveDone={enterHold}
        />
      );
    }
    if (block.kind === 'placement') {
      return (
        <PlacementBlockView
          key={key}
          block={block}
          moveMs={blockMoveMs(blockIndex) || POST_MATCH_PLACEMENT_MS}
          run={run}
          fast={fast}
          onMoveDone={enterHold}
        />
      );
    }
    if (block.kind === 'position') {
      return (
        <PositionBlockView
          key={key}
          block={block}
          moveMs={blockMoveMs(blockIndex) || POST_MATCH_POSITION_MS}
          run={run}
          fast={fast}
          kickerLine={kickerLine}
          settled={phase === 'hold' || phase === 'closing' || phase === 'exit'}
          onMoveDone={enterHold}
        />
      );
    }
    return (
      <EloBlockView
        key={key}
        block={block}
        mode={isEloScene ? 'isolated' : 'post-match'}
        reduceMotion={reduceMotion}
        run={run}
        accelerateTick={accelerateTick}
        settled={phase === 'hold' || phase === 'closing' || phase === 'exit'}
        onMoveDone={enterHold}
      />
    );
  };

  let wrapperOpacity: Animated.Value | Animated.AnimatedInterpolation<number> | number = 1;
  let wrapperScale: Animated.Value | Animated.AnimatedInterpolation<number> | number = 1;
  let wrapperTranslateY: Animated.Value | Animated.AnimatedInterpolation<number> | number = 0;
  if (phase === 'exit') {
    wrapperOpacity = exitAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
    wrapperScale = exitAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0.96] });
    wrapperTranslateY = exitAnim.interpolate({ inputRange: [0, 1], outputRange: [0, -12] });
  } else if (phase === 'enter') {
    wrapperOpacity = enterAnim;
    wrapperScale = enterAnim.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] });
    wrapperTranslateY = enterAnim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });
  } else if (phase === 'finalEnter') {
    wrapperOpacity = enterAnim;
    wrapperScale = enterAnim.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] });
    wrapperTranslateY = enterAnim.interpolate({ inputRange: [0, 1], outputRange: [8, 0] });
  }
  const wrapperStyle = {
    opacity: wrapperOpacity,
    transform: [{ scale: wrapperScale }, { translateY: wrapperTranslateY }],
  };

  const isSummary = !isEloScene && index === summaryIndex;
  let content: ReactNode;
  if (reduceMotion || phase === 'reduced') {
    content = renderFinal(true);
  } else if (isSummary || phase === 'finalEnter' || phase === 'finalHold') {
    content = renderFinal(phase === 'finalHold' || phase === 'closing' || phase === 'enter');
  } else {
    content = renderBlock(index);
  }
  const showSkipOverlay =
    !reduceMotion && skipOverlay && (phase === 'skipped' || phase === 'closing');
  const touchEnabled = phase !== 'closing' && phase !== 'done';

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { opacity: overlayOpacity, zIndex: 80, elevation: 80 }]}
    >
      <CeremonyBackdrop absolute>
        {reduceMotion || phase === 'reduced' ? (
          <Animated.View style={[styles.fill, wrapperStyle]}>{content}</Animated.View>
        ) : (
          <>
            {!showSkipOverlay ? (
              <Animated.View pointerEvents="none" style={[styles.fill, wrapperStyle]}>
                {content}
              </Animated.View>
            ) : null}
            {showSkipOverlay ? (
              <Animated.View pointerEvents="none" style={[styles.fill, { opacity: skippedFade }]}>
                {renderFinal(true)}
              </Animated.View>
            ) : null}
          </>
        )}
        {touchEnabled ? (
          <CeremonyTouchSurface onPress={reduceMotion ? finishNow : handleTouch} />
        ) : null}
        <CeremonySkip onPress={skip} />
      </CeremonyBackdrop>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
