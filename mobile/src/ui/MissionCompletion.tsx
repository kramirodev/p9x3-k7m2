import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, View } from 'react-native';

import { useTheme } from '../state/context';
import { missionCeremonyAnnouncement } from '../state/progression';
import { duration, easing, useReducedMotion } from './motion';

export type MissionCompletion = {
  /** 0..1 animado por `scaleX` (transform apenas; sem layout por frame). */
  fill: Animated.Value;
  /** XP exibido: conta de 0 até `xp` durante o evento; parado no final. */
  displayedXp: number;
  /** Este é o evento em animação agora. */
  active: boolean;
};

/**
 * Feedback de missão concluída dentro da própria área da missão.
 *
 * - Sem evento (`eventId` nulo): barra no ratio real do servidor e XP final.
 * - Com evento: a barra enche por `scaleX` (0 → 1) junto com o número de XP
 *   subindo de 0 até `xp`, em `duration.slow`; ao terminar chama `onDone` e a
 *   fila avança para a próxima missão concluída.
 * - Reduced motion: barra e número já no estado final, sem contagem.
 * - O valor final é sempre o `xp_reward` confirmado pelo servidor; o app não
 *   soma XP localmente.
 */
export function useMissionCompletion({
  eventId,
  code,
  xp,
  ratio,
  onDone,
}: {
  eventId: number | null;
  code: string;
  xp: number;
  /** Razão real vinda do servidor (progress/target), usada sem evento. */
  ratio: number;
  onDone: () => void;
}): MissionCompletion {
  const reduceMotion = useReducedMotion();
  const target = Number.isFinite(xp) ? Math.max(0, Math.round(xp)) : 0;
  const restRatio = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  const [fill] = useState(() => new Animated.Value(eventId == null ? restRatio : 0));
  const [count, setCount] = useState<{ eventId: number; xp: number } | null>(null);
  const doneRef = useRef(onDone);
  const active = eventId != null;
  // O contador só usa o valor do evento atual; evento novo começa em 0 sem
  // precisar de setState síncrono no efeito. Sem evento/reduced motion, o
  // valor final confirmado pelo servidor aparece direto.
  const displayedXp =
    active && !reduceMotion ? (count?.eventId === eventId ? count.xp : 0) : target;

  useEffect(() => {
    doneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    fill.stopAnimation();
    if (eventId == null) {
      fill.setValue(restRatio);
      return;
    }
    AccessibilityInfo.announceForAccessibility(missionCeremonyAnnouncement(code, target));
    if (reduceMotion) {
      fill.setValue(1);
      doneRef.current();
      return;
    }
    let listening = true;
    const listener = fill.addListener(({ value }) => {
      const clamped = Math.max(0, Math.min(1, value));
      setCount({ eventId, xp: Math.round(clamped * target) });
    });
    fill.setValue(0);
    const animation = Animated.timing(fill, {
      toValue: 1,
      duration: duration.slow,
      easing: easing.enter,
      // O número de XP reage a cada quadro; a barra continua só com transform
      // (`scaleX`), sem layout por frame.
      useNativeDriver: false,
    });
    animation.start(({ finished }) => {
      if (listening) {
        listening = false;
        fill.removeListener(listener);
      }
      if (!finished) {
        return;
      }
      setCount({ eventId, xp: target });
      doneRef.current();
    });
    return () => {
      if (listening) {
        listening = false;
        fill.removeListener(listener);
      }
      animation.stop();
    };
  }, [code, eventId, fill, reduceMotion, restRatio, target]);

  return { fill, displayedXp, active };
}

/** Trilho + preenchimento por `scaleX` a partir da esquerda. */
export function MissionFillBar({
  value,
  height = 8,
  trackColor,
}: {
  value: Animated.Value;
  height?: number;
  trackColor?: string;
}) {
  const { palette } = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        height,
        borderRadius: 999,
        backgroundColor: trackColor ?? palette.progressTrack,
        overflow: 'hidden',
      }}
    >
      <Animated.View
        style={{
          height: '100%',
          width: '100%',
          borderRadius: 999,
          backgroundColor: palette.lime,
          transformOrigin: 'left center',
          transform: [{ scaleX: value }],
        }}
      />
    </View>
  );
}
