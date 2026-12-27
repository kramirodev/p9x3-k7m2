import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { readGoogleAuthConfig } from './config.ts';
import {
  beginGoogleSignup,
  clearPendingGoogleSignup,
  getPendingGoogleSignup,
  googleApiErrorMessage,
  googleDisplayNameFromResponse,
  googleIdTokenFromResponse,
  googleNativeErrorCode,
  googleNativeErrorMessage,
  googleRegisterErrorMessage,
  googleSignInAvailable,
  isGoogleCancelCode,
  isGoogleSignupRequired,
  signOutGoogleNativeSession,
  welcomeSignupActions,
} from './google.ts';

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

test('extrai ID token e nome do retorno nativo do GoogleSignin.signIn()', () => {
  assert.equal(
    googleIdTokenFromResponse({
      type: 'success',
      data: { idToken: ' id-token-1 ', user: { name: ' Ana Souza ' } },
    }),
    'id-token-1',
  );
  assert.equal(
    googleDisplayNameFromResponse({
      type: 'success',
      data: { idToken: ' id-token-1 ', user: { name: ' Ana Souza ' } },
    }),
    'Ana Souza',
  );
  assert.equal(googleIdTokenFromResponse({ type: 'cancelled', data: null }), null);
  assert.equal(googleDisplayNameFromResponse({ type: 'cancelled', data: null }), null);
  assert.equal(googleIdTokenFromResponse({ type: 'success', data: { idToken: '   ' } }), null);
  assert.equal(
    googleDisplayNameFromResponse({ type: 'success', data: { user: { name: '   ' } } }),
    null,
  );
  assert.equal(googleIdTokenFromResponse(null), null);
  assert.equal(googleDisplayNameFromResponse(undefined), null);
});

test('tela inicial coloca Entrar com Google primeiro e Criar conta com e-mail depois', () => {
  assert.deepEqual(
    welcomeSignupActions({
      googleAvailable: true,
      emailEnabled: true,
      phoneEnabled: false,
      signupMethod: 'email',
    }),
    [
      { id: 'google', label: 'Entrar com Google', primary: true },
      { id: 'email', label: 'Criar conta com e-mail', primary: false },
    ],
  );
  assert.deepEqual(
    welcomeSignupActions({
      googleAvailable: true,
      emailEnabled: true,
      phoneEnabled: true,
      signupMethod: 'phone',
    }).map((action) => action.id),
    ['google', 'email', 'phone'],
  );
  assert.deepEqual(
    welcomeSignupActions({
      googleAvailable: true,
      emailEnabled: false,
      phoneEnabled: false,
      signupMethod: 'email',
    }),
    [{ id: 'google', label: 'Entrar com Google', primary: true }],
  );
  assert.deepEqual(
    welcomeSignupActions({
      googleAvailable: false,
      emailEnabled: true,
      phoneEnabled: false,
      signupMethod: 'email',
    }),
    [{ id: 'email', label: 'Criar conta com e-mail', primary: true }],
  );
  assert.deepEqual(
    welcomeSignupActions({
      googleAvailable: false,
      emailEnabled: true,
      phoneEnabled: true,
      signupMethod: 'email',
    }).map((action) => action.id),
    ['email', 'phone'],
  );
  assert.deepEqual(
    welcomeSignupActions({
      googleAvailable: false,
      emailEnabled: false,
      phoneEnabled: true,
      signupMethod: 'phone',
    }),
    [{ id: 'phone', label: 'Criar conta com telefone', primary: true }],
  );
});

test('409 google_signup_required e erros de API/nativos têm copy amigável', () => {
  assert.equal(isGoogleSignupRequired({ code: 'google_signup_required', status: 409 }), true);
  assert.equal(isGoogleSignupRequired({ code: 'signup_closed', status: 403 }), false);
  assert.equal(isGoogleSignupRequired(null), false);
  assert.match(
    googleApiErrorMessage({ code: 'signup_closed', status: 403 }) ?? '',
    /cadastro está fechado/,
  );
  assert.match(
    googleApiErrorMessage({ code: 'email_registration_disabled', status: 403 }) ?? '',
    /cadastro está fechado/,
  );
  assert.match(
    googleApiErrorMessage({ code: 'account_restricted', status: 403 }) ?? '',
    /restrição ativa/,
  );
  assert.match(googleApiErrorMessage({ code: 'rate_limited', status: 429 }) ?? '', /Muitas/);
  assert.match(googleApiErrorMessage({ status: 401 }) ?? '', /confirmar sua conta Google/);
  assert.equal(googleApiErrorMessage({ code: 'outro', status: 500 }), null);
  assert.match(googleRegisterErrorMessage({ status: 422 }) ?? '', /nome de exibição/);

  assert.equal(googleNativeErrorCode({ code: 12501 }), '12501');
  assert.equal(
    googleNativeErrorCode({ code: 'PLAY_SERVICES_NOT_AVAILABLE' }),
    'PLAY_SERVICES_NOT_AVAILABLE',
  );
  assert.equal(googleNativeErrorCode(new Error('sem código')), null);
  assert.equal(isGoogleCancelCode('12501'), true);
  assert.equal(isGoogleCancelCode('SIGN_IN_CANCELLED'), true);
  assert.equal(isGoogleCancelCode('10'), false);
  assert.equal(googleNativeErrorMessage('12501'), null);
  assert.equal(googleNativeErrorMessage(null), null);
  assert.match(googleNativeErrorMessage('PLAY_SERVICES_NOT_AVAILABLE') ?? '', /Play Services/);
  assert.match(googleNativeErrorMessage('NULL_PRESENTER') ?? '', /seletor de contas/);
  assert.match(googleNativeErrorMessage('10') ?? '', /seletor de contas/);
});

test('token do Google fica só em memória entre o 409 e a criação', () => {
  clearPendingGoogleSignup();
  assert.equal(getPendingGoogleSignup(), null);
  const pending = beginGoogleSignup({ idToken: '  id-token-pendente  ', displayName: '  Ana  ' });
  assert.deepEqual(pending, { idToken: 'id-token-pendente', displayName: 'Ana' });
  assert.deepEqual(getPendingGoogleSignup(), pending);
  // Cópia: alterar o retorno não muda o armazenamento interno.
  pending.idToken = 'outro';
  assert.equal(getPendingGoogleSignup()?.idToken, 'id-token-pendente');
  assert.deepEqual(beginGoogleSignup({ idToken: 'id-2', displayName: '   ' }), {
    idToken: 'id-2',
    displayName: null,
  });
  clearPendingGoogleSignup();
  assert.equal(getPendingGoogleSignup(), null);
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

test('fluxo nativo não usa expo-auth-session nem abre navegador/Custom Tab', () => {
  const source = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8');
  const button = source('./GoogleSignInButton.tsx');
  const hook = source('./useGoogleNativeSignIn.ts');
  const entrance = source('../screens/entrance.tsx');
  const signup = source('../screens/google.tsx');
  for (const [name, text] of [
    ['GoogleSignInButton', button],
    ['useGoogleNativeSignIn', hook],
    ['entrance', entrance],
    ['google signup', signup],
  ]) {
    assert.doesNotMatch(text, /expo-auth-session/, `${name} não deve usar expo-auth-session`);
    assert.doesNotMatch(text, /AuthSession|useIdTokenAuthRequest|promptAsync/, name);
  }
  // Import dinâmico: no Expo Go o módulo nativo ausente não pode quebrar o bundle.
  assert.match(hook, /import\('@react-native-google-signin\/google-signin'\)/);
  assert.doesNotMatch(hook, /^import\s+.*@react-native-google-signin/m);
  assert.match(hook, /GoogleSignin\.hasPlayServices/);
  assert.match(hook, /GoogleSignin\.signIn\(/);
  assert.match(hook, /api\.auth\.googleLogin\(/);
  assert.match(hook, /isGoogleSignupRequired/);
  assert.match(hook, /beginGoogleSignup\(/);
  assert.match(button, /useGoogleNativeSignIn/);
  assert.match(button, /onSignupRequired/);
  assert.match(signup, /api\.auth\.googleRegister\(/);
  assert.doesNotMatch(button + hook + signup, /console\.(log|warn|error)/);

  const welcome = entrance.slice(
    entrance.indexOf('function Welcome()'),
    entrance.indexOf('function OnboardingOne()'),
  );
  assert.match(welcome, /welcomeSignupActions\(/);
  assert.match(welcome, /useGoogleNativeSignIn\(/);
  assert.match(welcome, /nav\.go\('signup-google'\)/);
  assert.match(welcome, /Já tem uma conta\? Entrar aqui/);
  assert.match(welcome, /Entrar com passkey/);
  assert.match(welcome, /nav\.reset\('home'\)/);
});

test('tela signup-google pede nome e 3 checks e segue o pós-cadastro do e-mail', () => {
  const source = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8');
  const signup = source('../screens/google.tsx');
  assert.match(signup, /id: 'signup-google'/);
  assert.match(signup, /<ConsentOptions/);
  assert.match(signup, /label="Nome de exibição"/);
  assert.match(signup, /const \[acceptedTerms, setAcceptedTerms\] = useState\(false\)/);
  assert.match(signup, /const \[acknowledgedPrivacy, setAcknowledgedPrivacy\] = useState\(false\)/);
  assert.match(signup, /const \[adult, setAdult\] = useState\(false\)/);
  assert.match(signup, /onOpenDocument=\{\(doc\) => nav\.go\('terms', \{ doc \}\)\}/);
  assert.match(signup, /if \(!name\)/);
  assert.match(signup, /Criar conta com Google/);
  assert.match(signup, /api\.auth\.googleRegister\(/);
  assert.match(signup, /api\.auth\.passkeys\(/);
  assert.match(signup, /passkeyAvailable\(\)/);
  assert.match(signup, /nav\.reset\('onboarding-1'\)/);
  assert.match(signup, /setOnboarding\(\{ displayName: displayName\.trim\(\) \}\)/);
  assert.match(signup, /clearPendingGoogleSignup\(\)/);
  assert.match(signup, /nav\.back\(\)/);

  const app = source('../../App.tsx');
  assert.match(app, /import \{ googleScreens \} from '\.\/src\/screens\/google'/);
  assert.match(app, /\.\.\.googleScreens/);

  const client = source('../api/client.ts');
  assert.match(client, /'\/auth\/google\/register'/);
  assert.match(client, /display_name: displayName\.trim\(\)/);
  assert.match(client, /id_token: idToken/);
});

test('signOut nativo limpa a seleção Google só no Android fora do Expo Go e nunca lança', async () => {
  let calls = 0;
  let loaderCalls = 0;
  const configured = [];
  let order = [];
  const moduleWithSignOut = {
    GoogleSignin: {
      configure: (options) => {
        configured.push(options);
        order.push('configure');
      },
      signOut: async () => {
        calls += 1;
        order.push('signOut');
        return null;
      },
    },
  };
  assert.equal(
    await signOutGoogleNativeSession({
      platform: 'android',
      isExpoGo: false,
      webClientId: 'web.apps.googleusercontent.com',
      load: async () => {
        loaderCalls += 1;
        return moduleWithSignOut;
      },
    }),
    true,
  );
  assert.equal(calls, 1);
  assert.equal(loaderCalls, 1);
  assert.deepEqual(order, ['configure', 'signOut']);
  assert.deepEqual(configured, [
    { webClientId: 'web.apps.googleusercontent.com', scopes: ['openid', 'email', 'profile'] },
  ]);

  // iOS, web e Expo Go não carregam o módulo nativo (no-op).
  for (const input of [
    { platform: 'ios', isExpoGo: false },
    { platform: 'web', isExpoGo: false },
    { platform: 'android', isExpoGo: true },
  ]) {
    let touched = false;
    const result = await signOutGoogleNativeSession({
      ...input,
      load: async () => {
        touched = true;
        return moduleWithSignOut;
      },
    });
    assert.equal(result, false);
    assert.equal(touched, false);
  }

  // Módulo ausente, import que falha ou signOut que rejeita: no-op silencioso.
  assert.equal(
    await signOutGoogleNativeSession({
      platform: 'android',
      load: async () => {
        throw new Error('módulo nativo ausente');
      },
    }),
    false,
  );
  assert.equal(
    await signOutGoogleNativeSession({ platform: 'android', load: async () => null }),
    false,
  );
  assert.equal(
    await signOutGoogleNativeSession({ platform: 'android', load: async () => ({}) }),
    false,
  );
  assert.equal(
    await signOutGoogleNativeSession({
      platform: 'android',
      load: async () => ({
        GoogleSignin: {
          signOut: async () => {
            throw new Error('falha nativa');
          },
        },
      }),
    }),
    false,
  );
});

test('logout e abandono do cadastro Google limpam a seleção nativa sem revoke', () => {
  const source = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8');
  const session = source('./googleSession.ts');
  assert.match(session, /import\('@react-native-google-signin\/google-signin'\)/);
  assert.doesNotMatch(session, /^import\s+.*@react-native-google-signin/m);
  assert.match(session, /clearPendingGoogleSignup\(\)/);
  assert.match(session, /signOutGoogleNativeSession\(/);
  assert.match(session, /webClientId: googleAuthConfig\.webClientId/);

  const appState = source('../state/app.tsx');
  assert.match(appState, /import \{ signOutGoogleSession \} from '\.\.\/auth\/googleSession'/);
  const signOutStart = appState.indexOf('const signOut = useCallback');
  const expireStart = appState.indexOf('const expireSession = useCallback');
  assert.ok(signOutStart > 0 && expireStart > signOutStart);
  const signOutBody = appState.slice(signOutStart, expireStart);
  const expireBody = appState.slice(expireStart, expireStart + 1200);
  assert.match(signOutBody, /await signOutGoogleSession\(\)/);
  assert.match(expireBody, /signOutGoogleSession\(\)/);

  const signup = source('../screens/google.tsx');
  assert.match(signup, /import \{ signOutGoogleSession \} from '\.\.\/auth\/googleSession'/);
  assert.match(signup, /if \(!completedRef\.current\)/);
  assert.match(signup, /completedRef\.current = true/);
  assert.match(signup, /await signOutGoogleSession\(\)/);
  assert.match(signup, /void signOutGoogleSession\(\)/);
  assert.match(signup, /discardsGoogleSignupToken/);

  // Só limpa a seleção deste app; nunca desconecta a conta Google do aparelho.
  assert.doesNotMatch(session + signOutBody + expireBody + signup, /revokeAccess\s*\(/);
});

test('dependência nativa fixada e config plugin do Google no app.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies['@react-native-google-signin/google-signin'], '17.0.0');
  const appJson = JSON.parse(readFileSync(new URL('../../app.json', import.meta.url), 'utf8'));
  const plugins = appJson.expo.plugins ?? [];
  assert.ok(
    plugins.some((plugin) =>
      Array.isArray(plugin)
        ? plugin[0] === '@react-native-google-signin/google-signin'
        : plugin === '@react-native-google-signin/google-signin',
    ),
    'config plugin do Google Sign-In precisa estar registrado',
  );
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
