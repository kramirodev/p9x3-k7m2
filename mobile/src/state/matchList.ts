import type { MatchSummary } from '../api/types';

/**
 * Abas da tela Partidas. Cada partida pertence a exatamente uma delas:
 *
 * - `Histórico`: estados terminais (encerrada, cancelada, expirada, anulada).
 *   O estado manda mais que o horário: uma partida cancelada com horário
 *   futuro não vira "Próxima".
 * - `Em andamento`: partidas ativas que pedem ação/atenção agora. Inclui
 *   `PENDING_CONFIRMATION` (aguardando o jogador confirmar presença),
 *   `IN_PROGRESS` (em quadra), `RESULT_PENDING` e `DISPUTED` (falta relatar ou
 *   contestar o resultado), além de `READY` cujo horário já venceu e ainda
 *   não virou `IN_PROGRESS` no servidor.
 * - `Próximas`: partidas já confirmadas (`READY`) com início futuro.
 *
 * O estado vem do servidor (`Match.state`); o horário só separa `READY`
 * futuro de `READY` vencido. Estados desconhecidos ficam em `Em andamento`
 * para nunca sumirem da tela.
 */
export type MatchTab = 'Próximas' | 'Em andamento' | 'Histórico';

export type MatchSchedule = Pick<MatchSummary, 'state' | 'scheduled_start_at'>;

export const MATCH_TABS: readonly MatchTab[] = ['Próximas', 'Em andamento', 'Histórico'];

const HISTORY_STATES = new Set(['FINALIZED', 'CANCELLED', 'EXPIRED', 'VOIDED']);
const ACTIVE_STATES = new Set([
  'PENDING_CONFIRMATION',
  'IN_PROGRESS',
  'RESULT_PENDING',
  'DISPUTED',
]);

export function matchTabFor(match: MatchSchedule, now: number): MatchTab {
  const state = (match.state ?? '').toUpperCase();
  if (HISTORY_STATES.has(state)) {
    return 'Histórico';
  }
  if (ACTIVE_STATES.has(state)) {
    return 'Em andamento';
  }
  if (state === 'READY') {
    const start = new Date(match.scheduled_start_at).getTime();
    return Number.isFinite(start) && start > now ? 'Próximas' : 'Em andamento';
  }
  return 'Em andamento';
}

/** Filtra as partidas de uma única aba, sem nunca duplicar uma partida. */
export function matchesForTab<T extends MatchSchedule>(
  matches: readonly T[],
  tab: MatchTab,
  now: number,
): T[] {
  return matches.filter((match) => matchTabFor(match, now) === tab);
}

/**
 * Contagem de jogadores do card. A listagem (`GET /matches`) devolve
 * `participants: null`; ausência vira `—`, nunca um `0` inventado.
 */
export function matchParticipantCountLabel(
  participants: readonly unknown[] | null | undefined,
): string {
  if (!Array.isArray(participants)) {
    return '—';
  }
  return participants.length === 1 ? '1 jogador' : `${participants.length} jogadores`;
}
