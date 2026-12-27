import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  canConfirmCaptainNow,
  canContestResult,
  isResultOutcome,
  matchStateLabel,
  RESULT_OUTCOMES,
  resultOutcomeAt,
  resultOutcomeIndex,
  resultOutcomeLabel,
  resultRoundLabel,
  resultStateLabel,
  resultStateTone,
  resultVoteOptionLabel,
  resultVoteRoute,
  resultVoteText,
  shouldConfirmCaptain,
} from './results.ts';

const baseResult = {
  match_id: 'm1',
  state: 'RESULT_PENDING',
  round: 1,
  round_status: 'OPEN',
  opens_at: '2026-12-26T20:00:00Z',
  deadline: '2026-12-26T20:10:00Z',
  eligible_count: 10,
  quorum: 5,
  valid_votes: 0,
  can_vote: true,
  is_captain: false,
  can_confirm: false,
  my_confirmation: null,
  my_vote: null,
  aggregate_visible: false,
  aggregate: null,
  captain_confirmations_visible: false,
  final_result: null,
  dispute_id: null,
  review: null,
};

test('voto: rodada 1 aberta vai para o relato e rodada 2 aberta para a segunda votação', () => {
  assert.equal(resultVoteRoute(baseResult), 'report-result');
  assert.equal(
    resultVoteRoute({ ...baseResult, round: 2, my_vote: { outcome: 'TEAM_1' } }),
    'result-second-round',
  );
  assert.equal(resultVoteRoute({ ...baseResult, can_vote: false }), null);
  assert.equal(resultVoteRoute({ ...baseResult, round_status: 'CLOSED' }), null);
  assert.equal(resultVoteRoute(null), null);
});

test('voto: opções mapeiam Time A, Empate e Time B nos dois sentidos', () => {
  assert.deepEqual([0, 1, 2].map(resultOutcomeAt), RESULT_OUTCOMES);
  assert.equal(resultOutcomeIndex('TEAM_1'), 0);
  assert.equal(resultOutcomeIndex('DRAW'), 1);
  assert.equal(resultOutcomeIndex('TEAM_2'), 2);
  assert.equal(resultOutcomeIndex(null), 0);
  assert.equal(isResultOutcome('TEAM_1'), true);
  assert.equal(isResultOutcome('DRAW'), true);
  assert.equal(isResultOutcome('TEAM_3'), false);
  assert.equal(isResultOutcome(null), false);
});

test('contestação só aparece com disputa aberta e revisão pendente', () => {
  const disputed = {
    ...baseResult,
    state: 'DISPUTED',
    round_status: 'CLOSED',
    can_vote: false,
    dispute_id: 'd1',
    review: { pending: true, reason: 'DIVERGENCE' },
  };
  assert.equal(canContestResult(disputed), true);
  assert.equal(canContestResult(baseResult), false);
  assert.equal(canContestResult({ ...disputed, dispute_id: null }), false);
  assert.equal(canContestResult({ ...disputed, review: { pending: false, reason: 'x' } }), false);
  assert.equal(canContestResult({ ...disputed, state: 'FINALIZED' }), false);
});

test('capitão: confirmação só é enviada quando o servidor indica que falta', () => {
  const captain = {
    ...baseResult,
    is_captain: true,
    can_confirm: true,
  };
  assert.equal(shouldConfirmCaptain(captain, 1), true);
  assert.equal(shouldConfirmCaptain(captain, 2), false);
  assert.equal(shouldConfirmCaptain({ ...captain, is_captain: false }, 1), false);
  assert.equal(shouldConfirmCaptain({ ...captain, can_confirm: false }, 1), false);
  assert.equal(
    shouldConfirmCaptain(
      { ...captain, my_confirmation: { outcome: 'TEAM_1', submitted_at: 'x' } },
      1,
    ),
    false,
  );
  assert.equal(shouldConfirmCaptain(null, 1), false);
  assert.equal(
    canConfirmCaptainNow({ ...captain, my_vote: { outcome: 'TEAM_1', submitted_at: 'x' } }),
    true,
  );
  assert.equal(canConfirmCaptainNow(captain), false);
  assert.equal(canConfirmCaptainNow({ ...captain, can_confirm: false }), false);
});

test('enums de estado, rodada e resultado têm rótulos PT-BR', () => {
  assert.equal(matchStateLabel('PENDING_CONFIRMATION'), 'Aguardando confirmação');
  assert.equal(matchStateLabel('READY'), 'Confirmada');
  assert.equal(matchStateLabel('IN_PROGRESS'), 'Em andamento');
  assert.equal(matchStateLabel('RESULT_PENDING'), 'Resultado pendente');
  assert.equal(matchStateLabel('DISPUTED'), 'Resultado contestado');
  assert.equal(matchStateLabel('FINALIZED'), 'Encerrada');
  assert.equal(matchStateLabel('CANCELLED'), 'Cancelada');
  assert.equal(matchStateLabel('EXPIRED'), 'Expirada');
  assert.equal(matchStateLabel('VOIDED'), 'Anulada');
  assert.equal(matchStateLabel('SOMETHING_NEW'), 'Estado não informado');
  assert.equal(matchStateLabel(null), 'Estado não informado');

  assert.equal(resultStateLabel('DISPUTED'), 'Resultado contestado');
  assert.equal(resultStateLabel('RESULT_PENDING'), 'Resultado pendente');
  assert.equal(resultStateTone('FINALIZED'), 'green');
  assert.equal(resultStateTone('DISPUTED'), 'orange');
  assert.equal(resultStateTone('RESULT_PENDING'), 'blue');
  assert.equal(resultStateTone('CANCELLED'), 'default');

  assert.equal(resultOutcomeLabel('TEAM_1'), 'Time A venceu');
  assert.equal(resultOutcomeLabel('TEAM_2'), 'Time B venceu');
  assert.equal(resultOutcomeLabel('DRAW'), 'Empate');
  assert.equal(resultOutcomeLabel(null), null);
  assert.equal(resultOutcomeLabel('TEAM_X'), null);
  assert.equal(resultVoteText('DRAW'), 'Empate');
  assert.equal(resultVoteText(null), 'Não registrado');

  assert.equal(resultRoundLabel(1), 'Rodada 1');
  assert.equal(resultRoundLabel(2), 'Rodada 2');
  assert.equal(resultRoundLabel(null), 'Sem rodada');
  assert.equal(resultVoteOptionLabel(0), 'Time A venceu');
  assert.equal(resultVoteOptionLabel(1), 'Empate');
  assert.equal(resultVoteOptionLabel(2), 'Time B venceu');
  assert.equal(resultVoteOptionLabel(0, true), 'Time A');
  assert.equal(resultVoteOptionLabel(1, true), 'Empate');
  assert.equal(resultVoteOptionLabel(2, true), 'Time B');
});

test('revisão, voto, contestação e honra seguem a copy PT-BR sem enums crus', () => {
  const read = (relative) =>
    readFileSync(new URL(relative, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const venues = read('../screens/venues.tsx');
  const core = read('../screens/core.tsx');
  const honor = read('../screens/honor.tsx');
  const client = read('../api/client.ts');
  const section = (source, startMarker, endMarker) => {
    const start = source.indexOf(startMarker);
    assert.notEqual(start, -1, `marcador ausente: ${startMarker}`);
    const end = source.indexOf(endMarker, start);
    assert.notEqual(end, -1, `marcador final ausente: ${endMarker}`);
    return source.slice(start, end);
  };

  const selection = section(venues, 'function ResultSelection({', 'function ResultVoteScreen(');
  assert.match(selection, /<Card padding=\{0\}>/);
  assert.match(selection, /accessibilityRole="radio"/);
  assert.match(selection, /borderBottomWidth: index === 2 \? 0 : 1/);
  assert.match(selection, /resultVoteOptionLabel\(index, second\)/);
  assert.doesNotMatch(selection, /items\.map/);

  const vote = section(venues, 'function ResultVoteScreen(', 'function ReportResult() {');
  assert.match(vote, /'Como foi a partida\?'/);
  assert.match(vote, /'Segunda votação'/);
  assert.match(vote, /resultRoundLabel\(round\)/);
  assert.match(vote, /termina às/);
  assert.match(vote, /A primeira votação não fechou um resultado único\. Escolha novamente\./);
  assert.match(vote, /Votos são visíveis aos participantes\./);
  assert.match(vote, /Enviar voto/);
  assert.match(vote, /Confirmar voto/);
  assert.match(vote, /nav\.replace\('result-review', \{ matchId \}\)/);
  assert.doesNotMatch(vote, /match\.state/);
  assert.doesNotMatch(vote, /<TimerCard/);
  assert.doesNotMatch(vote, /replaceAll\(/);

  const review = section(
    venues,
    'function ResultReview() {',
    '/**\n * A única ação que a partida pede agora',
  );
  assert.match(review, />\s*Resultado\s*</);
  assert.match(review, /<Badge tone=\{stateTone\}>\{stateLabel\}<\/Badge>/);
  assert.match(review, /Resultado em análise/);
  assert.match(review, /A partida não altera sua divisão até a decisão\./);
  assert.match(review, /Confirmado por você como capitão:/);
  assert.match(review, /não conta como voto adicional/);
  assert.match(review, /Contestar resultado/);
  assert.match(review, /Falar com suporte/);
  assert.match(review, /Votos dos participantes/);
  assert.match(review, /api\.results\n?\s*\.reports|\.reports\(session\.accessToken, matchId\)/);
  assert.match(review, /<Kv label="Rodada"/);
  assert.match(review, /<Kv label="Prazo"/);
  assert.match(review, /<Kv label="Votos válidos"/);
  assert.match(review, /<Kv label="Seu voto"/);
  assert.match(review, /resultOutcomeLabel\(report\.outcome\)/);
  assert.doesNotMatch(review, /Evidências e votos/);
  assert.doesNotMatch(review, /Falar sobre a disputa/);
  assert.doesNotMatch(review, /replaceAll\(/);
  assert.doesNotMatch(review, /final_result\.replace|my_vote\.outcome\.replace/);
  // A nota de voto extra só pode ficar junto do CTA de confirmação do capitão.
  assert.match(
    review,
    /\{confirmReady \? \(\n\s*<Txt variant="tiny">\n\s*A confirmação do capitão/,
  );

  const dispute = section(venues, 'function Dispute() {', 'function ResultReview() {');
  assert.match(dispute, /Entendo e quero enviar\./);
  assert.match(dispute, /Sua evidência é privada/);
  assert.doesNotMatch(dispute, /no servidor/);

  assert.doesNotMatch(honor, /servidor/i);
  assert.match(honor, /Não foi possível confirmar suas honras\. Nenhuma honra foi registrada\./);
  assert.match(honor, /MatchNotFound/);
  assert.match(honor, /honorState\(session\.accessToken, matchId\)/);

  assert.match(core, /matchStateLabel\(current\.state\)/);
  assert.doesNotMatch(core, /current\?\.state \?\? 'Partida'/);
  assert.match(client, /call<ResultReports>/);
  for (const source of [venues, core, honor]) {
    assert.doesNotMatch(source, /matches\[0\]/);
  }
});
