import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Pressable, View } from 'react-native';

import { useApp } from '../state/app';
import { useTheme } from '../state/context';
import { TICKET_ANIMATION_MS } from '../state/ceremonies';
import { useAnimatedCount } from './ceremonyKit';
import { Icon } from './icons';
import { easing, useReducedMotion } from './motion';
import { Text } from './text';
import { displayFamily } from './theme';

/**
 * Cena 6 — gasto/ganho de ingresso.
 *
 * Não é cerimônia de tela cheia nem cria overlay: anima somente o ícone do
 * ingresso e o saldo ao lado, no lugar onde eles já aparecem (pílula do
 * cabeçalho da Home e linha de saldo da Carteira). O movimento só dispara com
 * o saldo novo confirmado pelo servidor e diferente do anterior; tocar no
 * bloco durante a animação pula para o saldo final. Reduced motion mostra o
 * valor novo direto, sem contagem nem delta.
 */
export function TicketBalance({
  balance,
  active,
  variant = 'row',
  onPressIdle,
}: {
  balance: number | null;
  /** Só a tela realmente visível consome o evento e anima. */
  active: boolean;
  variant?: 'pill' | 'row';
  onPressIdle?: () => void;
}) {
  const { palette } = useTheme();
  const { ticketEvent, dismissTicketEvent } = useApp();
  const reduceMotion = useReducedMotion();
  const matching =
    active && ticketEvent != null && balance != null && ticketEvent.movement.to === balance
      ? ticketEvent
      : null;
  const animating = matching != null && !reduceMotion;
  const [progress] = useState(() => new Animated.Value(0));
  const matchingId = matching?.id ?? null;
  const dismissRef = useRef(dismissTicketEvent);
  useEffect(() => {
    dismissRef.current = dismissTicketEvent;
  }, [dismissTicketEvent]);

  const onCountDone = useCallback(() => {
    if (matchingId != null) {
      dismissRef.current(matchingId);
    }
  }, [matchingId]);

  const displayed = useAnimatedCount({
    from: matching?.movement.from ?? balance ?? 0,
    to: balance ?? 0,
    active: animating,
    durationMs: TICKET_ANIMATION_MS,
    onDone: onCountDone,
  });

  // Reduced motion: valor novo direto, sem contagem; consome o evento quando o
  // saldo exibido já é o confirmado. Evento sem correspondência transitória
  // (cache antigo antes da revalidação) espera o saldo novo; se ficar velho
  // sem casar, é descartado para nunca animar dado fora de contexto.
  useEffect(() => {
    if (!active || !ticketEvent) {
      return;
    }
    if (!matching) {
      const age = Date.now() - ticketEvent.createdAt;
      const remaining = Math.max(0, 120_000 - age);
      const timer = setTimeout(() => dismissRef.current(ticketEvent.id), remaining);
      return () => clearTimeout(timer);
    }
    if (reduceMotion) {
      const timer = setTimeout(() => dismissRef.current(ticketEvent.id), 0);
      return () => clearTimeout(timer);
    }
    return;
  }, [active, matching, reduceMotion, ticketEvent]);

  useEffect(() => {
    progress.stopAnimation();
    if (!animating || !matching) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const run = Animated.timing(progress, {
      toValue: 1,
      duration: TICKET_ANIMATION_MS,
      easing: easing.enter,
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [animating, matching, progress]);

  const skip = () => {
    if (matching && animating) {
      dismissTicketEvent(matching.id);
      return;
    }
    onPressIdle?.();
  };

  const deltaText = matching?.movement.label ?? '';
  const deltaColor = matching?.movement.direction === 'gain' ? palette.limeDeep : palette.muted;
  const deltaOpacity = animating
    ? progress.interpolate({ inputRange: [0, 0.25, 0.85, 1], outputRange: [0, 1, 1, 0.9] })
    : 0;
  // Gasto: delta sobe e para; ganho: delta desce e para.
  const deltaY = animating
    ? progress.interpolate({
        inputRange: [0, 1],
        outputRange: [matching?.movement.direction === 'spend' ? 10 : -10, 0],
      })
    : 0;

  const label = balance == null ? 'Carteira' : `${balance} ingressos`;

  if (variant === 'pill') {
    return (
      <Pressable
        onPress={skip}
        accessibilityRole="button"
        accessibilityLabel={
          animating && matching
            ? `${label}. ${matching.movement.label}. Toque para atualizar.`
            : label
        }
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: 999,
          backgroundColor: palette.surface2,
          opacity: pressed ? 0.85 : 1,
          position: 'relative',
          zIndex: 2,
        })}
      >
        <Icon name="wallet" size={14} color={palette.limeDeep} />
        <Text
          style={{
            fontSize: 12,
            lineHeight: 14,
            fontWeight: '800',
            color: palette.ink,
            fontVariant: ['tabular-nums'],
          }}
        >
          {balance == null ? 'Carteira' : `${displayed} ingressos`}
        </Text>
        {animating ? (
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: '100%',
              marginLeft: 4,
              opacity: deltaOpacity,
              transform: [{ translateY: deltaY }],
              zIndex: 10,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: 11,
                lineHeight: 14,
                fontWeight: '800',
                color: deltaColor,
                fontVariant: ['tabular-nums'],
              }}
            >
              {deltaText}
            </Text>
          </Animated.View>
        ) : null}
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={skip}
      disabled={!animating && !onPressIdle}
      accessibilityRole={animating || onPressIdle ? 'button' : undefined}
      accessibilityLabel={animating && matching ? `${label}. ${matching.movement.label}.` : label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minHeight: 32,
        alignSelf: 'flex-start',
        position: 'relative',
      }}
    >
      <Icon name="wallet" size={16} color={palette.limeDeep} />
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}>
        <Text
          style={{
            fontFamily: displayFamily,
            fontSize: 24,
            lineHeight: 26,
            color: palette.ink,
            fontVariant: ['tabular-nums'],
            includeFontPadding: false,
          }}
        >
          {balance == null ? '—' : displayed}
        </Text>
        <Text style={{ fontSize: 12, lineHeight: 16, fontWeight: '700', color: palette.muted }}>
          {balance == null ? 'saldo indisponível' : 'ingressos'}
        </Text>
      </View>
      {animating ? (
        <Animated.View
          pointerEvents="none"
          style={{
            marginLeft: 4,
            opacity: deltaOpacity,
            transform: [{ translateY: deltaY }],
          }}
        >
          <Text
            numberOfLines={1}
            style={{
              fontSize: 12,
              lineHeight: 16,
              fontWeight: '800',
              color: deltaColor,
              fontVariant: ['tabular-nums'],
            }}
          >
            {deltaText}
          </Text>
        </Animated.View>
      ) : null}
    </Pressable>
  );
}
