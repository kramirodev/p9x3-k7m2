import type { ResultView } from '../api/types';

/** Regras puras da jornada de resultado (relato, 2ª rodada, disputa e capitão). */

export type ResultOutcome = 'TEAM_1' | 'DRAW' | 'TEAM_2';

export const RESULT_OUTCOMES: readonly ResultOutcome[] = ['TEAM_1', 'DRAW', 'TEAM_2'];

export type ResultVoteRoute = 'report-result' | 'result-second-round';

/** Ordem das opções exibidas: Time A (0), Empate (1), Time B (2). */
export function resultOutcomeAt(index: number): ResultOutcome {
  if (index === 1) {
    return 'DRAW';
  }
  return index === 2 ? 'TEAM_2' : 'TEAM_1';
}

/** Índice da opção correspondente ao voto do servidor; `0` quando ausente. */
export function resultOutcomeIndex(outcome: string | null | undefined): number {
  if (outcome === 'DRAW') {
    return 1;
  }
  if (outcome === 'TEAM_2') {
    return 2;
  }
  return 0;
}

export function isResultOutcome(value: string | null | undefined): value is ResultOutcome {
  return value === 'TEAM_1' || value === 'TEAM_2' || value === 'DRAW';
}

/**
 * Tela de voto correta conforme o estado canônico do servidor: rodada 1 aberta
 * vai para o relato; rodada 2 aberta vai para a segunda votação (que aceita
 * correção enquanto estiver aberta).
 */
export function resultVoteRoute(result: ResultView | null | undefined): ResultVoteRoute | null {
  if (!result?.can_vote || result.round_status !== 'OPEN') {
    return null;
  }
  if (result.round === 2) {
    return 'result-second-round';
  }
  if (result.round === 1) {
    return 'report-result';
  }
  return null;
}

/** Contestar/evidenciar só se aplica quando existe disputa aberta em revisão. */
export function canContestResult(result: ResultView | null | undefined): boolean {
  return Boolean(
    result?.dispute_id && result.state !== 'FINALIZED' && (result.review?.pending ?? true),
  );
}

/**
 * A confirmação do capitão só é enviada quando o servidor aponta que ela
 * ainda falta para a rodada atual e o voto acabou de ser aceito nessa rodada.
 */
export function shouldConfirmCaptain(
  result: ResultView | null | undefined,
  round: number,
): boolean {
  return Boolean(
    result &&
    result.is_captain &&
    result.can_confirm &&
    result.round === round &&
    result.my_confirmation == null,
  );
}

/** O botão manual de confirmação aparece quando o capitão já votou e falta confirmar. */
export function canConfirmCaptainNow(result: ResultView | null | undefined): boolean {
  return Boolean(result?.can_confirm && result.my_vote);
}

/**
 * Rótulos PT-BR dos estados e resultados canônicos do servidor. O mapa é só
 * de apresentação: o estado exibido continua sendo o que o servidor devolveu.
 */
const MATCH_STATE_LABELS: Record<string, string> = {
  PENDING_CONFIRMATION: 'Aguardando confirmação',
  READY: 'Confirmada',
  IN_PROGRESS: 'Em andamento',
  RESULT_PENDING: 'Resultado pendente',
  DISPUTED: 'Resultado contestado',
  FINALIZED: 'Encerrada',
  CANCELLED: 'Cancelada',
  EXPIRED: 'Expirada',
  VOIDED: 'Anulada',
};

export function matchStateLabel(state: string | null | undefined): string {
  const code = (state ?? '').trim().toUpperCase();
  return MATCH_STATE_LABELS[code] ?? 'Estado não informado';
}

/** Selo de estado da revisão de resultado (mesmo estado canônico da partida). */
export function resultStateLabel(state: string | null | undefined): string {
  return matchStateLabel(state);
}

export type ResultStateTone = 'green' | 'orange' | 'blue' | 'default';

export function resultStateTone(state: string | null | undefined): ResultStateTone {
  const code = (state ?? '').trim().toUpperCase();
  if (code === 'FINALIZED') {
    return 'green';
  }
  if (code === 'DISPUTED') {
    return 'orange';
  }
  if (code === 'RESULT_PENDING' || code === 'IN_PROGRESS') {
    return 'blue';
  }
  return 'default';
}

const RESULT_OUTCOME_LABELS: Record<ResultOutcome, string> = {
  TEAM_1: 'Time A venceu',
  TEAM_2: 'Time B venceu',
  DRAW: 'Empate',
};

/** Frase PT-BR do resultado/voto (`TEAM_1`/`DRAW`/`TEAM_2`); nulo se ausente. */
export function resultOutcomeLabel(outcome: string | null | undefined): string | null {
  return isResultOutcome(outcome) ? RESULT_OUTCOME_LABELS[outcome] : null;
}

/** Texto do próprio voto nos detalhes da revisão. */
export function resultVoteText(outcome: string | null | undefined): string {
  return resultOutcomeLabel(outcome) ?? 'Não registrado';
}

/** Rótulo das opções de voto na ordem exibida (Time A, Empate, Time B). */
export function resultVoteOptionLabel(index: number, secondRound = false): string {
  if (index === 1) {
    return RESULT_OUTCOME_LABELS.DRAW;
  }
  const team = index === 2 ? 'Time B' : 'Time A';
  return secondRound ? team : `${team} venceu`;
}

export function resultRoundLabel(round: number | null | undefined): string {
  return round == null ? 'Sem rodada' : `Rodada ${round}`;
}
