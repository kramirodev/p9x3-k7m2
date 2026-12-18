import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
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
import Svg, { Polygon, Rect } from 'react-native-svg';

import {
  CEREMONY_BREATH_MS,
  CEREMONY_ENTER_MS,
  CEREMONY_EXIT_MS,
  CEREMONY_FADE_MS,
  CEREMONY_KICKER_LINE_MS,
  CEREMONY_REDUCED_HOLD_MS,
  CEREMONY_TOUCH_GUARD_MS,
  CEREMONY_TOUCH_MS,
  POST_MATCH_FINAL_HOLD_MS,
  POST_MATCH_OP_MS,
  POST_MATCH_PLACEMENT_MS,
  POST_MATCH_POSITION_MS,
  ceremonyBlockUsesKickerLine,
  ceremonyNextBlockTarget,
  eloDirectionWord,
  opDirectionWord,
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
  const wedgeWidth = compact ? 28 : 32;
  const wedgeHeight = compact ? 32 : 36;
  const gap = compact ? 12 : 14;
  const slotHeight = compact ? 112 : 124;
  const deltaMaxWidth = Math.max(120, width - 40 - wedgeWidth - gap);
  const direction = block.direction;
  const word = opDirectionWord(direction);
  const positive = direction === 'up';
  const neutral = direction === 'stay';
  const contentOpacity = easeOutInterp(progress, moveMs, 0, 360, 0, 1);
  const contentScale = easeOutInterp(progress, moveMs, 0, 360, 1.12, 1);
  const wedgeOpacity = progress.interpolate({
    inputRange: [0, at(380, moveMs), at(470, moveMs), 1],
    outputRange: [0, 0, 1, 1],
    extrapolate: 'clamp',
  });
  const wedgeTranslateX = neutral ? 0 : easeOutInterp(progress, moveMs, 380, 220, -64, 0);
  const wedgeBarScaleX = neutral ? easeOutInterp(progress, moveMs, 380, 220, 0, 1) : 1;
  const deltaScale = progress.interpolate({
    inputRange: [at(0, moveMs), at(600, moveMs), at(690, moveMs), at(780, moveMs), 1],
    outputRange: [1, 1, 1.045, 1, 1],
    extrapolate: 'clamp',
  });
  const wordOpacity = easeOutInterp(progress, moveMs, 660, 240, 0, 1);
  const wordTranslateX = easeOutInterp(progress, moveMs, 660, 240, -10, 0);
  const lineScaleX = easeOutInterp(progress, moveMs, 660, 240, 0, 1);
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
          transform: [{ scale: contentScale }],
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
            <Animated.View
              style={{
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
          <View
            style={{
              marginTop: compact ? 16 : 18,
              height: compact ? 24 : 26,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={opLineStyle}>
              {`OP ${block.from} → `}
            </Text>
            <AnimatedCountText
              from={block.from}
              to={block.to}
              active={countActive}
              durationMs={700}
              delayMs={360}
              easingFn={ceremonyMotion.count}
              maxFontSizeMultiplier={1.15}
              style={opLineStyle}
            />
          </View>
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
                  transform: [{ scaleX: lineScaleX }],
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
  onMoveDone,
}: {
  block: PositionBlock;
  moveMs: number;
  run: boolean;
  fast: boolean;
  kickerLine: Animated.Value;
  onMoveDone: () => void;
}) {
  const { height, width } = useWindowDimensions();
  const compact = height < 700;
  const { progress } = useBlockClock({ run, fast, moveMs, onMoveDone });
  const oldOpacity = progress.interpolate({
    inputRange: [0, at(60, moveMs), at(420, moveMs), at(560, moveMs)],
    outputRange: [0.2, 1, 1, 0],
    extrapolate: 'clamp',
  });
  const oldX = progress.interpolate({
    inputRange: [at(420, moveMs), at(560, moveMs)],
    outputRange: [0, -36],
    extrapolate: 'clamp',
  });
  const slashScale = progress.interpolate({
    inputRange: [at(100, moveMs), at(460, moveMs)],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const slashOpacity = progress.interpolate({
    inputRange: [0, at(60, moveMs), at(460, moveMs), at(560, moveMs)],
    outputRange: [0, 1, 1, 0],
    extrapolate: 'clamp',
  });
  const newOpacity = progress.interpolate({
    inputRange: [0, at(420, moveMs), at(800, moveMs)],
    outputRange: [0, 0, 1],
    extrapolate: 'clamp',
  });
  const newX = progress.interpolate({
    inputRange: [at(420, moveMs), at(1150, moveMs)],
    outputRange: [56, 0],
    extrapolate: 'clamp',
  });
  const newScale = progress.interpolate({
    inputRange: [at(420, moveMs), at(1150, moveMs)],
    outputRange: [0.9, 1],
    extrapolate: 'clamp',
  });
  const statusOpacity = progress.interpolate({
    inputRange: [at(1150, moveMs), at(1390, moveMs)],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const statusY = progress.interpolate({
    inputRange: [at(1150, moveMs), at(1390, moveMs)],
    outputRange: [8, 0],
    extrapolate: 'clamp',
  });
  const statusLine = progress.interpolate({
    inputRange: [at(1200, moveMs), at(1390, moveMs)],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const positive = block.direction === 'up' || block.direction === 'entered';
  const statusLabel =
    block.direction === 'entered'
      ? 'ENTROU NO RANKING'
      : block.direction === 'left'
        ? 'SEM POSIÇÃO NO RANKING'
        : block.direction === 'up'
          ? 'SUBIU'
          : 'DESCEU';
  const numberStyle = (size: number, color: string) => [
    ceremonyDisplay,
    {
      fontSize: size,
      lineHeight: size * 0.94,
      letterSpacing: -1.6,
      color,
      fontVariant: ['tabular-nums' as const],
      textAlign: 'center' as const,
    },
  ];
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
        <View
          style={{
            width: width - 40,
            height: compact ? 128 : 140,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Animated.View
            style={{
              position: 'absolute',
              opacity: oldOpacity,
              transform: [{ translateX: oldX }],
            }}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.05}
              style={numberStyle(compact ? 64 : 76, CEREMONY_MUTED)}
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
                opacity: slashOpacity,
                transform: [{ scaleX: slashScale }],
              }}
            />
          ) : null}
          <Animated.View
            style={{
              opacity: newOpacity,
              transform: [{ translateX: newX }, { scale: newScale }],
            }}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.05}
              style={numberStyle(compact ? 112 : 128, CEREMONY_PAPER)}
            >
              {block.toLabel}
            </Text>
          </Animated.View>
        </View>
        <Animated.View
          style={{
            marginTop: compact ? 8 : 14,
            alignItems: 'center',
            gap: 8,
            opacity: statusOpacity,
            transform: [{ translateY: statusY }],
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
                  transform: [{ scaleX: statusLine }],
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
  const [line] = useState(() => new Animated.Value(staticFinal ? 1 : 0));
  useEffect(() => {
    if (staticFinal) {
      line.setValue(1);
      return;
    }
    line.setValue(0);
    const run = Animated.timing(line, {
      toValue: 1,
      duration: 240,
      easing: ceremonyMotion.enter,
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [line, staticFinal]);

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

  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 6,
        gap: isCompact ? 14 : 20,
      }}
    >
      {plan.blocks.map((block, index) => {
        if (block.kind === 'op') {
          return (
            <View key={index} style={{ alignItems: 'center', gap: 2 }}>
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
        }
        if (block.kind === 'placement') {
          return (
            <View key={index} style={{ alignItems: 'center', gap: 8 }}>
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
        }
        if (block.kind === 'elo') {
          return (
            <View key={index} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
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
        }
        return (
          <View key={index} style={{ alignItems: 'center', gap: 2 }}>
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
      })}
      <Animated.View
        style={{
          alignSelf: 'stretch',
          height: 2,
          marginTop: 4,
          backgroundColor: CEREMONY_RED_STRONG,
          transformOrigin: 'center center',
          transform: [{ scaleX: line }],
        }}
      />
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
        if (finished && phaseRef.current === 'finalEnter') {
          enterFinalHold();
        }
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
