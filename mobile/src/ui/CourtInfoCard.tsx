import { Image, Linking, ScrollView, View } from 'react-native';

import { apiAssetUrl } from '../api/client';
import type { ChosenCourtView } from '../api/types';
import { useNav, useTheme } from '../state/context';
import {
  COURT_MAP_BUTTON_LABEL,
  courtAddressText,
  courtDisplay,
  courtScheduleText,
} from './courtInfo';
import { Badge, Btn, Card, Kv, Row, Txt } from './kit';

/**
 * Cartão da quadra escolhida pelo matchmaking (Q-155).
 *
 * Mostra nome/espaço, endereço completo, fotos (se houver), data/horário no
 * fuso da quadra, custo/situação e "Abrir no mapa" (coordenadas ou endereço).
 * Devolve `null` quando a partida/lobby ainda não tem quadra escolhida, para o
 * chamador manter o texto antigo sem quebrar.
 */
export function CourtInfoCard({
  court,
  startsAt,
  endsAt,
  token,
}: {
  court: ChosenCourtView | null | undefined;
  startsAt?: string | null;
  endsAt?: string | null;
  token?: string | null;
}) {
  const nav = useNav();
  const { palette } = useTheme();
  const display = courtDisplay(court);
  if (!court || !display) {
    return null;
  }
  const spaceName = court.space_name.trim();
  const title = court.venue_name.trim() || spaceName || 'Quadra';
  const showSpace = spaceName.length > 0 && spaceName !== title;
  const schedule = courtScheduleText(court, startsAt, endsAt);
  const address = courtAddressText(court);
  const photos = court.photos ?? [];

  const openMap = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      nav.toast('Não foi possível abrir o mapa.');
    }
  };

  return (
    <Card style={{ gap: 12 }}>
      <Row between top gap={10}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Txt variant="label">Quadra escolhida</Txt>
          <Txt variant="h3">{title}</Txt>
          {showSpace ? <Txt variant="tiny">{spaceName}</Txt> : null}
        </View>
        <Badge tone={court.is_public ? 'green' : 'orange'}>
          {court.is_public ? 'PÚBLICA' : 'PRIVADA'}
        </Badge>
      </Row>

      {photos.length ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityLabel={`Fotos de ${title}`}
          contentContainerStyle={{ gap: 10, paddingRight: 4 }}
        >
          {photos.map((photo, index) => (
            <Image
              key={photo.id}
              source={{
                uri: apiAssetUrl(photo.content_url),
                ...(token ? { headers: { Authorization: `Bearer ${token}` } } : null),
              }}
              style={{
                width: 220,
                height: 132,
                borderRadius: 14,
                backgroundColor: palette.surface2,
              }}
              resizeMode="cover"
              accessibilityRole="image"
              accessibilityLabel={photo.caption?.trim() || `Foto ${index + 1} de ${title}`}
            />
          ))}
        </ScrollView>
      ) : null}

      <View style={{ gap: 2 }}>
        <Txt variant="label">Endereço</Txt>
        <Txt variant="sub">{address || 'Endereço não informado pela quadra.'}</Txt>
      </View>

      {schedule ? <Kv label="Data e horário" value={schedule} /> : null}
      <Kv label="Custo" value={display.cost} />

      {display.mapUrl ? (
        <Btn tone="ghost" icon="pin" onPress={() => void openMap(display.mapUrl!)}>
          {COURT_MAP_BUTTON_LABEL}
        </Btn>
      ) : null}
    </Card>
  );
}
