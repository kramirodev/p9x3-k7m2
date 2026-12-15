import assert from 'node:assert/strict';
import test from 'node:test';

import { cardThemeIdFor, resolveCardTheme } from './themeMapping.ts';

const legacyThemeIds = [
  'sem-arte',
  'golden-hour',
  'dia-de-jogo',
  'ceu-vermelho',
  'ceu-claro',
  'claro',
  'escuro',
  'arte-do-futuro',
  '',
  null,
  undefined,
];

test('qualquer theme_id do servidor, inclusive removido, vira o card padrão', () => {
  assert.equal(cardThemeIdFor('noite-quadra'), 'noite-quadra');
  for (const value of legacyThemeIds) {
    assert.equal(cardThemeIdFor(value), 'noite-quadra', String(value));
  }
});

test('resolver ignora servidor e cache antigos e sempre devolve o card padrão', () => {
  for (const serverThemeId of ['noite-quadra', ...legacyThemeIds]) {
    for (const cachedCardThemeId of legacyThemeIds) {
      assert.equal(
        resolveCardTheme({ serverThemeId, cachedCardThemeId }),
        'noite-quadra',
        `server=${String(serverThemeId)} cache=${String(cachedCardThemeId)}`,
      );
    }
  }
});

test('servidor sem resposta ainda cai no padrão, nunca no cache removido', () => {
  assert.equal(resolveCardTheme({}), 'noite-quadra');
  assert.equal(resolveCardTheme({ cachedCardThemeId: 'ceu-vermelho' }), 'noite-quadra');
  assert.equal(resolveCardTheme({ cachedCardThemeId: 'sem-arte' }), 'noite-quadra');
  assert.equal(resolveCardTheme({ cachedCardThemeId: 'claro' }), 'noite-quadra');
  assert.equal(resolveCardTheme({ cachedCardThemeId: null }), 'noite-quadra');
});
