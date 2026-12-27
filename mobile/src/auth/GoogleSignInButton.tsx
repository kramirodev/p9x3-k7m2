import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Google from 'expo-auth-session/providers/google';

import { api, ApiError } from '../api/client';
import type { Tokens } from '../api/types';
import { Btn, Notice } from '../ui/kit';
import { googleAuthConfig } from './config';
import { googleIdTokenFromResponse, googleSignInAvailable } from './google';

type GoogleSignInButtonProps = {
  device?: { name: string; platform: 'android' | 'ios' | 'unknown' };
  onTokens: (tokens: Tokens) => void | Promise<void>;
};

function googleErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'google_auth_disabled' || error.code === 'google_auth_unavailable') {
      return 'O login com Google está indisponível agora. Use e-mail e senha.';
    }
    if (error.code === 'account_restricted') {
      return 'Sua conta tem uma restrição ativa. Fale com o suporte.';
    }
    if (error.code === 'signup_closed' || error.code === 'email_registration_disabled') {
      return 'O cadastro está fechado neste beta.';
    }
    if (error.code === 'rate_limited') {
      return 'Muitas tentativas. Aguarde um pouco e tente de novo.';
    }
    if (error.status === 401) {
      return 'Não foi possível confirmar sua conta Google. Tente novamente.';
    }
  }
  return 'Não foi possível entrar com o Google. Tente novamente ou use e-mail e senha.';
}

export function GoogleSignInButton(props: GoogleSignInButtonProps) {
  const available = googleSignInAvailable({
    platform: Platform.OS,
    enabled: googleAuthConfig.enabled,
    isExpoGo: Constants.executionEnvironment === ExecutionEnvironment.StoreClient,
  });
  if (!available) {
    return null;
  }
  return <GoogleSignInButtonAndroid {...props} />;
}

function GoogleSignInButtonAndroid({ device, onTokens }: GoogleSignInButtonProps) {
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    androidClientId: googleAuthConfig.androidClientId ?? undefined,
    webClientId: googleAuthConfig.webClientId ?? undefined,
    scopes: ['openid', 'email', 'profile'],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handledResponse = useRef<unknown>(null);

  const deliverTokens = useEffectEvent(async (tokens: Tokens) => {
    await onTokens(tokens);
  });
  const currentDevice = useEffectEvent(() => device);

  const idToken = response?.type === 'success' ? googleIdTokenFromResponse(response) : null;
  const responseError =
    response?.type === 'error'
      ? 'Não foi possível entrar com o Google. Tente novamente.'
      : response?.type === 'success' && !idToken
        ? 'O Google não retornou uma credencial válida. Tente novamente.'
        : null;
  const message = error ?? responseError;
  const locked = busy && !responseError;

  useEffect(() => {
    if (!response || handledResponse.current === response) {
      return;
    }
    handledResponse.current = response;
    if (response.type !== 'success') {
      return;
    }
    const token = googleIdTokenFromResponse(response);
    if (!token) {
      return;
    }
    let active = true;
    void api.auth
      .googleLogin(token, currentDevice())
      .then(async (tokens) => {
        if (active) {
          await deliverTokens(tokens);
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(googleErrorMessage(reason));
        }
      })
      .finally(() => {
        if (active) {
          setBusy(false);
        }
      });
    return () => {
      active = false;
    };
  }, [response]);

  const open = () => {
    if (locked || !request) {
      return;
    }
    setError(null);
    setBusy(true);
    void promptAsync()
      .then((result) => {
        if (result.type !== 'success') {
          setBusy(false);
        }
      })
      .catch(() => {
        setBusy(false);
        setError('Não foi possível abrir o login do Google. Tente novamente.');
      });
  };

  return (
    <>
      <Btn tone="ghost" icon="user" onPress={open} busy={locked} disabled={!request || locked}>
        {locked ? 'Entrando com Google…' : 'Entrar com Google'}
      </Btn>
      {message ? (
        <Notice tone="orange" icon="alert">
          {message}
        </Notice>
      ) : null}
    </>
  );
}
