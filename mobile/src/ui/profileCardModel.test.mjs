import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PROFILE_CARD_ASPECT_RATIO,
  PROFILE_CARD_BADGE_SLOTS,
  profileCardBadgeSummary,
  profileCardBadges,
  profileCardChrome,
  profileCardEloBlock,
  profileCardEloLabel,
  profileCardHeightForWidth,
  profileCardInPlacement,
  profileCardMetrics,
  profileCardPositionLabel,
  profileCardSeasonBadge,
  profileCardSeasonLabel,
  profileCardThemeLabel,
  resolveProfileCardEmblem,
  resolveProfileEmblemKey,
  seasonLabelFromCode,
} from './profileCardModel.ts';

const ownInput = {
  badgeSummary: 'Nenhuma insígnia equipada',
  presence: '92%',
  walletLine: '0 ingressos na carteira',
};

test('card shared não renderiza os três textos privados; own renderiza', () => {
  const shared = profileCardChrome('shared', ownInput);
  assert.deepEqual(shared, {
    badgeSummary: null,
    checkin: null,
    wallet: null,
    seeAll: null,
  });
  const sharedText = Object.values(shared).filter(Boolean).join(' | ');
  for (const label of ['Nenhuma insígnia equipada', 'Check-in', 'Ver todas']) {
    assert.equal(sharedText.includes(label), false, `shared não pode mostrar "${label}"`);
  }

  const own = profileCardChrome('own', ownInput);
  assert.equal(own.badgeSummary, 'Nenhuma insígnia equipada');
  assert.equal(own.checkin, 'Check-in 92%');
  assert.equal(own.wallet, '0 ingressos na carteira');
  assert.equal(own.seeAll, 'Ver todas →');
  const ownText = Object.values(own).filter(Boolean).join(' | ');
  for (const label of ['Nenhuma insígnia equipada', 'Check-in', 'Ver todas']) {
    assert.equal(ownText.includes(label), true, `own deve manter "${label}"`);
  }
});

test('card mantém 4:5 em 1080 e em telas pequenas', () => {
  assert.equal(PROFILE_CARD_ASPECT_RATIO, 4 / 5);
  assert.equal(profileCardHeightForWidth(1080), 1350);
  assert.equal(profileCardHeightForWidth(360), 450);
  assert.equal(profileCardHeightForWidth(320), 400);
});

test('rodapé do card usa o nome pt-BR do card e cai em PADRÃO para temas antigos', () => {
  assert.equal(profileCardThemeLabel('noite-quadra'), 'PADRÃO');
  assert.equal(profileCardThemeLabel('basquete'), 'BASQUETE');
  assert.equal(profileCardThemeLabel('praia-sunset'), 'PRAIA SUNSET');
  assert.equal(profileCardThemeLabel('futebol'), 'FUTEBOL');
  assert.equal(profileCardThemeLabel('ceu-branco'), 'CÉU BRANCO');
  assert.equal(profileCardThemeLabel('volei'), 'VÔLEI');
  assert.equal(profileCardThemeLabel('ceu-preto'), 'CÉU PRETO');
  assert.equal(profileCardThemeLabel('sem-arte'), 'PADRÃO');
  assert.equal(profileCardThemeLabel('golden-hour'), 'PADRÃO');
  assert.equal(profileCardThemeLabel('ceu-claro'), 'PADRÃO');
  assert.equal(profileCardThemeLabel('claro'), 'PADRÃO');
  assert.equal(profileCardThemeLabel(null), 'PADRÃO');
  assert.equal(profileCardThemeLabel(undefined), 'PADRÃO');
});

test('rótulo do elo inclui o esporte/formato quando o servidor fornece', () => {
  assert.equal(profileCardEloLabel({ isSelf: true }), 'SEU ELO');
  assert.equal(profileCardEloLabel({ isSelf: false }), 'ELO');
  assert.equal(profileCardEloLabel({ isSelf: true, sportLabel: null }), 'SEU ELO');
  assert.equal(profileCardEloLabel({ isSelf: true, sportLabel: '  ' }), 'SEU ELO');
  assert.equal(
    profileCardEloLabel({ isSelf: true, sportLabel: 'Futevôlei 2x2' }),
    'SEU ELO · FUTEVÔLEI 2X2',
  );
  assert.equal(
    profileCardEloLabel({ isSelf: false, sportLabel: 'Vôlei de praia' }),
    'ELO · VÔLEI DE PRAIA',
  );
});

test('topo mostra TEMPORADA N sem inventar temporada', () => {
  assert.equal(profileCardSeasonBadge('T1'), 'TEMPORADA 1');
  assert.equal(profileCardSeasonBadge('T4 2026'), 'TEMPORADA 4');
  assert.equal(profileCardSeasonBadge('T12'), 'TEMPORADA 12');
  assert.equal(profileCardSeasonBadge('t2'), 'TEMPORADA 2');
  assert.equal(profileCardSeasonBadge('2026-Q4'), 'TEMPORADA 4');
  assert.equal(profileCardSeasonBadge('Q1 2026'), 'TEMPORADA 1');
  assert.equal(profileCardSeasonBadge(null), 'TEMPORADA');
  assert.equal(profileCardSeasonBadge(''), 'TEMPORADA');
});

test('rótulo do card deriva do código real do servidor, com legado e ausência', () => {
  assert.equal(seasonLabelFromCode('T1'), 'T1');
  assert.equal(seasonLabelFromCode(' t3 '), 'T3');
  assert.equal(seasonLabelFromCode('2026-Q4'), 'T4 2026');
  assert.equal(seasonLabelFromCode('2026-Q1'), 'T1 2026');
  assert.equal(seasonLabelFromCode('Q2 2026'), 'T2 2026');
  assert.equal(seasonLabelFromCode(null), null);
  assert.equal(seasonLabelFromCode('   '), null);

  // Código real da temporada vence a data local e o fallback do track.
  assert.equal(profileCardSeasonLabel({ progressCode: 'T1', trackCode: '2026-Q4' }), 'T1');
  assert.equal(
    profileCardSeasonBadge(profileCardSeasonLabel({ progressCode: 'T1' })),
    'TEMPORADA 1',
  );
  // Sem progress, usa o código da trilha.
  assert.equal(profileCardSeasonLabel({ progressCode: null, trackCode: 'T2' }), 'T2');
  // Ausência nos dois não inventa trimestre: badge cai em "TEMPORADA".
  assert.equal(profileCardSeasonLabel({ progressCode: null, trackCode: null }), null);
  assert.equal(profileCardSeasonBadge(profileCardSeasonLabel({})), 'TEMPORADA');
  // Legado YYYY-QN mantém o trimestre do código (não o trimestre do relógio).
  assert.equal(
    profileCardSeasonBadge(profileCardSeasonLabel({ progressCode: '2026-Q4' })),
    'TEMPORADA 4',
  );
});

test('rodapé mostra a posição geral só quando o servidor devolve', () => {
  assert.equal(profileCardPositionLabel({ position: 123, inPlacement: false }), '#123 GERAL');
  assert.equal(profileCardPositionLabel({ position: 0, inPlacement: false }), '#0 GERAL');
  assert.equal(profileCardPositionLabel({ position: null, inPlacement: true }), 'EM COLOCAÇÃO');
  assert.equal(profileCardPositionLabel({ position: null, inPlacement: false }), null);
  assert.equal(profileCardPositionLabel({ position: undefined, inPlacement: null }), null);
});

test('colunas usam valor real ou — para ausência, nunca número inventado', () => {
  assert.deepEqual(profileCardMetrics({ record: null, wins: null, presence: null }), [
    { label: 'Partidas', value: '—' },
    { label: 'Presença', value: '—' },
    { label: 'Vitórias', value: '—' },
  ]);
  assert.deepEqual(profileCardMetrics({ record: 0, wins: 0, presence: '0%' }), [
    { label: 'Partidas', value: '0' },
    { label: 'Presença', value: '0%' },
    { label: 'Vitórias', value: '—' },
  ]);
  assert.deepEqual(profileCardMetrics({ record: 42, wins: 21, presence: '92%' }), [
    { label: 'Partidas', value: '42' },
    { label: 'Presença', value: '92%' },
    { label: 'Vitórias', value: '50%' },
  ]);
});

test('slots de insígnia: até 3 nomes preservados para o card, espaços vagos em null', () => {
  assert.equal(PROFILE_CARD_BADGE_SLOTS, 3);
  assert.deepEqual(profileCardBadges(['O Honrado', 'Caçador de Gigantes', 'Fundador']), [
    'O Honrado',
    'Caçador de Gigantes',
    'Fundador',
  ]);
  // Nome comprido não é truncado aqui: o card quebra em até 2 linhas.
  assert.deepEqual(
    profileCardBadges(['  Caçador   de\nGigantes ', '', 'Fundador', 'Trono', 'Coringa']),
    ['Caçador de Gigantes', 'Fundador', 'Trono'],
  );
  assert.deepEqual(profileCardBadges(['O Honrado']), ['O Honrado', null, null]);
  assert.deepEqual(profileCardBadges([]), [null, null, null]);
  assert.deepEqual(profileCardBadges(null), [null, null, null]);
  assert.deepEqual(profileCardBadges(undefined), [null, null, null]);
  assert.deepEqual(profileCardBadges(['', '   ', null, undefined]), [null, null, null]);
});

test('resumo de insígnia vazio tem o texto privado exato', () => {
  assert.equal(profileCardBadgeSummary(0, 0), 'Nenhuma insígnia equipada');
  assert.equal(profileCardBadgeSummary(1, 1), '1 insígnia conquistada');
  assert.equal(profileCardBadgeSummary(null, 2), '2 insígnias equipadas');
});

test('bloco do elo usa o estado do servidor: elo + subdivisão e OP', () => {
  const base = {
    fallbackLabel: 'SEM COLOCAÇÃO',
    inPlacement: false,
    placementMatchesPlayed: 0,
    inLegend: false,
  };
  assert.deepEqual(profileCardEloBlock({ ...base, elo: 'INICIADO', subdivision: 4, op: 0 }), {
    title: 'INICIADO IV',
    op: '0',
  });
  assert.deepEqual(profileCardEloBlock({ ...base, elo: 'COMPETIDOR', subdivision: 3, op: 45 }), {
    title: 'COMPETIDOR III',
    op: '45',
  });
  assert.deepEqual(profileCardEloBlock({ ...base, elo: 'COROADO', subdivision: 1, op: 100 }), {
    title: 'COROADO I',
    op: '100',
  });
  assert.deepEqual(profileCardEloBlock({ ...base, elo: 'LENDA', subdivision: null, op: 130 }), {
    title: 'LENDA',
    op: '130',
  });
  // Flag antiga/inconsistente de outro formato não transforma COROADO em LENDA.
  assert.deepEqual(
    profileCardEloBlock({ ...base, elo: 'COROADO', subdivision: 3, op: 130, inLegend: true }),
    { title: 'COROADO III', op: '130' },
  );
  assert.deepEqual(
    profileCardEloBlock({ ...base, elo: 'COROADO', qualifier: 'COROADO', inLegend: true }),
    { title: 'COROADO', op: null },
  );
  assert.deepEqual(
    profileCardEloBlock({ ...base, elo: 'LENDA', subdivision: null, op: 200, inLegend: false }),
    { title: 'LENDA', op: '200' },
  );
  // Card público sem `elo`: a divisão/qualificador é a fonte confirmada.
  assert.deepEqual(
    profileCardEloBlock({ ...base, elo: null, qualifier: 'COROADO', inLegend: true }),
    { title: 'COROADO', op: null },
  );
  // Sem elo/divisão válidos, in_legend=true sozinho não vira LENDA.
  assert.deepEqual(profileCardEloBlock({ ...base, elo: null, qualifier: null, inLegend: true }), {
    title: 'SEM COLOCAÇÃO',
    op: null,
  });
});

test('emblema do perfil é determinístico pelo elo/divisão e ignora in_legend antigo', () => {
  assert.equal(
    resolveProfileEmblemKey({
      elo: 'COROADO',
      qualifier: 'COROADO',
      inLegend: true,
      inPlacement: false,
    }),
    'coroado',
  );
  assert.equal(
    resolveProfileEmblemKey({
      elo: null,
      qualifier: 'COROADO',
      inLegend: true,
      inPlacement: false,
    }),
    'coroado',
  );
  assert.equal(
    resolveProfileEmblemKey({ elo: 'LENDA', inLegend: false, inPlacement: false }),
    'lenda',
  );
  assert.equal(
    resolveProfileEmblemKey({ elo: null, qualifier: 'LENDA', inPlacement: false }),
    'lenda',
  );
  assert.equal(
    resolveProfileEmblemKey({ elo: null, qualifier: null, inLegend: true, inPlacement: false }),
    null,
  );
  assert.equal(
    resolveProfileEmblemKey({ elo: 'COROADO', qualifier: 'PROVISÓRIO', inPlacement: true }),
    'em-colocacao',
  );
  assert.equal(
    resolveProfileEmblemKey({ elo: null, qualifier: 'PROVISÓRIO', inPlacement: false }),
    'em-colocacao',
  );
  assert.equal(
    resolveProfileEmblemKey({ elo: null, qualifier: null, fallbackLabel: 'COROADO III' }),
    'coroado',
  );
});

test('colocação mostra N/5 e não inventa OP', () => {
  const base = {
    fallbackLabel: 'SEM COLOCAÇÃO',
    elo: null,
    subdivision: null,
    op: 0,
    inPlacement: true,
    inLegend: false,
  };
  assert.deepEqual(profileCardEloBlock({ ...base, placementMatchesPlayed: 2 }), {
    title: 'EM COLOCAÇÃO (2/5)',
    op: '—',
  });
  assert.deepEqual(profileCardEloBlock({ ...base, placementMatchesPlayed: null }), {
    title: 'EM COLOCAÇÃO',
    op: '—',
  });
  assert.deepEqual(profileCardEloBlock({ ...base, placementMatchesPlayed: 9 }), {
    title: 'EM COLOCAÇÃO (5/5)',
    op: '—',
  });
});

test('sem estado novo cai no rótulo legado e não mostra OP', () => {
  const base = {
    elo: null,
    subdivision: null,
    op: null,
    inPlacement: false,
    placementMatchesPlayed: null,
    inLegend: null,
  };
  assert.deepEqual(profileCardEloBlock({ ...base, fallbackLabel: 'COMPETIDOR II' }), {
    title: 'COMPETIDOR II',
    op: null,
  });
  assert.deepEqual(profileCardEloBlock({ ...base, fallbackLabel: '' }), {
    title: 'SEM COLOCAÇÃO',
    op: null,
  });
});

test('colocação/sem posição vence elo antigo e sempre resolve o emblema em-colocacao', () => {
  // Rótulo de colocação é a fonte canônica quando `in_placement` chega
  // ausente/falso com um `elo` defasado no payload (próprio ou observado).
  assert.equal(
    resolveProfileEmblemKey({ elo: 'COROADO', qualifier: 'PROVISÓRIO', inPlacement: false }),
    'em-colocacao',
  );
  assert.equal(
    resolveProfileEmblemKey({ elo: 'COROADO', qualifier: 'PROVISÓRIO' }),
    'em-colocacao',
  );
  assert.equal(
    resolveProfileEmblemKey({ elo: 'COROADO', qualifier: 'EM COLOCAÇÃO (2/5)' }),
    'em-colocacao',
  );
  assert.equal(resolveProfileEmblemKey({ elo: 'PROVISIONAL' }), 'em-colocacao');
  assert.equal(resolveProfileEmblemKey({ elo: 'PROVISÓRIO' }), 'em-colocacao');
  assert.equal(
    resolveProfileEmblemKey({
      elo: 'COROADO',
      qualifier: null,
      fallbackLabel: 'EM COLOCAÇÃO (2/5)',
    }),
    'em-colocacao',
  );
  assert.equal(profileCardInPlacement({ qualifier: 'PROVISÓRIO' }), true);
  assert.equal(profileCardInPlacement({ elo: 'PROVISIONAL' }), true);
  assert.equal(profileCardInPlacement({ inPlacement: false, qualifier: 'COROADO' }), false);
  // Estado normal e Lenda continuam iguais; in_legend não vira atalho.
  assert.equal(
    resolveProfileEmblemKey({ elo: 'COROADO', qualifier: 'COROADO', inPlacement: false }),
    'coroado',
  );
  assert.equal(
    resolveProfileEmblemKey({ elo: 'LENDA', qualifier: 'LENDA', inPlacement: false }),
    'lenda',
  );
  assert.equal(resolveProfileEmblemKey({ elo: null, qualifier: null, inLegend: true }), null);
});

test('card próprio e público em colocação escolhem em-colocacao em todas as origens', () => {
  // Perfil próprio (/ratings/me): in_placement=true, elo null.
  assert.equal(
    resolveProfileCardEmblem({
      elo: null,
      qualifier: 'PROVISÓRIO',
      tier: 'Bronze',
      inPlacement: true,
    }),
    'em-colocacao',
  );
  // Perfil observado/public card: qualifier PROVISÓRIO e in_placement ausente.
  assert.equal(
    resolveProfileCardEmblem({
      elo: null,
      qualifier: 'PROVISÓRIO',
      tier: 'Bronze',
      inPlacement: null,
    }),
    'em-colocacao',
  );
  // Cache/estado misto: elo antigo + in_placement false, mas qualifier de colocação.
  assert.equal(
    resolveProfileCardEmblem({
      elo: 'COROADO',
      qualifier: 'PROVISÓRIO',
      tier: 'Bronze',
      inPlacement: false,
    }),
    'em-colocacao',
  );
  assert.equal(
    resolveProfileCardEmblem({
      elo: 'COROADO',
      qualifier: 'EM COLOCAÇÃO (3/5)',
      tier: null,
    }),
    'em-colocacao',
  );
  // Estados normais e Lenda preservam o emblema da divisão.
  assert.equal(
    resolveProfileCardEmblem({
      elo: 'COROADO',
      qualifier: 'COROADO',
      tier: 'Ouro',
      inPlacement: false,
      inLegend: true,
    }),
    'coroado',
  );
  assert.equal(
    resolveProfileCardEmblem({
      elo: 'LENDA',
      qualifier: 'LENDA',
      tier: 'Ouro',
      inPlacement: false,
    }),
    'lenda',
  );
});

test('bloco do elo em colocação mostra N/5 mesmo com elo antigo no payload', () => {
  assert.deepEqual(
    profileCardEloBlock({
      fallbackLabel: 'SEM COLOCAÇÃO',
      elo: 'COROADO',
      qualifier: 'PROVISÓRIO',
      subdivision: 3,
      op: 45,
      inPlacement: false,
      placementMatchesPlayed: 2,
      inLegend: false,
    }),
    { title: 'EM COLOCAÇÃO (2/5)', op: '—' },
  );
  assert.deepEqual(
    profileCardEloBlock({
      fallbackLabel: 'COROADO III',
      elo: 'COROADO',
      qualifier: 'PROVISÓRIO',
      subdivision: 3,
      op: 45,
      inPlacement: null,
      provisional: true,
      placementMatchesPlayed: null,
      inLegend: true,
    }),
    { title: 'EM COLOCAÇÃO', op: '—' },
  );
});
