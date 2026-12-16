import assert from 'node:assert/strict';
import test from 'node:test';

import { dark, light } from './theme.ts';
import {
  CARD_THEME_IDS,
  CARD_THEMES,
  cardThemeArtwork,
  cardThemeById,
  cardThemeErrorState,
  cardThemeForItemCode,
  cardThemeName,
  cardThemeUnlockHint,
  contrastRatio,
  DEFAULT_CARD_THEME_ID,
  isCardThemeId,
  isCardThemeLocked,
  isCardThemeSelectable,
  isThemeId,
  normalizeOwnedThemeIds,
  resolveAppliedCardTheme,
  resolveCardThemeAppearance,
  resolveCardThemeId,
  selectableCardThemeIds,
  SEASON_CARD_THEME_IDS,
  themeById,
  themes,
} from './themes.ts';

const paletteKeys = Object.keys(light).sort();
const expectedIds = [
  'claro',
  'escuro',
  'noite-quadra',
  'golden-hour',
  'dia-de-jogo',
  'ceu-vermelho',
  'ceu-claro',
];
const expectedArts = ['noite-quadra', 'golden-hour', 'dia-de-jogo', 'ceu-vermelho', 'ceu-claro'];
const expectedCardIds = [
  'noite-quadra',
  'basquete',
  'praia-sunset',
  'futebol',
  'ceu-branco',
  'volei',
  'ceu-preto',
];
const legacyCardIds = [
  'sem-arte',
  'golden-hour',
  'dia-de-jogo',
  'ceu-vermelho',
  'ceu-claro',
  'claro',
  'escuro',
  'tema-desconhecido',
  '',
  null,
  undefined,
  7,
];

test('catálogo cobre claro, escuro e as cinco artes', () => {
  assert.deepEqual(
    themes.map((theme) => theme.id),
    expectedIds,
  );
  assert.equal(new Set(expectedIds).size, expectedIds.length);
});

test('todos os temas têm a paleta completa em hex', () => {
  for (const theme of themes) {
    assert.equal(typeof theme.name, 'string');
    assert.ok(theme.name.length > 0, `${theme.id} sem nome`);
    assert.equal(typeof theme.dark, 'boolean', `${theme.id} sem dark`);
    assert.ok(expectedArts.includes(theme.art), `${theme.id} aponta para arte desconhecida`);
    assert.deepEqual(
      Object.keys(theme.palette).sort(),
      paletteKeys,
      `${theme.id} com chaves erradas`,
    );
    for (const key of paletteKeys) {
      assert.match(
        theme.palette[key],
        /^#[0-9A-F]{6}$/i,
        `${theme.id}.${key} não é hex de 6 dígitos`,
      );
    }
  }
});

test('texto e marca têm contraste mínimo de 4,5 em todos os temas', () => {
  for (const theme of themes) {
    const { palette } = theme;
    assert.ok(
      contrastRatio(palette.ink, palette.bg) >= 4.5,
      `${theme.id}: ink sobre bg = ${contrastRatio(palette.ink, palette.bg)}`,
    );
    assert.ok(
      contrastRatio(palette.ink, palette.surface) >= 4.5,
      `${theme.id}: ink sobre surface = ${contrastRatio(palette.ink, palette.surface)}`,
    );
    assert.ok(
      contrastRatio(palette.brandInk, palette.brand) >= 4.5,
      `${theme.id}: brandInk sobre brand = ${contrastRatio(palette.brandInk, palette.brand)}`,
    );
  }
});

test('cards de perfil: padrão + seis cards da temporada na ordem canônica', () => {
  assert.deepEqual(SEASON_CARD_THEME_IDS, [
    'basquete',
    'praia-sunset',
    'futebol',
    'ceu-branco',
    'volei',
    'ceu-preto',
  ]);
  assert.deepEqual(CARD_THEME_IDS, expectedCardIds);
  assert.deepEqual(
    CARD_THEMES.map((card) => card.id),
    expectedCardIds,
  );
  assert.equal(DEFAULT_CARD_THEME_ID, 'noite-quadra');
  const names = Object.fromEntries(CARD_THEMES.map((card) => [card.id, card.name]));
  assert.deepEqual(names, {
    'noite-quadra': 'Padrão',
    basquete: 'Basquete',
    'praia-sunset': 'Praia sunset',
    futebol: 'Futebol',
    'ceu-branco': 'Céu branco',
    volei: 'Vôlei',
    'ceu-preto': 'Céu preto',
  });
  const season = CARD_THEMES.filter((card) => card.id !== DEFAULT_CARD_THEME_ID);
  assert.deepEqual(
    season.map((card) => [card.id, card.level, card.track, card.itemCode]),
    [
      ['basquete', 2, 'free', 'card_basquete'],
      ['praia-sunset', 3, 'pass', 'card_praia_sunset'],
      ['futebol', 5, 'free', 'card_futebol'],
      ['ceu-branco', 7, 'pass', 'card_ceu_branco'],
      ['volei', 8, 'free', 'card_volei'],
      ['ceu-preto', 10, 'pass', 'card_ceu_preto'],
    ],
  );
  const defaultCard = cardThemeById(DEFAULT_CARD_THEME_ID);
  assert.equal(defaultCard.level, null);
  assert.equal(defaultCard.track, null);
  assert.equal(defaultCard.itemCode, null);
});

test('cada card tem paleta completa; o padrão não tem arte e os da temporada têm arte própria', () => {
  const defaultCard = cardThemeById(DEFAULT_CARD_THEME_ID);
  assert.equal(cardThemeArtwork(defaultCard), null);
  const season = CARD_THEMES.filter((card) => card.id !== DEFAULT_CARD_THEME_ID);
  for (const card of season) {
    assert.equal(cardThemeArtwork(card), card.art);
  }
  const arts = season.map((card) => card.art);
  assert.equal(
    arts.every((art) => typeof art === 'string' && art.length > 0),
    true,
  );
  assert.equal(new Set(arts).size, arts.length);
  assert.equal(new Set(arts).size, 6);
  for (const card of CARD_THEMES) {
    assert.equal(typeof card.name, 'string');
    assert.ok(card.name.length > 0, `${card.id} sem nome`);
    assert.equal(typeof card.dark, 'boolean', `${card.id} sem dark`);
    assert.deepEqual(
      Object.keys(card.palette).sort(),
      paletteKeys,
      `${card.id} com chaves erradas`,
    );
    for (const key of paletteKeys) {
      assert.match(
        card.palette[key],
        /^#[0-9A-F]{6}$/i,
        `${card.id}.${key} não é hex de 6 dígitos`,
      );
    }
    const { palette } = card;
    assert.ok(
      contrastRatio(palette.ink, palette.bg) >= 4.5,
      `${card.id}: ink sobre bg = ${contrastRatio(palette.ink, palette.bg)}`,
    );
    assert.ok(
      contrastRatio(palette.ink, palette.surface) >= 4.5,
      `${card.id}: ink sobre surface = ${contrastRatio(palette.ink, palette.surface)}`,
    );
    assert.ok(
      contrastRatio(palette.brandInk, palette.brand) >= 4.5,
      `${card.id}: brandInk sobre brand = ${contrastRatio(palette.brandInk, palette.brand)}`,
    );
    const artText = card.dark ? palette.onInk : palette.ink;
    const artMuted = card.dark ? palette.softOnInk : palette.muted;
    assert.ok(
      contrastRatio(artText, palette.bg) >= 4.5,
      `${card.id}: texto sobre bg = ${contrastRatio(artText, palette.bg)}`,
    );
    assert.ok(
      contrastRatio(artMuted, palette.bg) >= 4.5,
      `${card.id}: texto secundário sobre bg = ${contrastRatio(artMuted, palette.bg)}`,
    );
  }
  assert.equal(cardThemeById('ceu-branco').dark, false);
  for (const id of ['basquete', 'praia-sunset', 'futebol', 'volei', 'ceu-preto']) {
    assert.equal(cardThemeById(id).dark, true, `${id} deveria ser escuro`);
  }
});

test('card padrão usa a paleta claro/escuro do app e nunca arte; temporada mantém a própria', () => {
  const lightAppearance = resolveCardThemeAppearance(DEFAULT_CARD_THEME_ID, {
    palette: light,
    dark: false,
  });
  assert.equal(lightAppearance.isDefault, true);
  assert.equal(lightAppearance.art, null);
  assert.equal(lightAppearance.palette, light);
  assert.equal(lightAppearance.dark, false);
  const darkAppearance = resolveCardThemeAppearance(null, { palette: dark, dark: true });
  assert.equal(darkAppearance.card.id, DEFAULT_CARD_THEME_ID);
  assert.equal(darkAppearance.art, null);
  assert.equal(darkAppearance.palette, dark);
  assert.equal(darkAppearance.dark, true);
  const seasonAppearance = resolveCardThemeAppearance('ceu-branco', {
    palette: dark,
    dark: true,
  });
  assert.equal(seasonAppearance.isDefault, false);
  assert.equal(seasonAppearance.art, 'ceu-branco');
  assert.equal(seasonAppearance.dark, false);
  assert.equal(seasonAppearance.palette.bg, cardThemeById('ceu-branco').palette.bg);
});

test('themeById cai no claro quando o id é desconhecido', () => {
  const fallback = themeById('tema-que-nao-existe');
  assert.equal(fallback.id, 'claro');
  assert.equal(fallback.palette, light);
  assert.equal(themeById('noite-quadra').id, 'noite-quadra');
});

test('isThemeId valida apenas ids do catálogo', () => {
  assert.equal(isThemeId('ceu-vermelho'), true);
  assert.equal(isThemeId('claro'), true);
  assert.equal(isThemeId('nope'), false);
  assert.equal(isThemeId(null), false);
  assert.equal(isThemeId(7), false);
});

test('isCardThemeId aceita padrão + seis cards e recusa legados/desconhecidos', () => {
  for (const id of expectedCardIds) {
    assert.equal(isCardThemeId(id), true, id);
    assert.equal(resolveCardThemeId(id), id, id);
  }
  for (const value of legacyCardIds) {
    assert.equal(isCardThemeId(value), false, `isCardThemeId(${String(value)})`);
    assert.equal(
      resolveCardThemeId(value),
      DEFAULT_CARD_THEME_ID,
      `resolveCardThemeId(${String(value)})`,
    );
  }
});

test('cardThemeById e cardThemeName caem no padrão para qualquer id antigo', () => {
  assert.equal(cardThemeName(DEFAULT_CARD_THEME_ID), 'Padrão');
  assert.equal(cardThemeById(DEFAULT_CARD_THEME_ID).id, DEFAULT_CARD_THEME_ID);
  assert.equal(cardThemeArtwork(cardThemeById(DEFAULT_CARD_THEME_ID)), null);
  assert.equal(cardThemeById('basquete').art, 'basquete');
  assert.equal(cardThemeById('basquete').name, 'Basquete');
  assert.equal(cardThemeName('ceu-branco'), 'Céu branco');
  assert.equal(cardThemeById(null).id, DEFAULT_CARD_THEME_ID);
  assert.equal(cardThemeById(undefined).id, DEFAULT_CARD_THEME_ID);
  assert.equal(cardThemeById('sem-arte').id, DEFAULT_CARD_THEME_ID);
  assert.equal(cardThemeById('golden-hour').id, DEFAULT_CARD_THEME_ID);
  assert.equal(cardThemeById('claro').id, DEFAULT_CARD_THEME_ID);
  assert.equal(cardThemeById('tema-desconhecido').id, DEFAULT_CARD_THEME_ID);
});

test('owned_theme_ids filtra desconhecidos/legados e ordena canonicamente', () => {
  assert.deepEqual(normalizeOwnedThemeIds(null), []);
  assert.deepEqual(normalizeOwnedThemeIds(undefined), []);
  assert.deepEqual(normalizeOwnedThemeIds([]), []);
  assert.deepEqual(
    normalizeOwnedThemeIds([
      'ceu-preto',
      'sem-arte',
      'volei',
      'noite-quadra',
      'basquete',
      'basquete',
      'golden-hour',
      'claro',
      'ceu-branco',
      'futebol',
      'praia-sunset',
      7,
    ]),
    ['basquete', 'praia-sunset', 'futebol', 'ceu-branco', 'volei', 'ceu-preto'],
  );
  assert.deepEqual(normalizeOwnedThemeIds(['praia-sunset', 'basquete']), [
    'basquete',
    'praia-sunset',
  ]);
});

test('selecionáveis: padrão sempre disponível; da temporada exige posse', () => {
  assert.deepEqual(selectableCardThemeIds([]), ['noite-quadra']);
  assert.deepEqual(selectableCardThemeIds(['ceu-preto', 'basquete']), [
    'noite-quadra',
    'basquete',
    'ceu-preto',
  ]);
  assert.equal(isCardThemeSelectable('noite-quadra', []), true);
  assert.equal(isCardThemeLocked('noite-quadra', []), false);
  assert.equal(isCardThemeSelectable('basquete', ['basquete']), true);
  assert.equal(isCardThemeLocked('basquete', ['basquete']), false);
  assert.equal(isCardThemeSelectable('basquete', []), false);
  assert.equal(isCardThemeLocked('basquete', []), true);
  assert.equal(isCardThemeSelectable('volei', ['basquete']), false);
  assert.equal(isCardThemeLocked('volei', ['basquete']), true);
  // id legado/desconhecido no array não habilita nenhum card.
  assert.equal(isCardThemeSelectable('basquete', ['sem-arte', 'claro']), false);
});

test('card aplicado usa theme_id do servidor; posse só habilita o seletor', () => {
  assert.equal(
    resolveAppliedCardTheme({ themeId: 'basquete', ownedThemeIds: ['basquete'] }),
    'basquete',
  );
  assert.equal(
    resolveAppliedCardTheme({ themeId: null, ownedThemeIds: ['basquete'] }),
    'noite-quadra',
  );
  assert.equal(resolveAppliedCardTheme({ themeId: 'golden-hour' }), 'noite-quadra');
  assert.equal(resolveAppliedCardTheme({ themeId: 'sem-arte' }), 'noite-quadra');
  assert.equal(resolveAppliedCardTheme({ themeId: 'desconhecido' }), 'noite-quadra');
  // Backend garante consistência; se vier um card canônico aplicado fora da
  // lista de posse, o render segue o servidor, mas o seletor não o habilita.
  assert.equal(resolveAppliedCardTheme({ themeId: 'volei', ownedThemeIds: [] }), 'volei');
  assert.equal(isCardThemeSelectable('volei', []), false);
});

test('item_code da trilha encontra o card e o texto de bloqueio usa o nível', () => {
  const expected = {
    card_basquete: 'basquete',
    card_praia_sunset: 'praia-sunset',
    card_futebol: 'futebol',
    card_ceu_branco: 'ceu-branco',
    card_volei: 'volei',
    card_ceu_preto: 'ceu-preto',
  };
  for (const [itemCode, id] of Object.entries(expected)) {
    assert.equal(cardThemeForItemCode(itemCode).id, id);
  }
  assert.equal(cardThemeForItemCode('badge_fundador'), null);
  assert.equal(cardThemeForItemCode(null), null);
  assert.equal(cardThemeForItemCode(undefined), null);
  assert.equal(cardThemeUnlockHint(cardThemeById('basquete')), 'Conquiste na temporada · Nível 2');
  assert.equal(
    cardThemeUnlockHint(cardThemeById('ceu-preto')),
    'Conquiste na temporada · Nível 10',
  );
});

test('erro theme_locked vira estado de UI amigável, sem código cru', () => {
  const locked = cardThemeErrorState({ status: 400, code: 'theme_locked' });
  assert.equal(locked.kind, 'theme_locked');
  assert.equal(locked.locked, true);
  assert.equal(locked.refreshProfile, true);
  assert.ok(locked.message.length > 0);
  assert.equal(locked.message.includes('theme_locked'), false);
  assert.equal(cardThemeErrorState('theme_locked').kind, 'theme_locked');

  const invalid = cardThemeErrorState({ status: 400, code: 'invalid_theme' });
  assert.equal(invalid.kind, 'invalid_theme');
  assert.equal(invalid.locked, false);
  assert.equal(invalid.refreshProfile, true);
  assert.equal(invalid.message.includes('invalid_theme'), false);

  const offline = cardThemeErrorState({ status: 0, code: 'network_unavailable' });
  assert.equal(offline.kind, 'offline');
  assert.equal(offline.refreshProfile, false);
  assert.equal(cardThemeErrorState({ code: 'request_timeout' }).kind, 'offline');

  const unknown = cardThemeErrorState({ status: 500, code: 'request_failed' });
  assert.equal(unknown.kind, 'unknown');
  assert.equal(unknown.locked, false);
  assert.equal(unknown.refreshProfile, true);
  assert.equal(cardThemeErrorState(null).kind, 'unknown');
  assert.equal(cardThemeErrorState({ status: 422 }).message.includes('422'), false);
});

test('card padrão é uma arte do catálogo e tema claro/escuro segue funcionando', () => {
  assert.equal(isCardThemeId(DEFAULT_CARD_THEME_ID), true);
  assert.equal(themeById(DEFAULT_CARD_THEME_ID).id, DEFAULT_CARD_THEME_ID);
  assert.equal(themeById(DEFAULT_CARD_THEME_ID).art, 'noite-quadra');
  assert.equal(themeById('claro').dark, false);
  assert.equal(themeById('claro').palette.bg, light.bg);
  assert.equal(themeById('escuro').dark, true);
  assert.equal(themeById('escuro').palette.bg, dark.bg);
  assert.equal(isThemeId('claro'), true);
  assert.equal(isThemeId('escuro'), true);
});

test('contrastRatio é pura e segue a escala WCAG', () => {
  assert.equal(contrastRatio('#FFFFFF', '#000000'), 21);
  assert.equal(contrastRatio('#000000', '#000000'), 1);
  assert.equal(contrastRatio('#000', '#fff'), 21);
});
