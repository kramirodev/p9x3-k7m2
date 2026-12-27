import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';

import type { Tokens } from '../api/types';
import { Btn, Notice } from '../ui/kit';
import { authConfig } from './config';
import { googleSignInAvailable } from './google';
import { useGoogleNativeSignIn } from './useGoogleNativeSignIn';

type GoogleSignInButtonProps = {
  device?: { name: string; platform: 'android' | 'ios' | 'unknown' };
  onTokens: (tokens: Tokens) => void | Promise<void>;
  onSignupRequired: () => void | Promise<void>;
};

export function GoogleSignInButton(props: GoogleSignInButtonProps) {
  const available = googleSignInAvailable({
    platform: Platform.OS,
    enabled: authConfig.googleEnabled,
    isExpoGo: Constants.executionEnvironment === ExecutionEnvironment.StoreClient,
  });
  if (!available) {
    return null;
  }
  return <GoogleSignInButtonAndroid {...props} />;
}

function GoogleSignInButtonAndroid({
  device,
  onTokens,
  onSignupRequired,
}: GoogleSignInButtonProps) {
  const google = useGoogleNativeSignIn({ device, onTokens, onSignupRequired });

  return (
    <>
      <Btn
        tone="ghost"
        icon="user"
        onPress={() => void google.start()}
        busy={google.busy}
        disabled={google.busy}
      >
        {google.busy ? 'Entrando com Google…' : 'Entrar com Google'}
      </Btn>
      {google.error ? (
        <Notice tone="orange" icon="alert">
          {google.error}
        </Notice>
      ) : null}
    </>
  );
}
