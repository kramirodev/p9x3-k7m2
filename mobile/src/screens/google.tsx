import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { api, ApiError } from '../api/client';
import type { Tokens } from '../api/types';
import {
  clearPendingGoogleSignup,
  getPendingGoogleSignup,
  googleRegisterErrorMessage,
  type PendingGoogleSignup,
} from '../auth/google';
import { signOutGoogleSession } from '../auth/googleSession';
import { getInstallationId } from '../installation';
import { passkeyAvailable } from '../passkey';
import { useApp } from '../state/app';
import { useNav } from '../state/context';
import { ConsentOptions } from '../ui/consent';
import { Btn, Field, Input, Notice, Page, StateScreen, TextBtn, Txt } from '../ui/kit';
import { PasskeyPrompt } from '../ui/PasskeyPrompt';
import {
  isCompleteReferralCode,
  maskReferralCodeInput,
  normalizeReferralCode,
  referralErrorMessage,
} from '../ui/referral';
import type { ScreenDef } from './types';

function deviceInfo() {
  const platform: 'android' | 'ios' | 'unknown' =
    Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'unknown';
  return {
    name: platform === 'ios' ? 'iPhone' : platform === 'android' ? 'Android' : 'JOGA',
    platform,
  };
}

function googleSignupError(error: unknown): { message: string; referral?: boolean } {
  if (error instanceof ApiError) {
    const referral = referralErrorMessage(error.code);
    if (referral) {
      return { message: referral, referral: true };
    }
    const known = googleRegisterErrorMessage({ status: error.status, code: error.code });
    if (known) {
      return { message: known };
    }
  }
  return { message: 'Não foi possível criar sua conta com o Google. Tente novamente.' };
}

/** Erros terminais em que o ID token não serve mais e deve ser descartado. */
function discardsGoogleSignupToken(error: unknown): boolean {
  if (!(error instanceof ApiError)) {
    return false;
  }
  if (error.status === 401) {
    return true;
  }
  return (
    error.code === 'invalid_google_token' ||
    error.code === 'signup_closed' ||
    error.code === 'email_registration_disabled' ||
    error.code === 'account_restricted'
  );
}

/**
 * Criação de conta quando o Google confirmou o e-mail mas ainda não existe
 * conta JOGA (Q-198). Mesmos 3 checks e convite opcional do cadastro por e-mail;
 * o nome é campo normal, pré-preenchido com o nome da conta Google e editável.
 * O ID token fica só em memória e é descartado ao sair sem criar.
 */
export function GoogleSignup() {
  const nav = useNav();
  const { setSession, loadProfile, setOnboarding } = useApp();
  const [pending, setPending] = useState<PendingGoogleSignup | null>(() =>
    getPendingGoogleSignup(),
  );
  const [displayName, setDisplayName] = useState(() => pending?.displayName ?? '');
  const completedRef = useRef(false);
  // Aceite, ciência e maioridade começam desmarcados: o app não aceita pelo jogador.
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acknowledgedPrivacy, setAcknowledgedPrivacy] = useState(false);
  const [adult, setAdult] = useState(false);
  const [referralCode, setReferralCode] = useState('');
  const [showReferral, setShowReferral] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; referral?: boolean } | null>(null);
  const [pendingTokens, setPendingTokens] = useState<Tokens | null>(null);
  const [referralNotice, setReferralNotice] = useState<string | null>(null);

  useEffect(
    () => () => {
      clearPendingGoogleSignup();
      // Sair sem cadastro (voltar do sistema, erro etc.) solta a seleção
      // nativa da conta Google para o próximo toque reabrir o seletor.
      if (!completedRef.current) {
        void signOutGoogleSession();
      }
    },
    [],
  );

  const finish = async (tokens: Tokens, notice: string | null = null) => {
    completedRef.current = true;
    clearPendingGoogleSignup();
    await setSession(tokens);
    if (displayName.trim()) {
      setOnboarding({ displayName: displayName.trim() });
    }
    await loadProfile();
    nav.reset('onboarding-1');
    if (notice) {
      nav.toast(notice);
    }
  };

  const cancel = async () => {
    if (busy || completedRef.current) {
      return;
    }
    completedRef.current = true;
    clearPendingGoogleSignup();
    await signOutGoogleSession();
    nav.back();
  };

  const create = async () => {
    if (!pending || busy) {
      return;
    }
    const name = displayName.trim();
    if (!name) {
      setFeedback({ message: 'Informe seu nome de exibição.' });
      return;
    }
    if (!acceptedTerms || !acknowledgedPrivacy || !adult) {
      setFeedback({
        message:
          'Aceite os Termos de uso, declare ciência da Política de privacidade e confirme que tem 18 anos ou mais.',
      });
      return;
    }
    const normalizedReferral = normalizeReferralCode(referralCode);
    if (normalizedReferral && !isCompleteReferralCode(normalizedReferral)) {
      setShowReferral(true);
      setFeedback({
        message: 'O código de convite tem 8 caracteres. Confira ou continue sem indicação.',
        referral: true,
      });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const installationId = await getInstallationId().catch(() => null);
      const tokens = await api.auth.googleRegister(pending.idToken, name, deviceInfo(), {
        code: normalizedReferral || null,
        installationId,
      });
      const referralStatus = tokens.referral?.status?.toLowerCase();
      const notice = normalizedReferral
        ? referralStatus === 'pending'
          ? 'Código de convite aceito. A chave cai depois da primeira partida realizada.'
          : referralStatus === 'rejected'
            ? 'Conta criada. O código de convite não foi aplicado.'
            : null
        : null;
      setReferralNotice(notice);
      const keys = await api.auth.passkeys(tokens.access_token).catch(() => null);
      if (keys && keys.credentials.length === 0 && passkeyAvailable()) {
        setPendingTokens(tokens);
        return;
      }
      await finish(tokens, notice);
    } catch (error) {
      const info = googleSignupError(error);
      setFeedback(info);
      if (info.referral) {
        setShowReferral(true);
      }
      if (discardsGoogleSignupToken(error)) {
        // Token inválido/cadastro fechado: descarta e solta a seleção nativa.
        completedRef.current = true;
        clearPendingGoogleSignup();
        setPending(null);
        await signOutGoogleSession();
      }
    } finally {
      setBusy(false);
    }
  };

  if (!pending) {
    return (
      <Page brandHeader title="Criar conta com Google">
        <StateScreen
          icon="user"
          title={feedback ? 'Não foi possível criar a conta' : 'Cadastro com Google expirado'}
          text={
            feedback?.message ?? 'Volte para a tela inicial e toque em Entrar com Google novamente.'
          }
          actions={
            <>
              <Btn tone="primary" go="welcome">
                Voltar
              </Btn>
              <Btn tone="ghost" go="login-email">
                Entrar com e-mail
              </Btn>
            </>
          }
        />
      </Page>
    );
  }

  if (pendingTokens) {
    return (
      <PasskeyPrompt
        accessToken={pendingTokens.access_token}
        nextLabel="Continuar sem passkey"
        onDone={() => {
          const tokens = pendingTokens;
          setPendingTokens(null);
          void finish(tokens, referralNotice);
        }}
      />
    );
  }

  return (
    <Page brandHeader title="Criar conta com Google">
      <Txt variant="lead">
        O Google confirmou seu e-mail. Escolha como você aparece no JOGA e aceite os termos para
        criar a conta.
      </Txt>
      <Field label="Nome de exibição">
        <Input
          value={displayName}
          onChangeText={setDisplayName}
          maxLength={60}
          autoCapitalize="words"
          placeholder="Como os outros te veem"
          accessibilityLabel="Nome de exibição"
        />
      </Field>
      {showReferral || feedback?.referral ? (
        <Field label="Código de convite (opcional)">
          <Input
            value={referralCode}
            onChangeText={(value) => setReferralCode(maskReferralCodeInput(value))}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            maxLength={9}
            placeholder="JG7K-2M4P"
            accessibilityLabel="Código de convite"
            accessibilityHint="Opcional. Digite os 8 caracteres do código que você recebeu de um amigo."
          />
          <Txt variant="tiny">
            Vale só agora, no cadastro. A chave cai depois da sua primeira partida realizada.
          </Txt>
        </Field>
      ) : (
        <TextBtn dense muted onPress={() => setShowReferral(true)}>
          Tenho um código de convite
        </TextBtn>
      )}
      <ConsentOptions
        acceptedTerms={acceptedTerms}
        onAcceptedTermsChange={setAcceptedTerms}
        acknowledgedPrivacy={acknowledgedPrivacy}
        onAcknowledgedPrivacyChange={setAcknowledgedPrivacy}
        adult={adult}
        onAdultChange={setAdult}
        onOpenDocument={(doc) => nav.go('terms', { doc })}
      />
      {feedback ? (
        <Notice tone="orange" icon="alert">
          {feedback.message}
        </Notice>
      ) : null}
      {feedback?.referral ? (
        <TextBtn
          dense
          muted
          onPress={() => {
            setReferralCode('');
            setShowReferral(false);
            setFeedback(null);
          }}
        >
          Continuar sem o código
        </TextBtn>
      ) : null}
      <Btn tone="primary" onPress={() => void create()} disabled={busy}>
        {busy ? 'Criando conta…' : 'Criar conta com Google'}
      </Btn>
      <Btn tone="ghost" onPress={() => void cancel()} disabled={busy}>
        Cancelar
      </Btn>
    </Page>
  );
}

export const googleScreens: ScreenDef[] = [
  { id: 'signup-google', parent: 'welcome', render: () => <GoogleSignup /> },
];
