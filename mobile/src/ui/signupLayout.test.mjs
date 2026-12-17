import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  SIGNUP_CONSENT,
  SIGNUP_GUTTER,
  consentCheckRowHeight,
  consentCheckTargetHeight,
  consentCheckVisualGap,
  consentLinkHeight,
  consentLinkHitSlopY,
  consentLinkTargetHeight,
  consentLinkVisualGap,
  signupConsentMetrics,
} from './signupLayout.ts';
import { space } from './theme.ts';

test('gutter do consentimento é o mesmo gutter único de 20 dp do app', () => {
  assert.equal(space.screenX, 20);
  assert.equal(SIGNUP_GUTTER, space.screenX);
  assert.equal(SIGNUP_CONSENT.gutter, SIGNUP_GUTTER);
});

test('aviso, caixas e links alinham nas duas bordas do gutter em 360 e 393 dp', () => {
  for (const width of [320, 360, 393, 412]) {
    const metrics = signupConsentMetrics(width);
    assert.equal(metrics.gutter, 20);
    assert.equal(metrics.contentWidth, width - 40);
    // Aviso de privacidade: largura total entre os dois gutters.
    assert.equal(metrics.notice.left, 20);
    assert.equal(metrics.notice.right, 20);
    assert.equal(metrics.notice.width, width - 40);
    // Caixa do aceite na borda esquerda; rótulo na coluna de texto (22 + 10).
    assert.equal(metrics.check.boxLeft, 20);
    assert.equal(metrics.check.labelLeft, 52);
    assert.equal(metrics.check.labelLeft, metrics.check.boxLeft + 22 + 10);
    // Link de documento sem padding horizontal: texto exatamente no gutter.
    assert.equal(metrics.link.paddingX, 0);
    assert.equal(metrics.link.textLeft, metrics.notice.left);
    assert.ok(metrics.link.textLeft < metrics.check.labelLeft);
    assert.ok(metrics.check.labelLeft + 40 <= width - 20, 'rótulo cabe no gutter direito');
  }
});

test('linhas de aceite têm ritmo vertical constante e alvo de toque >= 44 dp', () => {
  for (const largeTargets of [false, true]) {
    const gap = consentCheckVisualGap(largeTargets);
    assert.ok(gap >= 12 && gap <= 16, `respiro entre aceites: ${gap}`);
    for (const lineCount of [1, 2, 3]) {
      const target = consentCheckTargetHeight(lineCount, largeTargets);
      assert.ok(target >= SIGNUP_CONSENT.minTarget, `alvo do aceite: ${target}`);
      assert.equal(
        consentCheckRowHeight(lineCount, largeTargets) -
          Math.max(22, lineCount * SIGNUP_CONSENT.check.lineHeight),
        gap - SIGNUP_CONSENT.checkGap,
        'padding vertical simétrico em volta do conteúdo',
      );
    }
    // A altura acompanha o texto (sem os 48 dp fixos que abriam vãos irregulares).
    assert.ok(consentCheckRowHeight(1, largeTargets) < 48);
    assert.ok(consentCheckRowHeight(2, largeTargets) > consentCheckRowHeight(1, largeTargets));
    assert.ok(consentCheckRowHeight(3, largeTargets) > consentCheckRowHeight(2, largeTargets));
  }
  assert.equal(consentCheckVisualGap(false), SIGNUP_CONSENT.checkGap + 2 * 4);
  assert.equal(consentCheckVisualGap(true), SIGNUP_CONSENT.checkGap + 2 * 6);
});

test('links de documentos ficam compactos no gutter e mantêm alvo de toque', () => {
  assert.equal(SIGNUP_CONSENT.link.paddingX, 0);
  for (const largeTargets of [false, true]) {
    assert.ok(consentLinkHeight(largeTargets) < 48, 'sem a altura de botão isolado');
    assert.ok(consentLinkTargetHeight(largeTargets) >= SIGNUP_CONSENT.minTarget);
    assert.equal(
      consentLinkTargetHeight(largeTargets),
      consentLinkHeight(largeTargets) + 2 * consentLinkHitSlopY(largeTargets),
    );
    assert.ok(consentLinkVisualGap(largeTargets) >= 12);
    assert.ok(consentLinkVisualGap(largeTargets) <= 24);
  }
});

test('cadastro por e-mail usa o bloco de consentimento compartilhado sem aviso longo', () => {
  const consent = readFileSync(new URL('./consent.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(consent, /PRIVACY_NOTICE_SHORT/);
  assert.doesNotMatch(consent, /\bNotice\b/);
  assert.match(consent, /\{LEGAL_CONSENT_COPY\.terms\}/);
  assert.match(consent, /\{LEGAL_CONSENT_COPY\.privacy\}/);
  assert.match(consent, /\{LEGAL_CONSENT_COPY\.age\}/);
  assert.match(consent, /LEGAL_DOC_ORDER\.map\(\(doc\)/);
  assert.equal((consent.match(/<Check dense /g) ?? []).length, 3);
  assert.match(consent, /<TextBtn key=\{doc\} dense muted/);

  const email = readFileSync(new URL('../screens/email.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(email, /PRIVACY_NOTICE_SHORT/);
  const emailEntry = email.slice(
    email.indexOf('function EmailEntry()'),
    email.indexOf('function EmailCode()'),
  );
  assert.match(emailEntry, /<ConsentOptions/);
  // Aceite, ciência e maioridade continuam começando desmarcados.
  assert.match(emailEntry, /const \[acceptedTerms, setAcceptedTerms\] = useState\(false\)/);
  assert.match(
    emailEntry,
    /const \[acknowledgedPrivacy, setAcknowledgedPrivacy\] = useState\(false\)/,
  );
  assert.match(emailEntry, /const \[adult, setAdult\] = useState\(false\)/);
  assert.match(emailEntry, /onOpenDocument=\{\(doc\) => nav\.go\('terms', \{ doc \}\)\}/);
});

test('tela ativa de termos não mostra o aviso longo e mantém caixas e links no gutter', () => {
  const entrance = readFileSync(new URL('../screens/entrance.tsx', import.meta.url), 'utf8');
  const terms = entrance.slice(
    entrance.indexOf('function Terms()'),
    entrance.indexOf('function PhoneChange()'),
  );
  const activeTerms = terms.slice(terms.indexOf(') : ('));
  assert.doesNotMatch(activeTerms, /PRIVACY_NOTICE_SHORT/);
  assert.doesNotMatch(activeTerms, /<Notice\b/);
  assert.match(activeTerms, /<ConsentOptions/);
  assert.match(activeTerms, /onOpenDocument=\{\(doc\) => nav\.go\('terms', \{ doc \}\)\}/);

  // Fluxo de telefone desabilitado permanece intocado e ainda usa o aviso curto.
  const signupPhone = entrance.slice(
    entrance.indexOf('function SignupPhone()'),
    entrance.indexOf('function Otp()'),
  );
  assert.match(signupPhone, /<Notice tone="blue" icon="shield">\s*\{PRIVACY_NOTICE_SHORT\}/);
});

test('links do login ficam no gutter com densidade compacta e sem vão exagerado', () => {
  const entrance = readFileSync(new URL('../screens/entrance.tsx', import.meta.url), 'utf8');
  const login = entrance.slice(
    entrance.indexOf('function Login()'),
    entrance.indexOf('function Recovery()'),
  );
  const loginCount = (login.match(/<TextBtn\b/g) ?? []).length;
  assert.equal(loginCount, 3);
  assert.equal((login.match(/<TextBtn\s+dense\b/g) ?? []).length, loginCount);
  assert.match(login, /<TextBtn dense go="forgot-password" muted>/);
  assert.match(login, /<TextBtn dense go="recovery" muted>/);

  const email = readFileSync(new URL('../screens/email.tsx', import.meta.url), 'utf8');
  const emailLogin = email.slice(
    email.indexOf('function EmailLogin()'),
    email.indexOf('function ForgotPassword()'),
  );
  const emailLinkCount = (emailLogin.match(/<TextBtn\b/g) ?? []).length;
  assert.equal(emailLinkCount, 4);
  assert.equal((emailLogin.match(/<TextBtn\s+dense\b/g) ?? []).length, emailLinkCount);
  assert.doesNotMatch(emailLogin, /height:\s*1\b/);
});
