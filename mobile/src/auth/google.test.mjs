import assert from 'node:assert/strict';
import test from 'node:test';

import { readGoogleAuthConfig } from './config.ts';
import { googleIdTokenFromResponse } from './google.ts';

test('Google Auth só habilita com flag e client IDs Android/Web públicos', () => {
  assert.deepEqual(readGoogleAuthConfig({}), {
    enabled: false,
    androidClientId: null,
    webClientId: null,
  });
  assert.equal(readGoogleAuthConfig({ EXPO_PUBLIC_GOOGLE_AUTH_ENABLED: 'true' }).enabled, false);
  assert.equal(
    readGoogleAuthConfig({
      EXPO_PUBLIC_GOOGLE_AUTH_ENABLED: 'true',
      EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID: 'android.apps.googleusercontent.com',
    }).enabled,
    false,
  );
  const configured = readGoogleAuthConfig({
    EXPO_PUBLIC_GOOGLE_AUTH_ENABLED: 'true',
    EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID: '  android.apps.googleusercontent.com  ',
    EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'web.apps.googleusercontent.com',
  });
  assert.deepEqual(configured, {
    enabled: true,
    androidClientId: 'android.apps.googleusercontent.com',
    webClientId: 'web.apps.googleusercontent.com',
  });
  assert.equal(
    readGoogleAuthConfig({
      EXPO_PUBLIC_GOOGLE_AUTH_ENABLED: 'false',
      EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID: 'android.apps.googleusercontent.com',
      EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'web.apps.googleusercontent.com',
    }).enabled,
    false,
  );
});

test('extrai ID token do retorno implícito ou da troca automática do Google', () => {
  assert.equal(googleIdTokenFromResponse({ params: { id_token: ' id-token-1 ' } }), 'id-token-1');
  assert.equal(
    googleIdTokenFromResponse({
      params: {},
      authentication: { idToken: ' id-token-2 ' },
    }),
    'id-token-2',
  );
  assert.equal(googleIdTokenFromResponse({ params: { id_token: '   ' } }), null);
  assert.equal(googleIdTokenFromResponse({ params: {} }), null);
  assert.equal(googleIdTokenFromResponse(null), null);
});
