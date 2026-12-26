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
