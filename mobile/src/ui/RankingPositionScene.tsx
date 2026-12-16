import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, BackHandler, useWindowDimensions, View } from 'react-native';

import {
  rankingCameraPath,
  rankingSceneStages,
  type RankingPositionChange,
  type RankingSceneRow,
} from '../state/ceremonies';
import {
  CEREMONY_LINE,
  CEREMONY_MUTED,
  CEREMONY_PAPER,
  CEREMONY_RED_STRONG,
  CeremonyBackdrop,
  CeremonyKicker,
  CeremonySkip,
  ceremonyDisplay,
} from './ceremonyKit';
import { easing, useReducedMotion } from './motion';
import { Text } from './text';

const SKIP_HOLD_MS = 180;
const REDUCED_HOLD_MS = 500;

/**
 * Cena 5 — posição no ranking global.
 *
 * A lista de posições fica parada; só a câmera se move na vertical (um único
 * `translateY` no palco) até a linha `Você`. Ao chegar, apenas `Você` cresce e
 * revela `#N` em Anton com `Subiu`/`Desceu`/`Entrou no ranking`/`Sem posição
 * no ranking`; as outras linhas ficam menores e mais apagadas. Pular/voltar
 * mostra o estado final; reduced motion já nasce nele.
 */
export function RankingPositionScene({
  change,
  rows,
  onDone,
}: {
  change: RankingPositionChange;
  rows: RankingSceneRow[];
  onDone: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const stages = rankingSceneStages(reduceMotion);
  const { height } = useWindowDimensions();
  const compact = height < 700;
  const rowHeight = compact ? 64 : 74;
  const viewportHeight = Math.max(300, height - (compact ? 110 : 140));
  const path = rankingCameraPath(rows, change.from, change);
  const centreOffset = (index: number) => viewportHeight / 2 - (index * rowHeight + rowHeight / 2);
  const fromY = centreOffset(path.startIndex);
  const toY = centreOffset(path.endIndex);
  const [camera] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  const [focus] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  const [stage, setStage] = useState<'running' | 'holding' | 'skipped'>(
    reduceMotion ? 'holding' : 'running',
  );
  const onDoneRef = useRef(onDone);
  const finishedRef = useRef(false);
  const finishNow = useCallback(() => {
    if (finishedRef.current) {
      return;
    }
    finishedRef.current = true;
    onDoneRef.current();
  }, []);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    camera.stopAnimation();
    focus.stopAnimation();
    if (reduceMotion || stage !== 'running') {
      camera.setValue(1);
      focus.setValue(1);
      return;
    }
    camera.setValue(0);
    focus.setValue(0);
    const run = Animated.sequence([
      Animated.timing(camera, {
        toValue: 1,
        duration: stages.cameraMs,
        easing: easing.standard,
        useNativeDriver: true,
      }),
      Animated.timing(focus, {
        toValue: 1,
        duration: stages.focusMs,
        easing: easing.enter,
        useNativeDriver: true,
      }),
    ]);
    run.start(({ finished }) => {
      if (finished) {
        setStage('holding');
      }
    });
    return () => {
      run.stop();
    };
  }, [camera, focus, reduceMotion, stage, stages.cameraMs, stages.focusMs]);

  useEffect(() => {
    if (stage === 'running') {
      return;
    }
    const delay =
      stage === 'skipped' ? SKIP_HOLD_MS : reduceMotion ? REDUCED_HOLD_MS : stages.holdMs;
    const timer = setTimeout(finishNow, delay);
    return () => clearTimeout(timer);
  }, [finishNow, reduceMotion, stage, stages.holdMs]);

  const announcedRef = useRef(false);
  useEffect(() => {
    if (stage === 'running' || announcedRef.current) {
      return;
    }
    announcedRef.current = true;
    AccessibilityInfo.announceForAccessibility(
      change.direction === 'left'
        ? 'Você saiu do ranking. Sem posição no ranking.'
        : `Você: ${change.positionText}. ${change.label}.`,
    );
  }, [change, stage]);

  const skip = useCallback(() => {
    if (finishedRef.current) {
      return;
    }
    if (stage !== 'running') {
      finishNow();
      return;
    }
    setStage('skipped');
  }, [finishNow, stage]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      skip();
      return true;
    });
    return () => subscription.remove();
  }, [skip]);

  useEffect(() => {
    if (rows.length === 0) {
      finishNow();
    }
  }, [finishNow, rows.length]);

  if (rows.length === 0) {
    return null;
  }

  const translateY = camera.interpolate({
    inputRange: [0, 1],
    outputRange: [fromY, toY],
    extrapolate: 'clamp',
  });
  const statusOpacity = focus.interpolate({
    inputRange: [0, 0.35, 1],
    outputRange: [0, 0, 1],
    extrapolate: 'clamp',
  });

  return (
    <CeremonyBackdrop absolute>
      <View style={{ paddingTop: compact ? 52 : 60 }}>
        <CeremonyKicker>Ranking global</CeremonyKicker>
      </View>
      <View style={{ height: viewportHeight, overflow: 'hidden', marginTop: 8 }}>
        <Animated.View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            transform: [{ translateY }],
          }}
        >
          {rows.map((row) => {
            const rowScale = focus.interpolate({
              inputRange: [0, 1],
              outputRange: row.isMe ? [1, 1.045] : [1, 0.86],
            });
            const rowOpacity = focus.interpolate({
              inputRange: [0, 1],
              outputRange: row.isMe ? [1, 1] : [1, 0.34],
            });
            const positionLabel =
              row.position == null ? '—' : `#${String(row.position).padStart(2, '0')}`;
            const positionText = row.isMe ? change.positionText : positionLabel;
            return (
              <Animated.View
                key={row.key}
                style={{
                  height: rowHeight,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingLeft: row.isMe ? 8 : 0,
                  borderBottomWidth: 1,
                  borderBottomColor: CEREMONY_LINE,
                  borderLeftWidth: row.isMe ? 3 : 0,
                  borderLeftColor: row.isMe ? CEREMONY_RED_STRONG : 'transparent',
                  opacity: rowOpacity,
                  transform: [{ scale: rowScale }],
                }}
              >
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.1}
                  style={[
                    ceremonyDisplay,
                    {
                      width: row.isMe ? 54 : 46,
                      fontSize: row.isMe ? (compact ? 26 : 30) : compact ? 19 : 21,
                      lineHeight: row.isMe ? (compact ? 28 : 32) : compact ? 20 : 22,
                      letterSpacing: -0.3,
                      color: row.isMe ? CEREMONY_PAPER : CEREMONY_MUTED,
                      fontVariant: ['tabular-nums'],
                    },
                  ]}
                >
                  {positionText}
                </Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: row.isMe ? 15 : 14,
                      lineHeight: 19,
                      fontWeight: row.isMe ? '800' : '700',
                      color: row.isMe ? CEREMONY_PAPER : CEREMONY_MUTED,
                    }}
                  >
                    {row.isMe ? 'Você' : row.name}
                  </Text>
                  {row.isMe ? (
                    <Animated.View style={{ opacity: statusOpacity }}>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 11,
                          lineHeight: 15,
                          fontWeight: '800',
                          letterSpacing: 1.1,
                          textTransform: 'uppercase',
                          color:
                            change.direction === 'up' || change.direction === 'entered'
                              ? CEREMONY_RED_STRONG
                              : CEREMONY_MUTED,
                        }}
                      >
                        {change.label}
                      </Text>
                    </Animated.View>
                  ) : row.metaLabel ? (
                    <Text
                      numberOfLines={1}
                      style={{ fontSize: 11.5, lineHeight: 15, color: CEREMONY_MUTED }}
                    >
                      {row.metaLabel}
                    </Text>
                  ) : null}
                </View>
                {row.opLabel ? (
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 11.5,
                      lineHeight: 15,
                      fontWeight: '800',
                      color: row.isMe ? CEREMONY_PAPER : CEREMONY_MUTED,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {row.opLabel}
                  </Text>
                ) : null}
              </Animated.View>
            );
          })}
        </Animated.View>
      </View>
      <CeremonySkip onPress={skip} />
    </CeremonyBackdrop>
  );
}
