import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BETA_COURT_MODAL_ID,
  BETA_COURT_NOTICE,
  BETA_COURT_NOTICE_LONG,
  BETA_COURT_TITLE,
  BETA_LOBBY_POLL_COURT_NOTICE,
  betaCourtBlocked,
  betaCourtForSearch,
  betaLobbyPollOptionBlocked,
} from './betaCourt.ts';

test('beta só permite quadra pública na fila', () => {
  assert.equal(betaCourtBlocked('PUBLIC_ONLY'), false);
  assert.equal(betaCourtBlocked('PRIVATE_ONLY'), true);
  assert.equal(betaCourtBlocked('ANY'), true);
  assert.equal(betaCourtForSearch(), 'PUBLIC_ONLY');
});

test('votação do lobby mantém Particular visível, mas bloqueada no beta', () => {
  assert.equal(betaLobbyPollOptionBlocked({ is_public: true }), false);
  assert.equal(betaLobbyPollOptionBlocked({ is_public: false }), true);
  assert.equal(betaLobbyPollOptionBlocked({}), true);
  assert.match(BETA_LOBBY_POLL_COURT_NOTICE, /beta/i);
  assert.match(BETA_LOBBY_POLL_COURT_NOTICE, /pública/i);
  assert.match(BETA_LOBBY_POLL_COURT_NOTICE, /Particular/);
});

test('aviso da quadra explica a beta', () => {
  assert.match(BETA_COURT_NOTICE, /beta/i);
  assert.match(BETA_COURT_NOTICE, /quadra pública/i);
});

test('popup de quadra privada aponta o que chega em breve', () => {
  assert.equal(BETA_COURT_MODAL_ID, 'beta-court');
  assert.match(BETA_COURT_TITLE, /privada/i);
  assert.match(BETA_COURT_NOTICE_LONG, /quadras privadas/i);
  assert.match(BETA_COURT_NOTICE_LONG, /em breve/i);
  assert.doesNotMatch(BETA_COURT_NOTICE_LONG, /dinheiro|desabilitad/i);
});
