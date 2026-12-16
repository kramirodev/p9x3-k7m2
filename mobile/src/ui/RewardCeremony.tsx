import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Modal,
  Pressable,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../state/context';
import {
  REWARD_CEREMONY_BACKDROP_LEAD_MS,
  REWARD_CEREMONY_BACKDROP_MS,
  REWARD_CEREMONY_STAGES,
  REWARD_CEREMONY_STAGE_MS,
  REWARD_CEREMONY_TIMELINE,
  type RewardCeremonyDisplay,
  type RewardCeremonyStage,
} from '../state/rewardCeremony';
import { Btn, TextBtn } from './kit';
import { Icon, type IconName } from './icons';
import { InsigniaMark } from './InsigniaMark';
import { ceremony, easing, useReducedMotion } from './motion';
import { Text } from './text';
import { displayFamily, space } from './theme';
import { ThemeArt } from './themeArtView';

const STAGE_NUMBER: Record<RewardCeremonyStage, number> = {
  idle: 0,
  touch: 1,
  charge: 2,
  snap: 3,
  burst: 4,
  reveal: 5,
  settle: 6,
};

/** O relógio mestre vai de 0 (início do idle) a 7 (fim do settle). */
const FINAL_CLOCK = REWARD_CEREMONY_STAGES.length;

const STAGE_EASING: Record<RewardCeremonyStage, (typeof easing)[keyof typeof easing]> = {
  idle: easing.enter,
  touch: easing.enter,
  charge: easing.standard,
  snap: easing.standard,
  burst: easing.enter,
  reveal: easing.enter,
  settle: easing.standard,
};

/** Raios geométricos do burst: linhas finas, sem confete e sem blur. */
const RAYS = [
  { angle: 0, short: 40, long: 56, red: true },
  { angle: 45, short: 58, long: 80, red: false },
  { angle: 90, short: 46, long: 64, red: true },
  { angle: 135, short: 58, long: 80, red: false },
  { angle: 180, short: 40, long: 56, red: true },
  { angle: 225, short: 58, long: 80, red: false },
  { angle: 270, short: 46, long: 64, red: true },
  { angle: 315, short: 58, long: 80, red: false },
] as const;

function rewardIcon(display: RewardCeremonyDisplay): IconName {
  switch (display.kind) {
    case 'key':
      return 'key';
    case 'xp':
      return 'bolt';
    case 'tickets':
      return 'wallet';
    default:
      return 'medal';
  }
}

/**
 * Prêmio em bloco quadrado: arte 4:5 do card centralizada, insígnia existente
 * ou ícone geométrico. Compartilhado entre a tela de resgate e a cerimônia.
 */
export function RewardArt({ display, size }: { display: RewardCeremonyDisplay; size: number }) {
  const { palette } = useTheme();
  if (display.card) {
    const width = Math.max(1, Math.round(size * 0.8));
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <View
          style={{
            width,
            height: size,
            borderRadius: 8,
            overflow: 'hidden',
            backgroundColor: palette.surface2,
          }}
        >
          <ThemeArt art={display.card.art} />
        </View>
      </View>
    );
  }
  if (display.kind === 'badge' && display.badgeKey) {
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <InsigniaMark code={display.badgeKey} name={display.title} size={Math.round(size * 0.94)} />
      </View>
    );
  }
  const diameter = Math.round(size * 0.86);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: diameter,
          height: diameter,
          borderRadius: diameter / 2,
          borderWidth: 1,
          borderColor: palette.lineStrong,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon
          name={rewardIcon(display)}
          size={Math.round(diameter * 0.42)}
          color={palette.limeDeep}
        />
      </View>
    </View>
  );
}

/**
 * Cerimônia de recompensa da trilha (Q-96, Tier 2 / Q-100).
 *
 * Overlay full-screen (Modal transparente, sem slide de rota) montado só com o
 * payload que o `POST /me/progress/track/{level}/claim` confirmou. Primeiro o
 * backdrop do tema aparece com fade (0 → 1), depois a sequência `idle → touch
 * → charge → snap → burst → reveal → settle` roda em ~2,8 s com um único
 * `Animated.Value` mestre; tudo é `transform`/`opacity` com driver nativo.
 * No reveal, o prêmio entra à esquerda e o texto (nome/detalhes) à direita,
 * ambos alinhados à esquerda. Pular (toque, "Pular" ou voltar do Android) salta
 * para o estado final; com reduced motion o estado final (e o backdrop) aparece
 * direto, sem burst nem deslocamento.
 */
export function RewardCeremony({
  display,
  onPrimary,
  onBack,
  onComplete,
  onSkip,
}: {
  display: RewardCeremonyDisplay;
  /** Ação secundária opcional (ex.: "Ver na carteira" quando há ingressos). */
  onPrimary?: () => void;
  onBack: () => void;
  onComplete?: () => void;
  onSkip?: () => void;
}) {
  const { palette } = useTheme();
  const reduceMotion = useReducedMotion();
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = height < 700 || width < 340;
  const [clock] = useState(() => new Animated.Value(reduceMotion ? FINAL_CLOCK : 0));
  const [backdrop] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  const [revealed, setRevealed] = useState(reduceMotion);
  const [finished, setFinished] = useState(reduceMotion);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);
  const backdropAnimationRef = useRef<Animated.CompositeAnimation | null>(null);
  const onCompleteRef = useRef(onComplete);
  const onSkipRef = useRef(onSkip);

  useEffect(() => {
    onCompleteRef.current = onComplete;
    onSkipRef.current = onSkip;
  }, [onComplete, onSkip]);

  const anim = useMemo(() => {
    const at = (inputRange: number[], outputRange: number[]) =>
      clock.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
    return {
      // idle: linha fina de preparação entra.
      hairOpacity: at([0, 0.25, 3.2, 4], [0, 1, 1, 0]),
      hairScaleX: at([0, 0.22, 1, 2, 3, 3.5, 4], [0.04, 0.9, 1, 1, 1, 0.5, 0.12]),
      // touch: pressão de 0.97 e pulso do ponto vermelho.
      markScale: at(
        [1, 1.35, 1.75, 2, 3, 3.35, 3.65, 4],
        [1, ceremony.press, 1, 1, 1, ceremony.anticipate, ceremony.snap, 1],
      ),
      dotOpacity: at([0.92, 1.12, 1.85, 2.05, 3, 3.22], [0, 1, 1, 0.82, 0.82, 0]),
      dotScale: at([0.92, 1.25, 1.6, 2, 3, 3.22], [0.2, 1.12, 0.92, 0.8, 0.8, 0.2]),
      // charge: linha vermelha cresce do centro e marcações convergem.
      chargeOpacity: at([2, 2.08, 3.25, 4], [0, 1, 1, 0]),
      chargeScaleX: at([2, 2.8, 3, 3.3, 4], [0, 1, 1, 0.18, 0]),
      tickOpacity: at([2, 2.25, 3.2, 3.8], [0, 1, 1, 0]),
      tickUp: at([2, 3], [-20, -7]),
      tickDown: at([2, 3], [20, 7]),
      // burst: raios e eixos geométricos abrem a partir do centro.
      rayGrow: at([4, 4.62, 5.2], [0.12, 1, 1.16]),
      rayOpacity: at([4, 4.16, 4.86, 5.28], [0, 1, 1, 0]),
      burstRuleX: at([4, 4.7, 5.32], [0, 1, 1]),
      burstRuleY: at([4, 4.7, 5.32], [0, 1, 1]),
      burstRuleOpacity: at([4, 4.14, 4.95, 5.36], [0, 1, 1, 0]),
      // reveal: prêmio entra à esquerda; nome/descrição entram à direita.
      artOpacity: at([5, 5.28], [0, 1]),
      artScale: at([5, 5.42, 5.82, 6], [0.9, ceremony.reveal, 0.992, 1]),
      artTranslateX: at([5, 5.45, 5.85], [-20, 2, 0]),
      kickerOpacity: at([5.06, 5.42], [0, 1]),
      kickerTranslateX: at([5.06, 5.42], [14, 0]),
      titleOpacity: at([5.1, 5.5], [0, 1]),
      titleTranslateX: at([5.1, 5.72], [20, 0]),
      ruleScaleX: at([5.28, 6.12], [0, 1]),
      // settle: selo "Resgatado", detalhes e ações assentam.
      statusOpacity: at([6.02, 6.55], [0, 1]),
      statusTranslateY: at([6.02, 6.6], [6, 0]),
      detailsOpacity: at([6.16, 6.8], [0, 1]),
      detailsTranslateY: at([6.16, 6.84], [8, 0]),
      actionsOpacity: at([6.3, 6.94], [0, 1]),
      actionsTranslateY: at([6.3, 7], [10, 0]),
    };
  }, [clock]);

  useEffect(() => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    animationRef.current?.stop();
    animationRef.current = null;
    backdropAnimationRef.current?.stop();
    backdropAnimationRef.current = null;

    if (reduceMotion) {
      clock.stopAnimation();
      clock.setValue(FINAL_CLOCK);
      backdrop.stopAnimation();
      backdrop.setValue(1);
      const finalTimer = setTimeout(() => {
        setRevealed(true);
        setFinished(true);
      }, 0);
      return () => clearTimeout(finalTimer);
    }

    clock.setValue(0);
    backdrop.setValue(0);
    // Adia o reset de estado para não chamar setState sincronamente no efeito;
    // no mount normal os valores iniciais já são os mesmos (sem re-render).
    const resetTimer = setTimeout(() => {
      setRevealed(false);
      setFinished(false);
    }, 0);
    const revealAt =
      REWARD_CEREMONY_TIMELINE.steps.find((step) => step.stage === 'reveal')?.startMs ?? 0;
    const revealTimer = setTimeout(
      () => setRevealed(true),
      REWARD_CEREMONY_BACKDROP_LEAD_MS + revealAt,
    );
    timersRef.current.push(resetTimer, revealTimer);

    // Primeiro o backdrop do tema aparece por cima da tela atual, sem slide.
    const backdropRun = Animated.timing(backdrop, {
      toValue: 1,
      duration: REWARD_CEREMONY_BACKDROP_MS,
      easing: easing.enter,
      useNativeDriver: true,
    });
    backdropAnimationRef.current = backdropRun;
    backdropRun.start();

    // Um único Animated.Value mestre percorre os sete estágios em sequência;
    // cada propriedade é uma interpolação dele, com driver nativo. A espera
    // curta deixa o fade do backdrop liderar a entrada da linha.
    const run = Animated.sequence([
      Animated.delay(REWARD_CEREMONY_BACKDROP_LEAD_MS),
      ...REWARD_CEREMONY_STAGES.map((stage) =>
        Animated.timing(clock, {
          toValue: STAGE_NUMBER[stage] + 1,
          duration: REWARD_CEREMONY_STAGE_MS[stage],
          easing: STAGE_EASING[stage],
          useNativeDriver: true,
        }),
      ),
    ]);
    animationRef.current = run;
    run.start(({ finished: done }) => {
      animationRef.current = null;
      if (done) {
        setFinished(true);
        onCompleteRef.current?.();
      }
    });

    return () => {
      timersRef.current.forEach(clearTimeout);
      timersRef.current = [];
      run.stop();
      backdropRun.stop();
    };
  }, [backdrop, clock, reduceMotion]);

  useEffect(() => {
    if (!revealed) {
      return;
    }
    AccessibilityInfo.announceForAccessibility(display.announcement);
  }, [display.announcement, revealed]);

  const skip = useCallback(() => {
    if (finished) {
      return;
    }
    animationRef.current?.stop();
    animationRef.current = null;
    backdropAnimationRef.current?.stop();
    backdropAnimationRef.current = null;
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    clock.stopAnimation();
    clock.setValue(FINAL_CLOCK);
    backdrop.stopAnimation();
    backdrop.setValue(1);
    setRevealed(true);
    setFinished(true);
    onSkipRef.current?.();
  }, [backdrop, clock, finished]);

  useEffect(() => {
    if (finished) {
      return;
    }
    // Voltar do Android durante a cerimônia leva ao estado final; depois do
    // fim, o listener sai e o voltar normal do app continua funcionando.
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      skip();
      return true;
    });
    return () => subscription.remove();
  }, [finished, skip]);

  const handleRequestClose = useCallback(() => {
    if (finished) {
      onBack();
      return;
    }
    skip();
  }, [finished, onBack, skip]);

  const artSize = compact ? 92 : 112;
  const titleSize = compact ? 26 : 33;
  const titleLine = Math.round(titleSize * 0.95);

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={handleRequestClose}
    >
      <View style={{ flex: 1 }}>
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: palette.bg,
            opacity: backdrop,
          }}
        />
        <View
          style={{
            flex: 1,
            paddingTop: insets.top,
            paddingBottom: Math.max(insets.bottom, 12),
            paddingHorizontal: space.screenX,
          }}
        >
          <View
            style={{
              minHeight: 54,
              paddingTop: 8,
              paddingBottom: 2,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <Text
              accessibilityLabel="JOGA."
              maxFontSizeMultiplier={1.2}
              style={{
                fontFamily: displayFamily,
                fontSize: 24,
                lineHeight: 26,
                letterSpacing: 0.6,
                textTransform: 'uppercase',
                color: palette.ink,
                includeFontPadding: false,
              }}
            >
              JOGA<Text style={{ color: palette.lime }}>.</Text>
            </Text>
            {finished ? null : (
              <TextBtn muted onPress={skip} accessibilityLabel="Pular cerimônia">
                Pular
              </TextBtn>
            )}
          </View>

          <Pressable accessible={false} onPress={finished ? undefined : skip} style={{ flex: 1 }}>
            <View
              style={{
                flex: 1,
                justifyContent: 'center',
                minHeight: compact ? 170 : 210,
              }}
            >
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: 0,
                  bottom: 0,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {RAYS.map((ray) => {
                  const length = compact ? ray.short : ray.long;
                  return (
                    <Animated.View
                      key={ray.angle}
                      style={{
                        position: 'absolute',
                        left: '50%',
                        top: '50%',
                        width: 2,
                        height: length,
                        marginLeft: -1,
                        marginTop: -length,
                        backgroundColor: ray.red ? palette.lime : palette.ink,
                        opacity: anim.rayOpacity,
                        transformOrigin: 'center bottom',
                        transform: [{ rotate: `${ray.angle}deg` }, { scaleY: anim.rayGrow }],
                      }}
                    />
                  );
                })}
                <Animated.View
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: '50%',
                    height: 1,
                    backgroundColor: palette.ink,
                    opacity: anim.burstRuleOpacity,
                    transform: [{ scaleX: anim.burstRuleX }],
                  }}
                />
                <Animated.View
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: '50%',
                    width: 1,
                    backgroundColor: palette.ink,
                    opacity: anim.burstRuleOpacity,
                    transform: [{ scaleY: anim.burstRuleY }],
                  }}
                />
                <Animated.View
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: 0,
                    bottom: 0,
                    alignItems: 'center',
                    justifyContent: 'center',
                    transform: [{ scale: anim.markScale }],
                  }}
                >
                  <Animated.View
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      top: '50%',
                      height: 1,
                      backgroundColor: palette.ink,
                      opacity: anim.hairOpacity,
                      transform: [{ scaleX: anim.hairScaleX }],
                    }}
                  />
                  <Animated.View
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      top: '50%',
                      height: 4,
                      marginTop: -2,
                      backgroundColor: palette.lime,
                      opacity: anim.chargeOpacity,
                      transform: [{ scaleX: anim.chargeScaleX }],
                    }}
                  />
                  <Animated.View
                    style={{
                      position: 'absolute',
                      left: '50%',
                      top: '50%',
                      width: 1,
                      height: 12,
                      marginLeft: -0.5,
                      marginTop: -6,
                      backgroundColor: palette.ink,
                      opacity: anim.tickOpacity,
                      transform: [{ translateY: anim.tickUp }],
                    }}
                  />
                  <Animated.View
                    style={{
                      position: 'absolute',
                      left: '50%',
                      top: '50%',
                      width: 1,
                      height: 12,
                      marginLeft: -0.5,
                      marginTop: -6,
                      backgroundColor: palette.ink,
                      opacity: anim.tickOpacity,
                      transform: [{ translateY: anim.tickDown }],
                    }}
                  />
                  <Animated.View
                    style={{
                      position: 'absolute',
                      left: '50%',
                      top: '50%',
                      width: 14,
                      height: 14,
                      marginLeft: -7,
                      marginTop: -7,
                      backgroundColor: palette.lime,
                      opacity: anim.dotOpacity,
                      transform: [{ scale: anim.dotScale }],
                    }}
                  />
                </Animated.View>
              </View>

              <View
                accessible
                accessibilityLabel={revealed ? display.announcement : undefined}
                accessibilityLiveRegion="polite"
                accessibilityElementsHidden={!revealed}
                importantForAccessibility={revealed ? 'auto' : 'no-hide-descendants'}
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  gap: compact ? 12 : 16,
                }}
              >
                <Animated.View
                  style={{
                    opacity: anim.artOpacity,
                    transform: [{ translateX: anim.artTranslateX }, { scale: anim.artScale }],
                  }}
                >
                  <RewardArt display={display} size={artSize} />
                </Animated.View>

                <View
                  style={{
                    flex: 1,
                    minWidth: 0,
                    alignItems: 'flex-start',
                    gap: compact ? 6 : 8,
                  }}
                >
                  <Animated.View
                    style={{
                      alignSelf: 'stretch',
                      opacity: anim.kickerOpacity,
                      transform: [{ translateX: anim.kickerTranslateX }],
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View style={{ width: 16, height: 2, backgroundColor: palette.lime }} />
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                        maxFontSizeMultiplier={1.2}
                        style={{
                          flexShrink: 1,
                          fontSize: 11,
                          lineHeight: 15,
                          fontWeight: '800',
                          letterSpacing: 1.3,
                          textTransform: 'uppercase',
                          color: palette.muted,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {display.level > 0
                          ? `Nível ${display.level} · ${display.trackLabel}`
                          : display.trackLabel}
                      </Text>
                    </View>
                  </Animated.View>

                  <Animated.View
                    style={{
                      alignSelf: 'stretch',
                      opacity: anim.titleOpacity,
                      transform: [{ translateX: anim.titleTranslateX }],
                    }}
                  >
                    <Text
                      accessibilityRole="header"
                      numberOfLines={2}
                      adjustsFontSizeToFit
                      minimumFontScale={0.62}
                      maxFontSizeMultiplier={1.1}
                      style={{
                        fontFamily: displayFamily,
                        fontSize: titleSize,
                        lineHeight: titleLine,
                        letterSpacing: -0.7,
                        textTransform: 'uppercase',
                        textAlign: 'left',
                        color: palette.ink,
                        includeFontPadding: false,
                      }}
                    >
                      {display.title}
                    </Text>
                  </Animated.View>

                  <View style={{ alignSelf: 'stretch', height: 3 }}>
                    <Animated.View
                      style={{
                        height: 3,
                        backgroundColor: palette.lime,
                        transformOrigin: 'left center',
                        transform: [{ scaleX: anim.ruleScaleX }],
                      }}
                    />
                  </View>

                  <Animated.View
                    style={{
                      opacity: anim.statusOpacity,
                      transform: [{ translateY: anim.statusTranslateY }],
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <Icon name="check" size={14} color={palette.limeDeep} />
                    <Text
                      maxFontSizeMultiplier={1.2}
                      style={{
                        fontSize: 11,
                        lineHeight: 15,
                        fontWeight: '800',
                        letterSpacing: 1.2,
                        textTransform: 'uppercase',
                        color: palette.ink,
                      }}
                    >
                      Resgatado
                    </Text>
                  </Animated.View>

                  <Animated.View
                    style={{
                      alignSelf: 'stretch',
                      opacity: anim.detailsOpacity,
                      transform: [{ translateY: anim.detailsTranslateY }],
                      borderTopWidth: 1,
                      borderTopColor: palette.line,
                      paddingTop: compact ? 6 : 8,
                      gap: compact ? 4 : 6,
                    }}
                  >
                    <View style={{ gap: 1 }}>
                      <Text
                        maxFontSizeMultiplier={1.2}
                        style={{ fontSize: 11, lineHeight: 15, color: palette.muted }}
                      >
                        Entrou na conta
                      </Text>
                      <Text
                        numberOfLines={2}
                        maxFontSizeMultiplier={1.2}
                        style={{
                          fontSize: 13,
                          lineHeight: 17,
                          fontWeight: '800',
                          textAlign: 'left',
                          color: palette.ink,
                        }}
                      >
                        {display.entryLabel}
                      </Text>
                    </View>
                    <View style={{ gap: 1 }}>
                      <Text
                        maxFontSizeMultiplier={1.2}
                        style={{ fontSize: 11, lineHeight: 15, color: palette.muted }}
                      >
                        Onde ver
                      </Text>
                      <Text
                        maxFontSizeMultiplier={1.2}
                        style={{
                          fontSize: 13,
                          lineHeight: 17,
                          fontWeight: '800',
                          textAlign: 'left',
                          color: palette.ink,
                        }}
                      >
                        {display.where}
                      </Text>
                    </View>
                  </Animated.View>
                </View>
              </View>
            </View>
          </Pressable>

          <Animated.View
            accessibilityElementsHidden={!finished}
            importantForAccessibility={finished ? 'auto' : 'no-hide-descendants'}
            style={{
              opacity: anim.actionsOpacity,
              transform: [{ translateY: anim.actionsTranslateY }],
              gap: compact ? 8 : 10,
              marginTop: 8,
            }}
          >
            {display.ticketsOnly && onPrimary ? (
              <Btn tone="primary" onPress={onPrimary} disabled={!finished}>
                Ver na carteira
              </Btn>
            ) : null}
            <Btn
              tone={display.ticketsOnly && onPrimary ? 'ghost' : 'primary'}
              onPress={onBack}
              disabled={!finished}
            >
              Voltar à trilha
            </Btn>
          </Animated.View>
        </View>
      </View>
    </Modal>
  );
}
