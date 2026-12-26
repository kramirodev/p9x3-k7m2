import assert from 'node:assert/strict';
import test from 'node:test';

import { expoProjectIdFrom, isExpoPushToken, pushPlatformFor } from './pushRegistration.ts';
import {
  getCurrentPushToken,
  pushRegistrationGeneration,
  setCurrentPushToken,
  takeCurrentPushTokenForLogout,
} from './pushTokenStore.ts';

test('aceita somente tokens do Expo Push Service', () => {
  assert.equal(isExpoPushToken('ExponentPushToken[abcDEF123_-]'), true);
  assert.equal(isExpoPushToken('ExpoPushToken[abcDEF123_-]'), true);
  // Tokens nativos crus de FCM/APNs não podem entrar no contrato do worker.
  assert.equal(isExpoPushToken('fcm-raw-device-token'), false);
  assert.equal(isExpoPushToken('APA91bHun4MxP5egoKMwt2KZFBaFUH-1RYqx'), false);
  assert.equal(isExpoPushToken('ExponentPushToken[]'), false);
  assert.equal(isExpoPushToken('ExponentPushToken[com espaco]'), false);
  assert.equal(isExpoPushToken(`ExpoPushToken[${'a'.repeat(250)}]`), false);
  assert.equal(isExpoPushToken(null), false);
  assert.equal(isExpoPushToken(123), false);
});

test('projectId vem do app config ou do easConfig, normalizado', () => {
  assert.equal(
    expoProjectIdFrom({ expoConfig: { extra: { eas: { projectId: '  proj-1  ' } } } }),
    'proj-1',
  );
  assert.equal(expoProjectIdFrom({ easConfig: { projectId: 'proj-2' } }), 'proj-2');
  assert.equal(
    expoProjectIdFrom({
      expoConfig: { extra: { eas: { projectId: 'proj-config' } } },
      easConfig: { projectId: 'proj-eas' },
    }),
    'proj-config',
  );
  assert.equal(expoProjectIdFrom({ expoConfig: { extra: {} } }), null);
  assert.equal(expoProjectIdFrom(null), null);
});

test('plataforma de registro cobre apenas Android e iOS', () => {
  assert.equal(pushPlatformFor('android'), 'android');
  assert.equal(pushPlatformFor('ios'), 'ios');
  assert.equal(pushPlatformFor('web'), null);
  assert.equal(pushPlatformFor('windows'), null);
});

test('logout invalida registros em andamento e devolve o token atual', () => {
  setCurrentPushToken('ExpoPushToken[abc]');
  const before = pushRegistrationGeneration();
  assert.equal(takeCurrentPushTokenForLogout(), 'ExpoPushToken[abc]');
  assert.equal(getCurrentPushToken(), null);
  assert.equal(pushRegistrationGeneration(), before + 1);
});
