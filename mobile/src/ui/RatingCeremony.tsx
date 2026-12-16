import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Image,
  useWindowDimensions,
  View,
} from 'react-native';

import {
  ELO_CAMERA_MS,
  ELO_FINAL_HOLD_MS,
  ELO_FOCUS_MS,
  POST_MATCH_BLOCK_MS,
  POST_MATCH_FINAL_HOLD_MS,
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
  CeremonyBackdrop,
  CeremonyKicker,
  CeremonySkip,
  ceremonyDisplay,
  useAnimatedCount,
} from './ceremonyKit';
import { easing, useReducedMotion } from './motion';
import { Text } from './text';
import { ELO_ART } from './tierArt';

const SKIP_HOLD_MS = 180;
const REDUCED_HOLD_MS = 500;
const ELO_BLOCK_CAMERA_MS = 320;
const ELO_BLOCK_FOCUS_MS = POST_MATCH_BLOCK_MS - ELO_BLOCK_CAMERA_MS;

export type RatingCeremonyEvent = {
  id: number;
  formatId: string;
  plan: CeremonyPlan;
};

function summaryAnnouncement(plan: CeremonyPlan): string {
  const parts: string[] = [];
  for (const block of plan.blocks) {
    if (block.kind === 'op') {
      parts.push(`OP ${block.from} para ${block.to}, ${block.deltaLabel}.`);
    } else if (block.kind === 'placement') {
      parts.push(`Em colocação ${block.played} de ${block.total}.`);
    } else if (block.kind === 'elo') {
      parts.push(`Nova divisão: ${block.label}, ${block.op} OP.`);
    } else if (block.kind === 'position') {
      parts.push(
        block.direction === 'left'
          ? 'Sem posição no ranking.'
          : block.direction === 'entered'
            ? `Entrou no ranking em ${block.toLabel}.`
            : `Posição ${block.toLabel}.`,
      );
    }
  }
  return parts.join(' ');
}

function OpBlockView({
  block,
  reduceMotion,
  onFinished,
}: {
  block: OpBlock;
  reduceMotion: boolean;
  onFinished: () => void;
}) {
  const { height } = useWindowDimensions();
  const compact = height < 700;
  const [progress] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  const finishedRef = useRef(onFinished);
  useEffect(() => {
    finishedRef.current = onFinished;
  }, [onFinished]);
  const shown = useAnimatedCount({
    from: block.from,
    to: block.to,
    active: !reduceMotion,
    durationMs: POST_MATCH_BLOCK_MS,
  });
  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const run = Animated.timing(progress, {
      toValue: 1,
      duration: POST_MATCH_BLOCK_MS,
      easing: easing.standard,
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (finished) {
        finishedRef.current();
      }
    });
    return () => run.stop();
  }, [progress, reduceMotion]);
  const travel = block.direction === 'up' ? -30 : block.direction === 'down' ? 30 : 0;
  const bigTranslateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, travel],
  });
  const bigOpacity = progress.interpolate({
    inputRange: [0, 0.22, 1],
    outputRange: [0, 1, 1],
  });
  const bigScale = progress.interpolate({
    inputRange: [0, 0.3, 1],
    outputRange: [0.88, 1, 1],
  });
  const smallOpacity = progress.interpolate({
    inputRange: [0, 0.15, 1],
    outputRange: [0, 1, 1],
  });
  return (
    <View
      accessible
      accessibilityLabel={`OP ${block.from} para ${block.to}. ${block.deltaLabel}.`}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: compact ? 4 : 10 }}
    >
      <CeremonyKicker>OP</CeremonyKicker>
      <Animated.View
        style={{
          opacity: bigOpacity,
          transform: [{ translateY: bigTranslateY }, { scale: bigScale }],
        }}
      >
        <Text
          maxFontSizeMultiplier={1.05}
          adjustsFontSizeToFit
          numberOfLines={1}
          style={[
            ceremonyDisplay,
            {
              fontSize: compact ? 92 : 118,
              lineHeight: compact ? 94 : 118,
              letterSpacing: -2,
              color: CEREMONY_PAPER,
              fontVariant: ['tabular-nums'],
            },
          ]}
        >
          {block.deltaLabel}
        </Text>
      </Animated.View>
      <Animated.View
        style={{
          opacity: smallOpacity,
          transform: [{ translateY: bigTranslateY }],
        }}
      >
        <Text
          maxFontSizeMultiplier={1.15}
          numberOfLines={1}
          style={{
            fontSize: compact ? 18 : 21,
            lineHeight: compact ? 24 : 28,
            fontWeight: '800',
            letterSpacing: 0.4,
            color: CEREMONY_PAPER,
            fontVariant: ['tabular-nums'],
          }}
        >
          {`OP ${block.from} → ${shown}`}
        </Text>
      </Animated.View>
    </View>
  );
}

function PlacementBlockView({
  block,
  reduceMotion,
  onFinished,
}: {
  block: PlacementBlock;
  reduceMotion: boolean;
  onFinished: () => void;
}) {
  const { height } = useWindowDimensions();
  const compact = height < 700;
  const [progress] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  const finishedRef = useRef(onFinished);
  useEffect(() => {
    finishedRef.current = onFinished;
  }, [onFinished]);
  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const run = Animated.timing(progress, {
      toValue: 1,
      duration: POST_MATCH_BLOCK_MS,
      easing: easing.enter,
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (finished) {
        finishedRef.current();
      }
    });
    return () => run.stop();
  }, [progress, reduceMotion]);
  const traces = Array.from({ length: block.total }, (_, index) => index);
  return (
    <View
      accessible
      accessibilityLabel={`Em colocação ${block.played} de ${block.total}.`}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: compact ? 16 : 22 }}
    >
      <Text
        numberOfLines={2}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        style={[
          ceremonyDisplay,
          {
            fontSize: compact ? 40 : 48,
            lineHeight: compact ? 38 : 46,
            letterSpacing: -0.8,
            textTransform: 'uppercase',
            textAlign: 'center',
            color: CEREMONY_PAPER,
          },
        ]}
      >
        {`EM COLOCAÇÃO\n${block.played}/${block.total}`}
      </Text>
      <View style={{ flexDirection: 'row', alignSelf: 'stretch', gap: 8 }}>
        {traces.map((index) => {
          const filled = index < block.played;
          const scaleX = filled
            ? progress.interpolate({
                inputRange: [
                  Math.max(0, (index / Math.max(1, block.played)) * 0.75),
                  Math.min(1, ((index + 1) / Math.max(1, block.played)) * 0.75 + 0.1),
                ],
                outputRange: [0, 1],
                extrapolate: 'clamp',
              })
            : 0;
          return (
            <View
              key={index}
              style={{
                flex: 1,
                height: 5,
                backgroundColor: CEREMONY_LINE,
                overflow: 'hidden',
              }}
            >
              {filled ? (
                <Animated.View
                  style={{
                    height: 5,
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
    </View>
  );
}

function PositionBlockView({
  block,
  reduceMotion,
  onFinished,
}: {
  block: PositionBlock;
  reduceMotion: boolean;
  onFinished: () => void;
}) {
  const { height, width } = useWindowDimensions();
  const compact = height < 700;
  const [progress] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  const finishedRef = useRef(onFinished);
  useEffect(() => {
    finishedRef.current = onFinished;
  }, [onFinished]);
  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const run = Animated.timing(progress, {
      toValue: 1,
      duration: POST_MATCH_BLOCK_MS,
      easing: easing.standard,
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (finished) {
        finishedRef.current();
      }
    });
    return () => run.stop();
  }, [progress, reduceMotion]);
  const oldX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -Math.max(240, width * 0.9)],
  });
  const oldOpacity = progress.interpolate({
    inputRange: [0, 0.85, 1],
    outputRange: [1, 0.15, 0],
  });
  const newX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [Math.max(240, width * 0.9), 0],
  });
  const newOpacity = progress.interpolate({
    inputRange: [0, 0.35, 0.7, 1],
    outputRange: [0, 0.2, 0.9, 1],
  });
  const label = (value: string, dim?: boolean) => (
    <Text
      numberOfLines={1}
      adjustsFontSizeToFit
      style={[
        ceremonyDisplay,
        {
          fontSize: compact ? 62 : 76,
          lineHeight: compact ? 62 : 76,
          letterSpacing: -1.4,
          color: dim ? CEREMONY_MUTED : CEREMONY_PAPER,
          fontVariant: ['tabular-nums'],
        },
      ]}
    >
      {value}
    </Text>
  );
  return (
    <View
      accessible
      accessibilityLabel={`Posição ${block.fromLabel} para ${block.toLabel}.`}
      style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}
    >
      <View style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View
          style={{
            position: 'absolute',
            opacity: oldOpacity,
            transform: [{ translateX: oldX }],
          }}
        >
          {label(block.fromLabel, true)}
        </Animated.View>
        <Animated.View style={{ opacity: newOpacity, transform: [{ translateX: newX }] }}>
          {label(block.toLabel)}
        </Animated.View>
      </View>
    </View>
  );
}

function EloBlockView({
  block,
  cameraMs,
  focusMs,
  showUpLine,
  startAtFinal,
  onFinished,
}: {
  block: EloBlock;
  cameraMs: number;
  focusMs: number;
  showUpLine: boolean;
  startAtFinal: boolean;
  onFinished: () => void;
}) {
  return (
    <View style={{ flex: 1, marginHorizontal: -20 }}>
      <EloLadderView
        block={block}
        cameraMs={cameraMs}
        focusMs={focusMs}
        showUpLine={showUpLine}
        startAtFinal={startAtFinal}
        onFinished={onFinished}
      />
    </View>
  );
}

function FinalSummary({ plan, compact }: { plan: CeremonyPlan; compact: boolean }) {
  if (plan.kind === 'elo') {
    const block = plan.blocks[0];
    if (block?.kind !== 'elo') {
      return null;
    }
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <Image
          source={ELO_ART[block.toKey]}
          style={{ width: compact ? 116 : 142, height: compact ? 116 : 142 }}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            ceremonyDisplay,
            {
              fontSize: compact ? 36 : 44,
              lineHeight: compact ? 38 : 44,
              letterSpacing: -0.7,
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
          <View
            style={{
              height: 3,
              alignSelf: 'stretch',
              marginHorizontal: -20,
              backgroundColor: CEREMONY_RED_STRONG,
            }}
          />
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
        gap: compact ? 14 : 20,
        paddingHorizontal: 6,
      }}
    >
      {plan.blocks.map((block, index) => {
        if (block.kind === 'op') {
          return (
            <View key={index} style={{ alignItems: 'center', gap: 2 }}>
              <Text
                style={[
                  ceremonyDisplay,
                  {
                    fontSize: compact ? 54 : 68,
                    lineHeight: compact ? 54 : 68,
                    letterSpacing: -1.2,
                    color: CEREMONY_PAPER,
                    fontVariant: ['tabular-nums'],
                  },
                ]}
              >
                {block.deltaLabel}
              </Text>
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
                    fontSize: compact ? 34 : 40,
                    lineHeight: compact ? 34 : 40,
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
                style={{ width: compact ? 58 : 68, height: compact ? 58 : 68 }}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
              />
              <View style={{ gap: 1 }}>
                <Text
                  style={[
                    ceremonyDisplay,
                    {
                      fontSize: compact ? 28 : 32,
                      lineHeight: compact ? 28 : 32,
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
              style={[
                ceremonyDisplay,
                {
                  fontSize: compact ? 48 : 58,
                  lineHeight: compact ? 48 : 58,
                  letterSpacing: -1,
                  color: CEREMONY_PAPER,
                  fontVariant: ['tabular-nums'],
                },
              ]}
            >
              {block.direction === 'entered'
                ? `${block.toLabel}`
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
                  : 'Posição'}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Cenas 1 e 2 do storyboard: pós-partida em sequência (OP → elo → posição)
 * ou cena dedicada de elo (~1 s). Sempre montada a partir de um `plan` gerado
 * por snapshots já confirmados do servidor. Pular/voltar levam ao estado final;
 * reduced motion mostra o estado final direto, sem contagem nem câmera.
 */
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
  const onDoneRef = useRef(onDone);
  const finishedRef = useRef(false);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);
  const finishNow = useCallback(() => {
    if (finishedRef.current) {
      return;
    }
    finishedRef.current = true;
    onDoneRef.current();
  }, []);
  const isEloScene = plan.kind === 'elo';
  const eloBlock = plan.blocks[0]?.kind === 'elo' ? plan.blocks[0] : null;
  const [stepIndex, setStepIndex] = useState(0);
  const [finalPhase, setFinalPhase] = useState(reduceMotion);
  const [skipped, setSkipped] = useState(false);
  const [eloStage, setEloStage] = useState<'running' | 'holding' | 'skipped'>(
    reduceMotion ? 'holding' : 'running',
  );
  const announcedRef = useRef(false);

  const finalVisible = isEloScene ? eloStage !== 'running' : finalPhase;

  useEffect(() => {
    if (!finalVisible || announcedRef.current) {
      return;
    }
    announcedRef.current = true;
    AccessibilityInfo.announceForAccessibility(summaryAnnouncement(plan));
  }, [finalVisible, plan]);

  // Timer do estado final (natural, pulo ou reduced motion).
  useEffect(() => {
    if (isEloScene) {
      if (eloStage === 'running') {
        return;
      }
      const delay =
        eloStage === 'skipped' ? SKIP_HOLD_MS : reduceMotion ? REDUCED_HOLD_MS : ELO_FINAL_HOLD_MS;
      const timer = setTimeout(finishNow, delay);
      return () => clearTimeout(timer);
    }
    if (!finalPhase) {
      return;
    }
    const delay = skipped
      ? SKIP_HOLD_MS
      : reduceMotion
        ? REDUCED_HOLD_MS
        : POST_MATCH_FINAL_HOLD_MS;
    const timer = setTimeout(finishNow, delay);
    return () => clearTimeout(timer);
  }, [eloStage, finalPhase, finishNow, isEloScene, reduceMotion, skipped]);

  const skip = useCallback(() => {
    if (finishedRef.current) {
      return;
    }
    if (isEloScene) {
      if (eloStage !== 'running') {
        finishNow();
        return;
      }
      setSkipped(true);
      setEloStage('skipped');
      return;
    }
    if (finalPhase) {
      finishNow();
      return;
    }
    setSkipped(true);
    setFinalPhase(true);
  }, [eloStage, finalPhase, finishNow, isEloScene]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      skip();
      return true;
    });
    return () => subscription.remove();
  }, [skip]);

  const advanceBlock = useCallback(
    (index: number) => {
      if (index + 1 < plan.blocks.length) {
        setStepIndex(index + 1);
      } else {
        setFinalPhase(true);
      }
    },
    [plan.blocks.length],
  );

  let content: ReactNode;
  if (isEloScene) {
    if (!eloBlock) {
      return null;
    }
    content = (
      <EloBlockView
        block={eloBlock}
        cameraMs={ELO_CAMERA_MS}
        focusMs={ELO_FOCUS_MS}
        showUpLine={eloBlock.direction === 'up' || eloBlock.direction === 'lenda'}
        startAtFinal={reduceMotion || eloStage !== 'running'}
        onFinished={() => setEloStage('holding')}
      />
    );
  } else if (finalPhase) {
    content = (
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <FinalSummary plan={plan} compact={compact} />
      </View>
    );
  } else {
    const block: RatingBlock | undefined = plan.blocks[stepIndex];
    if (!block) {
      content = null;
    } else if (block.kind === 'op') {
      content = (
        <OpBlockView
          key={`op-${stepIndex}`}
          block={block}
          reduceMotion={reduceMotion}
          onFinished={() => advanceBlock(stepIndex)}
        />
      );
    } else if (block.kind === 'placement') {
      content = (
        <PlacementBlockView
          key={`placement-${stepIndex}`}
          block={block}
          reduceMotion={reduceMotion}
          onFinished={() => advanceBlock(stepIndex)}
        />
      );
    } else if (block.kind === 'position') {
      content = (
        <PositionBlockView
          key={`position-${stepIndex}`}
          block={block}
          reduceMotion={reduceMotion}
          onFinished={() => advanceBlock(stepIndex)}
        />
      );
    } else {
      content = (
        <EloBlockView
          key={`elo-${stepIndex}`}
          block={block}
          cameraMs={ELO_BLOCK_CAMERA_MS}
          focusMs={ELO_BLOCK_FOCUS_MS}
          showUpLine={false}
          startAtFinal={false}
          onFinished={() => advanceBlock(stepIndex)}
        />
      );
    }
  }

  return (
    <CeremonyBackdrop absolute>
      {content}
      <CeremonySkip onPress={skip} />
    </CeremonyBackdrop>
  );
}
