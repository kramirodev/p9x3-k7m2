import type { MatchParticipant, MatchSummary } from '../api/types';

/**
 * Regras puras de presença/check-in da partida (Q-187).
 *
 * O servidor é a autoridade: estado da partida, janela de check-in, prazo e
 * status dos participantes vêm de `MatchSummary`; aqui só derivamos o rótulo
 * real e se o CTA de check-in se aplica naquele instante.
 */

export type MatchPhase =
  'Agendada' | 'Check-in aberto' | 'Em andamento' | 'Resultado' | 'Encerrada';

export type MatchCheckInState = 'confirmed' | 'available' | 'not_open' | 'closed' | 'unavailable';

export type ParticipantPresence = 'presente' | 'pendente' | 'ausente';

type MatchTiming = Pick<
  MatchSummary,
  | 'state'
  | 'scheduled_start_at'
  | 'check_in_opens_at'
  | 'check_in_deadline'
  | 'substitution_deadline'
  | 'my_status'
>;

type CheckInWindow = Pick<
  MatchSummary,
  'state' | 'check_in_opens_at' | 'check_in_deadline' | 'substitution_deadline' | 'my_status'
>;

type PresenceParticipant = Pick<MatchParticipant, 'status' | 'checked_in_at' | 'is_substitute'>;

const TERMINAL_STATES = new Set(['FINALIZED', 'CANCELLED', 'EXPIRED', 'VOIDED']);

function parseTime(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Rótulo real da partida: Agendada, Check-in aberto, Em andamento, Resultado ou Encerrada. */
export function matchPhase(
  match:
    | Pick<MatchTiming, 'state' | 'scheduled_start_at' | 'check_in_opens_at' | 'check_in_deadline'>
    | null
    | undefined,
  now: number = Date.now(),
): MatchPhase {
  const state = (match?.state ?? '').toUpperCase();
  if (!match || TERMINAL_STATES.has(state)) {
    return 'Encerrada';
  }
  if (state === 'RESULT_PENDING' || state === 'DISPUTED') {
    return 'Resultado';
  }
  if (state === 'IN_PROGRESS') {
    return 'Em andamento';
  }
  if (state === 'PENDING_CONFIRMATION') {
    return 'Agendada';
  }
  if (state === 'READY') {
    const opens = parseTime(match.check_in_opens_at);
    const deadline = parseTime(match.check_in_deadline);
    const start = parseTime(match.scheduled_start_at);
    if (opens != null && now < opens) {
      return 'Agendada';
    }
    if (deadline != null && now <= deadline) {
      return 'Check-in aberto';
    }
    if (start != null && now >= start) {
      return 'Em andamento';
    }
    return 'Agendada';
  }
  return 'Em andamento';
}

/** Prazo efetivo do check-in: substituto usa `substitution_deadline`; demais, `check_in_deadline`. */
export function matchCheckInDeadline(
  match: Pick<MatchSummary, 'check_in_deadline' | 'substitution_deadline'>,
  isSubstitute = false,
): string {
  return isSubstitute ? match.substitution_deadline : match.check_in_deadline;
}

/** Presença já confirmada pelo servidor (status `checked_in` ou timestamp de check-in). */
export function isMatchPresenceConfirmed(
  match: Pick<MatchSummary, 'my_status'> | null | undefined,
  participant: Pick<MatchParticipant, 'status' | 'checked_in_at'> | null | undefined,
): boolean {
  return (
    match?.my_status === 'checked_in' ||
    participant?.status === 'checked_in' ||
    Boolean(participant?.checked_in_at)
  );
}

/**
 * Estado do check-in para a UI: `available` só quando a partida está pronta,
 * a participação foi confirmada e a janela do servidor está aberta.
 */
export function matchCheckInState(
  match: CheckInWindow | null | undefined,
  participant: PresenceParticipant | null | undefined,
  now: number = Date.now(),
): MatchCheckInState {
  if (!match) {
    return 'unavailable';
  }
  if (isMatchPresenceConfirmed(match, participant)) {
    return 'confirmed';
  }
  const state = match.state.toUpperCase();
  if (state === 'IN_PROGRESS' || TERMINAL_STATES.has(state)) {
    return 'closed';
  }
  if (state !== 'READY') {
    return 'unavailable';
  }
  const isSubstitute = participant?.is_substitute === true;
  const opens = parseTime(match.check_in_opens_at);
  const deadline = parseTime(matchCheckInDeadline(match, isSubstitute));
  if (!isSubstitute && opens != null && now < opens) {
    return 'not_open';
  }
  if (deadline != null && now > deadline) {
    return 'closed';
  }
  const participationStatus = participant?.status ?? match.my_status;
  if (participationStatus !== 'confirmed') {
    return 'unavailable';
  }
  return 'available';
}

/** Status de presença do participante para a linha do elenco. */
export function participantPresence(
  participant: Pick<MatchParticipant, 'status' | 'checked_in_at'> | null | undefined,
): ParticipantPresence {
  if (!participant) {
    return 'ausente';
  }
  if (participant.status === 'checked_in' || participant.checked_in_at) {
    return 'presente';
  }
  if (participant.status === 'no_show' || participant.status === 'declined') {
    return 'ausente';
  }
  return 'pendente';
}

export function participantPresenceLabel(value: ParticipantPresence): string {
  if (value === 'presente') {
    return 'Presente';
  }
  return value === 'ausente' ? 'Ausente' : 'Pendente';
}
