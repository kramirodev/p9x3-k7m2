import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Pressable,
  useWindowDimensions,
  View,
} from 'react-native';

import type { VisualIdentity } from '../api/types';
import { matchFoundTimeline, type MatchFoundTimeline } from '../state/ceremonies';
import { Btn } from './kit';
import {
  CEREMONY_LINE,
  CEREMONY_MUTED,
  CEREMONY_PAPER,
  CeremonyBackdrop,
  CeremonySkip,
  ceremonyDisplay,
} from './ceremonyKit';
import { easing, useReducedMotion } from './motion';
import { PlayerAvatar } from './PlayerAvatar';
import { Text } from './text';

export type MatchFoundPlayer = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  identity?: Partial<VisualIdentity> | null;
  checkedIn?: boolean;
};

export type MatchFoundModel = {
  formatLabel: string;
  timeLabel: string;
  placeLabel: string;
  players: MatchFoundPlayer[];
};

function stepRange(timeline: MatchFoundTimeline, name: string, index: number | null = null) {
  return (
    timeline.steps.find((step) => step.name === name && (index == null || step.index === index)) ??
    null
  );
}

/**
 * Cena 3 — partida encontrada.
 *
 * Tela preta cobre a fila: formato/esporte entra em Anton deslizando de baixo,
 * horário e local entram abaixo, cada avatar entra da direita para o seu lugar
 * em fila e, quando o último lugar é preenchido, o CTA vermelho sobe para o
 * rodapé. Sair/confirmar é responsabilidade do chamador (`leaving` dispara a
 * saída por cima para revelar o lobby real). Pular/voltar pula a entrada para o
 * estado final (botão visível); depois de pronto o voltar normal do app vale.
 */
export function MatchFoundScene({
  model,
  busy,
  leaving,
  onConfirm,
  onDecline,
  onLeaveComplete,
}: {
  model: MatchFoundModel;
  busy: boolean;
  leaving: boolean;
  onConfirm: () => void;
  onDecline: () => void;
  onLeaveComplete: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const { height } = useWindowDimensions();
  const compact = height < 700;
  const timeline = useMemo(
    () => matchFoundTimeline(model.players.length, reduceMotion),
    [model.players.length, reduceMotion],
  );
  const [clock] = useState(() => new Animated.Value(reduceMotion ? timeline.totalMs : 0));
  const [exit] = useState(() => new Animated.Value(0));
  const [finished, setFinished] = useState(reduceMotion);
  const runningRef = useRef<Animated.CompositeAnimation | null>(null);
  const leaveDoneRef = useRef(onLeaveComplete);
  const finishedRef = useRef(finished);

  useEffect(() => {
    leaveDoneRef.current = onLeaveComplete;
    finishedRef.current = finished;
  }, [finished, onLeaveComplete]);

  // Entrada única: um relógio em ms dirige todas as interpolações no driver
  // nativo; os avatares entram em fila pelos seus próprios intervalos.
  useEffect(() => {
    runningRef.current?.stop();
    runningRef.current = null;
    if (reduceMotion) {
      clock.stopAnimation();
      clock.setValue(timeline.totalMs);
      return;
    }
    clock.setValue(0);
    const run = Animated.timing(clock, {
      toValue: timeline.totalMs,
      duration: timeline.totalMs,
      easing: (value: number) => value,
      useNativeDriver: true,
    });
    runningRef.current = run;
    run.start(({ finished: done }) => {
      runningRef.current = null;
      if (done) {
        setFinished(true);
      }
    });
    return () => {
      run.stop();
    };
  }, [clock, reduceMotion, timeline.totalMs]);

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(
      `Partida encontrada: ${model.formatLabel}. ${model.timeLabel}. ${model.placeLabel}.`,
    );
  }, [model.formatLabel, model.placeLabel, model.timeLabel]);

  const skip = useCallback(() => {
    if (finishedRef.current) {
      return;
    }
    runningRef.current?.stop();
    runningRef.current = null;
    clock.stopAnimation();
    clock.setValue(timeline.totalMs);
    setFinished(true);
  }, [clock, timeline.totalMs]);

  useEffect(() => {
    if (finished) {
      return;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      skip();
      return true;
    });
    return () => subscription.remove();
  }, [finished, skip]);

  useEffect(() => {
    if (!leaving) {
      return;
    }
    runningRef.current?.stop();
    runningRef.current = null;
    clock.stopAnimation();
    clock.setValue(timeline.totalMs);
    exit.setValue(0);
    const run = Animated.timing(exit, {
      toValue: 1,
      duration: reduceMotion ? 100 : 200,
      easing: easing.exit,
      useNativeDriver: true,
    });
    run.start(({ finished: done }) => {
      if (done) {
        leaveDoneRef.current();
      }
    });
    return () => run.stop();
  }, [clock, exit, leaving, reduceMotion, timeline.totalMs]);

  const at = (inputRange: number[], outputRange: number[]) =>
    clock.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });

  const titleStep = stepRange(timeline, 'title');
  const infoStep = stepRange(timeline, 'info');
  const buttonStep = stepRange(timeline, 'button');
  const titleOpacity = titleStep
    ? at([titleStep.startMs, titleStep.startMs + titleStep.durationMs * 0.7], [0, 1])
    : 1;
  const titleY = titleStep ? at([titleStep.startMs, titleStep.endMs], [44, 0]) : 0;
  const infoOpacity = infoStep
    ? at([infoStep.startMs, infoStep.startMs + infoStep.durationMs * 0.75], [0, 1])
    : 1;
  const infoY = infoStep ? at([infoStep.startMs, infoStep.endMs], [18, 0]) : 0;
  const buttonOpacity = buttonStep
    ? at([buttonStep.startMs, buttonStep.startMs + buttonStep.durationMs * 0.75], [0, 1])
    : 1;
  const buttonY = buttonStep ? at([buttonStep.startMs, buttonStep.endMs], [28, 0]) : 0;
  const slideFrom = 96;
  const exitOpacity = exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const exitY = exit.interpolate({ inputRange: [0, 1], outputRange: [0, -22] });

  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 30,
        opacity: exitOpacity,
        transform: [{ translateY: exitY }],
      }}
      pointerEvents={leaving ? 'none' : 'auto'}
    >
      <CeremonyBackdrop style={{ flex: 1, justifyContent: 'space-between' }}>
        <View style={{ flex: 1, justifyContent: 'center', gap: compact ? 18 : 26 }}>
          <View style={{ alignItems: 'center', gap: compact ? 6 : 10 }}>
            <Animated.View
              style={{
                opacity: titleOpacity,
                transform: [{ translateY: titleY }],
                paddingHorizontal: 4,
              }}
            >
              <Text
                accessibilityRole="header"
                numberOfLines={3}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                maxFontSizeMultiplier={1.1}
                style={[
                  ceremonyDisplay,
                  {
                    fontSize: compact ? 44 : 54,
                    lineHeight: compact ? 42 : 52,
                    letterSpacing: -1.1,
                    textTransform: 'uppercase',
                    textAlign: 'center',
                    color: CEREMONY_PAPER,
                  },
                ]}
              >
                {model.formatLabel}
              </Text>
            </Animated.View>
            <Animated.View
              style={{
                opacity: infoOpacity,
                transform: [{ translateY: infoY }],
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[
                  ceremonyDisplay,
                  {
                    fontSize: compact ? 24 : 28,
                    lineHeight: compact ? 26 : 30,
                    letterSpacing: -0.2,
                    color: CEREMONY_PAPER,
                    textAlign: 'center',
                    fontVariant: ['tabular-nums'],
                  },
                ]}
              >
                {model.timeLabel}
              </Text>
              <Text
                numberOfLines={2}
                style={{
                  fontSize: 13,
                  lineHeight: 18,
                  fontWeight: '700',
                  color: CEREMONY_MUTED,
                  textAlign: 'center',
                }}
              >
                {model.placeLabel}
              </Text>
            </Animated.View>
          </View>

          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'center',
              alignItems: 'flex-start',
              rowGap: compact ? 10 : 14,
              columnGap: compact ? 8 : 12,
              minHeight: compact ? 90 : 110,
            }}
          >
            {model.players.map((player, index) => {
              const avatarStep = stepRange(timeline, 'avatar', index);
              const opacity = avatarStep
                ? at([avatarStep.startMs, avatarStep.startMs + avatarStep.durationMs * 0.6], [0, 1])
                : 1;
              const translateX = avatarStep
                ? at([avatarStep.startMs, avatarStep.endMs], [slideFrom, 0])
                : 0;
              return (
                <Animated.View
                  key={player.id}
                  style={{
                    width: compact ? 46 : 50,
                    alignItems: 'center',
                    gap: 4,
                    opacity,
                    transform: [{ translateX }],
                  }}
                >
                  <PlayerAvatar
                    size={compact ? 38 : 42}
                    avatarUrl={player.avatarUrl}
                    identity={player.identity}
                  />
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 10,
                      lineHeight: 13,
                      fontWeight: '700',
                      color: CEREMONY_MUTED,
                      textAlign: 'center',
                      maxWidth: compact ? 46 : 50,
                    }}
                  >
                    {player.name}
                  </Text>
                </Animated.View>
              );
            })}
          </View>
        </View>

        <Animated.View
          pointerEvents={finished && !leaving ? 'auto' : 'none'}
          accessibilityElementsHidden={!finished}
          importantForAccessibility={finished ? 'auto' : 'no-hide-descendants'}
          style={{
            paddingBottom: compact ? 14 : 20,
            gap: 10,
            opacity: buttonOpacity,
            transform: [{ translateY: buttonY }],
          }}
        >
          <Btn tone="primary" onPress={onConfirm} disabled={busy || !finished}>
            {busy ? 'Confirmando…' : 'Confirmar presença'}
          </Btn>
          <Pressable
            onPress={onDecline}
            disabled={busy || !finished}
            accessibilityRole="button"
            accessibilityLabel="Recusar partida"
            hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }}
            style={({ pressed }) => ({
              minHeight: 40,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Text
              style={{
                fontSize: 12.5,
                lineHeight: 17,
                fontWeight: '700',
                color: CEREMONY_MUTED,
              }}
            >
              Recusar partida
            </Text>
          </Pressable>
          <View style={{ height: 1, backgroundColor: CEREMONY_LINE }} />
        </Animated.View>
      </CeremonyBackdrop>
      {!finished ? <CeremonySkip onPress={skip} /> : null}
    </Animated.View>
  );
}
