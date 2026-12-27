import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, Pressable, View } from 'react-native';

import { api, apiAssetUrl, ApiError } from '../api/client';
import type {
  ClosedLobbyCourt,
  ClosedLobbyCourtCandidate,
  ClosedLobbyCourtList,
  ClosedLobbyDetail,
  ClosedLobbyPoll,
  ClosedLobbyPollOption,
  ClosedLobbyPollWhoDecides,
} from '../api/types';
import { useApp } from '../state/app';
import { BETA_LOBBY_POLL_COURT_NOTICE, betaLobbyPollOptionBlocked } from '../state/betaCourt';
import { ScreenActiveContext, useNav, useTheme } from '../state/context';
import {
  canOpenLobbyPoll,
  chosenCourtFromLobbyCourt,
  courtCandidateCostLabel,
  courtCandidateDistanceLabel,
  courtCandidateScheduleLabel,
  LOBBY_COURT_SYNC_MS,
  lobbyCourtContextLabel,
  lobbyCourtHint,
  lobbyCourtStage,
  lobbyCourtStageBadge,
  MIN_LOBBY_POLL_PARTICIPANTS,
  myPollVote,
  pollCategoryVotes,
  pollCountdownLabel,
  pollOptionCostLabel,
  pollOutcomeDetail,
  pollOutcomeTitle,
  pollWhoDecidesVotes,
} from '../state/lobbyCourt';
import { lobbyAcceptsInvites, lobbyErrorCopy } from '../state/lobbies';
import { useActiveInterval } from '../state/useActiveInterval';
import { useScreenFocus } from '../state/useScreenFocus';
import { Appear } from '../ui/Appear';
import { BottomSheetFrame, useSheetClose } from '../ui/BottomSheetFrame';
import { CourtInfoCard } from '../ui/CourtInfoCard';
import { SectionTitle } from '../ui/editorial';
import { Icon } from '../ui/icons';
import {
  Badge,
  Btn,
  Card,
  EmptyState,
  Field,
  Kv,
  LoadingState,
  Notice,
  Page,
  Seg,
  SegBtn,
  StateScreen,
  Txt,
} from '../ui/kit';
import { SkeletonSwap } from '../ui/SkeletonTransition';
import { Text } from '../ui/text';

function errorCopy(error: unknown): string {
  return lobbyErrorCopy(error instanceof ApiError ? error.code : '');
}

function photoSource(url: string, token: string | null) {
  return {
    uri: apiAssetUrl(url),
    ...(token ? { headers: { Authorization: `Bearer ${token}` } } : null),
  };
}

function PollTallies({ poll }: { poll: ClosedLobbyPoll }) {
  const categoryVotes = pollCategoryVotes(poll);
  const who = pollWhoDecidesVotes(poll);
  const rows = poll.options.filter((option) => (categoryVotes[option.code] ?? 0) > 0);
  if (rows.length === 0 && who.SYSTEM + who.USERS === 0) {
    return null;
  }
  return (
    <Card tone="flat" padding={14}>
      {rows.map((option) => {
        const votes = categoryVotes[option.code] ?? 0;
        return (
          <Kv
            key={option.code}
            label={option.label}
            value={`${votes} ${votes === 1 ? 'voto' : 'votos'}`}
          />
        );
      })}
      <Kv label="Quem decide" value={`Sistema ${who.SYSTEM} · Participantes ${who.USERS}`} />
    </Card>
  );
}

function PollOutcome({ poll }: { poll: ClosedLobbyPoll }) {
  const decided = poll.result?.decision === 'DECIDED';
  return (
    <>
      <View style={{ gap: 6 }}>
        <SectionTitle
          right={
            <Badge tone={decided ? 'lime' : 'orange'}>{decided ? 'Decidida' : 'Sem decisão'}</Badge>
          }
        >
          {pollOutcomeTitle(poll)}
        </SectionTitle>
        <Txt variant="sub">{pollOutcomeDetail(poll)}</Txt>
      </View>
      <PollTallies poll={poll} />
    </>
  );
}

function PollOptionRow({
  option,
  selected,
  disabled,
  blocked,
  onPress,
}: {
  option: ClosedLobbyPollOption;
  selected: boolean;
  disabled: boolean;
  blocked: boolean;
  onPress: () => void;
}) {
  const { palette } = useTheme();
  const canSelect = option.is_eligible && !blocked && !disabled;
  return (
    <Pressable
      disabled={!canSelect}
      accessibilityRole="radio"
      accessibilityLabel={`${option.label}, ${pollOptionCostLabel(option)}${
        blocked || !option.is_eligible ? '. Indisponível nesta versão' : ''
      }`}
      accessibilityState={{ checked: selected, disabled: !canSelect }}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        backgroundColor: selected ? palette.surface3 : 'transparent',
        opacity: canSelect ? (pressed ? 0.86 : 1) : 0.55,
      })}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 11,
          borderWidth: 2,
          borderColor: selected ? palette.ink : palette.lineStrong,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {selected ? (
          <View
            style={{
              width: 10,
              height: 10,
              borderRadius: 5,
              backgroundColor: palette.ink,
            }}
          />
        ) : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={{ fontSize: 14, lineHeight: 19, fontWeight: '700', color: palette.ink }}>
          {option.label}
        </Text>
        <Txt variant="tiny">{pollOptionCostLabel(option)}</Txt>
      </View>
      {blocked || !option.is_eligible ? <Icon name="lock" size={16} color={palette.muted} /> : null}
    </Pressable>
  );
}

function CourtChoiceCloseButton({ busy, onConfirm }: { busy: boolean; onConfirm: () => void }) {
  const close = useSheetClose();
  return (
    <View style={{ gap: 8 }}>
      <Btn
        tone="primary"
        busy={busy}
        disabled={busy}
        onPress={() => {
          if (!busy) {
            close(onConfirm);
          }
        }}
      >
        {busy ? 'Escolhendo…' : 'Confirmar escolha'}
      </Btn>
      <Btn tone="ghost" disabled={busy} onPress={() => close()}>
        Cancelar
      </Btn>
    </View>
  );
}

function CourtChoiceSheet({
  candidate,
  busy,
  token,
  onClose,
  onConfirm,
}: {
  candidate: ClosedLobbyCourtCandidate | null;
  busy: boolean;
  token: string | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { palette } = useTheme();
  const schedule = candidate ? courtCandidateScheduleLabel(candidate) : null;
  const distance = candidate ? courtCandidateDistanceLabel(candidate.distance_km) : null;
  const place = candidate
    ? [
        candidate.space_name && candidate.space_name !== candidate.venue_name
          ? candidate.space_name
          : null,
        candidate.city,
        distance,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  return (
    <BottomSheetFrame
      visible={!!candidate}
      onClose={onClose}
      title="Escolher esta quadra?"
      subtitle={candidate ? `${candidate.venue_name} · ${candidate.space_name}` : undefined}
      accessibilityLabel="Confirmar escolha da quadra"
      footer={candidate ? <CourtChoiceCloseButton busy={busy} onConfirm={onConfirm} /> : undefined}
    >
      {candidate ? (
        <View style={{ gap: 10 }}>
          {candidate.photo_url ? (
            <Image
              source={photoSource(candidate.photo_url, token)}
              style={{
                width: '100%',
                height: 150,
                borderRadius: 14,
                backgroundColor: palette.surface2,
              }}
              resizeMode="cover"
              accessibilityRole="image"
              accessibilityLabel={`Foto de ${candidate.venue_name}`}
            />
          ) : null}
          <Txt variant="sub">{courtCandidateCostLabel(candidate)}</Txt>
          {schedule ? <Txt variant="tiny">{schedule}</Txt> : null}
          {place ? <Txt variant="tiny">{place}</Txt> : null}
        </View>
      ) : null}
    </BottomSheetFrame>
  );
}

/**
 * Bloco único "Quadra do lobby" (Q-185): votação de categoria/quem decide,
 * escolha da quadra e estado final. Vive dentro da tela do lobby e também é
 * renderizado pela rota `lobby-court` quando aberta por deep link/notificação.
 *
 * Toda decisão (cédula, elegibilidade, quórum, apuração, candidatos, escolha,
 * reserva e partida) vem do servidor; o bloco só envia intenção e relê o estado.
 * Pagamento/rateio continuam fora daqui: quando a categoria privada cria a
 * reserva pendente, o bloco mostra "Aguardando rateio" sem ação de cobrança.
 */
export function LobbyCourtBlock({
  lobbyId,
  detail,
  onLobbyChange,
}: {
  lobbyId: string;
  detail: ClosedLobbyDetail;
  onLobbyChange?: () => void;
}) {
  const nav = useNav();
  const { palette } = useTheme();
  const { session, loadMatches } = useApp();
  const screenActive = useContext(ScreenActiveContext);

  const [poll, setPoll] = useState<ClosedLobbyPoll | null>(null);
  const [court, setCourt] = useState<ClosedLobbyCourt | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedWho, setSelectedWho] = useState<ClosedLobbyPollWhoDecides | null>(null);
  const [candidatesState, setCandidatesState] = useState<{
    key: string;
    data: ClosedLobbyCourtList | null;
    error: string | null;
  } | null>(null);
  const [candidatesKey, setCandidatesKey] = useState(0);
  const [matchId, setMatchId] = useState<string | null>(null);
  const [pendingChoice, setPendingChoice] = useState<ClosedLobbyCourtCandidate | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const sequence = useRef(0);
  const loadedRef = useRef(false);
  const lastSyncRef = useRef(0);
  const expiredPollRef = useRef<string | null>(null);
  const wasActiveRef = useRef(screenActive);

  const load = useCallback(
    async (quiet: boolean) => {
      if (!session || !lobbyId) {
        setStatus('error');
        setError('Lobby não informado.');
        return;
      }
      const seq = ++sequence.current;
      if (!quiet) {
        setStatus('loading');
      }
      try {
        const [nextPoll, nextCourt] = await Promise.all([
          api.closedLobbies.poll(session.accessToken, lobbyId).catch((caught) => {
            if (caught instanceof ApiError && caught.code === 'poll_not_found') {
              return null;
            }
            throw caught;
          }),
          api.closedLobbies.court(session.accessToken, lobbyId),
        ]);
        if (seq !== sequence.current) {
          return;
        }
        setPoll(nextPoll);
        setCourt(nextCourt);
        setError(null);
        setStatus('ready');
        loadedRef.current = true;
        lastSyncRef.current = Date.now();
      } catch (caught) {
        if (seq !== sequence.current) {
          return;
        }
        if (quiet && loadedRef.current) {
          return;
        }
        setStatus('error');
        setError(errorCopy(caught));
      }
    },
    [lobbyId, session],
  );

  useEffect(() => {
    // Carga inicial; o estado é atualizado no callback da chamada.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(false);
  }, [load, retry]);

  useEffect(() => {
    if (screenActive && !wasActiveRef.current && loadedRef.current) {
      void load(true);
    }
    wasActiveRef.current = screenActive;
  }, [load, screenActive]);

  const syncRemote = useCallback(async () => {
    if (!session || !lobbyId || !loadedRef.current) {
      return;
    }
    if (Date.now() - lastSyncRef.current < LOBBY_COURT_SYNC_MS / 2) {
      return;
    }
    try {
      const [nextPoll, nextCourt] = await Promise.all([
        api.closedLobbies.poll(session.accessToken, lobbyId).catch((caught) => {
          if (caught instanceof ApiError && caught.code === 'poll_not_found') {
            return null;
          }
          throw caught;
        }),
        api.closedLobbies.court(session.accessToken, lobbyId),
      ]);
      setPoll(nextPoll);
      setCourt(nextCourt);
      lastSyncRef.current = Date.now();
    } catch {
      // Releitura silenciosa: mantém a última leitura do servidor na tela.
    }
  }, [lobbyId, session]);

  useActiveInterval(
    () => {
      void syncRemote();
    },
    LOBBY_COURT_SYNC_MS,
    status === 'ready' && !!session && screenActive,
  );

  const stage = lobbyCourtStage({ lobbyStatus: detail.status, poll, court });
  const needsCandidates = stage === 'choose_users';
  const courtsKey = needsCandidates ? `${lobbyId}:${poll?.id ?? ''}:${candidatesKey}` : null;

  useEffect(() => {
    if (!needsCandidates || !session || !lobbyId || !courtsKey) {
      return;
    }
    let active = true;
    api.closedLobbies
      .courts(session.accessToken, lobbyId)
      .then((result) => {
        if (active) {
          setCandidatesState({ key: courtsKey, data: result, error: null });
        }
      })
      .catch((caught) => {
        if (active) {
          setCandidatesState({ key: courtsKey, data: null, error: errorCopy(caught) });
        }
      });
    return () => {
      active = false;
    };
  }, [courtsKey, lobbyId, needsCandidates, session]);

  useEffect(() => {
    if (stage !== 'confirmed' || matchId || !session || !lobbyId) {
      return;
    }
    let active = true;
    loadMatches({ force: true })
      .then((list) => {
        if (!active) {
          return;
        }
        const match = list.find((item) => item.closed_lobby_id === lobbyId);
        if (match) {
          setMatchId(match.id);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [lobbyId, loadMatches, matchId, session, stage]);

  useActiveInterval(
    () => setNow(Date.now()),
    1000,
    stage === 'poll_open' && poll?.status === 'OPEN',
  );

  const pollExpired =
    stage === 'poll_open' && poll?.status === 'OPEN'
      ? new Date(poll.closes_at).getTime() <= now
      : false;

  useEffect(() => {
    if (!pollExpired || !poll || expiredPollRef.current === poll.id) {
      return;
    }
    expiredPollRef.current = poll.id;
    void load(true);
  }, [load, poll, pollExpired]);

  const runPollAction = async (
    key: string,
    actionFn: () => Promise<ClosedLobbyPoll>,
    success: string,
  ) => {
    if (!session || action) {
      return;
    }
    setAction(key);
    setActionError(null);
    try {
      const next = await actionFn();
      setPoll(next);
      setSelectedCategory(null);
      setSelectedWho(null);
      nav.toast(success);
    } catch (caught) {
      setActionError(errorCopy(caught));
    } finally {
      setAction(null);
    }
  };

  const openPoll = () =>
    runPollAction(
      'open',
      () => api.closedLobbies.openPoll(session!.accessToken, lobbyId),
      'Votação aberta por 10 min.',
    );

  const executePoll = () =>
    runPollAction(
      'execute',
      () => api.closedLobbies.executePoll(session!.accessToken, lobbyId),
      'Votação apurada.',
    );

  const vote = () => {
    if (!session || !poll) {
      return;
    }
    const ownVote = myPollVote(poll, session.userId);
    const options = poll.options.filter(
      (option) => option.is_eligible && !betaLobbyPollOptionBlocked(option),
    );
    const category =
      selectedCategory && options.some((option) => option.code === selectedCategory)
        ? selectedCategory
        : ownVote && options.some((option) => option.code === ownVote.category)
          ? ownVote.category
          : null;
    const whoDecides =
      selectedWho ?? (ownVote?.who_decides as ClosedLobbyPollWhoDecides | undefined) ?? null;
    if (!category || !whoDecides) {
      return;
    }
    void runPollAction(
      'vote',
      () =>
        api.closedLobbies.votePoll(session.accessToken, lobbyId, {
          category,
          who_decides: whoDecides,
        }),
      'Voto registrado.',
    );
  };

  const selectCourt = async (spaceId?: string) => {
    if (!session || action || !lobbyId) {
      return;
    }
    const key = spaceId ? `court:${spaceId}` : 'court-system';
    setAction(key);
    setActionError(null);
    try {
      const result = await api.closedLobbies.selectCourt(
        session.accessToken,
        lobbyId,
        spaceId ?? null,
      );
      setCourt(result);
      const nextPoll = await api.closedLobbies
        .poll(session.accessToken, lobbyId)
        .catch((caught) => {
          if (caught instanceof ApiError && caught.code === 'poll_not_found') {
            return null;
          }
          throw caught;
        });
      setPoll(nextPoll);
      onLobbyChange?.();
      if (result.status === 'CONFIRMED') {
        const matches = await loadMatches({ force: true }).catch(() => []);
        const match = matches.find((item) => item.closed_lobby_id === lobbyId);
        setMatchId(match?.id ?? null);
        nav.toast('Quadra confirmada.');
      } else {
        nav.toast('Quadra reservada.');
      }
      lastSyncRef.current = Date.now();
    } catch (caught) {
      setActionError(errorCopy(caught));
      if (spaceId) {
        setCandidatesKey((value) => value + 1);
      }
      void load(true);
    } finally {
      setAction(null);
    }
  };

  const openMatch = async () => {
    if (matchId) {
      nav.go('match-detail', { matchId });
      return;
    }
    if (!session || action) {
      return;
    }
    setAction('match');
    try {
      const matches = await loadMatches({ force: true }).catch(() => []);
      const match = matches.find((item) => item.closed_lobby_id === lobbyId);
      if (match) {
        setMatchId(match.id);
        nav.go('match-detail', { matchId: match.id });
      } else {
        nav.toast('A partida ainda não está disponível.');
      }
    } finally {
      setAction(null);
    }
  };

  const isOwner = detail.viewer.is_owner;
  const canOpen = canOpenLobbyPoll({
    isOwner,
    lobbyStatus: detail.status,
    participantCount: detail.participant_count,
    poll,
  });
  const ownVote = poll ? myPollVote(poll, session?.userId ?? '') : null;
  const eligibleOptions =
    poll?.options.filter((option) => option.is_eligible && !betaLobbyPollOptionBlocked(option)) ??
    [];
  const effectiveCategory =
    selectedCategory && eligibleOptions.some((option) => option.code === selectedCategory)
      ? selectedCategory
      : ownVote && eligibleOptions.some((option) => option.code === ownVote.category)
        ? ownVote.category
        : null;
  const effectiveWho: ClosedLobbyPollWhoDecides | null =
    selectedWho ??
    (ownVote?.who_decides === 'SYSTEM' || ownVote?.who_decides === 'USERS'
      ? ownVote.who_decides
      : null);
  const voteChanged =
    !ownVote || ownVote.category !== effectiveCategory || ownVote.who_decides !== effectiveWho;
  const badge = lobbyCourtStageBadge(stage);
  const contextLabel = lobbyCourtContextLabel({
    sportName: detail.sport.name,
    formatName: detail.format.name,
    startsAt: detail.scheduled_start_at,
    endsAt: detail.scheduled_end_at,
  });
  const chosenCourt = chosenCourtFromLobbyCourt(court);
  const candidates =
    needsCandidates && courtsKey && candidatesState?.key === courtsKey
      ? candidatesState.data
      : null;
  const candidatesError =
    needsCandidates && courtsKey && candidatesState?.key === courtsKey
      ? candidatesState.error
      : null;
  const candidatesLoading = needsCandidates && !candidates && !candidatesError;

  let content: ReactNode = null;
  if (stage === 'poll_open' && poll) {
    const canVote = !!poll.viewer.can_vote;
    const countdown = pollCountdownLabel(poll.closes_at, now);
    content = (
      <>
        <Txt variant="sub">{`Votação aberta - encerra em ${countdown}`}</Txt>
        {canVote ? (
          <>
            <Field label="Categoria da quadra">
              <Card tone="flat" padding={0}>
                {poll.options.map((option, index) => (
                  <View
                    key={option.code}
                    style={{
                      borderBottomWidth: index === poll.options.length - 1 ? 0 : 1,
                      borderBottomColor: palette.line,
                    }}
                  >
                    <PollOptionRow
                      option={option}
                      selected={effectiveCategory === option.code}
                      disabled={!!action}
                      blocked={betaLobbyPollOptionBlocked(option)}
                      onPress={() => {
                        setSelectedCategory(option.code);
                        setActionError(null);
                      }}
                    />
                  </View>
                ))}
              </Card>
            </Field>
            <Notice tone="blue" icon="lock">
              {BETA_LOBBY_POLL_COURT_NOTICE}
            </Notice>
            <Field label="Quem escolhe a quadra">
              <Seg>
                <SegBtn
                  on={effectiveWho === 'SYSTEM'}
                  onPress={() => {
                    setSelectedWho('SYSTEM');
                    setActionError(null);
                  }}
                >
                  Sistema
                </SegBtn>
                <SegBtn
                  on={effectiveWho === 'USERS'}
                  onPress={() => {
                    setSelectedWho('USERS');
                    setActionError(null);
                  }}
                >
                  Participantes
                </SegBtn>
              </Seg>
            </Field>
            <PollTallies poll={poll} />
            <Btn
              tone="primary"
              busy={action === 'vote'}
              disabled={!effectiveCategory || !effectiveWho || !voteChanged || !!action}
              onPress={vote}
            >
              {ownVote ? (voteChanged ? 'Alterar voto' : 'Voto registrado') : 'Confirmar voto'}
            </Btn>
          </>
        ) : (
          <Notice tone="blue" icon="info">
            Quem entrou depois da abertura não vota nesta rodada.
          </Notice>
        )}
      </>
    );
  } else if (stage === 'poll_closed') {
    content = (
      <>
        <Txt variant="sub">Votação encerrada - aguardando apuração</Txt>
        <Btn
          tone="primary"
          busy={action === 'execute'}
          disabled={!!action}
          onPress={() => void executePoll()}
        >
          Apurar votação
        </Btn>
      </>
    );
  } else if (stage === 'poll_undecided' && poll) {
    content = (
      <>
        <PollOutcome poll={poll} />
        {canOpen ? (
          <Btn
            tone="primary"
            busy={action === 'open'}
            disabled={!!action}
            onPress={() => void openPoll()}
          >
            Abrir nova votação
          </Btn>
        ) : !isOwner ? (
          <Txt variant="sub">{lobbyCourtHint('poll_undecided', false)}</Txt>
        ) : null}
      </>
    );
  } else if (stage === 'choose_system') {
    content = (
      <>
        {poll ? <PollOutcome poll={poll} /> : null}
        <Txt variant="sub">{lobbyCourtHint('choose_system', isOwner)}</Txt>
        {isOwner ? (
          <Btn
            tone="primary"
            busy={action === 'court-system'}
            disabled={!!action}
            onPress={() => void selectCourt()}
          >
            Confirmar quadra
          </Btn>
        ) : null}
      </>
    );
  } else if (stage === 'choose_users') {
    content = (
      <>
        {poll ? <PollOutcome poll={poll} /> : null}
        <SectionTitle
          right={
            candidates ? (
              <Badge>{`${candidates.total} ${candidates.total === 1 ? 'opção' : 'opções'}`}</Badge>
            ) : undefined
          }
        >
          Quadras disponíveis
        </SectionTitle>
        {candidatesLoading ? (
          <LoadingState label="Buscando quadras disponíveis." variant="list" />
        ) : candidatesError ? (
          <>
            <Notice tone="orange" icon="wifi-off">
              {candidatesError}
            </Notice>
            <Btn tone="ghost" onPress={() => setCandidatesKey((value) => value + 1)}>
              Tentar de novo
            </Btn>
          </>
        ) : !candidates || candidates.items.length === 0 ? (
          <EmptyState
            title="Nenhuma quadra disponível"
            text="Não há quadra livre nessa categoria para o horário do lobby."
          />
        ) : (
          <Card tone="flat" padding={0}>
            {candidates.items.map((item, index) => {
              const distance = courtCandidateDistanceLabel(item.distance_km);
              const schedule = courtCandidateScheduleLabel(item);
              const busy = action === `court:${item.space_id}`;
              const place = [
                item.space_name && item.space_name !== item.venue_name ? item.space_name : null,
                item.city,
                distance,
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <View
                  key={item.space_id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 12,
                    borderBottomWidth: index === candidates.items.length - 1 ? 0 : 1,
                    borderBottomColor: palette.line,
                  }}
                >
                  {item.photo_url ? (
                    <Image
                      source={photoSource(item.photo_url, session?.accessToken ?? null)}
                      style={{
                        width: 72,
                        height: 72,
                        borderRadius: 12,
                        backgroundColor: palette.surface2,
                      }}
                      resizeMode="cover"
                      accessibilityRole="image"
                      accessibilityLabel={`Foto de ${item.venue_name}`}
                    />
                  ) : null}
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text
                        numberOfLines={1}
                        style={{
                          flex: 1,
                          fontSize: 14,
                          lineHeight: 19,
                          fontWeight: '800',
                          color: palette.ink,
                        }}
                      >
                        {item.venue_name}
                      </Text>
                      <Badge tone={item.is_public ? 'blue' : 'orange'}>
                        {item.is_public ? 'Pública' : 'Privada'}
                      </Badge>
                    </View>
                    {place ? <Txt variant="tiny">{place}</Txt> : null}
                    <Txt variant="tiny">{courtCandidateCostLabel(item)}</Txt>
                    {schedule ? <Txt variant="tiny">{schedule}</Txt> : null}
                  </View>
                  <Btn
                    small
                    block={false}
                    tone="primary"
                    busy={busy}
                    disabled={!!action}
                    onPress={() => setPendingChoice(item)}
                  >
                    Escolher
                  </Btn>
                </View>
              );
            })}
          </Card>
        )}
      </>
    );
  } else if (stage === 'court_pending') {
    content = (
      <>
        {chosenCourt ? (
          <CourtInfoCard
            court={chosenCourt}
            startsAt={detail.scheduled_start_at}
            endsAt={detail.scheduled_end_at}
            token={session?.accessToken}
          />
        ) : (
          <Card tone="flat" padding={14}>
            <Txt variant="sub">A quadra escolhida ainda não foi carregada.</Txt>
          </Card>
        )}
        <Txt variant="sub">O pagamento em grupo ainda não está disponível no app.</Txt>
      </>
    );
  } else if (stage === 'confirmed') {
    content = (
      <>
        {chosenCourt ? (
          <CourtInfoCard
            court={chosenCourt}
            startsAt={detail.scheduled_start_at}
            endsAt={detail.scheduled_end_at}
            token={session?.accessToken}
          />
        ) : (
          <Card tone="flat" padding={14}>
            <Txt variant="sub">A quadra escolhida ainda não foi carregada.</Txt>
          </Card>
        )}
        <Btn
          tone="primary"
          busy={action === 'match'}
          disabled={!!action}
          onPress={() => void openMatch()}
        >
          Ver partida
        </Btn>
      </>
    );
  } else if (stage === 'no_poll') {
    content = (
      <>
        <Txt variant="sub">
          {isOwner &&
          lobbyAcceptsInvites(detail.status) &&
          detail.participant_count < MIN_LOBBY_POLL_PARTICIPANTS
            ? 'Convide mais 1 pessoa para abrir a votação.'
            : lobbyCourtHint('no_poll', isOwner)}
        </Txt>
        {canOpen ? (
          <>
            <Btn
              tone="primary"
              busy={action === 'open'}
              disabled={!!action}
              onPress={() => void openPoll()}
            >
              Abrir votação
            </Btn>
            <Txt variant="tiny">10 min - vale para quem já está no lobby</Txt>
          </>
        ) : null}
      </>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      <View style={{ gap: 4 }}>
        <SectionTitle right={badge ? <Badge tone={badge.tone}>{badge.label}</Badge> : undefined}>
          Quadra do lobby
        </SectionTitle>
        <Txt variant="tiny">{contextLabel}</Txt>
      </View>
      {actionError ? (
        <Notice tone="orange" icon="alert">
          {actionError}
        </Notice>
      ) : null}
      {status === 'loading' ? (
        <LoadingState label="Carregando a quadra do lobby." variant="list" />
      ) : status === 'error' ? (
        <>
          <Notice tone="orange" icon="wifi-off">
            {error ?? 'Não foi possível carregar a quadra do lobby.'}
          </Notice>
          <Btn tone="ghost" onPress={() => setRetry((value) => value + 1)}>
            Tentar de novo
          </Btn>
        </>
      ) : (
        <Appear trigger={`${stage}:${poll?.id ?? ''}`} style={{ gap: 12 }}>
          {content}
        </Appear>
      )}
      <CourtChoiceSheet
        candidate={pendingChoice}
        busy={pendingChoice ? action === `court:${pendingChoice.space_id}` : false}
        token={session?.accessToken ?? null}
        onClose={() => setPendingChoice(null)}
        onConfirm={() => {
          const chosen = pendingChoice;
          if (!chosen) {
            return;
          }
          void selectCourt(chosen.space_id);
        }}
      />
    </View>
  );
}

/**
 * Rota `lobby-court`: usada apenas por deep link/notificação. Renderiza o
 * mesmo bloco `LobbyCourtBlock` dentro do lobby, sem duplicar a experiência.
 */
export function LobbyCourtScreen() {
  const nav = useNav();
  const { session } = useApp();
  const lobbyId = typeof nav.params.lobbyId === 'string' ? nav.params.lobbyId : '';
  const [detail, setDetail] = useState<ClosedLobbyDetail | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  const load = useCallback(
    async (quiet: boolean) => {
      if (!session || !lobbyId) {
        setStatus('error');
        setError('Lobby não informado.');
        return;
      }
      if (!quiet) {
        setStatus('loading');
      }
      try {
        const lobby = await api.closedLobbies.get(session.accessToken, lobbyId);
        setDetail(lobby);
        setError(null);
        setStatus('ready');
      } catch (caught) {
        setStatus('error');
        setError(errorCopy(caught));
      }
    },
    [lobbyId, session],
  );

  useEffect(() => {
    // Carga inicial; o estado é atualizado no callback da chamada.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(false);
  }, [load, retry]);

  useScreenFocus('lobby-court', () => {
    void load(true);
  });

  if (!session) {
    return (
      <Page brandHeader title="Lobby">
        <StateScreen
          icon="lock"
          title="Entre para ver a quadra do lobby"
          text="A votação e a escolha da quadra ficam com os participantes do lobby."
        />
      </Page>
    );
  }

  if (status === 'loading') {
    return (
      <Page brandHeader title="Lobby">
        <SkeletonSwap
          loading
          skeleton={<LoadingState label="Carregando o lobby." variant="list" />}
        >
          {null}
        </SkeletonSwap>
      </Page>
    );
  }

  if (status === 'error' || !detail) {
    return (
      <Page brandHeader title="Lobby">
        <StateScreen
          icon="wifi-off"
          title="Não foi possível abrir o lobby"
          text={error ?? 'Tente de novo em instantes.'}
          actions={
            <>
              <Btn tone="primary" onPress={() => setRetry((value) => value + 1)}>
                Tentar de novo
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

  if (!detail.viewer.is_owner && !detail.viewer.is_member) {
    return (
      <Page brandHeader title="Lobby">
        <StateScreen
          icon="lock"
          title="Você não participa deste lobby"
          text="A votação e a escolha da quadra ficam com os participantes."
          actions={
            <Btn tone="ghost" back>
              Voltar
            </Btn>
          }
        />
      </Page>
    );
  }

  return (
    <Page brandHeader title="Lobby">
      <LobbyCourtBlock lobbyId={detail.id} detail={detail} onLobbyChange={() => void load(true)} />
    </Page>
  );
}
