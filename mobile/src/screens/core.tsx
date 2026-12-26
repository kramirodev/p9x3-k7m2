import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  AppState,
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Location from 'expo-location';

import { api, ApiError, describeApiError, newIdempotencyKey } from '../api/client';
import { subscribeLobby, subscribeRealtime } from '../api/realtime';
import { useEntryPerf } from '../perf/useEntryPerf';
import type { MatchSummary, PublicPlayer, VisualIdentity, VisualItem } from '../api/types';
import { useApp } from '../state/app';
import { avatarUrlForUser } from '../state/avatar';
import { useNav, useTheme } from '../state/context';
import {
  avatarTargetFor,
  canRequestFriendship,
  equippedBadgeNames,
  friendSearchPrefill,
  profileBioText,
  profileClanName,
  profileMainSportLabel,
  profileTagForCard,
  profileTagLabel,
  publicCardFields,
  publicProfileStatus,
  publicProfileStatusLabel,
  ratingForFormat,
} from '../state/profileState';
import { initialMainFormatId, mainFormatToSubmit } from '../state/profileEdit';
import { consumePendingQueueIntent } from '../state/queueIntent';
import { friendErrorCopy } from '../state/socialState';
import {
  lobbyCreateFailure,
  rememberLobbyForUser,
  type LobbyCreateFailure,
} from '../state/lobbies';
import { activeLobbyIdForInvite, lobbyInviteErrorCopy } from '../state/lobbyInvites';
import { matchOriginLabel } from '../state/matchOrigin';
import {
  matchConfirmedCountLabel,
  matchCounts,
  matchParticipantCountLabel,
} from '../state/matchList';
import { matchFoundFormatLabel, matchFoundPlaceLabel } from '../state/ceremonies';
import { missionCeremonyAnnouncement, missionTitle } from '../state/progression';
import {
  levelPercent,
  levelProgressLabel,
  seasonSnapshot,
  trailSummary,
} from '../state/trailSummary';
import { BETA_COURT_MODAL_ID } from '../state/betaCourt';
import { useActiveInterval } from '../state/useActiveInterval';
import { useClosedLobbyName } from '../state/useClosedLobbyName';
import { useScreenFocus } from '../state/useScreenFocus';
import { IdentityBadge } from '../ui/IdentityBadge';
import { emotePlainText } from '../ui/emote';
import { catalogVersionOf, identityFromSeed, visualItems } from '../ui/identity';
import {
  lobbyChatErrorCopy,
  lobbyChatMessageFromEvent,
  lobbyChatResultAction,
  lobbyChatRowFromMessage,
  lobbyChatRowsFromMessages,
  lobbyChatSenderName,
  lobbyChatTrimmedBody,
  markLobbyChatSendFailed,
  markLobbyChatSendRetrying,
  mergeLobbyChatRows,
  reconcileLobbyChatSend,
  insertLobbyChatRow,
  LOBBY_CHAT_MESSAGE_MAX,
  type LobbyChatRow,
} from '../state/lobbyChat';
import { AddWindowSheet } from '../ui/AddWindowSheet';
import {
  availabilityFailureMessage,
  availabilityProblem,
  formatWindowLabel,
  removeWindowAt,
  type AvailabilityWindow,
} from '../ui/availability';
import { DateField } from '../ui/DateField';
import { TimeField } from '../ui/TimeField';
import { TutorialAnchor } from '../ui/tutorialAnchors';
import { NotificationBell } from '../ui/NotificationBell';
import { TicketBalance } from '../ui/TicketBalance';
import { KeyBalance } from '../ui/KeyBalance';
import { MatchFoundScene, type MatchFoundPlayer } from '../ui/MatchFoundScene';
import { CourtInfoCard } from '../ui/CourtInfoCard';
import { courtPlaceLabel } from '../ui/courtInfo';
import {
  Badge,
  Btn,
  BtnRow,
  Card,
  CardHeader,
  CardList,
  Chip,
  ChipRow,
  EmptyState,
  Field,
  IconBtn,
  Input,
  Kv,
  ListIcon,
  ListRow,
  LoadingState,
  Notice,
  Page,
  Photo,
  PhotoCap,
  Pill,
  Progress,
  Range,
  Row,
  StateScreen,
  TeamCard,
  TextBtn,
  TimerCard,
  Txt,
} from '../ui/kit';
import { Kicker, ScreenHero, SectionTitle } from '../ui/editorial';
import {
  countdown,
  dateKeyToLocalDate,
  dateOnly,
  divisionLabel,
  formatSeasonCountdown,
  localDateToKey,
  number,
  roundUpTimeSlot,
  shortDate,
  shortDateTime,
  timeOnly,
} from '../ui/datetime';
import { Text } from '../ui/text';
import { MissionFillBar, useMissionCompletion } from '../ui/MissionCompletion';
import { displayFamily } from '../ui/theme';
import { tierLabel } from '../ui/TierEmblem';
import {
  CardShareSheet,
  STORY_LAYOUT_HEIGHT,
  STORY_LAYOUT_WIDTH,
  StoryShareCard,
} from '../ui/CardShareSheet';
import { CardThemePicker } from '../ui/CardThemePicker';
import { SkeletonSwap } from '../ui/SkeletonTransition';
import { HomeLoadingSpinner } from '../ui/HomeLoadingSpinner';
import { profileCardSeasonLabel } from '../ui/profileCardModel';
import { seasonPassCoversQueueLobby } from '../ui/seasonPass';
import { ProfileCard, type ProfileCardData } from '../ui/ProfileCard';
import { PlayerAvatar } from '../ui/PlayerAvatar';
import { AvatarSheet } from '../ui/AvatarSheet';
import type { ScreenDef } from './types';
import { QueueScreen, QueueSearch } from './queue';
import { LobbyKeysScreen } from './keys';
import { RegionCep } from './regionCep';
import { Icon } from '../ui/icons';

const TICKET_PURCHASE_DISABLED_TEXT =
  'A compra de pacotes está desativada. A assinatura do Passe JOGA substitui os pacotes de ingressos; seus ingressos e o crédito legado continuam válidos.';

function toastError(nav: { toast: (message: string) => void }, error: unknown) {
  if (error instanceof ApiError) {
    const map: Record<string, string> = {
      network_unavailable: 'Sem conexão. Tente novamente.',
      request_timeout: 'A conexão demorou demais. Tente novamente.',
      region_required: 'Defina sua região antes de entrar na fila.',
      sport_profile_required: 'Escolha uma modalidade no seu perfil.',
      already_queued: 'Você já está em uma fila.',
      ranked_restricted: 'Ranqueada indisponível no momento.',
      invalid_format: 'Formato indisponível.',
      format_not_found: 'Formato indisponível.',
      main_format_not_in_profile: 'Escolha um esporte que esteja nas suas modalidades.',
      forbidden: 'Ação não permitida.',
      ticket_purchase_disabled: TICKET_PURCHASE_DISABLED_TEXT,
    };
    if (map[error.code]) {
      nav.toast(map[error.code]);
      return;
    }
    if (error.status === 0) {
      nav.toast('Sem conexão. Tente novamente.');
      return;
    }
    // Não mascara respostas inesperadas: status, código e corpo ficam no relatório.
    if (__DEV__) {
      console.warn('Resposta inesperada da API', describeApiError(error));
    }
    nav.toast(`Falha inesperada (${error.status} · ${error.code}).`);
  } else {
    nav.toast('Não foi possível concluir a ação.');
  }
}

function errorDetail(error: unknown): string {
  if (error instanceof ApiError) {
    const map: Record<string, string> = {
      network_unavailable: 'Sem conexão. Tente novamente.',
      request_timeout: 'A conexão demorou demais. Tente novamente.',
      format_not_found: 'Formato indisponível. Atualize suas modalidades e tente de novo.',
      main_format_not_in_profile: 'Escolha um esporte que esteja nas suas modalidades.',
      invalid_visual_item: 'Item de identidade inválido.',
      visual_item_locked: 'Este item ainda não está liberado.',
      ticket_purchase_disabled: TICKET_PURCHASE_DISABLED_TEXT,
    };
    if (map[error.code]) {
      return map[error.code];
    }
    if (error.status === 0) {
      return 'Sem conexão. Tente novamente.';
    }
    return `Falha inesperada (${describeApiError(error)}).`;
  }
  return 'Não foi possível concluir a ação.';
}

function Home() {
  const nav = useNav();
  const { palette } = useTheme();
  const {
    wallet,
    progress,
    track,
    matches,
    missions,
    missionDone,
    ackMissionDone,
    hydrated,
    session,
    queue,
    catalog,
    cacheFailed,
    lobbyKeysBalance,
    refreshLobbyKeys,
    refreshCore,
  } = useApp();
  const [now, setNow] = useState(() => Date.now());
  const snapshot = seasonSnapshot(track, progress);
  const trail = trailSummary(track, snapshot.level, snapshot.xp, snapshot.nextXp);
  useActiveInterval(() => setNow(Date.now()), 60_000);
  useEntryPerf('home', !session || hydrated);
  useEffect(() => {
    if (!session || !hydrated || lobbyKeysBalance !== null) {
      return;
    }
    // O bootstrap já trouxe o saldo no mesmo round trip da home; quando o
    // bloco veio indisponível (ou o backend é antigo), relê a rota detalhada.
    void refreshLobbyKeys();
  }, [session, hydrated, lobbyKeysBalance, refreshLobbyKeys]);
  // Ao voltar para a Home (ex.: depois de criar/cancelar lobby ou indicação),
  // relê o saldo confirmado; só uma mudança real gera keyEvent.
  useScreenFocus('home', () => {
    if (session && hydrated) {
      void refreshLobbyKeys();
    }
  });
  const coreCacheFailed = ['profile', 'wallet', 'season', 'matches', 'notifications', 'queue'].some(
    (name) => cacheFailed[name],
  );
  const nextMatch = matches.find(
    (match) => !['CANCELLED', 'EXPIRED', 'FINALIZED', 'VOIDED'].includes(match.state),
  );
  const start = nextMatch ? new Date(nextMatch.scheduled_start_at) : null;
  // Nível 0 é o nível real de uma conta nova. Só `null` é ausência de dado.
  const level = trail.level;
  const levelText = !hydrated
    ? 'Nível carregando…'
    : level != null
      ? levelProgressLabel(trail, number)
      : 'Nível —';
  const levelProgress = levelPercent(trail);
  const tier = progress?.tier ?? 'Bronze';
  const xp = progress?.xp_total ?? 0;
  const maxLevelXp = track?.levels[track.levels.length - 1]?.xp_required ?? 4500;
  const percent = Math.min(100, Math.round((xp / Math.max(1, maxLevelXp)) * 100));
  const daysLeft = progress
    ? Math.max(0, Math.ceil((new Date(progress.season.ends_at).getTime() - now) / 86_400_000))
    : 0;
  const mission = missions[0];
  // A área de missão da Home só consome a fila quando a Home é o topo; assim
  // a Home montada sob Missões/Temporada não anima nem confirma o evento.
  const homeFocused = nav.id === 'home';
  const pendingEvent = homeFocused && missionDone ? missionDone : null;
  const pendingMission = pendingEvent
    ? missions.find((item) => item.code === pendingEvent.code)
    : undefined;
  const displayedMission = pendingMission ?? mission;
  const activeMissionEvent =
    pendingEvent && pendingMission && pendingMission.completed ? pendingEvent : null;
  const missionRatio = displayedMission
    ? Math.min(1, Math.max(0, displayedMission.progress / Math.max(1, displayedMission.target)))
    : 0;
  const {
    fill: missionFill,
    displayedXp: missionXp,
    active: missionActive,
  } = useMissionCompletion({
    eventId: activeMissionEvent?.id ?? null,
    code: displayedMission?.code ?? '',
    xp: activeMissionEvent?.xp ?? displayedMission?.xp_reward ?? 0,
    ratio: displayedMission?.completed ? 1 : missionRatio,
    onDone: ackMissionDone,
  });
  const queueEntry = queue[0];
  const formatLabelFor = (formatId?: string) => {
    if (!formatId) {
      return null;
    }
    for (const sport of catalog) {
      const format = sport.formats.find((item) => item.id === formatId);
      if (format) {
        return format.name;
      }
    }
    return null;
  };
  const stateLabel = nextMatch
    ? nextMatch.state === 'PENDING_CONFIRMATION'
      ? 'Confirmar presença'
      : nextMatch.state === 'RESULT_PENDING' || nextMatch.state === 'DISPUTED'
        ? 'Resultado pendente'
        : 'Aguardando presença'
    : 'Sem partida agendada';
  // Contagem real: `participant_count`/`confirmed_count` quando o servidor
  // manda, senão a lista de participantes. Sem dado nenhum, "—", nunca zero.
  const matchCount = matchCounts(nextMatch);
  const playersLabel =
    matchCount.total == null ? '— jogadores' : matchParticipantCountLabel(nextMatch);
  const confirmedLabel = matchConfirmedCountLabel(nextMatch) ?? 'Confirmados: —';
  const queueMinutes = queueEntry
    ? Math.max(0, Math.floor((now - new Date(queueEntry.created_at).getTime()) / 60_000))
    : 0;
  const bellNode = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <TicketBalance
        balance={wallet?.balance ?? null}
        variant="pill"
        onPressIdle={() => nav.go('wallet')}
      />
      <KeyBalance
        balance={lobbyKeysBalance}
        variant="pill"
        onPressIdle={() => nav.go('lobby-keys')}
      />
      <NotificationBell />
    </View>
  );
  const homeLoading = Boolean(session && !hydrated);
  return (
    <Page brandHeader rightNode={bellNode}>
      <SkeletonSwap loading={homeLoading} skeleton={<HomeLoadingSpinner />}>
        {coreCacheFailed ? (
          <View style={{ gap: 8 }}>
            <Notice tone="orange" icon="wifi-off">
              Sem conexão agora. Mostrando os dados salvos neste aparelho; alguns números podem
              estar desatualizados.
            </Notice>
            <Btn small block={false} tone="ghost" onPress={() => void refreshCore({ force: true })}>
              Tentar atualizar
            </Btn>
          </View>
        ) : null}
        <ScreenHero
          art="home"
          artWidth={225}
          artHeight={238}
          title={nextMatch ? 'PRÓXIMA\nPARTIDA' : 'CHAMA,\nJOGA.'}
          titleLines={2}
          titleWidth="60%"
          titleSize={62}
          kickerTone={queueEntry ? 'brand' : 'muted'}
          kicker={
            queueEntry
              ? `Fila ativa · ${formatLabelFor(queueEntry.format_id) ?? 'Partida'} · ${queueMinutes} min`
              : start
                ? `Agenda · ${shortDate(start)} ${timeOnly(start)}`
                : 'Agenda · livre'
          }
          actions={
            <TutorialAnchor
              id="home-search"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}
            >
              <Btn
                small
                block={false}
                onPress={() => {
                  if (!nextMatch) {
                    nav.go('queue', { mode: 'casual' });
                    return;
                  }
                  if (nextMatch.state === 'PENDING_CONFIRMATION') {
                    nav.go('lobby-t1', { matchId: nextMatch.id });
                    return;
                  }
                  nav.go('checkin-pre', { matchId: nextMatch.id });
                }}
              >
                {nextMatch ? 'Confirmar' : 'Buscar partida'}
              </Btn>
              {nextMatch ? (
                <Btn
                  small
                  block={false}
                  tone="ghost"
                  onPress={() => nav.go('lobby-detail', { matchId: nextMatch.id })}
                >
                  Detalhes
                </Btn>
              ) : null}
            </TutorialAnchor>
          }
        />

        {nextMatch ? (
          <View style={{ gap: 12 }}>
            <SectionTitle right={<Badge tone="lime">{stateLabel}</Badge>}>
              Sua próxima partida
            </SectionTitle>
            <Card padding={16} onPress={() => nav.go('lobby-detail', { matchId: nextMatch.id })}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text
                    style={{
                      fontSize: 11,
                      lineHeight: 15,
                      fontWeight: '800',
                      letterSpacing: 0.4,
                      textTransform: 'uppercase',
                      color: palette.limeDeep,
                    }}
                  >
                    {queueEntry ? (formatLabelFor(queueEntry.format_id) ?? 'Partida') : 'Partida'}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{ fontSize: 15, lineHeight: 21, fontWeight: '800', color: palette.ink }}
                  >
                    {start ? `${shortDate(start)} · ${timeOnly(start)}` : 'Partida agendada'}
                  </Text>
                  <Text style={{ fontSize: 13, lineHeight: 18, color: palette.muted }}>
                    {`Check-in ${countdown(nextMatch.check_in_opens_at)}`}
                  </Text>
                </View>
                <View
                  style={{
                    paddingHorizontal: 11,
                    paddingVertical: 6,
                    borderRadius: 999,
                    backgroundColor: palette.surface,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      lineHeight: 14,
                      fontWeight: '800',
                      color: palette.ink,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {playersLabel}
                  </Text>
                </View>
              </View>
              <View
                style={{
                  marginTop: 12,
                  paddingTop: 10,
                  borderTopWidth: 1,
                  borderTopColor: palette.line,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    lineHeight: 18,
                    fontWeight: '700',
                    color: palette.ink,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {confirmedLabel}
                </Text>
                <Text style={{ fontSize: 13, lineHeight: 18, color: palette.muted }}>
                  {`Check-in às ${timeOnly(nextMatch.check_in_opens_at)}`}
                </Text>
              </View>
            </Card>
          </View>
        ) : (
          <Card padding={20} style={{ gap: 10 }}>
            <Badge>Sem partida agendada</Badge>
            <Text style={{ fontSize: 15, lineHeight: 21, fontWeight: '800', color: palette.ink }}>
              Nenhuma partida marcada para hoje.
            </Text>
            <Text style={{ fontSize: 13, lineHeight: 18, color: palette.muted }}>
              Entre na fila ou escolha uma quadra aberta perto de você.
            </Text>
          </Card>
        )}

        <Card padding={16} style={{ gap: 10 }}>
          <Row between top gap={12}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text
                style={{
                  fontSize: 11,
                  lineHeight: 15,
                  fontWeight: '800',
                  letterSpacing: 0.4,
                  textTransform: 'uppercase',
                  color: palette.limeDeep,
                }}
              >
                Sua trilha
              </Text>
              <Text style={{ fontSize: 15, lineHeight: 21, fontWeight: '800', color: palette.ink }}>
                {levelText}
              </Text>
              {levelProgress != null && trail.nextLevel != null ? (
                <View style={{ gap: 5, marginTop: 2 }}>
                  <Progress value={levelProgress} height={4} trackColor={palette.lineStrong} />
                  <Text
                    style={{
                      fontSize: 12,
                      lineHeight: 16,
                      color: palette.muted,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {trail.xpToNext != null
                      ? `Faltam ${number(trail.xpToNext)} XP para o nível ${trail.nextLevel}`
                      : `Próximo nível: ${trail.nextLevel}`}
                  </Text>
                </View>
              ) : null}
              <Text style={{ fontSize: 13, lineHeight: 18, color: palette.muted }}>
                {trail.reward
                  ? `${trail.rewardAvailable ? 'Recompensa disponível' : 'Próxima recompensa'}: ${trail.reward}`
                  : trail.complete
                    ? 'Temporada completa'
                    : 'Veja sua próxima recompensa'}
              </Text>
            </View>
            <Btn small block={false} onPress={() => nav.go('season-track')}>
              Abrir trilha
            </Btn>
          </Row>
          <TextBtn muted onPress={() => nav.reset('season')}>
            Temporada e Passe →
          </TextBtn>
        </Card>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -20 }}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
        >
          {[
            { icon: 'cal' as const, label: 'Partidas', go: 'matches' },
            { icon: 'search' as const, label: 'Esportes', go: 'queue' },
            { icon: 'pin' as const, label: 'Quadras', go: 'venues' },
            { icon: 'clan' as const, label: 'Clã', go: 'clan' },
            { icon: 'trophy' as const, label: 'Ranking', go: 'ranking' },
          ].map((item) => (
            <Pressable
              key={item.label}
              onPress={() => nav.go(item.go)}
              accessibilityRole="button"
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 7,
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: 999,
                backgroundColor: palette.surface2,
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <Icon name={item.icon} size={15} color={palette.limeDeep} />
              <Text style={{ fontSize: 13, lineHeight: 15, fontWeight: '600', color: palette.ink }}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={{ borderTopWidth: 1, borderTopColor: palette.line }}>
          <Pressable
            onPress={() => nav.go('missions')}
            accessibilityRole="button"
            accessibilityLiveRegion={missionActive ? 'polite' : 'none'}
            accessibilityLabel={
              displayedMission
                ? missionActive
                  ? missionCeremonyAnnouncement(displayedMission.code, displayedMission.xp_reward)
                  : `Missão semanal: ${missionTitle(displayedMission.code)}. ${
                      displayedMission.completed ? 'Concluída. ' : ''
                    }${Math.min(displayedMission.progress, displayedMission.target)} de ${
                      displayedMission.target
                    }. +${displayedMission.xp_reward} XP.`
                : 'Missão semanal. Nenhuma missão ativa.'
            }
            style={({ pressed }) => ({
              paddingVertical: 14,
              gap: 10,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
              }}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text
                  style={{
                    fontSize: 11,
                    lineHeight: 15,
                    fontWeight: '800',
                    letterSpacing: 0.4,
                    textTransform: 'uppercase',
                    color: palette.limeDeep,
                  }}
                >
                  Missão semanal
                </Text>
                <Text
                  numberOfLines={2}
                  style={{ fontSize: 15, lineHeight: 21, fontWeight: '700', color: palette.ink }}
                >
                  {displayedMission ? missionTitle(displayedMission.code) : 'Nenhuma missão ativa'}
                </Text>
              </View>
              {displayedMission ? (
                <View style={{ alignItems: 'flex-end' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    {displayedMission.completed ? (
                      <Icon name="check" size={13} color={palette.limeDeep} />
                    ) : null}
                    <Text
                      style={{
                        fontSize: 13,
                        lineHeight: 17,
                        fontWeight: '800',
                        color: palette.ink,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {`${Math.min(displayedMission.progress, displayedMission.target)} / ${displayedMission.target}`}
                    </Text>
                  </View>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={
                      missionActive
                        ? {
                            fontSize: 24,
                            lineHeight: 26,
                            fontFamily: displayFamily,
                            color: palette.limeDeep,
                            fontVariant: ['tabular-nums'],
                          }
                        : {
                            fontSize: 12,
                            lineHeight: 16,
                            color: displayedMission.completed ? palette.limeDeep : palette.muted,
                            fontWeight: displayedMission.completed ? '800' : '400',
                            fontVariant: ['tabular-nums'],
                          }
                    }
                  >
                    {`+${missionActive ? missionXp : displayedMission.xp_reward} XP`}
                  </Text>
                </View>
              ) : null}
            </View>
            {displayedMission ? <MissionFillBar value={missionFill} height={6} /> : null}
          </Pressable>
          <Pressable
            onPress={() => nav.go('season')}
            accessibilityRole="button"
            style={({ pressed }) => ({
              paddingVertical: 14,
              borderTopWidth: 1,
              borderTopColor: palette.line,
              gap: 8,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <Text style={{ fontSize: 14, lineHeight: 19, fontWeight: '800', color: palette.ink }}>
                {`Temporada ${progress?.season.code?.slice(-2) ?? '04'} · ${levelText}`}
              </Text>
              <Text
                style={{
                  fontSize: 12,
                  lineHeight: 16,
                  color: palette.muted,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {`${number(xp)} / ${number(maxLevelXp)} XP`}
              </Text>
            </View>
            <Progress value={percent} />
          </Pressable>
        </View>

        <Kicker tone="muted">{`${daysLeft} dias restantes · ${tier}`}</Kicker>
      </SkeletonSwap>
    </Page>
  );
}

function QueueEmpty() {
  return (
    <Page brandHeader title="Fila">
      <EmptyState
        title="Nenhuma partida agora"
        text="Não há lobby compatível na sua região e janela. Você pode ampliar o raio, mudar o horário ou entrar na espera."
        actions={
          <>
            <Btn tone="primary" go="queue-search">
              Ampliar para 20 km
            </Btn>
            <Btn tone="ghost" go="availability">
              Mudar horário
            </Btn>
            <Btn tone="ghost" disabled>
              Fila de espera em implantação
            </Btn>
          </>
        }
      />
      <Notice icon="info">A espera não garante partida e não cobra ingresso.</Notice>
    </Page>
  );
}

function QueueRestricted() {
  const nav = useNav();
  return (
    <Page brandHeader title="Fila ranqueada">
      <StateScreen
        icon="lock"
        title="Ranqueada indisponível por 7 dias"
        text="Duas faltas sem aviso em 30 dias acionaram uma restrição temporária. O casual continua liberado."
        actions={
          <>
            <Btn tone="primary" onPress={() => nav.go('queue', { mode: 'casual' })}>
              Jogar casual
            </Btn>
            <Btn tone="ghost" go="support">
              Entender a regra
            </Btn>
          </>
        }
      />
    </Page>
  );
}

/**
 * Cena 3 — partida encontrada.
 *
 * A entrada `matched` confirmada pelo servidor abre esta tela preta por cima
 * da fila. O formato entra em Anton, horário/local abaixo, jogadores em fila
 * (cada avatar desliza da direita) e o CTA vermelho sobe no rodapé quando o
 * último lugar é preenchido. Confirmar chama `POST /matches/{id}/confirm` e
 * só depois a cena sai por cima para revelar o lobby real (`lobby-detail`).
 * Expirou, foi recusada ou deu erro: nenhuma cena, só o estado com a ação.
 */
function LobbyFound() {
  const nav = useNav();
  const { session, matchedEntry, catalog, matches, loadQueue, loadMatches, avatar } = useApp();
  const lobbyParam = typeof nav.params.lobbyId === 'string' ? nav.params.lobbyId : null;
  const entry =
    matchedEntry && matchedEntry.lobby && (!lobbyParam || matchedEntry.lobby.id === lobbyParam)
      ? matchedEntry
      : null;
  const lobby = entry?.lobby ?? null;
  const lobbyId = lobby?.id ?? lobbyParam;
  const [queueChecked, setQueueChecked] = useState(() => !!matchedEntry || !session);
  const [queueAttempt, setQueueAttempt] = useState(0);
  const [detail, setDetail] = useState<MatchSummary | null>(null);
  const [detailStatus, setDetailStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [retryTick, setRetryTick] = useState(0);
  const matchListAttemptRef = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const summaryMatch = useMemo(
    () => (lobbyId ? (matches.find((match) => match.lobby_id === lobbyId) ?? null) : null),
    [lobbyId, matches],
  );
  const formatInfo = entry
    ? catalog.find((sport) => sport.formats.some((format) => format.id === entry.format_id))
    : undefined;
  const formatDef = formatInfo?.formats.find((format) => format.id === entry?.format_id);
  const formatLabel = matchFoundFormatLabel(formatInfo?.name, formatDef?.name);
  // O prazo da partida encontrada é o `confirmation_deadline` do match; o
  // `expires_at` da entrada da fila é da busca e não vale para a `matched`.
  const deadlineIso = detail?.confirmation_deadline ?? null;
  const deadlineMs = deadlineIso ? Date.parse(deadlineIso) : Number.NaN;
  const expired = Number.isFinite(deadlineMs) && deadlineMs <= now;
  useActiveInterval(() => setNow(Date.now()), 1000, Number.isFinite(deadlineMs));

  // Sem entrada em memória (ex.: retomada direta), relê a fila confirmada.
  useEffect(() => {
    if (matchedEntry || !session) {
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      loadQueue({ force: true })
        .catch(() => undefined)
        .finally(() => {
          if (active) {
            setQueueChecked(true);
          }
        });
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadQueue, matchedEntry, queueAttempt, session]);

  // Localiza a partida real do lobby (`GET /matches`) e carrega o detalhe com
  // participantes para a cena e para o lobby após confirmar.
  useEffect(() => {
    if (!session || !lobbyId || !queueChecked) {
      return;
    }
    let active = true;
    if (summaryMatch) {
      if (detail?.id === summaryMatch.id) {
        return;
      }
      const start = setTimeout(() => setDetailStatus('loading'), 0);
      api.matches
        .get(session.accessToken, summaryMatch.id)
        .then((value) => {
          if (active) {
            setDetail(value);
            setDetailStatus('ready');
          }
        })
        .catch(() => {
          if (active) {
            setDetailStatus('error');
          }
        });
      return () => {
        active = false;
        clearTimeout(start);
      };
    }
    const attemptKey = `${lobbyId}:${retryTick}`;
    if (matchListAttemptRef.current === attemptKey) {
      const timer = setTimeout(() => setDetailStatus('error'), 0);
      return () => {
        active = false;
        clearTimeout(timer);
      };
    }
    matchListAttemptRef.current = attemptKey;
    const start = setTimeout(() => setDetailStatus('loading'), 0);
    loadMatches({ force: true })
      .then((list) => {
        if (!active) {
          return;
        }
        const found = (list ?? []).find((match) => match.lobby_id === lobbyId);
        if (!found) {
          setDetailStatus('error');
        }
      })
      .catch(() => {
        if (active) {
          setDetailStatus('error');
        }
      });
    return () => {
      active = false;
      clearTimeout(start);
    };
  }, [detail?.id, loadMatches, lobbyId, queueChecked, retryTick, session, summaryMatch]);

  const resetRetry = () => {
    setFailed(null);
    setDetail(null);
    setDetailStatus('idle');
    setQueueChecked(!!matchedEntry || !session);
    setRetryTick((value) => value + 1);
    setQueueAttempt((value) => value + 1);
  };

  const confirm = async () => {
    if (!session || !detail || busy || leaving) {
      return;
    }
    setBusy(true);
    setFailed(null);
    try {
      await api.matches.confirm(session.accessToken, detail.id);
      loadMatches({ force: true }).catch(() => undefined);
      loadQueue({ force: true }).catch(() => undefined);
      setLeaving(true);
    } catch (error) {
      setBusy(false);
      setFailed(
        error instanceof ApiError &&
          (error.code === 'action_not_allowed' || error.code === 'invalid_transition')
          ? 'A confirmação não está mais disponível. A partida pode ter expirado ou sido encerrada.'
          : error instanceof ApiError && error.code === 'match_not_found'
            ? 'Esta partida não está mais disponível.'
            : 'Não foi possível confirmar a presença agora. Nenhuma vaga foi alterada.',
      );
    }
  };

  const decline = async () => {
    if (!session || !detail || busy || leaving) {
      return;
    }
    setBusy(true);
    setFailed(null);
    try {
      await api.matches.decline(session.accessToken, detail.id);
      loadMatches({ force: true }).catch(() => undefined);
      loadQueue({ force: true }).catch(() => undefined);
      nav.replace('lobby-canceled');
    } catch {
      setBusy(false);
      setFailed('Não foi possível recusar a partida agora. Tente novamente.');
    }
  };

  const statePage = (
    title: string,
    text: string,
    icon: 'clock' | 'wifi-off' | 'users' | 'check',
    retryable: boolean,
  ) => (
    <Page brandHeader title="Partida encontrada">
      <StateScreen
        icon={icon}
        title={title}
        text={text}
        actions={
          retryable ? (
            <>
              <Btn tone="primary" onPress={resetRetry}>
                Tentar novamente
              </Btn>
              <Btn tone="ghost" onPress={() => nav.go('queue', { mode: 'casual' })}>
                Voltar à fila
              </Btn>
            </>
          ) : (
            <>
              <Btn tone="primary" onPress={() => nav.go('queue', { mode: 'casual' })}>
                Buscar outra partida
              </Btn>
              <Btn tone="ghost" onPress={() => nav.go('matches')}>
                Ver minhas partidas
              </Btn>
            </>
          )
        }
      />
    </Page>
  );

  if (failed) {
    return statePage('Confirmação indisponível', failed, 'wifi-off', true);
  }
  if (!queueChecked || (!entry && !lobbyParam)) {
    if (queueChecked) {
      return statePage(
        'Partida não encontrada',
        'A partida encontrada não está mais ativa na sua fila. Busque outra partida ou veja suas partidas.',
        'clock',
        false,
      );
    }
    return (
      <Page brandHeader title="Partida encontrada">
        <LoadingState label="Buscando a partida encontrada." variant="cards" />
      </Page>
    );
  }
  if (!lobby || !lobbyId) {
    return statePage(
      'Partida não encontrada',
      'A partida encontrada não está mais ativa na sua fila. Busque outra partida ou veja suas partidas.',
      'clock',
      false,
    );
  }
  if (expired) {
    return statePage(
      'Tempo esgotado',
      'O prazo para confirmar esta partida expirou. Nenhuma vaga foi confirmada.',
      'clock',
      false,
    );
  }
  if (detailStatus === 'error') {
    return statePage(
      'Partida indisponível',
      'Não foi possível carregar os dados desta partida encontrada. Nenhuma vaga foi confirmada.',
      'wifi-off',
      true,
    );
  }
  if (!detail) {
    return (
      <Page brandHeader title="Partida encontrada">
        <LoadingState label="Buscando os jogadores da partida." variant="cards" />
      </Page>
    );
  }
  const closedState = ['CANCELLED', 'EXPIRED', 'VOIDED'].includes(detail.state);
  if (closedState || detail.my_status === 'declined') {
    return statePage(
      'Partida não está mais disponível',
      'A partida foi encerrada, expirou ou você não está mais nela. Busque outra partida ou veja suas partidas.',
      'clock',
      false,
    );
  }
  if (detail.state === 'READY' && detail.my_status === 'confirmed') {
    // Já confirmada no servidor: abre direto o lobby real, sem cena.
    return (
      <Page brandHeader title="Partida encontrada">
        <StateScreen
          icon="check"
          title="Presença já confirmada"
          text="Sua presença nesta partida já foi confirmada. Abra o lobby para ver os jogadores e o check-in."
          actions={
            <Btn
              tone="primary"
              onPress={() => nav.replace('lobby-detail', { matchId: detail.id, formatLabel })}
            >
              Abrir lobby
            </Btn>
          }
        />
      </Page>
    );
  }
  const participants = (detail.participants ?? []).filter((item) => !item.is_substitute);
  if (participants.length === 0) {
    return statePage(
      'Jogadores indisponíveis',
      'Os jogadores desta partida ainda não estão disponíveis. Tente novamente em instantes.',
      'users',
      true,
    );
  }
  const players: MatchFoundPlayer[] = participants.map((participant, index) => ({
    id: participant.user_id,
    name: participant.display_name?.trim() || `Jogador ${index + 1}`,
    avatarUrl: avatarUrlForUser({
      userId: participant.user_id,
      avatarUrl: participant.avatar_url,
      selfUserId: session?.userId,
      selfAvatarUrl: avatar?.avatar_url,
    }),
    identity: identityFromSeed(participant.user_id),
    checkedIn: !!participant.checked_in_at,
  }));
  const chosenCourt = lobby.court ?? detail?.court ?? null;
  return (
    <MatchFoundScene
      model={{
        formatLabel,
        timeLabel: shortDateTime(lobby.scheduled_start_at),
        placeLabel: courtPlaceLabel(
          chosenCourt,
          matchFoundPlaceLabel(lobby.court_preference ?? entry?.court_preference),
        ),
        players,
      }}
      busy={busy}
      leaving={leaving}
      onConfirm={confirm}
      onDecline={decline}
      onLeaveComplete={() => nav.replace('lobby-detail', { matchId: detail.id, formatLabel })}
    />
  );
}

function teams(match: MatchSummary | null) {
  if (!match?.participants?.length) {
    return null;
  }
  const active = match.participants.filter((item) => !item.is_substitute);
  const a = active.filter((item) => item.team === 1);
  const b = active.filter((item) => item.team === 2);
  return { a, b };
}

function LobbyDetail() {
  const nav = useNav();
  const { palette } = useTheme();
  const { matches, session, avatar } = useApp();
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const matchId = typeof nav.params.matchId === 'string' ? nav.params.matchId : null;
  useEffect(() => {
    if (matchId && session) {
      api.matches
        .get(session.accessToken, matchId)
        .then(setMatch)
        .catch(() => undefined);
    }
  }, [matchId, session]);
  const current = match ?? matches.find((item) => item.id === matchId) ?? null;
  const resultAction = lobbyChatResultAction(current?.state);
  const grouped = teams(current);
  const closedLobbyName = useClosedLobbyName(session?.accessToken, current?.closed_lobby_id);
  const lobbyId = typeof nav.params.lobbyId === 'string' ? nav.params.lobbyId : current?.lobby_id;
  const formatLabel = typeof nav.params.formatLabel === 'string' ? nav.params.formatLabel : null;
  const start = current ? new Date(current.scheduled_start_at) : null;
  const cancel = async () => {
    if (session && current) {
      try {
        await api.matches.decline(session.accessToken, current.id);
        nav.replace('lobby-canceled');
      } catch (error) {
        toastError(nav, error);
      }
    } else {
      nav.toast('Escolha uma partida para cancelar a participação.');
    }
  };
  return (
    <Page brandHeader>
      <Kicker>{matchOriginLabel(current, closedLobbyName)}</Kicker>
      <Card tone="ink">
        <Row between>
          <Badge tone="lime">CONFIRMADA</Badge>
          <Badge>{current?.state === 'PENDING_CONFIRMATION' ? 'PENDENTE' : 'CASUAL'}</Badge>
        </Row>
        <Text
          style={{
            fontSize: 28,
            lineHeight: 27,
            fontWeight: '900',
            letterSpacing: -0.8,
            textTransform: 'uppercase',
            color: palette.onInk,
            marginTop: 10,
            marginBottom: 4,
          }}
        >
          {start ? `${shortDate(start)} · ${timeOnly(start)}` : 'Horário a confirmar'}
        </Text>
        <Txt variant="tiny" color="softOnInk">
          {`${formatLabel ? `${formatLabel} · ` : ''}${current?.state ?? 'Partida'}${
            current?.court ? '' : ' · local definido na reserva'
          }`}
        </Txt>
      </Card>
      <CourtInfoCard
        court={current?.court}
        startsAt={current?.scheduled_start_at}
        endsAt={current?.scheduled_end_at}
        token={session?.accessToken}
      />
      <View style={{ flexDirection: 'row', gap: 7 }}>
        <TimerCard label="Participação" value="ok" note="confirmada" tone="done" />
      </View>
      <Card tone="lime">
        <Row between wrap style={{ rowGap: 8 }}>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: '60%', minWidth: 0 }}>
            <Txt variant="label">Ingressos</Txt>
            <Txt variant="h3">Consumo definido na reserva</Txt>
          </View>
          <Badge tone="lime">CONGELADO</Badge>
        </Row>
      </Card>
      <CardHeader
        title="Times"
        badge={<Badge>{current?.participants?.length ?? 10} jogadores</Badge>}
      />
      <View style={{ gap: 8 }}>
        {grouped ? (
          <>
            <TeamCard
              name="Time A"
              badge={<Badge>{grouped.a.length}/5</Badge>}
              players={grouped.a.map((item, index) => ({
                name: item.display_name ?? `Jogador ${index + 1}`,
                role: item.level,
                identity: identityFromSeed(item.user_id),
                avatarUrl: avatarUrlForUser({
                  userId: item.user_id,
                  avatarUrl: item.avatar_url,
                  selfUserId: session?.userId,
                  selfAvatarUrl: avatar?.avatar_url,
                }),
                status: (
                  <Badge
                    tone={item.checked_in_at ? 'green' : item.confirmed_at ? 'lime' : 'default'}
                  >
                    {item.checked_in_at
                      ? 'CHECK-IN'
                      : item.confirmed_at
                        ? 'CONFIRMADO'
                        : 'PENDENTE'}
                  </Badge>
                ),
              }))}
            />
            <TeamCard
              name="Time B"
              badge={<Badge>{grouped.b.length}/5</Badge>}
              players={grouped.b.map((item, index) => ({
                name: item.display_name ?? `Jogador ${index + 1}`,
                role: item.level,
                identity: identityFromSeed(item.user_id),
                avatarUrl: avatarUrlForUser({
                  userId: item.user_id,
                  avatarUrl: item.avatar_url,
                  selfUserId: session?.userId,
                  selfAvatarUrl: avatar?.avatar_url,
                }),
                status: (
                  <Badge
                    tone={item.checked_in_at ? 'green' : item.confirmed_at ? 'lime' : 'default'}
                  >
                    {item.checked_in_at
                      ? 'CHECK-IN'
                      : item.confirmed_at
                        ? 'CONFIRMADO'
                        : 'PENDENTE'}
                  </Badge>
                ),
              }))}
            />
          </>
        ) : (
          <Notice tone="blue" icon="users">
            Os participantes aparecem quando a partida carregar.
          </Notice>
        )}
      </View>
      <BtnRow>
        <Btn
          tone="primary"
          icon="check"
          onPress={() => nav.go('checkin-pre', { matchId: matchId ?? '' })}
        >
          Check-in
        </Btn>
        {resultAction ? (
          <Btn tone="ghost" onPress={() => nav.go(resultAction.target, { matchId: matchId ?? '' })}>
            {resultAction.label}
          </Btn>
        ) : null}
      </BtnRow>
      <BtnRow>
        <Btn
          tone="ghost"
          icon="chat"
          onPress={() => nav.go('lobby-chat', { lobbyId: lobbyId ?? '' })}
        >
          Chat
        </Btn>
        <Btn tone="ghost" go="support">
          Suporte
        </Btn>
      </BtnRow>
      <Btn tone="ghost" onPress={() => nav.openModal('cancel', cancel)}>
        Cancelar participação
      </Btn>
    </Page>
  );
}

function LobbyT1() {
  const nav = useNav();
  const { session, matches } = useApp();
  const matchId = typeof nav.params.matchId === 'string' ? nav.params.matchId : matches[0]?.id;
  const match = matches.find((item) => item.id === matchId) ?? null;
  const confirm = async () => {
    if (session && matchId) {
      try {
        await api.matches.confirm(session.accessToken, matchId);
      } catch (error) {
        toastError(nav, error);
        return;
      }
    }
    nav.replace('lobby-detail', { matchId });
  };
  return (
    <Page brandHeader>
      <Kicker>Confirmação de presença</Kicker>
      <TimerCard
        label="Prazo de confirmação"
        value={match ? countdown(match.confirmation_deadline) : '—'}
        note={match ? `até ${timeOnly(match.confirmation_deadline)}` : 'aguardando partida'}
        tone="on"
      />
      <Card>
        <Kv label="Partida" value={match ? `Partida ${match.id.slice(0, 4).toUpperCase()}` : '—'} />
        <Kv
          label="Horário"
          value={
            match
              ? `${shortDate(match.scheduled_start_at)} · ${timeOnly(match.scheduled_start_at)}`
              : '—'
          }
        />
        {!match?.court ? <Kv label="Local" value="Definido na reserva da quadra" /> : null}
        <Kv label="Ingressos" value="Definidos pela faixa e formato" />
      </Card>
      <CourtInfoCard
        court={match?.court}
        startsAt={match?.scheduled_start_at}
        endsAt={match?.scheduled_end_at}
        token={session?.accessToken}
      />
      <Notice tone="lime" icon="wallet">
        Ao confirmar, os ingressos da reserva são consumidos.
      </Notice>
      <Btn tone="primary" onPress={confirm}>
        Confirmar participação
      </Btn>
      <Btn tone="ghost" go="lobby-canceled">
        Recusar
      </Btn>
    </Page>
  );
}

function LobbyChat() {
  const nav = useNav();
  const { palette } = useTheme();
  const { session, matches, visualCatalog, avatar } = useApp();
  const token = session?.accessToken ?? null;
  const selfUserId = session?.userId ?? null;
  const lobbyId =
    (typeof nav.params.lobbyId === 'string' && nav.params.lobbyId) ||
    (matches.find((item) => item.lobby_id)?.lobby_id ?? null);
  const [rows, setRows] = useState<LobbyChatRow[]>([]);
  const [draft, setDraft] = useState('');
  const draftRef = useRef('');
  const listRef = useRef<FlatList<LobbyChatRow>>(null);
  const atBottom = useRef(true);
  const localSeq = useRef(0);
  const delivering = useRef<Set<string>>(new Set());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const scrollToEnd = useCallback((animated: boolean) => {
    requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated }));
  }, []);

  // O teclado reduz a área da lista; manter a última mensagem visível evita
  // que o compositor pareça ter sumido atrás dele.
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', () => scrollToEnd(false));
    return () => subscription.remove();
  }, [scrollToEnd]);

  const loadMessages = useCallback(async () => {
    if (!lobbyId || !token) {
      return;
    }
    try {
      const result = await api.chat.list(token, lobbyId);
      if (!mounted.current) {
        return;
      }
      setRows((current) => mergeLobbyChatRows(current, lobbyChatRowsFromMessages(result.messages)));
    } catch {
      // Mantém o histórico já carregado; o polling/WebSocket tenta de novo.
    }
  }, [lobbyId, token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    if (!lobbyId || !token) {
      return;
    }
    const unsubscribeLobby = subscribeLobby(lobbyId);
    const unsubscribe = subscribeRealtime((event) => {
      if (event.type !== 'lobby.message.created') {
        return;
      }
      const message = lobbyChatMessageFromEvent(event.data);
      if (message && message.lobby_id === lobbyId) {
        setRows((current) => mergeLobbyChatRows(current, [lobbyChatRowFromMessage(message)]));
        if (atBottom.current && message.sender_id !== selfUserId) {
          scrollToEnd(true);
        }
        return;
      }
      void loadMessages();
    });
    return () => {
      unsubscribe();
      unsubscribeLobby();
    };
  }, [lobbyId, token, selfUserId, loadMessages, scrollToEnd]);

  // Fallback de 15 s caso o WebSocket esteja indisponível na rede; pausa em background.
  useActiveInterval(() => void loadMessages(), 15_000, !!lobbyId && !!token);

  const deliver = useCallback(
    async (row: LobbyChatRow) => {
      if (!token || !lobbyId || delivering.current.has(row.key)) {
        return;
      }
      delivering.current.add(row.key);
      try {
        const saved = await api.chat.send(
          token,
          lobbyId,
          row.body,
          row.idempotencyKey ?? newIdempotencyKey(),
        );
        if (!mounted.current) {
          return;
        }
        setRows((current) => reconcileLobbyChatSend(current, row.key, saved));
        if (atBottom.current) {
          scrollToEnd(true);
        }
        AccessibilityInfo.announceForAccessibility('Mensagem enviada.');
      } catch (error) {
        if (!mounted.current) {
          return;
        }
        const code = error instanceof ApiError ? error.code : '';
        setRows((current) => markLobbyChatSendFailed(current, row.key, lobbyChatErrorCopy(code)));
        AccessibilityInfo.announceForAccessibility('Falha ao enviar. Toque em tentar de novo.');
      } finally {
        delivering.current.delete(row.key);
      }
    },
    [lobbyId, scrollToEnd, token],
  );

  const send = () => {
    // Lê do ref: dois toques no mesmo frame não duplicam o mesmo texto, mesmo
    // antes do re-render que limpa o campo.
    const body = lobbyChatTrimmedBody(draftRef.current);
    if (!body || !token || !lobbyId) {
      return;
    }
    const row: LobbyChatRow = {
      key: `local-${(localSeq.current += 1)}`,
      serverId: null,
      senderId: selfUserId ?? 'me',
      body,
      createdAt: new Date().toISOString(),
      status: 'sending',
      senderAvatarUrl: avatar?.avatar_url ?? null,
      idempotencyKey: newIdempotencyKey(),
    };
    // Otimista: a bolha entra e o campo esvazia antes do POST.
    setRows((current) => insertLobbyChatRow(current, row));
    draftRef.current = '';
    setDraft('');
    atBottom.current = true;
    scrollToEnd(true);
    void deliver(row);
  };

  const retrySend = (row: LobbyChatRow) => {
    if (row.status !== 'failed' || !row.idempotencyKey) {
      return;
    }
    setRows((current) => markLobbyChatSendRetrying(current, row.key));
    void deliver({ ...row, status: 'sending', errorText: undefined });
  };

  if (!lobbyId || !token) {
    return (
      <Page brandHeader>
        <Kicker>Chat do lobby</Kicker>
        <StateScreen
          icon="chat"
          title="Lobby não encontrado"
          text="Abra o chat por uma partida em que você participa."
          actions={
            <Btn tone="primary" back>
              Voltar
            </Btn>
          }
        />
      </Page>
    );
  }

  return (
    <Page brandHeader scroll={false}>
      <Kicker>Chat do lobby</Kicker>
      <FlatList
        ref={listRef}
        style={{ flex: 1 }}
        data={rows}
        keyExtractor={(item) => item.key}
        contentContainerStyle={{ gap: 10, paddingBottom: 4 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        onScroll={(event) => {
          const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
          atBottom.current = contentSize.height - (contentOffset.y + layoutMeasurement.height) < 48;
        }}
        scrollEventThrottle={32}
        onContentSizeChange={() => {
          if (atBottom.current) {
            scrollToEnd(false);
          }
        }}
        ListHeaderComponent={
          <Card tone="flat" padding={9}>
            <CardHeader
              variant="tiny"
              title="Mensagens deste lobby"
              badge={<Badge tone="green">só participantes</Badge>}
            />
          </Card>
        }
        ListEmptyComponent={
          <Card tone="flat" padding={12}>
            <Txt variant="tiny">Nenhuma mensagem ainda. Comece a conversa.</Txt>
          </Card>
        }
        ListFooterComponent={
          <Card tone="flat" padding={10}>
            <Row between>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                <Text style={{ color: palette.muted }}>◉</Text>
                <Txt variant="tiny" style={{ flexShrink: 1 }}>
                  O histórico fica disponível para os participantes.
                </Txt>
              </View>
            </Row>
          </Card>
        }
        renderItem={({ item }) => {
          const mine = item.senderId === selfUserId;
          const author = lobbyChatSenderName(item, mine);
          const sentAt = timeOnly(item.createdAt);
          const bodyText = emotePlainText(item.body, visualCatalog);
          return (
            <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 4 }}>
              <View
                style={{
                  maxWidth: '86%',
                  flexDirection: 'row',
                  alignItems: 'flex-end',
                  gap: 6,
                }}
              >
                {mine ? null : (
                  <PlayerAvatar
                    size={26}
                    avatarUrl={avatarUrlForUser({
                      userId: item.senderId,
                      avatarUrl: item.senderAvatarUrl,
                      selfUserId: selfUserId ?? undefined,
                      selfAvatarUrl: avatar?.avatar_url,
                    })}
                    identity={identityFromSeed(item.senderId)}
                    catalog={visualCatalog}
                  />
                )}
                <View
                  style={{
                    flexShrink: 1,
                    paddingHorizontal: 12,
                    paddingVertical: 9,
                    borderRadius: 18,
                    borderWidth: 1.5,
                    borderColor: palette.line,
                    backgroundColor: mine ? palette.limeSoft : palette.surface,
                    opacity: item.status === 'sending' ? 0.72 : 1,
                  }}
                >
                  <Txt variant="tiny">
                    <Text style={{ fontWeight: '800', color: palette.ink }}>{author}</Text>
                    {sentAt ? ` · ${sentAt}` : ''}
                  </Txt>
                  <Text
                    maxFontSizeMultiplier={1.3}
                    style={{ marginTop: 3, fontSize: 14, lineHeight: 20, color: palette.ink }}
                  >
                    {bodyText}
                  </Text>
                  {item.status === 'sending' ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      style={{ marginTop: 3, fontSize: 10.5, lineHeight: 14, color: palette.muted }}
                    >
                      Enviando…
                    </Text>
                  ) : null}
                  {item.status === 'failed' ? (
                    <View style={{ marginTop: 2 }}>
                      <Text
                        accessibilityLiveRegion="polite"
                        style={{ fontSize: 11, color: palette.muted }}
                      >
                        {item.errorText ?? lobbyChatErrorCopy('')}
                      </Text>
                      <TextBtn muted onPress={() => retrySend(item)}>
                        Tentar de novo
                      </TextBtn>
                    </View>
                  ) : null}
                </View>
              </View>
            </View>
          );
        }}
      />
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Input
            value={draft}
            onChangeText={(value) => {
              draftRef.current = value;
              setDraft(value);
            }}
            placeholder="Mensagem para o lobby"
            maxLength={LOBBY_CHAT_MESSAGE_MAX}
            style={{ flex: 1 }}
            returnKeyType="send"
            blurOnSubmit={false}
            onSubmitEditing={send}
          />
          <IconBtn
            icon="send"
            label="Enviar mensagem"
            ink
            disabled={draft.trim().length === 0}
            onPress={send}
          />
        </View>
        <Row between>
          <Txt variant="tiny" style={{ flexShrink: 1 }}>
            Texto apenas · 1–2.000 caracteres
          </Txt>
          <TextBtn muted onPress={() => nav.go('report-message', { lobbyId })}>
            Denunciar
          </TextBtn>
        </Row>
      </View>
    </Page>
  );
}

function LobbyInvite() {
  const nav = useNav();
  const { palette, dark } = useTheme();
  const { blocks, friends, session, loadSocial } = useApp();
  const lobbyId = typeof nav.params.lobbyId === 'string' ? nav.params.lobbyId : null;
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  useEffect(() => {
    loadSocial().catch(() => undefined);
  }, [loadSocial]);
  const blockedIds = useMemo(() => new Set(blocks.map((person) => person.user_id)), [blocks]);
  const eligibleFriends = friends.filter(
    (friend) => friend.user_id !== session?.userId && !blockedIds.has(friend.user_id),
  );
  const eligibleIds = new Set(eligibleFriends.map((friend) => friend.user_id));
  const list = eligibleFriends
    .filter((friend) =>
      (friend.display_name ?? 'Jogador').toLowerCase().includes(query.trim().toLowerCase()),
    )
    .map((friend) => ({
      id: friend.user_id,
      name: friend.display_name ?? 'Jogador',
      tag: friend.tag ? `#${friend.tag.replace(/#/g, '')}` : '',
    }));
  const send = async () => {
    if (!lobbyId || !session) {
      return;
    }
    // A lista já nasce só com amigos aceitos e sem bloqueio; o filtro de novo
    // evita enviar um id que ficou selecionado quando os dados mudaram.
    const targets = selected.filter((id) => id !== session.userId && eligibleIds.has(id));
    if (!targets.length) {
      nav.toast('Escolha pelo menos um amigo para convidar.');
      return;
    }
    try {
      await Promise.all(
        targets.map((userId) => api.social.inviteToLobby(session.accessToken, lobbyId, userId)),
      );
      nav.toast('Convites enviados.');
      nav.back();
    } catch (error) {
      nav.toast(lobbyInviteErrorCopy(error instanceof ApiError ? error.code : ''));
    }
  };
  if (!lobbyId) {
    return (
      <Page brandHeader title="Convidar para a partida">
        <StateScreen
          icon="users"
          title="Abra um lobby primeiro"
          text="Os convites saem da tela de um lobby em que você participa."
          actions={
            <Btn tone="primary" back>
              Voltar
            </Btn>
          }
        />
      </Page>
    );
  }
  return (
    <Page brandHeader title="Convidar para a partida">
      <Txt variant="lead">Convide amigos para este lobby. Só quem participa pode entrar.</Txt>
      <Input
        placeholder="Buscar amigo por nome"
        maxLength={60}
        value={query}
        onChangeText={setQuery}
      />
      {list.length === 0 ? (
        <Notice tone="blue" icon="users">
          Nenhum amigo disponível para convidar.
        </Notice>
      ) : null}
      <CardList>
        {list.map((friend, index) => {
          const checked = selected.includes(friend.id);
          return (
            <ListRow key={friend.id} last={index === list.length - 1}>
              <IdentityBadge size={34} identity={identityFromSeed(friend.id)} palette={palette} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                  {friend.name}{' '}
                  {friend.tag ? (
                    <Text style={{ color: palette.muted, fontWeight: '400' }}>{friend.tag}</Text>
                  ) : null}
                </Text>
                <Text style={{ fontSize: 13, color: palette.muted, marginTop: 2 }}>
                  Amizade aceita
                </Text>
              </View>
              <View
                onTouchEnd={() => {
                  setSelected((current) =>
                    current.includes(friend.id)
                      ? current.filter((value) => value !== friend.id)
                      : [...current, friend.id],
                  );
                }}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 3,
                  borderWidth: 2,
                  borderColor: checked ? (dark ? palette.brand : palette.ink) : palette.lineStrong,
                  backgroundColor: checked ? (dark ? palette.brand : palette.ink) : palette.surface,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {checked ? (
                  <Text
                    style={{
                      color: dark ? palette.brandInk : palette.onInk,
                      fontSize: 13,
                    }}
                  >
                    ✓
                  </Text>
                ) : null}
              </View>
            </ListRow>
          );
        })}
      </CardList>
      <Notice tone="blue" icon="info">
        Convite não garante vaga.
      </Notice>
      <Btn tone="primary" onPress={send} disabled={selected.length === 0}>
        Enviar convites
      </Btn>
    </Page>
  );
}

function LobbyInviteReceived() {
  const nav = useNav();
  const { invites, session, loadSocial } = useApp();
  const [busy, setBusy] = useState(false);
  const inviteId = typeof nav.params.inviteId === 'string' ? nav.params.inviteId : null;
  const invite = invites.find((item) => item.id === inviteId) ?? invites[0] ?? null;
  const decide = async (decision: 'accept' | 'decline') => {
    if (!session || !invite || busy) {
      return;
    }
    setBusy(true);
    try {
      if (decision === 'accept') {
        const updated = await api.social.acceptInvite(session.accessToken, invite.id);
        await loadSocial();
        nav.replace('lobby-detail', { lobbyId: updated.lobby_id });
      } else {
        await api.social.declineInvite(session.accessToken, invite.id);
        await loadSocial();
        nav.back();
      }
    } catch (error) {
      nav.toast(lobbyInviteErrorCopy(error instanceof ApiError ? error.code : ''));
    } finally {
      setBusy(false);
    }
  };
  if (!invite) {
    return (
      <Page brandHeader title="Convite de partida">
        <EmptyState
          title="Nenhum convite ativo"
          text="Convites de lobby aparecem aqui e nas notificações enquanto não expiram."
          actions={
            <Btn tone="primary" go="notifications">
              Ver notificações
            </Btn>
          }
        />
      </Page>
    );
  }
  return (
    <Page brandHeader title="Convite de partida">
      <Card>
        <Row between>
          <Badge tone="lime">CONVITE</Badge>
          <Txt variant="tiny">expira em {dateOnly(invite.expires_at)}</Txt>
        </Row>
        <Txt variant="display" style={{ fontSize: 26, marginTop: 14, marginBottom: 4 }}>
          Convite para{'\n'}um lobby
        </Txt>
        <Txt variant="tiny">Remetente: {invite.inviter_id.slice(0, 8)}…</Txt>
      </Card>
      <Card tone="flat">
        <Kv label="Status" value={invite.status} />
        <Kv label="Recebido em" value={dateOnly(invite.created_at)} />
      </Card>
      <Notice tone="blue" icon="info">
        Aceitar não garante vaga.
      </Notice>
      <Btn tone="primary" onPress={() => decide('accept')} disabled={busy}>
        {busy ? 'Respondendo…' : 'Aceitar convite'}
      </Btn>
      <Btn tone="ghost" onPress={() => decide('decline')} disabled={busy}>
        Recusar
      </Btn>
    </Page>
  );
}

function LobbyOpen() {
  const nav = useNav();
  const { palette } = useTheme();
  return (
    <Page brandHeader title="Lobbies abertos">
      <ChipRow>
        <Chip on>Futebol 5x5</Chip>
        <Chip on>Hoje</Chip>
        <Chip>Até 10 km</Chip>
      </ChipRow>
      <Card onPress={() => nav.go('lobby-detail')}>
        <Row between>
          <Badge tone="lime">2 VAGAS</Badge>
          <Txt variant="tiny">20:00</Txt>
        </Row>
        <Txt variant="h2" style={{ marginTop: 6, marginBottom: 2 }}>
          Arena Sul · 5x5
        </Txt>
        <Txt variant="tiny">Centro · 4,2 km · casual · 7 ingressos</Txt>
        <Row between style={{ marginTop: 12 }}>
          <View style={{ flexDirection: 'row' }}>
            <IdentityBadge size={34} identity={identityFromSeed('lobby-a')} palette={palette} />
            <IdentityBadge size={34} identity={identityFromSeed('lobby-b')} palette={palette} />
            <IdentityBadge size={34} identity={identityFromSeed('lobby-c')} palette={palette} />
          </View>
          <Btn tone="primary" small block={false} onPress={() => nav.go('lobby-detail')}>
            Entrar
          </Btn>
        </Row>
      </Card>
      <Card>
        <Row between>
          <Badge>CHEIO</Badge>
          <Txt variant="tiny">21:00</Txt>
        </Row>
        <Txt variant="h2" style={{ marginTop: 6, marginBottom: 2 }}>
          Arena Norte · 5x5
        </Txt>
        <Txt variant="tiny">Zona Norte · 8,1 km · casual · 6 ingressos</Txt>
        <Row between style={{ marginTop: 12 }}>
          <Txt variant="tiny">Fila de espera disponível</Txt>
          <Btn tone="ghost" small block={false} go="lobby-full">
            Esperar
          </Btn>
        </Row>
      </Card>
      <Btn tone="ghost" icon="plus" go="lobby-create">
        Criar lobby manual
      </Btn>
    </Page>
  );
}

function nextLobbySlot(): { date: string; time: string } {
  const slot = new Date(Date.now() + 2 * 3_600_000);
  slot.setMinutes(Math.ceil(slot.getMinutes() / 30) * 30, 0, 0);
  return { date: localDateToKey(slot), time: timeOnly(slot) };
}

function LobbyCreate() {
  const nav = useNav();
  const { palette } = useTheme();
  const {
    session,
    profile,
    catalog,
    seasonPass,
    lobbyKeysBalance,
    refreshLobbyKeys,
    applyConfirmedLobbyKeys,
  } = useApp();
  const initialSlot = useMemo(() => nextLobbySlot(), []);
  const [sportId, setSportId] = useState('');
  const [formatId, setFormatId] = useState('');
  const [date, setDate] = useState(initialSlot.date);
  const [time, setTime] = useState(initialSlot.time);
  const [duration, setDuration] = useState('');
  const [level, setLevel] = useState<'' | 'beginner' | 'intermediate' | 'advanced'>('');
  const [entry, setEntry] = useState<'invited' | 'direct' | 'approval'>('invited');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<LobbyCreateFailure | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  /** Saldo confirmado unificado no app (`lobbyKeysBalance`); `null` = desconhecido. */
  const keyBalance = lobbyKeysBalance;
  const [activeLobbyId, setActiveLobbyId] = useState<string | null>(null);
  /** Chaves/catálogo são carregados uma vez por conta, nunca a cada toque. */
  const keysLoadedFor = useRef<string | null>(null);
  const sports = useMemo(() => catalog.filter((sport) => sport.formats.length > 0), [catalog]);
  const activeSportId = sportId || sports[0]?.id || '';
  const activeSport = sports.find((sport) => sport.id === activeSportId) ?? sports[0];
  const formats = activeSport?.formats ?? [];
  const activeFormat = formats.find((format) => format.id === formatId) ?? formats[0];
  const activeFormatId = activeFormat?.id ?? '';

  useEffect(() => {
    if (!session || keysLoadedFor.current === session.userId) {
      return;
    }
    keysLoadedFor.current = session.userId;
    let active = true;
    api.lobbyKeys
      .get(session.accessToken)
      .then((value) => {
        if (!active) {
          return;
        }
        // Aplica o saldo confirmado no estado global (semeia cache/ref; só
        // anima se já havia saldo confirmado anterior diferente).
        applyConfirmedLobbyKeys(value, true);
        const lobby = value.active_lobby;
        setActiveLobbyId(lobby?.lobby_id ?? lobby?.id ?? null);
      })
      .catch(() => {
        if (!active) {
          return;
        }
        // Saldo desconhecido é estado normal: sem selo, sem aviso, sem retry
        // automático a cada toque. A criação continua e o servidor decide.
      });
    return () => {
      active = false;
    };
  }, [applyConfirmedLobbyKeys, session]);

  const hasActiveLobby = !!activeLobbyId;
  const keyBalanceKnown = keyBalance !== null;
  const hasKeys = (keyBalance ?? 0) > 0;
  const passCoversLobby = seasonPassCoversQueueLobby(seasonPass);
  const requiresKey = entry !== 'invited' && !passCoversLobby;
  // Só bloqueia quando o saldo é conhecido e é zero. Saldo desconhecido não
  // vira "sem chaves": o servidor responde com lobby_key_required se precisar.
  // Com o Passe de Elite ativo, os modos de fila não consomem chave.
  const keyLocked = keyBalanceKnown && !hasKeys && !passCoversLobby;
  const entryCards: {
    id: 'invited' | 'direct' | 'approval';
    title: string;
    description: string;
    key: boolean;
  }[] = [
    {
      id: 'invited',
      title: 'Só convidados',
      description: 'Time fechado, só quem você convidar. Não aparece na fila.',
      key: false,
    },
    {
      id: 'direct',
      title: 'Entrar direto',
      description: 'Jogadores da fila casual ocupam vaga na hora.',
      key: true,
    },
    {
      id: 'approval',
      title: 'Aprovar pedidos',
      description: 'Você recebe pedidos de entrada e decide.',
      key: true,
    },
  ];
  const timeSlot = roundUpTimeSlot(time);

  const submit = async () => {
    if (busy) {
      return;
    }
    setCreatedId(null);
    if (!session) {
      setFailure({
        code: 'unauthorized',
        kind: 'auth',
        message: 'Sua sessão expirou. Entre de novo para criar o lobby.',
        retry: false,
      });
      return;
    }
    if (hasActiveLobby) {
      setFailure(lobbyCreateFailure('active_lobby_exists'));
      return;
    }
    if (!activeFormat) {
      setFailure({
        code: 'invalid_format',
        kind: 'validation',
        message: 'Escolha o formato do lobby.',
        retry: false,
      });
      return;
    }
    if (requiresKey && keyLocked) {
      setFailure(lobbyCreateFailure('lobby_key_required'));
      return;
    }
    // O horário enviado é sempre o slot de 30 min arredondado para cima.
    const normalizedTime = roundUpTimeSlot(time);
    if (!normalizedTime) {
      setFailure({
        code: 'invalid_start_time',
        kind: 'validation',
        message: 'Escolha um horário entre 00:00 e 23:30.',
        retry: true,
      });
      return;
    }
    const day = dateKeyToLocalDate(date);
    if (!day) {
      setFailure(lobbyCreateFailure('invalid_start_time'));
      return;
    }
    if (normalizedTime !== time) {
      setTime(normalizedTime);
    }
    const [hours, minutesOfHour] = normalizedTime.split(':').map(Number);
    const startsAt = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
      hours,
      minutesOfHour,
      0,
      0,
    );
    if (startsAt.getTime() <= Date.now()) {
      setFailure({
        code: 'invalid_start_time',
        kind: 'validation',
        message: 'Escolha uma data e um horário futuros.',
        retry: true,
      });
      return;
    }
    const minutes = Number(duration || activeFormat.duration_minutes);
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 240) {
      setFailure(lobbyCreateFailure('invalid_duration'));
      return;
    }
    const profileLevel = profile?.sports.find((sport) => sport.format_id === activeFormatId)?.level;
    const chosenLevel =
      level ||
      (profileLevel === 'beginner' || profileLevel === 'intermediate' || profileLevel === 'advanced'
        ? profileLevel
        : undefined);
    setBusy(true);
    setFailure(null);
    try {
      const created = await api.closedLobbies.create(session.accessToken, {
        format_id: activeFormatId,
        // Quadra privada não existe no JOGA: o payload nunca carrega PRIVATE.
        court_type: 'PUBLIC',
        ...(chosenLevel ? { level: chosenLevel } : {}),
        scheduled_start_at: startsAt.toISOString(),
        duration_minutes: minutes,
        queue_join_mode: entry === 'direct' ? 'AUTO' : entry === 'approval' ? 'APPROVAL' : 'CLOSED',
      });
      setCreatedId(created.id);
      rememberLobbyForUser(session.userId, created.id);
      nav.toast('Lobby criado.');
      if (requiresKey) {
        // Servidor confirmou o lobby: relê as chaves e compara o saldo
        // confirmado anterior; se o disponível não mudou, mostra só o giro
        // ("1 chave em uso"). Erro na releitura não anima.
        void refreshLobbyKeys({ heldIfUnchanged: true });
      }
    } catch (error) {
      const code = error instanceof ApiError ? error.code : '';
      const status = error instanceof ApiError ? error.status : 0;
      setFailure(lobbyCreateFailure(code, status));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page brandHeader title="Criar lobby">
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <KeyBalance balance={lobbyKeysBalance} variant="chip" />
        <TextBtn onPress={() => nav.go('lobby-keys')}>Como ganhar chaves</TextBtn>
      </View>

      {createdId ? (
        <Card tone="blue" padding={14}>
          <Txt variant="label">Lobby criado</Txt>
          <Txt variant="tiny" style={{ marginTop: 3 }}>
            Ele já está na sua conta com o modo escolhido.
          </Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            <Btn
              small
              block={false}
              tone="primary"
              onPress={() => nav.go('lobby-view', { lobbyId: createdId })}
            >
              Abrir lobby
            </Btn>
            <Btn small block={false} tone="ghost" onPress={() => nav.go('lobbies')}>
              Ver lobbies
            </Btn>
          </View>
        </Card>
      ) : null}
      {failure ? (
        <Notice tone="orange" icon={failure.kind === 'network' ? 'wifi-off' : 'alert'}>
          {failure.message}
        </Notice>
      ) : null}
      {failure?.cta === 'lobbies' ? (
        <TextBtn onPress={() => nav.go('lobbies')}>Ver meus lobbies</TextBtn>
      ) : null}
      {failure?.cta === 'keys' ? (
        <TextBtn onPress={() => nav.go('lobby-keys')}>Como ganhar chaves</TextBtn>
      ) : null}
      {failure?.retry ? (
        <Btn tone="ghost" onPress={() => void submit()} disabled={busy}>
          Tentar de novo
        </Btn>
      ) : null}
      {hasActiveLobby ? (
        <Notice tone="orange" icon="lock">
          Você já tem um lobby ativo. Cancele o atual para criar outro.
        </Notice>
      ) : null}

      <Field label="Esporte">
        <ChipRow>
          {sports.map((sport) => (
            <Chip
              key={sport.id}
              on={activeSportId === sport.id}
              onPress={() => {
                setSportId(sport.id);
                setFormatId('');
              }}
            >
              {sport.name}
            </Chip>
          ))}
        </ChipRow>
      </Field>
      <Field label="Formato">
        <ChipRow>
          {formats.map((format) => (
            <Chip
              key={format.id}
              on={activeFormatId === format.id}
              onPress={() => {
                setFormatId(format.id);
                setDuration('');
              }}
            >
              {format.name}
            </Chip>
          ))}
        </ChipRow>
      </Field>
      {activeFormat ? (
        <Txt variant="tiny">
          {`Mínimo 2 jogadores · máximo ${activeFormat.total_participants} · times de ${activeFormat.team_size}. O formato define o teto.`}
        </Txt>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <DateField value={date} onChange={setDate} />
        </View>
        <View style={{ flex: 1 }}>
          <TimeField
            label="Horário"
            value={time}
            onChange={setTime}
            roundToMinutes={30}
            accessibilityLabel="Horário do lobby"
          />
        </View>
      </View>
      <Txt variant="tiny">
        {timeSlot
          ? `Slot de 30 min · começa às ${timeSlot}`
          : 'Use HH:MM; o horário arredonda para o próximo slot de 30 min.'}
      </Txt>
      <Field label="Duração (min)">
        <Input
          value={duration}
          onChangeText={(value) => setDuration(value.replace(/\D/g, '').slice(0, 3))}
          keyboardType="number-pad"
          inputMode="numeric"
          maxLength={3}
          placeholder={String(activeFormat?.duration_minutes ?? 60)}
        />
      </Field>
      <Field label="Quadra">
        <ChipRow>
          <Chip on accessibilityLabel="Quadra do lobby: pública">
            Pública
          </Chip>
          <Chip
            blocked
            accessibilityLabel="Quadra do lobby: privada. Indisponível nesta versão"
            onPress={() => nav.openModal(BETA_COURT_MODAL_ID)}
          >
            Privada
          </Chip>
        </ChipRow>
      </Field>
      <Field label="Nível">
        <ChipRow>
          {[
            { id: '' as const, label: 'Do perfil' },
            { id: 'beginner' as const, label: 'Iniciante' },
            { id: 'intermediate' as const, label: 'Intermediário' },
            { id: 'advanced' as const, label: 'Avançado' },
          ].map((option) => (
            <Chip key={option.label} on={level === option.id} onPress={() => setLevel(option.id)}>
              {option.label}
            </Chip>
          ))}
        </ChipRow>
      </Field>

      <View style={{ gap: 10 }}>
        <SectionTitle right={<TextBtn onPress={() => nav.go('lobby-keys')}>Como ganhar</TextBtn>}>
          Quem pode entrar?
        </SectionTitle>
        <View style={{ gap: 10 }}>
          {entryCards.map((card) => {
            const selected = entry === card.id;
            const locked = card.key && keyLocked;
            return (
              <Pressable
                key={card.id}
                onPress={() => {
                  if (locked) {
                    nav.toast('Você não tem chaves. Use só convidados (grátis).');
                    return;
                  }
                  setEntry(card.id);
                }}
                disabled={hasActiveLobby}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: locked || hasActiveLobby }}
                style={({ pressed }) => ({
                  borderRadius: 18,
                  borderWidth: selected ? 2 : 1,
                  borderColor: selected ? palette.ink : palette.line,
                  backgroundColor: palette.surface2,
                  padding: 14,
                  gap: 7,
                  opacity: hasActiveLobby ? 0.5 : locked ? 0.55 : pressed ? 0.9 : 1,
                })}
              >
                <Row between gap={8}>
                  <Row gap={8}>
                    <View
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: 9,
                        borderWidth: 2,
                        borderColor: selected ? palette.ink : palette.lineStrong,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {selected ? (
                        <View
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: 4,
                            backgroundColor: palette.ink,
                          }}
                        />
                      ) : null}
                    </View>
                    <Text
                      style={{
                        fontSize: 14,
                        lineHeight: 19,
                        fontWeight: '800',
                        color: palette.ink,
                      }}
                    >
                      {card.title}
                    </Text>
                  </Row>
                  {card.key ? (
                    <Badge tone="lime">{passCoversLobby ? 'SEM CHAVE' : '1 CHAVE'}</Badge>
                  ) : (
                    <Badge>GRÁTIS</Badge>
                  )}
                </Row>
                <Text style={{ fontSize: 12.5, lineHeight: 17, color: palette.muted }}>
                  {card.description}
                </Text>
                {locked ? (
                  <Text
                    style={{
                      fontSize: 12,
                      lineHeight: 16,
                      fontWeight: '800',
                      color: palette.limeDeep,
                    }}
                  >
                    Sem chaves · como ganhar chaves →
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>

      {keyBalanceKnown && (!passCoversLobby || (keyBalance ?? 0) > 0) ? (
        <Card tone="flat" padding={14}>
          {(keyBalance ?? 0) > 0 ? (
            <Row between gap={8}>
              <Txt variant="tiny" style={{ flexShrink: 1 }}>
                {`Suas chaves: ${keyBalance} · expiram no fim da temporada`}
              </Txt>
              <TextBtn onPress={() => nav.go('lobby-keys')}>Extrato</TextBtn>
            </Row>
          ) : (
            <View style={{ gap: 8 }}>
              <Txt variant="label">Você não tem chaves</Txt>
              <Txt variant="tiny">
                Ganhe no passe (níveis 12, 20 e 28) ou indique um amigo. Enquanto isso, crie um
                lobby só de convidados.
              </Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Btn small block={false} tone="primary" onPress={() => nav.go('season-track')}>
                  Ganhar no passe
                </Btn>
                <Btn small block={false} tone="ghost" onPress={() => nav.go('add-friend')}>
                  Indicar amigo
                </Btn>
              </View>
            </View>
          )}
        </Card>
      ) : null}

      <Notice tone="blue" icon="info">
        {passCoversLobby
          ? 'Com o Passe de Elite ativo, “Entrar direto” e “Aprovar pedidos” não gastam chave. “Só convidados” continua grátis para todos.'
          : 'A chave é reservada ao criar um lobby aberto à fila e só é consumida quando a partida confirmar. Se o lobby for cancelado antes, ela volta. Na beta todo lobby usa quadra pública e não há cobrança em dinheiro.'}
      </Notice>

      <Btn tone="primary" onPress={submit} disabled={hasActiveLobby || busy}>
        {hasActiveLobby
          ? 'Você já tem 1 lobby ativo'
          : busy
            ? 'Criando…'
            : requiresKey
              ? 'Criar lobby · usar 1 chave'
              : 'Criar lobby'}
      </Btn>
      {activeLobbyId ? (
        <Btn tone="ghost" onPress={() => nav.go('lobby-view', { lobbyId: activeLobbyId })}>
          Ver lobby ativo
        </Btn>
      ) : (
        <Btn tone="ghost" onPress={() => nav.go('lobbies')}>
          Ver lobbies
        </Btn>
      )}
    </Page>
  );
}

function LobbyVote() {
  const nav = useNav();
  const [vote, setVote] = useState<'yes' | 'no' | null>(null);
  return (
    <Page brandHeader title="Troca de quadra">
      <Card>
        <Row between>
          <Badge tone="lime">PROPOSTA</Badge>
          <Txt variant="tiny">expira em 18 min</Txt>
        </Row>
        <Txt variant="h2" style={{ marginTop: 8, marginBottom: 2 }}>
          Arena Norte
        </Txt>
        <Txt variant="tiny">Ter, 17 nov · 20:00 · 8,1 km · mesma faixa</Txt>
      </Card>
      <Card>
        <Row between>
          <Txt variant="h3">Votos</Txt>
          <Badge>6 de 10</Badge>
        </Row>
        <View style={{ marginTop: 10, marginBottom: 10 }}>
          <Progress value={60} />
        </View>
        <Row between>
          <Txt variant="tiny">6 sim · 2 não · 2 sem voto</Txt>
          <Txt variant="tiny">maioria de 50%</Txt>
        </Row>
      </Card>
      <Notice tone="orange" icon="alert">
        Aprovação exige maioria. A reserva atual não é cancelada automaticamente.
      </Notice>
      <BtnRow>
        <Btn
          tone={vote === 'yes' ? 'primary' : 'ghost'}
          onPress={() => {
            setVote('yes');
            nav.toast('Voto sim registrado no protótipo');
          }}
        >
          Votar sim
        </Btn>
        <Btn
          tone={vote === 'no' ? 'primary' : 'ghost'}
          onPress={() => {
            setVote('no');
            nav.toast('Voto não registrado no protótipo');
          }}
        >
          Votar não
        </Btn>
      </BtnRow>
      {vote ? (
        <Notice tone="lime" icon="check">
          Voto registrado. O resultado aparece quando a votação encerrar.
        </Notice>
      ) : null}
    </Page>
  );
}

function LobbyCanceled() {
  return (
    <Page brandHeader title="Partida">
      <StateScreen
        icon="alert"
        title="Lobby desfeito"
        text="Não houve confirmação suficiente. Já estamos buscando outra partida para você."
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
    </Page>
  );
}

function LobbyFull() {
  const nav = useNav();
  return (
    <Page brandHeader title="Partida cheia">
      <StateScreen
        icon="users"
        title="Todas as vagas ocupadas"
        text="A partida está cheia. Você pode entrar na fila de espera; se alguém sair, o convite respeita a ordem e o prazo."
        actions={
          <>
            <Btn tone="primary" disabled>
              Fila de espera em implantação
            </Btn>
            <Btn tone="ghost" onPress={() => nav.go('queue', { mode: 'casual' })}>
              Ver outras partidas
            </Btn>
          </>
        }
      />
    </Page>
  );
}

function ProfileMe() {
  const nav = useNav();
  const { palette, cardThemeId } = useTheme();
  const {
    profile,
    progress,
    track,
    ratings,
    stats,
    clan,
    primaryFormatId,
    loadRating,
    loadProfile,
    onboarding,
    loadStats,
    loadSeason,
    badges,
    visual,
    wallet,
    hydrated,
    visualCatalog,
    avatar,
    session,
  } = useApp();
  const [shareOpen, setShareOpen] = useState(false);
  const [globalPosition, setGlobalPosition] = useState<number | null>(null);
  const captureTarget = useRef<ComponentRef<typeof View>>(null);
  const storyTarget = useRef<ComponentRef<typeof View>>(null);
  // Só usa o formato principal depois da hidratação (bootstrap fresco):
  // perfil antigo em cache sem `main_format_id` não guia o elo/emblema.
  const formatId = hydrated ? primaryFormatId : null;
  const token = session?.accessToken ?? null;
  const userId = session?.userId ?? null;
  // A aba de perfil pode montar já focada (troca de aba): o mount precisa
  // buscar o perfil fresco, e o foco cobre a volta de Editar perfil/outras telas.
  useEffect(() => {
    void loadProfile({ force: true }).catch(() => undefined);
  }, [loadProfile]);
  useScreenFocus('profile-me', () => {
    void loadProfile({ force: true }).catch(() => undefined);
  });
  useEffect(() => {
    if (formatId) {
      loadRating(formatId).catch(() => undefined);
    }
  }, [formatId, loadRating]);
  useEffect(() => {
    loadStats().catch(() => undefined);
  }, [loadStats]);
  useEffect(() => {
    loadSeason().catch(() => undefined);
  }, [loadSeason]);
  const rating = formatId ? ratingForFormat(ratings, formatId) : undefined;
  // Posição no ranking GLOBAL (sem filtro de formato): é `me.position` de
  // `GET /rankings`; `rating.position` é só do formato e não serve para o
  // rodapé "#N GERAL".
  useEffect(() => {
    if (!token || !userId) {
      return;
    }
    let active = true;
    api.ratings
      .ranking(token, { limit: 1, offset: 0 })
      .then((result) => {
        if (active) {
          setGlobalPosition(result?.me?.position ?? null);
        }
      })
      .catch(() => {
        if (active) {
          setGlobalPosition(null);
        }
      });
    return () => {
      active = false;
    };
  }, [token, userId, rating?.last_rated_at]);
  const sportLabel = profileMainSportLabel(profile, formatId);
  const bio = profileBioText(profile);
  const snapshot = seasonSnapshot(track, progress);
  const trail = trailSummary(track, snapshot.level, snapshot.xp, snapshot.nextXp);
  const name = profile?.display_name ?? onboarding.displayName ?? 'Jogador';
  // O clã vem do estado global: já está disponível no primeiro frame em que o
  // perfil renderiza e não depende de uma segunda chamada ou de scroll.
  const personalClan = profileClanName(clan?.name, hydrated);
  const presence =
    stats?.totals.presence_rate != null ? `${Math.round(stats.totals.presence_rate * 100)}%` : '—';
  const division = rating?.provisional
    ? 'Provisório'
    : rating
      ? divisionLabel(rating.division)
      : '—';
  const tag = profileTagForCard(profile?.tag);
  // Topo do card e prévia pública usam o código real da temporada do servidor.
  const seasonLabel = profileCardSeasonLabel({
    progressCode: progress?.season.code,
    trackCode: track?.season.code,
  });
  const qualifier = rating && !rating.provisional ? division.toUpperCase() : 'PROVISÓRIO';
  const record = stats?.totals.matches ?? 0;
  const seasonEndsAt = progress?.season?.ends_at ?? null;
  const [seasonNow, setSeasonNow] = useState(() => Date.now());

  // Tick de 60 s: não faz poll de rede. Para em segundo plano e faz tick
  // imediato no mount e ao voltar ao foreground.
  useEffect(() => {
    if (!seasonEndsAt) {
      return;
    }
    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const start = () => {
      stop();
      setSeasonNow(Date.now());
      timer = setInterval(() => setSeasonNow(Date.now()), 60_000);
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        start();
      } else {
        stop();
      }
    });
    if (AppState.currentState === 'active') {
      start();
    }
    return () => {
      stop();
      subscription.remove();
    };
  }, [seasonEndsAt]);

  const seasonCountdown = formatSeasonCountdown(seasonEndsAt, new Date(seasonNow));
  const cardData: ProfileCardData = {
    name,
    tag,
    clanName: personalClan,
    tier: progress ? tierLabel(progress.tier) : null,
    level: progress?.level ?? null,
    qualifier,
    seasonLabel,
    position: globalPosition,
    sportLabel,
    op: rating?.op ?? null,
    elo: rating?.elo ?? null,
    subdivision: rating?.subdivision ?? null,
    inPlacement: rating
      ? rating.in_placement === true || rating.provisional === true
        ? true
        : (rating.in_placement ?? null)
      : null,
    placementMatchesPlayed: rating?.placement_matches_played ?? null,
    inLegend: rating?.in_legend ?? null,
    divisionProgress: rating && !rating.provisional ? rating.progress : null,
    record,
    wins: stats?.totals.wins ?? null,
    winstreak: progress?.streak.current ?? null,
    badges: equippedBadgeNames(badges),
    // Métricas do perfil próprio: o card compartilhado mostra os mesmos blocos
    // da tela, sem inventar dado. No perfil público elas chegam ausentes.
    presence,
    walletTickets: wallet?.balance ?? null,
    badgeCount: badges.length,
    seasonCountdown: seasonCountdown?.short ?? null,
    visual,
    catalog: visualCatalog,
    avatarUrl: avatar?.avatar_url,
  };
  return (
    <>
      {shareOpen ? (
        <>
          <View
            ref={captureTarget}
            collapsable={false}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: 360,
              height: 450,
              backgroundColor: palette.bg,
            }}
          >
            <ProfileCard
              data={cardData}
              variant="shared"
              imageMode
              width={360}
              height={450}
              themeId={cardThemeId}
            />
          </View>
          <View
            ref={storyTarget}
            collapsable={false}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: STORY_LAYOUT_WIDTH,
              height: STORY_LAYOUT_HEIGHT,
            }}
          >
            <StoryShareCard data={cardData} />
          </View>
        </>
      ) : null}
      <Page
        brandHeader
        rightNode={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <NotificationBell />
            <IconBtn icon="share" label="Compartilhar cartão" onPress={() => setShareOpen(true)} />
            <TutorialAnchor id="profile-settings">
              <IconBtn icon="gear" label="Configurações" go="settings" />
            </TutorialAnchor>
          </View>
        }
      >
        <TutorialAnchor id="profile-card">
          <ProfileCard
            data={cardData}
            variant="own"
            themeId={cardThemeId}
            onPress={() => nav.go('profile-edit')}
            onPressLabel="Editar perfil"
            onPressBadges={() => nav.go('badges')}
          />
        </TutorialAnchor>

        {bio ? (
          <Card padding={14} style={{ gap: 6 }}>
            <Text
              style={{
                fontSize: 11,
                lineHeight: 15,
                fontWeight: '800',
                letterSpacing: 1.2,
                textTransform: 'uppercase',
                color: palette.muted,
              }}
            >
              Bio
            </Text>
            <View accessible accessibilityLabel={`Bio: ${bio}`}>
              <Text style={{ fontSize: 15, lineHeight: 22, color: palette.ink }}>{bio}</Text>
            </View>
          </Card>
        ) : null}

        <Card
          padding={14}
          onPress={() => nav.go('season-track')}
          accessibilityLabel="Abrir trilha da temporada"
        >
          <Row between gap={12}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={{ fontSize: 14, lineHeight: 19, fontWeight: '800', color: palette.ink }}>
                Sua trilha
              </Text>
              <Text style={{ fontSize: 13, lineHeight: 18, color: palette.muted }}>
                {!hydrated
                  ? 'Nível carregando…'
                  : trail.level != null
                    ? levelProgressLabel(trail, number)
                    : 'Nível e recompensas da temporada'}
              </Text>
            </View>
            <Text style={{ fontSize: 18, lineHeight: 20, color: palette.muted }}>→</Text>
          </Row>
        </Card>

        <View style={{ gap: 10 }}>
          <SectionTitle>Meu desempenho</SectionTitle>
          <CardList>
            <ListRow onPress={() => nav.go('ranking')}>
              <ListIcon icon="trophy" />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>Ranking</Text>
                <Text style={{ fontSize: 13, color: palette.muted }}>Sua posição por formato</Text>
              </View>
              <Text style={{ color: palette.muted }}>›</Text>
            </ListRow>
            <ListRow onPress={() => nav.go('stats')}>
              <ListIcon icon="flame" />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                  Estatísticas
                </Text>
                <Text style={{ fontSize: 13, color: palette.muted }}>
                  Resumo, evolução, quadras e horários
                </Text>
              </View>
              <Text style={{ color: palette.muted }}>›</Text>
            </ListRow>
            <ListRow onPress={() => nav.go('badges')}>
              <ListIcon icon="medal" />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                  Insígnias
                </Text>
                <Text style={{ fontSize: 13, color: palette.muted }}>
                  {badges.length ? `${badges.length} conquistadas` : 'Medalhas e conquistas'}
                </Text>
              </View>
              <Text style={{ color: palette.muted }}>›</Text>
            </ListRow>
            <ListRow last onPress={() => nav.go('season')}>
              <ListIcon icon="crown" />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                  Temporada
                </Text>
                <Text style={{ fontSize: 13, color: palette.muted }}>Trilha, missões e Passe</Text>
              </View>
              <Text style={{ color: palette.muted }}>›</Text>
            </ListRow>
          </CardList>
        </View>

        <View style={{ gap: 10 }}>
          <SectionTitle>Ingressos</SectionTitle>
          <CardList>
            <ListRow last onPress={() => nav.go('wallet')}>
              <ListIcon icon="wallet" />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                  Ingressos e assinatura
                </Text>
                <Text style={{ fontSize: 13, color: palette.muted }}>
                  {wallet
                    ? `${wallet.balance} ingressos · extrato e assinatura`
                    : 'Saldo, extrato e assinatura'}
                </Text>
              </View>
              <Text style={{ color: palette.muted }}>›</Text>
            </ListRow>
          </CardList>
        </View>

        <View style={{ gap: 10 }}>
          <SectionTitle>Minhas reservas</SectionTitle>
          <CardList>
            <ListRow last onPress={() => nav.go('booking-history')}>
              <ListIcon icon="cal" />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                  Histórico de reservas
                </Text>
                <Text style={{ fontSize: 13, color: palette.muted }}>
                  Quadras e horários reservados
                </Text>
              </View>
              <Text style={{ color: palette.muted }}>›</Text>
            </ListRow>
          </CardList>
        </View>

        <View style={{ gap: 10 }}>
          <SectionTitle>Conta</SectionTitle>
          <CardList>
            <ListRow onPress={() => nav.go('credentials')}>
              <ListIcon icon="mail" />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                  E-mail e senha
                </Text>
                <Text style={{ fontSize: 13, color: palette.muted }}>Login e recuperação</Text>
              </View>
              <Text style={{ color: palette.muted }}>›</Text>
            </ListRow>
            <ListRow onPress={() => nav.go('security')}>
              <ListIcon icon="shield" />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                  Segurança e dispositivos
                </Text>
                <Text style={{ fontSize: 13, color: palette.muted }}>
                  Passkeys, dispositivos e sessões
                </Text>
              </View>
              <Text style={{ color: palette.muted }}>›</Text>
            </ListRow>
            <ListRow last onPress={() => nav.go('privacy')}>
              <ListIcon icon="lock" />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                  Privacidade
                </Text>
                <Text style={{ fontSize: 13, color: palette.muted }}>
                  Convites, região e bloqueios
                </Text>
              </View>
              <Text style={{ color: palette.muted }}>›</Text>
            </ListRow>
          </CardList>
          <Btn tone="ghost" icon="logout" modal="logout">
            Sair da conta
          </Btn>
        </View>
      </Page>
      <CardShareSheet
        visible={shareOpen}
        data={cardData}
        captureTarget={captureTarget}
        storyTarget={storyTarget}
        onClose={() => setShareOpen(false)}
      />
    </>
  );
}

function ProfileOther() {
  const nav = useNav();
  const { palette, cardThemeId: ownCardThemeId } = useTheme();
  const {
    profile,
    clan,
    session,
    blocks,
    loadSocial,
    matches,
    hydrated,
    visual,
    progress,
    track,
    ratings,
    stats,
    badges,
    primaryFormatId,
    loadRating,
    loadProfile,
    visualCatalog,
    avatar,
  } = useApp();
  const token = session?.accessToken ?? null;
  const userId = typeof nav.params.userId === 'string' ? nav.params.userId : '';
  const seedName = typeof nav.params.name === 'string' ? nav.params.name : '';
  const seedTag = typeof nav.params.tag === 'string' ? nav.params.tag : '';
  // O olhinho abre o próprio perfil; a rota também serve o perfil de terceiros.
  const isSelf = nav.params.self === true || (!!userId && userId === session?.userId);
  const [player, setPlayer] = useState<PublicPlayer | null>(null);
  const [selfPosition, setSelfPosition] = useState<number | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(isSelf ? 'ready' : 'loading');
  const [errorCode, setErrorCode] = useState('');
  const [relation, setRelation] = useState<string | null>(isSelf ? 'none' : null);
  const [friendBusy, setFriendBusy] = useState(false);
  const [friendError, setFriendError] = useState('');
  const [friendNotice, setFriendNotice] = useState('');

  const loadPlayer = useCallback(async () => {
    if (isSelf) {
      setStatus('ready');
      return;
    }
    if (!token || !userId) {
      setErrorCode('user_not_found');
      setStatus('error');
      return;
    }
    setStatus('loading');
    setErrorCode('');
    try {
      const result = await api.users.get(token, userId);
      setPlayer(result);
      setRelation(result.relation);
      setStatus('ready');
    } catch (error) {
      setErrorCode(error instanceof ApiError ? error.code : '');
      setStatus('error');
    }
  }, [isSelf, token, userId]);

  useEffect(() => {
    // Carga única do perfil público; o estado só muda quando a resposta chega.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadPlayer();
  }, [loadPlayer]);

  // O próprio perfil público também usa o rating confirmado do formato
  // principal (antes ficava sem elo quando aberto antes do perfil próprio).
  useEffect(() => {
    if (isSelf && primaryFormatId) {
      loadRating(primaryFormatId).catch(() => undefined);
    }
  }, [isSelf, primaryFormatId, loadRating]);

  useEffect(() => {
    if (isSelf) {
      void loadProfile({ force: true }).catch(() => undefined);
    }
  }, [isSelf, loadProfile]);

  useScreenFocus('profile-other', () => {
    if (isSelf) {
      void loadProfile({ force: true }).catch(() => undefined);
    }
  });

  // No próprio perfil (rota do olhinho), busca a posição no ranking global.
  useEffect(() => {
    if (!isSelf || !token) {
      return;
    }
    let active = true;
    api.ratings
      .ranking(token, { limit: 1, offset: 0 })
      .then((result) => {
        if (active) {
          setSelfPosition(result?.me?.position ?? null);
        }
      })
      .catch(() => {
        if (active) {
          setSelfPosition(null);
        }
      });
    return () => {
      active = false;
    };
  }, [isSelf, token, session?.userId]);

  const reloadSocial = useCallback(() => {
    void loadSocial().catch(() => undefined);
  }, [loadSocial]);

  if (!isSelf && status === 'error') {
    const notFound = errorCode === 'user_not_found';
    return (
      <Page brandHeader title="Perfil do jogador">
        <StateScreen
          icon={notFound ? 'user' : 'wifi-off'}
          title={notFound ? 'Jogador não encontrado' : 'Não foi possível abrir o perfil'}
          text={
            notFound
              ? 'Esta conta não está disponível para outros jogadores.'
              : 'Verifique a conexão e tente de novo.'
          }
          actions={
            notFound ? (
              <Btn tone="ghost" back>
                Voltar
              </Btn>
            ) : (
              <Btn tone="primary" onPress={() => void loadPlayer()}>
                Tentar novamente
              </Btn>
            )
          }
        />
      </Page>
    );
  }

  const name =
    (isSelf ? profile?.display_name : player?.display_name)?.trim() || seedName.trim() || 'Jogador';
  const tag = isSelf ? profile?.tag : (player?.tag ?? seedTag);
  const tagLabel = profileTagLabel(tag);
  const publicClan = isSelf ? clan : player?.clan;
  const clanName = isSelf
    ? profileClanName(clan?.name, hydrated)
    : profileClanName(player?.clan?.name, status === 'ready');
  const publicStatus = publicProfileStatus(isSelf, relation);
  const showAddFriend = canRequestFriendship(isSelf, relation);
  const blockedByMe = blocks.some((person) => person.user_id === userId);
  const canMessage = !isSelf && relation === 'friend' && !!userId && !blockedByMe;
  const inviteLobbyId = activeLobbyIdForInvite(matches, userId);
  const publicCard = publicCardFields(player);
  const selfRating = ratingForFormat(ratings, primaryFormatId);
  const selfQualifier =
    selfRating && !selfRating.provisional
      ? divisionLabel(selfRating.division).toUpperCase()
      : 'PROVISÓRIO';
  const cardData: ProfileCardData = {
    name,
    tag: profileTagForCard(tag),
    clanName,
    tier: isSelf ? (progress ? tierLabel(progress.tier) : null) : publicCard.tier,
    level: isSelf ? (progress?.level ?? null) : publicCard.level,
    qualifier: isSelf ? selfQualifier : publicCard.qualifier,
    seasonLabel: isSelf
      ? profileCardSeasonLabel({
          progressCode: progress?.season.code,
          trackCode: track?.season.code,
        })
      : publicCard.seasonLabel,
    position: isSelf ? selfPosition : publicCard.position,
    sportLabel: isSelf ? profileMainSportLabel(profile, primaryFormatId) : publicCard.sportLabel,
    op: isSelf ? (selfRating?.op ?? null) : publicCard.op,
    elo: isSelf ? (selfRating?.elo ?? null) : publicCard.elo,
    subdivision: isSelf ? (selfRating?.subdivision ?? null) : publicCard.subdivision,
    inPlacement: isSelf
      ? selfRating
        ? selfRating.in_placement === true || selfRating.provisional === true
          ? true
          : (selfRating.in_placement ?? null)
        : null
      : publicCard.inPlacement,
    placementMatchesPlayed: isSelf
      ? (selfRating?.placement_matches_played ?? null)
      : publicCard.placementMatchesPlayed,
    inLegend: isSelf ? (selfRating?.in_legend ?? null) : publicCard.inLegend,
    divisionProgress: isSelf
      ? selfRating && !selfRating.provisional
        ? selfRating.progress
        : null
      : publicCard.divisionProgress,
    record: isSelf ? (stats?.totals.matches ?? 0) : publicCard.record,
    wins: isSelf ? (stats?.totals.wins ?? null) : null,
    winstreak: isSelf ? (progress?.streak.current ?? null) : publicCard.winstreak,
    badges: isSelf ? equippedBadgeNames(badges) : publicCard.badges,
    isSelf,
    visual: isSelf ? visual : publicCard.visual,
    catalog: visualCatalog,
    avatarUrl: isSelf ? (avatar?.avatar_url ?? null) : (player?.avatar_url ?? null),
  };
  // O cartão do perfil usa a arte confirmada (própria ou do jogador observado),
  // nunca o tema claro/escuro do app.
  const cardThemeId = isSelf ? ownCardThemeId : publicCard.themeId;
  const bio = profileBioText(isSelf ? profile : player);
  const openEditor = () => {
    const target = avatarTargetFor('me');
    if (target) {
      nav.go(target);
    }
  };

  const copyValue = async (value: string | null | undefined, label: string) => {
    const clean = value?.trim();
    if (!clean) {
      nav.toast(`Sem ${label.toLowerCase()} para copiar ainda.`);
      return;
    }
    try {
      await Clipboard.setStringAsync(clean);
      nav.toast(`${label} copiado.`);
    } catch {
      nav.toast('Não foi possível copiar agora.');
    }
  };

  const useInSearch = () => {
    const prefill = friendSearchPrefill(name, tag);
    if (!prefill.name && !prefill.tag) {
      nav.toast('Ainda não há nome ou tag para buscar.');
      return;
    }
    nav.go('add-friend', prefill);
  };

  const addFriend = async () => {
    if (!token || !player || !showAddFriend || friendBusy) {
      return;
    }
    setFriendBusy(true);
    setFriendError('');
    setFriendNotice('');
    try {
      await api.social.requestFriend(token, player.user_id);
      setRelation('outgoing_request');
      setFriendNotice('Pedido de amizade enviado.');
      reloadSocial();
    } catch (error) {
      const code = error instanceof ApiError ? error.code : '';
      if (code === 'incoming_friend_request') {
        setRelation('incoming_request');
      } else if (code === 'already_friends') {
        setRelation('friend');
      } else if (code === 'friend_request_exists') {
        setRelation('outgoing_request');
      }
      setFriendError(friendErrorCopy(code));
      reloadSocial();
    } finally {
      setFriendBusy(false);
    }
  };

  const profileLoading = !isSelf && status === 'loading';
  return (
    <Page brandHeader title={isSelf ? 'Seu perfil público' : 'Perfil do jogador'}>
      <SkeletonSwap
        loading={profileLoading}
        skeleton={<LoadingState label="Abrindo o perfil." variant="social" />}
      >
        {isSelf ? (
          <Notice tone="blue" icon="eye">
            É assim que outros jogadores veem seu perfil.
          </Notice>
        ) : null}
        <ProfileCard
          data={cardData}
          variant="shared"
          themeId={cardThemeId}
          avatarLabel={isSelf ? 'Editar perfil' : undefined}
          onPressAvatar={isSelf ? openEditor : undefined}
        />
        {bio ? (
          <Card padding={14} style={{ gap: 6 }}>
            <Text
              style={{
                fontSize: 11,
                lineHeight: 15,
                fontWeight: '800',
                letterSpacing: 1.2,
                textTransform: 'uppercase',
                color: palette.muted,
              }}
            >
              Bio
            </Text>
            <View accessible accessibilityLabel={`Bio: ${bio}`}>
              <Text style={{ fontSize: 15, lineHeight: 22, color: palette.ink }}>{bio}</Text>
            </View>
          </Card>
        ) : null}
        <Row between>
          <Badge>{publicProfileStatusLabel(publicStatus)}</Badge>
          {publicClan?.tag && clanName !== 'Sem clã' && clanName !== '—' ? (
            <Txt variant="tiny">{profileTagLabel(publicClan.tag)}</Txt>
          ) : (
            <View />
          )}
        </Row>

        {friendNotice ? (
          <Notice tone="green" icon="check">
            {friendNotice}
          </Notice>
        ) : null}
        {friendError ? (
          <Notice tone="orange" icon="alert">
            {friendError}
          </Notice>
        ) : null}

        {showAddFriend ? (
          <Btn tone="primary" icon="plus" disabled={friendBusy} onPress={() => void addFriend()}>
            {friendBusy ? 'Enviando pedido.' : 'Adicionar amigo'}
          </Btn>
        ) : null}

        <Card>
          <Row between>
            <Txt variant="h3">Nome e tag</Txt>
            <Txt variant="tiny">copiar ou usar na busca</Txt>
          </Row>
          <BtnRow>
            <Btn tone="ghost" icon="copy" small onPress={() => void copyValue(name, 'Nome')}>
              Copiar nome
            </Btn>
            <Btn
              tone="ghost"
              icon="copy"
              small
              onPress={() => void copyValue(tagLabel === '—' ? '' : tagLabel, 'Tag')}
            >
              Copiar tag
            </Btn>
          </BtnRow>
          {!isSelf ? (
            <View style={{ marginTop: 8 }}>
              <Btn tone="ghost" icon="search" onPress={useInSearch}>
                Usar na busca de amigos
              </Btn>
            </View>
          ) : null}
        </Card>

        {!isSelf ? (
          <>
            {canMessage ? (
              <Btn
                tone="primary"
                icon="chat"
                onPress={() =>
                  nav.go('friend-chat', {
                    friendId: userId,
                    name,
                    tag,
                  })
                }
              >
                Mensagem
              </Btn>
            ) : null}
            {relation === 'friend' && inviteLobbyId ? (
              <BtnRow>
                <Btn
                  tone="primary"
                  onPress={() => nav.go('lobby-invite', { lobbyId: inviteLobbyId })}
                >
                  Convidar
                </Btn>
              </BtnRow>
            ) : relation === 'friend' ? (
              <Notice tone="blue" icon="info">
                Entre em um lobby para convidar amigos.
              </Notice>
            ) : null}
            <BtnRow>
              <Btn tone="ghost" modal="block">
                Bloquear
              </Btn>
              <Btn
                tone="ghost"
                onPress={() =>
                  nav.go('report-profile', {
                    userId,
                    name,
                    lobbyId: matches.find((match) => match.lobby_id)?.lobby_id,
                  })
                }
              >
                Denunciar
              </Btn>
            </BtnRow>
          </>
        ) : null}

        <Notice tone="blue" icon="shield">
          Telefone, e-mail e localização exata não aparecem para outros jogadores.
        </Notice>
      </SkeletonSwap>
    </Page>
  );
}

function ProfileEdit() {
  const nav = useNav();
  const { palette } = useTheme();
  const {
    profile,
    session,
    loadProfile,
    applyProfile,
    email,
    visual,
    visualCatalog,
    avatar,
    setAvatar,
    badges,
  } = useApp();
  const [name, setName] = useState(profile?.display_name ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const nameDirty = useRef(false);
  const bioDirty = useRef(false);
  const [mainFormatId, setMainFormatId] = useState<string | null>(() =>
    initialMainFormatId(profile?.main_format_id, profile?.sports ?? []),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avatarOpen, setAvatarOpen] = useState(false);
  // Relê o perfil ao abrir a edição para a posse de cards (`owned_theme_ids`)
  // refletir o servidor, inclusive depois de resgatar um card na temporada.
  useEffect(() => {
    loadProfile({ force: true }).catch(() => undefined);
  }, [loadProfile]);
  // Se o perfil chegar/atualizar depois do primeiro render (cache hidratando,
  // leitura em voo), os campos ainda não editados acompanham o servidor.
  const serverName = profile?.display_name ?? '';
  const serverBio = profile?.bio ?? '';
  useEffect(() => {
    if (!nameDirty.current) {
      setName(serverName);
    }
  }, [serverName]);
  useEffect(() => {
    if (!bioDirty.current) {
      setBio(serverBio);
    }
  }, [serverBio]);
  const equippedBadges = badges.filter((badge) => badge.equipped_slot !== null).length;
  const sports = profile?.sports ?? [];
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (session) {
        const mainFormat = mainFormatToSubmit(
          profile?.main_format_id,
          mainFormatId,
          profile?.sports ?? [],
        );
        // O PUT devolve o perfil atualizado; aplicar essa resposta (e o cache)
        // garante que nome/bio/esporte principal apareçam ao voltar ao perfil.
        let updated = await api.profile.update(session.accessToken, name, bio);
        if (mainFormat) {
          updated = await api.profile.setMainFormat(session.accessToken, mainFormat);
        }
        applyProfile(updated);
      }
      nav.back();
    } catch (cause) {
      setError(errorDetail(cause));
      toastError(nav, cause);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Page brandHeader title="Editar perfil">
        <Row style={{ gap: 14 }}>
          <Pressable
            onPress={() => setAvatarOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Editar foto do perfil"
            hitSlop={8}
            style={({ pressed }) => ({ opacity: pressed ? 0.82 : 1 })}
          >
            <PlayerAvatar
              size={86}
              avatarUrl={avatar?.avatar_url}
              identity={visual}
              catalog={visualCatalog}
            />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Txt variant="h3">Foto do perfil</Txt>
            <Txt variant="tiny">
              {avatar?.avatar_url
                ? 'Sua foto do perfil · toque para trocar'
                : 'Sem foto · toque para adicionar'}
            </Txt>
            <Txt variant="tiny" style={{ marginTop: 6 }}>
              Sem foto, o perfil usa o ícone padrão de jogador.
            </Txt>
          </View>
        </Row>
        <Card>
          <Row between>
            <Txt variant="h3">Insígnias</Txt>
            <Badge>{`${equippedBadges} de 3`}</Badge>
          </Row>
          <Txt variant="tiny" style={{ marginTop: 4 }}>
            Escolha até três para aparecer no card.
          </Txt>
          <View style={{ marginTop: 10 }}>
            <Btn tone="ghost" icon="shield" onPress={() => nav.go('badges')}>
              Editar insígnias
            </Btn>
          </View>
        </Card>
        <Card>
          <Txt variant="h3">Card do perfil</Txt>
          <Txt variant="tiny" style={{ marginTop: 4 }}>
            Muda a arte do seu card e do compartilhável. Os cards da temporada aparecem quando você
            conquista.
          </Txt>
          <View style={{ marginTop: 12 }}>
            <CardThemePicker />
          </View>
        </Card>
        <Card>
          <Txt variant="h3">Esporte principal</Txt>
          <Txt variant="tiny" style={{ marginTop: 4 }}>
            Escolha o esporte exibido no card.
          </Txt>
          {sports.length === 0 ? (
            <>
              <Txt variant="tiny" style={{ marginTop: 8 }}>
                Você ainda não cadastrou modalidades. Adicione uma para escolher o esporte
                principal.
              </Txt>
              <View style={{ marginTop: 10 }}>
                <Btn tone="ghost" icon="bolt" onPress={() => nav.go('sports')}>
                  Adicionar modalidades
                </Btn>
              </View>
            </>
          ) : (
            <>
              <View style={{ marginTop: 8 }}>
                {sports.map((sport, index) => {
                  const active = mainFormatId === sport.format_id;
                  return (
                    <Pressable
                      key={sport.format_id}
                      onPress={() => setMainFormatId(sport.format_id)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active, checked: active }}
                      accessibilityLabel={`${sport.sport_name} · ${sport.format_name}`}
                      style={({ pressed }) => ({
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                        paddingVertical: 12,
                        borderTopWidth: index === 0 ? 0 : 1,
                        borderTopColor: palette.line,
                        opacity: pressed ? 0.82 : 1,
                      })}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                          {sport.sport_name}
                        </Text>
                        <Text style={{ fontSize: 13, color: palette.muted }}>
                          {sport.format_name}
                        </Text>
                      </View>
                      {active ? <Badge tone="lime">PRINCIPAL</Badge> : null}
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}
        </Card>
        <Field label="Nome de exibição">
          <Input
            value={name}
            onChangeText={(value) => {
              nameDirty.current = true;
              setName(value);
            }}
            maxLength={60}
            placeholder="Seu nome"
          />
        </Field>
        <Field label="Tag">
          <Input defaultValue={profile?.tag ? profileTagLabel(profile.tag) : ''} editable={false} />
        </Field>
        <Field label="Bio">
          <Input
            value={bio}
            onChangeText={(value) => {
              bioDirty.current = true;
              setBio(value);
            }}
            multiline
            maxLength={280}
            placeholder="Conte um pouco sobre você"
            style={{ minHeight: 110, textAlignVertical: 'top' }}
          />
        </Field>
        {error ? (
          <Notice tone="orange" icon="alert">
            {error}
          </Notice>
        ) : null}
        <CardList>
          {[
            {
              icon: 'bolt' as const,
              title: 'Modalidades e formatos',
              sub: profile?.sports.length
                ? profile.sports.map((sport) => sport.format_name).join(' · ')
                : 'Nenhuma modalidade cadastrada',
              go: 'sports',
            },
            {
              icon: 'cal' as const,
              title: 'Disponibilidade semanal',
              sub: profile?.availability.length
                ? `${profile.availability.length} ${profile.availability.length === 1 ? 'janela' : 'janelas'}`
                : 'Nenhuma janela cadastrada',
              go: 'availability',
            },
            {
              icon: 'pin' as const,
              title: 'Região',
              sub: profile?.region
                ? `${profile.region.city ?? 'Região'} · ${profile.region.radius_km} km`
                : 'Definir região',
              go: 'region',
            },
            {
              icon: 'wallet' as const,
              title: 'E-mail para pagamento',
              sub: email ?? 'Não informado',
              go: 'payment-email',
            },
            {
              icon: 'user' as const,
              title: 'Moldura do avatar',
              sub: 'Moldura e elo ao redor da foto ou do ícone padrão',
              go: 'identity-editor',
            },
            {
              icon: 'shield' as const,
              title: 'CPF para nota fiscal',
              sub: 'Usado na NFS-e do espaço e da intermediação',
              go: 'cpf',
            },
          ].map((item, index, all) => (
            <ListRow
              key={item.title}
              last={index === all.length - 1}
              onPress={() => nav.go(item.go)}
            >
              <ListIcon icon={item.icon} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                  {item.title}
                </Text>
                <Text style={{ fontSize: 13, color: palette.muted }}>{item.sub}</Text>
              </View>
              <Text style={{ color: palette.muted }}>›</Text>
            </ListRow>
          ))}
        </CardList>
        <Btn tone="primary" onPress={save} disabled={busy}>
          Salvar alterações
        </Btn>
      </Page>
      <AvatarSheet
        visible={avatarOpen}
        avatar={avatar}
        onClose={() => setAvatarOpen(false)}
        onChanged={setAvatar}
      />
    </>
  );
}

function FrameEditor() {
  const nav = useNav();
  const { palette } = useTheme();
  const { visual, visualCatalog, saveVisual, setOnboarding, seasonPass } = useApp();
  const [draft, setDraft] = useState<VisualIdentity>(visual);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savingLock = useRef(false);
  const mounted = useRef(true);
  const items = useMemo(() => visualItems(visualCatalog, 'frame'), [visualCatalog]);
  const catalogVersion = catalogVersionOf(visualCatalog);

  useEffect(() => {
    // O rascunho só edita a moldura. As demais chaves (inclusive ícone) seguem o
    // valor confirmado pelo servidor e são preservadas no `saveVisual`.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(visual);
  }, [visual]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const select = useCallback(
    (item: VisualItem) => {
      setDraft((current) => ({
        ...current,
        frame_key: item.key,
        catalog_version: catalogVersion,
      }));
    },
    [catalogVersion],
  );

  const renderItem = useCallback(
    ({ item }: { item: VisualItem }) => {
      const active = draft.frame_key === item.key;
      // `active` vem do servidor; o selo `pass` do catálogo só deixa de
      // bloquear a seleção quando o entitlement está ativo. O PUT continua
      // sendo validado pelo servidor.
      const passActive = seasonPass?.active === true;
      const passLocked = item.unlock_state === 'pass' && !passActive;
      const locked = item.unlock_state !== 'free' && !(passActive && item.unlock_state === 'pass');
      return (
        <Card
          tone={active ? 'lime' : 'surface'}
          padding={12}
          onPress={
            locked ? (passLocked ? () => nav.go('season-pass') : undefined) : () => select(item)
          }
          accessibilityLabel={`${item.name}${locked ? ' bloqueado' : ''}`}
          style={{ flex: 1, minWidth: 0 }}
        >
          <View style={{ gap: 8, minWidth: 0 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                minWidth: 0,
              }}
            >
              <IdentityBadge
                size={40}
                identity={{ ...draft, frame_key: item.key }}
                catalog={visualCatalog}
                palette={palette}
              />
              {active ? <Badge tone="lime">ON</Badge> : null}
            </View>
            <View style={{ minWidth: 0 }}>
              <Txt variant="h3" numberOfLines={2} style={{ flexShrink: 1 }}>
                {item.name}
              </Txt>
              <Txt variant="tiny" numberOfLines={1} style={{ flexShrink: 1 }}>
                {locked ? (passLocked ? 'Passe de Elite' : 'Ganhe por XP') : 'Liberado'}
              </Txt>
            </View>
          </View>
        </Card>
      );
    },
    [draft, nav, palette, seasonPass, select, visualCatalog],
  );

  const save = async () => {
    if (savingLock.current) {
      return;
    }
    savingLock.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await saveVisual(draft);
      setOnboarding({ visual: result.identity });
      if (!mounted.current) {
        return;
      }
      if (result.synced) {
        nav.back();
      } else {
        setError(result.error ?? 'Moldura salva neste aparelho. Sincronização pendente.');
      }
    } finally {
      savingLock.current = false;
      if (mounted.current) {
        setBusy(false);
      }
    }
  };

  return (
    <Page brandHeader title="Moldura" scroll={false}>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <IdentityBadge size={72} identity={draft} catalog={visualCatalog} palette={palette} />
          <View style={{ flex: 1 }}>
            <Txt variant="h3">Sua moldura</Txt>
            <Txt variant="tiny" style={{ marginTop: 3 }}>
              A moldura e o elo aparecem ao redor da foto ou do ícone padrão.
            </Txt>
          </View>
        </View>
      </Card>
      {error ? (
        <Notice tone="orange" icon="alert">
          {error}
        </Notice>
      ) : null}
      <View style={{ flex: 1 }}>
        <FlatList
          data={items}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          numColumns={2}
          style={{ flex: 1 }}
          columnWrapperStyle={{ gap: 10 }}
          contentContainerStyle={{ gap: 10, paddingBottom: 10 }}
          showsVerticalScrollIndicator={false}
          initialNumToRender={12}
          windowSize={7}
          removeClippedSubviews
        />
      </View>
      <Btn tone="primary" onPress={save} disabled={busy}>
        {busy ? 'Salvando…' : 'Salvar moldura'}
      </Btn>
    </Page>
  );
}

/**
 * Nível autodeclarado e preferência de quadra seguem no payload de
 * `PUT /me/sports` (contrato do backend e da fila), mas não são editados na
 * tela de perfil: preservamos os valores já salvos ou um default seguro.
 */
type SportSelection = { level: string; court_preference: string };

function Sports() {
  const nav = useNav();
  const { palette } = useTheme();
  const { profile, catalog, loadCatalog, session, applyProfile } = useApp();
  const [selected, setSelected] = useState<Record<string, SportSelection>>(() =>
    Object.fromEntries(
      (profile?.sports ?? []).map((sport) => [
        sport.format_id,
        { level: sport.level, court_preference: sport.court_preference },
      ]),
    ),
  );
  const [loading, setLoading] = useState(catalog.length === 0);
  const [busy, setBusy] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (catalog.length > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoading(false);
      return;
    }
    let active = true;
    loadCatalog()
      .catch((cause) => {
        if (active) {
          setError(errorDetail(cause));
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
  }, [catalog.length, loadCatalog]);

  const formats = useMemo(() => catalog.flatMap((sport) => sport.formats), [catalog]);
  const payload = useMemo(
    () =>
      formats.flatMap((format) => {
        const current = selected[format.id];
        return current
          ? [
              {
                format_id: format.id,
                level: current.level,
                court_preference: current.court_preference,
              },
            ]
          : [];
      }),
    [formats, selected],
  );

  const toggleFormat = useCallback(
    (formatId: string) => {
      setSelected((current) => {
        if (current[formatId]) {
          const next = { ...current };
          delete next[formatId];
          return next;
        }
        return {
          ...current,
          [formatId]: {
            level:
              profile?.sports.find((sport) => sport.format_id === formatId)?.level ??
              'intermediate',
            court_preference:
              profile?.sports.find((sport) => sport.format_id === formatId)?.court_preference ??
              'ANY',
          },
        };
      });
    },
    [profile],
  );

  const save = async () => {
    if (savingRef.current) {
      return;
    }
    if (!session) {
      setError('Entre na sua conta para salvar as modalidades.');
      return;
    }
    if (payload.length === 0) {
      setError('Escolha pelo menos um formato para entrar na fila.');
      return;
    }
    savingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.profile.replaceSports(session.accessToken, payload);
      applyProfile(updated);
      const intent = consumePendingQueueIntent();
      if (!intent) {
        nav.back();
        return;
      }
      const firstFormatId = payload[0]?.format_id;
      if (!firstFormatId) {
        setError('Nenhum formato salvo para entrar na fila.');
        return;
      }
      const formatId =
        intent.formatId && payload.some((item) => item.format_id === intent.formatId)
          ? intent.formatId
          : firstFormatId;
      try {
        await api.matchmaking.enqueue(
          session.accessToken,
          formatId,
          intent.mode,
          intent.courtPreference,
        );
        nav.replace('queue-search', { mode: intent.mode, formatId });
      } catch (cause) {
        if (cause instanceof ApiError && cause.code === 'region_required') {
          nav.go('region');
          return;
        }
        if (cause instanceof ApiError && cause.code === 'ranked_restricted') {
          nav.go('queue-restricted');
          return;
        }
        // Perfil salvo, mas a fila não entrou: informa e devolve aos filtros.
        toastError(nav, cause);
        nav.back();
      }
    } catch (cause) {
      setError(errorDetail(cause));
      toastError(nav, cause);
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  };

  return (
    <Page brandHeader title="Modalidades e formatos">
      {error ? (
        <Notice tone="orange" icon="alert">
          {error}
        </Notice>
      ) : null}
      <SkeletonSwap
        loading={loading}
        skeleton={<LoadingState label="Buscando o catálogo de esportes." variant="generic" />}
      >
        {catalog.length === 0 ? (
          <Card>
            <Txt variant="h3">Catálogo indisponível</Txt>
            <Txt variant="tiny" style={{ marginTop: 4 }}>
              Não foi possível carregar os esportes agora.
            </Txt>
            <View style={{ marginTop: 10 }}>
              <Btn
                tone="ghost"
                small
                block={false}
                onPress={() => loadCatalog().catch(() => undefined)}
              >
                Tentar novamente
              </Btn>
            </View>
          </Card>
        ) : null}
        {catalog.map((sport) => (
          <Card key={sport.id}>
            <Txt variant="h3">{sport.name}</Txt>
            <ChipRow style={{ marginTop: 8 }}>
              {sport.formats.map((format) => (
                <Chip
                  key={format.id}
                  on={!!selected[format.id]}
                  onPress={() => toggleFormat(format.id)}
                >
                  {format.name}
                </Chip>
              ))}
            </ChipRow>
            {sport.formats.map((format) => {
              const current = selected[format.id];
              if (!current) {
                return null;
              }
              return (
                <View
                  key={format.id}
                  style={{
                    marginTop: 14,
                    paddingTop: 12,
                    borderTopWidth: 1,
                    borderTopColor: palette.line,
                  }}
                >
                  <CardHeader title={format.name} badge={<Badge tone="green">ATIVO</Badge>} />
                  <Txt variant="tiny" style={{ marginTop: 4 }}>
                    {format.total_participants} jogadores · {format.play_minutes} min de jogo
                  </Txt>
                </View>
              );
            })}
          </Card>
        ))}
      </SkeletonSwap>
      <Btn tone="primary" onPress={save} disabled={busy || loading}>
        {busy ? 'Salvando…' : 'Salvar modalidades'}
      </Btn>
    </Page>
  );
}

const WEEKDAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

function Availability() {
  const nav = useNav();
  const { palette } = useTheme();
  const { profile, session, applyProfile } = useApp();
  const [windows, setWindows] = useState<AvailabilityWindow[]>(
    profile?.availability.length ? profile.availability : [],
  );
  const [editorDay, setEditorDay] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const removeWindow = (index: number) => {
    setError(null);
    setWindows((current) => removeWindowAt(current, index));
  };
  const save = async () => {
    const problem = availabilityProblem(windows);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (session) {
        // O PUT devolve o perfil já com as janelas salvas. Aplicar essa
        // resposta (e o cache) evita que `loadProfile` relia o snapshot
        // anterior e devolva a fila para "sem disponibilidade".
        const updated = await api.profile.replaceAvailability(session.accessToken, windows);
        applyProfile(updated);
      }
      nav.back();
    } catch (cause) {
      const availabilityError = availabilityFailureMessage(cause);
      const message = availabilityError ?? errorDetail(cause);
      setError(message);
      if (availabilityError) {
        nav.toast(availabilityError);
      } else {
        toastError(nav, cause);
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Page brandHeader title="Disponibilidade">
        <Card tone="flat">
          <Row between>
            <Txt variant="h3">Fuso</Txt>
            <Pill icon="globe">America/Sao_Paulo</Pill>
          </Row>
        </Card>
        <CardList>
          {WEEKDAYS.map((day, index) => {
            const weekday = index + 1;
            const entries = windows.flatMap((window, windowIndex) =>
              window.weekday === weekday ? [{ window, windowIndex }] : [],
            );
            return (
              <View
                key={day}
                style={{
                  gap: 8,
                  paddingHorizontal: 18,
                  paddingVertical: 12,
                  borderBottomWidth: index === WEEKDAYS.length - 1 ? 0 : 1,
                  borderBottomColor: palette.line,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Text style={{ flex: 1, fontSize: 14, fontWeight: '800', color: palette.ink }}>
                    {day}
                  </Text>
                  <IconBtn
                    icon="plus"
                    label={`Adicionar horário de ${day}`}
                    onPress={() => setEditorDay(weekday)}
                  />
                </View>
                {entries.length === 0 ? (
                  <Text style={{ fontSize: 13, color: palette.muted }}>—</Text>
                ) : (
                  entries.map(({ window, windowIndex }) => {
                    const label = formatWindowLabel(window);
                    return (
                      <View
                        key={windowIndex}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
                      >
                        <Text style={{ flex: 1, fontSize: 13, color: palette.ink }}>{label}</Text>
                        <IconBtn
                          icon="trash"
                          label={`Remover horário ${label} de ${day}`}
                          onPress={() => removeWindow(windowIndex)}
                        />
                      </View>
                    );
                  })
                )}
              </View>
            );
          })}
        </CardList>
        {error ? (
          <Notice tone="orange" icon="alert">
            {error}
          </Notice>
        ) : null}
        <Btn tone="primary" onPress={save} disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar disponibilidade'}
        </Btn>
      </Page>
      <AddWindowSheet
        key={editorDay ?? 'closed'}
        visible={editorDay !== null}
        initialWeekday={editorDay ?? 1}
        existing={windows}
        onClose={() => setEditorDay(null)}
        onAdd={(added) => setWindows((current) => [...current, ...added])}
      />
    </>
  );
}

function Region() {
  const nav = useNav();
  const { palette } = useTheme();
  const { profile, session, applyProfile, seasonPass } = useApp();
  const [radius, setRadius] = useState(profile?.region?.radius_km ?? 8);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cepEnabled = seasonPass?.active === true;
  const locate = async () => {
    setBusy(true);
    setError(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        nav.toast('Localização não autorizada.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      if (session) {
        const updated = await api.profile.setRegionLocation(
          session.accessToken,
          position.coords.latitude,
          position.coords.longitude,
          radius,
        );
        applyProfile(updated);
      }
      nav.toast('Localização aproximada ativada.');
    } catch {
      setError('Não foi possível obter a localização.');
      nav.toast('Não foi possível obter a localização.');
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    // `locate` já aplica o perfil devolvido pelo servidor (e o cache).
    // Não reler o cache aqui: o snapshot anterior devolveria o raio antigo.
    await locate();
    nav.back();
  };
  return (
    <Page brandHeader title="Região">
      <Card>
        <CardHeader title="Localização do aparelho" badge={<Badge tone="green">GRÁTIS</Badge>} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 }}>
          <IconBtn icon="pin" label="Usar GPS" ink onPress={locate} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
              {profile?.region?.city ??
                (profile?.region ? 'Região aproximada' : 'Sem região definida')}
            </Text>
            <Text style={{ fontSize: 13, color: palette.muted }}>
              {profile?.region
                ? `precisão aproximada · raio de ${radius} km`
                : 'Use o GPS para definir sua região'}
            </Text>
          </View>
          <Badge tone={profile?.region ? 'lime' : 'default'}>
            {profile?.region ? 'ATIVO' : 'DEFINIR'}
          </Badge>
        </View>
      </Card>
      <Card>
        <CardHeader title="Busca por CEP" badge={<Badge tone="blue">ELITE</Badge>} />
        {cepEnabled ? (
          <>
            <Txt variant="tiny" style={{ marginTop: 6 }}>
              Busque quadras em outra região pelo CEP. O raio continua sendo o seu.
            </Txt>
            <View style={{ marginTop: 10 }}>
              <Btn tone="primary" icon="search" go="region-cep">
                Buscar por CEP
              </Btn>
            </View>
          </>
        ) : (
          <Pressable
            onPress={() => nav.go('region-cep')}
            accessibilityRole="button"
            accessibilityLabel="Buscar CEP. Disponível no Passe de Elite."
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              marginTop: 10,
              minHeight: 48,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <View
              style={{
                width: 42,
                height: 42,
                borderRadius: 21,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: palette.surface2,
              }}
            >
              <Icon name="search" size={17} color={palette.limeDeep} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                Declarar intenção em outro lugar
              </Text>
              <Text style={{ fontSize: 13, color: palette.muted }}>
                Disponível no Passe de Elite
              </Text>
            </View>
            <Text style={{ color: palette.muted }}>▣</Text>
          </Pressable>
        )}
      </Card>
      <Card>
        <CardHeader title="Raio de busca" badge={<Badge>{radius} km</Badge>} />
        <View style={{ marginTop: 8 }}>
          <Range min={1} max={50} value={radius} onChange={setRadius} />
        </View>
        <Row between>
          <Txt variant="tiny">1 km</Txt>
          <Txt variant="tiny">50 km</Txt>
        </Row>
      </Card>
      <Photo tone="blue">
        <PhotoCap badge={<Badge>LGPD</Badge>}>
          Quadras com endereço exato · sua localização permanece aproximada
        </PhotoCap>
      </Photo>
      {error ? (
        <Notice tone="orange" icon="alert">
          {error}
        </Notice>
      ) : null}
      <Btn tone="primary" onPress={save} disabled={busy}>
        {busy ? 'Salvando…' : 'Salvar região'}
      </Btn>
    </Page>
  );
}

export const coreScreens: ScreenDef[] = [
  { id: 'home', tab: 'jogar', render: () => <Home /> },
  { id: 'queue', tab: 'jogar', immersive: true, render: () => <QueueScreen /> },
  { id: 'queue-search', tab: 'jogar', immersive: true, render: () => <QueueSearch /> },
  { id: 'lobby-keys', tab: 'jogar', render: () => <LobbyKeysScreen /> },
  { id: 'queue-empty', tab: 'jogar', render: () => <QueueEmpty /> },
  { id: 'queue-restricted', tab: 'jogar', render: () => <QueueRestricted /> },
  { id: 'lobby-found', tab: 'jogar', render: () => <LobbyFound /> },
  { id: 'lobby-detail', tab: 'jogar', render: () => <LobbyDetail /> },
  { id: 'lobby-t1', tab: 'jogar', render: () => <LobbyT1 /> },
  { id: 'lobby-chat', tab: 'jogar', render: () => <LobbyChat /> },
  { id: 'lobby-invite', tab: 'jogar', render: () => <LobbyInvite /> },
  { id: 'lobby-invite-received', tab: 'social', render: () => <LobbyInviteReceived /> },
  { id: 'lobby-open', tab: 'jogar', hidden: true, render: () => <LobbyOpen /> },
  { id: 'lobby-create', tab: 'social', render: () => <LobbyCreate /> },
  { id: 'lobby-vote', tab: 'jogar', hidden: true, render: () => <LobbyVote /> },
  { id: 'lobby-canceled', tab: 'jogar', render: () => <LobbyCanceled /> },
  { id: 'lobby-full', tab: 'jogar', hidden: true, render: () => <LobbyFull /> },
  { id: 'profile-me', tab: 'perfil', render: () => <ProfileMe /> },
  { id: 'profile-other', tab: 'social', render: () => <ProfileOther /> },
  { id: 'profile-edit', tab: 'perfil', render: () => <ProfileEdit /> },
  { id: 'identity-editor', tab: 'perfil', render: () => <FrameEditor /> },
  { id: 'sports', tab: 'perfil', render: () => <Sports /> },
  { id: 'availability', tab: 'perfil', render: () => <Availability /> },
  { id: 'region', tab: 'perfil', render: () => <Region /> },
  { id: 'region-cep', tab: 'perfil', render: () => <RegionCep /> },
];
