import assert from 'node:assert/strict';
import test from 'node:test';

import { decideCardThemeSync } from './cardThemeSync.ts';

test('card padrão no servidor aplica o card padrão sem upload', () => {
  assert.deepEqual(
    decideCardThemeSync({ serverThemeId: 'noite-quadra', localCardThemeId: 'golden-hour' }),
    { kind: 'apply', cardThemeId: 'noite-quadra' },
  );
});

test('tema removido no servidor cai no card padrão sem upload', () => {
  for (const serverThemeId of [
    'sem-arte',
    'golden-hour',
    'dia-de-jogo',
    'ceu-vermelho',
    'ceu-claro',
    'claro',
    'escuro',
    'arte-do-futuro',
    null,
  ]) {
    assert.deepEqual(
      decideCardThemeSync({ serverThemeId, localCardThemeId: 'sem-arte' }),
      { kind: 'apply', cardThemeId: 'noite-quadra' },
      String(serverThemeId),
    );
  }
});

test('pendência ou cache antigos nunca disparam upload de tema removido', () => {
  const decisions = [
    decideCardThemeSync({
      serverThemeId: 'golden-hour',
      localCardThemeId: 'sem-arte',
      pendingUpload: true,
    }),
    decideCardThemeSync({
      serverThemeId: null,
      localCardThemeId: 'ceu-claro',
      pendingUpload: true,
    }),
  ];
  for (const decision of decisions) {
    assert.deepEqual(decision, { kind: 'apply', cardThemeId: 'noite-quadra' });
    assert.notEqual(decision.kind, 'upload');
  }
});

test('sem resposta do servidor mantém o estado, que já é o card padrão', () => {
  assert.deepEqual(
    decideCardThemeSync({ serverThemeId: undefined, localCardThemeId: 'sem-arte' }),
    { kind: 'keep' },
  );
  assert.deepEqual(decideCardThemeSync({ serverThemeId: undefined, pendingUpload: true }), {
    kind: 'keep',
  });
});
