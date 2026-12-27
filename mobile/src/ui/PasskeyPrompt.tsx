import { useState } from 'react';
import { Platform } from 'react-native';

import { api } from '../api/client';
import { createPasskey, passkeyAvailable } from '../passkey';
import { Btn, Notice, Page, StateScreen } from './kit';

/** Oferta de passkey após criar conta (e-mail ou Google). */
export function PasskeyPrompt({
  accessToken,
  onDone,
  nextLabel,
}: {
  accessToken: string;
  onDone: () => void;
  nextLabel: string;
}) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const create = async () => {
    if (busy) {
      return;
    }
    if (!passkeyAvailable()) {
      onDone();
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const options = await api.auth.passkeyRegistrationOptions(accessToken);
      const credential = await createPasskey(options.public_key);
      await api.auth.passkeyRegistrationVerify(
        accessToken,
        options.challenge_id,
        credential,
        Platform.OS === 'ios' ? 'iPhone' : 'Android',
      );
      onDone();
    } catch {
      setFeedback('Não foi possível criar a passkey agora. Você pode tentar depois em Segurança.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page brandHeader title="Entrar sem senha">
      <StateScreen
        icon="shield"
        title="Criar uma passkey?"
        text="Use a biometria ou o bloqueio do aparelho para entrar mais rápido nas próximas vezes. A senha continua valendo."
      />
      {!passkeyAvailable() ? (
        <Notice tone="orange" icon="info">
          Este ambiente não suporta passkey. Você pode criar depois em Segurança no development
          build.
        </Notice>
      ) : null}
      {feedback ? (
        <Notice tone="orange" icon="alert">
          {feedback}
        </Notice>
      ) : null}
      <Btn tone="primary" onPress={create} disabled={busy || !passkeyAvailable()}>
        {busy ? 'Criando…' : 'Criar passkey'}
      </Btn>
      <Btn tone="ghost" onPress={onDone} disabled={busy}>
        {nextLabel}
      </Btn>
    </Page>
  );
}
