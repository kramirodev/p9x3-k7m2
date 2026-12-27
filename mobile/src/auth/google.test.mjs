import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { readGoogleAuthConfig } from './config.ts';
import { googleIdTokenFromResponse, googleSignInAvailable } from './google.ts';

test('Google Auth só habilita com flag e client IDs Android/Web públicos', () => {
  assert.deepEqual(readGoogleAuthConfig({}), {
    enabled: false,
    androidClientId: null,
    webClientId: null,
  });
  assert.equal(readGoogleAuthConfig({ enabled: 'true' }).enabled, false);
  assert.equal(
    readGoogleAuthConfig({
      enabled: 'true',
      androidClientId: 'android.apps.googleusercontent.com',
    }).enabled,
    false,
  );
  const configured = readGoogleAuthConfig({
    enabled: 'true',
    androidClientId: '  android.apps.googleusercontent.com  ',
    webClientId: 'web.apps.googleusercontent.com',
  });
  assert.deepEqual(configured, {
    enabled: true,
    androidClientId: 'android.apps.googleusercontent.com',
    webClientId: 'web.apps.googleusercontent.com',
  });
  assert.equal(
    readGoogleAuthConfig({
      enabled: 'false',
      androidClientId: 'android.apps.googleusercontent.com',
      webClientId: 'web.apps.googleusercontent.com',
    }).enabled,
    false,
  );
});

test('config lê EXPO_PUBLIC_GOOGLE_* estaticamente para o inline do release', () => {
  const source = readFileSync(new URL('./config.ts', import.meta.url), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const name of [
    'EXPO_PUBLIC_GOOGLE_AUTH_ENABLED',
    'EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID',
    'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID',
  ]) {
    assert.match(code, new RegExp(`process\\.env\\.${name}\\b`));
  }
  // Todo nome EXPO_PUBLIC_GOOGLE_* no código precisa ser leitura estática;
  // chaves/propriedades dinâmicas deixariam os nomes na string table do bundle.
  const mentions = code.match(/EXPO_PUBLIC_GOOGLE_[A-Z_]+/g) ?? [];
  const staticRefs = code.match(/process\.env\.EXPO_PUBLIC_GOOGLE_[A-Z_]+/g) ?? [];
  assert.equal(staticRefs.length, mentions.length);
  // O default não pode ser o objeto `process.env` inteiro (fora do inline).
  assert.doesNotMatch(code, /=\s*process\.env\b/);
  assert.doesNotMatch(code, /process\.env\[/);

  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "const m = await import('./src/auth/config.ts'); console.log(JSON.stringify(m.googleAuthConfig));",
    ],
    {
      cwd: fileURLToPath(new URL('../..', import.meta.url)),
      env: {
        ...process.env,
        EXPO_PUBLIC_GOOGLE_AUTH_ENABLED: 'true',
        EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID: 'android-build.apps.googleusercontent.com',
        EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'web-build.apps.googleusercontent.com',
      },
      encoding: 'utf8',
    },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout.trim().split('\n').at(-1)), {
    enabled: true,
    androidClientId: 'android-build.apps.googleusercontent.com',
    webClientId: 'web-build.apps.googleusercontent.com',
  });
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
