import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useTheme } from '../state/context';
import { dwell } from './motion';

/**
 * Loader discreto da Home enquanto o bootstrap hidrata.
 *
 * ActivityIndicator centralizado em uma área de altura estável (220 dp), na
 * cor de marca da paleta. O dwell curto (o mesmo do skeleton, 120 ms) evita
 * piscar quando a carga termina quase imediatamente; a saída para o conteúdo
 * real continua sendo o crossfade do `SkeletonSwap`.
 */
export function HomeLoadingSpinner() {
  const { palette } = useTheme();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), dwell.skeleton);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Carregando sua próxima partida."
      style={{
        minHeight: 220,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {visible ? <ActivityIndicator size="small" color={palette.limeDeep} /> : null}
    </View>
  );
}
