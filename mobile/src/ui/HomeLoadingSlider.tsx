import { useEffect, useState } from 'react';
import { Animated, Pressable, View } from 'react-native';

import { useTheme } from '../state/context';
import { Kicker } from './editorial';
import {
  HOME_SLIDER_SLIDES,
  homeSliderDotIndex,
  homeSliderNextSlot,
  homeSliderPlan,
  homeSliderSlotCount,
  homeSliderSlideAt,
} from './homeSliderModel';
import { Icon } from './icons';
import { Card } from './kit';
import { easing, useReducedMotion } from './motion';
import { Text } from './text';

/**
 * Slider/carrossel da Home enquanto os dados hidratam (Q-142).
 *
 * - Substitui o skeleton por cards com conteúdo real do app (ícones, cores e
 *   tipografia existentes), sem imagens novas.
 * - Revela depois do dwell curto (`dwell.skeleton`) para um carregamento muito
 *   rápido não piscar; quando o carregamento termina, o `SkeletonSwap` faz o
 *   crossfade para o conteúdo real.
 * - Auto-avança com `Animated` em `opacity`/`translateX` (`useNativeDriver`),
 *   usando um clone do primeiro slide para fechar o loop sem saltar.
 * - Com redução de movimento não há auto-avanço nem deslize: os dots trocam o
 *   slide na hora. Tudo é limpo no unmount.
 */
export function HomeLoadingSlider() {
  const { palette } = useTheme();
  const reduceMotion = useReducedMotion();
  const plan = homeSliderPlan(reduceMotion);
  const slides = HOME_SLIDER_SLIDES;
  const count = slides.length;
  const slots = homeSliderSlotCount(count);
  const [slot, setSlot] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));
  const [revealOpacity] = useState(() => new Animated.Value(0));

  // Dwell de entrada: evita piscar o slider quando a Home carrega quase na hora.
  useEffect(() => {
    let animation: Animated.CompositeAnimation | null = null;
    const timer = setTimeout(() => {
      setRevealed(true);
      if (!plan.animate) {
        revealOpacity.setValue(1);
        return;
      }
      animation = Animated.timing(revealOpacity, {
        toValue: 1,
        duration: plan.fadeMs,
        easing: easing.enter,
        useNativeDriver: true,
      });
      animation.start();
    }, plan.revealMs);
    return () => {
      clearTimeout(timer);
      animation?.stop();
    };
  }, [plan.animate, plan.fadeMs, plan.revealMs, revealOpacity]);

  // Posição da trilha → slide atual (inclui o clone do primeiro no fim).
  useEffect(() => {
    if (!revealed) {
      return;
    }
    if (!plan.animate) {
      progress.stopAnimation();
      progress.setValue(slot >= count ? 0 : slot);
      return;
    }
    const animation = Animated.timing(progress, {
      toValue: slot,
      duration: plan.slideMs,
      easing: easing.standard,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (!finished) {
        return;
      }
      if (slot >= count) {
        // Clone visualmente idêntico ao primeiro: zera sem animação.
        progress.setValue(0);
        setSlot(0);
      }
    });
    return () => animation.stop();
  }, [count, plan.animate, plan.slideMs, progress, revealed, slot]);

  // Auto-avanço: só com movimento liberado; o timer reinicia a cada troca.
  useEffect(() => {
    if (!revealed || !plan.autoAdvance || count < 2) {
      return;
    }
    const timer = setTimeout(() => {
      setSlot((current) => homeSliderNextSlot(current, count));
    }, plan.dwellMs);
    return () => clearTimeout(timer);
  }, [count, plan.autoAdvance, plan.dwellMs, revealed, slot]);

  const activeIndex = homeSliderDotIndex(slot, count);
  const activeSlide = slides[activeIndex] ?? slides[0];
  const jumpTo = (index: number) => {
    if (index === activeIndex) {
      return;
    }
    setSlot(index);
  };

  return (
    <Animated.View
      accessibilityRole="progressbar"
      accessibilityLabel="Carregando a tela inicial"
      accessibilityValue={{
        text: `${activeSlide.kicker}: ${activeSlide.title}. Dica ${activeIndex + 1} de ${count}.`,
      }}
      style={{ opacity: revealOpacity }}
    >
      <Card padding={16} style={{ gap: 10 }}>
        <View style={{ minHeight: 190 }}>
          {Array.from({ length: slots }, (_, position) => {
            const slide = slides[homeSliderSlideAt(position, count)] ?? slides[0];
            const isCurrent = position === slot;
            const opacity = progress.interpolate({
              inputRange: [position - 1, position, position + 1],
              outputRange: [0, 1, 0],
              extrapolate: 'clamp',
            });
            const translateX = progress.interpolate({
              inputRange: [position - 1, position, position + 1],
              outputRange: [plan.shift, 0, -plan.shift],
              extrapolate: 'clamp',
            });
            return (
              <Animated.View
                key={`${slide.id}-${position}`}
                pointerEvents="none"
                accessibilityElementsHidden={!isCurrent}
                importantForAccessibility={isCurrent ? 'auto' : 'no-hide-descendants'}
                style={[
                  { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
                  { opacity, transform: [{ translateX }] },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                  <View
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 12,
                      backgroundColor: palette.limeSoft,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon name={slide.icon} size={20} color={palette.limeDeep} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                    <Kicker tone="brand">{slide.kicker}</Kicker>
                    <Text
                      maxFontSizeMultiplier={1.2}
                      style={{
                        fontSize: 19,
                        lineHeight: 23,
                        fontWeight: '800',
                        color: palette.ink,
                      }}
                    >
                      {slide.title}
                    </Text>
                    <Text
                      maxFontSizeMultiplier={1.25}
                      style={{ fontSize: 13.5, lineHeight: 19, color: palette.muted }}
                    >
                      {slide.body}
                    </Text>
                  </View>
                </View>
              </Animated.View>
            );
          })}
        </View>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {slides.map((slide, index) => {
            const selected = index === activeIndex;
            return (
              <Pressable
                key={slide.id}
                onPress={() => jumpTo(index)}
                accessibilityRole="button"
                accessibilityLabel={`Dica ${index + 1} de ${count}: ${slide.title}`}
                accessibilityState={{ selected }}
                style={({ pressed }) => ({
                  width: 26,
                  height: 26,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <View
                  style={{
                    width: 16,
                    height: 6,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <View
                    style={{
                      width: selected ? 16 : 6,
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: selected ? palette.limeDeep : palette.lineStrong,
                    }}
                  />
                </View>
              </Pressable>
            );
          })}
        </View>
      </Card>
    </Animated.View>
  );
}
