import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Defs, FeGaussianBlur, Filter, Mask, Rect as SvgRect } from 'react-native-svg';

import { useTheme } from '../state/context';
import type { TutorialStep } from '../state/tutorial';
import { Btn, TextBtn, Txt } from './kit';
import { duration, easing, motionDuration, useReducedMotion } from './motion';
import { Text } from './text';
import { shadowColor } from './theme';
import { tutorialHoleRect, type TutorialHole } from './tutorialGeometry';
import {
  EMPTY_STABILITY,
  isTutorialStable,
  nextTutorialStability,
  sameTutorialHole,
  TUTORIAL_BUSY_LABEL,
  TUTORIAL_FOCUS_EXIT_MS,
  TUTORIAL_FOCUS_MS,
  TUTORIAL_REMEASURE_INTERVAL_MS,
  tutorialEnterHole,
  tutorialFocusMode,
  tutorialStepGate,
  type TutorialGatePhase,
  type TutorialStability,
  type TutorialStepIdentity,
} from './tutorialFocus';
import {
  hasTutorialSkeleton,
  measureTutorialAnchors,
  measureTutorialView,
  subscribeTutorialAnchors,
} from './tutorialAnchors';

/** Respiro entre o alvo e o furo do spotlight. */
const SPOTLIGHT_PAD = 6;
/** Desfoque que suaviza a borda do furo: transição contínua, sem faixas. */
const HOLE_FEATHER = 14;
/** Raio dos cantos do furo, na forma dos cards e botões do app. */
const HOLE_RADIUS = 12;
/** Margem do cartão em relação às bordas do overlay. */
const CARD_EDGE = 12;
/** Distância mínima entre cartão e furo. */
const CARD_GAP = 8;
/** Tema claro: como sempre foi. Tema escuro: mais escuro para focar o alvo. */
const DIM_OPACITY = 0.52;
const DIM_OPACITY_DARK = 0.7;

const AnimatedRect = Animated.createAnimatedComponent(SvgRect);

type StepGateState = {
  stepId: string;
  route: string;
  phase: TutorialGatePhase;
  hole: TutorialHole | null;
};

type CardLayout = {
  top: number;
  visibleHole: TutorialHole | null;
};

/**
 * Posição do cartão e furo visível depois de evitar sobreposição.
 *
 * Mantém a regra anterior: escolhe o lado com espaço; se nenhum lado couber,
 * encolhe o furo para o lado oposto ao cartão; sem recorte mínimo, o cartão
 * fica sem furo. `top` é sempre a coordenada absoluta no overlay, para o
 * cartão poder deslizar de uma posição para a outra sem pular.
 */
function cardLayoutFor(
  hole: TutorialHole | null,
  cardHeight: number,
  overlayHeight: number,
  safeBottom: number,
): CardLayout {
  const cardBottomLimit = Math.max(0, overlayHeight - safeBottom);
  if (!hole || cardHeight <= 0) {
    return {
      top: cardBottomLimit - CARD_EDGE - Math.max(0, cardHeight),
      visibleHole: hole,
    };
  }
  const spaceAbove = Math.max(0, hole.top - CARD_EDGE);
  const spaceBelow = Math.max(0, cardBottomLimit - hole.bottom - CARD_EDGE);
  const fitsAbove = spaceAbove >= cardHeight + CARD_GAP;
  const fitsBelow = spaceBelow >= cardHeight + CARD_GAP;
  const placeTop = fitsAbove || (!fitsBelow && spaceAbove > spaceBelow);
  const cardTop = Math.min(
    Math.max(CARD_EDGE, hole.top - CARD_EDGE - cardHeight),
    Math.max(CARD_EDGE, cardBottomLimit - cardHeight),
  );
  const top = placeTop ? cardTop : cardBottomLimit - CARD_EDGE - cardHeight;

  let visibleHole: TutorialHole | null = hole;
  if (placeTop) {
    const cardBottom = cardTop + cardHeight;
    visibleHole =
      cardBottom + CARD_GAP < visibleHole.bottom - 24
        ? { ...visibleHole, top: Math.max(visibleHole.top, cardBottom + CARD_GAP) }
        : null;
  } else {
    const cardTopEdge = cardBottomLimit - CARD_EDGE - cardHeight;
    visibleHole =
      cardTopEdge - CARD_GAP > visibleHole.top + 24
        ? { ...visibleHole, bottom: Math.min(visibleHole.bottom, cardTopEdge - CARD_GAP) }
        : null;
  }
  return { top, visibleHole };
}

function holeKey(hole: TutorialHole | null): string | null {
  if (!hole) {
    return null;
  }
  return `${hole.left.toFixed(2)}:${hole.top.toFixed(2)}:${hole.right.toFixed(2)}:${hole.bottom.toFixed(2)}`;
}

/**
 * Overlay do tutorial guiado.
 *
 * Não é `Modal`: fica no nível do `Shell`, cobre a tela e absorve os toques
 * (a única saída é o botão do cartão).
 *
 * Gate por passo (Q-171): só abre o furo quando a transição de tela terminou,
 * a tela ativa não tem skeleton e a âncora da tela ativa/topo está na área útil
 * e estável por 2 frames. Enquanto espera, o overlay fica escurecido sem furo
 * e o botão principal mostra "Preparando…" desabilitado. Se o alvo não aparece
 * em ~2 s, o cartão aparece sem furo com o botão liberado e o furo entra
 * animado quando a âncora aparecer.
 *
 * Foco animado: o furo anima x/y/largura/altura/opacidade (~260 ms, easing
 * padrão). Primeiro passo/troca de tela entram com fade + crescimento; na
 * mesma tela o furo desliza de um alvo para o outro. O cartão acompanha com
 * fade e deslocamento, sem pular. Com redução de movimento não há deslize nem
 * crescimento: resta o crossfade curto (<=100 ms).
 */
export function TutorialOverlay({
  step,
  index,
  total,
  bottomInset,
  safeBottom,
  routeActive,
  transitioning,
  onNext,
  onFinish,
  onSkip,
}: {
  step: TutorialStep;
  index: number;
  total: number;
  /** Tab bar + inset do sistema: limite inferior da área útil do alvo. */
  bottomInset: number;
  /** Inset do sistema: o cartão pode cobrir a tab bar, mas não a barra do sistema. */
  safeBottom: number;
  /** Falso quando a tela do passo não é mais a rota ativa (ex.: partida achada). */
  routeActive: boolean;
  /** Transição de tela em andamento: ainda não mede e não deixa avançar. */
  transitioning: boolean;
  onNext: () => void;
  onFinish: () => void;
  onSkip: () => void;
}) {
  const { palette, dark } = useTheme();
  const reduceMotion = useReducedMotion();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const overlayRef = useRef<ComponentRef<typeof View>>(null);
  const [layout, setLayout] = useState({ width: 0, height: 0 });
  const [cardHeight, setCardHeight] = useState(0);
  const [gate, setGate] = useState<StepGateState>(() => ({
    stepId: step.id,
    route: step.route,
    phase: transitioning ? 'blocked' : 'waiting',
    hole: null,
  }));

  // Valores animados do furo (driver JS: geometria do SVG) e do cartão.
  const [holeAnim] = useState(() => ({
    x: new Animated.Value(0),
    y: new Animated.Value(0),
    width: new Animated.Value(0),
    height: new Animated.Value(0),
    opacity: new Animated.Value(0),
  }));
  const holeAnimationRef = useRef<Animated.CompositeAnimation | null>(null);
  const lastReadyRef = useRef<(TutorialStepIdentity & { hole: TutorialHole }) | null>(null);
  const shownHoleKeyRef = useRef<string | null>(null);

  const [cardShift] = useState(() => new Animated.Value(0));
  const [cardOpacity] = useState(() => new Animated.Value(0));
  const lastCardTopRef = useRef<number | null>(null);
  const cardShiftAnimationRef = useRef<Animated.CompositeAnimation | null>(null);

  const stabilityRef = useRef<TutorialStability>(EMPTY_STABILITY);
  const waitStartRef = useRef<number | null>(null);
  const measureSeq = useRef(0);
  const triggerMeasureRef = useRef<() => void>(() => undefined);

  const effectiveGate: StepGateState = transitioning
    ? { stepId: step.id, route: step.route, phase: 'blocked', hole: null }
    : gate.stepId === step.id && gate.route === step.route
      ? gate
      : { stepId: step.id, route: step.route, phase: 'waiting', hole: null };

  const overlayHeight = layout.height || windowHeight;
  const rawHole = effectiveGate.phase === 'ready' ? effectiveGate.hole : null;
  const cardLayout = cardLayoutFor(rawHole, cardHeight, overlayHeight, safeBottom);
  // Sem altura de cartão medida ainda não há como decidir sobreposição com
  // segurança; o gate só libera o furo depois de 2 frames, quando o cartão já
  // mediu. O cartão sem furo usa a posição inferior padrão.
  const displayHole = cardHeight > 0 ? cardLayout.visibleHole : null;
  const cardTopTarget = cardLayout.top;
  const cardPositioned = cardHeight > 0 && overlayHeight > 0;

  // Efeito de medição/gate do passo: roda enquanto a tela está estável e para
  // a espera no teto de ~2 s (fallback sem furo, botão liberado).
  useEffect(() => {
    const seq = ++measureSeq.current;
    stabilityRef.current = EMPTY_STABILITY;
    waitStartRef.current = null;
    triggerMeasureRef.current = () => undefined;

    if (transitioning) {
      // A render já trata `transitioning` como bloqueado; não precisa de outro
      // setState síncrono aqui. O efeito rearma a medição quando a transição
      // terminar.
      return () => {
        measureSeq.current += 1;
      };
    }

    let cancelled = false;
    let raf: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let busy = false;
    let pending = false;
    let lastPhase: TutorialGatePhase | null = null;
    let lastHole: TutorialHole | null = null;

    const clearScheduled = () => {
      if (raf !== null) {
        cancelAnimationFrame(raf);
        raf = null;
      }
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const schedule = (delayMs: number) => {
      if (cancelled || seq !== measureSeq.current) {
        return;
      }
      if (busy) {
        pending = true;
        return;
      }
      clearScheduled();
      if (delayMs <= 0) {
        raf = requestAnimationFrame(() => {
          raf = null;
          void tick();
        });
      } else {
        timer = setTimeout(() => {
          timer = null;
          void tick();
        }, delayMs);
      }
    };

    const applyGate = (next: StepGateState) => {
      const resolvedHole = next.phase === 'ready' ? next.hole : null;
      const samePhase = lastPhase === next.phase;
      const sameHole =
        resolvedHole === null
          ? lastHole === null
          : lastHole !== null && sameTutorialHole(lastHole, resolvedHole);
      if (samePhase && sameHole) {
        return;
      }
      lastPhase = next.phase;
      lastHole = resolvedHole;
      setGate(next);
    };

    const tick = async () => {
      if (cancelled || seq !== measureSeq.current || busy) {
        return;
      }
      busy = true;
      if (waitStartRef.current === null) {
        waitStartRef.current = Date.now();
      }
      const startedAt = waitStartRef.current;
      const overlay = await measureTutorialView(overlayRef.current);
      const skeleton = hasTutorialSkeleton();
      let hole: TutorialHole | null = null;
      if (overlay && routeActive && !skeleton) {
        const limit = Math.max(0, overlay.height - bottomInset);
        const anchors = await measureTutorialAnchors(step.anchors);
        for (const anchor of anchors) {
          hole = tutorialHoleRect(overlay, anchor, limit, SPOTLIGHT_PAD);
          if (hole) {
            break;
          }
        }
      }
      if (cancelled || seq !== measureSeq.current) {
        return;
      }
      stabilityRef.current = nextTutorialStability(stabilityRef.current, hole);
      const stability = stabilityRef.current;
      const stableNow = isTutorialStable(stability) ? stability.hole : null;
      // Depois que o passo já abriu o furo, uma nova medição ainda em
      // confirmação (2 frames) mantém o furo anterior em vez de piscar sem furo.
      const confirmingHole =
        stableNow === null && stability.hole !== null && lastPhase === 'ready' ? lastHole : null;
      const effectiveStableHole = stableNow ?? confirmingHole;
      const decision = tutorialStepGate({
        transitioning: false,
        routeActive,
        skeleton,
        stableHole: effectiveStableHole,
        elapsedMs: Math.max(0, Date.now() - startedAt),
      });
      applyGate({
        stepId: step.id,
        route: step.route,
        phase: decision.phase,
        hole: decision.phase === 'ready' ? effectiveStableHole : null,
      });
      busy = false;
      if (cancelled || seq !== measureSeq.current) {
        return;
      }
      if (pending) {
        pending = false;
        schedule(0);
        return;
      }
      // Com um alvo na mão, mede no frame seguinte para confirmar os 2 frames
      // estáveis e reage na hora. Sem alvo/skeleton, faz uma sondagem curta
      // (o registro de âncora/skeleton também dispara medição imediata). Depois
      // de pronto/fallback, só re-mede em intervalo curto e sob demanda.
      const waiting = decision.phase === 'waiting' || decision.phase === 'blocked';
      const confirming = stability.hole !== null && !isTutorialStable(stability);
      schedule(confirming ? 0 : waiting ? 80 : TUTORIAL_REMEASURE_INTERVAL_MS);
    };

    triggerMeasureRef.current = () => schedule(0);
    const unsubscribe = subscribeTutorialAnchors(() => schedule(0));
    schedule(0);

    return () => {
      cancelled = true;
      measureSeq.current += 1;
      triggerMeasureRef.current = () => undefined;
      unsubscribe();
      clearScheduled();
    };
  }, [
    bottomInset,
    routeActive,
    step.anchors,
    step.id,
    step.route,
    transitioning,
    windowHeight,
    windowWidth,
  ]);

  const readHoleAnim = useCallback(() => {
    const read = (value: Animated.Value) => {
      let current = 0;
      value.stopAnimation((next) => {
        current = next;
      });
      return current;
    };
    return {
      left: read(holeAnim.x),
      top: read(holeAnim.y),
      width: read(holeAnim.width),
      height: read(holeAnim.height),
      opacity: read(holeAnim.opacity),
    };
  }, [holeAnim]);

  const stopHoleAnimation = useCallback(() => {
    holeAnimationRef.current?.stop();
    holeAnimationRef.current = null;
  }, []);

  const hideHole = useCallback(() => {
    stopHoleAnimation();
    let currentOpacity = 0;
    holeAnim.opacity.stopAnimation((value) => {
      currentOpacity = value;
    });
    if (currentOpacity <= 0.01) {
      holeAnim.opacity.setValue(0);
      return;
    }
    const ms = motionDuration(TUTORIAL_FOCUS_EXIT_MS, reduceMotion);
    if (ms <= 0) {
      holeAnim.opacity.setValue(0);
      return;
    }
    const animation = Animated.timing(holeAnim.opacity, {
      toValue: 0,
      duration: ms,
      easing: easing.exit,
      useNativeDriver: false,
    });
    holeAnimationRef.current = animation;
    animation.start(() => {
      if (holeAnimationRef.current === animation) {
        holeAnimationRef.current = null;
      }
    });
  }, [holeAnim, reduceMotion, stopHoleAnimation]);

  const showHole = useCallback(
    (target: TutorialHole, mode: 'enter' | 'slide') => {
      stopHoleAnimation();
      const current = readHoleAnim();
      const fromHole =
        mode === 'enter' || reduceMotion
          ? mode === 'enter' && !reduceMotion
            ? tutorialEnterHole(target)
            : target
          : {
              left: current.left,
              top: current.top,
              right: current.left + current.width,
              bottom: current.top + current.height,
            };
      const toWidth = Math.max(0, target.right - target.left);
      const toHeight = Math.max(0, target.bottom - target.top);
      const fromWidth = Math.max(0, fromHole.right - fromHole.left);
      const fromHeight = Math.max(0, fromHole.bottom - fromHole.top);
      const fromOpacity = mode === 'enter' || reduceMotion ? 0 : current.opacity;
      holeAnim.x.setValue(fromHole.left);
      holeAnim.y.setValue(fromHole.top);
      holeAnim.width.setValue(fromWidth);
      holeAnim.height.setValue(fromHeight);
      holeAnim.opacity.setValue(reduceMotion ? Math.max(0, current.opacity) : fromOpacity);
      const ms = motionDuration(TUTORIAL_FOCUS_MS, reduceMotion);
      if (ms <= 0) {
        holeAnim.x.setValue(target.left);
        holeAnim.y.setValue(target.top);
        holeAnim.width.setValue(toWidth);
        holeAnim.height.setValue(toHeight);
        holeAnim.opacity.setValue(1);
        return;
      }
      const animation = Animated.parallel([
        Animated.timing(holeAnim.x, {
          toValue: target.left,
          duration: ms,
          easing: easing.standard,
          useNativeDriver: false,
        }),
        Animated.timing(holeAnim.y, {
          toValue: target.top,
          duration: ms,
          easing: easing.standard,
          useNativeDriver: false,
        }),
        Animated.timing(holeAnim.width, {
          toValue: toWidth,
          duration: ms,
          easing: easing.standard,
          useNativeDriver: false,
        }),
        Animated.timing(holeAnim.height, {
          toValue: toHeight,
          duration: ms,
          easing: easing.standard,
          useNativeDriver: false,
        }),
        Animated.timing(holeAnim.opacity, {
          toValue: 1,
          duration: ms,
          easing: easing.standard,
          useNativeDriver: false,
        }),
      ]);
      holeAnimationRef.current = animation;
      animation.start(() => {
        if (holeAnimationRef.current === animation) {
          holeAnimationRef.current = null;
        }
      });
    },
    [holeAnim, readHoleAnim, reduceMotion, stopHoleAnimation],
  );

  const displayHoleKey = holeKey(displayHole);
  useEffect(() => {
    if (!displayHole) {
      shownHoleKeyRef.current = null;
      hideHole();
      return;
    }
    if (shownHoleKeyRef.current === displayHoleKey) {
      return;
    }
    shownHoleKeyRef.current = displayHoleKey;
    const identity = { stepId: step.id, route: step.route };
    const mode = tutorialFocusMode(lastReadyRef.current, identity);
    lastReadyRef.current = { ...identity, hole: displayHole };
    showHole(displayHole, mode === 'move' || mode === 'same-screen' ? 'slide' : 'enter');
  }, [displayHole, displayHoleKey, hideHole, showHole, step.id, step.route]);

  useEffect(
    () => () => {
      holeAnimationRef.current?.stop();
      holeAnimationRef.current = null;
      cardShiftAnimationRef.current?.stop();
      cardShiftAnimationRef.current = null;
    },
    [],
  );

  // Cartão: fade curto ao trocar de passo e deslocamento animado até a nova
  // posição (alvo ou fallback), sem saltos.
  useEffect(() => {
    cardOpacity.stopAnimation();
    if (reduceMotion) {
      cardOpacity.setValue(1);
      return;
    }
    cardOpacity.setValue(0);
    // Driver JS por coerência com `cardShift`: os dois valores dividem o
    // mesmo `Animated.View` (`opacity` + `translateY`). Se a opacidade usar o
    // driver nativo, o `AnimatedStyle` inteiro é movido para nativo e o
    // `cardShift` passa a falhar ao tentar animar em JS (Q-191).
    const animation = Animated.timing(cardOpacity, {
      toValue: 1,
      duration: motionDuration(duration.base, reduceMotion),
      easing: easing.enter,
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [cardOpacity, reduceMotion, step.id]);

  useLayoutEffect(() => {
    if (!cardPositioned) {
      return;
    }
    const previousTop = lastCardTopRef.current;
    lastCardTopRef.current = cardTopTarget;
    if (previousTop === null || reduceMotion) {
      cardShiftAnimationRef.current?.stop();
      cardShiftAnimationRef.current = null;
      cardShift.setValue(0);
      return;
    }
    cardShiftAnimationRef.current?.stop();
    cardShiftAnimationRef.current = null;
    let shift = 0;
    cardShift.stopAnimation((value) => {
      shift = value;
    });
    const currentVisualTop = previousTop + shift;
    const delta = currentVisualTop - cardTopTarget;
    if (Math.abs(delta) < 0.5) {
      cardShift.setValue(0);
      return;
    }
    cardShift.setValue(delta);
    const animation = Animated.timing(cardShift, {
      toValue: 0,
      duration: TUTORIAL_FOCUS_MS,
      easing: easing.standard,
      // Driver JS para `stopAnimation` devolver a posição real no meio de uma
      // animação anterior (alvo muda enquanto o cartão ainda está deslizando).
      useNativeDriver: false,
    });
    cardShiftAnimationRef.current = animation;
    animation.start(() => {
      if (cardShiftAnimationRef.current === animation) {
        cardShiftAnimationRef.current = null;
      }
    });
  }, [cardPositioned, cardShift, cardTopTarget, reduceMotion]);

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(
      `Passo ${index + 1} de ${total}. ${step.title}. ${step.body}`,
    );
  }, [index, step.body, step.title, total]);

  const isLast = index >= total - 1;
  const dimWidth = layout.width || windowWidth;
  const dimHeight = layout.height || windowHeight;
  const dimOpacity = dark ? DIM_OPACITY_DARK : DIM_OPACITY;
  const dimColor = `rgba(23,25,27,${dimOpacity})`;
  // O filtro cobre o overlay inteiro para o furo poder animar sem recorte;
  // a região precisa de espaço além do furo para o desfoque não ser cortado.
  const interactive = effectiveGate.phase === 'ready' || effectiveGate.phase === 'fallback';
  const buttonLabel = interactive ? (isLast ? 'Concluir' : 'Próximo') : TUTORIAL_BUSY_LABEL;

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    const next = { width: Math.round(width), height: Math.round(height) };
    setLayout((current) =>
      current.width === next.width && current.height === next.height ? current : next,
    );
    // A posição do overlay na janela só está pronta depois do layout.
    triggerMeasureRef.current();
  };

  return (
    <View
      ref={overlayRef}
      collapsable={false}
      style={[StyleSheet.absoluteFill, { zIndex: 40, elevation: 40 }]}
      onLayout={onLayout}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
    >
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={StyleSheet.absoluteFill}
      >
        <Svg width={dimWidth} height={dimHeight} style={StyleSheet.absoluteFill}>
          <Defs>
            <Filter
              id="tutorial-hole-blur"
              filterUnits="userSpaceOnUse"
              x={0}
              y={0}
              width={dimWidth}
              height={dimHeight}
            >
              <FeGaussianBlur stdDeviation={HOLE_FEATHER} />
            </Filter>
            <Mask
              id="tutorial-dim-mask"
              maskUnits="userSpaceOnUse"
              maskContentUnits="userSpaceOnUse"
              x={0}
              y={0}
              width={dimWidth}
              height={dimHeight}
            >
              <SvgRect x={0} y={0} width={dimWidth} height={dimHeight} fill="#FFFFFF" />
              <AnimatedRect
                x={holeAnim.x}
                y={holeAnim.y}
                width={holeAnim.width}
                height={holeAnim.height}
                rx={HOLE_RADIUS}
                ry={HOLE_RADIUS}
                fill="#000000"
                opacity={holeAnim.opacity}
                filter="url(#tutorial-hole-blur)"
              />
            </Mask>
          </Defs>
          <SvgRect
            x={0}
            y={0}
            width={dimWidth}
            height={dimHeight}
            fill={dimColor}
            mask="url(#tutorial-dim-mask)"
          />
        </Svg>
      </View>

      <Animated.View
        style={[
          styles.cardWrap,
          cardPositioned
            ? { top: cardTopTarget, transform: [{ translateY: cardShift }] }
            : { bottom: safeBottom + CARD_EDGE },
          { opacity: cardOpacity },
        ]}
      >
        <View
          onLayout={(event) => {
            const next = Math.round(event.nativeEvent.layout.height);
            if (next > 0 && next !== cardHeight) {
              setCardHeight(next);
            }
          }}
          style={[
            styles.card,
            {
              backgroundColor: palette.surface,
              borderColor: palette.lineSubtle,
              shadowColor,
            },
          ]}
        >
          <Txt variant="label">{`Passo ${index + 1} de ${total}`}</Txt>
          <Text
            accessibilityRole="header"
            style={{ fontSize: 17, lineHeight: 22, fontWeight: '900', color: palette.ink }}
          >
            {step.title}
          </Text>
          <Text style={{ fontSize: 14, lineHeight: 20, color: palette.muted }}>{step.body}</Text>
          <View style={styles.actions}>
            <View style={styles.skipWrap}>
              <TextBtn onPress={onSkip} accessibilityLabel="Pular tutorial">
                Pular tutorial
              </TextBtn>
            </View>
            <Btn tone="primary" disabled={!interactive} onPress={isLast ? onFinish : onNext}>
              {buttonLabel}
            </Btn>
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  cardWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1.5,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    gap: 5,
    shadowOpacity: 0.2,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  actions: {
    marginTop: 4,
    gap: 2,
  },
  skipWrap: {
    alignItems: 'center',
  },
});
