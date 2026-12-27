import { useRef, useState } from 'react';

import { api, ApiError } from '../api/client';
import type { Tokens } from '../api/types';
import { googleAuthConfig } from './config';
import {
  beginGoogleSignup,
  googleApiErrorMessage,
  googleDisplayNameFromResponse,
  googleIdTokenFromResponse,
  googleNativeErrorCode,
  googleNativeErrorMessage,
  isGoogleCancelCode,
  isGoogleSignupRequired,
  type GoogleDeviceInfo,
} from './google';

type NativeModule = typeof import('@react-native-google-signin/google-signin');

let configuredWebClientId: string | null | undefined;

/**
 * O módulo nativo é carregado sob demanda: no Expo Go/iOS/web o import
 * estático lançaria na ausência do TurboModule, mesmo com o botão oculto.
 */
async function loadGoogleSignin(): Promise<NativeModule> {
  return import('@react-native-google-signin/google-signin');
}

function ensureConfigured(googleSignin: NativeModule) {
  const webClientId = googleAuthConfig.webClientId;
  if (configuredWebClientId === webClientId) {
    return;
  }
  configuredWebClientId = webClientId;
  googleSignin.GoogleSignin.configure({
    webClientId: webClientId ?? undefined,
    scopes: ['openid', 'email', 'profile'],
  });
}

/**
 * Fluxo nativo “Entrar com Google” (Q-198):
 * seletor de contas do Android → idToken → POST /auth/google.
 * 409 google_signup_required guarda o token em memória e abre a criação.
 */
export function useGoogleNativeSignIn({
  device,
  onTokens,
  onSignupRequired,
}: {
  device?: GoogleDeviceInfo;
  onTokens: (tokens: Tokens) => void | Promise<void>;
  onSignupRequired: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);

  const start = async () => {
    if (running.current) {
      return;
    }
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      const googleSignin = await loadGoogleSignin();
      ensureConfigured(googleSignin);
      const playServicesAvailable = await googleSignin.GoogleSignin.hasPlayServices({
        showPlayServicesUpdateDialog: true,
      });
      if (!playServicesAvailable) {
        setError(googleNativeErrorMessage('PLAY_SERVICES_NOT_AVAILABLE'));
        return;
      }

      let response: Awaited<ReturnType<NativeModule['GoogleSignin']['signIn']>>;
      try {
        response = await googleSignin.GoogleSignin.signIn();
      } catch (reason) {
        const code = googleNativeErrorCode(reason);
        if (isGoogleCancelCode(code)) {
          return;
        }
        setError(
          googleNativeErrorMessage(code) ??
            'Não foi possível abrir o seletor de contas do Google. Tente de novo.',
        );
        return;
      }
      if (response.type === 'cancelled') {
        return;
      }

      const idToken = googleIdTokenFromResponse(response);
      const displayName = googleDisplayNameFromResponse(response);
      if (!idToken) {
        setError('O Google não retornou uma credencial válida. Tente novamente.');
        return;
      }

      try {
        const tokens = await api.auth.googleLogin(idToken, device);
        await onTokens(tokens);
      } catch (reason) {
        const apiError = reason instanceof ApiError ? reason : null;
        const errorInfo = apiError ? { status: apiError.status, code: apiError.code } : null;
        if (isGoogleSignupRequired(errorInfo)) {
          beginGoogleSignup({ idToken, displayName });
          await onSignupRequired();
          return;
        }
        setError(
          googleApiErrorMessage(errorInfo) ??
            'Não foi possível entrar com o Google. Tente novamente ou use e-mail e senha.',
        );
      }
    } catch (reason) {
      const code = googleNativeErrorCode(reason);
      if (isGoogleCancelCode(code)) {
        return;
      }
      setError(
        googleNativeErrorMessage(code) ??
          'Não foi possível abrir o seletor de contas do Google. Tente de novo.',
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return {
    busy,
    error,
    start,
    clearError: () => setError(null),
  };
}
