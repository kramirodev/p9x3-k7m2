import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import * as Location from 'expo-location';

import { api, apiAssetUrl, ApiError } from '../api/client';
import type {
  BookableVenue,
  BookableVenueDetail,
  BookableVenueFormat,
  BookableVenueSpace,
  Booking,
  BookingPayment as BookingPaymentData,
  MatchSummary,
  ResultReports,
  ResultView,
  Substitute,
  VenueAvailability,
  VenueAvailabilitySlot,
} from '../api/types';
import { useApp } from '../state/app';
import { betaMoneyBlocked } from '../state/betaMoney';
import { lobbyIdFromQueue } from '../state/queueState';
import { CASUAL_NO_OP_NOTICE } from '../state/ceremonies';
import { eloFromProgress } from '../state/elo';
import { honorRecordFor, honorWindowStatus } from '../state/honor';
import {
  canConfirmCaptainNow,
  canContestResult,
  isResultOutcome,
  matchStateLabel,
  resultOutcomeAt,
  resultOutcomeIndex,
  resultOutcomeLabel,
  resultRoundLabel,
  resultStateLabel,
  resultStateTone,
  resultVoteOptionLabel,
  resultVoteRoute,
  resultVoteText,
  shouldConfirmCaptain,
} from '../state/results';
import { matchOriginDetailLabel, matchOriginLabel } from '../state/matchOrigin';
import {
  isMatchPresenceConfirmed,
  matchCheckInDeadline,
  matchCheckInState,
  matchPhase,
  participantPresence,
  participantPresenceLabel,
  type MatchPhase,
} from '../state/matchPresence';
import {
  MATCH_TABS,
  matchParticipantCountLabel,
  matchesForTab,
  type MatchTab,
} from '../state/matchList';
import { useClosedLobbyName } from '../state/useClosedLobbyName';
import { useNav, useTheme, type Params } from '../state/context';
import { useActiveInterval } from '../state/useActiveInterval';
import { useScreenFocus } from '../state/useScreenFocus';
import { IdentityBadge } from '../ui/IdentityBadge';
import { Appear } from '../ui/Appear';
import { MatchNotFound } from '../ui/MatchNotFound';
import { SkeletonSwap } from '../ui/SkeletonTransition';
import { CourtInfoCard } from '../ui/CourtInfoCard';
import { courtVenueLabel } from '../ui/courtInfo';
import { identityFromSeed } from '../ui/identity';
import { PaymentPix, paymentState } from '../ui/PaymentPix';
import { TicketBalance } from '../ui/TicketBalance';
import { useBetaMoneyGate } from '../ui/betaMoney';
import {
  Badge,
  Btn,
  BtnRow,
  Card,
  CardList,
  Check,
  Chip,
  ChipRow,
  EmptyState,
  IconBtn,
  InlineNotice,
  Input,
  Kv,
  ListRow,
  LoadingState,
  Notice,
  Page,
  Photo,
  PlayerRow,
  Progress,
  Row,
  StateScreen,
  Textarea,
  TextBtn,
  TimerCard,
  Txt,
} from '../ui/kit';
import {
  cents,
  dateOnly,
  shortDateTime,
  timeOnly,
  zonedShortDateTime,
  zonedDateOnly,
  zonedTimeOnly,
} from '../ui/datetime';
import {
  PriceBreakdown,
  TicketConversionTable,
  bookingPrice,
  participantPrice,
} from '../ui/PriceBreakdown';
import { formatFamily, referenceBreakdown, TICKET_REFERENCE_CENTS } from '../ui/tickets';
import { VenueFilterSheet } from '../ui/VenueFilterSheet';
import {
  allVenueWeekDays,
  groupVenueHours,
  normalizeVenueHours,
  VENUE_HOURS_LABEL,
  venueDayWindows,
  venueTodayHoursLabel,
  venueWindowsLabel,
  weekdayInTimeZone,
} from '../ui/venueHours';
import {
  availabilityDayLabel,
  availabilityDayWindows,
  availabilitySlotTimeRange,
  venueAddressLine,
  venueCardFormatNames,
  venueDetailFormatNames,
  venueIsPublic,
  venueMapUrl,
  venueOpenStatus,
  venuePriceLabel,
  venueTypeLabel,
} from '../ui/venueDiscovery';
import {
  DEFAULT_VENUE_FILTERS,
  filterChips,
  filtersEqual,
  formatOptionLabel,
  isDefaultFilters,
  venueFilterParams,
  type VenueFilters,
} from '../ui/venueFilters';
import { HonorScreen } from './honor';
import { Text } from '../ui/text';
import { Muted, Kicker, ScreenHero } from '../ui/editorial';
import { NotificationBell } from '../ui/NotificationBell';
import { displayFamily, space } from '../ui/theme';
import type { ScreenDef } from './types';

type ToastNav = {
  toast: (message: string) => void;
  go: (id: string, params?: Params) => void;
};

type TicketShortage = { needed?: number | null; available?: number | null };

function toastError(nav: ToastNav, error: unknown, shortage?: TicketShortage) {
  if (error instanceof ApiError) {
    if (error.code === 'insufficient_tickets') {
      nav.go('insufficient-tickets', {
        ...(shortage?.needed != null ? { needed: shortage.needed } : {}),
        ...(shortage?.available != null ? { available: shortage.available } : {}),
      });
      return;
    }
    const map: Record<string, string> = {
      payout_not_ready:
        'A quadra ainda não está habilitada para receber repasse. Escolha outra quadra.',
      space_unavailable: 'Esse horário acabou de ser ocupado. Escolha outro horário.',
      insufficient_lead_time:
        'Não há tempo hábil para confirmar esta reserva. Escolha um horário mais tarde.',
      tickets_not_configured: 'A quadra ainda não configurou ingressos para este formato.',
      band_missing: 'A quadra não definiu a faixa de preço para este horário.',
      booking_not_found: 'Reserva não encontrada.',
      forbidden: 'Você não participa deste lobby.',
      network_unavailable: 'Sem conexão. Tente novamente.',
      request_timeout: 'A conexão demorou demais. Tente novamente.',
      invalid_transition: 'Esta ação não é válida no estado atual da reserva.',
      cancellation_closed: 'O prazo de cancelamento desta reserva já passou.',
      presence_window_closed: 'A confirmação de presença está fora da janela.',
      check_in_closed: 'O prazo para confirmar presença já encerrou.',
      presence_closed: 'A presença desta reserva já foi encerrada.',
      coordinates_required: 'Ative a localização para confirmar presença.',
      booking_not_confirmed: 'A reserva precisa estar confirmada para registrar presença.',
      too_far: 'Você está longe demais da quadra para confirmar a presença.',
      low_accuracy: 'O GPS do aparelho não tem precisão suficiente. Tente novamente.',
      result_window_not_open: 'O prazo para relatar o resultado ainda não abriu.',
      result_window_closed: 'O prazo para relatar o resultado já encerrou.',
      round_not_open: 'Esta rodada de votação não está mais aberta.',
      ineligible_participant: 'Você não está elegível para votar neste resultado.',
      result_report_already_submitted: 'Você já enviou seu voto desta rodada.',
      draw_not_allowed: 'Este formato não permite empate.',
      not_captain: 'Somente o capitão da partida pode confirmar o resultado.',
      captain_confirmation_already_submitted: 'O capitão já confirmou este resultado nesta rodada.',
      dispute_not_found: 'Disputa não encontrada.',
      evidence_window_closed: 'A janela para enviar evidência nesta disputa já encerrou.',
      evidence_already_submitted: 'Você já enviou uma evidência nesta disputa.',
      evidence_empty: 'Escreva uma justificativa antes de enviar.',
      evidence_too_long: 'A justificativa passa do limite de 2.000 caracteres.',
    };
    if (map[error.code]) {
      nav.toast(map[error.code]);
      return;
    }
    if (error.status === 0) {
      nav.toast('Sem conexão. Tente novamente.');
      return;
    }
    nav.toast('Não foi possível concluir a ação.');
  } else {
    nav.toast('Não foi possível concluir a ação.');
  }
}

function VenueTypeBadge({ isPublic }: { isPublic: boolean }) {
  return <Badge tone={isPublic ? 'blue' : 'default'}>{venueTypeLabel(isPublic)}</Badge>;
}

function ticketCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'ingresso' : 'ingressos'}`;
}

function ticketsPerSeatLabel(tickets: number): string {
  return `${ticketCountLabel(tickets)}/vaga`;
}

function humanizeBand(code: string): string {
  return code.replaceAll('_', ' ');
}

function slotBandLabel(space: BookableVenueSpace, code: string | null): string | null {
  if (!code) {
    return null;
  }
  return (
    space.availability.find((item) => item.band?.code === code)?.band?.label ?? humanizeBand(code)
  );
}

function slotDetailLabel(
  space: BookableVenueSpace,
  format: BookableVenueFormat | undefined,
  slot: VenueAvailabilitySlot,
): string | null {
  const band = slotBandLabel(space, slot.band_code);
  const tickets = slot.band_code && format ? format.tickets_by_band[slot.band_code] : undefined;
  const parts = [band, tickets != null && tickets > 0 ? ticketsPerSeatLabel(tickets) : null].filter(
    (part): part is string => Boolean(part),
  );
  return parts.length > 0 ? parts.join(' · ') : null;
}

const VENUE_PAGE_SIZE = 20;

export function Venues({ onOpenNetwork }: { onOpenNetwork?: () => void } = {}) {
  const nav = useNav();
  const { palette } = useTheme();
  const { session, profile, catalog, loadCatalog } = useApp();
  const [data, setData] = useState<{
    key: string;
    venues: BookableVenue[];
    total: number;
    page: number;
  } | null>(null);
  const [error, setError] = useState<{ key: string; regionRequired: boolean } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [filters, setFilters] = useState<VenueFilters>(DEFAULT_VENUE_FILTERS);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [catalogSettled, setCatalogSettled] = useState(false);
  const [catalogTick, setCatalogTick] = useState(0);
  const requestSeq = useRef(0);
  const loadMoreLock = useRef(false);
  const city = profile?.region?.city ?? null;
  const regionDefined = profile?.region != null;
  const effectiveFilters = useMemo<VenueFilters>(
    () => (regionDefined ? filters : { ...filters, maxKm: null }),
    [filters, regionDefined],
  );
  const requestKey = [
    appliedQuery,
    effectiveFilters.coverage,
    effectiveFilters.maxKm ?? '',
    effectiveFilters.formatId ?? '',
    city ?? '',
    retryTick,
  ].join('|');

  useEffect(() => {
    const timer = setTimeout(() => setAppliedQuery(query.trim()), 350);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (catalog.length > 0) {
      return;
    }
    let active = true;
    loadCatalog()
      .then(() => {
        if (active) {
          setCatalogFailed(false);
          setCatalogSettled(true);
        }
      })
      .catch(() => {
        if (active) {
          setCatalogFailed(true);
          setCatalogSettled(true);
        }
      });
    return () => {
      active = false;
    };
  }, [catalog.length, loadCatalog, catalogTick]);

  useEffect(() => {
    let active = true;
    const seq = ++requestSeq.current;
    const token = session?.accessToken ?? '';
    const params = venueFilterParams(effectiveFilters);
    const run = async () => {
      try {
        // Busca no servidor: `q` entra na consulta antes da paginação; os dados
        // anteriores ficam visíveis até a resposta para a lista não piscar.
        const result = await api.discovery.bookableVenues(token, {
          page: 1,
          pageSize: VENUE_PAGE_SIZE,
          city,
          q: appliedQuery || undefined,
          ...params,
        });
        if (!active || seq !== requestSeq.current) {
          return;
        }
        setData({
          key: requestKey,
          venues: result.venues,
          total: result.total,
          page: result.page,
        });
        setError(null);
      } catch (cause) {
        if (!active || seq !== requestSeq.current) {
          return;
        }
        setError({
          key: requestKey,
          regionRequired: cause instanceof ApiError && cause.code === 'region_required',
        });
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [appliedQuery, city, effectiveFilters, requestKey, session?.accessToken]);

  const ready = data?.key === requestKey;
  const failed = error?.key === requestKey;
  const loading = data === null && !failed;
  const pending = data !== null && !ready && !failed;
  const venues = useMemo(() => data?.venues ?? [], [data]);
  const total = data?.total ?? 0;
  const page = data?.page ?? 1;
  const chips = useMemo(
    () =>
      filterChips(effectiveFilters, (formatId) => {
        const fromCatalog = formatOptionLabel(catalog, formatId);
        if (fromCatalog !== 'Esporte') {
          return fromCatalog;
        }
        const fromCard = venues
          .flatMap((venue) => venue.sports ?? [])
          .find((sport) => sport.format_id === formatId);
        return fromCard?.name ?? 'Esporte';
      }),
    [effectiveFilters, catalog, venues],
  );
  const hasRecorte = appliedQuery !== '' || !isDefaultFilters(effectiveFilters);
  const activeFilterCount = chips.length;

  const retry = () => setRetryTick((current) => current + 1);

  const retryCatalog = () => {
    setCatalogFailed(false);
    setCatalogSettled(false);
    setCatalogTick((current) => current + 1);
  };

  const removeFilter = (key: 'format' | 'coverage' | 'distance') => {
    setFilters((current) => ({
      ...current,
      ...(key === 'format' ? { formatId: null } : {}),
      ...(key === 'coverage' ? { coverage: 'any' as const } : {}),
      ...(key === 'distance' ? { maxKm: null } : {}),
    }));
  };

  const clearAll = () => {
    setFilters(DEFAULT_VENUE_FILTERS);
    setQuery('');
    setAppliedQuery('');
  };

  const loadMore = async () => {
    if (!session || loadMoreLock.current || !ready || loadingMore) {
      return;
    }
    loadMoreLock.current = true;
    setLoadingMore(true);
    const seq = requestSeq.current;
    try {
      const result = await api.discovery.bookableVenues(session.accessToken, {
        page: page + 1,
        pageSize: VENUE_PAGE_SIZE,
        city,
        q: appliedQuery || undefined,
        ...venueFilterParams(effectiveFilters),
      });
      if (seq !== requestSeq.current) {
        return;
      }
      setData((current) =>
        current && current.key === requestKey
          ? {
              ...current,
              venues: [...current.venues, ...result.venues],
              total: result.total,
              page: result.page,
            }
          : current,
      );
    } catch {
      nav.toast('Não foi possível carregar mais quadras.');
    } finally {
      loadMoreLock.current = false;
      setLoadingMore(false);
    }
  };

  return (
    <Page brandHeader>
      <Row>
        <Input
          value={query}
          onChangeText={setQuery}
          placeholder="Buscar quadra ou bairro"
          maxLength={120}
          style={{ flex: 1 }}
        />
        <TextBtn
          onPress={() => setSheetOpen(true)}
          accessibilityLabel={`Filtrar quadras${activeFilterCount ? `, ${activeFilterCount} filtros ativos` : ''}`}
        >
          {activeFilterCount ? `Filtrar (${activeFilterCount})` : 'Filtrar'}
        </TextBtn>
      </Row>
      {chips.length || hasRecorte ? (
        <ChipRow>
          {chips.map((chip) => (
            <Chip
              key={chip.key}
              on
              onPress={() => removeFilter(chip.key)}
              accessibilityLabel={`Remover filtro ${chip.label}`}
            >
              {chip.label}
            </Chip>
          ))}
          {hasRecorte ? (
            <Chip onPress={clearAll} accessibilityLabel="Limpar filtros e busca">
              Limpar tudo
            </Chip>
          ) : null}
        </ChipRow>
      ) : null}
      {hasRecorte && !failed ? (
        <Txt variant="tiny">
          {pending ? 'Buscando quadras…' : `${total} ${total === 1 ? 'quadra' : 'quadras'}`}
        </Txt>
      ) : null}
      <SkeletonSwap
        loading={loading}
        skeleton={<LoadingState label="Buscando quadras na sua região." variant="venue" />}
      >
        {failed ? (
          error?.regionRequired ? (
            <EmptyState
              title="Defina sua região"
              text="A distância é medida a partir da sua região salva."
              actions={
                <>
                  <Btn tone="primary" go="region">
                    Definir região
                  </Btn>
                  <Btn tone="ghost" onPress={() => removeFilter('distance')}>
                    Remover distância
                  </Btn>
                </>
              }
            />
          ) : (
            <StateScreen
              icon="wifi-off"
              title="Não foi possível carregar as quadras"
              text="Verifique a conexão e tente novamente. Seus filtros continuam salvos."
              actions={
                <Btn tone="primary" onPress={retry}>
                  Tentar novamente
                </Btn>
              }
            />
          )
        ) : venues.length ? (
          venues.map((venue) => {
            const isPublic = venueIsPublic(venue);
            const status = venueOpenStatus(venue, venue.timezone);
            const price = venuePriceLabel(venue);
            const formats = venueCardFormatNames(venue);
            const address = venueAddressLine(venue);
            const todayHours = venue.hours?.length
              ? venueTodayHoursLabel(venue.hours, venue.timezone)
              : null;
            return (
              <Card
                key={venue.id}
                padding={0}
                style={{ overflow: 'hidden' }}
                onPress={() =>
                  nav.go('venue-detail', {
                    venueId: venue.id,
                    venueName: venue.name,
                    venueCity: venue.city ?? '',
                    covered: venue.covered,
                  })
                }
              >
                {venue.photo_url && session ? (
                  <Image
                    source={{
                      uri: apiAssetUrl(venue.photo_url),
                      headers: { Authorization: `Bearer ${session.accessToken}` },
                    }}
                    style={{ width: '100%', height: 146 }}
                    resizeMode="cover"
                  />
                ) : (
                  <Photo tone={venue.covered ? 'green' : 'orange'} />
                )}
                <View style={{ padding: 14 }}>
                  <Row between style={{ alignItems: 'flex-start' }}>
                    <Txt variant="h3" numberOfLines={2} style={{ flex: 1, flexShrink: 1 }}>
                      {venue.name}
                    </Txt>
                    <VenueTypeBadge isPublic={isPublic} />
                  </Row>
                  {status ? (
                    <Text
                      style={{
                        fontSize: 12.5,
                        lineHeight: 17,
                        fontWeight: '700',
                        color: venue.open_now ? palette.success : palette.muted,
                        marginTop: 4,
                      }}
                    >
                      {status}
                    </Text>
                  ) : null}
                  {address ? (
                    <Txt variant="tiny" numberOfLines={2} style={{ marginTop: 3 }}>
                      {address}
                    </Txt>
                  ) : null}
                  {formats.length ? (
                    <Txt variant="tiny" numberOfLines={1} style={{ marginTop: 2 }}>
                      {formats.join(' · ')}
                    </Txt>
                  ) : null}
                  {todayHours ? (
                    <Txt variant="tiny" numberOfLines={1} style={{ marginTop: 2 }}>
                      {todayHours}
                    </Txt>
                  ) : null}
                  <Row between style={{ marginTop: 10 }}>
                    <Txt variant="tiny">
                      {venue.spaces_count} {venue.spaces_count === 1 ? 'espaço' : 'espaços'}
                      {venue.distance_km != null ? ` · ${venue.distance_km.toFixed(1)} km` : ''}
                    </Txt>
                    {price ? (
                      <Txt
                        variant="tiny"
                        weight="800"
                        align="right"
                        style={{ flexShrink: 1, maxWidth: '55%' }}
                      >
                        {price}
                      </Txt>
                    ) : null}
                  </Row>
                </View>
              </Card>
            );
          })
        ) : hasRecorte ? (
          <EmptyState
            title="Nenhuma quadra com esses filtros"
            text="Ajuste a busca, o esporte, a cobertura ou a distância para ver mais quadras."
            actions={
              <Btn tone="primary" onPress={clearAll}>
                Limpar tudo
              </Btn>
            }
          />
        ) : (
          <EmptyState
            title="Nenhuma quadra encontrada"
            text={
              profile?.region
                ? 'Ainda não há quadras cadastradas nesta região. Tente outra cidade ou volte mais tarde.'
                : 'Defina sua região para descobrir quadras perto de você.'
            }
            actions={
              profile?.region ? undefined : (
                <Btn tone="primary" go="region">
                  Definir região
                </Btn>
              )
            }
          />
        )}
      </SkeletonSwap>
      {!loading && !failed && ready && venues.length < total ? (
        <Btn tone="ghost" onPress={loadMore} disabled={loadingMore}>
          {loadingMore ? 'Carregando…' : 'Carregar mais'}
        </Btn>
      ) : null}
      <Btn tone="ghost" icon="globe" onPress={() => onOpenNetwork?.()}>
        Ver rede de quadras
      </Btn>
      <Notice icon="image">Fotos revisadas, sem pessoas.</Notice>
      <VenueFilterSheet
        visible={sheetOpen}
        filters={effectiveFilters}
        catalog={catalog}
        catalogLoading={catalog.length === 0 && !catalogFailed && !catalogSettled}
        catalogFailed={catalogFailed && catalog.length === 0}
        regionDefined={regionDefined}
        onApply={(next) => {
          setSheetOpen(false);
          setAppliedQuery(query.trim());
          setFilters((current) => (filtersEqual(current, next) ? current : next));
        }}
        onClose={() => setSheetOpen(false)}
        onRetryCatalog={retryCatalog}
        onOpenRegion={() => nav.go('region')}
      />
    </Page>
  );
}

function VenuePhotoCarousel({
  photos,
  session,
  covered,
}: {
  photos: BookableVenueDetail['photos'];
  session: { accessToken: string } | null;
  covered: boolean;
}) {
  const { width } = useWindowDimensions();
  const { palette } = useTheme();
  const [active, setActive] = useState(0);
  const slideWidth = Math.max(1, width - space.screenX * 2);
  if (!photos.length || !session) {
    return <Photo tone={covered ? 'green' : 'orange'} />;
  }
  const safeActive = Math.min(active, photos.length - 1);
  return (
    <View style={{ gap: 8 }}>
      <View style={{ borderRadius: 16, overflow: 'hidden', width: slideWidth, height: 190 }}>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(event) => {
            const next = Math.round(event.nativeEvent.contentOffset.x / slideWidth);
            if (next >= 0 && next < photos.length) {
              setActive(next);
            }
          }}
        >
          {photos.map((photo, index) => (
            <Image
              key={photo.id}
              source={{
                uri: apiAssetUrl(photo.content_url),
                headers: { Authorization: `Bearer ${session.accessToken}` },
              }}
              style={{ width: slideWidth, height: 190 }}
              resizeMode="cover"
              accessibilityLabel={
                photo.caption
                  ? `Foto ${index + 1} de ${photos.length}: ${photo.caption}`
                  : `Foto ${index + 1} de ${photos.length}`
              }
            />
          ))}
        </ScrollView>
      </View>
      {photos.length > 1 ? (
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'center',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {photos.map((photo, index) => (
            <View
              key={photo.id}
              style={{
                width: index === safeActive ? 18 : 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: index === safeActive ? palette.ink : palette.line,
              }}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function VenueAvailabilitySection({
  detail,
  availability,
  loading,
  failed,
  onRetry,
  bookingBlocked,
  onPick,
}: {
  detail: BookableVenueDetail;
  availability: VenueAvailability | null;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  bookingBlocked: boolean;
  onPick?: (params: Params | null) => void;
}) {
  const { palette } = useTheme();
  const isPublic = venueIsPublic(detail);
  const [spaceId, setSpaceId] = useState('');
  const [dayIndex, setDayIndex] = useState(0);
  const [selectedSlotKey, setSelectedSlotKey] = useState<string | null>(null);
  const [formatBySpace, setFormatBySpace] = useState<Record<string, string>>({});
  const spaces = availability?.spaces ?? [];
  const activeSpace = spaces.find((space) => space.space_id === spaceId) ?? spaces[0] ?? null;
  const detailSpace = detail.spaces.find((space) => space.id === activeSpace?.space_id) ?? null;
  const formats = detailSpace ? detailSpace.sports.flatMap((sport) => sport.formats) : [];
  const activeFormatId = activeSpace
    ? (formatBySpace[activeSpace.space_id] ?? formats[0]?.id ?? '')
    : '';
  const activeFormat = formats.find((format) => format.id === activeFormatId) ?? formats[0];
  const days = activeSpace?.days ?? [];
  const safeDayIndex = dayIndex >= 0 && dayIndex < days.length ? dayIndex : 0;
  const activeDay = days[safeDayIndex] ?? null;

  const clearPick = () => {
    setSelectedSlotKey(null);
    onPick?.(null);
  };

  const selectSlot = (slot: VenueAvailabilitySlot) => {
    if (isPublic || bookingBlocked || !detailSpace || !activeSpace || !activeFormat) {
      return;
    }
    const key = `${slot.starts_at}|${slot.ends_at}`;
    if (selectedSlotKey === key) {
      clearPick();
      return;
    }
    setSelectedSlotKey(key);
    const tickets =
      slot.band_code && activeFormat ? activeFormat.tickets_by_band[slot.band_code] : undefined;
    onPick?.({
      venueId: detail.id,
      venueName: detail.name,
      spaceId: detailSpace.id,
      spaceName: detailSpace.name,
      formatId: activeFormat?.id,
      formatName: activeFormat?.name,
      startsAt: slot.starts_at,
      endsAt: slot.ends_at,
      priceCents: slot.price_cents,
      bandCode: slot.band_code,
      bandLabel: slotBandLabel(detailSpace, slot.band_code),
      ticketsPerSeat: tickets != null && tickets > 0 ? tickets : null,
      covered: detailSpace.is_covered,
      timezone: detail.timezone,
      privateBooking: true,
    });
  };

  if (failed) {
    return (
      <View style={{ gap: 8 }}>
        <Notice tone="orange" icon="alert">
          Não foi possível carregar os horários desta quadra.
        </Notice>
        <TextBtn onPress={onRetry}>Tentar novamente</TextBtn>
      </View>
    );
  }
  if (loading && !availability) {
    return <Txt variant="tiny">Carregando horários…</Txt>;
  }
  if (!availability || !activeSpace) {
    return (
      <InlineNotice tone="blue" icon="clock">
        Sem horários cadastrados para esta quadra.
      </InlineNotice>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      <Txt variant="label">Disponibilidade</Txt>
      {spaces.length > 1 ? (
        <View style={{ gap: 6 }}>
          <Txt variant="label">Espaço</Txt>
          <ChipRow>
            {spaces.map((space) => (
              <Chip
                key={space.space_id}
                on={space.space_id === activeSpace.space_id}
                onPress={() => {
                  setSpaceId(space.space_id);
                  setDayIndex(0);
                  clearPick();
                }}
              >
                {space.name}
              </Chip>
            ))}
          </ChipRow>
        </View>
      ) : (
        <Txt variant="label">{activeSpace.name}</Txt>
      )}
      {!isPublic && !bookingBlocked && formats.length > 1 ? (
        <View style={{ gap: 6 }}>
          <Txt variant="label">Formato</Txt>
          <ChipRow>
            {formats.map((format) => (
              <Chip
                key={format.id}
                on={format.id === activeFormat?.id}
                onPress={() => {
                  if (!activeSpace) {
                    return;
                  }
                  setFormatBySpace((current) => ({
                    ...current,
                    [activeSpace.space_id]: format.id,
                  }));
                  clearPick();
                }}
              >
                {format.name}
              </Chip>
            ))}
          </ChipRow>
        </View>
      ) : null}
      {days.length > 0 ? (
        <ChipRow>
          {days.map((day, index) => (
            <Chip
              key={day.date}
              on={index === safeDayIndex}
              onPress={() => {
                setDayIndex(index);
                clearPick();
              }}
            >
              {availabilityDayLabel(day.date, index)}
            </Chip>
          ))}
        </ChipRow>
      ) : null}
      {activeDay ? (
        <Appear
          key={`${activeSpace.space_id}-${activeDay.date}`}
          trigger={activeDay.date}
          travel={0}
          style={{ minHeight: 96 }}
        >
          {activeDay.windows.length === 0 && activeDay.slots.length === 0 ? (
            <InlineNotice tone="blue" icon="clock">
              Sem horários neste dia
            </InlineNotice>
          ) : (
            <View style={{ gap: 8 }}>
              {activeDay.windows.length > 0 ? (
                <Txt variant="tiny">{`Aberto ${availabilityDayWindows(activeDay.windows)}`}</Txt>
              ) : null}
              {activeDay.slots.length > 0 ? (
                isPublic ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {activeDay.slots.map((slot) => (
                      <View
                        key={`${slot.starts_at}-${slot.ends_at}`}
                        style={{
                          paddingVertical: 5,
                          paddingHorizontal: 8,
                          borderRadius: 8,
                          backgroundColor: palette.surface2,
                          opacity: slot.available ? 1 : 0.55,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12.5,
                            fontWeight: '700',
                            color: palette.ink,
                          }}
                        >
                          {availabilitySlotTimeRange(slot, detail.timezone)}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : (
                  <View>
                    {activeDay.slots.map((slot) => {
                      const key = `${slot.starts_at}|${slot.ends_at}`;
                      const selected = selectedSlotKey === key;
                      const secondary =
                        detailSpace && slot.band_code
                          ? slotDetailLabel(detailSpace, activeFormat, slot)
                          : null;
                      const range = availabilitySlotTimeRange(slot, detail.timezone);
                      if (bookingBlocked) {
                        return (
                          <View
                            key={key}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 10,
                              paddingVertical: 10,
                              borderBottomWidth: 1,
                              borderBottomColor: palette.line,
                              opacity: slot.available ? 1 : 0.55,
                            }}
                          >
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text
                                style={{
                                  fontSize: 14,
                                  fontWeight: '800',
                                  color: palette.ink,
                                }}
                              >
                                {range}
                              </Text>
                              {secondary ? (
                                <Text
                                  style={{
                                    fontSize: 12.5,
                                    color: palette.muted,
                                    marginTop: 2,
                                  }}
                                >
                                  {secondary}
                                </Text>
                              ) : null}
                            </View>
                            {!slot.available ? <Txt variant="tiny">Ocupado</Txt> : null}
                          </View>
                        );
                      }
                      return (
                        <Pressable
                          key={key}
                          disabled={!slot.available}
                          onPress={() => selectSlot(slot)}
                          accessibilityRole="button"
                          accessibilityState={{ disabled: !slot.available, selected }}
                          style={({ pressed }) => ({
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 10,
                            paddingVertical: 10,
                            paddingHorizontal: selected ? 10 : 0,
                            borderRadius: 12,
                            borderBottomWidth: 1,
                            borderBottomColor: palette.line,
                            backgroundColor: selected ? palette.limeSoft : 'transparent',
                            opacity: !slot.available ? 0.5 : pressed ? 0.7 : 1,
                          })}
                        >
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text
                              style={{
                                fontSize: 14,
                                fontWeight: '800',
                                color: palette.ink,
                              }}
                            >
                              {range}
                            </Text>
                            {secondary ? (
                              <Text
                                style={{
                                  fontSize: 12.5,
                                  color: palette.muted,
                                  marginTop: 2,
                                }}
                              >
                                {secondary}
                              </Text>
                            ) : null}
                          </View>
                          {selected ? (
                            <Badge tone="lime">Selecionado</Badge>
                          ) : !slot.available ? (
                            <Txt variant="tiny">Ocupado</Txt>
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                )
              ) : null}
            </View>
          )}
        </Appear>
      ) : (
        <InlineNotice tone="blue" icon="clock">
          Sem horários neste dia
        </InlineNotice>
      )}
    </View>
  );
}

function VenueDetail() {
  const nav = useNav();
  const { palette } = useTheme();
  const { session } = useApp();
  const gate = useBetaMoneyGate();
  const venueId = typeof nav.params.venueId === 'string' ? nav.params.venueId : null;
  const venueName = typeof nav.params.venueName === 'string' ? nav.params.venueName : 'Quadra';
  const coveredFallback = nav.params.covered === true;
  const [detail, setDetail] = useState<BookableVenueDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [availabilityResult, setAvailabilityResult] = useState<{
    key: string;
    data: VenueAvailability | null;
    failed: boolean;
  } | null>(null);
  const [availabilityTick, setAvailabilityTick] = useState(0);
  const [showAllDays, setShowAllDays] = useState(false);
  const [bookingPick, setBookingPick] = useState<Params | null>(null);

  useEffect(() => {
    if (!venueId || !session) {
      return;
    }
    let active = true;
    api.discovery
      .bookableVenue(session.accessToken, venueId)
      .then((result) => {
        if (active) {
          setDetail(result);
        }
      })
      .catch(() => {
        if (active) {
          setFailed(true);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [venueId, session]);

  useEffect(() => {
    if (!venueId || !session) {
      return;
    }
    let active = true;
    const key = `${venueId}|${availabilityTick}`;
    api.discovery
      .bookableVenueAvailability(session.accessToken, venueId)
      .then((result) => {
        if (active) {
          setAvailabilityResult({ key, data: result, failed: false });
        }
      })
      .catch(() => {
        if (active) {
          setAvailabilityResult({ key, data: null, failed: true });
        }
      });
    return () => {
      active = false;
    };
  }, [venueId, session, availabilityTick]);

  const retry = () => {
    if (!venueId || !session) {
      return;
    }
    setLoading(true);
    setFailed(false);
    api.discovery
      .bookableVenue(session.accessToken, venueId)
      .then(setDetail)
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
    setAvailabilityTick((current) => current + 1);
  };

  if (!venueId || !session) {
    return (
      <Page brandHeader title={venueName}>
        <StateScreen
          icon="pin"
          title="Quadra não informada"
          text="Abra a quadra pela vitrine de quadras para ver horários e valores."
          actions={
            <Btn tone="primary" go="venues">
              Ver quadras
            </Btn>
          }
        />
      </Page>
    );
  }

  if (loading) {
    return (
      <Page brandHeader title={venueName}>
        <SkeletonSwap
          loading
          skeleton={<LoadingState label="Buscando horários da quadra." variant="season" />}
        >
          {null}
        </SkeletonSwap>
      </Page>
    );
  }

  if (failed || !detail) {
    return (
      <Page brandHeader title={venueName}>
        <StateScreen
          icon="wifi-off"
          title="Não foi possível carregar a quadra"
          text="Verifique a conexão e tente novamente."
          actions={
            <Btn tone="primary" onPress={retry}>
              Tentar novamente
            </Btn>
          }
        />
      </Page>
    );
  }

  const isPublic = venueIsPublic(detail);
  const bookingBlocked = betaMoneyBlocked('private-booking');
  const bookingAvailable = !isPublic && !bookingBlocked;
  const availabilityKey = `${venueId}|${availabilityTick}`;
  const availabilityReady = availabilityResult?.key === availabilityKey;
  const availability = availabilityReady ? (availabilityResult?.data ?? null) : null;
  const availabilityLoading = !availabilityReady;
  const availabilityFailed = availabilityReady && availabilityResult?.failed === true;
  const hours = normalizeVenueHours(detail.hours);
  const hoursGroups = groupVenueHours(hours);
  const allDays = allVenueWeekDays(hours);
  const todayWindows =
    venueWindowsLabel(venueDayWindows(hours, weekdayInTimeZone(detail.timezone))) || 'Fechado';
  const formats = venueDetailFormatNames(detail);
  const address = venueAddressLine(detail);
  const status = venueOpenStatus(detail, detail.timezone);
  const mapUrl = venueMapUrl(detail);
  const footer = bookingAvailable ? (
    <Btn
      tone="primary"
      disabled={!bookingPick}
      onPress={() => {
        if (!bookingPick) {
          return;
        }
        if (gate('private-booking')) {
          return;
        }
        nav.go('booking-request', bookingPick);
      }}
    >
      Continuar
    </Btn>
  ) : undefined;

  return (
    <Page brandHeader footer={footer}>
      <SkeletonSwap
        loading={false}
        skeleton={<LoadingState label="Buscando horários da quadra." variant="season" />}
      >
        <VenuePhotoCarousel photos={detail.photos} session={session} covered={coveredFallback} />
        <View style={{ gap: 4 }}>
          <Row between style={{ alignItems: 'flex-start' }}>
            <Txt variant="h2" style={{ flex: 1, flexShrink: 1 }}>
              {detail.name}
            </Txt>
            <VenueTypeBadge isPublic={isPublic} />
          </Row>
          {status ? (
            <Text
              style={{
                fontSize: 13,
                lineHeight: 18,
                fontWeight: '700',
                color: detail.open_now ? palette.success : palette.muted,
              }}
            >
              {status}
            </Text>
          ) : null}
          {address ? (
            <Txt variant="tiny" style={{ marginTop: 4 }}>
              {address}
            </Txt>
          ) : null}
          {mapUrl ? (
            <View style={{ alignItems: 'flex-start' }}>
              <TextBtn
                dense
                onPress={() =>
                  void Linking.openURL(mapUrl).catch(() =>
                    nav.toast('Não foi possível abrir o mapa.'),
                  )
                }
              >
                Abrir no mapa
              </TextBtn>
            </View>
          ) : null}
        </View>
        {formats.length ? (
          <View style={{ gap: 4 }}>
            <Txt variant="label">Formatos</Txt>
            <Txt variant="tiny">{formats.join(' · ')}</Txt>
          </View>
        ) : null}
        <View style={{ gap: 6 }}>
          <Txt variant="label">{VENUE_HOURS_LABEL}</Txt>
          {hours.length ? (
            <>
              <Row between>
                <Txt variant="tiny" weight="800">
                  Hoje
                </Txt>
                <Txt variant="tiny">{todayWindows}</Txt>
              </Row>
              {hoursGroups.map((group) => (
                <Row key={group.days.join('-')} between>
                  <Txt variant="tiny">{group.label}</Txt>
                  <Txt variant="tiny">{group.windows}</Txt>
                </Row>
              ))}
              <View style={{ alignItems: 'flex-start' }}>
                <TextBtn dense onPress={() => setShowAllDays((current) => !current)}>
                  {showAllDays ? 'Ver menos' : 'Ver todos os dias'}
                </TextBtn>
              </View>
              {showAllDays ? (
                <Appear trigger={showAllDays ? 'open' : null} travel={4}>
                  <View style={{ gap: 4 }}>
                    {allDays.map((day) => (
                      <Row key={day.weekday} between>
                        <Txt variant="tiny">{day.label}</Txt>
                        <Txt variant="tiny">{day.windows}</Txt>
                      </Row>
                    ))}
                  </View>
                </Appear>
              ) : null}
            </>
          ) : (
            <InlineNotice tone="blue" icon="clock">
              {`${VENUE_HOURS_LABEL} ainda não cadastrado.`}
            </InlineNotice>
          )}
        </View>
        {isPublic ? (
          <View
            accessible
            accessibilityLabel="Pública - Grátis - uso livre no horário de funcionamento"
            accessibilityRole="text"
            style={{
              padding: 12,
              borderRadius: 14,
              backgroundColor: palette.surface2,
            }}
          >
            <Row style={{ alignItems: 'center', gap: 8 }}>
              <Txt variant="tiny" weight="800" style={{ flex: 1 }}>
                Grátis · uso livre no horário de funcionamento
              </Txt>
            </Row>
          </View>
        ) : !bookingBlocked ? null : (
          <Notice tone="blue" icon="info">
            Reserva particular ainda não está disponível. Veja horários e valores.
          </Notice>
        )}
        <VenueAvailabilitySection
          detail={detail}
          availability={availability}
          loading={availabilityLoading}
          failed={availabilityFailed}
          onRetry={() => setAvailabilityTick((current) => current + 1)}
          bookingBlocked={bookingBlocked}
          onPick={bookingAvailable ? setBookingPick : undefined}
        />
      </SkeletonSwap>
    </Page>
  );
}

function BookingRequest() {
  const nav = useNav();
  const gate = useBetaMoneyGate();
  const {
    session,
    matches,
    queue,
    matchedEntry,
    loadBookings,
    loadWallet,
    email,
    emailReady,
    wallet,
  } = useApp();
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const venueId = typeof nav.params.venueId === 'string' ? nav.params.venueId : null;
  const venueName = typeof nav.params.venueName === 'string' ? nav.params.venueName : 'Quadra';
  const spaceId = typeof nav.params.spaceId === 'string' ? nav.params.spaceId : null;
  const spaceName = typeof nav.params.spaceName === 'string' ? nav.params.spaceName : 'Espaço';
  const formatName = typeof nav.params.formatName === 'string' ? nav.params.formatName : null;
  const bandLabel = typeof nav.params.bandLabel === 'string' ? nav.params.bandLabel : null;
  const startsAt = typeof nav.params.startsAt === 'string' ? nav.params.startsAt : null;
  const endsAt = typeof nav.params.endsAt === 'string' ? nav.params.endsAt : null;
  const priceCents = typeof nav.params.priceCents === 'number' ? nav.params.priceCents : null;
  const ticketsPerSeat =
    typeof nav.params.ticketsPerSeat === 'number' ? nav.params.ticketsPerSeat : null;
  const covered = nav.params.covered === true;
  const privateBooking = nav.params.privateBooking === true;
  const publicCourt = nav.params.publicCourt === true || !privateBooking;
  const timezone = typeof nav.params.timezone === 'string' ? nav.params.timezone : null;
  const lobbyId =
    (typeof nav.params.lobbyId === 'string' && nav.params.lobbyId) ||
    matches.find((match) => match.lobby_id)?.lobby_id ||
    lobbyIdFromQueue(queue, matchedEntry) ||
    null;

  if (publicCourt) {
    return (
      <Page brandHeader title="Quadra pública">
        <StateScreen
          icon="pin"
          title="Não é preciso reservar"
          text="Consulte endereço e horários de funcionamento na página da quadra."
          actions={
            <Btn tone="primary" back>
              Voltar
            </Btn>
          }
        />
      </Page>
    );
  }

  if (!venueId || !spaceId || !startsAt || !endsAt) {
    return (
      <Page brandHeader title="Solicitar reserva">
        <EmptyState
          title="Escolha um horário"
          text="Selecione uma quadra, um formato e um horário livre para solicitar a reserva."
          actions={
            <Btn tone="primary" back>
              Voltar
            </Btn>
          }
        />
      </Page>
    );
  }

  if (!lobbyId) {
    return (
      <Page brandHeader title="Solicitar reserva">
        <StateScreen
          icon="users"
          title="Escolha um lobby primeiro"
          text="Entre em uma partida ou lobby e volte para escolher o horário."
          actions={
            <>
              <Btn tone="primary" onPress={() => nav.go('queue', { mode: 'casual' })}>
                Buscar partida
              </Btn>
              <Btn tone="ghost" go="matches">
                Ver minhas partidas
              </Btn>
            </>
          }
        />
      </Page>
    );
  }

  if (!emailReady) {
    return (
      <Page brandHeader title="Solicitar reserva">
        <SkeletonSwap
          loading
          skeleton={<LoadingState label="Verificando seus dados de pagamento." variant="cards" />}
        >
          {null}
        </SkeletonSwap>
      </Page>
    );
  }

  if (!email) {
    return (
      <Page brandHeader title="Solicitar reserva">
        <StateScreen
          icon="wallet"
          title="E-mail necessário"
          text="A reserva pode gerar uma cobrança Pix. Informe um e-mail para o Mercado Pago antes de solicitar."
          actions={
            <>
              <Btn tone="primary" go="payment-email">
                Informar e-mail
              </Btn>
              <Btn tone="ghost" back>
                Voltar
              </Btn>
            </>
          }
        />
      </Page>
    );
  }

  const duration = Math.max(
    1,
    Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60_000),
  );
  const estimate =
    priceCents != null && ticketsPerSeat != null
      ? referenceBreakdown(ticketsPerSeat, priceCents)
      : null;
  const family = formatFamily(formatName);

  const submit = async () => {
    if (!session || busy || !accepted) {
      return;
    }
    if (privateBooking && gate('private-booking')) {
      return;
    }
    setBusy(true);
    try {
      const booking = await api.bookings.create(session.accessToken, {
        lobby_id: lobbyId,
        organization_venue_id: venueId,
        venue_space_id: spaceId,
        starts_at: startsAt,
        ends_at: endsAt,
      });
      await loadBookings();
      // Confirmação do servidor pode ter consumido ingressos: relê o saldo
      // para a animação local (cena 6) refletir só o valor confirmado.
      loadWallet({ force: true }).catch(() => undefined);
      nav.replace('booking-t1t2', { bookingId: booking.id });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'payer_email_required') {
        nav.go('payment-email');
        return;
      }
      toastError(nav, error, {
        needed: ticketsPerSeat,
        available: wallet?.balance ?? null,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page brandHeader title="Solicitar reserva">
      <SkeletonSwap
        loading={false}
        skeleton={<LoadingState label="Verificando seus dados de pagamento." variant="cards" />}
      >
        <Card>
          <Kv label="Quadra" value={venueName} />
          <Kv label="Espaço" value={spaceName} />
          <Kv label="Formato" value={formatName ?? 'A confirmar'} />
          <Kv label="Faixa" value={bandLabel ?? 'Definida na confirmação'} />
          <Kv label="Data e horário" value={zonedShortDateTime(startsAt, timezone)} />
          <Kv label="Duração" value={`${duration} min`} />
          <Kv label="Cobertura" value={covered ? 'Coberta' : 'Aberta'} />
          <Kv label="Custo da quadra" value={priceCents != null ? cents(priceCents) : '—'} />
          <Kv
            label="Ingressos por vaga"
            value={ticketsPerSeat != null ? `${ticketsPerSeat} ingressos` : 'A confirmar'}
          />
        </Card>
        {estimate && priceCents != null && ticketsPerSeat != null ? (
          <Card tone="lime">
            <Row between>
              <Txt variant="tiny">Valor da quadra</Txt>
              <Txt variant="num">{cents(priceCents)}</Txt>
            </Row>
            <Row between style={{ marginTop: 8 }}>
              <Txt variant="tiny">Ingressos por vaga</Txt>
              <Txt variant="num">{ticketsPerSeat}</Txt>
            </Row>
            <Row between style={{ marginTop: 8 }}>
              <Txt variant="tiny">Total de referência por vaga</Txt>
              <Txt variant="num">{cents(estimate.totalCents)}</Txt>
            </Row>
            <Row between style={{ marginTop: 8 }}>
              <Txt variant="tiny">Valor do JOGA (restante)</Txt>
              <Txt variant="num">{cents(estimate.jogaCents)}</Txt>
            </Row>
            <Txt variant="tiny" style={{ marginTop: 8 }}>
              Estimativa com o ingresso de referência a {cents(TICKET_REFERENCE_CENTS)}. Os valores
              finais são congelados na confirmação.
            </Txt>
          </Card>
        ) : null}
        {family ? <TicketConversionTable emphasis={family} /> : null}
        <TimerCard
          label="Prazo do estabelecimento"
          value="até 60 min"
          note="30 min comercial · máximo 60 min"
          tone="on"
        />
        <Notice tone="lime" icon="wallet">
          A faixa e os ingressos por vaga ficam congelados nesta reserva. Reajustes posteriores não
          alteram o valor.
        </Notice>
        <Notice tone="blue" icon="shield">
          A NFS-e do uso do espaço é emitida pelo estabelecimento contra o seu CPF. Informe ou
          revise o CPF no perfil.
        </Notice>
        <TextBtn go="cpf" muted>
          Informar CPF para a nota
        </TextBtn>
        <Check checked={accepted} onChange={setAccepted}>
          Entendo que a vaga só é confirmada após o aceite da quadra e a quitação dos participantes.
        </Check>
        <Btn tone="primary" onPress={submit} disabled={!accepted || busy}>
          {busy ? 'Enviando…' : 'Enviar solicitação'}
        </Btn>
      </SkeletonSwap>
    </Page>
  );
}

function bookingStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    PENDING_CONFIRMATION: 'AGUARDANDO',
    PARTICIPANT_CONFIRMATION: 'CONFIRMAÇÃO',
    PAYMENT_PENDING: 'PAGAMENTO',
    CONFIRMED: 'CONFIRMADA',
    DECLINED: 'RECUSADA',
    EXPIRED: 'EXPIRADA',
    CANCELLED: 'CANCELADA',
    CANCELLED_BY_PLAYER: 'CANCELADA',
    CANCELLED_BY_VENUE: 'CANCELADA PELA QUADRA',
    COMPLETED: 'CONCLUÍDA',
  };
  return labels[status] ?? status.replaceAll('_', ' ');
}

function BookingActions({ booking }: { booking: Booking }) {
  const nav = useNav();
  const gate = useBetaMoneyGate();
  const { session, loadBookings, loadWallet, wallet } = useApp();
  const [busy, setBusy] = useState(false);
  const ownParticipant =
    booking.participants.find((participant) => participant.user_id === session?.userId) ?? null;
  const ownPayment = ownParticipant
    ? booking.payments.find((item) => item.participant_id === ownParticipant.id)
    : undefined;
  const awaitingConfirmation =
    booking.status === 'PARTICIPANT_CONFIRMATION' &&
    !!ownParticipant &&
    !ownParticipant.confirmed_at &&
    !ownParticipant.declined_at;
  const canCancel = ![
    'CANCELLED',
    'CANCELLED_BY_PLAYER',
    'CANCELLED_BY_VENUE',
    'COMPLETED',
    'EXPIRED',
    'DECLINED',
  ].includes(booking.status);

  const respond = async (decision: 'CONFIRM' | 'DECLINE') => {
    if (!session || busy) {
      return;
    }
    setBusy(true);
    try {
      await api.bookings.participantConfirmation(session.accessToken, booking.id, decision);
      await loadBookings();
      loadWallet({ force: true }).catch(() => undefined);
      if (decision === 'DECLINE') {
        nav.replace('booking-declined', { bookingId: booking.id });
      } else {
        nav.toast('Participação confirmada.');
      }
    } catch (error) {
      toastError(nav, error, {
        needed: booking.tickets_per_seat,
        available: wallet?.balance ?? null,
      });
    } finally {
      setBusy(false);
    }
  };

  const cancelBooking = async () => {
    if (!session || busy) {
      return;
    }
    setBusy(true);
    try {
      await api.bookings.cancel(
        session.accessToken,
        booking.id,
        'Cancelada pelo jogador no aplicativo.',
      );
      await loadBookings();
      loadWallet({ force: true }).catch(() => undefined);
      nav.replace('booking-history');
      nav.toast('Reserva cancelada.');
    } catch (error) {
      toastError(nav, error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {awaitingConfirmation ? (
        <BtnRow>
          <Btn tone="primary" onPress={() => respond('CONFIRM')} disabled={busy}>
            Confirmar participação
          </Btn>
          <Btn tone="ghost" onPress={() => respond('DECLINE')} disabled={busy}>
            Recusar
          </Btn>
        </BtnRow>
      ) : null}
      {ownParticipant ? (
        <Row between style={{ marginTop: 2 }}>
          <Txt variant="tiny">Sua confirmação</Txt>
          <Badge tone={ownParticipant.confirmed_at ? 'green' : 'orange'}>
            {ownParticipant.confirmed_at
              ? 'CONFIRMADA'
              : ownParticipant.declined_at
                ? 'RECUSADA'
                : 'PENDENTE'}
          </Badge>
        </Row>
      ) : null}
      {ownPayment && ['PENDING', 'FAILED'].includes(ownPayment.status) ? (
        <Btn
          tone="primary"
          onPress={() => {
            if (!gate('booking-payment')) {
              nav.go('booking-payment', { bookingId: booking.id });
            }
          }}
        >
          Pagar minha vaga
        </Btn>
      ) : null}
      {ownParticipant?.presence_status === 'PRESENT' ? (
        <Notice tone="green" icon="check">
          Presença confirmada no local.
        </Notice>
      ) : booking.status === 'CONFIRMED' ? (
        <Btn
          tone="primary"
          onPress={() => nav.go('checkin-presence', { bookingId: booking.id })}
          disabled={busy}
        >
          Confirmar presença
        </Btn>
      ) : null}
      <Btn tone="primary" go="booking-history">
        Ver histórico de reservas
      </Btn>
      {canCancel ? (
        <Btn
          tone="ghost"
          onPress={() => nav.openModal('cancel-booking', () => void cancelBooking())}
          disabled={busy}
        >
          Cancelar reserva
        </Btn>
      ) : null}
    </>
  );
}

function BookingT1T2() {
  const nav = useNav();
  const { bookings, loadBookings, session, wallet } = useApp();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    loadBookings()
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [loadBookings]);
  const bookingId = typeof nav.params.bookingId === 'string' ? nav.params.bookingId : null;
  const booking: Booking | undefined =
    bookings.find((item) => item.id === bookingId) ?? bookings[0];
  useEffect(() => {
    const status = booking?.status;
    if (status === 'CONFIRMED') {
      nav.replace('booking-confirmed', bookingId ? { bookingId } : undefined);
    } else if (status === 'DECLINED') {
      nav.replace('booking-declined', bookingId ? { bookingId } : undefined);
    } else if (status === 'EXPIRED') {
      nav.replace('booking-expired', bookingId ? { bookingId } : undefined);
    }
  }, [booking?.status, bookingId, nav]);
  if (loading) {
    return (
      <Page brandHeader title="Acompanhar reserva">
        <SkeletonSwap
          loading
          skeleton={<LoadingState label="Buscando sua reserva." variant="timers" />}
        >
          {null}
        </SkeletonSwap>
      </Page>
    );
  }
  if (!booking) {
    return (
      <Page brandHeader title="Acompanhar reserva">
        <EmptyState
          title="Nenhuma reserva em andamento"
          text="Solicite uma quadra para acompanhar os prazos por aqui."
          actions={
            <Btn tone="primary" go="venues">
              Ver quadras
            </Btn>
          }
        />
      </Page>
    );
  }
  const t1 = booking.timers.find((item) => item.timer_type === 'T1');
  const t2 = booking.timers.find((item) => item.timer_type === 'T2');
  const active = booking.participants.filter((participant) => participant.active);
  const confirmed = active.filter((participant) => participant.confirmed_at).length;
  const tickets = booking.tickets_per_seat;
  const ownParticipant =
    booking.participants.find((participant) => participant.user_id === session?.userId) ?? null;
  const ownPrice = participantPrice(ownParticipant);
  return (
    <Page brandHeader title="Acompanhar reserva">
      <SkeletonSwap
        loading={false}
        skeleton={<LoadingState label="Buscando sua reserva." variant="timers" />}
      >
        <Row between>
          <View style={{ flex: 1 }}>
            <Txt variant="h2">{booking.organization_venue_name}</Txt>
            <Txt variant="tiny" style={{ marginTop: 3 }}>
              {zonedShortDateTime(booking.starts_at, booking.timezone)} · {booking.venue_space_name}
              {booking.format_name ? ` · ${booking.format_name}` : ''}
            </Txt>
          </View>
          <Badge tone="orange">{bookingStatusLabel(booking.status)}</Badge>
        </Row>
        <Card tone="flat">
          <Row between>
            <Txt variant="tiny">Faixa</Txt>
            <Txt variant="h3">{booking.band_label ?? 'a definir'}</Txt>
          </Row>
          <Row between style={{ marginTop: 8 }}>
            <Txt variant="tiny">Ingressos por vaga</Txt>
            <Txt variant="h3">{tickets != null ? `${tickets} ingressos` : 'quitação pendente'}</Txt>
          </Row>
          <Row between style={{ marginTop: 8 }}>
            <Txt variant="tiny">Custo da quadra</Txt>
            <Txt variant="h3">{cents(booking.price_cents)}</Txt>
          </Row>
          {booking.fee_percent_applied > 0 ? (
            <Row between style={{ marginTop: 8 }}>
              <Txt variant="tiny">Percentual de referência congelado</Txt>
              <Txt variant="h3">{(booking.fee_percent_applied / 100).toFixed(2)}%</Txt>
            </Row>
          ) : null}
          <Row between style={{ marginTop: 8 }}>
            <Txt variant="tiny">Versão de preço</Txt>
            <Txt variant="h3">{booking.pricing_version}</Txt>
          </Row>
          {booking.players_per_team != null ? (
            <Row between style={{ marginTop: 8 }}>
              <Txt variant="tiny">Jogadores por time</Txt>
              <Txt variant="h3">{booking.players_per_team}</Txt>
            </Row>
          ) : null}
          {booking.formation_note ? (
            <Txt variant="tiny" style={{ marginTop: 8 }}>
              {booking.formation_note}
            </Txt>
          ) : null}
          <View style={{ marginTop: 10 }}>
            <TicketBalance balance={wallet?.balance ?? null} variant="row" />
          </View>
        </Card>
        {booking.pricing_version !== 'legacy_v0' || booking.total_cents > 0 ? (
          <>
            <PriceBreakdown {...bookingPrice(booking)} tickets={tickets} />
            {ownPrice ? (
              <PriceBreakdown
                {...ownPrice}
                tickets={ownParticipant?.tickets_consumed ?? null}
                feeLabel={ownPrice.fundingSource === 'pix' ? 'Taxa de 20%' : 'Valor do JOGA'}
              />
            ) : null}
          </>
        ) : null}
        <TimerCard
          label="Prazo de participação"
          value={
            t1?.status === 'CLOSED' || t1?.status === 'DONE'
              ? 'concluído'
              : `${confirmed}/${active.length}`
          }
          note={`${confirmed} de ${active.length} participantes confirmaram`}
          tone="done"
        />
        <TimerCard
          label="Prazo da quadra"
          value={t2 ? zonedTimeOnly(t2.deadline_at, booking.timezone) : 'aguardando'}
          note={`${booking.organization_venue_name} · prazo ${t2 ? zonedTimeOnly(t2.deadline_at, booking.timezone) : '—'}`}
          tone="on"
        />
        <Card tone="lime">
          <Row between wrap style={{ rowGap: 8 }}>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: '60%', minWidth: 0 }}>
              <Txt variant="label">Quitação</Txt>
              <Txt variant="h3">
                {tickets != null ? `${tickets} ingressos por jogador` : 'Aguardando configuração'}
              </Txt>
            </View>
            <Badge tone="lime">{tickets != null ? 'CONGELADOS' : 'PENDENTE'}</Badge>
          </Row>
        </Card>
        <BookingActions booking={booking} />
      </SkeletonSwap>
    </Page>
  );
}

function BookingConfirmed() {
  const nav = useNav();
  const { bookings, session, wallet } = useApp();
  const bookingId = typeof nav.params.bookingId === 'string' ? nav.params.bookingId : null;
  const booking = bookings.find((item) => item.id === bookingId) ?? bookings[0];
  const ownParticipant =
    booking?.participants.find((participant) => participant.user_id === session?.userId) ?? null;
  const ownPrice = participantPrice(ownParticipant);
  return (
    <Page brandHeader title="Reserva confirmada">
      <StateScreen
        icon="check"
        title="Quadra confirmada"
        text={
          booking
            ? `${booking.organization_venue_name} confirmou a reserva. A faixa e os ingressos por vaga ficaram congelados.`
            : 'A quadra confirmou a reserva. A faixa e os ingressos por vaga ficaram congelados.'
        }
        actions={
          <>
            <Btn tone="primary" go="booking-history">
              Ver minhas reservas
            </Btn>
            <Btn tone="ghost" go="venues">
              Ver outras quadras
            </Btn>
          </>
        }
      />
      <Card>
        <Kv label="Quadra" value={booking?.organization_venue_name ?? '—'} />
        <Kv label="Espaço" value={booking?.venue_space_name ?? '—'} />
        <Kv label="Formato" value={booking?.format_name ?? '—'} />
        <Kv label="Faixa congelada" value={booking?.band_label ?? '—'} />
        <Kv
          label="Horário"
          value={booking ? zonedShortDateTime(booking.starts_at, booking.timezone) : '—'}
        />
        <Kv
          label="Ingressos por vaga"
          value={booking?.tickets_per_seat != null ? `${booking.tickets_per_seat}` : '—'}
        />
        <View style={{ marginTop: 10 }}>
          <TicketBalance balance={wallet?.balance ?? null} variant="row" />
        </View>
      </Card>
      {booking ? (
        <>
          <PriceBreakdown {...bookingPrice(booking)} tickets={booking.tickets_per_seat} />
          {ownPrice ? (
            <>
              <Card tone="lime">
                <Row between>
                  <Txt variant="h3">Sua vaga</Txt>
                  <Badge tone="lime">
                    {ownParticipant?.tickets_consumed
                      ? `${ownParticipant.tickets_consumed} ingressos`
                      : 'quitada'}
                  </Badge>
                </Row>
              </Card>
              <PriceBreakdown
                {...ownPrice}
                tickets={ownParticipant?.tickets_consumed ?? null}
                feeLabel={ownPrice.fundingSource === 'pix' ? 'Taxa de 20%' : 'Valor do JOGA'}
              />
            </>
          ) : null}
          <Card>
            <Txt variant="h3">Documento fiscal</Txt>
            <Txt variant="tiny" style={{ marginTop: 6 }}>
              O estabelecimento emite a NFS-e de uso do espaço contra o seu CPF. O JOGA emite a
              NFS-e de intermediação.
            </Txt>
            <Row between style={{ marginTop: 10 }}>
              <Txt variant="tiny">Referência da NFS-e</Txt>
              <Badge tone="orange">aguardando emissão</Badge>
            </Row>
            <Btn tone="ghost" go="cpf">
              Informar CPF para a nota
            </Btn>
          </Card>
        </>
      ) : null}
      {booking ? <BookingActions booking={booking} /> : null}
    </Page>
  );
}

function BookingDeclined() {
  return (
    <Page brandHeader title="Reserva">
      <StateScreen
        icon="alert"
        title="A quadra não aceitou"
        text="O horário ficou indisponível na quadra. Seus ingressos voltam para o saldo."
        actions={
          <>
            <Btn tone="primary" go="venues">
              Buscar outra quadra
            </Btn>
            <Btn tone="ghost" go="lobby-canceled">
              Cancelar lobby
            </Btn>
          </>
        }
      />
    </Page>
  );
}

function BookingExpired() {
  const nav = useNav();
  const { bookings } = useApp();
  const bookingId = typeof nav.params.bookingId === 'string' ? nav.params.bookingId : null;
  const booking = bookings.find((item) => item.id === bookingId) ?? bookings[0];
  return (
    <Page brandHeader title="Reserva">
      <StateScreen
        icon="clock"
        title="Reserva expirada"
        text="A quadra foi liberada e os ingressos voltaram para o saldo. Já estamos buscando outra partida."
        actions={
          <>
            <Btn tone="primary" go="home">
              Cancelar fila
            </Btn>
            <Btn tone="ghost" go="notifications">
              Ver notificações
            </Btn>
          </>
        }
      />
      <Card>
        <Kv
          label="Ingressos devolvidos"
          value={
            booking?.tickets_per_seat != null ? `${booking.tickets_per_seat} por jogador` : '—'
          }
        />
        <Kv label="Status" value="Devolvido em ingressos" />
      </Card>
    </Page>
  );
}

function CancelCutoff() {
  const { palette } = useTheme();
  return (
    <Page brandHeader title="Cancelar participação">
      <TimerCard
        label="Prazo de cancelamento"
        value="7h 12min"
        note="até 14:00 · 6 h antes da partida"
        tone="on"
      />
      <Card>
        <Txt variant="h3">Se você cancelar agora</Txt>
        <View style={{ marginTop: 6 }}>
          {[
            [
              'Vaga aberta para substituto',
              '25% do tempo restante, piso 30 min, teto 12 h',
              'orange',
            ],
            ['Você não recebe reembolso', 'Se um substituto pagar, seu ingresso volta', 'orange'],
            [
              'Os demais ficam protegidos',
              'Sem substituto, o lobby é cancelado e os outros recebem',
              'green',
            ],
          ].map(([title, sub, dot], index) => (
            <View
              key={title}
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: 10,
                paddingVertical: 11,
                borderBottomWidth: index === 2 ? 0 : 1,
                borderBottomColor: palette.line,
              }}
            >
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  marginTop: 6,
                  backgroundColor: dot === 'green' ? palette.green : palette.lime,
                }}
              />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>{title}</Text>
                <Text style={{ fontSize: 13, color: palette.muted, marginTop: 2 }}>{sub}</Text>
              </View>
            </View>
          ))}
        </View>
      </Card>
      <Notice tone="red" icon="alert">
        Depois desse prazo não há cancelamento com reembolso. A ausência é registrada como falta sem
        aviso.
      </Notice>
      <Btn tone="danger" modal="cancel">
        Cancelar e buscar substituto
      </Btn>
      <Btn tone="ghost" back>
        Manter vaga
      </Btn>
    </Page>
  );
}

function CancelClosed() {
  return (
    <Page brandHeader title="Cancelamento">
      <StateScreen
        icon="lock"
        title="Cancelamento fechado"
        text="A partida começa em 4h 58min. O prazo de cancelamento de 6h já passou. Se você não comparecer, a falta fica registrada sem reembolso, e um substituto pode ocupar a vaga já paga."
        actions={
          <>
            <Btn tone="primary" back>
              Entendi
            </Btn>
            <Btn tone="ghost" go="support">
              Falar com suporte
            </Btn>
          </>
        }
      />
    </Page>
  );
}

function CheckinPresence() {
  const nav = useNav();
  const { session, matches, bookings, loadMatches, loadBookings } = useApp();
  const matchId = typeof nav.params.matchId === 'string' ? nav.params.matchId : null;
  const bookingId = typeof nav.params.bookingId === 'string' ? nav.params.bookingId : null;
  const formatLabel = typeof nav.params.formatLabel === 'string' ? nav.params.formatLabel : null;
  const storedMatch = matchId ? (matches.find((item) => item.id === matchId) ?? null) : null;
  const storedBooking = bookingId ? (bookings.find((item) => item.id === bookingId) ?? null) : null;
  const [matchDetail, setMatchDetail] = useState<MatchSummary | null>(null);
  const [matchLoading, setMatchLoading] = useState(!!matchId && !!session);
  const [bookingDetail, setBookingDetail] = useState<Booking | null>(null);
  const [bookingLoading, setBookingLoading] = useState(!!bookingId && !!session);
  const [busy, setBusy] = useState(false);
  const [gpsFailed, setGpsFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useActiveInterval(() => setNow(Date.now()), 30_000, !gpsFailed);

  useEffect(() => {
    if (!matchId || !session) {
      return;
    }
    let active = true;
    api.matches
      .get(session.accessToken, matchId)
      .then((value) => {
        if (active) {
          setMatchDetail(value);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) {
          setMatchLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [matchId, session]);

  useEffect(() => {
    if (!bookingId || !session) {
      return;
    }
    let active = true;
    api.bookings
      .get(session.accessToken, bookingId)
      .then((value) => {
        if (active) {
          setBookingDetail(value);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) {
          setBookingLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [bookingId, session]);

  const match = matchDetail ?? storedMatch;
  const booking = bookingDetail ?? storedBooking;

  if (!match && !booking) {
    if (matchLoading || bookingLoading) {
      return (
        <Page brandHeader title="Confirmar presença">
          <SkeletonSwap
            loading
            skeleton={<LoadingState label="Abrindo o check-in." variant="cards" />}
          >
            {null}
          </SkeletonSwap>
        </Page>
      );
    }
    return <MatchNotFound />;
  }

  const myParticipant = match
    ? (match.participants?.find((item) => item.user_id === session?.userId) ?? null)
    : null;
  const checkInState = match ? matchCheckInState(match, myParticipant, now) : null;
  const confirmed = match
    ? isMatchPresenceConfirmed(match, myParticipant) || checkInState === 'confirmed'
    : booking?.participants.some(
        (item) => item.user_id === session?.userId && item.presence_status === 'PRESENT',
      ) === true;
  const isSubstitute = myParticipant?.is_substitute === true;
  const matchDeadline = match ? matchCheckInDeadline(match, isSubstitute) : null;

  const confirm = async () => {
    if (busy) {
      return;
    }
    if (!session) {
      nav.toast('Entre na sua conta para confirmar presença.');
      return;
    }
    if (!match && !booking) {
      return;
    }
    setBusy(true);
    setGpsFailed(false);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setGpsFailed(true);
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      const coordinates = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy_m: Math.max(0, Math.round(position.coords.accuracy ?? 0)),
      };
      if (match) {
        const result = await api.matches.checkIn(session.accessToken, match.id, {
          method: 'GPS',
          ...coordinates,
        });
        await loadMatches({ force: true }).catch(() => undefined);
        const updated = result.participants?.find((item) => item.user_id === session.userId);
        const serverConfirmed =
          result.my_status === 'checked_in' ||
          updated?.status === 'checked_in' ||
          Boolean(updated?.checked_in_at);
        if (!serverConfirmed) {
          setGpsFailed(true);
          return;
        }
        setBusy(false);
        nav.toast('Presença confirmada.');
        if (nav.canGoBack) {
          nav.back();
        } else {
          nav.replace('match-detail', { matchId: match.id });
        }
        return;
      }
      if (booking) {
        const result = await api.bookings.confirmPresence(session.accessToken, booking.id, {
          method: 'GPS',
          ...coordinates,
        });
        await loadBookings({ force: true }).catch(() => undefined);
        if (result.status !== 'PRESENT') {
          setGpsFailed(true);
          return;
        }
        setBusy(false);
        nav.toast('Presença confirmada.');
        if (nav.canGoBack) {
          nav.back();
        } else {
          nav.replace('booking-t1t2', { bookingId: booking.id });
        }
      }
    } catch (cause) {
      if (__DEV__) {
        console.warn('Check-in por GPS falhou', cause);
      }
      setGpsFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const context = match ? (
    <>
      {formatLabel ? (
        <View style={{ gap: 2 }}>
          <Txt variant="label">Formato</Txt>
          <Txt variant="h3">{formatLabel}</Txt>
        </View>
      ) : null}
      <TimerCard
        label={isSubstitute ? 'Prazo de check-in do substituto' : 'Prazo de check-in'}
        value={matchDeadline ? timeOnly(matchDeadline) : '--:--'}
        note={`abre às ${timeOnly(match.check_in_opens_at)}`}
        tone={confirmed ? 'done' : 'on'}
      />
      <CourtInfoCard
        court={match.court}
        startsAt={match.scheduled_start_at}
        endsAt={match.scheduled_end_at}
        token={session?.accessToken}
      />
    </>
  ) : booking ? (
    <>
      <TimerCard
        label="Presença no local"
        value={zonedTimeOnly(booking.starts_at, booking.timezone)}
        note={zonedShortDateTime(booking.starts_at, booking.timezone)}
        tone={confirmed ? 'done' : 'on'}
      />
      <Card tone="flat" padding={16}>
        <Txt variant="label">Local</Txt>
        <Txt variant="h3" style={{ marginTop: 2 }}>
          {booking.organization_venue_name}
        </Txt>
        <Txt variant="tiny" style={{ marginTop: 2 }}>
          {booking.venue_space_name}
          {booking.format_name ? ` · ${booking.format_name}` : ''}
        </Txt>
        <Txt variant="tiny" style={{ marginTop: 2 }}>
          {zonedShortDateTime(booking.starts_at, booking.timezone)}
        </Txt>
      </Card>
    </>
  ) : null;

  return (
    <Page brandHeader title="Confirmar presença">
      {context}
      {gpsFailed ? (
        <>
          <Card tone="flat" padding={16}>
            <Txt variant="h3">Não foi possível confirmar pelo GPS</Txt>
            <Txt variant="tiny" style={{ marginTop: 6 }}>
              Confira se a localização está ativa e tente novamente perto da quadra.
            </Txt>
            <View style={{ gap: 8, marginTop: 12 }}>
              <Btn tone="primary" onPress={() => void confirm()} disabled={busy}>
                {busy ? 'Tentando…' : 'Tentar GPS novamente'}
              </Btn>
              <Btn tone="ghost" onPress={() => void Linking.openSettings()}>
                Abrir configurações
              </Btn>
            </View>
          </Card>
          <Card tone="flat" padding={16}>
            <Txt variant="label">Confirmar na recepção da quadra</Txt>
            <Txt variant="tiny" style={{ marginTop: 4 }}>
              Peça à recepção da quadra para confirmar sua presença. A confirmação pela quadra é
              feita pela equipe no sistema, não por um botão do aplicativo.
            </Txt>
          </Card>
        </>
      ) : confirmed ? (
        <Notice tone="green" icon="check">
          Presença confirmada
        </Notice>
      ) : match ? (
        checkInState === 'available' ? (
          <Btn tone="primary" icon="check" onPress={() => void confirm()} disabled={busy}>
            {busy ? 'Confirmando…' : 'Confirmar no local'}
          </Btn>
        ) : checkInState === 'not_open' ? (
          <InlineNotice tone="blue" icon="clock">
            {`Check-in abre às ${timeOnly(match.check_in_opens_at)}.`}
          </InlineNotice>
        ) : checkInState === 'closed' ? (
          <InlineNotice tone="blue" icon="clock">
            Check-in encerrado para esta partida.
          </InlineNotice>
        ) : match.state === 'PENDING_CONFIRMATION' ? (
          <Btn
            tone="primary"
            onPress={() => nav.go('lobby-t1', { matchId: match.id })}
            disabled={busy}
          >
            Confirmar participação
          </Btn>
        ) : (
          <InlineNotice tone="blue" icon="clock">
            Check-in indisponível para esta partida.
          </InlineNotice>
        )
      ) : booking ? (
        booking.status === 'CONFIRMED' ? (
          <Btn tone="primary" icon="check" onPress={() => void confirm()} disabled={busy}>
            {busy ? 'Confirmando…' : 'Confirmar no local'}
          </Btn>
        ) : (
          <InlineNotice tone="blue" icon="clock">
            A reserva precisa estar confirmada para liberar o check-in.
          </InlineNotice>
        )
      ) : (
        <InlineNotice tone="blue" icon="clock">
          Check-in indisponível para esta partida.
        </InlineNotice>
      )}
    </Page>
  );
}

function MatchAdapt() {
  return (
    <Page brandHeader title="Formato adaptado">
      <Card tone="ink">
        <Badge tone="lime">9 PRESENTES</Badge>
        <Txt
          variant="display"
          color="onInk"
          style={{ fontSize: 32, marginTop: 10, marginBottom: 4 }}
        >
          4x4 + 1{'\n'}rodízio
        </Txt>
        <Txt variant="tiny" color="softOnInk">
          Recomendação do sistema · não é bloqueio
        </Txt>
      </Card>
      <Card>
        <Txt variant="h3">Presentes</Txt>
        <View style={{ marginTop: 6 }}>
          {['Susan', 'Rafa', 'Bia', 'Marcus_rise', 'Jo', 'Léo', 'Nina', 'Caio', 'Duda'].map(
            (name, index) => (
              <PlayerRow
                key={name}
                name={name}
                role={index === 3 ? 'ausente substituído' : 'presente'}
                identity={identityFromSeed(name)}
              />
            ),
          )}
        </View>
      </Card>
      <Notice tone="orange" icon="info">
        Partida adaptada de 5x5 para 4x4 não conta como 5x5 ranqueado.
      </Notice>
      <Btn tone="primary" go="lobby-detail">
        Aceitar formato
      </Btn>
      <Btn tone="ghost" go="support">
        Ver regra de rodízio
      </Btn>
    </Page>
  );
}

function Substitutes() {
  const nav = useNav();
  const { palette } = useTheme();
  const { matches, bookings, session } = useApp();
  const match = matches.find((item) => item.id === nav.params.matchId) ?? null;
  const lobbyId = match?.lobby_id;
  const booking = bookings.find((item) => item.lobby_id === lobbyId) ?? null;
  const [items, setItems] = useState<Substitute[]>([]);
  useEffect(() => {
    if (session && lobbyId) {
      api.substitutions
        .listQueue(session.accessToken, lobbyId)
        .then((result) => setItems(result.substitutes))
        .catch(() => undefined);
    }
  }, [session, lobbyId]);
  const enter = async () => {
    if (session && lobbyId) {
      try {
        const item = await api.substitutions.joinQueue(session.accessToken, lobbyId);
        setItems((current) => [...current, item]);
        nav.toast('Você entrou na fila de substitutos.');
      } catch (error) {
        toastError(nav, error);
      }
      return;
    }
    nav.toast('Entre na fila a partir de um lobby.');
  };
  const leave = async () => {
    if (session && lobbyId) {
      try {
        await api.substitutions.leaveQueue(session.accessToken, lobbyId);
        setItems((current) => current.filter((item) => item.user_id !== session.userId));
        nav.toast('Você saiu da fila de substitutos.');
      } catch (error) {
        toastError(nav, error);
      }
      return;
    }
    nav.toast('Entre na fila a partir de um lobby.');
  };
  const list = items.map((item, index) => ({
    id: `${item.user_id}-${index}`,
    name: item.status === 'CALLED' ? 'Chamado' : 'Jogador',
    sub: `${item.position}º · ${item.status.toLowerCase()}`,
    ready: item.status === 'CONFIRMED',
  }));
  const called =
    items.find((item) => item.user_id === session?.userId && item.status === 'CALLED') ?? null;
  return (
    <Page brandHeader title="Fila de substitutos">
      <Card>
        <Row between>
          <Txt variant="h3">Fila de substitutos</Txt>
          <Badge tone="lime">{items.length} na fila</Badge>
        </Row>
        <Txt variant="tiny" style={{ marginTop: 4 }}>
          Chamada só quando o número de ativos fica ímpar. Um por vez, com prazo de 5 min.
        </Txt>
      </Card>
      {list.length === 0 ? (
        <Card>
          <Txt variant="tiny">Ninguém na fila de substitutos deste lobby.</Txt>
        </Card>
      ) : null}
      <CardList>
        {list.map((item, index) => (
          <ListRow key={item.id} last={index === list.length - 1}>
            <IdentityBadge size={34} identity={identityFromSeed(item.id)} palette={palette} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                {item.name}
              </Text>
              <Text style={{ fontSize: 13, color: palette.muted }}>{item.sub}</Text>
            </View>
            <Badge tone={item.ready ? 'green' : 'default'}>
              {item.ready ? 'PRONTO' : 'AGUARDANDO'}
            </Badge>
          </ListRow>
        ))}
      </CardList>
      <Notice tone="blue" icon="info">
        Ranqueada considera sua divisão e compatibilidade.
      </Notice>
      <Btn tone="primary" onPress={enter}>
        Entrar na fila
      </Btn>
      <Btn tone="ghost" onPress={leave}>
        Sair da fila
      </Btn>
      {called && booking ? (
        <Btn
          tone="primary"
          onPress={() =>
            nav.go('substitute-called', {
              bookingId: booking.id,
              substitutionId: called.id,
              matchId: match?.id,
            })
          }
        >
          Ver meu chamado
        </Btn>
      ) : null}
    </Page>
  );
}

function SubstituteCalled() {
  const nav = useNav();
  const { matches, bookings, session, loadBookings } = useApp();
  const [busy, setBusy] = useState(false);
  const bookingId = typeof nav.params.bookingId === 'string' ? nav.params.bookingId : null;
  const substitutionId =
    typeof nav.params.substitutionId === 'string' ? nav.params.substitutionId : null;
  const matchId = typeof nav.params.matchId === 'string' ? nav.params.matchId : null;
  const match = matches.find((item) => item.id === matchId) ?? null;
  const booking = bookings.find((item) => item.id === bookingId) ?? null;

  const decide = async (decision: 'accept' | 'decline') => {
    if (!session || !bookingId || !substitutionId || busy) {
      return;
    }
    setBusy(true);
    try {
      if (decision === 'accept') {
        await api.substitutions.accept(session.accessToken, bookingId, substitutionId);
        await loadBookings();
        nav.replace('booking-t1t2', { bookingId });
      } else {
        await api.substitutions.decline(session.accessToken, bookingId, substitutionId);
        nav.back();
      }
    } catch (error) {
      toastError(nav, error);
    } finally {
      setBusy(false);
    }
  };

  if (!bookingId || !substitutionId || !booking) {
    return (
      <Page brandHeader title="Vaga aberta">
        <EmptyState
          title="Nenhum chamado ativo"
          text="Quando uma vaga abrir e você for chamado, o aceite aparece aqui com o prazo da chamada."
          actions={
            <>
              <Btn tone="primary" go="booking-history">
                Ver minhas reservas
              </Btn>
              <Btn tone="ghost" go="matches">
                Ver partidas
              </Btn>
            </>
          }
        />
      </Page>
    );
  }

  return (
    <Page brandHeader title="Vaga aberta">
      <StateScreen
        icon="bolt"
        title={'Vaga\naberta'}
        text="Você foi chamado para uma vaga desta reserva. O aceite respeita o prazo da chamada."
      />
      <Card>
        <Kv label="Quadra" value={booking.organization_venue_name} />
        <Kv label="Espaço" value={booking.venue_space_name} />
        <Kv
          label="Horário"
          value={zonedShortDateTime(
            match?.scheduled_start_at ?? booking.starts_at,
            booking.timezone,
          )}
        />
        <Kv label="Formato" value={booking.format_name ?? '—'} />
        <Kv label="Faixa" value={booking.band_label ?? '—'} />
      </Card>
      <Btn tone="primary" onPress={() => decide('accept')} disabled={busy}>
        {busy ? 'Confirmando…' : 'Aceitar vaga'}
      </Btn>
      <Btn tone="ghost" onPress={() => decide('decline')} disabled={busy}>
        Recusar
      </Btn>
      <Notice tone="blue" icon="info">
        A substituição não altera o preço congelado da reserva nem cria uma cobrança nova no app.
      </Notice>
    </Page>
  );
}

function ResultSelection({
  selected,
  setSelected,
  second,
}: {
  selected: number;
  setSelected: (value: number) => void;
  second?: boolean;
}) {
  const { palette, dark } = useTheme();
  const selectedColor = dark ? palette.brand : palette.ink;
  return (
    <Card padding={0}>
      {[0, 1, 2].map((index) => {
        const active = selected === index;
        return (
          <Pressable
            key={index}
            onPress={() => setSelected(index)}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              minHeight: 54,
              paddingHorizontal: 16,
              paddingVertical: 12,
              borderBottomWidth: index === 2 ? 0 : 1,
              borderBottomColor: palette.line,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Txt variant={active ? 'h3' : 'sub'}>{resultVoteOptionLabel(index, second)}</Txt>
            <View
              style={{
                width: 22,
                height: 22,
                borderRadius: 11,
                borderWidth: 2,
                borderColor: active ? selectedColor : palette.lineStrong,
                backgroundColor: active ? selectedColor : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {active ? (
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: dark ? palette.brandInk : palette.onInk,
                  }}
                />
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </Card>
  );
}

function ResultVoteScreen({ secondRoundOnly = false }: { secondRoundOnly?: boolean }) {
  const nav = useNav();
  const { palette } = useTheme();
  const { session, matches, primaryFormatId, loadRating } = useApp();
  const paramMatchId = typeof nav.params.matchId === 'string' ? nav.params.matchId : null;
  const matchId = paramMatchId;
  const match = matchId ? (matches.find((item) => item.id === matchId) ?? null) : null;
  const [result, setResult] = useState<ResultView | null>(null);
  const [loading, setLoading] = useState(!!(session && matchId));
  const [notFound, setNotFound] = useState(false);
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!session || !matchId) {
      return;
    }
    let active = true;
    api.results
      .get(session.accessToken, matchId)
      .then((value) => {
        if (!active) {
          return;
        }
        setResult(value);
        setSelected(resultOutcomeIndex(value.my_vote?.outcome));
      })
      .catch((error) => {
        if (active) {
          setResult(null);
          if (
            error instanceof ApiError &&
            (error.status === 404 || error.code === 'match_not_found' || error.code === 'not_found')
          ) {
            setNotFound(true);
          }
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [matchId, session]);

  if (!matchId || notFound) {
    return <MatchNotFound />;
  }

  const secondRound = secondRoundOnly || result?.round === 2;
  const title = secondRound ? 'Segunda votação' : 'Como foi a partida?';

  if (loading) {
    return (
      <Page brandHeader title={title}>
        <SkeletonSwap
          loading
          skeleton={<LoadingState label="Consultando o resultado." variant="cards" />}
        >
          {null}
        </SkeletonSwap>
      </Page>
    );
  }

  if (!result) {
    return (
      <Page brandHeader title={title}>
        <StateScreen
          icon="alert"
          title="Resultado indisponível"
          text="Não foi possível consultar o estado do resultado agora."
          actions={
            <Btn tone="primary" onPress={() => nav.replace('matches')}>
              Ver partidas
            </Btn>
          }
        />
      </Page>
    );
  }

  const round = result.round ?? 1;
  const isSecondRound = result.round === 2 && result.round_status === 'OPEN';
  const roundOpen = result.round_status === 'OPEN';
  if (secondRoundOnly && !isSecondRound) {
    return (
      <Page brandHeader title="Segunda votação">
        <StateScreen
          icon="clock"
          title="Segunda votação não está aberta"
          text={
            roundOpen
              ? 'A votação atual é da primeira rodada. Abra o resultado para continuar.'
              : 'A segunda votação só fica disponível quando o servidor abre a segunda rodada.'
          }
          actions={
            <Btn
              tone="primary"
              onPress={() => nav.replace('result-review', matchId ? { matchId } : undefined)}
            >
              Ver resultado
            </Btn>
          }
        />
      </Page>
    );
  }

  if (!result.can_vote || !roundOpen) {
    return (
      <Page brandHeader title={title}>
        <StateScreen
          icon="clock"
          title={
            !roundOpen
              ? 'Votação encerrada'
              : result.my_vote
                ? 'Voto já registrado'
                : 'Não é possível votar agora'
          }
          text={
            !roundOpen
              ? 'O prazo desta rodada terminou. O resultado consolidado aparece na tela de resultado.'
              : result.my_vote
                ? 'Você já enviou seu voto desta rodada.'
                : 'A votação não está liberada para você nesta rodada.'
          }
          actions={
            <Btn
              tone="primary"
              onPress={() => nav.replace('result-review', matchId ? { matchId } : undefined)}
            >
              Ver resultado
            </Btn>
          }
        />
      </Page>
    );
  }

  const submit = async () => {
    if (busy || !session || !matchId) {
      return;
    }
    setBusy(true);
    const outcome = resultOutcomeAt(selected);
    try {
      await api.results.submit(session.accessToken, matchId, round, outcome);
      let confirmationFailed = false;
      if (shouldConfirmCaptain(result, round)) {
        try {
          await api.results.confirm(session.accessToken, matchId, round, outcome);
        } catch (error) {
          confirmationFailed = !(
            error instanceof ApiError && error.code === 'captain_confirmation_already_submitted'
          );
        }
      }
      // O voto pode fechar o resultado no servidor; relê o rating confirmado
      // para a cerimônia pós-partida.
      if (round === 1 && primaryFormatId) {
        await loadRating(primaryFormatId, { force: true }).catch(() => null);
      }
      nav.replace('result-review', { matchId });
      if (confirmationFailed) {
        nav.toast(
          'Voto registrado, mas a confirmação do capitão não foi confirmada. Tente confirmar na tela do resultado.',
        );
      }
    } catch (error) {
      toastError(nav, error);
      setBusy(false);
    }
  };

  const subtitle = [
    match ? shortDateTime(match.scheduled_start_at) : null,
    resultRoundLabel(round),
    `termina às ${result.deadline ? timeOnly(result.deadline) : '--:--'}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Page brandHeader title={title}>
      <View style={{ gap: 4 }}>
        <Text
          style={{
            fontFamily: displayFamily,
            fontSize: 36,
            lineHeight: 36,
            letterSpacing: -0.6,
            color: palette.ink,
          }}
        >
          {title}
        </Text>
        <Txt variant="tiny">{subtitle}</Txt>
      </View>
      {isSecondRound ? (
        <InlineNotice tone="orange" icon="info">
          A primeira votação não fechou um resultado único. Escolha novamente.
        </InlineNotice>
      ) : null}
      <ResultSelection selected={selected} setSelected={setSelected} second={isSecondRound} />
      <Txt variant="tiny">Votos são visíveis aos participantes.</Txt>
      <Btn tone="primary" onPress={() => void submit()} disabled={busy}>
        {busy ? 'Enviando…' : isSecondRound ? 'Confirmar voto' : 'Enviar voto'}
      </Btn>
    </Page>
  );
}

function ReportResult() {
  return <ResultVoteScreen />;
}

function ResultSecondRound() {
  return <ResultVoteScreen secondRoundOnly />;
}

function Dispute() {
  const nav = useNav();
  const { session } = useApp();
  const paramMatchId = typeof nav.params.matchId === 'string' ? nav.params.matchId : null;
  const matchId = paramMatchId;
  const [result, setResult] = useState<ResultView | null>(null);
  const [existingText, setExistingText] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!(session && matchId));
  const [failed, setFailed] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [understood, setUnderstood] = useState(false);

  useEffect(() => {
    if (!session || !matchId) {
      return;
    }
    let active = true;
    const load = async () => {
      try {
        const value = await api.results.get(session.accessToken, matchId);
        let mine: string | null = null;
        if (canContestResult(value) && value.dispute_id) {
          try {
            const evidence = await api.results.myEvidence(
              session.accessToken,
              matchId,
              value.dispute_id,
            );
            mine = evidence.text;
          } catch (error) {
            if (!(error instanceof ApiError && error.status === 404)) {
              throw error;
            }
          }
        }
        if (!active) {
          return;
        }
        setResult(value);
        setExistingText(mine);
      } catch (error) {
        if (active) {
          if (
            error instanceof ApiError &&
            (error.status === 404 || error.code === 'match_not_found' || error.code === 'not_found')
          ) {
            setNotFound(true);
          } else {
            setFailed(true);
          }
          setResult(null);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [matchId, reloadTick, session]);

  const submit = async () => {
    if (
      busy ||
      !session ||
      !matchId ||
      !result ||
      !canContestResult(result) ||
      !result.dispute_id
    ) {
      return;
    }
    if (!text.trim()) {
      nav.toast('Escreva uma justificativa antes de enviar.');
      return;
    }
    const disputeId = result.dispute_id;
    setBusy(true);
    try {
      await api.results.submitEvidence(session.accessToken, matchId, disputeId, text);
      try {
        const mine = await api.results.myEvidence(session.accessToken, matchId, disputeId);
        if (mine.evidence_id) {
          nav.replace('result-review', { matchId });
          nav.toast('Evidência registrada na disputa.', 'success');
          return;
        }
      } catch {
        // Sem confirmação de leitura: recarrega o estado real antes de afirmar sucesso.
      }
      setBusy(false);
      setReloadTick((tick) => tick + 1);
      nav.toast('Não foi possível confirmar a evidência agora. Recarregando o estado.');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'evidence_already_submitted') {
        setReloadTick((tick) => tick + 1);
        nav.toast('Você já enviou uma evidência nesta disputa.', 'info');
      } else if (error instanceof ApiError && error.code === 'evidence_window_closed') {
        setReloadTick((tick) => tick + 1);
        nav.toast('A janela para enviar evidência nesta disputa já encerrou.');
      } else {
        toastError(nav, error);
      }
      setBusy(false);
    }
  };

  if (!matchId || notFound) {
    return <MatchNotFound />;
  }

  if (loading) {
    return (
      <Page brandHeader title="Abrir disputa">
        <SkeletonSwap
          loading
          skeleton={<LoadingState label="Consultando a disputa." variant="cards" />}
        >
          {null}
        </SkeletonSwap>
      </Page>
    );
  }

  if (failed || !result) {
    return (
      <Page brandHeader title="Abrir disputa">
        <StateScreen
          icon="alert"
          title="Disputa indisponível"
          text="Não foi possível consultar o estado do resultado agora."
          actions={
            <>
              <Btn
                tone="primary"
                onPress={() => {
                  setLoading(true);
                  setFailed(false);
                  setReloadTick((tick) => tick + 1);
                }}
              >
                Tentar novamente
              </Btn>
              <Btn
                tone="ghost"
                onPress={() => nav.replace('result-review', matchId ? { matchId } : undefined)}
              >
                Ver resultado
              </Btn>
            </>
          }
        />
      </Page>
    );
  }

  if (!canContestResult(result)) {
    return (
      <Page brandHeader title="Abrir disputa">
        <StateScreen
          icon="shield"
          title="Sem disputa aberta"
          text="A contestação só fica disponível quando o resultado entra em disputa e a revisão está pendente."
          actions={
            <>
              <Btn
                tone="primary"
                onPress={() => nav.replace('result-review', matchId ? { matchId } : undefined)}
              >
                Ver resultado
              </Btn>
              <Btn tone="ghost" go="support">
                Falar com suporte
              </Btn>
            </>
          }
        />
      </Page>
    );
  }

  if (existingText != null) {
    return (
      <Page brandHeader title="Evidência enviada">
        <Card tone="orange">
          <Txt variant="h3">Justificativa registrada</Txt>
          <Txt variant="tiny" style={{ marginTop: 6 }}>
            {existingText}
          </Txt>
        </Card>
        <Notice tone="blue" icon="shield">
          Sua evidência é privada e foi registrada.
        </Notice>
        <Btn
          tone="primary"
          onPress={() => nav.replace('result-review', matchId ? { matchId } : undefined)}
        >
          Ver resultado
        </Btn>
      </Page>
    );
  }

  return (
    <Page brandHeader title="Abrir disputa">
      <Card tone="orange">
        <Txt variant="h3">Resultado divergente</Txt>
        <Txt variant="tiny" style={{ marginTop: 5 }}>
          A partida entrou em disputa. A divisão fica congelada até a decisão.
        </Txt>
      </Card>
      <Textarea
        value={text}
        onChangeText={setText}
        maxLength={2000}
        placeholder="Explique o que aconteceu. Até 2.000 caracteres."
      />
      <Row between>
        <Txt variant="tiny">1 justificativa por participante</Txt>
        <Txt variant="tiny">{text.length} / 2.000</Txt>
      </Row>
      <InlineNotice tone="blue" icon="shield">
        Sua evidência é privada e não aparece para os outros participantes.
      </InlineNotice>
      <Check checked={understood} onChange={setUnderstood}>
        Entendo e quero enviar.
      </Check>
      <Btn
        tone="primary"
        onPress={() => void submit()}
        disabled={busy || !understood || !text.trim()}
      >
        {busy ? 'Enviando…' : 'Enviar disputa'}
      </Btn>
    </Page>
  );
}

function ResultReview() {
  const nav = useNav();
  const { palette } = useTheme();
  const { session, matches, primaryFormatId, loadRating } = useApp();
  const matchId = typeof nav.params.matchId === 'string' ? nav.params.matchId : null;
  const [result, setResult] = useState<ResultView | null>(null);
  const [loading, setLoading] = useState(!!(session && matchId));
  const [notFound, setNotFound] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [reportsState, setReportsState] = useState<{
    key: string;
    status: 'ready' | 'failed';
    data: ResultReports | null;
  } | null>(null);
  const reportsKey = session && matchId ? `${matchId}:${reloadTick}` : null;
  const reportsLoading = !!reportsKey && reportsState?.key !== reportsKey;
  const reportsFailed = reportsState?.key === reportsKey && reportsState?.status === 'failed';
  const reports =
    reportsState?.key === reportsKey && reportsState?.status === 'ready' ? reportsState.data : null;
  const reviewMatch = matchId ? (matches.find((item) => item.id === matchId) ?? null) : null;
  const casualClosedLobby = !!reviewMatch?.closed_lobby_id;
  const ratingRefreshedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!session || !matchId || !reportsKey) {
      return;
    }
    let active = true;
    const key = reportsKey;
    api.results
      .get(session.accessToken, matchId)
      .then((value) => {
        if (active) {
          setResult(value);
        }
      })
      .catch((error) => {
        if (
          active &&
          error instanceof ApiError &&
          (error.status === 404 || error.code === 'match_not_found' || error.code === 'not_found')
        ) {
          setNotFound(true);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    api.results
      .reports(session.accessToken, matchId)
      .then((value) => {
        if (active) {
          setReportsState({ key, status: 'ready', data: value });
        }
      })
      .catch(() => {
        if (active) {
          setReportsState({ key, status: 'failed', data: null });
        }
      });
    return () => {
      active = false;
    };
  }, [matchId, reloadTick, reportsKey, session]);

  // Resultado final confirmado: relê o rating do servidor (força rede) para a
  // cerimônia pós-partida comparar com o último valor confirmado. Lobby
  // fechado é casual: nenhuma cena, só o aviso.
  useEffect(() => {
    if (!result?.final_result || !matchId || casualClosedLobby || !primaryFormatId) {
      return;
    }
    const key = `${matchId}:${result.final_result}`;
    if (ratingRefreshedFor.current === key) {
      return;
    }
    ratingRefreshedFor.current = key;
    loadRating(primaryFormatId, { force: true }).catch(() => undefined);
  }, [casualClosedLobby, loadRating, matchId, primaryFormatId, result?.final_result]);
  if (!matchId || notFound) {
    return <MatchNotFound />;
  }
  if (loading) {
    return (
      <Page brandHeader title="Resultado">
        <SkeletonSwap
          loading
          skeleton={<LoadingState label="Consultando o resultado." variant="cards" />}
        >
          {null}
        </SkeletonSwap>
      </Page>
    );
  }
  if (!result) {
    return (
      <Page brandHeader title="Resultado">
        <StateScreen
          icon="clock"
          title="Resultado indisponível"
          text="A partida ainda não tem resultado publicado ou você não participa dela."
          actions={
            <>
              <Btn tone="primary" go="matches">
                Ver partidas
              </Btn>
              <Btn tone="ghost" go="support">
                Falar com suporte
              </Btn>
            </>
          }
        />
      </Page>
    );
  }
  const votes = result.aggregate?.valid_votes ?? result.valid_votes;
  const voteRoute = resultVoteRoute(result);
  const contestOpen = canContestResult(result);
  const confirmReady = canConfirmCaptainNow(result);
  const finalOutcome = resultOutcomeLabel(result.final_result);
  const stateLabel = resultStateLabel(result.state);
  const stateTone = resultStateTone(result.state);
  const voteActionLabel = result.round === 2 ? 'Votar na segunda rodada' : 'Relatar resultado';
  const confirmCaptain = async () => {
    if (!session || !matchId || !result || confirming) {
      return;
    }
    const outcome = result.my_vote?.outcome ?? result.my_confirmation?.outcome;
    const round = result.round;
    if (!isResultOutcome(outcome) || round == null) {
      nav.toast('Não há voto registrado para confirmar nesta rodada.');
      return;
    }
    setConfirming(true);
    try {
      await api.results.confirm(session.accessToken, matchId, round, outcome);
      setReloadTick((tick) => tick + 1);
      nav.toast('Confirmação do capitão registrada.', 'success');
    } catch (error) {
      toastError(nav, error);
    } finally {
      setConfirming(false);
    }
  };
  return (
    <Page brandHeader title="Resultado">
      <View style={{ gap: 4 }}>
        <Row between gap={10}>
          <Text
            style={{
              fontFamily: displayFamily,
              fontSize: 40,
              lineHeight: 38,
              letterSpacing: -0.8,
              textTransform: 'uppercase',
              color: palette.ink,
            }}
          >
            Resultado
          </Text>
          <Badge tone={stateTone}>{stateLabel}</Badge>
        </Row>
        <Text
          style={{
            fontFamily: displayFamily,
            fontSize: 30,
            lineHeight: 30,
            letterSpacing: -0.4,
            color: finalOutcome ? palette.ink : palette.muted,
          }}
        >
          {finalOutcome ?? 'Resultado em análise'}
        </Text>
        {!finalOutcome ? (
          <Txt variant="tiny">A partida não altera sua divisão até a decisão.</Txt>
        ) : null}
      </View>

      <View style={{ gap: 8 }}>
        {confirmReady ? (
          <Btn tone="primary" onPress={() => void confirmCaptain()} disabled={confirming}>
            {confirming ? 'Confirmando…' : 'Confirmar resultado como capitão'}
          </Btn>
        ) : voteRoute ? (
          <Btn tone="primary" onPress={() => nav.go(voteRoute, { matchId })}>
            {voteActionLabel}
          </Btn>
        ) : (
          <Btn tone="primary" go="matches">
            Ver partidas
          </Btn>
        )}
        {confirmReady && voteRoute ? (
          <Btn tone="ghost" onPress={() => nav.go(voteRoute, { matchId })}>
            {voteActionLabel}
          </Btn>
        ) : null}
        {confirmReady ? (
          <Txt variant="tiny">
            A confirmação do capitão é um registro separado e não conta como voto adicional.
          </Txt>
        ) : null}
        {contestOpen ? (
          <Btn tone="ghost" onPress={() => nav.go('dispute', { matchId })}>
            Contestar resultado
          </Btn>
        ) : null}
        {result.my_confirmation ? (
          <Txt variant="tiny">
            {`Confirmado por você como capitão: ${
              resultOutcomeLabel(result.my_confirmation.outcome) ?? 'voto registrado'
            }.`}
          </Txt>
        ) : null}
        <TextBtn muted dense go="support">
          Falar com suporte
        </TextBtn>
      </View>

      <Card>
        <Kv label="Rodada" value={resultRoundLabel(result.round)} />
        <Kv label="Prazo" value={result.deadline ? shortDateTime(result.deadline) : '—'} />
        <Kv label="Votos válidos" value={votes != null ? String(votes) : 'Não divulgado'} />
        <Kv label="Seu voto" value={resultVoteText(result.my_vote?.outcome)} />
      </Card>

      <View style={{ gap: 6 }}>
        <Txt variant="label">Votos dos participantes</Txt>
        {reportsLoading ? (
          <Txt variant="tiny">Carregando votos…</Txt>
        ) : reportsFailed ? (
          <Row between gap={8}>
            <Txt variant="tiny">Não foi possível carregar os votos agora.</Txt>
            <TextBtn muted dense onPress={() => setReloadTick((tick) => tick + 1)}>
              Tentar novamente
            </TextBtn>
          </Row>
        ) : reports && reports.reports.length > 0 ? (
          <View>
            {reports.reports.map((report) => {
              const outcome = resultOutcomeLabel(report.outcome);
              return (
                <PlayerRow
                  key={report.participant_id}
                  name={report.display_name ?? 'Participante'}
                  role={`${report.is_captain ? 'Capitão' : 'Participante'} · ${timeOnly(report.submitted_at)}`}
                  identity={identityFromSeed(report.participant_id)}
                  avatarUrl={report.avatar_url}
                  badge={<Badge tone="blue">{outcome ?? 'Voto registrado'}</Badge>}
                />
              );
            })}
          </View>
        ) : (
          <Txt variant="tiny">Nenhum voto registrado nesta rodada.</Txt>
        )}
      </View>

      {result.final_result && casualClosedLobby ? (
        <Notice tone="blue" icon="info">
          {CASUAL_NO_OP_NOTICE}
        </Notice>
      ) : null}
    </Page>
  );
}

/**
 * A única ação que a partida pede agora (check-in, resultado ou honra). O
 * resto do card é consulta: um botão por partida, sem fila de ações
 * equivalentes.
 */
function nextMatchAction(match: MatchSummary): { label: string; go: string } | null {
  if (match.state === 'PENDING_CONFIRMATION') {
    return { label: 'Confirmar participação', go: 'lobby-t1' };
  }
  if (match.state === 'RESULT_PENDING' || match.state === 'DISPUTED') {
    return {
      label: match.state === 'DISPUTED' ? 'Ver contestação' : 'Relatar resultado',
      go: 'result-review',
    };
  }
  if (match.state === 'FINALIZED') {
    const canHonor = honorWindowStatus(match) === 'open' && !honorRecordFor(match.id);
    return canHonor ? { label: 'Honrar jogadores', go: 'honor' } : null;
  }
  if (match.state === 'CANCELLED' || match.state === 'EXPIRED' || match.state === 'VOIDED') {
    return null;
  }
  if (match.state === 'READY' || match.state === 'IN_PROGRESS') {
    return { label: 'Confirmar presença', go: 'checkin-presence' };
  }
  return null;
}

function Matches() {
  const nav = useNav();
  const { palette } = useTheme();
  const { matches, loadMatches, primaryFormatId, loadRating } = useApp();
  const [tab, setTab] = useState<MatchTab>('Próximas');
  const [now] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const finalizedRef = useRef<Map<string, boolean> | null>(null);
  useEffect(() => {
    const previous = finalizedRef.current;
    const next = new Map(matches.map((match) => [match.id, match.state === 'FINALIZED']));
    if (previous) {
      for (const match of matches) {
        if (match.state !== 'FINALIZED' || previous.get(match.id) === true) {
          continue;
        }
        if (match.closed_lobby_id) {
          nav.toast(CASUAL_NO_OP_NOTICE);
        } else if (primaryFormatId) {
          loadRating(primaryFormatId, { force: true }).catch(() => undefined);
        }
      }
      // Histórico já finalizado que só aparece na primeira carga da tela:
      // relê o rating uma vez (mesmo snapshot não abre cena).
      if (previous.size === 0 && primaryFormatId) {
        const hasRankedFinalized = matches.some(
          (match) => match.state === 'FINALIZED' && !match.closed_lobby_id,
        );
        if (hasRankedFinalized) {
          loadRating(primaryFormatId, { force: true }).catch(() => undefined);
        }
      }
    }
    finalizedRef.current = next;
  }, [loadRating, matches, nav, primaryFormatId]);
  useEffect(() => {
    let active = true;
    loadMatches()
      .catch(() => {
        if (active) {
          setFailed(true);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [loadMatches]);
  const retry = () => {
    setLoading(true);
    setFailed(false);
    loadMatches()
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  };
  useActiveInterval(() => loadMatches().catch(() => undefined), 15_000);
  const filtered = useMemo(() => matchesForTab(matches, tab, now), [matches, tab, now]);
  const sorted = useMemo(
    () =>
      [...filtered].sort(
        (left, right) =>
          new Date(left.scheduled_start_at).getTime() -
          new Date(right.scheduled_start_at).getTime(),
      ),
    [filtered],
  );
  // A agenda do herói olha para todas as partidas ativas/próximas, não só a
  // aba selecionada: uma pendência em "Em andamento" continua sendo o próximo
  // jogo mesmo com "Próximas" vazia.
  const agendaMatch = useMemo(
    () =>
      [...matchesForTab(matches, 'Próximas', now), ...matchesForTab(matches, 'Em andamento', now)]
        .sort(
          (left, right) =>
            new Date(left.scheduled_start_at).getTime() -
            new Date(right.scheduled_start_at).getTime(),
        )
        .at(0),
    [matches, now],
  );

  const dayLabel = (iso: string) => {
    const value = new Date(iso);
    const today = new Date();
    const startOfDay = (date: Date) =>
      new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const diff = Math.round((startOfDay(value) - startOfDay(today)) / 86_400_000);
    if (diff === 0) return 'Hoje';
    if (diff === 1) return 'Amanhã';
    if (diff === -1) return 'Ontem';
    return value.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  };

  const nextId = sorted.find(
    (match) => !['FINALIZED', 'CANCELLED', 'EXPIRED', 'VOIDED'].includes(match.state),
  )?.id;
  return (
    <Page
      brandHeader
      rightNode={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Muted>Atualizado · 15s</Muted>
          <NotificationBell />
        </View>
      }
    >
      <ScreenHero
        art="matches"
        artWidth={195}
        artHeight={188}
        artRight={-50}
        artFadeHeight={70}
        artFadeLeftWidth={90}
        titleWidth="56%"
        title="PARTIDAS"
        titleLines={1}
        titleSize={60}
        titleColor="ink"
        kickerTone="muted"
        kicker={`Agenda · ${agendaMatch ? `${dayLabel(agendaMatch.scheduled_start_at)} ${timeOnly(agendaMatch.scheduled_start_at)}` : 'sem partidas'}`}
        subtitle="Seu próximo jogo abre check-in em instantes. Confirme presença no horário."
      />

      <View
        style={{
          flexDirection: 'row',
          gap: 24,
          borderBottomWidth: 1,
          borderBottomColor: palette.line,
        }}
      >
        {MATCH_TABS.map((item) => {
          const active = tab === item;
          return (
            <Pressable
              key={item}
              onPress={() => setTab(item)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={({ pressed }) => ({
                paddingBottom: 10,
                borderBottomWidth: 2,
                borderBottomColor: active ? palette.ink : 'transparent',
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text
                style={{
                  fontSize: 14,
                  lineHeight: 19,
                  fontWeight: active ? '800' : '500',
                  color: active ? palette.ink : palette.muted,
                }}
              >
                {item}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <SkeletonSwap
        loading={loading}
        skeleton={<LoadingState label="Buscando suas partidas." variant="cards" />}
      >
        {failed ? (
          <StateScreen
            icon="wifi-off"
            title="Não foi possível carregar suas partidas"
            text="Verifique a conexão e tente novamente. A partida em andamento continua reservada."
            actions={
              <Btn tone="primary" onPress={retry}>
                Tentar novamente
              </Btn>
            }
          />
        ) : sorted.length > 0 ? (
          <View style={{ gap: 26, paddingLeft: 24 }}>
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: 6,
                top: 6,
                bottom: 6,
                width: 1,
                backgroundColor: palette.line,
              }}
            />
            {sorted.map((match) => {
              const next = match.id === nextId;
              const done = ['FINALIZED', 'CANCELLED', 'EXPIRED', 'VOIDED'].includes(match.state);
              const action = nextMatchAction(match);
              return (
                <View key={match.id} style={{ gap: 4 }}>
                  <View
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      left: next ? -24 : -21,
                      top: 6,
                      width: next ? 14 : 10,
                      height: next ? 14 : 10,
                      borderRadius: 7,
                      borderWidth: next ? 4 : 0,
                      borderColor: palette.surface,
                      backgroundColor: next
                        ? palette.lime
                        : done
                          ? palette.lineStrong
                          : palette.ink,
                    }}
                  />
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 12,
                    }}
                  >
                    <View
                      style={{
                        flex: 1,
                        minWidth: 0,
                        flexDirection: 'row',
                        alignItems: 'baseline',
                        gap: 10,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: displayFamily,
                          fontSize: 30,
                          lineHeight: 32,
                          letterSpacing: -0.5,
                          color: next ? palette.ink : palette.muted,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {timeOnly(match.scheduled_start_at)}
                      </Text>
                      <Text
                        style={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: 11,
                          lineHeight: 15,
                          fontWeight: '800',
                          letterSpacing: 1.2,
                          textTransform: 'uppercase',
                          color: palette.muted,
                        }}
                      >
                        {`${dayLabel(match.scheduled_start_at)} · ${matchStateLabel(match.state)}`}
                      </Text>
                    </View>
                    <Text
                      numberOfLines={1}
                      style={{
                        flexShrink: 0,
                        fontSize: 12,
                        lineHeight: 16,
                        fontWeight: '700',
                        textAlign: 'right',
                        color: next ? palette.ink : palette.muted,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {matchParticipantCountLabel(match)}
                    </Text>
                  </View>
                  <View
                    style={{
                      marginTop: 2,
                      paddingBottom: 18,
                      borderBottomWidth: 1,
                      borderBottomColor: palette.line,
                      gap: 10,
                    }}
                  >
                    <View style={{ gap: 2 }}>
                      <Text
                        style={{
                          fontSize: 15,
                          lineHeight: 21,
                          fontWeight: '800',
                          color: palette.ink,
                        }}
                      >
                        {`${matchOriginLabel(match)} · ${
                          match.my_status === 'confirmed' || match.my_status === 'checked_in'
                            ? 'presença confirmada'
                            : 'presença pendente'
                        }`}
                      </Text>
                      <Text style={{ fontSize: 13, lineHeight: 18, color: palette.muted }}>
                        {`${dateOnly(match.scheduled_start_at)} · ${matchStateLabel(match.state)}`}
                      </Text>
                      {match.court ? (
                        <Text
                          numberOfLines={1}
                          style={{ fontSize: 13, lineHeight: 18, color: palette.muted }}
                        >
                          {courtVenueLabel(match.court)}
                        </Text>
                      ) : null}
                    </View>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: action ? 'space-between' : 'flex-start',
                        gap: 10,
                      }}
                    >
                      {action ? (
                        <Btn
                          small
                          block={false}
                          tone="primary"
                          onPress={() => nav.go(action.go, { matchId: match.id })}
                        >
                          {action.label}
                        </Btn>
                      ) : null}
                      <Pressable
                        onPress={() =>
                          nav.go(done ? 'match-detail' : 'lobby-detail', { matchId: match.id })
                        }
                        accessibilityRole="button"
                        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                      >
                        <Text
                          style={{
                            fontSize: 12.5,
                            lineHeight: 17,
                            fontWeight: '700',
                            color: done ? palette.ink : palette.muted,
                          }}
                        >
                          {done ? 'Resumo →' : 'Ver detalhes →'}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <EmptyState
            title={
              tab === 'Histórico'
                ? 'Nenhuma partida no histórico'
                : tab === 'Próximas'
                  ? 'Nenhuma partida futura'
                  : 'Nenhuma partida em andamento'
            }
            text={
              tab === 'Histórico'
                ? 'Partidas encerradas, canceladas ou expiradas ficam aqui.'
                : tab === 'Próximas'
                  ? 'Quando uma partida for confirmada para os próximos horários, ela aparece aqui.'
                  : 'Partidas aguardando confirmação, em quadra ou com resultado pendente aparecem aqui.'
            }
            actions={
              <Btn tone="primary" icon="search" onPress={() => nav.go('queue', { mode: 'casual' })}>
                Buscar partida
              </Btn>
            }
          />
        )}
      </SkeletonSwap>
      {tab === 'Histórico' ? (
        <Notice tone="blue" icon="info">
          A divisão é recalculada na virada da temporada. O histórico permanece.
        </Notice>
      ) : null}
    </Page>
  );
}

function matchPhaseTone(phase: MatchPhase): 'blue' | 'lime' | 'orange' | 'default' {
  if (phase === 'Check-in aberto' || phase === 'Em andamento') {
    return 'lime';
  }
  if (phase === 'Resultado') {
    return 'orange';
  }
  return phase === 'Agendada' ? 'blue' : 'default';
}

function MatchDetail() {
  const nav = useNav();
  const { palette } = useTheme();
  const { matches, session, ratings, primaryFormatId, profile } = useApp();
  const matchId = typeof nav.params.matchId === 'string' ? nav.params.matchId : null;
  const stored = matchId ? (matches.find((item) => item.id === matchId) ?? null) : null;
  const [detail, setDetail] = useState<MatchSummary | null>(null);
  const [detailFailed, setDetailFailed] = useState(false);
  const [result, setResult] = useState<ResultView | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const match = detail ?? stored;
  const closedLobbyName = useClosedLobbyName(session?.accessToken, match?.closed_lobby_id);
  const reload = useCallback(() => {
    if (!matchId || !session) {
      return;
    }
    api.results
      .get(session.accessToken, matchId)
      .then(setResult)
      .catch(() => undefined);
    api.matches
      .get(session.accessToken, matchId)
      .then((value) => {
        setDetail(value);
        setDetailFailed(false);
      })
      .catch(() => setDetailFailed(true));
  }, [matchId, session]);
  useEffect(() => {
    reload();
  }, [reload]);
  useScreenFocus('match-detail', reload);
  useActiveInterval(() => setNow(Date.now()), 30_000, !!match);

  if (!matchId || !session) {
    return <MatchNotFound />;
  }
  if (!match) {
    if (detailFailed) {
      return <MatchNotFound />;
    }
    return (
      <Page brandHeader title="Partida">
        <SkeletonSwap loading skeleton={<LoadingState label="Abrindo a partida." variant="list" />}>
          {null}
        </SkeletonSwap>
      </Page>
    );
  }

  const rating = primaryFormatId ? ratings[primaryFormatId] : undefined;
  const matchElo = eloFromProgress(
    rating?.division ?? null,
    rating?.progress ?? null,
    !!rating?.provisional,
  );
  const participants = match.participants ?? [];
  const teamA = participants.filter((item) => item.team === 1);
  const teamB = participants.filter((item) => item.team === 2);
  const outcome = result?.final_result ?? null;
  const myTeam =
    participants.find((item) => item.user_id === (profile?.user_id ?? session.userId))?.team ??
    null;
  const myParticipant =
    participants.find((item) => item.user_id === (profile?.user_id ?? session.userId)) ?? null;
  const someoneWon = outcome === 'TEAM_1' || outcome === 'TEAM_2';
  const won = someoneWon && myTeam != null && outcome === `TEAM_${myTeam}`;
  const lost = someoneWon && myTeam != null && !won;
  const phase = matchPhase(match, now);
  const headline = won
    ? 'VITÓRIA'
    : lost
      ? 'DERROTA'
      : outcome === 'DRAW'
        ? 'EMPATE'
        : outcome
          ? 'ENCERRADA'
          : phase.toUpperCase();
  const checkIn = matchCheckInState(match, myParticipant, now);
  const presenceConfirmed =
    checkIn === 'confirmed' || isMatchPresenceConfirmed(match, myParticipant);
  const showCheckIn = ['PENDING_CONFIRMATION', 'READY', 'IN_PROGRESS'].includes(match.state);
  const checkInDeadline = matchCheckInDeadline(match, myParticipant?.is_substitute === true);
  const honorStatus = honorWindowStatus(match);
  const honorDone = !!honorRecordFor(match.id);
  // Volta de fato à lista: desempilha quando há pilha e usa a raiz de Partidas
  // em deep link, sem depender de uma rota de histórico.
  const backToMatches = () => {
    if (nav.canGoBack) {
      nav.back();
      return;
    }
    nav.reset('matches');
  };
  const footerLinks: { label: string; go: string | null }[] = [
    ...(canContestResult(result) ? [{ label: 'Contestar resultado', go: 'dispute' }] : []),
    { label: 'Compartilhar', go: null },
    { label: 'Suporte', go: 'support' },
  ];
  return (
    <Page
      brandHeader
      rightNode={<IconBtn icon="share" label="Compartilhar" modal="share" />}
      footer={
        <View style={{ gap: 12 }}>
          <Btn tone="ghost" onPress={backToMatches}>
            Voltar às partidas
          </Btn>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            {footerLinks.map((item) => (
              <Pressable
                key={item.label}
                onPress={() => {
                  if (item.go) {
                    nav.go(item.go, { matchId: match.id });
                    return;
                  }
                  nav.openModal('share');
                }}
                accessibilityRole="button"
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
              >
                <Text
                  style={{
                    fontSize: 12.5,
                    lineHeight: 17,
                    fontWeight: '500',
                    color: palette.muted,
                  }}
                >
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      }
    >
      <View style={{ gap: 12, paddingTop: 2 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <Kicker tone="ink">
            {`${outcome ? 'Resultado' : 'Partida'} · ${matchOriginDetailLabel(match, closedLobbyName)}`}
          </Kicker>
          <Badge tone={matchPhaseTone(phase)}>{phase}</Badge>
        </View>

        {matchElo.barPercent != null ? (
          <View style={{ marginTop: -2 }}>
            <Progress value={matchElo.barPercent} height={4} trackColor={palette.line} />
          </View>
        ) : null}

        <View style={{ gap: 4, paddingVertical: 4 }}>
          <Text
            numberOfLines={2}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.1}
            style={{
              fontFamily: displayFamily,
              fontSize: 54,
              lineHeight: 50,
              letterSpacing: -1.2,
              textTransform: 'uppercase',
              color: won ? palette.limeDeep : palette.ink,
            }}
          >
            {headline}
          </Text>
          {someoneWon || outcome === 'DRAW' ? (
            <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '500', color: palette.muted }}>
              {someoneWon
                ? `${outcome === 'TEAM_1' ? 'Time A' : 'Time B'} venceu a partida.`
                : 'A partida terminou empatada.'}
            </Text>
          ) : null}
        </View>
      </View>

      <CourtInfoCard
        court={match.court}
        startsAt={match.scheduled_start_at}
        endsAt={match.scheduled_end_at}
        token={session.accessToken}
      />

      {showCheckIn ? (
        <>
          <TimerCard
            label={
              myParticipant?.is_substitute ? 'Prazo de check-in do substituto' : 'Prazo de check-in'
            }
            value={timeOnly(checkInDeadline)}
            note={`abre às ${timeOnly(match.check_in_opens_at)}`}
            tone={presenceConfirmed ? 'done' : checkIn === 'closed' ? 'late' : 'on'}
          />
          {presenceConfirmed ? (
            <Notice tone="green" icon="check">
              Presença confirmada
            </Notice>
          ) : checkIn === 'available' ? (
            <Btn
              tone="primary"
              icon="check"
              onPress={() => nav.go('checkin-presence', { matchId: match.id })}
            >
              Confirmar presença
            </Btn>
          ) : checkIn === 'not_open' ? (
            <InlineNotice tone="blue" icon="clock">
              {`Check-in abre às ${timeOnly(match.check_in_opens_at)}.`}
            </InlineNotice>
          ) : checkIn === 'closed' ? (
            <InlineNotice tone="blue" icon="clock">
              Check-in encerrado.
            </InlineNotice>
          ) : match.state === 'PENDING_CONFIRMATION' && match.my_status !== 'confirmed' ? (
            <Btn tone="primary" onPress={() => nav.go('lobby-t1', { matchId: match.id })}>
              Confirmar participação
            </Btn>
          ) : null}
        </>
      ) : null}

      {honorStatus === 'open' && !honorDone ? (
        <Card tone="flat" padding={16}>
          <Row between gap={8}>
            <Badge tone="lime">ATÉ 2</Badge>
            <Txt variant="tiny">Janela de 48 h após a partida</Txt>
          </Row>
          <Txt variant="h3" style={{ marginTop: 8 }}>
            Honre quem jogou bem
          </Txt>
          <Txt variant="tiny" style={{ marginTop: 4 }}>
            Escolha até 2 jogadores, colegas ou adversários. Um único tipo de honra, sem contagem
            pública.
          </Txt>
          <Btn
            small
            block={false}
            tone="primary"
            onPress={() => nav.go('honor', { matchId: match.id })}
          >
            Honrar jogadores · até 2
          </Btn>
        </Card>
      ) : null}

      <View style={{ gap: 16, borderTopWidth: 1, borderTopColor: palette.line, paddingTop: 16 }}>
        {[
          { label: 'Time A', list: teamA, winner: someoneWon && outcome === 'TEAM_1' },
          { label: 'Time B', list: teamB, winner: someoneWon && outcome === 'TEAM_2' },
        ].map((team) => (
          <View
            key={team.label}
            style={{
              paddingLeft: 12,
              borderLeftWidth: 2,
              borderLeftColor: team.winner ? palette.ink : palette.line,
              gap: 2,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  lineHeight: 15,
                  fontWeight: '800',
                  letterSpacing: 1.2,
                  textTransform: 'uppercase',
                  color: team.winner ? palette.ink : palette.muted,
                }}
              >
                {`${team.label}${team.winner ? ' · vencedor' : ''}`}
              </Text>
              <Text
                style={{
                  fontSize: 12,
                  lineHeight: 16,
                  color: palette.muted,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {`${team.list.length} ${team.list.length === 1 ? 'jogador' : 'jogadores'}`}
              </Text>
            </View>
            {team.list.length ? (
              team.list.map((item) => {
                const presence = participantPresence(item);
                return (
                  <PlayerRow
                    key={item.user_id}
                    name={item.display_name ?? 'Jogador'}
                    role={item.is_substitute ? 'Suplente' : item.level}
                    identity={identityFromSeed(item.user_id)}
                    avatarUrl={item.avatar_url}
                    badge={
                      <Badge
                        tone={
                          presence === 'presente'
                            ? 'green'
                            : presence === 'ausente'
                              ? 'red'
                              : 'default'
                        }
                      >
                        {participantPresenceLabel(presence)}
                      </Badge>
                    }
                  />
                );
              })
            ) : (
              <Txt variant="tiny" style={{ marginTop: 4 }}>
                Elenco ainda não definido
              </Txt>
            )}
          </View>
        ))}
      </View>
    </Page>
  );
}

function BookingPayment() {
  const nav = useNav();
  const { session, bookings, loadBookings, loadWallet, wallet } = useApp();
  const bookingId = typeof nav.params.bookingId === 'string' ? nav.params.bookingId : null;
  const [booking, setBooking] = useState<Booking | null>(
    bookings.find((item) => item.id === bookingId) ?? null,
  );
  const [loading, setLoading] = useState(!booking);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);

  const reload = async () => {
    if (!session || !bookingId) {
      return null;
    }
    const result = await api.bookings.get(session.accessToken, bookingId);
    setBooking(result);
    return result;
  };

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload()
      .catch(() => {
        if (active) {
          setFailed(true);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId, session]);

  // `participant_id` da cobrança é o id da vaga (BookingParticipant.id), não o userId.
  const ownParticipant =
    booking?.participants.find((item) => item.user_id === session?.userId) ?? null;
  const payment: BookingPaymentData | null = ownParticipant
    ? (booking?.payments.find((item) => item.participant_id === ownParticipant.id) ?? null)
    : null;
  const state = payment ? paymentState(payment.status, payment.provider_status) : 'pending';

  useEffect(() => {
    if (!session || !booking || !payment || state !== 'pending') {
      return;
    }
    let active = true;
    const timer = setInterval(() => {
      api.bookings
        .syncPayment(session.accessToken, booking.id, payment.id)
        .then(() => reload())
        .catch(() => undefined);
    }, 7000);
    return () => {
      active = false;
      clearInterval(timer);
      void active;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booking?.id, payment?.id, session, state]);

  const refresh = async () => {
    if (!session || !booking || !payment || refreshing) {
      return;
    }
    setRefreshing(true);
    try {
      await api.bookings.syncPayment(session.accessToken, booking.id, payment.id);
      await reload();
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'payer_email_required') {
        nav.go('payment-email');
        return;
      }
      nav.toast('Não foi possível consultar o pagamento.');
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (state === 'paid') {
      loadBookings().catch(() => undefined);
      loadWallet({ force: true }).catch(() => undefined);
    }
  }, [loadBookings, loadWallet, state]);

  if (loading) {
    return (
      <Page brandHeader title="Pagamento da reserva">
        <SkeletonSwap
          loading
          skeleton={<LoadingState label="Buscando a cobrança da reserva." variant="cards" />}
        >
          {null}
        </SkeletonSwap>
      </Page>
    );
  }

  if (failed || !booking) {
    return (
      <Page brandHeader title="Pagamento da reserva">
        <StateScreen
          icon="wifi-off"
          title="Não foi possível carregar a reserva"
          text="Verifique a conexão e tente novamente."
          actions={
            <Btn tone="primary" back>
              Voltar
            </Btn>
          }
        />
      </Page>
    );
  }

  if (!payment) {
    return (
      <Page brandHeader title="Pagamento da reserva">
        <EmptyState
          title="Nenhuma cobrança aberta"
          text="Sua vaga não tem Pix pendente. Se a quadra abrir uma cobrança, ela aparece aqui."
          actions={
            <>
              <Btn tone="primary" onPress={() => loadBookings().catch(() => undefined)}>
                Atualizar
              </Btn>
              <Btn tone="ghost" go="booking-history">
                Minhas reservas
              </Btn>
            </>
          }
        />
      </Page>
    );
  }

  return (
    <Page brandHeader title="Pagamento da reserva">
      <SkeletonSwap
        loading={false}
        skeleton={<LoadingState label="Buscando a cobrança da reserva." variant="cards" />}
      >
        <Card>
          <Txt variant="h3">{booking.organization_venue_name}</Txt>
          <Txt variant="tiny" style={{ marginTop: 4 }}>
            {zonedShortDateTime(booking.starts_at, booking.timezone)} · {booking.venue_space_name}
          </Txt>
          <Row between style={{ marginTop: 10 }}>
            <Txt variant="tiny">Sua vaga</Txt>
            <Txt variant="num" style={{ fontSize: 28 }}>
              {cents(payment.amount_cents)}
            </Txt>
          </Row>
          {ownParticipant ? (
            <>
              <Row between style={{ marginTop: 8 }}>
                <Txt variant="tiny">Valor da quadra</Txt>
                <Txt variant="num">{cents(ownParticipant.space_charge_cents)}</Txt>
              </Row>
              <Row between style={{ marginTop: 6 }}>
                <Txt variant="tiny">Taxa de 20%</Txt>
                <Txt variant="num">{cents(ownParticipant.fee_charge_cents)}</Txt>
              </Row>
            </>
          ) : null}
          <View style={{ marginTop: 10 }}>
            <TicketBalance balance={wallet?.balance ?? null} variant="row" />
          </View>
        </Card>
        <PaymentPix
          payment={payment}
          purchaseStatus={payment.status}
          amountCents={payment.amount_cents}
          onRefresh={refresh}
          refreshing={refreshing}
        />
        {state === 'paid' ? (
          <>
            <Notice tone="green" icon="check">
              Pagamento confirmado. Sua vaga está garantida.
            </Notice>
            <Btn tone="primary" go="booking-history">
              Ver minhas reservas
            </Btn>
          </>
        ) : state === 'expired' || state === 'failed' ? (
          <Notice tone="orange" icon="alert">
            O Pix da reserva expirou ou não foi concluído. Fale com a quadra ou com o suporte para
            reabrir a cobrança.
          </Notice>
        ) : (
          <Notice tone="blue" icon="wallet">
            A reserva será confirmada após o pagamento. A tela atualiza automaticamente.
          </Notice>
        )}
      </SkeletonSwap>
    </Page>
  );
}

function BookingHistory() {
  const nav = useNav();
  const { bookings, loadBookings } = useApp();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    loadBookings()
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [loadBookings]);
  const rows = bookings.map((booking) => ({
    id: booking.id,
    date: zonedDateOnly(booking.starts_at, booking.timezone),
    venue: booking.organization_venue_name,
    space: booking.venue_space_name,
    format: booking.format_name,
    band: booking.band_label,
    status: booking.status,
    note:
      booking.tickets_per_seat != null
        ? `${booking.tickets_per_seat} ingressos/vaga`
        : `${booking.seats} vagas`,
  }));
  const toneFor = (status: string) => {
    if (['CONFIRMED', 'COMPLETED'].includes(status)) return 'green' as const;
    if (['PAYMENT_PENDING', 'PENDING_CONFIRMATION'].includes(status)) return 'orange' as const;
    if (['DECLINED', 'EXPIRED', 'CANCELLED'].includes(status)) return 'red' as const;
    return 'default' as const;
  };
  if (loading) {
    return (
      <Page brandHeader title="Reservas">
        <SkeletonSwap
          loading
          skeleton={<LoadingState label="Buscando suas reservas." variant="list" />}
        >
          {null}
        </SkeletonSwap>
      </Page>
    );
  }
  if (rows.length === 0) {
    return (
      <Page brandHeader title="Reservas">
        <SkeletonSwap
          loading={false}
          skeleton={<LoadingState label="Buscando suas reservas." variant="list" />}
        >
          <EmptyState
            title="Nenhuma reserva ainda"
            text="Quando você solicitar uma quadra, a reserva aparece aqui com status e comprovantes."
          />
        </SkeletonSwap>
      </Page>
    );
  }
  return (
    <Page brandHeader title="Reservas">
      <SkeletonSwap
        loading={false}
        skeleton={<LoadingState label="Buscando suas reservas." variant="list" />}
      >
        <CardList>
          {rows.map((row, index) => (
            <ListRow
              key={row.id}
              last={index === rows.length - 1}
              onPress={() => nav.go('booking-t1t2', { bookingId: row.id })}
            >
              <View style={{ flex: 1 }}>
                <Row between>
                  <Text style={{ fontSize: 14, fontWeight: '800' }}>{row.venue}</Text>
                  <Txt variant="tiny">{row.date}</Txt>
                </Row>
                <Txt variant="tiny">
                  {row.space}
                  {row.format ? ` · ${row.format}` : ''}
                </Txt>
                <Txt variant="tiny">
                  {row.band ?? 'Faixa a definir'} · {row.note}
                </Txt>
              </View>
              <Badge tone={toneFor(row.status)}>{bookingStatusLabel(row.status)}</Badge>
            </ListRow>
          ))}
        </CardList>
        <Btn tone="ghost" go="refund-tickets">
          Reembolsos
        </Btn>
      </SkeletonSwap>
    </Page>
  );
}

export const venueScreens: ScreenDef[] = [
  { id: 'venues', tab: 'explorar', parent: 'explore', render: () => <Venues /> },
  { id: 'venue-detail', tab: 'jogar', render: () => <VenueDetail /> },
  { id: 'booking-request', tab: 'jogar', render: () => <BookingRequest /> },
  { id: 'booking-t1t2', tab: 'jogar', render: () => <BookingT1T2 /> },
  { id: 'booking-confirmed', tab: 'jogar', render: () => <BookingConfirmed /> },
  { id: 'booking-payment', tab: 'jogar', render: () => <BookingPayment /> },
  { id: 'booking-declined', tab: 'jogar', render: () => <BookingDeclined /> },
  { id: 'booking-expired', tab: 'jogar', render: () => <BookingExpired /> },
  { id: 'cancel-cutoff', tab: 'jogar', hidden: true, render: () => <CancelCutoff /> },
  { id: 'cancel-closed', tab: 'jogar', hidden: true, render: () => <CancelClosed /> },
  { id: 'checkin-presence', tab: 'jogar', render: () => <CheckinPresence /> },
  { id: 'match-adapt', tab: 'jogar', hidden: true, render: () => <MatchAdapt /> },
  { id: 'substitutes', tab: 'jogar', render: () => <Substitutes /> },
  { id: 'substitute-called', tab: 'jogar', render: () => <SubstituteCalled /> },
  { id: 'report-result', tab: 'jogar', render: () => <ReportResult /> },
  { id: 'result-second-round', tab: 'jogar', render: () => <ResultSecondRound /> },
  { id: 'dispute', tab: 'jogar', render: () => <Dispute /> },
  { id: 'result-review', tab: 'jogar', render: () => <ResultReview /> },
  { id: 'matches', tab: 'partidas', render: () => <Matches /> },
  { id: 'match-detail', tab: 'partidas', immersive: true, render: () => <MatchDetail /> },
  { id: 'honor', tab: 'partidas', immersive: true, render: () => <HonorScreen /> },
  { id: 'booking-history', tab: 'perfil', render: () => <BookingHistory /> },
];
