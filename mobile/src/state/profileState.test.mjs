import assert from 'node:assert/strict';
import test from 'node:test';

import {
  avatarTargetFor,
  canRequestFriendship,
  equippedBadgeNames,
  equippedBadges,
  formatSportLabel,
  friendSearchPrefill,
  normalizeProfileTag,
  profileClanName,
  profileMainSportLabel,
  profileBioText,
  profileTagForCard,
  profileTagLabel,
  publicCardFields,
  publicProfileStatus,
  publicProfileStatusLabel,
  ratingForFormat,
} from './profileState.ts';

test('tag canônica perde #, espaços e caixa sem virar tag fake', () => {
  assert.equal(normalizeProfileTag('#9f55a2c1'), '9F55A2C1');
  assert.equal(normalizeProfileTag(' ##ab 12 '), 'AB12');
  assert.equal(normalizeProfileTag(''), '');
  assert.equal(normalizeProfileTag(null), '');
});

test('tag de exibição e do cartão não duplicam #', () => {
  assert.equal(profileTagLabel('#9F55A2C1'), '#9F55');
  assert.equal(profileTagLabel('9F55A2C1'), '#9F55');
  assert.equal(profileTagLabel('#AB12'), '#AB12');
  assert.equal(profileTagLabel(''), '—');
  assert.equal(profileTagForCard('#9F55A2C1'), '9F55');
  assert.equal(profileTagForCard('#TEMPORADA'), 'TEMPORADA');
  assert.equal(profileTagForCard(undefined), '—');
});

test('clã só vira "Sem clã" depois da carga', () => {
  assert.equal(profileClanName('Quadra 9', false), 'Quadra 9');
  assert.equal(profileClanName('  Quadra 9  ', true), 'Quadra 9');
  assert.equal(profileClanName(null, false), '—');
  assert.equal(profileClanName(null, true), 'Sem clã');
  assert.equal(profileClanName('', true), 'Sem clã');
});

test('perfil público esconde amizade para si, amigo e pedido pendente', () => {
  assert.equal(publicProfileStatus(true, 'friend'), 'self');
  assert.equal(publicProfileStatus(false, 'friend'), 'friend');
  assert.equal(publicProfileStatus(false, 'incoming_request'), 'incoming_request');
  assert.equal(publicProfileStatus(false, 'outgoing_request'), 'outgoing_request');
  assert.equal(publicProfileStatus(false, 'none'), 'public');
  assert.equal(publicProfileStatus(false, null), 'public');

  assert.equal(canRequestFriendship(true, 'none'), false);
  assert.equal(canRequestFriendship(false, 'friend'), false);
  assert.equal(canRequestFriendship(false, 'incoming_request'), false);
  assert.equal(canRequestFriendship(false, 'outgoing_request'), false);
  assert.equal(canRequestFriendship(false, 'none'), true);

  assert.equal(publicProfileStatusLabel('self'), 'VOCÊ');
  assert.equal(publicProfileStatusLabel('friend'), 'AMIGO');
  assert.equal(publicProfileStatusLabel('incoming_request'), 'PEDIDO RECEBIDO');
  assert.equal(publicProfileStatusLabel('outgoing_request'), 'PEDIDO ENVIADO');
  assert.equal(publicProfileStatusLabel('public'), 'PERFIL PÚBLICO');
});

test('busca recebe nome e tag reais, sem preencher lixo', () => {
  assert.deepEqual(friendSearchPrefill('  Ana  ', '#ab12'), { name: 'Ana', tag: 'AB12' });
  assert.deepEqual(friendSearchPrefill(null, null), { name: '', tag: '' });
});

test('toque no avatar leva ao destino certo por tela', () => {
  assert.equal(avatarTargetFor('me'), 'profile-edit');
  // Editar foto é o AvatarSheet dentro da edição, não uma rota de ícone.
  assert.equal(avatarTargetFor('edit'), null);
  assert.equal(avatarTargetFor('other'), null);
});

test('bio só renderiza quando preenchida, sem espaços sobrando', () => {
  assert.equal(
    profileBioText({ bio: '  Testando o JOGA no modo local.  ' }),
    'Testando o JOGA no modo local.',
  );
  assert.equal(profileBioText({ bio: '   ' }), '');
  assert.equal(profileBioText({ bio: null }), '');
  assert.equal(profileBioText(null), '');
  assert.equal(profileBioText(undefined), '');
});

test('rating do formato principal ignora cache/entrada de outro formato', () => {
  const coroado = { format_id: 'futevolei-3x3', division: 'COROADO', elo: 'COROADO' };
  const lenda = { format_id: 'outro-formato', division: 'LENDA', elo: 'LENDA' };
  const ratings = { 'futevolei-3x3': coroado, 'outro-formato': lenda };
  assert.equal(ratingForFormat(ratings, 'futevolei-3x3'), coroado);
  assert.equal(ratingForFormat(ratings, null), undefined);
  // Chave trocada/cache antigo: o format_id do objeto não bate com a chave.
  assert.equal(ratingForFormat({ 'futevolei-3x3': lenda }, 'futevolei-3x3'), undefined);
});

test('snapshot público sem card não inventa dados do cartão', () => {
  assert.deepEqual(publicCardFields(null), {
    tier: null,
    level: null,
    qualifier: null,
    seasonLabel: null,
    divisionProgress: null,
    record: null,
    winstreak: null,
    badges: [],
    visual: null,
    themeId: null,
    position: null,
    sportLabel: null,
    op: null,
    elo: null,
    subdivision: null,
    inPlacement: null,
    placementMatchesPlayed: null,
    inLegend: null,
  });
  assert.deepEqual(
    publicCardFields({
      user_id: 'u1',
      display_name: 'Ana',
      tag: '#AB12',
      relation: 'none',
      clan: null,
    }),
    {
      tier: null,
      level: null,
      qualifier: null,
      seasonLabel: null,
      divisionProgress: null,
      record: null,
      winstreak: null,
      badges: [],
      visual: null,
      themeId: null,
      position: null,
      sportLabel: null,
      op: null,
      elo: null,
      subdivision: null,
      inPlacement: null,
      placementMatchesPlayed: null,
      inLegend: null,
    },
  );
});

test('snapshot público mapeia o card e limita insígnias a três', () => {
  const fields = publicCardFields({
    user_id: 'u1',
    display_name: 'Ana',
    tag: '#AB12',
    relation: 'friend',
    clan: null,
    card: {
      theme_id: 'noite-quadra',
      visual: null,
      tier: 'Prata',
      level: 7,
      qualifier: 'DIVISÃO 2',
      season_label: 'T4 2026',
      progress: 0.265,
      record: 42,
      win_streak: 3,
      badges: [
        { code: 'a', name: 'Fundadora', kind: 'founder' },
        { code: 'b', name: 'Primeira vitória', kind: 'match' },
        { code: 'c', name: 'Clã', kind: 'clan' },
        { code: 'd', name: 'Extra', kind: 'other' },
      ],
    },
  });
  assert.deepEqual(fields, {
    tier: 'Prata',
    level: 7,
    qualifier: 'DIVISÃO 2',
    seasonLabel: 'T4 2026',
    divisionProgress: 0.265,
    record: 42,
    winstreak: 3,
    badges: ['Fundadora', 'Primeira vitória', 'Clã'],
    visual: null,
    themeId: 'noite-quadra',
    position: null,
    sportLabel: null,
    op: null,
    elo: null,
    subdivision: null,
    inPlacement: null,
    placementMatchesPlayed: null,
    inLegend: null,
  });
});

test('snapshot público usa posição e esporte/elo quando o servidor expõe; ausente fica nulo', () => {
  const baseCard = {
    theme_id: null,
    visual: null,
    tier: null,
    level: null,
    qualifier: null,
    season_label: null,
    record: null,
    win_streak: 0,
    badges: [],
  };
  const withExtras = publicCardFields({
    user_id: 'u1',
    display_name: 'Ana',
    tag: '#AB12',
    relation: 'none',
    clan: null,
    card: {
      ...baseCard,
      position: 12.9,
      sport_name: 'Futevôlei',
      format_name: '2x2',
      op: 120,
      elo: 'COMPETIDOR',
      subdivision: 3,
      in_placement: false,
      placement_matches_played: 5,
      in_legend: false,
    },
  });
  assert.equal(withExtras.position, 12);
  assert.equal(withExtras.sportLabel, 'Futevôlei 2x2');
  assert.equal(withExtras.op, 120);
  assert.equal(withExtras.elo, 'COMPETIDOR');
  assert.equal(withExtras.subdivision, 3);
  assert.equal(withExtras.inPlacement, false);
  assert.equal(withExtras.placementMatchesPlayed, 5);
  assert.equal(withExtras.inLegend, false);
  const withoutExtras = publicCardFields({
    user_id: 'u1',
    display_name: 'Ana',
    tag: '#AB12',
    relation: 'none',
    clan: null,
    card: { ...baseCard, position: null },
  });
  assert.equal(withoutExtras.position, null);
  assert.equal(withoutExtras.sportLabel, null);
  assert.equal(withoutExtras.op, null);
  assert.equal(withoutExtras.elo, null);
  assert.equal(withoutExtras.subdivision, null);
  assert.equal(withoutExtras.inPlacement, null);
  assert.equal(withoutExtras.placementMatchesPlayed, null);
  assert.equal(withoutExtras.inLegend, null);
});

test('rótulo de esporte + formato não duplica o nome do esporte', () => {
  assert.equal(formatSportLabel('Futevôlei', '2x2'), 'Futevôlei 2x2');
  assert.equal(formatSportLabel('Futevôlei', 'Futevôlei 2x2'), 'Futevôlei 2x2');
  assert.equal(formatSportLabel('Vôlei', 'Vôlei de praia 2x2'), 'Vôlei de praia 2x2');
  assert.equal(formatSportLabel('Basquete', 'Basquete'), 'Basquete');
  assert.equal(formatSportLabel(null, '2x2'), '2x2');
  assert.equal(formatSportLabel('Futevôlei', null), 'Futevôlei');
  assert.equal(formatSportLabel(' ', ' '), null);
});

test('esporte principal vem de main_* ou do formato principal em profile.sports', () => {
  const sports = [
    {
      format_id: 'f1',
      sport_slug: 'futevolei',
      sport_name: 'Futevôlei',
      format_name: '2x2',
      level: 'intermediate',
      court_preference: 'ANY',
    },
    {
      format_id: 'f2',
      sport_slug: 'volei',
      sport_name: 'Vôlei',
      format_name: 'Vôlei de praia 2x2',
      level: 'advanced',
      court_preference: 'ANY',
    },
  ];
  assert.equal(
    profileMainSportLabel({
      main_format_id: 'f2',
      main_sport_name: 'Vôlei',
      main_format_name: 'Vôlei de praia 2x2',
      sports,
    }),
    'Vôlei de praia 2x2',
  );
  assert.equal(profileMainSportLabel({ main_format_id: 'f1', sports }), 'Futevôlei 2x2');
  assert.equal(profileMainSportLabel({ sports }), 'Futevôlei 2x2');
  assert.equal(profileMainSportLabel({ sports }, 'f2'), 'Vôlei de praia 2x2');
  assert.equal(profileMainSportLabel(null), null);
  assert.equal(profileMainSportLabel({ sports: [] }), null);
});

test('card público de temporada preserva o card canônico do servidor', () => {
  const fields = publicCardFields({
    user_id: 'u1',
    display_name: 'Ana',
    tag: '#AB12',
    relation: 'none',
    clan: null,
    card: {
      theme_id: 'ceu-preto',
      visual: null,
      tier: null,
      level: null,
      qualifier: null,
      season_label: null,
      record: null,
      win_streak: 0,
      badges: [],
    },
  });
  assert.equal(fields.themeId, 'ceu-preto');
});

test('tema removido no card público cai no card padrão', () => {
  const fields = publicCardFields({
    user_id: 'u1',
    display_name: 'Ana',
    tag: '#AB12',
    relation: 'none',
    clan: null,
    card: {
      theme_id: 'golden-hour',
      visual: null,
      tier: null,
      level: null,
      qualifier: null,
      season_label: 'T4 2026',
      progress: null,
      record: null,
      win_streak: 0,
      badges: [],
    },
  });
  assert.equal(fields.themeId, 'noite-quadra');
});

test('quadros do cartão usam só as insígnias equipadas, na ordem do slot', () => {
  const badges = [
    {
      badge_id: '1',
      code: 'a',
      name: 'Sem slot',
      kind: 'match',
      equipped_slot: null,
      awarded_at: '',
    },
    { badge_id: '2', code: 'b', name: 'Segunda', kind: 'match', equipped_slot: 2, awarded_at: '' },
    {
      badge_id: '3',
      code: 'c',
      name: 'Primeira',
      kind: 'founder',
      equipped_slot: 1,
      awarded_at: '',
    },
    { badge_id: '4', code: 'd', name: 'Terceira', kind: 'clan', equipped_slot: 3, awarded_at: '' },
    { badge_id: '5', code: 'e', name: 'Quarta', kind: 'other', equipped_slot: 4, awarded_at: '' },
  ];
  assert.deepEqual(equippedBadgeNames(badges), ['Primeira', 'Segunda', 'Terceira']);
  assert.deepEqual(
    equippedBadges(badges).map((badge) => badge.badge_id),
    ['3', '2', '4'],
  );
  assert.deepEqual(equippedBadgeNames(null), []);
});
