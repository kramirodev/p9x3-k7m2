import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { api, ApiError } from '../api/client';
import type { MatchSummary } from '../api/types';
import { useApp } from '../state/app';
import { useNav, useTheme } from '../state/context';
import { profileTagLabel } from '../state/profileState';
import {
  HONOR_MAX,
  clearHonorRecord,
  honorRecordFor,
  honorRecordFromServer,
  honorSkipConfirmed,
  honorSubmissionConfirmed,
  honorWindowStatus,
  saveHonorRecord,
  toggleHonorSelection,
  type HonorRecord,
} from '../state/honor';
import { PlayerAvatar } from '../ui/PlayerAvatar';
import { identityFromSeed } from '../ui/identity';
import {
  Badge,
  Btn,
  Card,
  EmptyState,
  LoadingState,
  Notice,
  Page,
  Row,
  TextBtn,
  Txt,
} from '../ui/kit';
import { Text } from '../ui/text';
import { SkeletonSwap } from '../ui/SkeletonTransition';
import { displayFamily } from '../ui/theme';

type SubmitState = 'idle' | 'sending' | 'sent' | 'unavailable' | 'error';

/**
 * Honra pós-partida (ADR 0084). A janela é 48h depois do encerramento; o
 * servidor é a autoridade: o estado é recarregado de `/matches/{id}/honors` e
 * a tela só confirma envio/pulo depois da resposta e da releitura do servidor.
 */
export function HonorScreen() {
  const nav = useNav();
  const { palette } = useTheme();
  const { session, matches, profile } = useApp();
  const matchId = typeof nav.params.matchId === 'string' ? nav.params.matchId : null;
  const stored = matchId ? matches.find((item) => item.id === matchId) : undefined;
  const [match, setMatch] = useState<MatchSummary | null>(stored ?? null);
  const [loading, setLoading] = useState(!stored && !!matchId && !!session);
  const initialRecord = honorRecordFor(matchId);
  const [selected, setSelected] = useState<string[]>(() => initialRecord?.playerIds ?? []);
  const [record, setRecord] = useState<HonorRecord | null>(() => initialRecord);
  const [stateLoading, setStateLoading] = useState(!!matchId && !!session);
  const [submitState, setSubmitState] = useState<SubmitState>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (match || !matchId || !session) {
      return;
    }
    let active = true;
    api.matches
      .get(session.accessToken, matchId)
      .then((value) => {
        if (active) {
          setMatch(value);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [match, matchId, session]);

  useEffect(() => {
    if (!matchId || !session) {
      return;
    }
    let active = true;
    api.matches
      .honorState(session.accessToken, matchId)
      .then((state) => {
        if (!active) {
          return;
        }
        const next = honorRecordFromServer(state);
        if (next) {
          saveHonorRecord(matchId, next.playerIds, next.status);
          setRecord(next);
          setSelected(next.playerIds);
        } else {
          clearHonorRecord(matchId);
          setRecord(null);
          setSelected([]);
        }
      })
      .catch(() => {
        if (active) {
          setError('Não foi possível consultar suas honras no servidor.');
        }
      })
      .finally(() => {
        if (active) {
          setStateLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [matchId, session]);

  const status = honorWindowStatus(match);
  const myTeam =
    match?.participants?.find((item) => item.user_id === (profile?.user_id ?? session?.userId))
      ?.team ?? null;
  const participants = useMemo(() => {
    const list = [...(match?.participants ?? [])];
    const order = (team: number) => (myTeam != null && team === myTeam ? 0 : 1);
    return list.sort((left, right) => order(left.team) - order(right.team));
  }, [match?.participants, myTeam]);
  const busy = submitState === 'sending';
  const readOnly = submitState === 'sent' || record?.status === 'sent';
  const skipped = record?.status === 'skipped';
  const selectedNames = selected
    .map((id) => participants.find((item) => item.user_id === id)?.display_name)
    .filter((name): name is string => !!name);
  const atLimit = selected.length >= HONOR_MAX;

  const handleError = (cause: unknown) => {
    const code = cause instanceof ApiError ? cause.code : '';
    const missing =
      (cause instanceof ApiError && (cause.status === 404 || cause.status === 405)) ||
      code === 'not_found' ||
      code === 'honors_unavailable';
    if (missing) {
      setSubmitState('unavailable');
      return;
    }
    if (code === 'honor_already_submitted') {
      setError('Sua honra desta partida já foi registrada. Recarregue para ver o estado.');
    } else if (code === 'honor_window_closed') {
      setError('A janela de 48 horas para honrar esta partida já encerrou.');
    } else if (code === 'network_unavailable' || code === 'request_timeout') {
      setError('Sem conexão. Tente de novo quando voltar.');
    } else {
      setError('Não foi possível confirmar as honras agora.');
    }
    setSubmitState('error');
  };

  const syncServerState = async (expectedIds: readonly string[]): Promise<boolean> => {
    if (!matchId || !session) {
      return false;
    }
    const serverState = await api.matches.honorState(session.accessToken, matchId);
    if (!honorSubmissionConfirmed(serverState, expectedIds)) {
      return false;
    }
    const next = honorRecordFromServer(serverState);
    if (next) {
      saveHonorRecord(matchId, next.playerIds, next.status);
      setRecord(next);
      setSelected(next.playerIds);
    }
    return true;
  };

  const skip = async () => {
    if (!matchId || busy) {
      return;
    }
    if (!session) {
      nav.toast('Entre na sua conta para pular a honra.');
      return;
    }
    setSubmitState('sending');
    setError(null);
    try {
      const response = await api.matches.honor(session.accessToken, matchId, []);
      const serverState = honorSkipConfirmed(response)
        ? await api.matches.honorState(session.accessToken, matchId)
        : null;
      if (!serverState || !honorSkipConfirmed(serverState)) {
        setError('O servidor não confirmou o pulo desta honra. Tente novamente.');
        setSubmitState('error');
        return;
      }
      const next = honorRecordFromServer(serverState);
      if (next) {
        saveHonorRecord(matchId, next.playerIds, next.status);
        setRecord(next);
        setSelected([]);
      }
      setSubmitState('idle');
    } catch (cause) {
      handleError(cause);
    }
  };

  const submit = async () => {
    if (!matchId || readOnly || busy) {
      return;
    }
    if (selected.length === 0) {
      await skip();
      return;
    }
    if (!session) {
      nav.toast('Entre na sua conta para enviar honras.');
      return;
    }
    setSubmitState('sending');
    setError(null);
    try {
      const response = await api.matches.honor(session.accessToken, matchId, selected);
      if (!honorSubmissionConfirmed(response, selected)) {
        setError('O servidor não registrou as honras escolhidas. Nenhuma honra foi confirmada.');
        setSubmitState('error');
        return;
      }
      if (!(await syncServerState(selected))) {
        setError('Não foi possível confirmar as honras no servidor. Tente novamente.');
        setSubmitState('error');
        return;
      }
      setSubmitState('sent');
    } catch (cause) {
      handleError(cause);
    }
  };

  if (loading || stateLoading) {
    return (
      <Page brandHeader title="Honrar jogadores">
        <SkeletonSwap loading skeleton={<LoadingState label="Abrindo a partida." variant="list" />}>
          {null}
        </SkeletonSwap>
      </Page>
    );
  }

  if (!match) {
    return (
      <Page brandHeader title="Honrar jogadores">
        <EmptyState
          title="Partida indisponível"
          text="Não foi possível abrir os participantes desta partida."
          actions={
            <Btn tone="ghost" onPress={() => nav.back()}>
              Voltar
            </Btn>
          }
        />
      </Page>
    );
  }

  if (status === 'expired' || status === 'unavailable') {
    return (
      <Page brandHeader title="Honrar jogadores">
        <Card tone="flat" padding={18}>
          <Text
            style={{
              fontFamily: displayFamily,
              fontSize: 30,
              lineHeight: 32,
              color: palette.ink,
              textTransform: 'uppercase',
            }}
          >
            {status === 'expired' ? 'Prazo encerrado' : 'Honra indisponível'}
          </Text>
          <Txt variant="tiny" style={{ marginTop: 6 }}>
            {status === 'expired'
              ? 'A janela de 48 horas para honrar esta partida terminou.'
              : 'Esta partida ainda não foi encerrada ou não está disponível para honra.'}
          </Txt>
        </Card>
        <Btn tone="ghost" onPress={() => nav.back()}>
          Voltar
        </Btn>
      </Page>
    );
  }

  return (
    <Page
      brandHeader
      title="Honrar jogadores"
      rightNode={
        <Text
          style={{
            fontFamily: displayFamily,
            fontSize: 24,
            lineHeight: 26,
            color: palette.ink,
            fontVariant: ['tabular-nums'],
          }}
        >
          {`${selected.length}/${HONOR_MAX}`}
        </Text>
      }
      footer={
        readOnly || skipped ? (
          <Btn tone="ghost" onPress={() => nav.back()}>
            Voltar
          </Btn>
        ) : (
          <View style={{ gap: 8 }}>
            <Btn tone="primary" onPress={() => void submit()} disabled={submitState === 'sending'}>
              {submitState === 'sending' ? 'Enviando…' : 'Honrar'}
            </Btn>
            <TextBtn muted onPress={() => void skip()}>
              Pular
            </TextBtn>
          </View>
        )
      }
    >
      <SkeletonSwap
        loading={false}
        skeleton={<LoadingState label="Abrindo a partida." variant="list" />}
      >
        <View style={{ gap: 4 }}>
          <Text
            style={{
              fontFamily: displayFamily,
              fontSize: 40,
              lineHeight: 38,
              letterSpacing: -0.6,
              textTransform: 'uppercase',
              color: palette.ink,
            }}
          >
            Honre quem jogou bem
          </Text>
          <Text style={{ fontSize: 14, lineHeight: 20, color: palette.muted }}>
            Escolha até 2 jogadores. Pode honrar colegas e adversários.
          </Text>
        </View>

        {readOnly ? (
          <Notice tone="lime" icon="check">
            Honras enviadas. Você pode fechar esta tela; a lista fica somente leitura.
            {selectedNames.length ? ` ${selectedNames.join(' · ')}.` : ''}
          </Notice>
        ) : null}
        {skipped ? (
          <Notice tone="blue" icon="info">
            Você pulou a honra desta partida. Nada foi enviado.
          </Notice>
        ) : null}
        {submitState === 'unavailable' ? (
          <Notice tone="orange" icon="clock">
            Honras em breve. Nenhuma honra foi registrada.
          </Notice>
        ) : null}
        {error ? (
          <Notice tone="orange" icon="alert">
            {error}
          </Notice>
        ) : null}

        <Row between gap={8}>
          <Txt variant="label">Participantes</Txt>
          <Badge>{`${selected.length} de ${HONOR_MAX}`}</Badge>
        </Row>

        <View style={{ gap: 8 }}>
          {participants.length === 0 ? (
            <Card tone="flat" padding={14}>
              <Txt variant="tiny">Os participantes aparecem quando a partida carregar.</Txt>
            </Card>
          ) : null}
          {participants.map((player) => {
            const isSelf =
              player.user_id === (profile?.user_id ?? session?.userId) ||
              player.user_id === session?.userId;
            const isSelected = selected.includes(player.user_id);
            const disabled =
              readOnly || isSelf || (!isSelected && atLimit) || submitState === 'sending';
            const teamLabel =
              myTeam == null ? 'Participante' : player.team === myTeam ? 'Seu time' : 'Adversário';
            const tag = profileTagLabel(player.tag);
            return (
              <Pressable
                key={player.user_id}
                onPress={() =>
                  setSelected((current) =>
                    toggleHonorSelection(
                      current,
                      player.user_id,
                      profile?.user_id ?? session?.userId,
                    ),
                  )
                }
                disabled={disabled}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isSelected, disabled }}
                accessibilityLabel={`${player.display_name ?? 'Jogador'}${isSelf ? ', você' : ''}, ${teamLabel}${isSelected ? ', selecionado' : ''}`}
                style={({ pressed }) => ({
                  borderRadius: 16,
                  borderWidth: isSelected ? 2 : 1,
                  borderColor: isSelected ? palette.ink : palette.line,
                  backgroundColor: palette.surface,
                  padding: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  opacity: disabled && !isSelected ? 0.5 : pressed ? 0.9 : 1,
                })}
              >
                <PlayerAvatar
                  size={40}
                  avatarUrl={player.avatar_url}
                  identity={identityFromSeed(player.user_id)}
                />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 14.5,
                      lineHeight: 19,
                      fontWeight: '800',
                      color: palette.ink,
                    }}
                  >
                    {player.display_name ?? 'Jogador'}
                    {isSelf ? ' (Você)' : ''}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{ fontSize: 12, lineHeight: 16, color: palette.muted }}
                  >
                    {tag} · {teamLabel}
                    {player.level ? ` · ${player.level}` : ''}
                  </Text>
                </View>
                <View
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 12,
                    borderWidth: 2,
                    borderColor: isSelected ? palette.ink : palette.lineStrong,
                    backgroundColor: isSelected ? palette.ink : 'transparent',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {isSelected ? (
                    <Text style={{ color: palette.onInk, fontSize: 13, fontWeight: '900' }}>✓</Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        <Txt variant="tiny">
          Um único tipo de honra, sem contagem pública, sem MMR e sem honra negativa.
        </Txt>
      </SkeletonSwap>
    </Page>
  );
}
