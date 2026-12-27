import { useState } from 'react';
import { View } from 'react-native';

import { useTheme } from '../state/context';
import { DEFAULT_LOBBY_FILTERS, type LobbyFilters } from '../state/lobbies';
import { Appear } from '../ui/Appear';
import { Seg, SegBtn } from '../ui/kit';
import { NotificationBell } from '../ui/NotificationBell';
import { space } from '../ui/theme';
import { TutorialAnchor } from '../ui/tutorialAnchors';
import { LobbiesScreen } from './lobbies';
import { Network } from './stats';
import type { ScreenDef } from './types';
import { Venues } from './venues';

type ExploreSegment = 'quadras' | 'lobbies' | 'rede';

/**
 * Explorar (PR 6): uma aba com os segmentos que antes viviam espalhados.
 *
 * As telas de Quadras, Lobbies e Rede são reaproveitadas como estão — cada uma
 * mantém seu próprio carregamento e filtros. O segmento só escolhe qual delas
 * fica visível, sem rota própria para o histórico; a primeira visita monta a
 * tela e ela permanece montada (oculta) para preservar busca, filtros, rolagem
 * e dados. A troca usa o fade/slide curto do app (sem teleporte).
 */
function Explore() {
  const { palette } = useTheme();
  const [segment, setSegment] = useState<ExploreSegment>('lobbies');
  const [venuesMounted, setVenuesMounted] = useState(false);
  const [networkMounted, setNetworkMounted] = useState(false);
  const [lobbyFilters, setLobbyFilters] = useState<LobbyFilters>(DEFAULT_LOBBY_FILTERS);
  const [lobbyFiltersExpanded, setLobbyFiltersExpanded] = useState(false);

  const openVenues = () => {
    setVenuesMounted(true);
    setSegment('quadras');
  };

  const openNetwork = () => {
    setNetworkMounted(true);
    setSegment('rede');
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <TutorialAnchor id="explore-segments">
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingHorizontal: space.screenX,
            paddingTop: 8,
          }}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Seg>
              <SegBtn on={segment === 'lobbies'} onPress={() => setSegment('lobbies')}>
                Lobbies
              </SegBtn>
              <SegBtn on={segment === 'quadras'} onPress={openVenues}>
                Quadras
              </SegBtn>
              <SegBtn on={segment === 'rede'} onPress={openNetwork}>
                Rede
              </SegBtn>
            </Seg>
          </View>
          <NotificationBell />
        </View>
      </TutorialAnchor>
      <View
        style={{ flex: 1, display: segment === 'lobbies' ? 'flex' : 'none' }}
        accessibilityElementsHidden={segment !== 'lobbies'}
        importantForAccessibility={segment === 'lobbies' ? 'auto' : 'no-hide-descendants'}
      >
        <Appear trigger={segment === 'lobbies' ? 'lobbies' : null} style={{ flex: 1 }}>
          <LobbiesScreen
            filters={lobbyFilters}
            onFiltersChange={setLobbyFilters}
            filtersExpanded={lobbyFiltersExpanded}
            onFiltersExpandedChange={setLobbyFiltersExpanded}
          />
        </Appear>
      </View>
      {venuesMounted ? (
        <View
          style={{ flex: 1, display: segment === 'quadras' ? 'flex' : 'none' }}
          accessibilityElementsHidden={segment !== 'quadras'}
          importantForAccessibility={segment === 'quadras' ? 'auto' : 'no-hide-descendants'}
        >
          <Appear trigger={segment === 'quadras' ? 'quadras' : null} style={{ flex: 1 }}>
            <Venues onOpenNetwork={openNetwork} />
          </Appear>
        </View>
      ) : null}
      {networkMounted ? (
        <View
          style={{ flex: 1, display: segment === 'rede' ? 'flex' : 'none' }}
          accessibilityElementsHidden={segment !== 'rede'}
          importantForAccessibility={segment === 'rede' ? 'auto' : 'no-hide-descendants'}
        >
          <Appear trigger={segment === 'rede' ? 'rede' : null} style={{ flex: 1 }}>
            <Network />
          </Appear>
        </View>
      ) : null}
    </View>
  );
}

export const exploreScreens: ScreenDef[] = [
  { id: 'explore', tab: 'explorar', render: () => <Explore /> },
];
