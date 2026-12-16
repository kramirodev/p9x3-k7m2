import { View } from 'react-native';

import { PRIVACY_NOTICE_SHORT } from '../legal/documents';
import {
  LEGAL_CONSENT_COPY,
  LEGAL_DOC_ORDER,
  LEGAL_LINK_LABELS,
  type LegalDocKey,
} from '../legal/presentation';
import { Check, Notice, TextBtn } from './kit';
import { SIGNUP_CONSENT } from './signupLayout';

/**
 * Bloco de consentimento do cadastro por e-mail: aviso curto de privacidade,
 * as três caixas obrigatórias (Termos, Aviso+Política, 18+) e os links dos
 * documentos.
 *
 * - Controlado pela tela: não guarda estado nem marca nada sozinho; as três
 *   caixas continuam começando desmarcadas.
 * - Tudo no gutter único de 20 dp: o aviso e os links ocupam a largura toda,
 *   a caixa fica na borda do gutter e o rótulo na coluna de texto.
 * - Sem card dentro de card: o aviso é um `Notice` padrão, irmão dos demais
 *   blocos, e não fica aninhado em `Card`.
 */
export function ConsentOptions({
  acceptedTerms,
  onAcceptedTermsChange,
  acknowledgedPrivacy,
  onAcknowledgedPrivacyChange,
  adult,
  onAdultChange,
  onOpenDocument,
}: {
  acceptedTerms: boolean;
  onAcceptedTermsChange: (value: boolean) => void;
  acknowledgedPrivacy: boolean;
  onAcknowledgedPrivacyChange: (value: boolean) => void;
  adult: boolean;
  onAdultChange: (value: boolean) => void;
  onOpenDocument: (doc: LegalDocKey) => void;
}) {
  return (
    <View style={{ gap: SIGNUP_CONSENT.blockGap }}>
      <Notice tone="blue" icon="shield">
        {PRIVACY_NOTICE_SHORT}
      </Notice>
      <View style={{ gap: SIGNUP_CONSENT.checkGap }}>
        <Check dense checked={acceptedTerms} onChange={onAcceptedTermsChange}>
          {LEGAL_CONSENT_COPY.terms}
        </Check>
        <Check dense checked={acknowledgedPrivacy} onChange={onAcknowledgedPrivacyChange}>
          {LEGAL_CONSENT_COPY.privacy}
        </Check>
        <Check dense checked={adult} onChange={onAdultChange}>
          {LEGAL_CONSENT_COPY.age}
        </Check>
      </View>
      <View>
        {LEGAL_DOC_ORDER.map((doc) => (
          <TextBtn key={doc} dense muted onPress={() => onOpenDocument(doc)}>
            {LEGAL_LINK_LABELS[doc]}
          </TextBtn>
        ))}
      </View>
    </View>
  );
}
