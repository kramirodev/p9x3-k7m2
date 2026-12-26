/* global __dirname */
// Guarda de build: o release do app precisa apontar para o demo, nunca para a
// máquina local. Falha o bundle (Gradle `bundleRelease`/`export:embed`) antes de
// gerar um APK inútil. Em desenvolvimento, `127.0.0.1` continua permitido.
const fs = require('fs');
const path = require('path');

const isRelease = process.env.JOGA_RELEASE_BUILD === '1' || process.env.NODE_ENV === 'production';

const LOCAL_HOST = /(^|\/\/)(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i;

module.exports = ({ config }) => {
  const apiUrl = (process.env.EXPO_PUBLIC_API_URL ?? '').trim();

  if (isRelease) {
    if (!apiUrl) {
      throw new Error(
        'EXPO_PUBLIC_API_URL ausente: o build de release exige a URL do ambiente de demo.',
      );
    }
    if (LOCAL_HOST.test(apiUrl)) {
      throw new Error(
        'EXPO_PUBLIC_API_URL aponta para 127.0.0.1/localhost: proibido no build de release.',
      );
    }
    if (!/^https:\/\//i.test(apiUrl)) {
      throw new Error('EXPO_PUBLIC_API_URL precisa ser HTTPS no build de release.');
    }
  }

  let next = config;

  // O google-services.json é opcional (gitignored): sem ele o build segue sem
  // push FCM; quando presente, o Expo copia e configura o Firebase normalmente.
  const googleServicesFile =
    next.android && typeof next.android.googleServicesFile === 'string'
      ? next.android.googleServicesFile
      : null;
  if (googleServicesFile && !fs.existsSync(path.resolve(__dirname, googleServicesFile))) {
    const { googleServicesFile: _omitted, ...android } = next.android;
    next = { ...next, android };
  }

  // projectId do projeto Expo/EAS (público, vai no bundle). Necessário para
  // `getExpoPushTokenAsync`; pode vir do ambiente no build ou de extra.eas.
  const projectId = (
    process.env.EXPO_PUBLIC_EAS_PROJECT_ID ??
    process.env.EAS_PROJECT_ID ??
    ''
  ).trim();
  if (projectId) {
    next = {
      ...next,
      extra: {
        ...(next.extra ?? {}),
        eas: {
          ...(next.extra && next.extra.eas ? next.extra.eas : {}),
          projectId,
        },
      },
    };
  }

  return next;
};
