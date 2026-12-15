import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_RANKING_FILTERS,
  RANKING_ELO_OPTIONS,
  RANKING_POSITION_OPTIONS,
  activeRankingFilterCount,
  buildRankingQuery,
  canonicalRankingElo,
  clearRankingFilters,
  hasMoreRankingEntries,
  hasRankingMembershipFilters,
  isDefaultRankingFilters,
  meCardModel,
  normalizeRankingEloList,
  normalizeRankingFilters,
  positionKeyFromRange,
  positionRange,
  rankingEloLabel,
  rankingEntryMetaLabel,
  rankingFilterSummary,
  rankingFiltersQuery,
  rankingMatchesLabel,
  rankingPlayerStatsLabel,
  rankingSportLabel,
  rankingWinrateLabel,
  toggleRankingValue,
} from './rankingFilters.ts';

test('elo: opções usam os valores canônicos do backend e rótulos em pt-BR', () => {
  assert.deepEqual(
    RANKING_ELO_OPTIONS.map((option) => option.value),
    ['INICIADO', 'COMPETIDOR', 'CAMPEAO', 'COROADO', 'LENDA'],
  );
  assert.deepEqual(
    RANKING_ELO_OPTIONS.map((option) => option.label),
    ['Iniciado', 'Competidor', 'Campeão', 'Coroado', 'Lenda'],
  );
});

test('elo: canonicaliza caixa, acento e divisões legadas', () => {
  assert.equal(canonicalRankingElo('iniciado'), 'INICIADO');
  assert.equal(canonicalRankingElo('campeão'), 'CAMPEAO');
  assert.equal(canonicalRankingElo('CAMPEAO'), 'CAMPEAO');
  assert.equal(canonicalRankingElo('Coroado'), 'COROADO');
  assert.equal(canonicalRankingElo('GOLD'), 'CAMPEAO');
  assert.equal(canonicalRankingElo('DIAMOND'), 'LENDA');
  assert.equal(canonicalRankingElo('provisional'), null);
  assert.equal(canonicalRankingElo(''), null);
  assert.equal(rankingEloLabel('CAMPEAO'), 'Campeão');
  assert.equal(rankingEloLabel('lenda'), 'Lenda');
  assert.equal(rankingEloLabel('desconhecido'), '');
});

test('elo: normaliza lista deduplicando e ordenando pela ordem canônica', () => {
  assert.deepEqual(normalizeRankingEloList(['LENDA', 'competidor', 'CAMPEÃO', 'GOLD', 'x']), [
    'COMPETIDOR',
    'CAMPEAO',
    'LENDA',
  ]);
  assert.deepEqual(normalizeRankingEloList([]), []);
});

test('posição: faixas cobrem Todas, Top 10, 11–50, 51–100 e 100+ (min 101)', () => {
  assert.deepEqual(
    RANKING_POSITION_OPTIONS.map((option) => [option.key, option.min, option.max]),
    [
      ['all', null, null],
      ['top10', 1, 10],
      ['11-50', 11, 50],
      ['51-100', 51, 100],
      ['100+', 101, null],
    ],
  );
  assert.deepEqual(positionRange('top10'), { min: 1, max: 10 });
  assert.deepEqual(positionRange('100+'), { min: 101, max: null });
  assert.deepEqual(positionRange('all'), { min: null, max: null });
  assert.equal(positionKeyFromRange(1, 10), 'top10');
  assert.equal(positionKeyFromRange(101, null), '100+');
  assert.equal(positionKeyFromRange(null, null), 'all');
  assert.equal(positionKeyFromRange(3, 7), 'all');
});

test('query: ranking global sem filtros não envia format_id e mantém paginação', () => {
  assert.equal(buildRankingQuery({ limit: 20, offset: 0 }), '?limit=20&offset=0');
  assert.equal(buildRankingQuery(), '');
  assert.equal(
    rankingFiltersQuery(DEFAULT_RANKING_FILTERS, { limit: 20, offset: 0 }),
    '?limit=20&offset=0',
  );
});

test('query: repete elo/sport/format_id e envia faixa de posição canônica', () => {
  const query = buildRankingQuery({
    formatIds: ['f-1', 'f-2'],
    elo: ['coroado', 'COMPETIDOR'],
    sport: ['futebol', 'volei'],
    positionMin: 1,
    positionMax: 50,
    limit: 20,
    offset: 40,
  });
  assert.equal(
    query,
    '?format_id=f-1&format_id=f-2&elo=COMPETIDOR&elo=COROADO&sport=futebol&sport=volei&position_min=1&position_max=50&limit=20&offset=40',
  );
});

test('query: codifica esporte com acento/espaço e ignora entradas inválidas', () => {
  const query = buildRankingQuery({
    sport: ['futebol de areia', 'vôlei'],
    positionMin: 0,
    positionMax: -5,
    limit: 0,
    offset: -1,
  });
  assert.equal(query, '?sport=futebol%20de%20areia&sport=v%C3%B4lei');
});

test('query: filtros combinados + página viram query repetida', () => {
  const filters = normalizeRankingFilters({
    elo: ['CAMPEAO', 'INICIADO'],
    sports: ['volei', 'futebol', 'volei'],
    position: 'top10',
  });
  assert.equal(
    rankingFiltersQuery(filters, { limit: 20, offset: 20 }),
    '?elo=INICIADO&elo=CAMPEAO&sport=volei&sport=futebol&position_min=1&position_max=10&limit=20&offset=20',
  );
  assert.equal(
    rankingFiltersQuery({ ...filters, formatIds: ['f-1'] }, { limit: 50, offset: 0 }),
    '?format_id=f-1&elo=INICIADO&elo=CAMPEAO&sport=volei&sport=futebol&position_min=1&position_max=10&limit=50&offset=0',
  );
});

test('filtros: resumo ativo, contagem e limpar', () => {
  const filters = normalizeRankingFilters({
    elo: ['COMPETIDOR', 'COROADO'],
    sports: ['futebol', 'volei'],
    position: '51-100',
  });
  const names = { futebol: 'Futebol', volei: 'Vôlei' };
  assert.equal(
    rankingFilterSummary(filters, (slug) => names[slug]),
    'Competidor, Coroado · Futebol, Vôlei · 51–100',
  );
  assert.equal(rankingFilterSummary(filters), 'Competidor, Coroado · futebol, volei · 51–100');
  assert.equal(activeRankingFilterCount(filters), 5);
  assert.equal(isDefaultRankingFilters(filters), false);
  assert.equal(hasRankingMembershipFilters(filters), true);

  const positionOnly = normalizeRankingFilters({ position: 'top10' });
  assert.equal(hasRankingMembershipFilters(positionOnly), false);
  assert.equal(rankingFilterSummary(positionOnly), 'Top 10');

  const cleared = clearRankingFilters();
  assert.deepEqual(cleared, DEFAULT_RANKING_FILTERS);
  assert.equal(isDefaultRankingFilters(cleared), true);
  assert.equal(rankingFilterSummary(cleared), '');
  assert.equal(activeRankingFilterCount(cleared), 0);
  assert.notEqual(cleared, DEFAULT_RANKING_FILTERS);
  assert.notEqual(cleared.elo, DEFAULT_RANKING_FILTERS.elo);
  assert.equal(toggleRankingValue(['a', 'b'], 'a').join(','), 'b');
  assert.equal(toggleRankingValue(['a'], 'b').join(','), 'a,b');
});

test('formatação: winrate 0..1, partidas (0/1/N) e ausentes com "—"', () => {
  assert.equal(rankingWinrateLabel(0), '0%');
  assert.equal(rankingWinrateLabel(0.666), '67%');
  assert.equal(rankingWinrateLabel(1), '100%');
  assert.equal(rankingWinrateLabel(1.4), '100%');
  assert.equal(rankingWinrateLabel(-0.2), '0%');
  assert.equal(rankingWinrateLabel(null), '—');
  assert.equal(rankingWinrateLabel(undefined), '—');
  assert.equal(rankingWinrateLabel(Number.NaN), '—');

  assert.equal(rankingMatchesLabel(0), '0 partidas');
  assert.equal(rankingMatchesLabel(1), '1 partida');
  assert.equal(rankingMatchesLabel(12), '12 partidas');
  assert.equal(rankingPlayerStatsLabel(0, 0), '0 partidas · 0% vitórias');
  assert.equal(rankingPlayerStatsLabel(12, 0.5), '12 partidas · 50% vitórias');
  assert.equal(rankingPlayerStatsLabel(7, null), '7 partidas');
});

test('formatação: esporte do elo fica visível ao lado do elo', () => {
  assert.equal(rankingSportLabel('Futebol', 'Futebol 5x5'), 'Futebol · Futebol 5x5');
  assert.equal(rankingSportLabel('Futebol', 'Futebol'), 'Futebol');
  assert.equal(rankingSportLabel('Vôlei', ''), 'Vôlei');
  assert.equal(rankingSportLabel(null, 'Futebol 5x5'), 'Futebol 5x5');
  assert.equal(rankingSportLabel('', ''), '');
  assert.equal(
    rankingEntryMetaLabel('COROADO II', 'Futebol', 'Futebol 5x5'),
    'COROADO II · Futebol · Futebol 5x5',
  );
  assert.equal(rankingEntryMetaLabel(null, 'Vôlei', 'Vôlei 6x6'), 'Vôlei · Vôlei 6x6');
  assert.equal(rankingEntryMetaLabel(null, '', ''), '—');
});

test('cartão Você: usa me com posição, partidas, elo e esporte', () => {
  const model = meCardModel({
    me: {
      position: 12,
      matches_played: 8,
      sport_name: 'Futebol',
      format_name: 'Futebol 5x5',
    },
    eloLabel: 'COMPETIDOR II',
    filterActive: false,
  });
  assert.deepEqual(model, {
    positionText: '#12',
    matchesText: '8 partidas',
    detailText: 'COMPETIDOR II · Futebol · Futebol 5x5',
  });
});

test('cartão Você: me null nunca inventa posição (sem filtro, com filtro, erro ou loading)', () => {
  assert.deepEqual(meCardModel({ me: null, filterActive: false }), {
    positionText: '—',
    matchesText: '—',
    detailText: 'Sem partida ranqueada',
  });
  assert.deepEqual(meCardModel({ me: null, filterActive: true }), {
    positionText: '—',
    matchesText: '—',
    detailText: 'Sem colocação nos filtros',
  });
  assert.deepEqual(meCardModel({ me: null, filterActive: true, ratingError: true }), {
    positionText: '—',
    matchesText: '—',
    detailText: 'Posição indisponível',
  });
  assert.deepEqual(meCardModel({ me: null, filterActive: false, loading: true }), {
    positionText: '—',
    matchesText: '—',
    detailText: 'Carregando colocação…',
  });
});

test('cartão Você: me legado sem elo canônico usa rótulo legado e mantém esporte', () => {
  const model = meCardModel({
    me: { position: 3, matches_played: 1, sport_name: 'Vôlei', format_name: 'Vôlei 6x6' },
    eloLabel: 'Competidor',
    filterActive: false,
  });
  assert.equal(model.positionText, '#3');
  assert.equal(model.matchesText, '1 partida');
  assert.equal(model.detailText, 'Competidor · Vôlei · Vôlei 6x6');
});

test('paginação: Carregar mais só enquanto houver mais que o carregado', () => {
  assert.equal(hasMoreRankingEntries(20, 45), true);
  assert.equal(hasMoreRankingEntries(45, 45), false);
  assert.equal(hasMoreRankingEntries(0, 0), false);
  assert.equal(hasMoreRankingEntries(5, Number.NaN), false);
});
