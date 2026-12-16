import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Pressable,
  useWindowDimensions,
  View,
} from 'react-native';

import { useTheme } from '../state/context';
import {
  REWARD_CEREMONY_STAGES,
  REWARD_CEREMONY_STAGE_MS,
  REWARD_CEREMONY_TIMELINE,
  type RewardCeremonyDisplay,
  type RewardCeremonyStage,
} from '../state/rewardCeremony';
import { Btn, Page, TextBtn } from './kit';
import { Icon, type IconName } from './icons';
import { InsigniaMark } from './InsigniaMark';
import { ceremony, easing, useReducedMotion } from './motion';
import { Text } from './text';
import { displayFamily } from './theme';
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
 * Cerimônia de recompensa da trilha (Q-96, Tier 2).
 *
 * Só é montada com o payload que o `POST /me/progress/track/{level}/claim`
 * confirmou. A sequência `idle → touch → charge → snap → burst → reveal → settle`
 * roda em 1,4 s com um único `Animated.Value` mestre; tudo é `transform`/`opacity`
 * com driver nativo. Pular (toque em qualquer lugar, botão "Pular" ou voltar do
 * Android) salta direto para o estado final; com reduced motion o estado final
 * aparece direto, sem burst nem deslocamento.
 */
export function RewardCeremony({
  display,
  onPrimary,
  onBack,
  onComplete,
  onSkip,
}: {
  display: RewardCeremonyDisplay;
  onPrimary: () => void;
  onBack: () => void;
  onComplete?: () => void;
  onSkip?: () => void;
}) {
  const { palette } = useTheme();
  const reduceMotion = useReducedMotion();
  const { height } = useWindowDimensions();
  const compact = height < 700;
  const [clock] = useState(() => new Animated.Value(reduceMotion ? FINAL_CLOCK : 0));
  const [revealed, setRevealed] = useState(reduceMotion);
  const [finished, setFinished] = useState(reduceMotion);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);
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
      // reveal: item real + nome/nível entram com assentamento tipográfico.
      artOpacity: at([5, 5.3], [0, 1]),
      artScale: at([5, 5.42, 5.82, 6], [0.9, ceremony.reveal, 0.992, 1]),
      artTranslateY: at([5, 5.45, 5.85], [16, -2, 0]),
      accentScaleY: at([5, 5.72], [0, 1]),
      accentOpacity: at([5, 5.15, 6.4, 7], [0, 1, 1, 0.35]),
      kickerOpacity: at([0, 0.3], [0, 1]),
      kickerTranslateY: at([0, 0.35], [6, 0]),
      titleOpacity: at([5.08, 5.5], [0, 1]),
      titleTranslateY: at([5.08, 5.72], [12, 0]),
      ruleScaleX: at([5.25, 6.12], [0, 1]),
      // settle: selo "Resgatado", detalhes e ações assentam.
      statusOpacity: at([6.02, 6.55], [0, 1]),
      statusTranslateY: at([6.02, 6.6], [6, 0]),
      detailsOpacity: at([6.18, 6.82], [0, 1]),
      actionsOpacity: at([6.32, 6.95], [0, 1]),
      actionsTranslateY: at([6.32, 7], [10, 0]),
    };
  }, [clock]);

  useEffect(() => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    animationRef.current?.stop();
    animationRef.current = null;

    if (reduceMotion) {
      clock.stopAnimation();
      clock.setValue(FINAL_CLOCK);
      const finalTimer = setTimeout(() => {
        setRevealed(true);
        setFinished(true);
      }, 0);
      return () => clearTimeout(finalTimer);
    }

    clock.setValue(0);
    // Adia o reset de estado para não chamar setState sincronamente no efeito;
    // no mount normal os valores iniciais já são os mesmos (sem re-render).
    const resetTimer = setTimeout(() => {
      setRevealed(false);
      setFinished(false);
    }, 0);
    const revealAt =
      REWARD_CEREMONY_TIMELINE.steps.find((step) => step.stage === 'reveal')?.startMs ?? 0;
    const revealTimer = setTimeout(() => setRevealed(true), revealAt);
    timersRef.current.push(resetTimer, revealTimer);

    // Um único Animated.Value mestre percorre os sete estágios em sequência;
    // cada propriedade é uma interpolação dele, com driver nativo.
    const run = Animated.sequence(
      REWARD_CEREMONY_STAGES.map((stage) =>
        Animated.timing(clock, {
          toValue: STAGE_NUMBER[stage] + 1,
          duration: REWARD_CEREMONY_STAGE_MS[stage],
          easing: STAGE_EASING[stage],
          useNativeDriver: true,
        }),
      ),
    );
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
    };
  }, [clock, reduceMotion]);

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
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    clock.stopAnimation();
    clock.setValue(FINAL_CLOCK);
    setRevealed(true);
    setFinished(true);
    onSkipRef.current?.();
  }, [clock, finished]);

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

  const cardWidth = compact ? 92 : 128;
  const cardHeight = Math.round(cardWidth * 1.25);
  const badgeSize = compact ? 92 : 122;
  const iconSize = compact ? 88 : 116;
  const artSize = display.card ? cardHeight : display.kind === 'badge' ? badgeSize : iconSize;
  const stageMinHeight = compact ? 150 : 208;
  const titleSize = compact ? 30 : 38;
  const iconName = rewardIcon(display);

  return (
    <Page
      brandHeader
      title="Recompensa"
      scroll={false}
      onBack={finished ? onBack : skip}
      rightNode={
        <TextBtn muted onPress={finished ? onBack : skip}>
          {finished ? 'Voltar' : 'Pular'}
        </TextBtn>
      }
    >
      <Pressable accessible={false} onPress={finished ? undefined : skip} style={{ flex: 1 }}>
        <View style={{ flex: 1, justifyContent: 'space-between', gap: compact ? 6 : 12 }}>
          <View
            style={{
              flex: 1,
              minHeight: stageMinHeight,
              alignItems: 'center',
              justifyContent: 'center',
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

            <Animated.View
              style={{
                opacity: anim.artOpacity,
                transform: [{ translateY: anim.artTranslateY }, { scale: anim.artScale }],
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: compact ? 8 : 12 }}>
                <Animated.View
                  style={{
                    width: 6,
                    height: artSize,
                    backgroundColor: palette.lime,
                    opacity: anim.accentOpacity,
                    transformOrigin: 'center bottom',
                    transform: [{ scaleY: anim.accentScaleY }],
                  }}
                />
                {display.card ? (
                  <View
                    style={{
                      width: cardWidth,
                      height: cardHeight,
                      borderRadius: 8,
                      overflow: 'hidden',
                      backgroundColor: palette.surface2,
                    }}
                  >
                    <ThemeArt art={display.card.art} />
                  </View>
                ) : display.kind === 'badge' && display.badgeKey ? (
                  <InsigniaMark code={display.badgeKey} name={display.title} size={artSize} />
                ) : (
                  <View
                    style={{
                      width: artSize,
                      height: artSize,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <View
                      style={{
                        position: 'absolute',
                        width: artSize,
                        height: artSize,
                        borderRadius: artSize / 2,
                        borderWidth: 1,
                        borderColor: palette.lineStrong,
                      }}
                    />
                    <Icon
                      name={iconName}
                      size={Math.round(artSize * 0.42)}
                      color={palette.limeDeep}
                    />
                  </View>
                )}
              </View>
            </Animated.View>
          </View>

          <View
            accessible
            accessibilityLabel={revealed ? display.announcement : undefined}
            accessibilityLiveRegion="polite"
            accessibilityElementsHidden={!revealed}
            importantForAccessibility={revealed ? 'auto' : 'no-hide-descendants'}
            style={{ gap: compact ? 6 : 10 }}
          >
            <Animated.View
              style={{
                opacity: anim.kickerOpacity,
                transform: [{ translateY: anim.kickerTranslateY }],
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 16, height: 2, backgroundColor: palette.lime }} />
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                  style={{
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
                opacity: anim.titleOpacity,
                transform: [{ translateY: anim.titleTranslateY }],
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
                  lineHeight: titleSize * 0.95,
                  letterSpacing: -0.7,
                  textTransform: 'uppercase',
                  color: palette.ink,
                  includeFontPadding: false,
                }}
              >
                {display.title}
              </Text>
            </Animated.View>

            <Animated.View
              style={{
                height: 3,
                backgroundColor: palette.lime,
                transformOrigin: 'left center',
                transform: [{ scaleX: anim.ruleScaleX }],
              }}
            />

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
                opacity: anim.detailsOpacity,
                borderTopWidth: 1,
                borderTopColor: palette.line,
                paddingTop: compact ? 6 : 8,
                gap: compact ? 3 : 4,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={{ fontSize: 12, lineHeight: 17, color: palette.muted }}
                >
                  Entrou na conta
                </Text>
                <Text
                  numberOfLines={2}
                  maxFontSizeMultiplier={1.2}
                  style={{
                    flexShrink: 1,
                    textAlign: 'right',
                    fontSize: 13,
                    lineHeight: 17,
                    fontWeight: '800',
                    color: palette.ink,
                  }}
                >
                  {display.entryLabel}
                </Text>
              </View>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={{ fontSize: 12, lineHeight: 17, color: palette.muted }}
                >
                  Onde ver
                </Text>
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={{ fontSize: 13, lineHeight: 17, fontWeight: '800', color: palette.ink }}
                >
                  {display.where}
                </Text>
              </View>
            </Animated.View>
          </View>

          <Animated.View
            accessibilityElementsHidden={!finished}
            importantForAccessibility={finished ? 'auto' : 'no-hide-descendants'}
            style={{
              opacity: anim.actionsOpacity,
              transform: [{ translateY: anim.actionsTranslateY }],
              gap: compact ? 6 : 8,
            }}
          >
            <Btn tone="primary" onPress={onPrimary} disabled={!finished}>
              {display.ticketsOnly ? 'Ver na carteira' : 'Ver no inventário'}
            </Btn>
            <Btn tone="ghost" onPress={onBack} disabled={!finished}>
              Voltar à trilha
            </Btn>
          </Animated.View>
        </View>
      </Pressable>
    </Page>
  );
}
