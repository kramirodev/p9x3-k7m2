import assert from 'node:assert/strict';
import test from 'node:test';

import { dark, light } from './theme.ts';
import {
  cardThemeName,
  contrastRatio,
  DEFAULT_CARD_THEME_ID,
  isCardThemeId,
  isThemeId,
  resolveCardThemeId,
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

test('só o card padrão é um card válido; temas removidos não são', () => {
  assert.equal(isCardThemeId(DEFAULT_CARD_THEME_ID), true);
  assert.equal(isCardThemeId('noite-quadra'), true);
  for (const value of [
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
  ]) {
    assert.equal(isCardThemeId(value), false, `isCardThemeId(${String(value)})`);
    assert.equal(
      resolveCardThemeId(value),
      DEFAULT_CARD_THEME_ID,
      `resolveCardThemeId(${String(value)})`,
    );
  }
});

test('nome do card no rodapé cai no padrão para qualquer tema antigo', () => {
  assert.equal(cardThemeName(DEFAULT_CARD_THEME_ID), 'Noite na quadra');
  assert.equal(cardThemeName(null), 'Noite na quadra');
  assert.equal(cardThemeName(undefined), 'Noite na quadra');
  assert.equal(cardThemeName('sem-arte'), 'Noite na quadra');
  assert.equal(cardThemeName('golden-hour'), 'Noite na quadra');
  assert.equal(cardThemeName('claro'), 'Noite na quadra');
  assert.equal(cardThemeName('tema-desconhecido'), 'Noite na quadra');
});

test('card padrão é uma arte do catálogo', () => {
  assert.equal(isCardThemeId(DEFAULT_CARD_THEME_ID), true);
  assert.equal(themeById(DEFAULT_CARD_THEME_ID).id, DEFAULT_CARD_THEME_ID);
  assert.equal(themeById(DEFAULT_CARD_THEME_ID).art, 'noite-quadra');
});

test('tema claro/escuro do app continua funcionando', () => {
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
