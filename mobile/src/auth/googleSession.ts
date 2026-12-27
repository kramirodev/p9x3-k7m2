import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

import { googleAuthConfig } from './config';
import { clearPendingGoogleSignup, signOutGoogleNativeSession } from './google';

/**
 * Limpa a seleção da conta Google feita pelo app (não é logout da conta Google
 * do aparelho: nunca chama revokeAccess). Import dinâmico: no-op no Expo Go,
 * iOS/web ou quando o módulo nativo não está disponível.
 */
export async function signOutGoogleSession(): Promise<void> {
  clearPendingGoogleSignup();
  await signOutGoogleNativeSession({
    platform: Platform.OS,
    isExpoGo: Constants.executionEnvironment === ExecutionEnvironment.StoreClient,
    webClientId: googleAuthConfig.webClientId,
    load: () => import('@react-native-google-signin/google-signin'),
  });
}
