import {
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import { Animated, View, type StyleProp, type ViewStyle } from 'react-native';

import { ScreenActiveContext } from '../state/context';
import { easing, useReducedMotion } from './motion';
import { skeletonTransitionPlan } from './skeletonModel';
import { space } from './theme';
import { registerTutorialSkeleton } from './tutorialAnchors';

/**
 * Troca skeleton → conteúdo real com crossfade curto.
 *
 * - No primeiro render já com dados (`loading=false`), o conteúdo aparece
 *   direto, sem animação nem piscar (cache/estado já carregado).
 * - Enquanto `loading`, o skeleton fica no fluxo normal.
 * - Quando `loading` vira `false`, o conteúdo entra no fluxo (define a altura
 *   final, sem layout shift) e o skeleton fica sobreposto por cima, sumindo em
 *   opacidade junto com o fade-in do conteúdo. Depois o skeleton é desmontado.
 * - Com redução de movimento, a troca é direta (`skeletonTransitionPlan`).
 * - Se voltar a carregar (ex.: retry), o conteúdo anterior sai e o skeleton
 *   remonta imediatamente.
 */
export function SkeletonSwap({
  loading,
  skeleton,
  children,
  gap = space.gap,
  style,
  contentStyle,
}: PropsWithChildren<{
  loading: boolean;
  skeleton: ReactNode;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  /** Estilo extra do bloco de conteúdo (ex.: `flex: 1` em telas de lista). */
  contentStyle?: StyleProp<ViewStyle>;
}>) {
  const reduceMotion = useReducedMotion();
  const [mounted, setMounted] = useState({ skeleton: loading, content: !loading });
  const [skeletonOpacity] = useState(() => new Animated.Value(loading ? 1 : 0));
  const [contentOpacity] = useState(() => new Animated.Value(loading ? 0 : 1));
  const previousLoading = useRef(loading);
  const screenActive = useContext(ScreenActiveContext);
  const skeletonToken = useRef<symbol | null>(null);

  // Gate do tutorial: só o skeleton da tela ativa/topo bloqueia o passo.
  useEffect(() => {
    if (!mounted.skeleton || !screenActive) {
      return;
    }
    if (!skeletonToken.current) {
      skeletonToken.current = Symbol('tutorial-skeleton');
    }
    return registerTutorialSkeleton(skeletonToken.current);
  }, [mounted.skeleton, screenActive]);

  useEffect(() => {
    const wasLoading = previousLoading.current;
    previousLoading.current = loading;
    if (loading === wasLoading) {
      return;
    }
    if (loading) {
      skeletonOpacity.stopAnimation();
      contentOpacity.stopAnimation();
      skeletonOpacity.setValue(1);
      contentOpacity.setValue(0);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMounted({ skeleton: true, content: false });
      return;
    }
    const plan = skeletonTransitionPlan(reduceMotion);
    if (!plan.animate) {
      skeletonOpacity.setValue(0);
      contentOpacity.setValue(1);
      setMounted({ skeleton: false, content: true });
      return;
    }
    contentOpacity.setValue(0);
    skeletonOpacity.setValue(1);
    setMounted((current) => ({ skeleton: current.skeleton, content: true }));
    const animation = Animated.parallel([
      Animated.timing(contentOpacity, {
        toValue: 1,
        duration: plan.durationMs,
        easing: easing.enter,
        useNativeDriver: true,
      }),
      Animated.timing(skeletonOpacity, {
        toValue: 0,
        duration: plan.durationMs,
        easing: easing.exit,
        useNativeDriver: true,
      }),
    ]);
    animation.start(({ finished }) => {
      if (finished) {
        setMounted((current) => ({ skeleton: false, content: current.content }));
      }
    });
    return () => animation.stop();
  }, [contentOpacity, loading, reduceMotion, skeletonOpacity]);

  return (
    <View style={[{ position: 'relative' }, style]}>
      {mounted.content ? (
        <Animated.View style={[{ gap, opacity: contentOpacity }, contentStyle]}>
          {children}
        </Animated.View>
      ) : null}
      {mounted.skeleton ? (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={
            mounted.content
              ? { position: 'absolute', left: 0, right: 0, top: 0, opacity: skeletonOpacity }
              : { opacity: skeletonOpacity }
          }
        >
          {skeleton}
        </Animated.View>
      ) : null}
    </View>
  );
}
