import { useEffect, useRef, useState } from 'react';
import { Animated, Image, useWindowDimensions, View } from 'react-native';

import { ELO_LADDER_TOP_DOWN, eloLadderMove, type EloBlock } from '../state/ceremonies';
import { ELO_LABEL } from '../state/elo';
import {
  CEREMONY_MUTED,
  CEREMONY_PAPER,
  CEREMONY_RED_STRONG,
  ceremonyDisplay,
} from './ceremonyKit';
import { easing } from './motion';
import { Text } from './text';
import { ELO_ART } from './tierArt';

/**
 * Escada de divisões parada (cena 1 — bloco de elo — e cena 2).
 *
 * As linhas ficam fixas no palco; só a câmera se move (um `translateY` no
 * palco inteiro) e, ao chegar, apenas a linha em foco cresce/fica nítida
 * enquanto as outras ficam menores e mais apagadas. Nenhum outro elemento se
 * desloca e tudo usa `transform`/`opacity` no driver nativo.
 */
export function EloLadderView({
  block,
  cameraMs,
  focusMs,
  showUpLine,
  startAtFinal,
  onFinished,
}: {
  block: EloBlock;
  cameraMs: number;
  focusMs: number;
  showUpLine: boolean;
  startAtFinal: boolean;
  onFinished?: () => void;
}) {
  const { height } = useWindowDimensions();
  const compact = height < 700;
  const rowHeight = compact ? 100 : 114;
  const emblemSize = compact ? 56 : 66;
  const viewportHeight = Math.max(300, Math.min(520, Math.round(height * (compact ? 0.6 : 0.58))));
  const move = eloLadderMove(block.fromKey, block.toKey);
  const centreOffset = (index: number) => viewportHeight / 2 - (index * rowHeight + rowHeight / 2);
  const fromY = centreOffset(move.startIndex);
  const toY = centreOffset(move.endIndex);
  const [camera] = useState(() => new Animated.Value(startAtFinal ? 1 : 0));
  const [focus] = useState(() => new Animated.Value(startAtFinal ? 1 : 0));
  const [line] = useState(() => new Animated.Value(startAtFinal && showUpLine ? 1 : 0));
  const finishedRef = useRef(onFinished);

  useEffect(() => {
    finishedRef.current = onFinished;
  }, [onFinished]);

  useEffect(() => {
    camera.stopAnimation();
    focus.stopAnimation();
    line.stopAnimation();
    if (startAtFinal) {
      camera.setValue(1);
      focus.setValue(1);
      line.setValue(showUpLine ? 1 : 0);
      return;
    }
    camera.setValue(0);
    focus.setValue(0);
    line.setValue(0);
    const steps: Animated.CompositeAnimation[] = [
      Animated.timing(camera, {
        toValue: 1,
        duration: Math.max(0, cameraMs),
        easing: easing.standard,
        useNativeDriver: true,
      }),
    ];
    const focusParts: Animated.CompositeAnimation[] = [
      Animated.timing(focus, {
        toValue: 1,
        duration: Math.max(0, focusMs),
        easing: easing.enter,
        useNativeDriver: true,
      }),
    ];
    if (showUpLine) {
      focusParts.push(
        Animated.timing(line, {
          toValue: 1,
          duration: Math.max(0, focusMs),
          easing: easing.enter,
          useNativeDriver: true,
        }),
      );
    }
    steps.push(Animated.parallel(focusParts));
    const run = Animated.sequence(steps);
    run.start(({ finished }) => {
      if (finished) {
        finishedRef.current?.();
      }
    });
    return () => {
      run.stop();
    };
  }, [camera, cameraMs, focus, focusMs, line, showUpLine, startAtFinal]);

  const translateY = camera.interpolate({
    inputRange: [0, 1],
    outputRange: [fromY, toY],
    extrapolate: 'clamp',
  });

  return (
    <View
      accessible
      style={{ flex: 1, overflow: 'hidden' }}
      accessibilityLabel={`Escada de divisões. Nova divisão: ${block.label}. ${block.op} OP.`}
    >
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          height: rowHeight * ELO_LADDER_TOP_DOWN.length,
          transform: [{ translateY }],
        }}
      >
        {ELO_LADDER_TOP_DOWN.map((key) => {
          const isFocus = key === block.toKey;
          const rowScale = focus.interpolate({
            inputRange: [0, 1],
            outputRange: isFocus ? [1, 1.07] : [1, 0.76],
          });
          const rowOpacity = focus.interpolate({
            inputRange: [0, 1],
            outputRange: isFocus ? [1, 1] : [1, 0.32],
          });
          const focusDetails = focus.interpolate({
            inputRange: [0, 0.35, 1],
            outputRange: [0, 0, 1],
            extrapolate: 'clamp',
          });
          return (
            <View
              key={key}
              style={{
                height: rowHeight,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Animated.View
                style={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                  opacity: rowOpacity,
                  transform: [{ scale: rowScale }],
                }}
              >
                <Image
                  source={ELO_ART[key]}
                  style={{ width: emblemSize, height: emblemSize }}
                  resizeMode="contain"
                  accessibilityIgnoresInvertColors
                />
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.1}
                  style={[
                    ceremonyDisplay,
                    {
                      fontSize: compact ? 18 : 20,
                      lineHeight: compact ? 20 : 22,
                      letterSpacing: -0.3,
                      textTransform: 'uppercase',
                      color: isFocus ? CEREMONY_PAPER : CEREMONY_MUTED,
                    },
                  ]}
                >
                  {ELO_LABEL[key]}
                </Text>
                {isFocus ? (
                  <Animated.View style={{ opacity: focusDetails }}>
                    <Text
                      maxFontSizeMultiplier={1.2}
                      style={{
                        fontSize: 12,
                        lineHeight: 15,
                        fontWeight: '800',
                        letterSpacing: 1.1,
                        color: CEREMONY_PAPER,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {`${block.op} OP`}
                    </Text>
                  </Animated.View>
                ) : null}
              </Animated.View>
            </View>
          );
        })}
      </Animated.View>

      {showUpLine ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: -20,
            right: -20,
            top: viewportHeight / 2 + rowHeight * 0.49,
            height: 3,
            backgroundColor: CEREMONY_RED_STRONG,
            transformOrigin: 'left center',
            transform: [{ scaleX: line }],
          }}
        />
      ) : null}
    </View>
  );
}
