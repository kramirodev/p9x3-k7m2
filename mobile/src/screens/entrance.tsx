import { useId, useMemo, useRef, useState, type ElementRef } from 'react';
import {
  Platform,
  Image,
  Linking,
  Pressable,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { api, ApiError } from '../api/client';
import type { Tokens } from '../api/types';
import { authConfig } from '../auth/config';
import { GoogleSignInButton } from '../auth/GoogleSignInButton';
import {
  googleSignInAvailable,
  welcomeSignupActions,
  type GoogleDeviceInfo,
  type WelcomeSignupAction,
} from '../auth/google';
import { useGoogleNativeSignIn } from '../auth/useGoogleNativeSignIn';
import { PRIVACY_NOTICE_SHORT } from '../legal/documents';
import {
  LEGAL_CONSENT_COPY,
  LEGAL_DOC_ORDER,
  LEGAL_DOCS,
  LEGAL_EFFECTIVE_LABEL,
  LEGAL_LINK_LABELS,
  LEGAL_VERSION_LABEL,
  parseLegalDocument,
  selectLegalDocument,
  type LegalBlock,
} from '../legal/presentation';
import { createPasskey, getPasskey, passkeyAvailable } from '../passkey';
import { useApp } from '../state/app';
import { useNav, useTheme } from '../state/context';
import {
  WELCOME_WORDMARK_BASE,
  WELCOME_WORDMARK_PERIOD,
  welcomeLayout,
  type WelcomeLayout,
} from '../state/loginLayout';
import { AddWindowSheet } from '../ui/AddWindowSheet';
import { availabilityFailureMessage, formatWindowLabel, removeWindowAt } from '../ui/availability';
import { PlayerAvatar } from '../ui/PlayerAvatar';
import {
  Badge,
  Btn,
  Card,
  CardList,
  Check,
  Chip,
  ChipRow,
  Field,
  IconBtn,
  Input,
  InputPrefix,
  ListIcon,
  ListRow,
  Notice,
  Page,
  Pill,
  Progress,
  Row,
  Seg,
  SegBtn,
  StateScreen,
  TextBtn,
  Txt,
} from '../ui/kit';
import { courtFromLabel, levelFromLabel } from '../ui/datetime';
import { ConsentOptions } from '../ui/consent';
import { Text } from '../ui/text';
import { AuthHead, Muted, SectionTitle } from '../ui/editorial';
import { authPhoto, displayFamily } from '../ui/theme';
import type { ScreenDef } from './types';

function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      network_unavailable: 'Sem conexão. Tente novamente.',
      request_timeout: 'A conexão demorou demais. Tente novamente.',
      invalid_phone: 'Telefone inválido.',
      rate_limited: 'Muitas tentativas. Aguarde um pouco.',
      invalid_code_or_challenge: 'Código inválido ou expirado.',
      invalid_receipt: 'Verificação expirada. Recomece o cadastro.',
      phone_already_registered: 'Este telefone já tem conta.',
      account_not_found: 'Conta não encontrada.',
      account_restricted: 'Sua conta tem uma restrição ativa. Fale com o suporte.',
      invalid_email: 'Informe um e-mail válido.',
      invalid_email_login: 'Esta credencial não serve para entrar.',
      invalid_email_change: 'Código inválido ou expirado.',
      email_already_registered: 'Este e-mail já está vinculado a uma conta.',
      email_domain_not_allowed: 'Este domínio de e-mail não é aceito.',
      email_unchanged: 'O novo e-mail é igual ao atual.',
      signup_closed: 'O cadastro está fechado neste beta.',
      email_registration_disabled: 'O cadastro por e-mail está indisponível nesta versão.',
      phone_registration_disabled: 'O cadastro por telefone está indisponível nesta versão.',
      phone_required: 'Esta ação exige telefone verificado no lançamento.',
      email_auth_disabled: 'O login por e-mail está indisponível nesta versão.',
      phone_auth_disabled: 'O login por telefone está indisponível nesta versão.',
      invalid_passkey: 'Não foi possível validar a passkey. Tente novamente.',
      passkey_already_registered: 'Esta passkey já está cadastrada.',
    };
    return messages[error.code] ?? 'Não foi possível concluir a ação.';
  }
  return 'Não foi possível concluir a ação.';
}

function phoneE164(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.startsWith('55') && digits.length >= 12) {
    return `+${digits}`;
  }
  return `+55${digits}`;
}

function maskPhone(input: string): string {
  const digits = input.replace(/\D/g, '').slice(-11);
  if (digits.length < 11) {
    return '+55 (11) 9****-1234';
  }
  return `+55 (${digits.slice(0, 2)}) ${digits[2]}****-${digits.slice(7)}`;
}

function PhoneMethodUnavailable() {
  return (
    <Page title="Telefone indisponível">
      <StateScreen
        icon="lock"
        title="Telefone indisponível nesta versão"
        text="O beta usa e-mail para entrar. O acesso por telefone volta no lançamento."
        actions={
          <>
            <Btn tone="primary" go="login">
              Voltar para entrar
            </Btn>
            <Btn tone="ghost" go="welcome">
              Início
            </Btn>
          </>
        }
      />
    </Page>
  );
}

/**
 * Scrim próprio do Welcome: fica só na parte inferior, começando transparente
 * pouco acima do bloco de CTA e ficando forte apenas sobre o título/rodapé.
 * O topo e o meio da arte ficam sem véu, e o scrim fica opaco antes da borda
 * inferior da imagem para não deixar costura.
 */
function WelcomeScrim({ layout, color }: { layout: WelcomeLayout; color: string }) {
  const gradientId = `welcome-scrim-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  if (layout.scrim.height <= 0) {
    return null;
  }
  return (
    <Svg
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: layout.scrim.top,
        height: layout.scrim.height,
      }}
      width="100%"
      height={layout.scrim.height}
      preserveAspectRatio="none"
    >
      <Defs>
        <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          {layout.scrim.stops.map((stop) => (
            <Stop
              key={stop.offset}
              offset={stop.offset}
              stopColor={color}
              stopOpacity={stop.opacity}
            />
          ))}
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${gradientId})`} />
    </Svg>
  );
}

function Welcome() {
  const nav = useNav();
  const { setAuth, setSession, loadProfile } = useApp();
  const insets = useSafeAreaInsets();
  const { palette, dark } = useTheme();
  const { width, height } = useWindowDimensions();
  const googleAvailable = googleSignInAvailable({
    platform: Platform.OS,
    enabled: authConfig.googleEnabled,
    isExpoGo: Constants.executionEnvironment === ExecutionEnvironment.StoreClient,
  });
  const device: GoogleDeviceInfo = {
    name: Platform.OS === 'ios' ? 'iPhone' : Platform.OS === 'android' ? 'Android' : 'JOGA',
    platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'unknown',
  };
  const actions = welcomeSignupActions({
    googleAvailable,
    emailEnabled: authConfig.emailEnabled,
    phoneEnabled: authConfig.phoneEnabled,
    signupMethod: authConfig.signupMethod,
  });
  const secondaryButton = actions.length > 1;
  // Geometria responsiva isolada para teste em Node. O helper desconta o
  // insets.top uma única vez porque o Shell já aplica paddingTop: statusInset.
  const layout = welcomeLayout({ width, height, insets, secondaryButton });
  const { logo, art, content } = layout;
  const scrimColor = dark ? palette.bg : authPhoto.scrim;
  const authArt = require('../../assets/editorial/auth.webp');
  const startSignup = (method: 'signup-email' | 'signup-phone') => {
    setAuth({ purpose: 'registration' });
    nav.go(method);
  };
  const google = useGoogleNativeSignIn({
    device,
    onTokens: async (tokens) => {
      await setSession(tokens);
      setAuth({ purpose: 'login', email: '', challengeId: null, verifiedChallengeId: null });
      await loadProfile();
      nav.reset('home');
    },
    onSignupRequired: () => {
      setAuth({ purpose: 'registration' });
      nav.go('signup-google');
    },
  });
  const runAction = (action: WelcomeSignupAction) => {
    if (action.id === 'google') {
      void google.start();
      return;
    }
    startSignup(action.id === 'email' ? 'signup-email' : 'signup-phone');
  };
  const primaryActions = actions.slice(0, 2);
  const extraActions = actions.slice(2);
  return (
    <View style={{ flex: 1, backgroundColor: scrimColor, overflow: 'hidden' }}>
      <Image
        source={authArt}
        resizeMode="cover"
        accessibilityIgnoresInvertColors
        style={{
          position: 'absolute',
          left: art.left,
          top: art.top,
          width: art.width,
          height: art.height,
        }}
      />
      <WelcomeScrim layout={layout} color={scrimColor} />
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: logo.top,
          left: logo.left,
        }}
      >
        <Text
          maxFontSizeMultiplier={1.2}
          style={{
            fontFamily: displayFamily,
            fontSize: logo.fontSize,
            lineHeight: logo.lineHeight,
            letterSpacing: logo.letterSpacing,
            textTransform: 'uppercase',
            color: authPhoto.ink,
            includeFontPadding: false,
          }}
        >
          {WELCOME_WORDMARK_BASE}
          <Text style={{ color: palette.lime }}>{WELCOME_WORDMARK_PERIOD}</Text>
        </Text>
      </View>
      <View
        style={{
          flex: 1,
          justifyContent: 'flex-end',
          paddingLeft: content.paddingLeft,
          paddingRight: content.paddingRight,
          paddingTop: content.paddingTop,
          paddingBottom: content.paddingBottom,
        }}
      >
        <View style={{ gap: content.gap }}>
          <View style={{ gap: content.titleGap }}>
            <Text
              maxFontSizeMultiplier={1.1}
              style={{
                fontFamily: displayFamily,
                fontSize: content.title.fontSize,
                lineHeight: content.title.lineHeight,
                letterSpacing: content.title.letterSpacing,
                textTransform: 'uppercase',
                color: authPhoto.ink,
                includeFontPadding: false,
              }}
            >
              Crie sua conta
            </Text>
            <Text
              style={{
                fontSize: content.subtitle.fontSize,
                lineHeight: content.subtitle.lineHeight,
                color: authPhoto.muted,
              }}
            >
              Escolha como começar no JOGA e entre em quadra.
            </Text>
          </View>

          <View style={{ gap: content.buttonGap }}>
            {primaryActions.map((action) => {
              const primary = action.primary;
              const busy = action.id === 'google' && google.busy;
              return (
                <Pressable
                  key={action.id}
                  onPress={() => runAction(action)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy, busy }}
                  style={({ pressed }) => ({
                    minHeight: primary
                      ? content.buttons.primaryHeight
                      : content.buttons.secondaryHeight,
                    borderRadius: 999,
                    backgroundColor: primary ? palette.lime : 'rgba(245,245,247,0.14)',
                    borderWidth: primary ? 0 : 1,
                    borderColor: primary ? undefined : 'rgba(245,245,247,0.25)',
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: busy ? 0.7 : pressed ? (primary ? 0.88 : 0.82) : 1,
                  })}
                >
                  <Text
                    style={{
                      fontSize: content.buttons.fontSize,
                      lineHeight: content.buttons.lineHeight,
                      fontWeight: primary ? '800' : '700',
                      color: primary ? palette.brandInk : authPhoto.ink,
                    }}
                  >
                    {busy ? 'Entrando com Google…' : action.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {google.error ? (
            <Notice tone="orange" icon="alert">
              {google.error}
            </Notice>
          ) : null}

          <Pressable onPress={() => nav.go('terms')} accessibilityRole="link">
            <Text
              style={{
                fontSize: content.terms.fontSize,
                lineHeight: content.terms.lineHeight,
                color: 'rgba(212,212,216,0.9)',
                textAlign: 'center',
              }}
            >
              Ao continuar, você concorda com os{' '}
              <Text style={{ color: authPhoto.ink, textDecorationLine: 'underline' }}>
                Termos de uso
              </Text>{' '}
              e a{' '}
              <Text style={{ color: authPhoto.ink, textDecorationLine: 'underline' }}>
                Política de privacidade
              </Text>
              .
            </Text>
          </Pressable>

          <View style={{ alignItems: 'center', gap: content.linksGap }}>
            {extraActions.map((action) => (
              <Pressable
                key={action.id}
                onPress={() => runAction(action)}
                accessibilityRole="button"
                style={({ pressed }) => ({
                  paddingVertical: content.passkeyLink.paddingVertical,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text
                  style={{
                    fontSize: content.passkeyLink.fontSize,
                    lineHeight: content.passkeyLink.lineHeight,
                    color: 'rgba(212,212,216,0.85)',
                  }}
                >
                  {action.label}
                </Text>
              </Pressable>
            ))}
            <Pressable
              onPress={() => {
                setAuth({ purpose: 'login' });
                nav.go('login');
              }}
              accessibilityRole="button"
              style={({ pressed }) => ({
                paddingVertical: content.loginLink.paddingVertical,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text
                style={{
                  fontSize: content.loginLink.fontSize,
                  lineHeight: content.loginLink.lineHeight,
                  fontWeight: '700',
                  color: authPhoto.ink,
                  textDecorationLine: 'underline',
                  textAlign: 'center',
                }}
              >
                Já tem uma conta? Entrar aqui
              </Text>
            </Pressable>
            <Pressable
              onPress={() => nav.go('login')}
              accessibilityRole="button"
              style={({ pressed }) => ({
                paddingVertical: content.passkeyLink.paddingVertical,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text
                style={{
                  fontSize: content.passkeyLink.fontSize,
                  lineHeight: content.passkeyLink.lineHeight,
                  color: 'rgba(212,212,216,0.85)',
                }}
              >
                Entrar com passkey
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

function OnboardingOne() {
  const { setOnboarding } = useApp();
  const [selected, setSelected] = useState<string[]>(['Futebol 5x5']);
  const [level, setLevel] = useState('Intermediário');
  const [court, setCourt] = useState('Tanto faz');
  const { palette } = useTheme();
  const nav = useNav();
  const options = ['Futebol 5x5', 'Vôlei 6x6', 'Basquete 3x3', 'Tênis'];
  const toggle = (item: string) => {
    setSelected((current) =>
      current.includes(item) ? current.filter((value) => value !== item) : [...current, item],
    );
  };
  return (
    <Page
      brandHeader
      back={false}
      footer={
        <Btn
          tone="primary"
          onPress={() => {
            setOnboarding({
              formats: selected,
              level: levelFromLabel(level),
              courtPreference: courtFromLabel(court),
            });
            nav.go('onboarding-2');
          }}
        >
          Continuar
        </Btn>
      }
    >
      <AuthHead
        step="Passo 1 de 3 · esporte"
        title="O que você joga?"
        subtitle="Escolha seus esportes. O nível e a quadra abaixo valem para o primeiro formato."
      />
      <Progress value={33} />
      <ChipRow>
        {options.map((item) => (
          <Chip
            key={item}
            on={selected.includes(item)}
            icon={item === 'Futebol 5x5' ? 'bolt' : undefined}
            onPress={() => toggle(item)}
          >
            {item}
          </Chip>
        ))}
      </ChipRow>
      <Card>
        <Txt variant="h3">Seu nível no futebol 5x5</Txt>
        <Txt variant="tiny" style={{ marginTop: 4, marginBottom: 10 }}>
          Nível autodeclarado para partidas casuais.
        </Txt>
        <Seg>
          {['Iniciante', 'Intermediário', 'Avançado'].map((item) => (
            <SegBtn key={item} on={level === item} onPress={() => setLevel(item)}>
              {item}
            </SegBtn>
          ))}
        </Seg>
      </Card>
      <Card>
        <Txt variant="h3">Onde prefere jogar?</Txt>
        <Txt variant="tiny" style={{ marginTop: 4, marginBottom: 10 }}>
          É um filtro de compatibilidade, não uma fila separada.
        </Txt>
        <Seg>
          {['Públicas', 'Particulares', 'Tanto faz'].map((item) => (
            <SegBtn key={item} on={court === item} onPress={() => setCourt(item)}>
              {item}
            </SegBtn>
          ))}
        </Seg>
      </Card>
      <Notice tone="blue" icon="info">
        Você pode mudar tudo depois em{' '}
        <Text style={{ fontWeight: '800', color: palette.ink }}>
          Perfil → Modalidades e formatos
        </Text>
        .
      </Notice>
    </Page>
  );
}

function OnboardingTwo() {
  const { onboarding, setOnboarding } = useApp();
  const { palette } = useTheme();
  const rows = [
    { day: 'Segunda', weekday: 1 },
    { day: 'Terça', weekday: 2 },
    { day: 'Quarta', weekday: 3 },
    { day: 'Quinta', weekday: 4 },
    { day: 'Sexta', weekday: 5 },
    { day: 'Sábado', weekday: 6 },
    { day: 'Domingo', weekday: 7 },
  ];
  const removeWindow = (index: number) =>
    setOnboarding({ windows: removeWindowAt(onboarding.windows, index) });
  const [editorDay, setEditorDay] = useState<number | null>(null);
  return (
    <>
      <Page
        brandHeader
        footer={
          <Btn tone="primary" go="onboarding-3">
            Continuar
          </Btn>
        }
      >
        <AuthHead
          step="Passo 2 de 3 · disponibilidade"
          title="Quando você joga?"
          subtitle="Horários da semana ajudam o matching a encontrar partidas no seu tempo."
        />
        <Progress value={66} />
        <Card>
          <Txt variant="h3">Seus horários</Txt>
          <Txt variant="tiny" style={{ marginTop: 4, marginBottom: 8 }}>
            Um horário pode valer para vários dias, e o mesmo dia pode ter mais de um horário.
          </Txt>
          <View>
            {rows.map((row, index) => {
              const entries = onboarding.windows.flatMap((window, windowIndex) =>
                window.weekday === row.weekday ? [{ window, windowIndex }] : [],
              );
              return (
                <View
                  key={row.weekday}
                  style={{
                    gap: 8,
                    paddingVertical: 11,
                    borderBottomWidth: index === rows.length - 1 ? 0 : 1,
                    borderBottomColor: palette.line,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Text
                      style={{
                        flex: 1,
                        fontSize: 14,
                        lineHeight: 17,
                        fontWeight: '800',
                        color: palette.ink,
                      }}
                    >
                      {row.day}
                    </Text>
                    <IconBtn
                      icon="plus"
                      label={`Adicionar horário de ${row.day.toLowerCase()}`}
                      onPress={() => setEditorDay(row.weekday)}
                    />
                  </View>
                  {entries.length === 0 ? (
                    <Text style={{ fontSize: 13, lineHeight: 18, color: palette.muted }}>—</Text>
                  ) : (
                    entries.map(({ window, windowIndex }) => {
                      const label = formatWindowLabel(window);
                      return (
                        <View
                          key={windowIndex}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
                        >
                          <Text
                            style={{ flex: 1, fontSize: 13, lineHeight: 18, color: palette.ink }}
                          >
                            {label}
                          </Text>
                          <IconBtn
                            icon="trash"
                            label={`Remover horário ${label} de ${row.day.toLowerCase()}`}
                            onPress={() => removeWindow(windowIndex)}
                          />
                        </View>
                      );
                    })
                  )}
                </View>
              );
            })}
          </View>
        </Card>
        <Card tone="flat">
          <Row between>
            <Txt variant="h3">Fuso</Txt>
            <Pill icon="globe">Horário de Brasília</Pill>
          </Row>
        </Card>
      </Page>
      <AddWindowSheet
        key={editorDay ?? 'closed'}
        visible={editorDay !== null}
        initialWeekday={editorDay ?? 1}
        existing={onboarding.windows}
        onClose={() => setEditorDay(null)}
        onAdd={(next) => setOnboarding({ windows: next })}
      />
    </>
  );
}

function OnboardingThree() {
  const nav = useNav();
  const { palette } = useTheme();
  const { onboarding, session, profile, catalog, setProfile, refreshCore, saveVisual } = useApp();
  const [name, setName] = useState(onboarding.displayName);
  const [busy, setBusy] = useState(false);

  const locate = async () => {
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        nav.toast('Localização não autorizada.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      if (session) {
        const updated = await api.profile.setRegionLocation(
          session.accessToken,
          position.coords.latitude,
          position.coords.longitude,
          8,
        );
        setProfile(updated);
      }
      nav.toast('Localização aproximada ativada.');
    } catch {
      nav.toast('Não foi possível obter a localização.');
    }
  };

  const finish = async () => {
    setBusy(true);
    try {
      if (session) {
        await api.profile.update(session.accessToken, name, null);
        const selected = onboarding.formats
          .map((item) => {
            const format = catalog
              .flatMap((sport) => sport.formats)
              .find((candidate) => candidate.name === item);
            return format
              ? {
                  format_id: format.id,
                  level: onboarding.level,
                  court_preference: onboarding.courtPreference,
                }
              : null;
          })
          .filter(
            (item): item is { format_id: string; level: string; court_preference: string } =>
              !!item,
          );
        if (selected.length > 0) {
          await api.profile.replaceSports(session.accessToken, selected);
        }
        await api.profile.replaceAvailability(session.accessToken, onboarding.windows);
        await saveVisual(onboarding.visual);
        await refreshCore();
      }
    } catch (cause) {
      nav.toast(availabilityFailureMessage(cause) ?? 'Não foi possível salvar o perfil agora.');
    } finally {
      setBusy(false);
      nav.reset('home');
    }
  };

  return (
    <Page
      brandHeader
      footer={
        <Btn tone="primary" onPress={finish} disabled={busy}>
          {busy ? 'Salvando…' : 'Começar a jogar'}
        </Btn>
      }
    >
      <AuthHead
        step="Passo 3 de 3 · região e avatar"
        title="Onde você aparece?"
        subtitle="Sua região aproximada e seu avatar entram no cartão e nos convites."
      />
      <Progress value={100} />
      <Card>
        <Row between>
          <Txt variant="h3">Região</Txt>
          <Badge tone="green">GPS livre</Badge>
        </Row>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 }}>
          <IconBtn icon="pin" label="Usar localização" ink onPress={locate} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 14, lineHeight: 17, fontWeight: '800', color: palette.ink }}>
              Usar localização do aparelho
            </Text>
            <Text style={{ fontSize: 13, lineHeight: 18, color: palette.muted }}>
              {profile?.region
                ? `${profile.region.city ?? 'Região'} · raio de ${profile.region.radius_km} km`
                : 'Sem região definida'}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 }}>
          <IconBtn icon="search" label="Buscar por CEP" toast="Busca por CEP é do Passe de Elite" />
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 14, lineHeight: 17, fontWeight: '800', color: palette.ink }}>
                Buscar por CEP
              </Text>
              <Badge tone="blue">ELITE</Badge>
            </View>
            <Text style={{ fontSize: 13, lineHeight: 18, color: palette.muted }}>
              Disponível no plano gratuito apenas com GPS
            </Text>
          </View>
        </View>
      </Card>
      <Card>
        <Row between>
          <Txt variant="h3">Sua foto</Txt>
          <Badge>opcional</Badge>
        </Row>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 12 }}>
          <PlayerAvatar size={112} identity={onboarding.visual} />
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontSize: 14,
                lineHeight: 17,
                fontWeight: '800',
                color: name ? palette.ink : palette.muted,
              }}
            >
              {name || 'Seu nome'}
            </Text>
            <Text style={{ fontSize: 13, lineHeight: 18, color: palette.muted }}>
              Sem foto, seu perfil usa o ícone padrão de jogador. Você pode enviar uma foto depois
              em Editar perfil.
            </Text>
          </View>
        </View>
      </Card>
      <Field label="Nome de exibição">
        <Input
          value={name}
          onChangeText={setName}
          maxLength={60}
          placeholder="Como os outros te veem"
        />
      </Field>
      <Notice tone="blue" icon="shield">
        Sua credencial de login verifica a conta, mas nunca aparece no perfil.
      </Notice>
    </Page>
  );
}

function SignupPhone() {
  const nav = useNav();
  const { auth, setAuth } = useApp();
  const [phone, setPhone] = useState('');
  // Aceite, ciência e maioridade começam desmarcados: o app não aceita pelo jogador.
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acknowledgedPrivacy, setAcknowledgedPrivacy] = useState(false);
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);

  const request = async () => {
    if (!acceptedTerms || !acknowledgedPrivacy || !adult) {
      nav.toast(
        'Aceite os Termos de uso, declare ciência da Política de privacidade e confirme que tem 18 anos ou mais.',
      );
      return;
    }
    setBusy(true);
    try {
      const challenge = await api.auth.requestChallenge(
        phoneE164(phone),
        auth.purpose === 'login' ? 'login' : 'registration',
      );
      setAuth({ phone, challengeId: challenge.challenge_id });
      nav.go('otp');
    } catch (error) {
      nav.toast(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  if (!authConfig.phoneEnabled) {
    return <PhoneMethodUnavailable />;
  }

  return (
    <Page title="Qual é o seu telefone?">
      <Txt variant="lead">
        Vamos enviar um código de 6 dígitos. Seu número não vira identidade pública.
      </Txt>{' '}
      <Field label="Telefone">
        <InputPrefix
          input={
            <Input
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              maxLength={15}
              placeholder="(11) 90000-0000"
              style={{ borderWidth: 0, borderRadius: 0, minHeight: 50 }}
            />
          }
        >
          +55
        </InputPrefix>
      </Field>
      <Notice tone="blue" icon="shield">
        {PRIVACY_NOTICE_SHORT}
      </Notice>
      <Check checked={acceptedTerms} onChange={setAcceptedTerms}>
        {LEGAL_CONSENT_COPY.terms}
      </Check>
      <Check checked={acknowledgedPrivacy} onChange={setAcknowledgedPrivacy}>
        {LEGAL_CONSENT_COPY.privacy}
      </Check>
      <Check checked={adult} onChange={setAdult}>
        {LEGAL_CONSENT_COPY.age}
      </Check>
      {LEGAL_DOC_ORDER.map((doc) => (
        <TextBtn key={doc} muted onPress={() => nav.go('terms', { doc })}>
          {LEGAL_LINK_LABELS[doc]}
        </TextBtn>
      ))}
      <Btn tone="primary" onPress={request} disabled={busy}>
        {busy ? 'Enviando…' : 'Receber código'}
      </Btn>
      <TextBtn
        muted
        onPress={() => {
          setAuth({ purpose: 'login' });
          nav.go('login');
        }}
      >
        Já tenho conta
      </TextBtn>
      <Notice icon="lock">Código de uso único, com prazo e limite de tentativas.</Notice>
    </Page>
  );
}

function Otp() {
  const nav = useNav();
  const { auth, setAuth, setSession, loadProfile, session, signOut } = useApp();
  const { palette, dark } = useTheme();
  const params = nav.params;
  const phoneChange = params.phoneChange === 1;
  const challengeParam = typeof params.challengeId === 'string' ? params.challengeId : null;
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<ElementRef<typeof TextInput>>(null);
  const effectiveChallenge = challengeParam ?? auth.challengeId;
  const masked = useMemo(() => maskPhone(auth.phone), [auth.phone]);

  if (!authConfig.phoneEnabled) {
    return <PhoneMethodUnavailable />;
  }

  const verify = async () => {
    if (!effectiveChallenge) {
      nav.toast('Solicite um novo código para continuar.');
      nav.go('signup-phone');
      return;
    }
    if (code.length !== 6) {
      nav.toast('Digite os 6 dígitos.');
      return;
    }
    setBusy(true);
    try {
      if (phoneChange) {
        if (session) {
          await api.auth.phoneChangeConfirm(session.accessToken, effectiveChallenge, code);
          await signOut();
          nav.toast('Telefone alterado. Entre novamente.');
          nav.reset('session-expired');
        }
        return;
      }
      await api.auth.verifyChallenge(effectiveChallenge, code);
      if (auth.purpose === 'login') {
        const tokens = await api.auth.login(effectiveChallenge, {
          name: Platform.OS === 'ios' ? 'iPhone' : 'Android',
          platform: Platform.OS === 'ios' ? 'ios' : 'android',
        });
        await setSession(tokens);
        await loadProfile();
        nav.reset('home');
      } else {
        setAuth({ verifiedChallengeId: effectiveChallenge });
        nav.go('passkey');
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === 'invalid_code_or_challenge') {
        nav.go('otp-error');
      } else {
        nav.toast(errorText(error));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      brandHeader
      footer={
        <Btn tone="primary" onPress={verify} disabled={busy || code.length !== 6}>
          {busy ? 'Verificando…' : 'Verificar'}
        </Btn>
      }
    >
      <AuthHead
        step="Verificação por telefone"
        title="Digite o código"
        subtitle={`Enviamos seis dígitos para ${masked}.`}
      />
      <View style={{ position: 'relative' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
          {Array.from({ length: 6 }, (_, index) => {
            const digit = code[index] ?? '';
            const active = focused && index === Math.min(code.length, 5);
            return (
              <View
                key={index}
                style={{
                  flex: 1,
                  maxWidth: 52,
                  height: 56,
                  borderRadius: 12,
                  borderWidth: active ? 2 : 1.5,
                  borderColor: active ? (dark ? palette.focus : palette.ink) : palette.lineStrong,
                  backgroundColor: palette.surface,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={{
                    fontSize: 24,
                    lineHeight: 28,
                    fontWeight: '900',
                    color: digit ? palette.ink : palette.muted,
                  }}
                >
                  {digit || '·'}
                </Text>
              </View>
            );
          })}
        </View>
        <TextInput
          ref={inputRef}
          value={code}
          onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={6}
          autoFocus
          caretHidden
          accessibilityLabel="Código de verificação de 6 dígitos"
          returnKeyType="done"
          onSubmitEditing={verify}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            opacity: 0.02,
            color: 'transparent',
            fontSize: 1,
          }}
        />
      </View>
      <Row between>
        <Txt variant="tiny">
          Expira em <Text style={{ fontWeight: '800', color: palette.ink }}>04:58</Text>
        </Txt>
        <TextBtn muted toast="Novo código em 42 s">
          Reenviar em 42 s
        </TextBtn>
      </Row>
      <TextBtn muted onPress={() => nav.go('signup-phone')}>
        Trocar número
      </TextBtn>
    </Page>
  );
}

function Passkey() {
  const nav = useNav();
  const { auth, setSession, loadProfile } = useApp();
  const [busy, setBusy] = useState(false);

  const complete = async () => {
    if (!auth.verifiedChallengeId) {
      nav.reset('onboarding-1');
      return;
    }
    setBusy(true);
    try {
      const tokens = await api.auth.register(auth.verifiedChallengeId, {
        name: Platform.OS === 'ios' ? 'iPhone' : 'Android',
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
      });
      await setSession(tokens);
      try {
        if (!passkeyAvailable()) {
          throw new Error('passkey_unavailable');
        }
        const options = await api.auth.passkeyRegistrationOptions(tokens.access_token);
        const credential = await createPasskey(options.public_key);
        await api.auth.passkeyRegistrationVerify(
          tokens.access_token,
          options.challenge_id,
          credential,
          Platform.OS === 'ios' ? 'iPhone' : 'Android',
        );
      } catch {
        nav.toast(
          'Conta criada. A passkey pode ser adicionada depois em Configurações › Segurança.',
        );
      }
      await loadProfile();
      nav.reset('onboarding-1');
    } catch (error) {
      nav.toast(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      brandHeader
      footer={
        <Btn tone="primary" icon="shield" onPress={complete} disabled={busy}>
          {busy ? 'Criando…' : 'Criar passkey'}
        </Btn>
      }
    >
      <AuthHead
        step="Segurança da conta"
        title="Crie sua passkey"
        subtitle="Entre com biometria ou bloqueio do aparelho, sem esperar código."
      />
      <Card>
        <Txt variant="h3">Sem digitar código</Txt>
        <Txt variant="sub" style={{ marginTop: 5 }}>
          A passkey fica no dispositivo, é mais rápida nas próximas vezes e pode ser revogada depois
          em Configurações › Segurança.
        </Txt>
      </Card>
      <Notice tone="blue" icon="info">
        {authConfig.phoneEnabled
          ? 'Você pode usar o telefone como alternativa, mas SMS sozinho não recupera a conta.'
          : 'Você pode entrar também pelo código enviado ao seu e-mail.'}
      </Notice>
      <Btn tone="ghost" onPress={complete} disabled={busy}>
        Agora não
      </Btn>
      <TextBtn go="passkey-unsupported" muted>
        Não consigo usar passkey neste aparelho
      </TextBtn>
    </Page>
  );
}

function Login() {
  const nav = useNav();
  const { setAuth, setSession, loadProfile } = useApp();
  const [busy, setBusy] = useState(false);
  const webUrl = process.env.EXPO_PUBLIC_WEB_URL?.trim() ?? '';

  const openVenuePanel = async () => {
    if (!webUrl) {
      nav.toast('O painel das quadras estará disponível em breve.');
      return;
    }
    try {
      await Linking.openURL(webUrl);
    } catch {
      nav.toast('Não foi possível abrir o painel agora.');
    }
  };

  const enterWithPasskey = async () => {
    if (busy) {
      return;
    }
    if (!passkeyAvailable()) {
      nav.toast('A passkey exige o development build Android; o módulo iOS ainda não existe.');
      return;
    }
    setBusy(true);
    try {
      const options = await api.auth.passkeyAuthenticationOptions();
      const credential = await getPasskey(options.public_key);
      const tokens = await api.auth.passkeyAuthenticationVerify(options.challenge_id, credential, {
        name: Platform.OS === 'ios' ? 'iPhone' : 'Android',
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
      });
      await setSession(tokens);
      await loadProfile();
      nav.reset('home');
    } catch (error) {
      nav.toast(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const finishGoogle = async (tokens: Tokens) => {
    await setSession(tokens);
    setAuth({ purpose: 'login', email: '', challengeId: null, verifiedChallengeId: null });
    await loadProfile();
    nav.reset('home');
  };

  return (
    <Page brandHeader>
      <AuthHead
        step="Acesso à conta"
        title="Entrar"
        subtitle="Use sua passkey ou outro método. A passkey é mais rápida nas próximas vezes."
      />
      <Btn tone="primary" icon="shield" onPress={enterWithPasskey} disabled={busy}>
        {busy ? 'Abrindo…' : 'Usar passkey'}
      </Btn>
      <SectionTitle right={<Muted>ou</Muted>}>Outros acessos</SectionTitle>
      <GoogleSignInButton
        device={{
          name: Platform.OS === 'ios' ? 'iPhone' : 'Android',
          platform: Platform.OS === 'ios' ? 'ios' : 'android',
        }}
        onTokens={finishGoogle}
        onSignupRequired={() => {
          setAuth({ purpose: 'registration' });
          nav.go('signup-google');
        }}
      />
      {authConfig.emailEnabled ? (
        <Btn
          tone="ghost"
          icon="mail"
          onPress={() => {
            setAuth({ purpose: 'login' });
            nav.go('login-email');
          }}
        >
          Entrar com e-mail
        </Btn>
      ) : null}
      {authConfig.phoneEnabled ? (
        <Btn
          tone="ghost"
          icon="user"
          onPress={() => {
            setAuth({ purpose: 'login' });
            nav.go('signup-phone');
          }}
        >
          Entrar com telefone
        </Btn>
      ) : null}
      <View>
        <TextBtn
          dense
          muted
          onPress={() => void openVenuePanel()}
          accessibilityRole="link"
          accessibilityLabel="Abrir o painel das quadras no navegador"
        >
          Você é uma quadra? Entrar por aqui.
        </TextBtn>
        <TextBtn dense go="forgot-password" muted>
          Esqueci minha senha
        </TextBtn>
        <TextBtn dense go="recovery" muted>
          Recuperar conta
        </TextBtn>
      </View>
    </Page>
  );
}

function Recovery() {
  const nav = useNav();
  const { palette } = useTheme();
  const items = [
    {
      icon: 'shield' as const,
      title: 'Usar passkey de outro dispositivo',
      sub: 'Recomendado',
      go: 'login',
    },
    ...(authConfig.emailEnabled
      ? [
          {
            icon: 'mail' as const,
            title: 'Redefinir senha por e-mail',
            sub: 'Código no endereço principal',
            go: 'forgot-password',
          },
        ]
      : []),
    ...(authConfig.phoneEnabled
      ? [
          {
            icon: 'user' as const,
            title: 'Receber código no telefone',
            sub: 'Só não basta sozinho',
            go: 'otp',
          },
        ]
      : []),
    {
      icon: 'chat' as const,
      title: 'Falar com suporte',
      sub: 'Análise de risco e auditoria',
      go: 'support',
    },
  ];
  return (
    <Page title="Recuperar conta">
      <Txt variant="lead">Se você perdeu o aparelho, ainda dá para voltar com segurança.</Txt>
      <CardList>
        {items.map((item, index) => (
          <ListRow
            key={item.title}
            onPress={() => nav.go(item.go)}
            last={index === items.length - 1}
          >
            <View style={{ width: 46, alignItems: 'center' }}>
              <ListIcon icon={item.icon} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                {item.title}
              </Text>
              <Text style={{ fontSize: 13, color: palette.muted, marginTop: 2 }}>{item.sub}</Text>
            </View>
            <Text style={{ color: palette.muted }}>›</Text>
          </ListRow>
        ))}
      </CardList>
      <Notice tone="red" icon="alert">
        Nunca pedimos código por telefone, chat ou e-mail fora do fluxo do app.
      </Notice>
    </Page>
  );
}

function LegalDocumentBody({ blocks }: { blocks: LegalBlock[] }) {
  const { palette } = useTheme();
  return (
    <View style={{ marginTop: 10, gap: 10 }}>
      {blocks.map((block) => {
        if (block.kind === 'title') {
          return (
            <Text
              key={block.id}
              accessibilityRole="header"
              style={{ fontSize: 16, lineHeight: 21, fontWeight: '900', color: palette.ink }}
            >
              {block.text}
            </Text>
          );
        }
        if (block.kind === 'heading') {
          return (
            <Text
              key={block.id}
              accessibilityRole="header"
              style={{
                marginTop: 6,
                fontSize: 14,
                lineHeight: 19,
                fontWeight: '800',
                color: palette.ink,
              }}
            >
              {block.text}
            </Text>
          );
        }
        if (block.kind === 'meta') {
          return (
            <Text key={block.id} style={{ fontSize: 12.5, lineHeight: 18, color: palette.muted }}>
              {block.text}
            </Text>
          );
        }
        if (block.kind === 'bullet') {
          return (
            <View
              key={block.id}
              style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingLeft: 2 }}
            >
              <Text style={{ fontSize: 13.5, lineHeight: 20, color: palette.ink }}>•</Text>
              <Text style={{ flex: 1, fontSize: 13.5, lineHeight: 20, color: palette.ink }}>
                {block.text}
              </Text>
            </View>
          );
        }
        if (block.kind === 'item') {
          return (
            <Text
              key={block.id}
              style={{
                fontSize: 13.5,
                lineHeight: 20,
                color: palette.ink,
                paddingLeft: 8,
              }}
            >
              {block.text}
            </Text>
          );
        }
        if (block.kind === 'table-head') {
          return (
            <View
              key={block.id}
              style={{
                paddingBottom: 6,
                borderBottomWidth: 1,
                borderBottomColor: palette.lineStrong,
              }}
            >
              {(block.cells ?? []).map((cell, index) => (
                <Text
                  key={index}
                  style={{ fontSize: 12.5, lineHeight: 18, fontWeight: '800', color: palette.ink }}
                >
                  {cell}
                </Text>
              ))}
            </View>
          );
        }
        if (block.kind === 'table-row') {
          return (
            <View
              key={block.id}
              style={{
                gap: 2,
                paddingVertical: 6,
                borderBottomWidth: 1,
                borderBottomColor: palette.line,
              }}
            >
              {(block.cells ?? []).map((cell, index) => (
                <Text
                  key={index}
                  style={{
                    fontSize: index === 0 ? 13 : 12.5,
                    lineHeight: 18,
                    fontWeight: index === 0 ? '800' : '400',
                    color: palette.ink,
                  }}
                >
                  {cell}
                </Text>
              ))}
            </View>
          );
        }
        return (
          <Text key={block.id} style={{ fontSize: 13.5, lineHeight: 20, color: palette.ink }}>
            {block.text}
          </Text>
        );
      })}
    </View>
  );
}

function Terms() {
  const nav = useNav();
  const { setAuth } = useApp();
  const { palette } = useTheme();
  const docParam = nav.params.doc;
  const readOnly = nav.params.readOnly === 1 || docParam !== undefined;
  const reader = LEGAL_DOCS[selectLegalDocument(docParam)];
  const blocks = useMemo(() => parseLegalDocument(reader.content), [reader.content]);
  // Aceite, ciência e maioridade começam desmarcados: o app não aceita pelo jogador.
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acknowledgedPrivacy, setAcknowledgedPrivacy] = useState(false);
  const [adult, setAdult] = useState(false);
  const items = [
    ['O JOGA intermedeia a reserva', 'A quadra é a fornecedora; o ingresso é crédito de serviço.'],
    [
      'Cancelamento tem prazo',
      'As regras de prazo, substituição e ausência aparecem no app e nos Termos.',
    ],
    [
      'Devolução segue o meio de pagamento',
      'O valor pode voltar em ingressos ou pelo meio de pagamento, conforme o caso e a lei.',
    ],
    [
      'Sem fotos livres de pessoas',
      'Identidade por ícones; fotos de quadras são de estabelecimentos.',
    ],
  ];
  return (
    <Page
      brandHeader
      footer={
        readOnly ? undefined : (
          <Btn
            tone="primary"
            disabled={!acceptedTerms || !acknowledgedPrivacy || !adult}
            onPress={() => {
              setAuth({ purpose: 'registration' });
              nav.replace(authConfig.signupMethod === 'phone' ? 'signup-phone' : 'signup-email');
            }}
          >
            Aceitar e continuar
          </Btn>
        )
      }
    >
      {readOnly ? (
        <>
          <AuthHead
            step="Documento vigente"
            title={reader.title}
            subtitle={`Versão ${LEGAL_VERSION_LABEL} · ${LEGAL_EFFECTIVE_LABEL}`}
          />
          <Card>
            <Row between>
              <Txt variant="h3">{reader.title}</Txt>
              <Badge tone="blue">{LEGAL_VERSION_LABEL}</Badge>
            </Row>
            <Txt variant="tiny" style={{ marginTop: 4 }}>
              {LEGAL_EFFECTIVE_LABEL}
            </Txt>
            <LegalDocumentBody blocks={blocks} />
          </Card>
          {LEGAL_DOC_ORDER.map((doc) => (
            <Btn key={doc} tone="ghost" onPress={() => nav.replace('terms', { doc })}>
              {LEGAL_DOCS[doc].title}
            </Btn>
          ))}
          <Btn tone="primary" back>
            Voltar
          </Btn>
        </>
      ) : (
        <>
          <AuthHead
            step="Antes de começar"
            title="Termos de uso"
            subtitle="Leia o resumo e confirme os itens obrigatórios para continuar."
          />
          <Card>
            <Txt variant="h3">O que você precisa saber</Txt>
            <View style={{ marginTop: 6 }}>
              {items.map(([title, sub], index) => (
                <View
                  key={title}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'flex-start',
                    gap: 10,
                    paddingVertical: 11,
                    borderBottomWidth: index === items.length - 1 ? 0 : 1,
                    borderBottomColor: palette.line,
                  }}
                >
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: palette.green,
                      marginTop: 6,
                    }}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: palette.ink }}>
                      {title}
                    </Text>
                    <Text style={{ fontSize: 13, color: palette.muted, marginTop: 2 }}>{sub}</Text>
                  </View>
                </View>
              ))}
            </View>
          </Card>
          <ConsentOptions
            acceptedTerms={acceptedTerms}
            onAcceptedTermsChange={setAcceptedTerms}
            acknowledgedPrivacy={acknowledgedPrivacy}
            onAcknowledgedPrivacyChange={setAcknowledgedPrivacy}
            adult={adult}
            onAdultChange={setAdult}
            onOpenDocument={(doc) => nav.go('terms', { doc })}
          />
        </>
      )}
    </Page>
  );
}

function PhoneChange() {
  const nav = useNav();
  const { session } = useApp();
  const { palette } = useTheme();
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const request = async () => {
    if (!session) {
      nav.go('otp');
      return;
    }
    setBusy(true);
    try {
      const challenge = await api.auth.phoneChangeChallenge(session.accessToken, phoneE164(phone));
      nav.go('otp', { phoneChange: 1, challengeId: challenge.challenge_id });
    } catch (error) {
      nav.toast(errorText(error));
    } finally {
      setBusy(false);
    }
  };
  if (!authConfig.phoneEnabled) {
    return <PhoneMethodUnavailable />;
  }

  return (
    <Page title="Trocar telefone">
      <Card tone="flat">
        <Row between>
          <Txt variant="tiny">Telefone atual</Txt>
          <Text style={{ fontWeight: '900', color: palette.ink, fontVariant: ['tabular-nums'] }}>
            +55 (11) 9****-1234
          </Text>
        </Row>
      </Card>
      <Field label="Novo telefone">
        <InputPrefix
          input={
            <Input
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              maxLength={15}
              placeholder="(11) 90000-0000"
              style={{ borderWidth: 0, borderRadius: 0, minHeight: 50 }}
            />
          }
        >
          +55
        </InputPrefix>
      </Field>
      <Notice tone="orange" icon="alert">
        Depois da confirmação, todas as sessões serão encerradas, inclusive esta.
      </Notice>
      <Btn tone="primary" onPress={request} disabled={busy}>
        {busy ? 'Enviando…' : 'Enviar código ao novo número'}
      </Btn>
    </Page>
  );
}

function SessionExpired() {
  return (
    <Page title="Sessão" back={false}>
      <StateScreen
        icon="lock"
        title="Sessão encerrada"
        text={
          authConfig.emailEnabled
            ? 'Por segurança, sua sessão expirou. Entre novamente com passkey ou e-mail.'
            : 'Por segurança, sua sessão expirou. Entre novamente com passkey.'
        }
        actions={
          <>
            <Btn tone="primary" go="login">
              Entrar novamente
            </Btn>
            <Btn tone="ghost" go="welcome">
              Voltar ao início
            </Btn>
          </>
        }
      />
    </Page>
  );
}

function PasskeyUnsupported() {
  return (
    <Page title="Passkey">
      <StateScreen
        icon="shield"
        title="Este aparelho não suporta passkey"
        text={
          authConfig.emailEnabled
            ? 'Você pode entrar com o e-mail e configurar uma passkey em outro dispositivo depois.'
            : 'Você pode entrar com o telefone e configurar uma passkey em outro dispositivo depois.'
        }
        actions={
          <>
            <Btn tone="primary" go={authConfig.emailEnabled ? 'login-email' : 'login'}>
              {authConfig.emailEnabled ? 'Entrar com e-mail' : 'Entrar'}
            </Btn>
            <Btn tone="ghost" go="support">
              Falar com suporte
            </Btn>
          </>
        }
      />
    </Page>
  );
}

function OtpError() {
  return (
    <Page title="Código">
      <StateScreen
        icon="alert"
        title="Código expirado"
        text="O código anterior não vale mais. Peça um novo código. Não pedimos código por telefone ou chat."
        actions={
          <>
            <Btn tone="primary" go="signup-phone">
              Pedir novo código
            </Btn>
            <Btn tone="ghost" go="login">
              Voltar para entrar
            </Btn>
          </>
        }
      />
    </Page>
  );
}

export const entranceScreens: ScreenDef[] = [
  { id: 'welcome', render: () => <Welcome /> },
  { id: 'onboarding-1', render: () => <OnboardingOne /> },
  { id: 'onboarding-2', render: () => <OnboardingTwo /> },
  { id: 'onboarding-3', render: () => <OnboardingThree /> },
  { id: 'signup-phone', render: () => <SignupPhone /> },
  { id: 'otp', render: () => <Otp /> },
  { id: 'passkey', render: () => <Passkey /> },
  { id: 'login', render: () => <Login /> },
  { id: 'recovery', render: () => <Recovery /> },
  { id: 'terms', render: () => <Terms /> },
  { id: 'phone-change', render: () => <PhoneChange /> },
  { id: 'session-expired', render: () => <SessionExpired /> },
  { id: 'passkey-unsupported', render: () => <PasskeyUnsupported /> },
  { id: 'otp-error', render: () => <OtpError /> },
];
