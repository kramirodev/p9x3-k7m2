import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, useWindowDimensions, View } from 'react-native';

import { api } from '../api/client';
import type { Mission, Track, TrackLevel } from '../api/types';
import { useEntryPerf } from '../perf/useEntryPerf';
import { useApp } from '../state/app';
import { useNav, useTheme } from '../state/context';
import {
  isRewardLevel,
  missionCeremonyAnnouncement,
  missionDescription,
  missionTitle,
  nextTrackReward,
  rewardClaimPayload,
} from '../state/progression';
import type { TrackReward } from '../state/progression';
import {
  levelPercent,
  levelProgressLabel,
  seasonSnapshot,
  trailSummary,
} from '../state/trailSummary';
import {
  Badge,
  Btn,
  Card,
  CardList,
  Chip,
  ChipRow,
  EmptyState,
  InlineNotice,
  Kv,
  ListRow,
  LoadingState,
  Notice,
  Page,
  Progress,
  Row,
  StateScreen,
  TextBtn,
  Txt,
} from '../ui/kit';
import { cents, dateOnly, number } from '../ui/datetime';
import { Kicker, Muted, ScreenHero, SectionTitle } from '../ui/editorial';
import { Icon } from '../ui/icons';
import { MissionFillBar, useMissionCompletion } from '../ui/MissionCompletion';
import { duration, easing, useAnimatedRatio, useReducedMotion } from '../ui/motion';
import { RewardArt, RewardCeremony } from '../ui/RewardCeremony';
import { SkeletonSwap } from '../ui/SkeletonTransition';
import {
  clearPendingRewards,
  createRewardQueue,
  enqueueReward,
  promoteReward,
  rewardCeremonyDisplay,
  rewardClaimFromParams,
  rewardKey,
  type RewardClaimRoute,
  type RewardQueue,
} from '../state/rewardCeremony';
import {
  SEASON_PASS_ONE_PAYMENT_COPY,
  SEASON_PASS_PENDING_LABEL,
  seasonPassEntryLabel,
  seasonPassEntryTone,
} from '../ui/seasonPass';
import { displayFamily } from '../ui/theme';
import { Text } from '../ui/text';
import { ThemeArt } from '../ui/themeArtView';
import { cardThemeForItemCode, type CardTheme } from '../ui/themes';
import { TutorialAnchor } from '../ui/tutorialAnchors';
import { NotificationBell } from '../ui/NotificationBell';
import { InsigniasScreen } from './insignias';
import type { ScreenDef } from './types';

const MILESTONES = [4, 8, 12, 17, 21, 26, 30];
const ITEM_DEFS: [number, string, string][] = [
  [4, 'Acessório de personagem', 'free'],
  [8, 'Animação de lobby', 'pass'],
  [12, 'Emote de chat', 'free'],
  [17, 'Ícone de entrada', 'pass'],
  [21, 'Acessório raro', 'free'],
  [26, 'Efeito de perfil', 'pass'],
  [30, 'Insígnia da temporada', 'free'],
];

/** Uma linha da trilha já normalizada: a API manda; o fallback cobre a demo. */
type TrackRow = {
  level: number;
  item: string | null;
  itemCode: string | null;
  /** Card real de perfil entregue neste nível, quando houver (Q-88). */
  cardTheme: CardTheme | null;
  track: string;
  xpRequired: number;
  claimed: boolean;
  available: boolean;
  freeTickets: number;
  milestone: boolean;
  /** Entrega item ou ingressos; XP puro é checkpoint, não recompensa. */
  hasReward: boolean;
};

/** Miniatura 4:5 da arte do card na trilha, coerente com o seletor. */
function CardArtThumb({ card, width = 36 }: { card: CardTheme | null; width?: number }) {
  if (!card) {
    return null;
  }
  return (
    <View
      style={{
        width,
        height: Math.round(width * 1.25),
        borderRadius: Math.max(6, Math.round(width * 0.18)),
        overflow: 'hidden',
      }}
    >
      <ThemeArt art={card.art} />
    </View>
  );
}

/**
 * Fonte única da trilha na temporada e no passe. Sem payload, desenha os 30
 * níveis do protótipo — nunca uma lista vazia.
 */
function buildTrackLevels(track: Track | null, level: number): TrackRow[] {
  if (track?.levels.length) {
    return track.levels.map((item: TrackLevel) => {
      const cardTheme = cardThemeForItemCode(item.item_code);
      return {
        level: item.level,
        item: cardTheme ? `Card ${cardTheme.name}` : item.item_name,
        itemCode: item.item_code,
        cardTheme,
        track: item.track,
        xpRequired: item.xp_required,
        claimed: item.claimed,
        available: item.available,
        freeTickets: item.free_tickets,
        milestone: MILESTONES.includes(item.level),
        hasReward: isRewardLevel(item),
      };
    });
  }
  return Array.from({ length: 30 }, (_, index) => {
    const n = index + 1;
    const definition = ITEM_DEFS.find(([itemLevel]) => itemLevel === n);
    return {
      level: n,
      item: definition?.[1] ?? null,
      itemCode: null,
      cardTheme: null,
      track: definition?.[2] ?? 'free',
      xpRequired: n * 150,
      claimed: n < level,
      available: n === level,
      freeTickets: 0,
      milestone: MILESTONES.includes(n),
      hasReward: !!definition?.[1],
    };
  });
}

/** Texto de uma linha da trilha (item, ingressos ou checkpoint de XP). */
function trackRowTitle(item: TrackRow): string {
  if (item.item) return item.item;
  if (item.freeTickets > 0) {
    return item.freeTickets === 1 ? '1 ingresso' : `${item.freeTickets} ingressos`;
  }
  return 'Checkpoint de XP';
}

/** XP que falta para o nível abrir, a partir do XP total do servidor. */
function missingXpFor(item: TrackRow, xp: number): number {
  return Math.max(0, item.xpRequired - Math.max(0, xp));
}

/** Estado honesto de uma linha: nada é "Disponível" se não entrega nada. */
function trackRowStatus(item: TrackRow, xp: number): string {
  if (item.claimed) return 'Resgatado';
  const missing = missingXpFor(item, xp);
  if (missing > 0) return `Faltam ${number(missing)} XP`;
  if (!item.hasReward) return 'Alcançado';
  return item.available ? 'Disponível' : 'Liberado ao resgatar';
}

/** Nome da recompensa real (item ou ingressos), nunca "Bônus de XP". */
function rewardTitle(reward: TrackReward | null): string {
  if (!reward) {
    return 'Recompensa da temporada';
  }
  if (reward.itemName) {
    return reward.itemName;
  }
  if (reward.freeTickets === 1) {
    return '1 ingresso';
  }
  if (reward.freeTickets > 1) {
    return `${reward.freeTickets} ingressos`;
  }
  return 'Recompensa da temporada';
}

function useSeasonData() {
  const { progress, track, missions, loadSeason } = useApp();
  const [now] = useState(() => Date.now());
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  useEntryPerf('season', loaded);
  useEffect(() => {
    let active = true;
    loadSeason()
      .catch(() => {
        if (active) {
          setFailed(true);
        }
      })
      .finally(() => {
        if (active) {
          setLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [loadSeason]);
  const retry = () => {
    setLoaded(false);
    setFailed(false);
    loadSeason({ force: true })
      .catch(() => setFailed(true))
      .finally(() => setLoaded(true));
  };
  // Uma leitura só (a mais recente) alimenta nível e XP; nunca mistura as duas.
  const snapshot = seasonSnapshot(track, progress);
  const trail = trailSummary(track, snapshot.level, snapshot.xp, snapshot.nextXp);
  const xp = trail.xp ?? 0;
  const level = trail.level;
  const tier = progress?.tier ?? 'Ouro';
  const maxXp = track?.levels[track.levels.length - 1]?.xp_required ?? 4500;
  const percent = Math.min(100, Math.round((xp / Math.max(1, maxXp)) * 100));
  const nextPercent = levelPercent(trail);
  const days = progress
    ? Math.max(0, Math.ceil((new Date(progress.season.ends_at).getTime() - now) / 86_400_000))
    : 0;
  const completedMissions = missions.length ? missions.filter((item) => item.completed).length : 0;
  return {
    progress,
    track,
    missions,
    trail,
    nextPercent,
    xp,
    level,
    tier,
    maxXp,
    percent,
    days,
    completedMissions,
    loaded,
    failed,
    retry,
  };
}

function SeasonMissionRow({
  mission,
  first,
  eventId,
  onDone,
}: {
  mission: Mission;
  first: boolean;
  eventId: number | null;
  onDone: () => void;
}) {
  const nav = useNav();
  const { palette } = useTheme();
  const ratio = Math.min(1, Math.max(0, mission.progress / Math.max(1, mission.target)));
  const { fill, displayedXp, active } = useMissionCompletion({
    eventId,
    code: mission.code,
    xp: mission.xp_reward,
    ratio: mission.completed ? 1 : ratio,
    onDone,
  });
  const title = missionTitle(mission.code);
  const hint = missionDescription(mission.code);
  const progress = Math.min(mission.progress, mission.target);
  return (
    <Pressable
      onPress={() => nav.go('missions')}
      accessibilityRole="button"
      accessibilityLiveRegion={active ? 'polite' : 'none'}
      accessibilityLabel={
        active
          ? missionCeremonyAnnouncement(mission.code, mission.xp_reward)
          : `${title}. ${mission.completed ? 'Concluída. ' : ''}${progress} de ${mission.target}. +${mission.xp_reward} XP.`
      }
      style={({ pressed }) => ({
        paddingVertical: 12,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: palette.line,
        gap: 8,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={{ fontSize: 14.5, lineHeight: 20, fontWeight: '700', color: palette.ink }}>
            {title}
          </Text>
          {hint ? (
            <Text style={{ fontSize: 12, lineHeight: 16, color: palette.muted }}>{hint}</Text>
          ) : null}
          <Text
            numberOfLines={1}
            style={
              active
                ? {
                    fontSize: 22,
                    lineHeight: 24,
                    fontFamily: displayFamily,
                    color: palette.limeDeep,
                    fontVariant: ['tabular-nums'],
                  }
                : {
                    fontSize: 12.5,
                    lineHeight: 17,
                    color: palette.muted,
                    fontVariant: ['tabular-nums'],
                  }
            }
          >
            {`+${active ? displayedXp : mission.xp_reward} XP`}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {mission.completed ? <Icon name="check" size={14} color={palette.limeDeep} /> : null}
          <Text
            style={{
              fontSize: 13,
              lineHeight: 17,
              fontWeight: mission.completed ? '800' : '700',
              color: mission.completed ? palette.ink : palette.muted,
              fontVariant: ['tabular-nums'],
            }}
          >
            {`${progress}/${mission.target}`}
          </Text>
        </View>
      </View>
      <MissionFillBar value={fill} height={6} />
    </Pressable>
  );
}

function Season() {
  const nav = useNav();
  const {
    progress,
    trail,
    nextPercent,
    xp,
    level,
    maxXp,
    percent,
    days,
    loaded,
    failed,
    retry,
    missions,
    track,
  } = useSeasonData();
  const { palette } = useTheme();
  const {
    badges,
    billingCatalog,
    loadBillingCatalog,
    seasonPass,
    seasonPassUnavailable,
    loadSeasonPass,
    cacheFailed,
    refreshCore,
    missionDone,
    ackMissionDone,
  } = useApp();
  const seasonEvent = nav.id === 'season' ? missionDone : null;
  const levels = useMemo(() => buildTrackLevels(track, level ?? 0), [track, level]);
  useEffect(() => {
    if (seasonPassUnavailable && !billingCatalog) {
      loadBillingCatalog().catch(() => undefined);
    }
  }, [billingCatalog, loadBillingCatalog, seasonPassUnavailable]);
  useEffect(() => {
    if (!seasonPass && !seasonPassUnavailable) {
      loadSeasonPass().catch(() => undefined);
    }
  }, [loadSeasonPass, seasonPass, seasonPassUnavailable]);
  const seasonCode = progress?.season.code ?? '2026-Q4';
  if (failed) {
    return (
      <Page brandHeader>
        <StateScreen
          icon="wifi-off"
          title="Não foi possível carregar a temporada"
          text="Verifique a conexão e tente novamente. Seu progresso não foi alterado."
          actions={
            <Btn tone="primary" onPress={retry}>
              Tentar novamente
            </Btn>
          }
        />
      </Page>
    );
  }
  const totalLevels = track?.levels.length ?? 30;
  const seasonPassLoading = !seasonPass && !seasonPassUnavailable;
  const eliteAvailable = Boolean(seasonPass?.purchase_available && seasonPass?.offer);
  const passEntryLabel = seasonPassEntryLabel({
    loading: seasonPassLoading,
    active: seasonPass?.active,
    status: seasonPass?.status,
    available: eliteAvailable,
  });
  const passPending = passEntryLabel === SEASON_PASS_PENDING_LABEL;
  const claimedLevels = levels.filter((item) => item.claimed).length;
  // A prévia da Home mostra as próximas recompensas reais; checkpoints de XP
  // aparecem na trilha completa, não como se fossem prêmio.
  const upcomingRewards = levels.filter(
    (item) => !item.claimed && item.hasReward && item.level >= (level ?? 0),
  );
  const nextLevels = (
    upcomingRewards.length
      ? upcomingRewards
      : levels.filter((item) => !item.claimed && item.level >= (level ?? 0))
  ).slice(0, 3);
  return (
    <Page
      brandHeader
      rightNode={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Muted>{`${days} dias restantes`}</Muted>
          <NotificationBell />
        </View>
      }
    >
      <SkeletonSwap
        loading={!loaded}
        skeleton={<LoadingState label="Buscando sua temporada." variant="season" />}
      >
        <View style={{ paddingTop: 4, gap: 18 }}>
          {cacheFailed.season || cacheFailed.seasonPass ? (
            <View style={{ gap: 8 }}>
              <Notice tone="orange" icon="wifi-off">
                Mostrando a temporada salva neste aparelho. A atualização falhou; seu progresso não
                foi alterado.
              </Notice>
              <Btn
                small
                block={false}
                tone="ghost"
                onPress={() => void refreshCore({ force: true })}
              >
                Tentar atualizar
              </Btn>
            </View>
          ) : null}
          <View style={{ gap: 2 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <Kicker tone="muted">{`Temporada ${seasonCode.slice(-2)} · ${level ?? '—'}/${totalLevels}`}</Kicker>
              <Text
                style={{
                  fontSize: 12,
                  lineHeight: 16,
                  fontWeight: '800',
                  color: palette.ink,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {`${percent}% concluído`}
              </Text>
            </View>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'flex-end',
                justifyContent: 'space-between',
                gap: 12,
                paddingTop: 10,
              }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
                maxFontSizeMultiplier={1.1}
                style={{
                  flexShrink: 1,
                  fontFamily: displayFamily,
                  fontSize: 76,
                  lineHeight: 68,
                  letterSpacing: -1.6,
                  textTransform: 'uppercase',
                  color: palette.ink,
                  includeFontPadding: false,
                }}
              >
                {level != null ? `NÍVEL ${level}` : 'NÍVEL —'}
              </Text>
              <View style={{ alignItems: 'flex-end', paddingBottom: 4 }}>
                <Text style={{ fontSize: 12, lineHeight: 16, color: palette.muted }}>Próximo</Text>
                <Text
                  style={{
                    fontFamily: displayFamily,
                    fontSize: 26,
                    lineHeight: 28,
                    color: palette.ink,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {trail.nextLevel != null ? trail.nextLevel : '—'}
                </Text>
              </View>
            </View>
          </View>

          <TutorialAnchor
            id="season-progress"
            style={{
              paddingTop: 16,
              borderTopWidth: 1,
              borderTopColor: palette.line,
              gap: 12,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'baseline',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  lineHeight: 17,
                  fontWeight: '800',
                  color: palette.ink,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {trail.levelSpan != null
                  ? `${number(trail.levelXp ?? 0)} / ${number(trail.levelSpan)} XP`
                  : `${number(xp)} / ${number(maxXp)} XP`}
              </Text>
              <Text
                style={{
                  fontSize: 12,
                  lineHeight: 16,
                  color: palette.muted,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {trail.nextLevel != null
                  ? `Faltam ${number(trail.xpToNext ?? 0)} XP`
                  : 'Nível máximo da temporada'}
              </Text>
            </View>
            <Progress
              value={nextPercent ?? (trail.nextLevel == null ? 100 : 0)}
              tone="ink"
              height={4}
              trackColor={palette.lineStrong}
            />
            <Text style={{ fontSize: 12.5, lineHeight: 18, color: palette.muted }}>
              {trail.nextLevel != null
                ? `Alcance o Nível ${trail.nextLevel} para liberar novas recompensas da temporada.`
                : 'Você alcançou o nível máximo desta temporada.'}
            </Text>
            <Text
              style={{
                fontSize: 12,
                lineHeight: 16,
                color: palette.muted,
                fontVariant: ['tabular-nums'],
              }}
            >
              {`Temporada: ${number(xp)} de ${number(maxXp)} XP · ${percent}%`}
            </Text>
          </TutorialAnchor>
        </View>

        <View style={{ gap: 14 }}>
          <SectionTitle right={<Muted>{`${claimedLevels}/${levels.length} resgatados`}</Muted>}>
            Sua trilha
          </SectionTitle>
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: palette.line,
              borderBottomWidth: 1,
              borderBottomColor: palette.line,
            }}
          >
            {nextLevels.length ? (
              nextLevels.map((item, index) => (
                <Pressable
                  key={item.level}
                  onPress={() => nav.go('season-track')}
                  accessibilityRole="button"
                  accessibilityLabel={`Nível ${item.level}, ${trackRowTitle(item)}, ${trackRowStatus(
                    item,
                    xp,
                  )}`}
                  style={({ pressed }) => ({
                    paddingVertical: 12,
                    borderTopWidth: index === 0 ? 0 : 1,
                    borderTopColor: palette.line,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <CardArtThumb card={item.cardTheme} width={32} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 14.5,
                        lineHeight: 20,
                        fontWeight: '800',
                        color: palette.ink,
                      }}
                    >
                      {trackRowTitle(item)}
                    </Text>
                    <Text style={{ fontSize: 12.5, lineHeight: 17, color: palette.muted }}>
                      {`Nível ${item.level} · ${
                        item.track === 'pass' ? 'Passe de Elite' : 'Grátis'
                      } · abre com ${number(item.xpRequired)} XP${
                        item.freeTickets > 0 && item.item ? ` · +${item.freeTickets} ingressos` : ''
                      }`}
                    </Text>
                  </View>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 12,
                      lineHeight: 16,
                      fontWeight: '700',
                      color: item.available || item.claimed ? palette.ink : palette.muted,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {trackRowStatus(item, xp)}
                  </Text>
                </Pressable>
              ))
            ) : (
              <Text
                style={{ paddingVertical: 14, fontSize: 13, lineHeight: 18, color: palette.muted }}
              >
                Você resgatou tudo nesta temporada.
              </Text>
            )}
          </View>
          <Pressable
            onPress={() => nav.go('season-track')}
            accessibilityRole="button"
            accessibilityLabel="Abrir trilha completa"
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, alignSelf: 'flex-start' })}
          >
            <Text style={{ fontSize: 13, lineHeight: 18, fontWeight: '800', color: palette.ink }}>
              Abrir trilha completa →
            </Text>
          </Pressable>
        </View>

        <View style={{ gap: 10 }}>
          <SectionTitle
            right={<Muted>{`${missions.filter((item) => !item.completed).length} ativas`}</Muted>}
          >
            Missões da semana
          </SectionTitle>
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: palette.line,
              borderBottomWidth: 1,
              borderBottomColor: palette.line,
            }}
          >
            {missions.length ? (
              missions.map((mission, index) => (
                <SeasonMissionRow
                  key={mission.code}
                  mission={mission}
                  first={index === 0}
                  eventId={
                    seasonEvent && seasonEvent.code === mission.code && mission.completed
                      ? seasonEvent.id
                      : null
                  }
                  onDone={ackMissionDone}
                />
              ))
            ) : (
              <Text
                style={{ paddingVertical: 14, fontSize: 13, lineHeight: 18, color: palette.muted }}
              >
                Nenhuma missão ativa nesta semana.
              </Text>
            )}
          </View>
          <Pressable
            onPress={() => nav.go('missions')}
            accessibilityRole="button"
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, alignSelf: 'flex-start' })}
          >
            <Text
              style={{ fontSize: 12.5, lineHeight: 17, fontWeight: '700', color: palette.muted }}
            >
              Ver todas as missões →
            </Text>
          </Pressable>
        </View>

        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 16,
            rowGap: 8,
            paddingTop: 2,
          }}
        >
          <Pressable onPress={() => nav.go('streak')} accessibilityRole="button">
            <Text style={{ fontSize: 12.5, lineHeight: 17, color: palette.muted }}>
              Sequência:{' '}
              <Text
                style={{ fontWeight: '800', color: palette.ink }}
              >{`${progress?.streak.current ?? 0} semanas`}</Text>
              {' · '}Recorde:{' '}
              <Text style={{ fontWeight: '800', color: palette.ink }}>
                {progress?.streak.best ?? 0}
              </Text>
            </Text>
          </Pressable>
          <Pressable onPress={() => nav.go('badges')} accessibilityRole="button">
            <Text style={{ fontSize: 12.5, lineHeight: 17, color: palette.muted }}>
              <Text style={{ fontWeight: '800', color: palette.ink }}>{badges.length}</Text>{' '}
              insígnias
            </Text>
          </Pressable>
          <Pressable onPress={() => nav.go('inventory')} accessibilityRole="button">
            <Text style={{ fontSize: 12.5, lineHeight: 17, fontWeight: '800', color: palette.ink }}>
              Inventário →
            </Text>
          </Pressable>
        </View>

        {seasonPassUnavailable ? (
          billingCatalog?.season_pass ? (
            <Card tone="blue" onPress={() => nav.go('season-pass')}>
              <Row between>
                <Txt variant="h3">Passe de Elite</Txt>
                <Badge
                  tone={seasonPassEntryTone(
                    seasonPassEntryLabel({
                      status: billingCatalog.current_season_pass?.status,
                      available: true,
                    }),
                  )}
                >
                  {seasonPassEntryLabel({
                    status: billingCatalog.current_season_pass?.status,
                    available: true,
                  })}
                </Badge>
              </Row>
              <Txt variant="tiny" style={{ marginTop: 4 }}>
                Recompensas e benefícios da temporada inteira.
              </Txt>
              <Txt variant="tiny" style={{ marginTop: 3 }}>
                Pix {cents(billingCatalog.season_pass.pix_cents)}
              </Txt>
              <Txt variant="tiny" style={{ marginTop: 2 }}>
                {SEASON_PASS_ONE_PAYMENT_COPY}
              </Txt>
            </Card>
          ) : null
        ) : (
          <Card tone="blue" onPress={() => nav.go('season-pass')}>
            <Row between>
              <Txt variant="h3">Passe de Elite</Txt>
              <Badge tone={seasonPassEntryTone(passEntryLabel)}>{passEntryLabel}</Badge>
            </Row>
            <Txt variant="tiny" style={{ marginTop: 4 }}>
              {seasonPassLoading
                ? 'Buscando o Passe de Elite.'
                : seasonPass?.active
                  ? `${seasonPass.source === 'subscription' ? 'Incluído na assinatura' : 'Ativo'}${
                      seasonPass.expires_at ? ` · até ${dateOnly(seasonPass.expires_at)}` : ''
                    }`
                  : passPending
                    ? 'Pagamento em processamento. O passe libera assim que for confirmado.'
                    : 'Você está no tier gratuito. A trilha e o XP continuam valendo.'}
            </Txt>
            {seasonPass?.offer ? (
              <>
                <Txt variant="tiny" style={{ marginTop: 3 }}>
                  Pix {cents(seasonPass.offer.pix_cents)}
                </Txt>
                <Txt variant="tiny" style={{ marginTop: 2 }}>
                  {SEASON_PASS_ONE_PAYMENT_COPY}
                </Txt>
              </>
            ) : null}
          </Card>
        )}
      </SkeletonSwap>
    </Page>
  );
}

function SeasonTrack() {
  const nav = useNav();
  const { palette } = useTheme();
  const { seasonPass } = useApp();
  const { track, trail, nextPercent, xp, level, percent, progress, days, loaded, failed, retry } =
    useSeasonData();
  const hasPass = seasonPass ? seasonPass.active : !!track?.has_pass;
  const [trailHeight, setTrailHeight] = useState(0);
  const currentLevel = level ?? 0;
  const levels = useMemo(() => buildTrackLevels(track, currentLevel), [track, currentLevel]);
  // A linha da trilha é `scaleY` a partir do topo: acompanha o XP sem animar
  // altura e sem salto quando o dado muda.
  const trailRatio = useAnimatedRatio(Math.min(100, percent) / 100);

  const openLevel = (levelNumber: number) => {
    const definition = levels.find((item) => item.level === levelNumber);
    if (!definition) {
      return;
    }
    if (definition.claimed) {
      nav.toast(`Nível ${levelNumber} já foi resgatado.`);
      return;
    }
    if (!definition.available && xp < definition.xpRequired) {
      nav.go('level-locked-xp', {
        level: levelNumber,
        xpRequired: definition.xpRequired,
      });
      return;
    }
    if (definition.track === 'pass' && !hasPass) {
      nav.go('item-locked-pass', {
        level: levelNumber,
        item: definition.item ?? undefined,
      });
      return;
    }
    if (definition.hasReward) {
      nav.go('reward-claim', { level: levelNumber, xpRequired: definition.xpRequired });
      return;
    }
    nav.toast(`Nível ${levelNumber} alcançado. Sem item neste nível.`);
  };

  if (failed) {
    return (
      <Page brandHeader>
        <StateScreen
          icon="wifi-off"
          title="Não foi possível carregar a trilha"
          text="Verifique a conexão e tente novamente. Seu progresso não foi alterado."
          actions={
            <Btn tone="primary" onPress={retry}>
              Tentar novamente
            </Btn>
          }
        />
      </Page>
    );
  }

  // Uma regra só para o rótulo e o botão: a próxima recompensa real (item ou
  // ingressos) ainda não resgatada. Checkpoints de XP não são recompensas e o
  // botão nunca finge resgatar algo que não existe.
  const nextReward = nextTrackReward(
    levels.map((item) => ({
      level: item.level,
      xp_required: item.xpRequired,
      item_name: item.item,
      free_tickets: item.freeTickets,
      track: item.track,
      claimed: item.claimed,
      available: item.available,
    })),
    xp,
  );
  const seasonComplete = !nextReward;
  const rewardClaimable = !!nextReward?.available;
  return (
    <Page
      brandHeader
      rightNode={
        loaded ? (
          <View
            style={{
              paddingHorizontal: 11,
              paddingVertical: 6,
              borderRadius: 999,
              backgroundColor: palette.limeSoft,
            }}
          >
            <Text
              style={{
                fontSize: 12,
                lineHeight: 14,
                fontWeight: '800',
                color: palette.limeDeep,
                fontVariant: ['tabular-nums'],
              }}
            >
              {`${level ?? '—'} / ${levels.length}`}
            </Text>
          </View>
        ) : undefined
      }
      footer={
        loaded ? (
          <Btn onPress={() => nav.go('season-pass')}>
            {hasPass ? 'Gerenciar Passe de Elite' : 'Ativar Passe de Elite'}
          </Btn>
        ) : undefined
      }
    >
      <SkeletonSwap
        loading={!loaded}
        skeleton={<LoadingState label="Buscando a trilha da temporada." variant="track" />}
      >
        <ScreenHero
          art="pass"
          artWidth={200}
          artHeight={185}
          artRight={-30}
          titleWidth="60%"
          title={'PASSE DE\nELITE'}
          titleSize={54}
          kicker={`Temporada ${progress?.season.code?.slice(-2) ?? '04'}`}
          subtitle="Jornada de recompensas exclusivas por conquista e rivalidade em quadra."
        />

        <Card padding={16} style={{ gap: 12, borderColor: palette.line }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={{
                  fontSize: 12,
                  lineHeight: 16,
                  fontWeight: '800',
                  letterSpacing: 0.4,
                  textTransform: 'uppercase',
                  color: palette.limeDeep,
                }}
              >
                Seu progresso
              </Text>
              <Text
                style={{
                  fontSize: 14.5,
                  lineHeight: 20,
                  fontWeight: '800',
                  color: palette.ink,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {levelProgressLabel(trail, number)}
              </Text>
              {trail.nextLevel != null && trail.xpToNext != null ? (
                <Text
                  style={{
                    fontSize: 12,
                    lineHeight: 16,
                    color: palette.muted,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {`Faltam ${number(trail.xpToNext)} XP para o nível ${trail.nextLevel}`}
                </Text>
              ) : null}
            </View>
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 999,
                backgroundColor: palette.surface,
              }}
            >
              <Text style={{ fontSize: 12, lineHeight: 14, fontWeight: '800', color: palette.ink }}>
                {`${days} dias`}
              </Text>
            </View>
          </View>
          <Progress
            value={nextPercent ?? (trail.nextLevel == null ? 100 : 0)}
            height={4}
            trackColor={palette.lineStrong}
          />
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: palette.line,
              paddingTop: 10,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 12, lineHeight: 16, color: palette.muted }}>
                {seasonComplete
                  ? 'Trilha completa'
                  : `Próxima recompensa (#${String(nextReward.level).padStart(2, '0')})`}
              </Text>
              <Text
                numberOfLines={1}
                style={{ fontSize: 13, lineHeight: 18, fontWeight: '800', color: palette.ink }}
              >
                {seasonComplete
                  ? 'Você resgatou todas as recompensas da temporada.'
                  : rewardTitle(nextReward)}
              </Text>
              {!seasonComplete && !rewardClaimable ? (
                <Text
                  style={{
                    fontSize: 12,
                    lineHeight: 16,
                    color: palette.muted,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {`Abre no nível ${nextReward.level} · faltam ${number(nextReward.missingXp)} XP`}
                </Text>
              ) : null}
            </View>
            {seasonComplete ? null : rewardClaimable ? (
              <Btn small block={false} tone="primary" onPress={() => openLevel(nextReward.level)}>
                {`Resgatar #${String(nextReward.level).padStart(2, '0')}`}
              </Btn>
            ) : (
              <View
                style={{
                  minHeight: 40,
                  justifyContent: 'center',
                  paddingHorizontal: 14,
                  borderRadius: 999,
                  backgroundColor: palette.surface3,
                }}
                accessibilityState={{ disabled: true }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    lineHeight: 17,
                    fontWeight: '800',
                    color: palette.muted,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {`Faltam ${number(nextReward.missingXp)} XP`}
                </Text>
              </View>
            )}
          </View>
        </Card>

        <View style={{ gap: 12 }}>
          <SectionTitle right={<Muted>{`${levels.length} etapas`}</Muted>}>
            Trilha de Recompensas
          </SectionTitle>
          <View
            onLayout={(event) => {
              const next = event.nativeEvent.layout.height;
              if (Math.abs(next - trailHeight) > 0.5) {
                setTrailHeight(next);
              }
            }}
            style={{ paddingVertical: 4, gap: 18 }}
          >
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: '50%',
                top: 12,
                bottom: 12,
                width: 2,
                marginLeft: -1,
                backgroundColor: palette.lineStrong,
              }}
            />
            <Animated.View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: '50%',
                top: 12,
                width: 2,
                marginLeft: -1,
                height: Math.max(2, trailHeight - 24),
                backgroundColor: palette.lime,
                transformOrigin: 'center top',
                transform: [{ scaleY: trailRatio }],
              }}
            />
            {levels.map((item, index) => {
              const isLeft = index % 2 === 0;
              const claimed = item.claimed;
              // XP do servidor é monotônico; a flag `available` pode estar em cache.
              const available = !claimed && (item.available || xp >= item.xpRequired);
              const rewardAvailable = available && item.hasReward;
              const status = trackRowStatus(item, xp);
              const card = (
                <Pressable
                  onPress={() => openLevel(item.level)}
                  accessibilityRole="button"
                  accessibilityLabel={`Nível ${item.level}, ${trackRowTitle(item)}, ${status}`}
                  style={({ pressed }) => ({
                    width: '100%',
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: item.milestone ? palette.limeDeep : palette.line,
                    backgroundColor: item.milestone ? palette.limeSoft : palette.surface2,
                    padding: 12,
                    gap: 4,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: isLeft ? 'flex-end' : 'flex-start',
                      gap: 6,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        lineHeight: 16,
                        fontWeight: '800',
                        color: item.milestone ? palette.limeDeep : palette.muted,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {`#${String(item.level).padStart(2, '0')}`}
                    </Text>
                    {item.milestone ? (
                      <Text
                        style={{
                          fontSize: 10,
                          lineHeight: 14,
                          fontWeight: '800',
                          textTransform: 'uppercase',
                          color: palette.limeDeep,
                        }}
                      >
                        Marco
                      </Text>
                    ) : null}
                  </View>
                  <View
                    style={{
                      flexDirection: isLeft ? 'row-reverse' : 'row',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <CardArtThumb card={item.cardTheme} width={34} />
                    <Text
                      numberOfLines={2}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: 12.5,
                        lineHeight: 17,
                        fontWeight: '800',
                        color: palette.ink,
                        textAlign: isLeft ? 'right' : 'left',
                      }}
                    >
                      {trackRowTitle(item)}
                    </Text>
                  </View>
                  {item.freeTickets > 0 && item.item ? (
                    <Text
                      style={{
                        fontSize: 12,
                        lineHeight: 16,
                        color: palette.muted,
                        textAlign: isLeft ? 'right' : 'left',
                      }}
                    >
                      {`+${item.freeTickets} ingressos`}
                    </Text>
                  ) : null}
                  <View style={{ paddingTop: 2, alignItems: isLeft ? 'flex-end' : 'flex-start' }}>
                    {rewardAvailable ? (
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 2,
                          borderRadius: 999,
                          backgroundColor: palette.lime,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10,
                            lineHeight: 12,
                            fontWeight: '800',
                            color: palette.brandInk,
                          }}
                        >
                          Disponível
                        </Text>
                      </View>
                    ) : (
                      <Text
                        style={{
                          fontSize: 12,
                          lineHeight: 16,
                          fontWeight: '700',
                          color: claimed || available ? palette.ink : palette.muted,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {status}
                      </Text>
                    )}
                  </View>
                </Pressable>
              );
              return (
                <View
                  key={item.level}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, zIndex: 1 }}
                >
                  <View style={{ flex: 1, alignItems: 'flex-end' }}>{isLeft ? card : null}</View>
                  <View
                    style={{
                      width: item.milestone ? 44 : 36,
                      height: item.milestone ? 44 : 36,
                      borderRadius: 22,
                      backgroundColor: claimed
                        ? palette.lime
                        : available
                          ? palette.surface
                          : palette.surface2,
                      borderWidth: available ? 2 : claimed ? 0 : 1,
                      borderColor: available ? palette.lime : palette.line,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon
                      name={
                        item.milestone
                          ? 'trophy'
                          : claimed
                            ? 'check'
                            : item.track === 'pass' && !hasPass
                              ? 'lock'
                              : 'bolt'
                      }
                      size={item.milestone ? 20 : 16}
                      color={
                        claimed ? palette.brandInk : available ? palette.limeDeep : palette.muted
                      }
                    />
                  </View>
                  <View style={{ flex: 1, alignItems: 'flex-start' }}>{isLeft ? null : card}</View>
                </View>
              );
            })}
          </View>
        </View>

        <Text style={{ fontSize: 12, lineHeight: 17, color: palette.muted }}>
          Ingressos grátis caem em níveis de marco. Itens do Passe de Elite ficam disponíveis
          enquanto o passe estiver ativo. O XP é igual para todos.
        </Text>
      </SkeletonSwap>
    </Page>
  );
}

function useCeremony() {
  const reduceMotion = useReducedMotion();
  const [settle] = useState(() => new Animated.Value(0));
  const [seal] = useState(() => new Animated.Value(0));
  const [sealScale] = useState(() => new Animated.Value(1.2));
  const [details] = useState(() => new Animated.Value(0));
  const [actions] = useState(() => new Animated.Value(0));
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (reduceMotion) {
      settle.setValue(1);
      seal.setValue(1);
      sealScale.setValue(1);
      details.setValue(1);
      actions.setValue(1);
      const immediate = setTimeout(() => setReady(true), 0);
      return () => clearTimeout(immediate);
    }
    settle.setValue(0);
    seal.setValue(0);
    sealScale.setValue(1.2);
    details.setValue(0);
    actions.setValue(0);
    // A preferência do sistema começa "reduzida" até responder; ao virar
    // movimento normal, as ações voltam a ficar desabilitadas até aparecerem.
    const reset = setTimeout(() => setReady(false), 0);
    // Cerimônia de ~1,3 s: assentamento, selo (com antecipação), o que entrou,
    // ações. Só opacity/transform, driver nativo; nenhum loop.
    const run = Animated.parallel([
      Animated.timing(settle, {
        toValue: 1,
        duration: 200,
        easing: easing.enter,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(300),
        Animated.timing(seal, {
          toValue: 1,
          duration: duration.fast,
          easing: easing.enter,
          useNativeDriver: true,
        }),
      ]),
      Animated.sequence([
        Animated.delay(300),
        Animated.timing(sealScale, {
          toValue: 1,
          duration: 200,
          easing: easing.enter,
          useNativeDriver: true,
        }),
      ]),
      Animated.sequence([
        Animated.delay(700),
        Animated.timing(details, {
          toValue: 1,
          duration: duration.fast,
          easing: easing.enter,
          useNativeDriver: true,
        }),
      ]),
      Animated.sequence([
        Animated.delay(1200),
        Animated.timing(actions, {
          toValue: 1,
          duration: duration.fast,
          easing: easing.enter,
          useNativeDriver: true,
        }),
      ]),
    ]);
    run.start();
    const timer = setTimeout(() => setReady(true), 1200);
    return () => {
      run.stop();
      clearTimeout(reset);
      clearTimeout(timer);
    };
  }, [actions, details, reduceMotion, seal, sealScale, settle]);

  return { settle, seal, sealScale, details, actions, ready };
}

function RewardClaimDetail({ label, value }: { label: string; value: string }) {
  const { palette } = useTheme();
  return (
    <View style={{ gap: 1 }}>
      <Text
        maxFontSizeMultiplier={1.2}
        style={{ fontSize: 11, lineHeight: 15, color: palette.muted }}
      >
        {label}
      </Text>
      <Text
        numberOfLines={2}
        maxFontSizeMultiplier={1.2}
        style={{
          fontSize: 13,
          lineHeight: 17,
          fontWeight: '800',
          textAlign: 'left',
          color: palette.ink,
        }}
      >
        {value}
      </Text>
    </View>
  );
}

function RewardClaim() {
  const nav = useNav();
  const { palette } = useTheme();
  const { height, width } = useWindowDimensions();
  const compact = height < 700 || width < 340;
  const { session, track, progress, loadSeason, loadProfile, loadWallet } = useApp();
  const paramLevel = typeof nav.params.level === 'number' ? nav.params.level : null;
  const paramXpRequired = typeof nav.params.xpRequired === 'number' ? nav.params.xpRequired : null;
  const trackItem =
    paramLevel != null ? track?.levels.find((item) => item.level === paramLevel) : null;
  const level = paramLevel ?? trackItem?.level ?? null;
  const definition = level != null ? ITEM_DEFS.find(([itemLevel]) => itemLevel === level) : null;
  const cardTheme = cardThemeForItemCode(trackItem?.item_code);
  const itemName =
    (cardTheme ? `Card ${cardTheme.name}` : null) ||
    trackItem?.item_name?.trim() ||
    definition?.[1] ||
    ((trackItem?.free_tickets ?? 0) > 0 ? 'Ingressos da temporada' : null);
  const itemTrack = trackItem?.track ?? definition?.[2] ?? 'free';
  const xp = Math.max(progress?.xp_total ?? 0, track?.xp_total ?? 0);
  const xpRequired = trackItem?.xp_required ?? paramXpRequired;
  const missingXp = xpRequired != null ? Math.max(0, xpRequired - xp) : null;
  // O servidor é a única fonte do direito ao resgate. Sem trilha carregada,
  // usa o XP/limiar conhecidos; nunca deixa resgatar no escuro.
  const canClaim =
    level != null &&
    !!itemName &&
    (trackItem
      ? !trackItem.claimed && (trackItem.available || (missingXp != null && missingXp === 0))
      : missingXp != null && missingXp === 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ceremonyQueue, setCeremonyQueue] = useState<RewardQueue<RewardClaimRoute> | null>(null);
  // Trava síncrona do duplo toque: `busy` só chega ao próximo render.
  const busyRef = useRef(false);
  const preview = useMemo(
    () =>
      rewardCeremonyDisplay(
        {
          level: level ?? 0,
          itemName: itemName ?? 'Recompensa da temporada',
          itemCode: trackItem?.item_code ?? null,
          track: itemTrack,
          freeTickets: trackItem?.free_tickets ?? 0,
        },
        { ticketsOnly: itemName === 'Ingressos da temporada' },
      ),
    [itemName, itemTrack, level, trackItem?.free_tickets, trackItem?.item_code],
  );
  const activeCeremony = ceremonyQueue?.active ?? null;
  const ceremonyDisplay = useMemo(
    () =>
      activeCeremony
        ? rewardCeremonyDisplay(activeCeremony, { ticketsOnly: activeCeremony.ticketsOnly })
        : null,
    [activeCeremony],
  );

  const closeCeremony = () => setCeremonyQueue(null);
  const leaveToTrail = () => {
    setCeremonyQueue(null);
    nav.back();
  };

  const claim = async () => {
    if (!canClaim || level == null || !itemName || busyRef.current) {
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    if (!session) {
      busyRef.current = false;
      setBusy(false);
      setError('Entre na sua conta para resgatar a recompensa.');
      return;
    }
    try {
      // O POST devolve o `TrackLevel` já concedido. A cerimônia usa essa
      // resposta e não espera a recarga da temporada (4 GETs) para abrir.
      const claimed = await api.progress.claim(session.accessToken, level);
      void loadSeason({ force: true }).catch(() => undefined);
      // Um card resgatado entra em `owned_theme_ids`; relê o perfil do servidor
      // para o seletor de card refletir a nova posse sem cache local.
      void loadProfile({ force: true }).catch(() => undefined);
      // Recompensa com ingressos: relê o saldo confirmado para a cena 6 animar
      // só no ícone/saldo quando a carteira aparecer.
      void loadWallet({ force: true }).catch(() => undefined);
      // Só depois da confirmação do servidor o overlay recebe o payload real;
      // a tela de resgate continua montada por baixo, sem slide de rota.
      const route: RewardClaimRoute = {
        ...rewardClaimPayload(claimed, { level, itemName, track: itemTrack }),
        ticketsOnly: itemName === 'Ingressos da temporada',
      };
      setCeremonyQueue((current) =>
        current ? enqueueReward(current, route, rewardKey) : createRewardQueue(route),
      );
    } catch {
      // Reversão honesta: o botão volta ao normal e a tela diz o motivo.
      busyRef.current = false;
      setBusy(false);
      setError('Não foi possível resgatar agora. Nada foi cobrado nem creditado. Tente de novo.');
    }
  };

  // O overlay fica fora dos ramos de estado: depois do POST a recarga da
  // temporada pode marcar o nível como resgatado (`canClaim` vira falso) e a
  // cerimônia precisa continuar montada por cima até o jogador fechar.
  const ceremonyOverlay =
    activeCeremony && ceremonyDisplay ? (
      <RewardCeremony
        key={rewardKey(activeCeremony)}
        display={ceremonyDisplay}
        onPrimary={
          ceremonyDisplay.ticketsOnly
            ? () => {
                closeCeremony();
                nav.replace('wallet');
              }
            : undefined
        }
        onBack={leaveToTrail}
        onComplete={() =>
          setCeremonyQueue((current) => (current ? promoteReward(current) : current))
        }
        onSkip={() =>
          setCeremonyQueue((current) => (current ? clearPendingRewards(current) : current))
        }
      />
    ) : null;

  if (level == null || !itemName) {
    return (
      <>
        <Page brandHeader title="Recompensa">
          <StateScreen
            icon="medal"
            title="Recompensa indisponível"
            text="Esta recompensa não faz parte da temporada atual. Volte para a trilha e escolha um nível."
            actions={
              <Btn tone="primary" go="season-track">
                Ver a trilha
              </Btn>
            }
          />
        </Page>
        {ceremonyOverlay}
      </>
    );
  }

  if (!canClaim) {
    return (
      <>
        <Page brandHeader title="Recompensa">
          <StateScreen
            icon="lock"
            title={missingXp != null ? `Faltam ${number(missingXp)} XP` : 'Recompensa bloqueada'}
            text={
              missingXp != null
                ? `O nível ${level} abre com ${number(xpRequired ?? 0)} XP. Jogue partidas, complete missões e visite quadras novas para chegar lá.`
                : 'A recompensa deste nível não está liberada na sua conta.'
            }
            actions={
              <>
                <Btn tone="primary" onPress={() => nav.go('queue', { mode: 'casual' })}>
                  Jogar para ganhar XP
                </Btn>
                <Btn tone="ghost" back>
                  Voltar à trilha
                </Btn>
              </>
            }
          />
          <Progress
            value={
              missingXp != null && xpRequired
                ? Math.min(100, Math.round((xp / Math.max(1, xpRequired)) * 100))
                : 0
            }
          />
        </Page>
        {ceremonyOverlay}
      </>
    );
  }

  const artSize = compact ? 92 : 112;
  const titleSize = compact ? 26 : 33;

  return (
    <>
      <Page brandHeader title="Recompensa">
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: compact ? 12 : 16,
          }}
        >
          <RewardArt display={preview} size={artSize} />
          <View
            style={{
              flex: 1,
              minWidth: 0,
              alignItems: 'flex-start',
              gap: compact ? 6 : 8,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 16, height: 2, backgroundColor: palette.lime }} />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
                maxFontSizeMultiplier={1.2}
                style={{
                  flexShrink: 1,
                  fontSize: 11,
                  lineHeight: 15,
                  fontWeight: '800',
                  letterSpacing: 1.3,
                  textTransform: 'uppercase',
                  color: palette.muted,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {`Nível ${level} · ${preview.trackLabel}`}
              </Text>
            </View>
            <Text
              numberOfLines={2}
              adjustsFontSizeToFit
              minimumFontScale={0.62}
              maxFontSizeMultiplier={1.1}
              style={{
                fontFamily: displayFamily,
                fontSize: titleSize,
                lineHeight: Math.round(titleSize * 0.95),
                letterSpacing: -0.7,
                textTransform: 'uppercase',
                textAlign: 'left',
                color: palette.ink,
                includeFontPadding: false,
              }}
            >
              {itemName}
            </Text>
            <Text
              maxFontSizeMultiplier={1.2}
              style={{ fontSize: 12, lineHeight: 17, color: palette.muted }}
            >
              Item de temporada · {preview.trackLabel}
            </Text>
            <View
              style={{
                alignSelf: 'stretch',
                borderTopWidth: 1,
                borderTopColor: palette.line,
                paddingTop: compact ? 6 : 8,
                gap: compact ? 4 : 6,
              }}
            >
              <RewardClaimDetail label="Origem" value={preview.originLabel} />
              <RewardClaimDetail label="Estado" value="Disponível para resgate" />
              <RewardClaimDetail label="Expira" value="Fim da temporada" />
            </View>
          </View>
        </View>
        {error ? (
          <InlineNotice tone="orange" icon="alert">
            {error}
          </InlineNotice>
        ) : null}
        <Btn tone="primary" onPress={() => void claim()} busy={busy}>
          {busy ? 'Resgatando…' : 'Resgatar recompensa'}
        </Btn>
      </Page>
      {ceremonyOverlay}
    </>
  );
}

function RewardClaimed() {
  const nav = useNav();
  const params = nav.params;
  const route = useMemo(() => rewardClaimFromParams(params), [params]);
  const routeKey = rewardKey(route);
  const [queue, setQueue] = useState(() => createRewardQueue(route));
  const seenKey = useRef(routeKey);

  useEffect(() => {
    if (seenKey.current === routeKey) {
      return;
    }
    seenKey.current = routeKey;
    // Um payload novo só entra na fila: a cerimônia ativa nunca é sobreposta.
    setQueue((current) => enqueueReward(current, route, rewardKey));
  }, [route, routeKey]);

  const active = queue.active;
  const display = useMemo(
    () => rewardCeremonyDisplay(active, { ticketsOnly: active.ticketsOnly }),
    [active],
  );

  return (
    <RewardCeremony
      key={rewardKey(active)}
      display={display}
      onPrimary={display.ticketsOnly ? () => nav.replace('wallet') : undefined}
      onBack={() => nav.back()}
      onComplete={() => setQueue((current) => promoteReward(current))}
      onSkip={() => setQueue((current) => clearPendingRewards(current))}
    />
  );
}

function LevelUpCeremony() {
  const nav = useNav();
  const { settle, seal, sealScale, details, actions, ready } = useCeremony();
  const from = typeof nav.params.from === 'number' ? nav.params.from : null;
  const to = typeof nav.params.to === 'number' ? nav.params.to : null;
  return (
    <Page
      brandHeader
      title="Novo nível"
      rightNode={
        <TextBtn muted onPress={() => nav.back()}>
          Pular
        </TextBtn>
      }
    >
      <Animated.View
        style={{
          opacity: settle,
          transform: [
            {
              translateY: settle.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }),
            },
          ],
        }}
      >
        <Card tone="ink" style={{ alignItems: 'center', padding: 22, gap: 8 }}>
          <Animated.View
            style={{ alignItems: 'center', opacity: seal, transform: [{ scale: sealScale }] }}
          >
            <Txt
              variant="display"
              color="onInk"
              align="center"
              style={{ fontSize: 56, lineHeight: 58 }}
            >
              {to != null ? `NÍVEL ${to}` : 'NOVO NÍVEL'}
            </Txt>
          </Animated.View>
          {from != null && to != null ? (
            <Txt variant="tiny" color="softOnInk">
              {`de ${from} para ${to}`}
            </Txt>
          ) : null}
        </Card>
      </Animated.View>

      <Animated.View style={{ opacity: details, gap: 20 }}>
        <Card>
          <Kv label="Nível anterior" value={from != null ? String(from) : '—'} />
          <Kv label="Nível atual" value={to != null ? String(to) : '—'} />
          <Kv label="Onde ver" value="Trilha da temporada" />
        </Card>
      </Animated.View>

      <Animated.View style={{ opacity: actions, gap: 8 }}>
        <Btn tone="primary" onPress={() => nav.replace('season-track')} disabled={!ready}>
          Ver trilha
        </Btn>
        <Btn tone="ghost" onPress={() => nav.back()} disabled={!ready}>
          Agora não
        </Btn>
      </Animated.View>
    </Page>
  );
}

function LevelLockedXp() {
  const nav = useNav();
  const { progress, track } = useApp();
  const level = typeof nav.params.level === 'number' ? nav.params.level : 25;
  const xpRequired =
    typeof nav.params.xpRequired === 'number' ? nav.params.xpRequired : level * 150;
  const xp = Math.max(progress?.xp_total ?? 0, track?.xp_total ?? 0);
  const missing = Math.max(0, xpRequired - xp);
  const percent = Math.min(100, Math.round((xp / Math.max(1, xpRequired)) * 100));
  return (
    <Page brandHeader title={`Nível ${level}`}>
      <StateScreen
        icon="lock"
        title={`Faltam ${number(missing)} XP`}
        text={`O nível ${level} abre com ${number(xpRequired)} XP. Jogue partidas, complete missões e visite quadras novas. O passe não acelera o XP.`}
        actions={
          <>
            <Btn tone="primary" onPress={() => nav.go('queue', { mode: 'casual' })}>
              Jogar para ganhar XP
            </Btn>
            <Btn tone="ghost" go="missions">
              Ver missões
            </Btn>
          </>
        }
      />
      <Progress value={percent} tone="orange" />
    </Page>
  );
}

function ItemLockedPass() {
  const nav = useNav();
  const item = typeof nav.params.item === 'string' ? nav.params.item : 'Item de lobby';
  return (
    <Page brandHeader title="Item do Passe de Elite">
      <StateScreen
        icon="lock"
        title="Item do Passe de Elite"
        text={`${item} é um item de empréstimo do Passe de Elite. Sem o Passe de Elite ativo, ele fica bloqueado. Itens conquistados por XP continuam seus.`}
        actions={
          <>
            <Btn tone="primary" go="season-pass">
              Conhecer o Passe de Elite
            </Btn>
            <Btn tone="ghost" back>
              Continuar grátis
            </Btn>
          </>
        }
      />
    </Page>
  );
}

function MissionCard({
  mission,
  eventId,
  onDone,
}: {
  mission: Mission;
  eventId: number | null;
  onDone: () => void;
}) {
  const { palette } = useTheme();
  const ratio = Math.min(1, Math.max(0, mission.progress / Math.max(1, mission.target)));
  const { fill, displayedXp, active } = useMissionCompletion({
    eventId,
    code: mission.code,
    xp: mission.xp_reward,
    ratio: mission.completed ? 1 : ratio,
    onDone,
  });
  const title = missionTitle(mission.code);
  const hint = missionDescription(mission.code);
  const progress = Math.min(mission.progress, mission.target);
  return (
    <View
      accessible={active}
      accessibilityLiveRegion={active ? 'polite' : 'none'}
      accessibilityLabel={
        active ? missionCeremonyAnnouncement(mission.code, mission.xp_reward) : undefined
      }
    >
      <Card tone={mission.completed ? 'lime' : 'surface'}>
        <Row between>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Txt variant="h3">{title}</Txt>
            {hint ? <Txt variant="tiny">{hint}</Txt> : null}
          </View>
          <Badge tone={mission.completed ? 'lime' : 'default'}>
            {mission.completed ? 'CONCLUÍDA' : 'EM ABERTO'}
          </Badge>
        </Row>
        <Row between style={{ marginTop: 8 }}>
          <Row gap={4}>
            {mission.completed ? <Icon name="check" size={13} color={palette.limeDeep} /> : null}
            <Txt variant="tiny">{`${progress}/${mission.target}`}</Txt>
          </Row>
          <Txt
            variant="tiny"
            style={
              active
                ? {
                    fontSize: 22,
                    lineHeight: 24,
                    fontFamily: displayFamily,
                    color: palette.limeDeep,
                    fontVariant: ['tabular-nums'],
                  }
                : { fontVariant: ['tabular-nums'] }
            }
          >
            {`+${active ? displayedXp : mission.xp_reward} XP`}
          </Txt>
        </Row>
        <View style={{ marginTop: 7 }}>
          <MissionFillBar value={fill} />
        </View>
      </Card>
    </View>
  );
}

function Missions() {
  const nav = useNav();
  const { missions, loadSeason, missionDone, ackMissionDone } = useApp();
  useEffect(() => {
    loadSeason().catch(() => undefined);
  }, [loadSeason]);
  const activeEvent = nav.id === 'missions' ? missionDone : null;
  const done = missions.filter((item) => item.completed).length;
  return (
    <Page brandHeader title="Missões da semana">
      <Row between>
        <Txt variant="tiny">Reset segunda · 00:00</Txt>
        <Badge tone="lime">
          {done} DE {missions.length}
        </Badge>
      </Row>
      {missions.map((mission) => (
        <MissionCard
          key={mission.code}
          mission={mission}
          eventId={
            activeEvent && activeEvent.code === mission.code && mission.completed
              ? activeEvent.id
              : null
          }
          onDone={ackMissionDone}
        />
      ))}
      <Notice tone="blue" icon="info">
        Missão não concluída não penaliza, não expira saldo e não gera dívida.
      </Notice>
    </Page>
  );
}

function Streak() {
  const { progress } = useApp();
  return (
    <Page brandHeader title="Streak">
      <Card tone="ink" style={{ alignItems: 'center', padding: 22 }}>
        <Txt variant="display" color="onInk" style={{ fontSize: 58 }}>
          {progress?.streak.current ?? 0}
        </Txt>
        <Txt variant="tiny" color="softOnInk">
          vitórias seguidas
        </Txt>
        <Badge tone="lime">VÁLIDA ATÉ DOMINGO</Badge>
      </Card>
      <Card>
        <Kv label="Recorde" value={`${progress?.streak.best ?? 0} vitórias`} />
        <Kv label="Última vitória" value="—" />
        <Kv label="Próxima semana" value="sem partida zera" />
        <Kv label="XP por streak" value="não concede" />
      </Card>
      <Notice tone="orange" icon="info">
        Empate, derrota ou semana sem partida concluída zeram a sequência. O recorde nunca diminui.
      </Notice>
    </Page>
  );
}

type InventoryFilter = 'all' | 'free' | 'pass';

const INVENTORY_FILTERS: { id: InventoryFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'free', label: 'Grátis' },
  { id: 'pass', label: 'Passe de Elite' },
];

function Inventory() {
  const { palette } = useTheme();
  const { track, loadSeason } = useApp();
  const [filter, setFilter] = useState<InventoryFilter>('all');
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let active = true;
    loadSeason()
      .then(() => {
        if (active) {
          setStatus('ready');
        }
      })
      .catch(() => {
        if (active) {
          setStatus('error');
        }
      });
    return () => {
      active = false;
    };
  }, [loadSeason]);

  const retry = () => {
    setStatus('loading');
    loadSeason()
      .then(() => setStatus('ready'))
      .catch(() => setStatus('error'));
  };

  const refresh = async () => {
    if (refreshing) {
      return;
    }
    setRefreshing(true);
    try {
      await loadSeason();
      setStatus('ready');
    } catch {
      // Erro não vira vazio nem mantém a lista anterior como se fosse atual.
      setStatus('error');
    } finally {
      setRefreshing(false);
    }
  };

  // Fonte única: itens que o jogador resgatou na trilha. `claimed` +
  // `item_code`/`item_name` vêm do payload de `GET /me/progress/track`.
  const items = useMemo(() => {
    const levels = track?.levels ?? [];
    return levels
      .filter((item) => item.claimed && item.item_code && item.item_name)
      .map((item) => ({
        code: item.item_code as string,
        name: item.item_name as string,
        level: item.level,
        track: item.track === 'pass' ? ('pass' as const) : ('free' as const),
      }))
      .sort((left, right) => left.level - right.level || left.code.localeCompare(right.code));
  }, [track]);

  const filtered = useMemo(
    () => (filter === 'all' ? items : items.filter((item) => item.track === filter)),
    [filter, items],
  );

  if (status === 'error') {
    return (
      <Page brandHeader title="Inventário" sub="Itens que você resgatou nesta temporada.">
        <StateScreen
          icon="wifi-off"
          title="Não foi possível carregar seus itens."
          text="Verifique a conexão e tente novamente."
          actions={
            <Btn tone="primary" onPress={retry}>
              Tentar de novo
            </Btn>
          }
        />
      </Page>
    );
  }

  return (
    <Page brandHeader title="Inventário" sub="Itens que você resgatou nesta temporada.">
      <SkeletonSwap
        loading={status === 'loading'}
        skeleton={<LoadingState label="Buscando seus itens." variant="list" />}
      >
        <Row between wrap gap={8}>
          <Txt variant="h3">Seus itens</Txt>
          <Row gap={8}>
            <Txt variant="tiny">
              {filtered.length} {filtered.length === 1 ? 'item' : 'itens'}
            </Txt>
            <TextBtn muted onPress={() => void refresh()} disabled={refreshing}>
              {refreshing ? 'Atualizando…' : 'Atualizar'}
            </TextBtn>
          </Row>
        </Row>
        <ChipRow>
          {INVENTORY_FILTERS.map((option) => (
            <Chip
              key={option.id}
              on={filter === option.id}
              onPress={() => setFilter(option.id)}
              accessibilityLabel={`Filtrar por ${option.label}`}
            >
              {option.label}
            </Chip>
          ))}
        </ChipRow>
        {items.length === 0 ? (
          <EmptyState
            title="Você ainda não resgatou itens nesta temporada."
            text="Resgate na trilha para eles aparecerem aqui."
            actions={
              <Btn tone="primary" go="season-track">
                Ver trilha
              </Btn>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="Nenhum item neste filtro."
            text="Seus outros itens continuam guardados aqui."
            actions={
              <>
                <Btn tone="primary" onPress={() => setFilter('all')}>
                  Ver todos
                </Btn>
                <Btn tone="ghost" go="season-track">
                  Ver trilha
                </Btn>
              </>
            }
          />
        ) : (
          <CardList>
            {filtered.map((item, index) => (
              <ListRow key={item.code} last={index === filtered.length - 1}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    maxFontSizeMultiplier={1.3}
                    style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}
                  >
                    {item.name}
                  </Text>
                  <Text maxFontSizeMultiplier={1.3} style={{ fontSize: 12, color: palette.muted }}>
                    Nível {item.level} · {item.track === 'pass' ? 'Passe de Elite' : 'Grátis'}
                  </Text>
                </View>
                <Badge tone="lime">Resgatado</Badge>
              </ListRow>
            ))}
          </CardList>
        )}
        <Txt variant="tiny">
          Itens de temporada ficam guardados aqui. Ícone, moldura e selo são escolhidos em
          Identidade, no seu perfil.
        </Txt>
      </SkeletonSwap>
    </Page>
  );
}

function Retrospective() {
  return (
    <Page brandHeader title="Retrospectiva 2026-Q4">
      <Card tone="ink">
        <Badge tone="lime">SEU TRIMESTRE</Badge>
        <Txt
          variant="display"
          color="onInk"
          style={{ fontSize: 30, marginTop: 10, marginBottom: 4 }}
        >
          42 partidas.{'\n'}24 vitórias.
        </Txt>
        <Txt variant="tiny" color="softOnInk">
          Você terminou em Platina IV e subiu 2 divisões.
        </Txt>
      </Card>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {[
          ['7', 'quadras novas'],
          ['6', 'melhor streak'],
          ['20h', 'horário favorito'],
          ['5x5', 'formato favorito'],
        ].map(([value, label]) => (
          <Card key={label} style={{ width: '47%', flexGrow: 1 }} padding={12}>
            <Txt variant="num" align="center" style={{ fontSize: 26 }}>
              {value}
            </Txt>
            <Txt variant="tiny" align="center">
              {label}
            </Txt>
          </Card>
        ))}
      </View>
      <Card>
        <Txt variant="h3">Quadras que entraram no passaporte</Txt>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
          <Badge>ARENA SUL</Badge>
          <Badge>ARENA NORTE</Badge>
          <Badge>CLUBE OESTE</Badge>
          <Badge tone="blue">+4</Badge>
        </View>
      </Card>
      <Btn tone="ghost" modal="share">
        Compartilhar retrospectiva
      </Btn>
    </Page>
  );
}

function SeasonClosing() {
  return (
    <Page brandHeader title="Fim de temporada">
      <StateScreen
        icon="clock"
        title="Temporada em fechamento"
        text="Faltam 3 dias. Resgate as recompensas pendentes. Itens gratuitos são creditados automaticamente; itens de passe não reclamados são perdidos."
        actions={
          <>
            <Btn tone="primary" go="season-track">
              Resgatar pendentes
            </Btn>
            <Btn tone="ghost" go="retrospective">
              Ver retrospectiva
            </Btn>
          </>
        }
      />
      <Card>
        <Kv label="Pendentes" value="2 recompensas" />
        <Kv label="Ingressos grátis" value="1 · expira no fim" />
        <Kv label="Insígnia" value="emitida no fechamento" />
      </Card>
    </Page>
  );
}

function SeasonEnded() {
  return (
    <Page brandHeader title="Temporada encerrada">
      <StateScreen
        icon="trophy"
        title="2026-Q4 encerrada"
        text="Você terminou no nível Ouro 23 e na divisão Platina IV. A nova temporada começa em 01 dez. O nível e a divisão são recalculados; sequência e itens permanentes ficam."
        actions={
          <>
            <Btn tone="primary" go="retrospective">
              Ver retrospectiva
            </Btn>
            <Btn tone="ghost" go="season">
              Ver nova temporada
            </Btn>
          </>
        }
      />
      <Card>
        <Kv label="Nível final" value="Ouro 23" />
        <Kv label="Divisão final" value="Platina IV" />
        <Kv label="Insígnia" value="2026-Q4 emitida" />
        <Kv label="Próxima temporada" value="2027-Q1 · 01 dez" />
      </Card>
    </Page>
  );
}

export const seasonScreens: ScreenDef[] = [
  { id: 'season', tab: 'jogar', parent: 'home', render: () => <Season /> },
  {
    id: 'season-track',
    tab: 'jogar',
    parent: 'season',
    immersive: true,
    render: () => <SeasonTrack />,
  },
  { id: 'reward-claim', tab: 'jogar', render: () => <RewardClaim /> },
  { id: 'reward-claimed', tab: 'jogar', render: () => <RewardClaimed /> },
  { id: 'level-up', tab: 'jogar', parent: 'home', render: () => <LevelUpCeremony /> },
  { id: 'level-locked-xp', tab: 'jogar', render: () => <LevelLockedXp /> },
  { id: 'item-locked-pass', tab: 'jogar', render: () => <ItemLockedPass /> },
  { id: 'missions', tab: 'jogar', render: () => <Missions /> },
  { id: 'streak', tab: 'jogar', render: () => <Streak /> },
  { id: 'badges', tab: 'jogar', render: () => <InsigniasScreen /> },
  { id: 'inventory', tab: 'jogar', render: () => <Inventory /> },
  { id: 'retrospective', tab: 'jogar', hidden: true, render: () => <Retrospective /> },
  { id: 'season-closing', tab: 'jogar', hidden: true, render: () => <SeasonClosing /> },
  { id: 'season-ended', tab: 'jogar', hidden: true, render: () => <SeasonEnded /> },
];
