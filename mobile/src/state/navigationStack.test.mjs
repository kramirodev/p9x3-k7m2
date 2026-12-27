import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  PRE_LOGIN_ROUTES,
  createStackEntry,
  parentChain,
  popToEntry,
  preservePostLoginStack,
  resetTabStack,
  resolveAuthTransitionStacks,
  sameParams,
  shouldPush,
} from './navigationStack.ts';

test('cada entrada da pilha recebe uid próprio, mesmo com id/params iguais', () => {
  const first = createStackEntry('queue-search');
  const second = createStackEntry('queue-search');
  assert.notEqual(first.uid, second.uid);
  assert.equal(first.id, second.id);
  assert.deepEqual(first.params, second.params);
});

test('go para o mesmo topo não empilha', () => {
  const top = createStackEntry('queue-search', {});
  assert.equal(shouldPush(top, 'queue-search', {}), false);
  assert.equal(shouldPush(top, 'queue-search', { from: 'queue' }), true);
  assert.equal(shouldPush(top, 'queue', {}), true);
});

test('comparação de params não depende da ordem das chaves', () => {
  assert.equal(sameParams({ a: '1', b: 2 }, { b: 2, a: '1' }), true);
  assert.equal(sameParams({ a: '1' }, { a: '2' }), false);
  assert.equal(sameParams({ a: '1' }, { a: '1', b: null }), false);
  assert.equal(sameParams({}, {}), true);
});

test('pilha vazia sempre permite a primeira entrada', () => {
  assert.equal(shouldPush(null, 'home'), true);
  assert.equal(shouldPush(undefined, 'home'), true);
});

test('rota global empilha a origem, da raiz até a tela', () => {
  const parents = {
    'season-track': 'season',
    season: 'home',
  };
  const parentOf = (route) => parents[route];
  assert.deepEqual(parentChain('season-track', parentOf), ['home', 'season']);
  assert.deepEqual(parentChain('season', parentOf), ['home']);
  assert.deepEqual(parentChain('home', parentOf), []);
});

test('selecionar outra aba reseta a aba destino para a raiz sem tocar nas demais', () => {
  const stacks = {
    jogar: [createStackEntry('home')],
    perfil: [
      createStackEntry('profile-me'),
      createStackEntry('profile-public'),
      createStackEntry('insignias'),
    ],
    social: [createStackEntry('friends'), createStackEntry('friend-chat')],
  };
  const next = resetTabStack(stacks, 'perfil', 'profile-me');
  assert.deepEqual(
    next.perfil.map((entry) => entry.id),
    ['profile-me'],
  );
  assert.equal(next.jogar, stacks.jogar);
  assert.equal(next.social, stacks.social);
  assert.deepEqual(
    stacks.perfil.map((entry) => entry.id),
    ['profile-me', 'profile-public', 'insignias'],
  );
});

test('selecionar a aba atual também reseta a pilha para a raiz', () => {
  const stacks = {
    jogar: [createStackEntry('home'), createStackEntry('season')],
    perfil: [createStackEntry('profile-me'), createStackEntry('insignias')],
  };
  const next = resetTabStack(stacks, 'jogar', 'home');
  assert.deepEqual(
    next.jogar.map((entry) => entry.id),
    ['home'],
  );
  assert.deepEqual(next.jogar[0].params, {});
  assert.equal(next.perfil, stacks.perfil);
});

test('popToEntry volta para a fila que abriu região/CEP e corta as telas do meio', () => {
  const stack = [
    createStackEntry('home'),
    createStackEntry('queue', { mode: 'casual' }),
    createStackEntry('region'),
    createStackEntry('region-cep'),
  ];
  const back = popToEntry(stack, 'queue');
  assert.deepEqual(
    back?.map((entry) => entry.id),
    ['home', 'queue'],
  );
  // A entrada original (uid/params) é preservada para manter o rascunho do passo 4.
  assert.equal(back?.[1].uid, stack[1].uid);
  assert.deepEqual(back?.[1].params, { mode: 'casual' });

  assert.equal(popToEntry(stack, 'queue', { mode: 'casual' })?.length, 2);
  assert.equal(popToEntry(stack, 'queue', { mode: 'ranked' }), null);
  assert.equal(popToEntry(stack, 'lobby-view'), null);
  // Já no topo: devolve a mesma pilha, sem duplicar.
  assert.deepEqual(popToEntry(stack, 'region-cep'), stack);
});

test('cadeia de parent ignora ciclo e pai fora do registro', () => {
  const cyclic = { a: 'b', b: 'a' };
  assert.deepEqual(
    parentChain('a', (route) => cyclic[route]),
    ['b'],
  );

  const registered = new Set(['explore', 'network']);
  const parents = { network: 'explore', explore: 'sumiu' };
  const parentOf = (route) =>
    registered.has(route) && parents[route] && registered.has(parents[route])
      ? parents[route]
      : undefined;
  assert.deepEqual(parentChain('network', parentOf), ['explore']);
  assert.deepEqual(parentChain('explore', parentOf), []);
});

const signedInStacks = () => ({
  jogar: [createStackEntry('home')],
  partidas: [createStackEntry('matches')],
  explorar: [createStackEntry('explore')],
  social: [createStackEntry('friends')],
  perfil: [createStackEntry('profile-me')],
});
const signedOutStacks = () => ({
  ...signedInStacks(),
  jogar: [createStackEntry('welcome')],
});

test('cadastro (Google e e-mail) preserva onboarding-1 ao a sessão nascer', () => {
  const onboardingStack = [createStackEntry('onboarding-1')];
  const previous = { ...signedOutStacks(), jogar: onboardingStack };
  const next = resolveAuthTransitionStacks({
    activeTabKey: 'jogar',
    signedIn: true,
    previous,
    signedInFallback: signedInStacks(),
    signedOutFallback: signedOutStacks(),
  });
  assert.deepEqual(
    next.jogar.map((entry) => entry.id),
    ['onboarding-1'],
  );
  // A entrada do onboarding é a mesma (uid preservado), não uma recriada.
  assert.equal(next.jogar[0].uid, onboardingStack[0].uid);
  // As demais abas continuam nas raízes do estado logado.
  assert.deepEqual(
    next.partidas.map((entry) => entry.id),
    ['matches'],
  );

  for (const route of ['onboarding-2', 'onboarding-3']) {
    const stack = [createStackEntry('onboarding-1'), createStackEntry(route)];
    assert.deepEqual(
      preservePostLoginStack(stack, [createStackEntry('home')]).map((entry) => entry.id),
      ['onboarding-1', route],
    );
  }
  for (const stack of [
    [createStackEntry('welcome'), createStackEntry('login'), createStackEntry('onboarding-1')],
    [
      createStackEntry('welcome'),
      createStackEntry('signup-email'),
      createStackEntry('email-code'),
      createStackEntry('signup-password'),
      createStackEntry('onboarding-1'),
    ],
    [
      createStackEntry('welcome'),
      createStackEntry('signup-google'),
      createStackEntry('onboarding-1'),
    ],
  ]) {
    assert.deepEqual(
      preservePostLoginStack(stack, [createStackEntry('home')]).map((entry) => entry.id),
      ['onboarding-1'],
      'rotas públicas abaixo do onboarding são descartadas',
    );
  }
});

test('login só usa home como fallback quando a pilha ainda é pública', () => {
  const fresh = signedInStacks();
  // Login normal: public stack before nav.reset('home') → fallback home.
  for (const ids of [
    ['welcome'],
    ['welcome', 'login'],
    ['welcome', 'login', 'login-email'],
    ['welcome', 'login', 'signup-google'],
    ['welcome', 'terms'],
  ]) {
    const next = resolveAuthTransitionStacks({
      activeTabKey: 'jogar',
      signedIn: true,
      previous: { ...signedOutStacks(), jogar: ids.map((id) => createStackEntry(id)) },
      signedInFallback: fresh,
      signedOutFallback: signedOutStacks(),
    });
    assert.deepEqual(
      next.jogar.map((entry) => entry.id),
      ['home'],
      ids.join(' > '),
    );
  }
  // nav.reset('home') já aplicado → preserva home (e não recria a pilha).
  const home = createStackEntry('home');
  const preserved = resolveAuthTransitionStacks({
    activeTabKey: 'jogar',
    signedIn: true,
    previous: { ...signedOutStacks(), jogar: [home] },
    signedInFallback: signedInStacks(),
    signedOutFallback: signedOutStacks(),
  });
  assert.equal(preserved.jogar[0], home);
  // Rota pós-login com documento público por cima continua inteira.
  const onboarding = createStackEntry('onboarding-1');
  const terms = createStackEntry('terms');
  assert.deepEqual(
    preservePostLoginStack([onboarding, terms], fresh.jogar).map((entry) => entry.id),
    ['onboarding-1', 'terms'],
  );
});

test('logout e expiração sempre voltam para welcome e limpam as abas', () => {
  const previous = {
    ...signedInStacks(),
    jogar: [createStackEntry('home'), createStackEntry('season')],
    perfil: [createStackEntry('profile-me'), createStackEntry('insignias')],
  };
  const next = resolveAuthTransitionStacks({
    activeTabKey: 'jogar',
    signedIn: false,
    previous,
    signedInFallback: signedInStacks(),
    signedOutFallback: signedOutStacks(),
  });
  assert.deepEqual(
    next.jogar.map((entry) => entry.id),
    ['welcome'],
  );
  assert.deepEqual(
    next.perfil.map((entry) => entry.id),
    ['profile-me'],
  );
  assert.equal(PRE_LOGIN_ROUTES.has('signup-google'), true);
  assert.equal(PRE_LOGIN_ROUTES.has('onboarding-1'), false);
});

test('Shell usa a transição de sessão preservando rotas pós-login e logout', () => {
  const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /resolveAuthTransitionStacks(?:<[^>]+>)?\(/);
  assert.match(app, /signedInFallback: createStacks\(true\)/);
  assert.match(app, /signedOutFallback: createStacks\(false\)/);
  assert.doesNotMatch(app, /setTabStacks\(createStacks\(signedIn\)\)/);
  assert.match(
    app,
    /app\.signOut\(\)\.then\(\(\) => \{[\s\S]{0,160}setTabStacks\(createStacks\(false\)\)/,
  );
});
