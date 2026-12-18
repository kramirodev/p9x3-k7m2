import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Easing,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import {
  CEREMONY_SKIP_FADE_MS,
  CEREMONY_SKIP_HOLD_MS,
  RANKING_AVATAR_OVERSHOOT,
  RANKING_CAMERA_DECEL_MS,
  RANKING_CAMERA_LAUNCH_MS,
  RANKING_COUNT_DELAY_MS,
  RANKING_COUNT_MS,
  RANKING_ENTER_MS,
  RANKING_FADE_MS,
  RANKING_FOCUS_MS,
  RANKING_GHOST_OPACITY,
  RANKING_LOCK_HITSTOP_MS,
  RANKING_NUMBER_OVERSHOOT,
  RANKING_OVERSHOOT,
  RANKING_OVERSHOOT_COMPACT,
  RANKING_PULSE_DOWN_MS,
  RANKING_PULSE_SCALE,
  RANKING_PULSE_START_MS,
  RANKING_PULSE_UP_MS,
  RANKING_REDUCED_HOLD_MS,
  RANKING_RING_PULSE_MS,
  RANKING_STATUS_DELAY_MS,
  RANKING_TICK_AUX_OFFSET,
  RANKING_TICK_FADE_MS,
  RANKING_TRANCO,
  RANKING_TRANCO_COMPACT,
  RANKING_TRANCO_IN_MS,
  RANKING_TRANCO_OUT_MS,
  rankingBlur,
  rankingCameraPath,
  rankingCameraSamples,
  rankingGhostLags,
  rankingSceneStages,
  type RankingPositionChange,
  type RankingSceneRow,
} from '../state/ceremonies';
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
import { PlayerAvatar } from './PlayerAvatar';
import { Text } from './text';

type Sample = { ms: number; value: number };

function interpolateSamples(
  clock: Animated.Value,
  totalMs: number,
  samples: readonly Sample[],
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

const OUT_CUBIC_VALUES = [0, 0.578, 0.875, 0.984, 1] as const;
const SMOOTH_VALUES = [0, 0.15625, 0.5, 0.84375, 1] as const;
const OUT_FRACTIONS = [0, 0.25, 0.5, 0.75, 1] as const;

function outCubicSamples(startMs: number, durationMs: number, from: number, to: number): Sample[] {
  return OUT_FRACTIONS.map((fraction, index) => ({
    ms: Math.round(startMs + durationMs * fraction),
    value: from + (to - from) * OUT_CUBIC_VALUES[index],
  }));
}

function smoothSamples(startMs: number, durationMs: number, from: number, to: number): Sample[] {
  return OUT_FRACTIONS.map((fraction, index) => ({
    ms: Math.round(startMs + durationMs * fraction),
    value: from + (to - from) * SMOOTH_VALUES[index],
  }));
}

/** Amostras do foco (impact) para transições de zoom/entrada. */
const FOCUS_FRACTIONS = [0, 0.12, 0.28, 0.48, 0.68, 0.86, 1] as const;
const FOCUS_VALUES = [0, 0.1, 0.34, 0.62, 0.82, 0.94, 1] as const;

function FourPointStar({
  size,
  color,
  opacity,
}: {
  size: number;
  color: string;
  opacity?: number;
}) {
  return (
    <View style={{ width: size, height: size, opacity }}>
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: size / 2 - 0.75,
          height: 1.5,
          backgroundColor: color,
        }}
      />
      <View
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: size / 2 - 0.75,
          width: 1.5,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

function statusText(change: RankingPositionChange): string {
  if (change.direction === 'entered') {
    return 'Entrou no ranking';
  }
  if (change.direction === 'left') {
    return 'Sem posição no ranking';
  }
  return change.direction === 'up' ? 'Subiu' : 'Desceu';
}

function statusTransition(change: RankingPositionChange): string | null {
  if (change.from == null || change.to == null) {
    return null;
  }
  return `#${change.from} → #${change.to}`;
}

function HeroStarLayer({
  size,
  children,
  positive,
  staticStars,
}: {
  size: number;
  children: React.ReactNode;
  positive: boolean;
  staticStars: Animated.AnimatedInterpolation<number> | number;
}) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {positive ? (
        <>
          <Animated.View
            pointerEvents="none"
            style={{ position: 'absolute', left: -12, top: 10, opacity: staticStars }}
          >
            <FourPointStar size={12} color={CEREMONY_RED_STRONG} />
          </Animated.View>
          <Animated.View
            pointerEvents="none"
            style={{ position: 'absolute', right: -10, bottom: 14, opacity: staticStars }}
          >
            <FourPointStar size={10} color={CEREMONY_PAPER} />
          </Animated.View>
        </>
      ) : null}
      {children}
    </View>
  );
}

/**
 * Cena 5 — posição no ranking global (Q-122: placar + ghosts + trava no Você).
 *
 * A lista tem foto (`PlayerAvatar`) e nome reais; a câmera percorre as linhas
 * com um único relógio mestre, com 2 ghosts de blur, overshoot e tranca
 * (hit-stop + bounce + tranco) e para no `Você`, que se transforma no herói
 * (`#N` gigante, avatar grande, nome, status com contagem curta, estrelas e um
 * estouro único de raios/estrelas). Sem loop; tudo em `transform`/`opacity` no
 * driver nativo.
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
  const { height, width } = useWindowDimensions();
  const compact = height < 700;
  const rowHeight = compact ? 72 : 80;
  const rowAvatarSize = compact ? 40 : 44;
  const heroAvatarSize = compact ? 112 : 124;
  const stageTop = compact ? 80 : 92;
  const rowAnchorY = Math.round((height - stageTop) * 0.5);
  const heroCenterY = height * 0.5 + (compact ? 10 : 14);
  const initialHeroShift = stageTop + rowAnchorY - heroCenterY;
  const path = useMemo(() => rankingCameraPath(rows, change.from, change), [change, rows]);
  const distance = Math.abs(path.endIndex - path.startIndex);
  const stages = useMemo(
    () => rankingSceneStages(reduceMotion, distance),
    [distance, reduceMotion],
  );
  const cameraMs = Math.max(0, stages.cameraMs);
  const focusStartMs = reduceMotion ? 0 : cameraMs + RANKING_LOCK_HITSTOP_MS;
  const moveMs = reduceMotion ? 1 : Math.max(1, focusStartMs + RANKING_FOCUS_MS);
  const positive = change.direction === 'up' || change.direction === 'entered';
  const isLeft = change.direction === 'left';

  const meRow = rows.find((row) => row.isMe) ?? null;
  const meName = (meRow?.name ?? '').trim() || 'Você';

  const [phase, setPhaseState] = useState<'running' | 'hold' | 'skipped' | 'closing' | 'done'>(
    reduceMotion ? 'hold' : 'running',
  );
  const phaseRef = useRef(phase);
  const setPhase = useCallback((next: 'running' | 'hold' | 'skipped' | 'closing' | 'done') => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);
  const [accelerated, setAccelerated] = useState(false);
  const [clock] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  const [skippedOpacity] = useState(() => new Animated.Value(0));
  const [closeOpacity] = useState(() => new Animated.Value(1));
  const onDoneRef = useRef(onDone);
  const finishedRef = useRef(false);
  const acceleratedRef = useRef(false);
  const announcedRef = useRef(false);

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

  const closeScene = useCallback(
    (fadeMs = RANKING_FADE_MS) => {
      if (finishedRef.current || phaseRef.current === 'closing' || phaseRef.current === 'done') {
        return;
      }
      setPhase('closing');
      closeOpacity.stopAnimation();
      const run = Animated.timing(closeOpacity, {
        toValue: 0,
        duration: fadeMs,
        easing: ceremonyMotion.exit,
        useNativeDriver: true,
      });
      run.start(({ finished }) => {
        if (finished) {
          finishNow();
        }
      });
    },
    [closeOpacity, finishNow, setPhase],
  );

  const announce = useCallback(() => {
    if (announcedRef.current) {
      return;
    }
    announcedRef.current = true;
    AccessibilityInfo.announceForAccessibility(
      change.direction === 'left'
        ? 'Você saiu do ranking. Sem posição no ranking.'
        : `Você: ${change.positionText}. ${change.label}.${meName ? ` ${meName}.` : ''}`,
    );
  }, [change, meName]);

  // Relógio mestre: câmera + hit-stop + foco.
  useEffect(() => {
    if (reduceMotion) {
      clock.setValue(1);
      return;
    }
    if (phase !== 'running') {
      return;
    }
    clock.setValue(0);
    const run = Animated.timing(clock, {
      toValue: 1,
      duration: moveMs,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (finished && !acceleratedRef.current && phaseRef.current === 'running') {
        setPhase('hold');
      }
    });
    return () => run.stop();
  }, [clock, moveMs, phase, reduceMotion, setPhase]);

  // Chegada no hold anuncia o resultado.
  useEffect(() => {
    if (phase !== 'hold' && phase !== 'skipped') {
      return;
    }
    announce();
  }, [announce, phase]);

  // Hold: auto-fecha pelo tempo do storyboard (ou 2 s na versão calma).
  useEffect(() => {
    if (phase !== 'hold') {
      return;
    }
    const delay = reduceMotion ? RANKING_REDUCED_HOLD_MS : stages.holdMs;
    const timer = setTimeout(() => closeScene(RANKING_FADE_MS), delay);
    return () => clearTimeout(timer);
  }, [closeScene, phase, reduceMotion, stages.holdMs]);

  // Pular: crossfade 180 ms e auto-fecha em 800 ms (toque fecha na hora).
  useEffect(() => {
    if (phase !== 'skipped') {
      return;
    }
    skippedOpacity.stopAnimation();
    skippedOpacity.setValue(0);
    const fade = Animated.timing(skippedOpacity, {
      toValue: 1,
      duration: CEREMONY_SKIP_FADE_MS,
      easing: ceremonyMotion.enter,
      useNativeDriver: true,
    });
    fade.start();
    const timer = setTimeout(() => closeScene(CEREMONY_SKIP_FADE_MS), CEREMONY_SKIP_HOLD_MS);
    return () => {
      fade.stop();
      clearTimeout(timer);
    };
  }, [closeScene, phase, skippedOpacity]);

  const skip = useCallback(() => {
    if (finishedRef.current) {
      return;
    }
    if (phaseRef.current === 'running') {
      setPhase('skipped');
      return;
    }
    if (phaseRef.current === 'hold' || phaseRef.current === 'skipped') {
      closeScene(phaseRef.current === 'skipped' ? 120 : RANKING_FADE_MS);
    }
  }, [closeScene, setPhase]);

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

  const accelerate = useCallback(() => {
    if (acceleratedRef.current) {
      return;
    }
    acceleratedRef.current = true;
    setAccelerated(true);
    clock.stopAnimation();
    const run = Animated.timing(clock, {
      toValue: 1,
      duration: 280,
      easing: ceremonyMotion.touch,
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (finished && phaseRef.current === 'running') {
        setPhase('hold');
      }
    });
  }, [clock, setPhase]);

  const handleTouch = useCallback(() => {
    const current = phaseRef.current;
    if (current === 'running') {
      accelerate();
    } else if (current === 'hold') {
      closeScene(RANKING_FADE_MS);
    } else if (current === 'skipped') {
      closeScene(120);
    }
  }, [accelerate, closeScene]);

  // Câmera da lista: translateY do palco inteiro (sentido do movimento).
  const offsetStart = (path.endIndex - path.startIndex) * rowHeight;
  const hasTravel = offsetStart !== 0;
  const cameraDirection = offsetStart === 0 ? 0 : offsetStart > 0 ? 1 : -1;
  const overshoot = compact ? RANKING_OVERSHOOT_COMPACT : RANKING_OVERSHOOT;
  const lags = rankingGhostLags(compact);
  const [ghostsOn, setGhostsOn] = useState(false);
  const [ghostsDone, setGhostsDone] = useState(reduceMotion);

  // Ghosts: montados só durante o blur da câmera, desmontados em cameraMs−160.
  useEffect(() => {
    if (reduceMotion || !hasTravel || phase !== 'running' || accelerated || ghostsDone) {
      return;
    }
    const startTimer = setTimeout(() => setGhostsOn(true), Math.min(130, Math.max(0, cameraMs)));
    const endTimer = setTimeout(() => setGhostsDone(true), Math.max(0, cameraMs - 160));
    return () => {
      clearTimeout(startTimer);
      clearTimeout(endTimer);
    };
  }, [accelerated, cameraMs, ghostsDone, hasTravel, phase, reduceMotion]);

  const showGhosts =
    !reduceMotion && hasTravel && !accelerated && phase === 'running' && ghostsOn && !ghostsDone;

  const stageSamples: Sample[] = [
    ...rankingCameraSamples(offsetStart, cameraMs, overshoot).map((sample) => ({
      ms: sample.ms,
      value: -cameraDirection * sample.value,
    })),
    { ms: moveMs, value: 0 },
  ];
  const stageTranslateY = interpolateSamples(clock, moveMs, stageSamples);

  const launchMs = Math.min(RANKING_CAMERA_LAUNCH_MS, Math.max(1, cameraMs / 3));
  const decelMs = Math.min(RANKING_CAMERA_DECEL_MS, Math.max(1, cameraMs - launchMs));
  const decelStart = cameraMs - decelMs;
  const speedRatioAt = (ms: number): number => {
    if (cameraMs <= 0 || ms <= 0 || ms >= cameraMs) {
      return 0;
    }
    if (ms < launchMs) {
      return ms / launchMs;
    }
    if (ms < decelStart) {
      return 1;
    }
    const u = Math.max(0, Math.min(1, (ms - decelStart) / decelMs));
    return Math.pow(1 - u, 3);
  };
  const blurTimes = new Set<number>([0, cameraMs, cameraMs + 1]);
  if (cameraMs > 0) {
    for (let step = 1; step <= 20; step += 1) {
      blurTimes.add(Math.round((launchMs * step) / 20));
    }
    blurTimes.add(Math.round(launchMs));
    blurTimes.add(Math.round(decelStart));
    for (let step = 1; step <= 20; step += 1) {
      blurTimes.add(Math.round(decelStart + (decelMs * step) / 20));
    }
  }
  const blurSamples: Sample[] = [...blurTimes]
    .filter((ms) => Number.isFinite(ms) && ms >= 0)
    .sort((a, b) => a - b)
    .map((ms) => ({
      ms,
      value: hasTravel ? rankingBlur(speedRatioAt(ms), 1) : 0,
    }));
  const ghostOpacities = RANKING_GHOST_OPACITY.map((baseOpacity) =>
    interpolateSamples(
      clock,
      moveMs,
      blurSamples.map((sample) => ({ ms: sample.ms, value: baseOpacity * sample.value })),
    ),
  );
  const ghostTranslates = lags.map((lag) =>
    interpolateSamples(
      clock,
      moveMs,
      stageSamples.map((sample) => ({
        ms: sample.ms,
        value: sample.value + cameraDirection * lag,
      })),
    ),
  );

  // Tranco do palco (lista + herói) de 4/5 dp: sai em 60 ms, volta em 100 ms.
  const trancoAmp = compact ? RANKING_TRANCO_COMPACT : RANKING_TRANCO;
  const trancoSigned = hasTravel ? -cameraDirection * trancoAmp : 0;
  const trancoY: Animated.AnimatedInterpolation<number> | number = hasTravel
    ? interpolateSamples(clock, moveMs, [
        { ms: 0, value: 0 },
        { ms: Math.max(0, cameraMs), value: 0 },
        ...outCubicSamples(cameraMs, RANKING_TRANCO_IN_MS, 0, trancoSigned),
        ...smoothSamples(cameraMs + RANKING_TRANCO_IN_MS, RANKING_TRANCO_OUT_MS, trancoSigned, 0),
        { ms: moveMs, value: 0 },
      ])
    : 0;

  // Ticks de placar: apagam em 180 ms quando o foco começa e não voltam no hold.
  const tickOpacityAnim = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 1 },
    { ms: Math.max(0, focusStartMs), value: 1 },
    { ms: Math.max(0, focusStartMs + RANKING_TICK_FADE_MS), value: 0 },
    { ms: moveMs, value: 0 },
  ]);
  const finalStatic =
    reduceMotion || phase === 'skipped' || phase === 'hold' || phase === 'closing';
  const showTicks = !finalStatic && !accelerated;
  const tickOpacity = phase === 'running' && !accelerated ? tickOpacityAnim : 0;

  const listOpacity = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 0 },
    { ms: RANKING_ENTER_MS, value: 1 },
    { ms: moveMs, value: 1 },
  ]);
  const dimStart = Math.max(0, cameraMs - 300);
  const otherOpacity = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 1 },
    { ms: dimStart, value: 1 },
    { ms: cameraMs, value: 0.22 },
    { ms: moveMs, value: 0.08 },
  ]);
  const otherScale = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 1 },
    { ms: dimStart, value: 1 },
    { ms: cameraMs, value: 0.94 },
    { ms: moveMs, value: 0.94 },
  ]);
  const meListOpacity = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 1 },
    { ms: focusStartMs + 60, value: 1 },
    { ms: focusStartMs + 240, value: 0 },
    { ms: moveMs, value: 0 },
  ]);

  // Foco: transforma a linha Você no herói.
  const focusFractions = FOCUS_FRACTIONS.map((fraction) => ({
    ms: focusStartMs + Math.round(RANKING_FOCUS_MS * fraction),
    value: fraction,
  }));
  const heroOpacity = finalStatic
    ? 1
    : interpolateSamples(clock, moveMs, [
        { ms: 0, value: 0 },
        { ms: focusStartMs, value: 0 },
        { ms: focusStartMs + 120, value: 1 },
        { ms: moveMs, value: 1 },
      ]);
  const heroTranslateY = interpolateSamples(clock, moveMs, [
    { ms: 0, value: initialHeroShift },
    { ms: focusStartMs, value: initialHeroShift },
    ...focusFractions.map((item) => ({
      ms: item.ms,
      value: initialHeroShift * (1 - FOCUS_VALUES[Math.round(item.value * 6)]),
    })),
    { ms: moveMs, value: 0 },
  ]);
  const heroScale = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 0.88 },
    { ms: focusStartMs, value: 0.88 },
    ...focusFractions.map((item) => ({
      ms: item.ms,
      value: 0.88 + 0.12 * FOCUS_VALUES[Math.round(item.value * 6)],
    })),
    { ms: moveMs, value: 1 },
  ]);
  const overshoot75Ms = focusStartMs + Math.round(RANKING_FOCUS_MS * 0.75);
  const numberScale = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 0.5 },
    { ms: focusStartMs, value: 0.5 },
    ...outCubicSamples(focusStartMs, RANKING_FOCUS_MS * 0.75, 0.5, RANKING_NUMBER_OVERSHOOT),
    ...smoothSamples(overshoot75Ms, RANKING_FOCUS_MS * 0.25, RANKING_NUMBER_OVERSHOOT, 1),
    { ms: moveMs, value: 1 },
  ]);
  const avatarRowScale = rowAvatarSize / heroAvatarSize;
  const avatarScale = interpolateSamples(clock, moveMs, [
    { ms: 0, value: avatarRowScale },
    { ms: focusStartMs, value: avatarRowScale },
    ...outCubicSamples(
      focusStartMs,
      RANKING_FOCUS_MS * 0.75,
      avatarRowScale,
      RANKING_AVATAR_OVERSHOOT,
    ),
    ...smoothSamples(overshoot75Ms, RANKING_FOCUS_MS * 0.25, RANKING_AVATAR_OVERSHOOT, 1),
    { ms: moveMs, value: 1 },
  ]);
  const pulseStartMs = focusStartMs + RANKING_PULSE_START_MS;
  const pulsePeakMs = Math.min(moveMs, pulseStartMs + RANKING_PULSE_UP_MS);
  const pulseEndMs = Math.min(moveMs, pulseStartMs + RANKING_PULSE_UP_MS + RANKING_PULSE_DOWN_MS);
  const pulseScale = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 1 },
    { ms: pulseStartMs, value: 1 },
    { ms: pulsePeakMs, value: RANKING_PULSE_SCALE },
    { ms: pulseEndMs, value: 1 },
    { ms: moveMs, value: 1 },
  ]);
  const ringPulseEndMs = Math.min(moveMs, pulseStartMs + RANKING_RING_PULSE_MS);
  const ringOpacity = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 0.6 },
    { ms: pulseStartMs, value: 0.6 },
    { ms: Math.min(moveMs, pulseStartMs + Math.round(RANKING_RING_PULSE_MS / 2)), value: 1 },
    { ms: ringPulseEndMs, value: 0.85 },
    { ms: moveMs, value: 0.85 },
  ]);
  const nameStart = focusStartMs + 200;
  const nameOpacity = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 0 },
    { ms: nameStart, value: 0 },
    { ms: Math.min(moveMs, nameStart + 300), value: 1 },
    { ms: moveMs, value: 1 },
  ]);
  const nameY = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 10 },
    { ms: nameStart, value: 10 },
    { ms: Math.min(moveMs, nameStart + 300), value: 0 },
    { ms: moveMs, value: 0 },
  ]);
  const statusStart = focusStartMs + RANKING_STATUS_DELAY_MS;
  const statusOpacity = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 0 },
    { ms: statusStart, value: 0 },
    { ms: Math.min(moveMs, statusStart + 240), value: 1 },
    { ms: moveMs, value: 1 },
  ]);
  const statusLineScale = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 0 },
    { ms: statusStart, value: 0 },
    ...outCubicSamples(statusStart, 180, 0, 1),
    { ms: moveMs, value: 1 },
  ]);
  const staticStarsOpacity = positive
    ? interpolateSamples(clock, moveMs, [
        { ms: 0, value: 0 },
        { ms: focusStartMs + 550, value: 0 },
        { ms: focusStartMs + 900, value: 0.85 },
        { ms: moveMs, value: 0.85 },
      ])
    : 0;
  const burstVisible = !reduceMotion && !accelerated && phase === 'running';
  const burstStart = focusStartMs + 350;
  const rayOpacity = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 0 },
    { ms: burstStart, value: 0 },
    { ms: Math.min(moveMs, burstStart + 260), value: 0.9 },
    { ms: Math.min(moveMs, burstStart + 650), value: 0 },
    { ms: moveMs, value: 0 },
  ]);
  const rayScale = interpolateSamples(clock, moveMs, [
    { ms: 0, value: 0.4 },
    { ms: burstStart, value: 0.4 },
    { ms: Math.min(moveMs, burstStart + 650), value: 1 },
    { ms: moveMs, value: 1 },
  ]);
  const showBurst = burstVisible;
  const starSizes = [6, 8, 10, 12, 14, 8, 12, 10, 14, 6];
  const rayLengths = [60, 74, 66, 90, 64, 82, 70, 86];
  const positionText = change.positionText;
  const transition = statusTransition(change);
  const countTransition =
    change.from != null && change.to != null ? { from: change.from, to: change.to } : null;
  const countActive = phase === 'running' && !accelerated && !reduceMotion;
  const tickCenterY = stageTop + rowAnchorY;
  const tickCenterX = width / 2;

  const renderRows = (ghost: boolean) =>
    rows.map((row, index) => {
      const positionLabel = row.position == null ? '—' : `#${String(row.position)}`;
      const rowPosition = row.isMe ? positionText : positionLabel;
      const isMeRow = row.isMe;
      return (
        <Animated.View
          key={`${ghost ? 'g' : 'b'}-${row.key}`}
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: rowAnchorY + (index - path.endIndex) * rowHeight - rowHeight / 2,
            height: rowHeight,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingLeft: isMeRow ? 8 : 0,
            borderBottomWidth: 1,
            borderBottomColor: CEREMONY_LINE,
            borderLeftWidth: isMeRow ? 3 : 0,
            borderLeftColor: isMeRow ? CEREMONY_RED_STRONG : 'transparent',
            opacity: isMeRow ? meListOpacity : otherOpacity,
            transform: [{ scale: isMeRow ? 1 : otherScale }],
          }}
        >
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.1}
            style={[
              ceremonyDisplay,
              {
                width: isMeRow ? 54 : 46,
                fontSize: compact ? 26 : 28,
                lineHeight: compact ? 28 : 30,
                letterSpacing: -0.3,
                color: isMeRow ? CEREMONY_PAPER : CEREMONY_MUTED,
                fontVariant: ['tabular-nums'],
              },
            ]}
          >
            {rowPosition}
          </Text>
          <PlayerAvatar avatarUrl={row.avatarUrl} size={rowAvatarSize} borderWidth={1} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.1}
              style={{
                fontSize: compact ? 14.5 : 15,
                lineHeight: 19,
                fontWeight: '800',
                color: CEREMONY_PAPER,
              }}
            >
              {row.isMe ? meName : row.name}
            </Text>
            {row.metaLabel ? (
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={{
                  fontSize: 11.5,
                  lineHeight: 15,
                  color: CEREMONY_MUTED,
                }}
              >
                {row.metaLabel}
              </Text>
            ) : null}
          </View>
          {row.opLabel ? (
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={{
                fontSize: 12,
                lineHeight: 16,
                fontWeight: '800',
                color: isMeRow ? CEREMONY_PAPER : CEREMONY_MUTED,
                fontVariant: ['tabular-nums'],
              }}
            >
              {row.opLabel}
            </Text>
          ) : null}
        </Animated.View>
      );
    });

  const content = (
    <View style={{ flex: 1 }} pointerEvents="none">
      <View style={{ paddingTop: compact ? 54 : 62 }}>
        <CeremonyKicker>Ranking global</CeremonyKicker>
      </View>

      {showTicks ? (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { opacity: tickOpacity }]}
        >
          <View
            style={{
              position: 'absolute',
              left: 10,
              top: tickCenterY - 1,
              width: 18,
              height: 2,
              backgroundColor: CEREMONY_RED_STRONG,
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: width - 28,
              top: tickCenterY - 1,
              width: 18,
              height: 2,
              backgroundColor: CEREMONY_RED_STRONG,
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: tickCenterX - RANKING_TICK_AUX_OFFSET - 0.75,
              top: tickCenterY - 5,
              width: 1.5,
              height: 10,
              backgroundColor: 'rgba(245,245,247,0.35)',
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: tickCenterX + RANKING_TICK_AUX_OFFSET - 0.75,
              top: tickCenterY - 5,
              width: 1.5,
              height: 10,
              backgroundColor: 'rgba(245,245,247,0.35)',
            }}
          />
        </Animated.View>
      ) : null}

      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateY: trancoY }] }]}>
        {/* Lista: caminho até o Você. */}
        <View style={[StyleSheet.absoluteFill, { top: stageTop }]}>
          <Animated.View style={{ flex: 1, opacity: listOpacity }}>
            {showGhosts
              ? lags.map((_lag, layerIndex) => (
                  <Animated.View
                    key={`ranking-ghost-${layerIndex}`}
                    pointerEvents="none"
                    style={[
                      StyleSheet.absoluteFill,
                      {
                        opacity: ghostOpacities[layerIndex],
                        transform: [{ translateY: ghostTranslates[layerIndex] }],
                      },
                    ]}
                  >
                    {renderRows(true)}
                  </Animated.View>
                ))
              : null}
            <Animated.View
              style={[StyleSheet.absoluteFill, { transform: [{ translateY: stageTranslateY }] }]}
            >
              {renderRows(false)}
            </Animated.View>
          </Animated.View>
        </View>

        {/* Herói: foco total no usuário. */}
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 20,
              paddingTop: compact ? 24 : 30,
              opacity: heroOpacity,
              transform: [{ translateY: heroTranslateY }, { scale: heroScale }],
            },
          ]}
        >
          <View style={{ alignItems: 'center', gap: compact ? 6 : 10, maxWidth: width - 40 }}>
            <CeremonyKicker>Você</CeremonyKicker>

            <Animated.View style={{ transform: [{ scale: numberScale }] }}>
              <Animated.View style={{ transform: [{ scale: pulseScale }] }}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  maxFontSizeMultiplier={1.05}
                  style={[
                    ceremonyDisplay,
                    {
                      fontSize: compact ? 92 : 104,
                      lineHeight: compact ? 88 : 100,
                      letterSpacing: -2,
                      color: isLeft ? 'rgba(245,245,247,0.85)' : CEREMONY_PAPER,
                      fontVariant: ['tabular-nums'],
                      textAlign: 'center',
                    },
                  ]}
                >
                  {positionText}
                </Text>
              </Animated.View>
            </Animated.View>

            <Animated.View style={{ transform: [{ scale: avatarScale }] }}>
              <HeroStarLayer
                size={heroAvatarSize + 8}
                positive={positive}
                staticStars={finalStatic && positive ? 0.85 : staticStarsOpacity}
              >
                {showBurst
                  ? Array.from({ length: 8 }, (_, index) => {
                      const angle = index * 45 + 22;
                      const length = rayLengths[index];
                      return (
                        <Animated.View
                          key={`hero-ray-${index}`}
                          pointerEvents="none"
                          style={{
                            position: 'absolute',
                            left: (heroAvatarSize + 8) / 2 - 1,
                            top: (heroAvatarSize + 8) / 2 - length,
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
                <Animated.View style={{ transform: [{ scale: pulseScale }] }}>
                  <Animated.View
                    style={{
                      borderRadius: (heroAvatarSize + 8) / 2,
                      borderWidth: 1,
                      padding: 4,
                      borderColor: positive ? CEREMONY_RED_STRONG : 'rgba(245,245,247,0.6)',
                      opacity: ringOpacity,
                    }}
                  >
                    <PlayerAvatar
                      avatarUrl={meRow?.avatarUrl ?? null}
                      size={heroAvatarSize}
                      borderWidth={1}
                    />
                  </Animated.View>
                </Animated.View>
                {showBurst
                  ? starSizes.map((size, index) => {
                      const angle = ((index * 36 + 14) * Math.PI) / 180;
                      const startR = heroAvatarSize * 0.42;
                      const endR = heroAvatarSize * 0.86;
                      const startMs = burstStart + index * 15;
                      const endMs = Math.min(moveMs, startMs + 600);
                      const midMs = Math.min(endMs, startMs + 300);
                      const opacity = interpolateSamples(clock, moveMs, [
                        { ms: 0, value: 0 },
                        { ms: startMs, value: 0 },
                        { ms: midMs, value: 1 },
                        { ms: endMs, value: 0 },
                        { ms: moveMs, value: 0 },
                      ]);
                      const translateX = interpolateSamples(clock, moveMs, [
                        { ms: 0, value: startR * Math.cos(angle) },
                        { ms: startMs, value: startR * Math.cos(angle) },
                        { ms: endMs, value: endR * Math.cos(angle) },
                        { ms: moveMs, value: endR * Math.cos(angle) },
                      ]);
                      const translateY = interpolateSamples(clock, moveMs, [
                        { ms: 0, value: startR * Math.sin(angle) },
                        { ms: startMs, value: startR * Math.sin(angle) },
                        { ms: endMs, value: endR * Math.sin(angle) },
                        { ms: moveMs, value: endR * Math.sin(angle) },
                      ]);
                      const rotate = interpolateSamples(clock, moveMs, [
                        { ms: 0, value: 0 },
                        { ms: startMs, value: 0 },
                        { ms: endMs, value: 45 },
                        { ms: moveMs, value: 45 },
                      ]);
                      return (
                        <Animated.View
                          key={`hero-star-${index}`}
                          pointerEvents="none"
                          style={{
                            position: 'absolute',
                            left: (heroAvatarSize + 8) / 2 - size / 2,
                            top: (heroAvatarSize + 8) / 2 - size / 2,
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
                          <FourPointStar
                            size={size}
                            color={index % 2 === 0 ? CEREMONY_PAPER : CEREMONY_RED_STRONG}
                          />
                        </Animated.View>
                      );
                    })
                  : null}
              </HeroStarLayer>
            </Animated.View>

            <Animated.View style={{ opacity: nameOpacity, transform: [{ translateY: nameY }] }}>
              <Text
                numberOfLines={2}
                adjustsFontSizeToFit
                minimumFontScale={0.58}
                maxFontSizeMultiplier={1.05}
                style={[
                  ceremonyDisplay,
                  {
                    fontSize: compact ? 36 : 42,
                    lineHeight: compact ? 32 : 38,
                    letterSpacing: -0.8,
                    textTransform: 'uppercase',
                    textAlign: 'center',
                    color: isLeft ? 'rgba(245,245,247,0.85)' : CEREMONY_PAPER,
                  },
                ]}
              >
                {meName}
              </Text>
            </Animated.View>

            <Animated.View
              style={{
                opacity: statusOpacity,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                maxWidth: width - 48,
              }}
            >
              {positive ? (
                <Animated.View
                  style={{
                    width: 18,
                    height: 2,
                    backgroundColor: CEREMONY_RED_STRONG,
                    transformOrigin: 'left center',
                    transform: [{ scaleX: statusLineScale }],
                  }}
                />
              ) : null}
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
                maxFontSizeMultiplier={1.2}
                style={{
                  fontSize: 12,
                  lineHeight: 16,
                  fontWeight: '800',
                  letterSpacing: 1.2,
                  textTransform: 'uppercase',
                  color: positive ? CEREMONY_PAPER : CEREMONY_MUTED,
                  flexShrink: 1,
                }}
              >
                {statusText(change)}
              </Text>
              {countTransition ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                  }}
                >
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.2}
                    style={{
                      fontSize: 12,
                      lineHeight: 16,
                      fontWeight: '800',
                      color: CEREMONY_MUTED,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {`#${countTransition.from} → #`}
                  </Text>
                  <AnimatedCountText
                    from={countTransition.from}
                    to={countTransition.to}
                    active={countActive}
                    durationMs={RANKING_COUNT_MS}
                    delayMs={focusStartMs + RANKING_COUNT_DELAY_MS}
                    easingFn={ceremonyMotion.count}
                    maxFontSizeMultiplier={1.2}
                    style={{
                      fontSize: 12,
                      lineHeight: 16,
                      fontWeight: '800',
                      color: CEREMONY_MUTED,
                      fontVariant: ['tabular-nums'],
                    }}
                  />
                </View>
              ) : transition ? (
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                  style={{
                    fontSize: 12,
                    lineHeight: 16,
                    fontWeight: '800',
                    color: CEREMONY_MUTED,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {transition}
                </Text>
              ) : null}
            </Animated.View>
          </View>
        </Animated.View>
      </Animated.View>
    </View>
  );

  const staticHero = (
    <View style={{ flex: 1 }} pointerEvents="none">
      <View style={{ paddingTop: compact ? 54 : 62 }}>
        <CeremonyKicker>Ranking global</CeremonyKicker>
      </View>
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 20,
          paddingTop: compact ? 24 : 30,
        }}
      >
        <View style={{ alignItems: 'center', gap: compact ? 6 : 10, maxWidth: width - 40 }}>
          <CeremonyKicker>Você</CeremonyKicker>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.05}
            style={[
              ceremonyDisplay,
              {
                fontSize: compact ? 92 : 104,
                lineHeight: compact ? 88 : 100,
                letterSpacing: -2,
                color: isLeft ? 'rgba(245,245,247,0.85)' : CEREMONY_PAPER,
                fontVariant: ['tabular-nums'],
                textAlign: 'center',
              },
            ]}
          >
            {positionText}
          </Text>
          <HeroStarLayer
            size={heroAvatarSize + 8}
            positive={positive}
            staticStars={positive ? 0.85 : 0}
          >
            <View
              style={{
                borderRadius: (heroAvatarSize + 8) / 2,
                borderWidth: 1,
                padding: 4,
                borderColor: positive ? CEREMONY_RED_STRONG : 'rgba(245,245,247,0.6)',
                opacity: 0.85,
              }}
            >
              <PlayerAvatar
                avatarUrl={meRow?.avatarUrl ?? null}
                size={heroAvatarSize}
                borderWidth={1}
              />
            </View>
          </HeroStarLayer>
          <Text
            numberOfLines={2}
            adjustsFontSizeToFit
            minimumFontScale={0.58}
            maxFontSizeMultiplier={1.05}
            style={[
              ceremonyDisplay,
              {
                fontSize: compact ? 36 : 42,
                lineHeight: compact ? 32 : 38,
                letterSpacing: -0.8,
                textTransform: 'uppercase',
                textAlign: 'center',
                color: isLeft ? 'rgba(245,245,247,0.85)' : CEREMONY_PAPER,
              },
            ]}
          >
            {meName}
          </Text>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              maxWidth: width - 48,
            }}
          >
            {positive ? (
              <View style={{ width: 18, height: 2, backgroundColor: CEREMONY_RED_STRONG }} />
            ) : null}
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              maxFontSizeMultiplier={1.2}
              style={{
                fontSize: 12,
                lineHeight: 16,
                fontWeight: '800',
                letterSpacing: 1.2,
                textTransform: 'uppercase',
                color: positive ? CEREMONY_PAPER : CEREMONY_MUTED,
                flexShrink: 1,
              }}
            >
              {statusText(change)}
            </Text>
            {transition ? (
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={{
                  fontSize: 12,
                  lineHeight: 16,
                  fontWeight: '800',
                  color: CEREMONY_MUTED,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {transition}
              </Text>
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );

  const accessibilityLabel =
    change.direction === 'left'
      ? 'Você saiu do ranking. Sem posição no ranking.'
      : `Você: ${change.positionText}. ${change.label}.`;

  if (rows.length === 0) {
    return null;
  }

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { opacity: closeOpacity, zIndex: 80, elevation: 80 }]}
    >
      <CeremonyBackdrop absolute>
        <View accessible accessibilityLabel={accessibilityLabel} style={{ flex: 1 }}>
          {reduceMotion ? staticHero : content}
          {!reduceMotion && phase === 'skipped' ? (
            <Animated.View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { opacity: skippedOpacity }]}
            >
              {staticHero}
            </Animated.View>
          ) : null}
        </View>
        {!reduceMotion || phase === 'hold' || phase === 'skipped' ? (
          <CeremonyTouchSurface
            onPress={reduceMotion ? () => closeScene(RANKING_FADE_MS) : handleTouch}
            disabled={phase === 'closing' || phase === 'done'}
          />
        ) : null}
        <CeremonySkip onPress={skip} />
      </CeremonyBackdrop>
    </Animated.View>
  );
}
