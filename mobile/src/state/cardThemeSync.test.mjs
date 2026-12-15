import assert from 'node:assert/strict';
import test from 'node:test';

import { decideCardThemeSelection, decideCardThemeSync } from './cardThemeSync.ts';

test('perfil do servidor aplica card canônico e posse filtrada/ordenada', () => {
  assert.deepEqual(
    decideCardThemeSync({
      serverThemeId: 'basquete',
      serverOwnedThemeIds: ['ceu-preto', 'basquete', 'sem-arte', 'noite-quadra'],
      localCardThemeId: 'golden-hour',
    }),
    {
      kind: 'apply',
      cardThemeId: 'basquete',
      ownedThemeIds: ['basquete', 'ceu-preto'],
    },
  );
  assert.deepEqual(
    decideCardThemeSync({
      serverThemeId: 'ceu-branco',
      serverOwnedThemeIds: [],
    }),
    {
      kind: 'apply',
      cardThemeId: 'ceu-branco',
      ownedThemeIds: [],
    },
  );
});

test('theme_id nulo/legado cai no padrão sem upload; posse vem do servidor', () => {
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
      decideCardThemeSync({
        serverThemeId,
        serverOwnedThemeIds: ['volei'],
        localCardThemeId: 'sem-arte',
        pendingUpload: true,
      }),
      { kind: 'apply', cardThemeId: 'noite-quadra', ownedThemeIds: ['volei'] },
      String(serverThemeId),
    );
  }
});

test('owned_theme_ids ausente em cache antigo não inventa posse', () => {
  assert.deepEqual(decideCardThemeSync({ serverThemeId: 'futebol' }), {
    kind: 'apply',
    cardThemeId: 'futebol',
    ownedThemeIds: [],
  });
  assert.deepEqual(decideCardThemeSync({ serverThemeId: null }), {
    kind: 'apply',
    cardThemeId: 'noite-quadra',
    ownedThemeIds: [],
  });
});

test('pendência ou cache antigos nunca viram upload', () => {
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
    assert.deepEqual(decision, {
      kind: 'apply',
      cardThemeId: 'noite-quadra',
      ownedThemeIds: [],
    });
    assert.notEqual(decision.kind, 'upload');
  }
});

test('sem resposta do servidor mantém o estado atual', () => {
  assert.deepEqual(
    decideCardThemeSync({ serverThemeId: undefined, localCardThemeId: 'sem-arte' }),
    { kind: 'keep' },
  );
  assert.deepEqual(decideCardThemeSync({ serverThemeId: undefined, pendingUpload: true }), {
    kind: 'keep',
  });
});

test('troca só aplica o theme_id confirmado pelo servidor', () => {
  const applied = decideCardThemeSelection({
    currentCardThemeId: 'noite-quadra',
    requestedCardThemeId: 'basquete',
    ownedThemeIds: ['basquete'],
    outcome: { ok: true, themeId: 'basquete' },
  });
  assert.deepEqual(applied, {
    kind: 'applied',
    cardThemeId: 'basquete',
    serverThemeId: 'basquete',
    ownedThemeIds: ['basquete'],
    error: null,
    refreshProfile: false,
  });

  // O servidor manda: se a resposta confirmar outro valor, o estado segue ele.
  const serverWins = decideCardThemeSelection({
    currentCardThemeId: 'basquete',
    requestedCardThemeId: 'volei',
    ownedThemeIds: ['basquete', 'volei'],
    outcome: { ok: true, themeId: 'futebol' },
  });
  assert.equal(serverWins.kind, 'applied');
  assert.equal(serverWins.cardThemeId, 'futebol');
  assert.equal(serverWins.serverThemeId, 'futebol');

  // `null` confirmado (voltar ao padrão) aplica o card padrão.
  const reset = decideCardThemeSelection({
    currentCardThemeId: 'basquete',
    requestedCardThemeId: 'noite-quadra',
    ownedThemeIds: ['basquete'],
    outcome: { ok: true, themeId: null },
  });
  assert.equal(reset.kind, 'applied');
  assert.equal(reset.cardThemeId, 'noite-quadra');
  assert.equal(reset.serverThemeId, null);
});

test('theme_locked mantém o card anterior, remove o card recusado da posse e pede refetch', () => {
  const decision = decideCardThemeSelection({
    currentCardThemeId: 'basquete',
    requestedCardThemeId: 'ceu-preto',
    ownedThemeIds: ['basquete', 'ceu-preto', 'volei'],
    outcome: { ok: false, status: 400, code: 'theme_locked' },
  });
  assert.equal(decision.kind, 'reverted');
  assert.equal(decision.cardThemeId, 'basquete');
  assert.deepEqual(decision.ownedThemeIds, ['basquete', 'volei']);
  assert.equal(decision.error.kind, 'theme_locked');
  assert.equal(decision.error.locked, true);
  assert.equal(decision.refreshProfile, true);
  assert.ok(decision.error.message.length > 0);
  assert.equal(decision.error.message.includes('theme_locked'), false);
});

test('outros erros mantêm card e posse, com mensagem amigável e refetch conforme o caso', () => {
  const invalid = decideCardThemeSelection({
    currentCardThemeId: 'volei',
    requestedCardThemeId: 'sem-arte',
    ownedThemeIds: ['volei'],
    outcome: { ok: false, status: 400, code: 'invalid_theme' },
  });
  assert.equal(invalid.kind, 'reverted');
  assert.equal(invalid.cardThemeId, 'volei');
  assert.deepEqual(invalid.ownedThemeIds, ['volei']);
  assert.equal(invalid.error.kind, 'invalid_theme');
  assert.equal(invalid.refreshProfile, true);
  assert.equal(invalid.error.message.includes('invalid_theme'), false);

  const offline = decideCardThemeSelection({
    currentCardThemeId: 'basquete',
    requestedCardThemeId: 'futebol',
    ownedThemeIds: ['basquete', 'futebol'],
    outcome: { ok: false, status: 0, code: 'network_unavailable' },
  });
  assert.equal(offline.kind, 'reverted');
  assert.equal(offline.cardThemeId, 'basquete');
  assert.deepEqual(offline.ownedThemeIds, ['basquete', 'futebol']);
  assert.equal(offline.error.kind, 'offline');
  assert.equal(offline.refreshProfile, false);

  const unknown = decideCardThemeSelection({
    currentCardThemeId: 'noite-quadra',
    requestedCardThemeId: 'basquete',
    ownedThemeIds: [],
    outcome: { ok: false, status: 500, code: 'request_failed' },
  });
  assert.equal(unknown.kind, 'reverted');
  assert.equal(unknown.cardThemeId, 'noite-quadra');
  assert.deepEqual(unknown.ownedThemeIds, []);
  assert.equal(unknown.error.kind, 'unknown');
  assert.equal(unknown.refreshProfile, true);
  assert.equal(unknown.error.message.includes('500'), false);
});
