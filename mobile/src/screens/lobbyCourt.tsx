import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { api, ApiError } from '../api/client';
import type {
  ClosedLobbyCourt,
  ClosedLobbyCourtList,
  ClosedLobbyDetail,
  ClosedLobbyPoll,
  ClosedLobbyPollOption,
  ClosedLobbyPollWhoDecides,
} from '../api/types';
import { useApp } from '../state/app';
import { useNav, useTheme } from '../state/context';
import {
  canOpenLobbyPoll,
  chosenCourtFromLobbyCourt,
  courtCandidateCostLabel,
  courtCandidateDistanceLabel,
  LOBBY_COURT_SYNC_MS,
  lobbyCourtHint,
  lobbyCourtPerSeatLabel,
  lobbyCourtStage,
  MIN_LOBBY_POLL_PARTICIPANTS,
  myPollVote,
  pollCategoryVotes,
  pollOptionCostLabel,
  pollOptionLabel,
  pollOutcomeDetail,
  pollOutcomeTitle,
  pollStatusLabel,
  pollWhoDecidesVotes,
} from '../state/lobbyCourt';
import { lobbyErrorCopy } from '../state/lobbies';
import { useActiveInterval } from '../state/useActiveInterval';
import { useScreenFocus } from '../state/useScreenFocus';
import { CourtInfoCard } from '../ui/CourtInfoCard';
import { shortDateTime } from '../ui/datetime';
import { SectionTitle } from '../ui/editorial';
import { Appear } from '../ui/Appear';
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

function nowMs(): number {
  return Date.now();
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
  votes,
  disabled,
  onPress,
}: {
  option: ClosedLobbyPollOption;
  selected: boolean;
  votes: number;
  disabled: boolean;
  onPress: () => void;
}) {
  const { palette } = useTheme();
  const canSelect = option.is_eligible && !disabled;
  return (
    <Pressable
      disabled={!canSelect}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled: !canSelect }}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        backgroundColor: selected ? palette.surface3 : 'transparent',
        opacity: option.is_eligible ? (pressed ? 0.86 : 1) : 0.55,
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
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        {!option.is_eligible ? (
          <Txt variant="tiny" color="red">
            Saldo insuficiente
          </Txt>
        ) : null}
        {votes > 0 ? (
          <Txt variant="tiny">{`${votes} ${votes === 1 ? 'voto' : 'votos'}`}</Txt>
        ) : null}
      </View>
    </Pressable>
  );
}

/**
 * Votação de categoria e escolha da quadra do lobby fechado (Q-162).
 *
 * Toda decisão (cédula, elegibilidade, quórum, apuração, candidatos, escolha,
 * reserva e partida) vem do servidor; a tela só envia intenção e relê o estado.
 * Pagamento/rateio continuam fora desta tela: quando a categoria privada cria
 * a reserva pendente, o lobby para em "aguardando rateio" sem ação de cobrança.
 */
export function LobbyCourtScreen() {
  const nav = useNav();
  const { palette } = useTheme();
  const { session, loadMatches } = useApp();
  const lobbyId = typeof nav.params.lobbyId === 'string' ? nav.params.lobbyId : '';

  const [detail, setDetail] = useState<ClosedLobbyDetail | null>(null);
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
  const sequence = useRef(0);
  const loadedRef = useRef(false);
  const lastSyncRef = useRef(0);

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
        const lobby = await api.closedLobbies.get(session.accessToken, lobbyId);
        if (seq !== sequence.current) {
          return;
        }
        const member = lobby.viewer.is_owner || lobby.viewer.is_member;
        let nextPoll: ClosedLobbyPoll | null = null;
        let nextCourt: ClosedLobbyCourt | null = null;
        if (member) {
          const [pollResult, courtResult] = await Promise.all([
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
          nextPoll = pollResult;
          nextCourt = courtResult;
        }
        setDetail(lobby);
        setPoll(nextPoll);
        setCourt(nextCourt);
        setError(null);
        setStatus('ready');
        loadedRef.current = true;
        lastSyncRef.current = nowMs();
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

  useScreenFocus('lobby-court', () => {
    void load(true);
  });

  const syncRemote = useCallback(async () => {
    if (!session || !lobbyId || !loadedRef.current) {
      return;
    }
    if (nowMs() - lastSyncRef.current < LOBBY_COURT_SYNC_MS / 2) {
      return;
    }
    try {
      const lobby = await api.closedLobbies.get(session.accessToken, lobbyId);
      if (!lobby.viewer.is_owner && !lobby.viewer.is_member) {
        return;
      }
      const [nextPoll, nextCourt] = await Promise.all([
        api.closedLobbies.poll(session.accessToken, lobbyId).catch((caught) => {
          if (caught instanceof ApiError && caught.code === 'poll_not_found') {
            return null;
          }
          throw caught;
        }),
        api.closedLobbies.court(session.accessToken, lobbyId),
      ]);
      setDetail(lobby);
      setPoll(nextPoll);
      setCourt(nextCourt);
      lastSyncRef.current = nowMs();
    } catch {
      // Releitura silenciosa: mantém a última leitura do servidor na tela.
    }
  }, [lobbyId, session]);

  useActiveInterval(
    () => {
      void syncRemote();
    },
    LOBBY_COURT_SYNC_MS,
    status === 'ready' && !!session,
  );

  const stage =
    detail && (detail.viewer.is_owner || detail.viewer.is_member)
      ? lobbyCourtStage({ lobbyStatus: detail.status, poll, court })
      : null;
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
    const options = poll.options.filter((option) => option.is_eligible);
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
      const [lobby, nextPoll] = await Promise.all([
        api.closedLobbies.get(session.accessToken, lobbyId),
        api.closedLobbies.poll(session.accessToken, lobbyId).catch((caught) => {
          if (caught instanceof ApiError && caught.code === 'poll_not_found') {
            return null;
          }
          throw caught;
        }),
      ]);
      setDetail(lobby);
      setPoll(nextPoll);
      if (result.status === 'CONFIRMED') {
        const matches = await loadMatches({ force: true }).catch(() => []);
        const match = matches.find((item) => item.closed_lobby_id === lobbyId);
        setMatchId(match?.id ?? null);
        nav.toast('Quadra confirmada.');
      } else {
        nav.toast('Quadra reservada.');
      }
      lastSyncRef.current = nowMs();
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

  if (!session) {
    return (
      <Page brandHeader title="Quadra do lobby">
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
      <Page brandHeader title="Quadra do lobby">
        <SkeletonSwap
          loading
          skeleton={<LoadingState label="Carregando a votação da quadra." variant="list" />}
        >
          {null}
        </SkeletonSwap>
      </Page>
    );
  }

  if (status === 'error' || !detail) {
    return (
      <Page brandHeader title="Quadra do lobby">
        <StateScreen
          icon="wifi-off"
          title="Não foi possível abrir a quadra do lobby"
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
      <Page brandHeader title="Quadra do lobby">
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

  if (stage === 'cancelled') {
    return (
      <Page brandHeader title="Quadra do lobby">
        <StateScreen
          icon="lock"
          title="Lobby cancelado"
          text="A votação e a escolha da quadra não continuam neste lobby."
          actions={
            <Btn tone="ghost" back>
              Voltar
            </Btn>
          }
        />
      </Page>
    );
  }

  const isOwner = detail.viewer.is_owner;
  const canVote = !!poll?.viewer.can_vote;
  const ownVote = poll ? myPollVote(poll, session.userId) : null;
  const eligibleOptions = poll?.options.filter((option) => option.is_eligible) ?? [];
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
  const categoryVotes = poll ? pollCategoryVotes(poll) : {};
  const whoVotes = poll ? pollWhoDecidesVotes(poll) : { SYSTEM: 0, USERS: 0 };
  const canOpen =
    isOwner &&
    canOpenLobbyPoll({
      isOwner,
      lobbyStatus: detail.status,
      participantCount: detail.participant_count,
      poll,
    });
  const winnerLabel = poll?.result?.category ? pollOptionLabel(poll, poll.result.category) : null;
  const chosenCourt = chosenCourtFromLobbyCourt(court);
  const perSeatLabel = lobbyCourtPerSeatLabel(court);
  const candidates =
    needsCandidates && courtsKey && candidatesState?.key === courtsKey
      ? candidatesState.data
      : null;
  const candidatesError =
    needsCandidates && courtsKey && candidatesState?.key === courtsKey
      ? candidatesState.error
      : null;
  const candidatesLoading = needsCandidates && !candidates && !candidatesError;

  let content: ReactNode;
  if (stage === 'poll_open' && poll) {
    content = (
      <>
        <View style={{ gap: 6 }}>
          <SectionTitle right={<Badge tone="lime">{pollStatusLabel(poll.status)}</Badge>}>
            Votação de categoria
          </SectionTitle>
          <Txt variant="tiny">
            {`Encerra ${shortDateTime(poll.closes_at)} · ${
              poll.quorum.quorum_met
                ? 'quórum atingido'
                : `${poll.quorum.category_votes} de ${poll.quorum.category_quorum} votos para decidir`
            }`}
          </Txt>
        </View>

        {canVote ? (
          <>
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
                    votes={categoryVotes[option.code] ?? 0}
                    disabled={!!action}
                    onPress={() => {
                      setSelectedCategory(option.code);
                      setActionError(null);
                    }}
                  />
                </View>
              ))}
            </Card>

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
            <Txt variant="tiny">
              {`Votos para quem decide — Sistema: ${whoVotes.SYSTEM} · Participantes: ${whoVotes.USERS}`}
            </Txt>

            <Btn
              tone="primary"
              busy={action === 'vote'}
              disabled={!effectiveCategory || !effectiveWho || !voteChanged || !!action}
              onPress={vote}
            >
              {ownVote ? (voteChanged ? 'Alterar voto' : 'Voto registrado') : 'Confirmar voto'}
            </Btn>
            <Txt variant="tiny">Você pode alterar o voto enquanto a votação estiver aberta.</Txt>
          </>
        ) : (
          <Notice tone="blue" icon="info">
            Quem entrou depois da abertura não vota nesta rodada.
          </Notice>
        )}
      </>
    );
  } else if (stage === 'poll_closed' && poll) {
    content = (
      <>
        <View style={{ gap: 6 }}>
          <SectionTitle right={<Badge tone="orange">{pollStatusLabel(poll.status)}</Badge>}>
            Votação de categoria
          </SectionTitle>
          <Txt variant="sub">
            {`A janela terminou em ${shortDateTime(poll.closes_at)}. Apure para saber a categoria vencedora e quem escolhe a quadra.`}
          </Txt>
        </View>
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
          <>
            <Btn
              tone="primary"
              busy={action === 'open'}
              disabled={!!action}
              onPress={() => void openPoll()}
            >
              Abrir nova votação
            </Btn>
            <Txt variant="tiny">A nova votação fica aberta por 10 min.</Txt>
          </>
        ) : (
          <Txt variant="sub">
            {isOwner
              ? 'Não é possível abrir outra votação neste estado do lobby.'
              : 'Aguarde o dono abrir uma nova votação.'}
          </Txt>
        )}
      </>
    );
  } else if (stage === 'choose_system' && poll) {
    content = (
      <>
        <PollOutcome poll={poll} />
        <Txt variant="sub">
          {isOwner
            ? 'O sistema escolhe a melhor quadra disponível nesta categoria e reserva para o horário do lobby.'
            : 'Aguardando o dono confirmar a quadra escolhida pelo sistema.'}
        </Txt>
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
  } else if (stage === 'choose_users' && poll) {
    content = (
      <>
        <PollOutcome poll={poll} />
        <View style={{ gap: 8 }}>
          <SectionTitle
            right={
              candidates ? (
                <Badge>{`${candidates.total} ${candidates.total === 1 ? 'opção' : 'opções'}`}</Badge>
              ) : undefined
            }
          >
            Quadras disponíveis
          </SectionTitle>
          <Txt variant="sub">
            {`Escolha uma quadra da categoria ${winnerLabel ?? 'vencedora'} para o horário do lobby.`}
          </Txt>
        </View>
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
              const busy = action === `court:${item.space_id}`;
              const place = [item.space_name, item.city, distance].filter(Boolean).join(' · ');
              return (
                <View
                  key={item.space_id}
                  style={{
                    gap: 8,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    borderBottomWidth: index === candidates.items.length - 1 ? 0 : 1,
                    borderBottomColor: palette.line,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text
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
                  <Txt variant="tiny">{place}</Txt>
                  <Txt variant="tiny">{courtCandidateCostLabel(item)}</Txt>
                  <Btn
                    small
                    tone="primary"
                    busy={busy}
                    disabled={!!action}
                    onPress={() => void selectCourt(item.space_id)}
                  >
                    Escolher quadra
                  </Btn>
                </View>
              );
            })}
          </Card>
        )}
      </>
    );
  } else if (stage === 'court_pending' || stage === 'confirmed') {
    content = (
      <>
        {chosenCourt ? (
          <CourtInfoCard
            court={chosenCourt}
            startsAt={detail.scheduled_start_at}
            endsAt={detail.scheduled_end_at}
            token={session.accessToken}
          />
        ) : (
          <Card tone="flat" padding={14}>
            <Txt variant="sub">A quadra escolhida ainda não foi carregada.</Txt>
          </Card>
        )}
        {perSeatLabel ? <Txt variant="tiny">{perSeatLabel}</Txt> : null}
        <Txt variant="tiny">{lobbyCourtHint(stage, isOwner)}</Txt>
        {stage === 'confirmed' ? (
          <Btn
            tone="primary"
            busy={action === 'match'}
            disabled={!!action}
            onPress={() => void openMatch()}
          >
            Ver partida
          </Btn>
        ) : null}
      </>
    );
  } else if (stage === 'no_poll') {
    content = (
      <>
        <View style={{ gap: 6 }}>
          <SectionTitle>Votação de categoria</SectionTitle>
          <Txt variant="sub">
            {isOwner && detail.participant_count < MIN_LOBBY_POLL_PARTICIPANTS
              ? 'Convide pelo menos mais 1 participante para abrir a votação.'
              : lobbyCourtHint('no_poll', isOwner)}
          </Txt>
        </View>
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
            <Txt variant="tiny">
              A votação fica aberta por 10 min e vale para quem já está no lobby.
            </Txt>
          </>
        ) : null}
      </>
    );
  } else {
    content = (
      <>
        <View style={{ gap: 6 }}>
          <SectionTitle>Quadra do lobby</SectionTitle>
          <Txt variant="sub">{lobbyCourtHint(stage ?? 'no_poll', isOwner)}</Txt>
        </View>
      </>
    );
  }

  return (
    <Page brandHeader title="Quadra do lobby">
      <SkeletonSwap
        loading={false}
        skeleton={<LoadingState label="Carregando a votação da quadra." variant="list" />}
      >
        {actionError ? (
          <Notice tone="orange" icon="alert">
            {actionError}
          </Notice>
        ) : null}

        <Txt variant="tiny">
          {`${detail.sport.name} · ${detail.format.name} · ${shortDateTime(detail.scheduled_start_at)}`}
        </Txt>

        <Appear trigger={`${stage}:${poll?.id ?? ''}`} style={{ gap: 16 }}>
          {content}
        </Appear>
      </SkeletonSwap>
    </Page>
  );
}
