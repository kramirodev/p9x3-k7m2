import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { readGoogleAuthConfig } from './config.ts';
import { googleIdTokenFromResponse, googleSignInAvailable } from './google.ts';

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

test('botão nativo só aparece no Android configurado fora do Expo Go', () => {
  assert.equal(
    googleSignInAvailable({ platform: 'android', enabled: true, isExpoGo: false }),
    true,
  );
  assert.equal(
    googleSignInAvailable({ platform: 'android', enabled: true, isExpoGo: true }),
    false,
  );
  assert.equal(
    googleSignInAvailable({ platform: 'android', enabled: false, isExpoGo: false }),
    false,
  );
  assert.equal(googleSignInAvailable({ platform: 'ios', enabled: true, isExpoGo: false }), false);
});

test('build Android declara o scheme do redirect OAuth e mantém o deep link joga', () => {
  const appJson = JSON.parse(readFileSync(new URL('../../app.json', import.meta.url), 'utf8'));
  const schemes = (value) => (Array.isArray(value) ? value : value ? [value] : []);
  assert.equal(appJson.expo.android?.package, 'com.jogaapp.mobile');
  assert.ok(schemes(appJson.expo.scheme).includes('joga'));
  assert.ok(schemes(appJson.expo.android?.scheme).includes('com.jogaapp.mobile'));
});

test('assetlinks publicado usa o pacote e o SHA-256 da chave de assinatura própria', () => {
  const assetlinks = JSON.parse(
    readFileSync(
      new URL('../../../web/public/.well-known/assetlinks.json', import.meta.url),
      'utf8',
    ),
  );
  assert.equal(assetlinks.length, 1);
  assert.equal(assetlinks[0]?.target.namespace, 'android_app');
  assert.equal(assetlinks[0]?.target.package_name, 'com.jogaapp.mobile');
  assert.deepEqual(assetlinks[0]?.target.sha256_cert_fingerprints, [
    'F3:20:DC:4F:95:AF:49:9D:BC:8F:33:37:1F:B3:B9:FE:A2:C6:8E:68:BE:08:46:55:87:90:09:A0:D7:09:4C:44',
  ]);
  assert.ok(assetlinks[0]?.relation.includes('delegate_permission/common.get_login_creds'));
  assert.ok(assetlinks[0]?.relation.includes('delegate_permission/common.handle_all_urls'));
});
