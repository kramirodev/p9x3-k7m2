import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  SOCIAL_ART_HEIGHT,
  SOCIAL_ART_WIDTH,
  SOCIAL_HERO_HEIGHT,
  chatsSnapshotForToken,
  friendsInitialLoading,
  socialHeroGeometry,
} from './socialLayout.ts';
import {
  composePlayerQuery,
  friendActionFor,
  friendErrorCopy,
  playerHandle,
} from './socialState.ts';

test('consulta combina nome e tag, só a tag ou só o nome', () => {
  assert.equal(composePlayerQuery('ana', '#ab12'), 'ANA#AB12');
  assert.equal(composePlayerQuery('  Ana  ', 'ab12'), 'ANA#AB12');
  assert.equal(composePlayerQuery('', '#ab12'), '#AB12');
  assert.equal(composePlayerQuery('', 'ab12'), '#AB12');
  assert.equal(composePlayerQuery(' ana ', ''), 'ANA');
  assert.equal(composePlayerQuery('', ''), '');
});

test('tag é normalizada sem #, sem espaço e em maiúsculas', () => {
  assert.equal(composePlayerQuery('', ' #a b 1 '), '#AB1');
  assert.equal(composePlayerQuery('joao', '##ab12'), 'JOAO#AB12');
});

test('ação da linha deriva da relação do servidor', () => {
  assert.equal(friendActionFor('none'), 'add');
  assert.equal(friendActionFor('outgoing_request'), 'sent');
  assert.equal(friendActionFor('incoming_request'), 'accept');
  assert.equal(friendActionFor('friend'), 'friend');
  assert.equal(friendActionFor(null), 'add');
  assert.equal(friendActionFor('desconhecida'), 'add');
});

test('erros de amizade viram texto curto sem código cru', () => {
  assert.equal(friendErrorCopy('already_friends'), 'Vocês já são amigos.');
  assert.equal(friendErrorCopy('friend_request_exists'), 'O pedido já foi enviado.');
  assert.match(friendErrorCopy('incoming_friend_request'), /já enviou um pedido/);
  assert.match(friendErrorCopy('blocked_relationship'), /Não é possível/);
  assert.match(friendErrorCopy('rate_limited'), /Muitas ações/);
  assert.match(friendErrorCopy('user_not_found'), /não está mais disponível/);
  assert.equal(friendErrorCopy(''), 'Não foi possível agora. Tente de novo.');
  assert.equal(friendErrorCopy('codigo_novo'), 'Não foi possível agora. Tente de novo.');
  assert.doesNotMatch(friendErrorCopy('codigo_novo'), /codigo_novo/);
});

test('identidade exibe nome#tag sem duplicar #', () => {
  assert.equal(playerHandle('Ana', '#AB12'), 'Ana#AB12');
  assert.equal(playerHandle('Ana', 'AB12'), 'Ana#AB12');
  assert.equal(playerHandle(' Ana ', undefined), 'Ana');
  assert.equal(playerHandle(null, null), 'Jogador');
});

test('herói da Comunidade tem geometria determinística desde o primeiro frame', () => {
  for (const width of [320, 360, 390, 412, 480, 768]) {
    const hero = socialHeroGeometry(width);
    const expectedScale = Math.max(
      width / SOCIAL_ART_WIDTH,
      SOCIAL_HERO_HEIGHT / SOCIAL_ART_HEIGHT,
    );
    assert.equal(hero.width, width, 'largura real é a da janela (full-bleed no gutter)');
    assert.equal(hero.height, SOCIAL_HERO_HEIGHT, 'altura do herói não muda');
    assert.ok(Math.abs(hero.scale - expectedScale) < 1e-12);
    assert.ok(Math.abs(hero.artWidth - SOCIAL_ART_WIDTH * expectedScale) < 1e-9);
    assert.ok(Math.abs(hero.artHeight - SOCIAL_ART_HEIGHT * expectedScale) < 1e-9);
    assert.ok(Math.abs(hero.left - (width / 2 - 0.505 * hero.artWidth)) < 1e-9);
    assert.ok(Math.abs(hero.top - (SOCIAL_HERO_HEIGHT - hero.artHeight) / 2) < 1e-9);
    // Segunda chamada (como um re-render/onLayout) não desloca a arte.
    assert.deepEqual(socialHeroGeometry(width), hero);
  }
  // A largura inicial antiga (screenWidth + 40) deslocava a arte em 20 dp a 360.
  const phone = socialHeroGeometry(360);
  const oldInitial = socialHeroGeometry(400);
  assert.ok(Math.abs(phone.left - oldInitial.left) > 19.9, 'regressão do salto horizontal');

  const source = readFileSync(new URL('../screens/social.tsx', import.meta.url), 'utf8');
  const friendsSource = source.slice(
    source.indexOf('function Friends()'),
    source.indexOf('function AddFriend()'),
  );
  assert.ok(!friendsSource.includes('setHeroWidth'), 'herói sem segunda medição/estado');
  assert.ok(
    !friendsSource.includes('screenWidth + 40'),
    'largura inicial não é chute maior que a tela',
  );
});

test('Amigos só mostra esqueleto bloqueante antes da carga inicial da sessão', () => {
  assert.equal(friendsInitialLoading(false), true);
  assert.equal(friendsInitialLoading(true), false);
});

test('conversas em cache só são reaproveitadas para a mesma conta', () => {
  const chats = [{ chat_id: 'c1' }];
  const snapshot = { token: 'tok-a', chats, status: 'ready' };
  assert.deepEqual(chatsSnapshotForToken(snapshot, 'tok-a'), { chats, status: 'ready' });
  assert.deepEqual(chatsSnapshotForToken(snapshot, 'tok-b'), { chats: [], status: 'loading' });
  assert.deepEqual(chatsSnapshotForToken(snapshot, null), { chats: [], status: 'loading' });
  assert.deepEqual(chatsSnapshotForToken({ token: null, chats: [], status: 'loading' }, 'tok-a'), {
    chats: [],
    status: 'loading',
  });
});
