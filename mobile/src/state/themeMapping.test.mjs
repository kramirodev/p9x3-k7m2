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

const cardIds = [
  'noite-quadra',
  'basquete',
  'praia-sunset',
  'futebol',
  'ceu-branco',
  'volei',
  'ceu-preto',
];

test('theme_id canônico do servidor vira o próprio card; legado cai no padrão', () => {
  for (const cardId of cardIds) {
    assert.equal(cardThemeIdFor(cardId), cardId);
  }
  for (const value of legacyThemeIds) {
    assert.equal(cardThemeIdFor(value), 'noite-quadra', String(value));
  }
});

test('resolver segue o theme_id canônico do servidor e ignora cache antigo', () => {
  for (const serverThemeId of cardIds) {
    for (const cachedCardThemeId of [...cardIds, ...legacyThemeIds]) {
      assert.equal(
        resolveCardTheme({ serverThemeId, cachedCardThemeId }),
        serverThemeId,
        `server=${serverThemeId} cache=${String(cachedCardThemeId)}`,
      );
    }
  }
  for (const serverThemeId of legacyThemeIds) {
    assert.equal(
      resolveCardTheme({ serverThemeId, cachedCardThemeId: 'basquete' }),
      'noite-quadra',
      String(serverThemeId),
    );
  }
});

test('sem resposta do servidor cai no padrão, nunca no cache local', () => {
  assert.equal(resolveCardTheme({}), 'noite-quadra');
  assert.equal(resolveCardTheme({ cachedCardThemeId: 'basquete' }), 'noite-quadra');
  assert.equal(resolveCardTheme({ cachedCardThemeId: 'ceu-preto' }), 'noite-quadra');
  assert.equal(resolveCardTheme({ cachedCardThemeId: 'ceu-vermelho' }), 'noite-quadra');
  assert.equal(resolveCardTheme({ cachedCardThemeId: 'sem-arte' }), 'noite-quadra');
  assert.equal(resolveCardTheme({ cachedCardThemeId: 'claro' }), 'noite-quadra');
  assert.equal(resolveCardTheme({ cachedCardThemeId: null }), 'noite-quadra');
});
