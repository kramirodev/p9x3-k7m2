import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';

import { useTheme } from '../state/context';
import type { TutorialStep } from '../state/tutorial';
import { Btn, TextBtn, Txt } from './kit';
import { duration, easing, motionDuration, useReducedMotion } from './motion';
import { Text } from './text';
import { shadowColor, space } from './theme';
import {
  tutorialAnchorInUsableArea,
  tutorialCardLayout,
  tutorialHoleRect,
  type TutorialHole,
} from './tutorialGeometry';
import {
  EMPTY_STABILITY,
  isTutorialStable,
  nextTutorialStability,
  sameTutorialHole,
  TUTORIAL_BUSY_LABEL,
  TUTORIAL_REMEASURE_INTERVAL_MS,
  TUTORIAL_SCROLL_WAIT_MS,
  tutorialStepGate,
  type TutorialGatePhase,
  type TutorialStability,
} from './tutorialFocus';
import {
  hasTutorialSkeleton,
  measureTutorialAnchors,
  measureTutorialView,
  scrollTutorialAnchorIntoView,
  subscribeTutorialAnchors,
} from './tutorialAnchors';

/** Respiro entre o alvo e o furo do spotlight. */
const SPOTLIGHT_PAD = 6;
/** Raio do realce, na forma dos cards e botões do app. */
const HOLE_RADIUS = 12;
/** Gutter único do app (20 dp). */
const CARD_EDGE = space.screenX;
/** Distância entre o cartão e o alvo. */
const CARD_GAP = 10;
/** Largura máxima do coach-mark em telas largas. */
const CARD_MAX_WIDTH = 440;
const ARROW_SIZE = 12;
/** Tema claro: como sempre foi. Tema escuro: mais escuro para focar o alvo. */
const DIM_OPACITY = 0.55;
const DIM_OPACITY_DARK = 0.68;

type StepGateState = {
  stepId: string;
  route: string;
  phase: TutorialGatePhase;
  hole: TutorialHole | null;
};

function holeKey(hole: TutorialHole | null): string | null {
  if (!hole) {
    return null;
  }
  return `${hole.left.toFixed(2)}:${hole.top.toFixed(2)}:${hole.right.toFixed(2)}:${hole.bottom.toFixed(2)}`;
}

/**
 * Overlay do tutorial guiado (Q-171, Q-189 e Q-191).
 *
 * Não é `Modal`: fica no nível do `Shell`, cobre a tela e absorve os toques
 * (a única saída é o botão do cartão).
 *
 * Gate por passo: só abre o realce quando a transição de tela terminou, a tela
 * ativa não tem skeleton e a âncora da tela ativa/topo está na área útil e
 * estável por 2 frames. Se a âncora existe mas está fora da dobra, a tela rola
 * até ela (sem animação com redução de movimento) antes de mostrar o destaque.
 * Enquanto espera, o overlay fica escurecido sem furo e o botão principal mostra
 * "Preparando…" desabilitado. Se o alvo não aparece em ~2 s, o cartão aparece
 * sem furo com o botão liberado e o furo entra quando a âncora aparecer.
 *
 * Coach-mark compacto: cartão com o gutter do app, ancorado acima/abaixo do
 * alvo com uma seta apontando para ele, "Passo N de 9", progresso discreto,
 * CTA principal e "Pular tutorial" discreto.
 *
 * Performance: sem SVG/blur/geometria animada em JS. O escurecimento é uma
 * máscara simples de 4 Views ao redor do alvo; as únicas animações são
 * opacidade/transform (curtas), todas com driver nativo e sem misturar drivers
 * no mesmo `Animated.View` (Q-191).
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

  // Só opacidade/transform: driver nativo em cada Animated.View (Q-191).
  const [cardShift] = useState(() => new Animated.Value(0));
  const [cardOpacity] = useState(() => new Animated.Value(0));
  const [ringOpacity] = useState(() => new Animated.Value(0));
  const lastCardTopRef = useRef<number | null>(null);

  const stabilityRef = useRef<TutorialStability>(EMPTY_STABILITY);
  const waitStartRef = useRef<number | null>(null);
  const scrollAttemptRef = useRef<{
    stepId: string;
    route: string;
    anchorId: string;
    startedAt: number;
  } | null>(null);
  const measureSeq = useRef(0);
  const triggerMeasureRef = useRef<() => void>(() => undefined);

  const effectiveGate: StepGateState = transitioning
    ? { stepId: step.id, route: step.route, phase: 'blocked', hole: null }
    : gate.stepId === step.id && gate.route === step.route
      ? gate
      : { stepId: step.id, route: step.route, phase: 'waiting', hole: null };

  const overlayHeight = layout.height || windowHeight;
  const overlayWidth = layout.width || windowWidth;
  const cardWidth = Math.min(Math.max(0, overlayWidth - CARD_EDGE * 2), CARD_MAX_WIDTH);
  const cardLeft = Math.max(CARD_EDGE, Math.round((overlayWidth - cardWidth) / 2));
  const rawHole = effectiveGate.phase === 'ready' ? effectiveGate.hole : null;
  const cardLayout = tutorialCardLayout({
    hole: rawHole,
    cardHeight,
    cardWidth,
    cardLeft,
    overlayHeight,
    safeBottom,
    edge: CARD_EDGE,
    gap: CARD_GAP,
  });
  // Sem altura de cartão medida ainda não há como decidir sobreposição com
  // segurança; o gate só libera o furo depois de 2 frames, quando o cartão já
  // mediu. O cartão sem furo usa a posição inferior padrão.
  const displayHole = cardHeight > 0 ? cardLayout.visibleHole : null;
  const displayHoleKey = holeKey(displayHole);
  const cardTopTarget = cardLayout.top;
  const cardPositioned = cardHeight > 0 && overlayHeight > 0;

  // Efeito de medição/gate do passo: roda enquanto a tela está estável e para
  // a espera no teto de ~2 s (fallback sem furo, botão liberado).
  useEffect(() => {
    const seq = ++measureSeq.current;
    stabilityRef.current = EMPTY_STABILITY;
    waitStartRef.current = null;
    scrollAttemptRef.current = null;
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
      let waitingScroll = false;
      if (overlay && routeActive && !skeleton) {
        const limit = Math.max(0, overlay.height - bottomInset);
        const anchors = await measureTutorialAnchors(step.anchors);
        const primary = anchors[0];
        if (primary) {
          if (tutorialAnchorInUsableArea(overlay, primary, limit)) {
            hole = tutorialHoleRect(overlay, primary, limit, SPOTLIGHT_PAD);
          } else {
            // A âncora existe, mas está fora da dobra: rola até ela uma vez e
            // só abre o furo depois que o alvo fica visível/estável.
            const attempt = scrollAttemptRef.current;
            const matchesAttempt =
              !!attempt &&
              attempt.stepId === step.id &&
              attempt.route === step.route &&
              attempt.anchorId === primary.id;
            if (!matchesAttempt) {
              const requested = scrollTutorialAnchorIntoView(primary.id, primary, {
                overlay,
                usableHeight: limit,
                animated: !reduceMotion,
              });
              if (requested) {
                scrollAttemptRef.current = {
                  stepId: step.id,
                  route: step.route,
                  anchorId: primary.id,
                  startedAt: Date.now(),
                };
                waitingScroll = true;
              }
            } else if (attempt && Date.now() - attempt.startedAt < TUTORIAL_SCROLL_WAIT_MS) {
              waitingScroll = true;
            }
            if (!waitingScroll) {
              // Sem rolagem possível ou âncora maior que a área útil: mantém o
              // recorte seguro antigo, sem prender o passo.
              for (const anchor of anchors) {
                hole = tutorialHoleRect(overlay, anchor, limit, SPOTLIGHT_PAD);
                if (hole) {
                  break;
                }
              }
            }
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
    reduceMotion,
    routeActive,
    step.anchors,
    step.id,
    step.route,
    transitioning,
    windowHeight,
    windowWidth,
  ]);

  // Cartão: crossfade curto ao trocar de passo (opacidade nativa) e
  // deslocamento nativo até a nova posição, sem misturar drivers.
  useEffect(() => {
    cardOpacity.stopAnimation();
    cardOpacity.setValue(0);
    const animation = Animated.timing(cardOpacity, {
      toValue: 1,
      duration: motionDuration(duration.base, reduceMotion),
      easing: easing.enter,
      useNativeDriver: true,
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
    cardShift.stopAnimation();
    if (previousTop === null || reduceMotion || Math.abs(previousTop - cardTopTarget) < 0.5) {
      cardShift.setValue(0);
      return;
    }
    cardShift.setValue(previousTop - cardTopTarget);
    const animation = Animated.timing(cardShift, {
      toValue: 0,
      duration: motionDuration(duration.fast, reduceMotion),
      easing: easing.enter,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [cardPositioned, cardShift, cardTopTarget, reduceMotion]);

  // Realce estático; só a opacidade entra em crossfade curto ao aparecer/trocar.
  useEffect(() => {
    ringOpacity.stopAnimation();
    if (!displayHoleKey) {
      ringOpacity.setValue(0);
      return;
    }
    ringOpacity.setValue(0);
    const animation = Animated.timing(ringOpacity, {
      toValue: 1,
      duration: motionDuration(duration.fast, reduceMotion),
      easing: easing.enter,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [displayHoleKey, reduceMotion, ringOpacity]);

  useEffect(
    () => () => {
      cardOpacity.stopAnimation();
      cardShift.stopAnimation();
      ringOpacity.stopAnimation();
    },
    [cardOpacity, cardShift, ringOpacity],
  );

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(
      `Passo ${index + 1} de ${total}. ${step.title}. ${step.body}`,
    );
  }, [index, step.body, step.title, total]);

  const isLast = index >= total - 1;
  const dimOpacity = dark ? DIM_OPACITY_DARK : DIM_OPACITY;
  const dimColor = `rgba(23,25,27,${dimOpacity})`;
  const interactive = effectiveGate.phase === 'ready' || effectiveGate.phase === 'fallback';
  const buttonLabel = interactive ? (isLast ? 'Concluir' : 'Próximo') : TUTORIAL_BUSY_LABEL;
  const arrowVisible =
    cardPositioned &&
    displayHole !== null &&
    cardLayout.placement !== 'dock' &&
    cardLayout.arrowX !== null;

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    const next = { width: Math.round(width), height: Math.round(height) };
    setLayout((current) =>
      current.width === next.width && current.height === next.height ? current : next,
    );
    // A posição do overlay na janela só está pronta depois do layout.
    triggerMeasureRef.current();
  };

  const holeTop = displayHole ? Math.max(0, displayHole.top) : 0;
  const holeHeight = displayHole ? Math.max(0, displayHole.bottom - displayHole.top) : 0;
  const holeLeft = displayHole ? Math.max(0, displayHole.left) : 0;
  const holeWidth = displayHole ? Math.max(0, displayHole.right - displayHole.left) : 0;

  return (
    <View
      ref={overlayRef}
      collapsable={false}
      style={[StyleSheet.absoluteFill, { zIndex: 40, elevation: 40 }]}
      onLayout={onLayout}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
    >
      {/* Máscara de 4 Views (sem SVG/blur): só o alvo fica sem escurecer. */}
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={StyleSheet.absoluteFill}
      >
        {displayHole ? (
          <>
            <View
              style={[
                styles.dim,
                { backgroundColor: dimColor, left: 0, right: 0, top: 0, height: holeTop },
              ]}
            />
            <View
              style={[
                styles.dim,
                {
                  backgroundColor: dimColor,
                  left: 0,
                  right: 0,
                  top: displayHole.bottom,
                  bottom: 0,
                },
              ]}
            />
            <View
              style={[
                styles.dim,
                {
                  backgroundColor: dimColor,
                  left: 0,
                  top: holeTop,
                  width: holeLeft,
                  height: holeHeight,
                },
              ]}
            />
            <View
              style={[
                styles.dim,
                {
                  backgroundColor: dimColor,
                  left: displayHole.right,
                  right: 0,
                  top: holeTop,
                  height: holeHeight,
                },
              ]}
            />
            <Animated.View
              pointerEvents="none"
              style={[
                styles.highlight,
                {
                  left: displayHole.left,
                  top: displayHole.top,
                  width: holeWidth,
                  height: holeHeight,
                  borderColor: palette.lime,
                  opacity: ringOpacity,
                },
              ]}
            />
          </>
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: dimColor }]} />
        )}
      </View>

      <Animated.View
        style={[
          styles.cardWrap,
          cardPositioned
            ? {
                top: cardTopTarget,
                left: cardLeft,
                width: cardWidth,
                transform: [{ translateY: cardShift }],
              }
            : { bottom: safeBottom + CARD_EDGE, left: cardLeft, width: cardWidth },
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
          <View style={styles.progressRow}>
            <Txt variant="label">{`Passo ${index + 1} de ${total}`}</Txt>
            <View accessible={false} importantForAccessibility="no" style={styles.progressTrack}>
              {Array.from({ length: total }, (_, stepIndex) => (
                <View
                  key={stepIndex}
                  style={[
                    styles.progressSegment,
                    {
                      backgroundColor: stepIndex <= index ? palette.ink : palette.line,
                    },
                  ]}
                />
              ))}
            </View>
          </View>
          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={1.25}
            style={[styles.title, { color: palette.ink }]}
          >
            {step.title}
          </Text>
          <Text maxFontSizeMultiplier={1.25} style={[styles.body, { color: palette.muted }]}>
            {step.body}
          </Text>
          <View style={styles.actions}>
            <TextBtn dense muted onPress={onSkip} accessibilityLabel="Pular tutorial">
              Pular tutorial
            </TextBtn>
            <Btn
              small
              block={false}
              tone="primary"
              disabled={!interactive}
              onPress={isLast ? onFinish : onNext}
            >
              {buttonLabel}
            </Btn>
          </View>
        </View>
        {arrowVisible ? (
          <View
            pointerEvents="none"
            style={[
              styles.arrow,
              cardLayout.placement === 'above' ? styles.arrowDown : styles.arrowUp,
              {
                left: (cardLayout.arrowX ?? 0) - ARROW_SIZE / 2,
                backgroundColor: palette.surface,
                borderColor: palette.lineSubtle,
              },
            ]}
          />
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  dim: {
    position: 'absolute',
  },
  highlight: {
    position: 'absolute',
    borderWidth: 2,
    borderRadius: HOLE_RADIUS,
  },
  cardWrap: {
    position: 'absolute',
  },
  card: {
    borderRadius: space.radius,
    borderWidth: 1,
    paddingHorizontal: space.card,
    paddingTop: 14,
    paddingBottom: 12,
    gap: 5,
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  arrow: {
    position: 'absolute',
    width: ARROW_SIZE,
    height: ARROW_SIZE,
    transform: [{ rotate: '45deg' }],
  },
  arrowDown: {
    bottom: -ARROW_SIZE / 2,
    borderRightWidth: 1,
    borderBottomWidth: 1,
  },
  arrowUp: {
    top: -ARROW_SIZE / 2,
    borderLeftWidth: 1,
    borderTopWidth: 1,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  progressTrack: {
    flex: 1,
    flexDirection: 'row',
    gap: 3,
  },
  progressSegment: {
    flex: 1,
    height: 3,
    borderRadius: 2,
  },
  title: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '800',
  },
  body: {
    fontSize: 13.5,
    lineHeight: 19,
  },
  actions: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
});
