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
 * Fonte de contagem de uma partida. O servidor pode mandar `participant_count`
 * e `confirmed_count` (não-substitutos) mesmo sem a lista de participantes;
 * quando só a lista vem, ela é a fonte.
 */
export type MatchCountSource = {
  participants?:
    | readonly {
        is_substitute?: boolean;
        confirmed_at?: string | null;
        checked_in_at?: string | null;
      }[]
    | null;
  participant_count?: number | null;
  confirmed_count?: number | null;
};

export type MatchCounts = {
  /** Total de participantes não-substitutos; `null` quando ausente. */
  total: number | null;
  /** Confirmados (presença/check-in), sem substitutos; `null` quando ausente. */
  confirmed: number | null;
};

function countOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;
}

/** Contagens reais da partida, sem nunca inventar zero quando o dado falta. */
export function matchCounts(match: MatchCountSource | null | undefined): MatchCounts {
  const total = countOrNull(match?.participant_count);
  const confirmed = countOrNull(match?.confirmed_count);
  const roster = Array.isArray(match?.participants)
    ? match.participants.filter((item) => !item?.is_substitute)
    : null;
  if (!roster) {
    return { total, confirmed };
  }
  return {
    total: total ?? roster.length,
    confirmed:
      confirmed ??
      roster.filter((item) => Boolean(item?.confirmed_at || item?.checked_in_at)).length,
  };
}

/**
 * Contagem de jogadores do card. Usa `participant_count` quando presente e cai
 * para a lista de participantes; sem nenhum dos dois vira `—`, nunca `0`.
 */
export function matchParticipantCountLabel(match: MatchCountSource | null | undefined): string {
  const { total } = matchCounts(match);
  if (total == null) {
    return '—';
  }
  return total === 1 ? '1 jogador' : `${total} jogadores`;
}

/** "X / Y confirmados"; `null` quando falta total ou confirmados. */
export function matchConfirmedCountLabel(
  match: MatchCountSource | null | undefined,
): string | null {
  const { total, confirmed } = matchCounts(match);
  if (total == null || confirmed == null) {
    return null;
  }
  return `${confirmed} / ${total} confirmados`;
}
