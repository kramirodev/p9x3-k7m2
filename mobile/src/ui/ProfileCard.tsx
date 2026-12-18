import { Image, Pressable, View, useWindowDimensions } from 'react-native';

import type { VisualCatalog, VisualIdentity } from '../api/types';
import { useTheme } from '../state/context';
import { eloFromProgress } from '../state/elo';
import { canEditProfileCard } from '../state/profileEdit';
import { Card } from './kit';
import { Icon } from './icons';
import { PlayerAvatar } from './PlayerAvatar';
import { InsigniaMark } from './InsigniaMark';
import { insigniaArtLayout } from './insigniaGeometry';
import {
  profileCardBadgeSummary,
  profileCardBadges,
  profileCardChrome,
  profileCardEloBlock,
  profileCardEloLabel,
  profileCardHeightForWidth,
  profileCardInPlacement,
  profileCardMetrics,
  profileCardPositionLabel,
  profileCardSeasonBadge,
  profileCardThemeLabel,
  PROFILE_CARD_BADGE_EMPTY_LABEL,
  resolveProfileCardEmblem,
  PROFILE_CARD_DESIGN_HEIGHT,
  PROFILE_CARD_DESIGN_WIDTH,
  type ProfileCardVariant,
} from './profileCardModel';
import { Text } from './text';
import { displayFamily, space } from './theme';
import { ThemeArt, useThemeArtPrefetch } from './themeArtView';
import {
  DEFAULT_CARD_THEME_ID,
  resolveCardSurface,
  resolveCardThemeAppearance,
  resolveCardThemeId,
} from './themes';
import { ELO_ART, eloKeyForTier, INSIGNIA_ART } from './tierArt';

export type ProfileCardData = {
  name: string;
  tag: string;
  clanName: string;
  /** `null` quando o backend não expõe o elo; não vira Bronze por conta própria. */
  tier: string | null;
  level: number | null;
  qualifier: string | null;
  seasonLabel: string | null;
  /** OP da temporada; ausente = não exibir o número no bloco do elo. */
  op?: number | null;
  /** Elo canônico do servidor; ausente = usar `qualifier` como fallback. */
  elo?: string | null;
  /** 1 = I … 4 = IV, como o servidor devolve; ausente = não montar subdivisão. */
  subdivision?: number | null;
  /** Colocação canônica do servidor; ausente = inferir só pelo qualificador. */
  inPlacement?: boolean | null;
  placementMatchesPlayed?: number | null;
  inLegend?: boolean | null;
  /** `progress` 0..1 da divisão; ausente = não inventar subdivisão. */
  divisionProgress?: number | null;
  /** Número do bloco de recorde (hoje, total de partidas). */
  record: number | null;
  /** Vitórias no mesmo recorte do recorde; ausente no perfil público. */
  wins?: number | null;
  /** Sequência atual de vitórias; ausente no perfil público enquanto sem contrato. */
  winstreak?: number | null;
  /** Posição no clã, quando o backend expõe; ausente = omitir. */
  clanPosition?: number | null;
  /** Posição geral no servidor (por OP); nula = colocação/ausente. */
  position?: number | null;
  /** Insígnias equipadas nos quadros do cartão, na ordem dos slots. */
  badges?: string[];
  /** Check-in já formatado ("92%"); ausente = mostrar "—". */
  presence?: string | null;
  /** Ingressos na carteira; ausente = omitir a linha do rodapé de métricas. */
  walletTickets?: number | null;
  /** Total de insígnias conquistadas; ausente = contar só as equipadas. */
  badgeCount?: number | null;
  /** Rodapé da temporada ("Termina em 12d 4h"); ausente = usar seasonLabel. */
  seasonCountdown?: string | null;
  /** "SEU ELO" no próprio perfil; "ELO" no perfil observado. */
  isSelf?: boolean;
  /** Esporte + formato do elo (ex.: "Futevôlei 2x2"); ausente = não exibir. */
  sportLabel?: string | null;
  visual: Partial<VisualIdentity> | null | undefined;
  catalog?: VisualCatalog;
  avatarUrl?: string | null;
};

/** Desenho fixo do card 4:5; tudo abaixo escala junto, sem quebrar o encaixe. */
const DESIGN_WIDTH = PROFILE_CARD_DESIGN_WIDTH;
const DESIGN_HEIGHT = PROFILE_CARD_DESIGN_HEIGHT;
const DESIGN_PAD = 14;

const EMBLEM_SIZE = 90;
const NAME_SIZE = 34;
const NAME_LINE = 32;
const KICKER_SIZE = 9.5;
const META_SIZE = 10.5;
const METRIC_NUMBER = 26;
const METRIC_LABEL = 9;
const METRIC_SUB = 10;
const CHECKIN_SIZE = 11.5;
const WALLET_SIZE = 9.5;
/** Medalha do card quase 2x o slot antigo (44) + o nome abaixo, em até 2 linhas. */
const BADGE_ICON = 76;
const EMPTY_BADGE_ART = insigniaArtLayout('fundador', BADGE_ICON).art;
const BADGE_TEXT = 9.5;
const BADGE_NAME = 11;
const BADGE_NAME_LINE = 13;
const COLUMN_VALUE = 20;
const COLUMN_LABEL = 8.5;
const ELO_ART_SIZE = 42;
const ELO_TITLE = 22;
const FOOTER_SIZE = 9;

/**
 * Card do perfil 4:5 (1080×1350), no layout da referência: topo com JOGA. e
 * temporada, emblema/nome/tag, win streak, slots de insígnia, três colunas,
 * bloco do elo e nome do tema no rodapé.
 *
 * `own` mantém os três textos privados ("Nenhuma insígnia equipada",
 * "Check-in…", "Ver todas"); `shared` remove só eles e mantém o resto.
 */
export function ProfileCard({
  data,
  variant = 'shared',
  imageMode = false,
  width,
  height,
  themeId,
  avatarLabel = 'Abrir perfil',
  onPress,
  onPressLabel,
  onPressAvatar,
  onPressBadges,
}: {
  data: ProfileCardData;
  variant?: ProfileCardVariant;
  imageMode?: boolean;
  width?: number;
  height?: number;
  /**
   * Card do dono do cartão (próprio, observado ou compartilhável); ausente cai
   * no card confirmado de quem está vendo; nulo/legado cai no card padrão.
   */
  themeId?: string | null;
  avatarLabel?: string;
  /** Toque no card inteiro; só a variante `own` aceita edição. */
  onPress?: () => void;
  onPressLabel?: string;
  /** Toque no emblema; a imagem compartilhável não recebe ação. */
  onPressAvatar?: () => void;
  /** Toque em "Ver todas"; só a aba do próprio perfil passa a ação. */
  onPressBadges?: () => void;
}) {
  const { cardThemeId, palette: appPalette, dark: appDark } = useTheme();
  const editable = canEditProfileCard(variant);
  // `themeId` vem do dono do cartão (perfil observado ou compartilhável):
  // `null`/ausente cai no padrão, nunca no card de quem está olhando.
  const requestedCard =
    themeId === undefined ? cardThemeId : resolveCardThemeId(themeId ?? DEFAULT_CARD_THEME_ID);
  const appearance = resolveCardThemeAppearance(requestedCard, {
    palette: appPalette,
    dark: appDark,
  });
  const art = appearance.art;
  // Aquece a arte do card conhecido antes da captura do compartilhável; a
  // chamada é deduplicada e não bloqueia. O card padrão não tem arte.
  useThemeArtPrefetch(art);
  const surface = resolveCardSurface(appearance);
  const window = useWindowDimensions();
  // A mesma conta de largura da `Page` (20px de cada lado), para o desenho não
  // passar da borda do card quando ele é usado no perfil observado.
  const cardWidth = width ?? window.width - space.screenX * 2;
  const cardHeight = height ?? profileCardHeightForWidth(cardWidth);
  // O Card tem 1px de borda; o desenho ocupa a caixa interna e escala inteiro.
  const innerWidth = Math.max(1, cardWidth - 2);
  const innerHeight = Math.max(1, cardHeight - 2);
  const scale = innerWidth / DESIGN_WIDTH;
  const artText = surface.ink;
  const artMuted = surface.muted;
  const artKicker = surface.kicker;
  const artDivider = surface.divider;
  const artShadow = surface.textShadow
    ? {
        textShadowColor: surface.textShadow.color,
        textShadowOffset: { width: 0, height: surface.textShadow.offsetY },
        textShadowRadius: surface.textShadow.radius,
      }
    : undefined;
  const cardShadow = surface.cardShadow
    ? {
        shadowColor: surface.cardShadow.color,
        shadowOpacity: surface.cardShadow.opacity,
        shadowRadius: surface.cardShadow.radius,
        shadowOffset: { width: 0, height: surface.cardShadow.offsetY },
        elevation: surface.cardShadow.elevation,
      }
    : null;
  const eloSource = data.qualifier ?? data.tier;
  const provisionalFromQualifier = profileCardInPlacement({ qualifier: data.qualifier });
  const inPlacement = profileCardInPlacement({
    elo: data.elo,
    qualifier: data.qualifier,
    inPlacement: data.inPlacement,
    provisional: provisionalFromQualifier,
  });
  const eloDisplay = eloFromProgress(eloSource, data.divisionProgress, provisionalFromQualifier);
  // Como no perfil próprio: com elo canônico mostra "COMPETIDOR III"; sem elo
  // (provisório ou contrato incompleto) mostra "EM COLOCAÇÃO"/"SEM COLOCAÇÃO".
  const eloBlock = profileCardEloBlock({
    fallbackLabel: eloDisplay.elo ? eloDisplay.label : 'SEM COLOCAÇÃO',
    elo: data.elo,
    qualifier: data.qualifier,
    subdivision: data.subdivision,
    op: data.op,
    inPlacement,
    provisional: provisionalFromQualifier,
    placementMatchesPlayed: data.placementMatchesPlayed,
    inLegend: data.inLegend,
  });
  const placementLabel = eloBlock.title;
  // Emblema (avatar e bloco de elo) sempre do elo/divisão confirmados do
  // formato principal; `inLegend` nunca transforma COROADO em LENDA, e
  // colocação/sem posição (`in_placement`/PROVISÓRIO) sempre usa em-colocacao.
  const emblemKey = resolveProfileCardEmblem(data);
  const eloArtKey = emblemKey ?? eloKeyForTier(data.qualifier) ?? eloKeyForTier(data.tier);
  const tagText = data.tag && data.tag !== '—' ? `#${data.tag}` : '';
  const levelLine = data.level != null ? `Nível ${data.level}` : '';
  const clanLine = data.clanName && data.clanName !== '—' ? data.clanName : '';
  const metaLine = [tagText, levelLine, clanLine].filter(Boolean).join(' · ');
  const badgeSlots = profileCardBadges(data.badges);
  const badgeEquipped = badgeSlots.filter(Boolean).length;
  const streakValue = data.winstreak != null ? String(data.winstreak) : '—';
  const presence = data.presence?.trim() || '—';
  const walletLine =
    data.walletTickets != null
      ? `${data.walletTickets} ${data.walletTickets === 1 ? 'ingresso' : 'ingressos'} na carteira`
      : '';
  const badgeSummary = profileCardBadgeSummary(data.badgeCount, badgeEquipped);
  const chrome = profileCardChrome(variant, { badgeSummary, presence, walletLine });
  const seasonBadge = profileCardSeasonBadge(data.seasonLabel);
  const themeLabel = profileCardThemeLabel(requestedCard);
  const positionLabel = profileCardPositionLabel({
    position: data.position,
    inPlacement,
  });
  const metrics = profileCardMetrics({
    record: data.record,
    wins: data.wins,
    presence: data.presence,
  });
  const eloBlockLabel = profileCardEloLabel({
    isSelf: data.isSelf,
    sportLabel: data.sportLabel,
  });
  const eloBlockContext = data.isSelf === false ? 'ELO' : 'SEU ELO';
  const eloBlockAccessibility = `${eloBlockContext}${data.sportLabel?.trim() ? ` (${data.sportLabel.trim()})` : ''}: ${placementLabel}${
    eloBlock.op && eloBlock.op !== '—' ? ` · ${eloBlock.op} OP` : ''
  }`;
  const emblem = (
    <PlayerAvatar
      size={EMBLEM_SIZE}
      avatarUrl={data.avatarUrl}
      identity={data.visual}
      catalog={data.catalog}
      emblemTier={emblemKey}
    />
  );

  return (
    <Card
      padding={0}
      onPress={editable ? onPress : undefined}
      accessibilityLabel={editable && onPress ? onPressLabel : undefined}
      style={{
        width: imageMode ? cardWidth : undefined,
        height: cardHeight,
        overflow: 'hidden',
        backgroundColor: surface.background,
        borderColor: surface.borderColor,
        ...cardShadow,
      }}
    >
      {art ? (
        <>
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
          >
            <ThemeArt art={art} />
          </View>
          {/* Véus por altura resolvidos no `resolveCardSurface`: os cards
              escuros mantêm o véu aprovado; o `ceu-branco` recebe papel forte
              no topo e lavagem progressiva até o rodapé, para todos os textos
              ficarem legíveis sobre a lua. O card padrão não tem arte. */}
          {surface.veils.map((veil, index) => (
            <View
              key={`${veil.topPct}-${veil.heightPct}-${index}`}
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: `${veil.topPct}%` as `${number}%`,
                left: 0,
                right: 0,
                height: `${veil.heightPct}%` as `${number}%`,
                backgroundColor: veil.color,
                opacity: veil.opacity,
              }}
            />
          ))}
        </>
      ) : null}

      <View
        style={{
          position: 'absolute',
          left: (innerWidth - DESIGN_WIDTH) / 2,
          top: (innerHeight - DESIGN_HEIGHT) / 2,
          width: DESIGN_WIDTH,
          height: DESIGN_HEIGHT,
          padding: DESIGN_PAD,
          transform: [{ scale }],
        }}
      >
        <View style={{ flex: 1 }}>
          {/* 1. Topo da referência: marca à esquerda, temporada à direita. */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1}
              style={[
                artShadow,
                {
                  fontFamily: displayFamily,
                  fontSize: 17,
                  lineHeight: 17,
                  letterSpacing: 0.2,
                  color: artText,
                  includeFontPadding: false,
                },
              ]}
            >
              JOGA.
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              maxFontSizeMultiplier={1}
              style={[
                artShadow,
                {
                  flexShrink: 1,
                  fontSize: 8.5,
                  lineHeight: 11,
                  fontWeight: '800',
                  letterSpacing: 1.3,
                  textTransform: 'uppercase',
                  color: artMuted,
                  includeFontPadding: false,
                },
              ]}
            >
              {seasonBadge}
            </Text>
          </View>

          {/* 2. Emblema/avatar grande à esquerda; colocação, nome e tag à direita. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 4 }}>
            {onPressAvatar && !imageMode ? (
              <Pressable
                onPress={onPressAvatar}
                accessibilityRole="button"
                accessibilityLabel={avatarLabel}
                hitSlop={8}
                style={({ pressed }) => ({ opacity: pressed ? 0.82 : 1 })}
              >
                {emblem}
              </Pressable>
            ) : (
              emblem
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View
                  style={{
                    width: 14,
                    height: 2,
                    borderRadius: 1,
                    backgroundColor: surface.accent,
                  }}
                />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}
                  maxFontSizeMultiplier={1}
                  style={[
                    artShadow,
                    {
                      flexShrink: 1,
                      fontSize: KICKER_SIZE,
                      lineHeight: KICKER_SIZE + 2,
                      fontWeight: '800',
                      letterSpacing: 1.2,
                      textTransform: 'uppercase',
                      color: artKicker,
                      includeFontPadding: false,
                    },
                  ]}
                >
                  {placementLabel}
                </Text>
              </View>
              <Text
                numberOfLines={2}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                maxFontSizeMultiplier={1}
                style={[
                  artShadow,
                  {
                    marginTop: 4,
                    fontFamily: displayFamily,
                    fontSize: NAME_SIZE,
                    lineHeight: NAME_LINE,
                    letterSpacing: -0.6,
                    textTransform: 'uppercase',
                    color: artText,
                    includeFontPadding: false,
                  },
                ]}
              >
                {data.name}
              </Text>
              {metaLine ? (
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.68}
                  maxFontSizeMultiplier={1}
                  style={[
                    artShadow,
                    {
                      marginTop: 3,
                      fontSize: META_SIZE,
                      lineHeight: META_SIZE + 3,
                      fontWeight: '500',
                      color: artMuted,
                      includeFontPadding: false,
                    },
                  ]}
                >
                  {metaLine}
                </Text>
              ) : null}
            </View>
          </View>

          {/* 3. Win streak sempre; check-in e carteira só na variante own. */}
          <View
            style={{
              marginTop: 6,
              borderTopWidth: 1,
              borderTopColor: artDivider,
              paddingTop: 5,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}
              accessible
              accessibilityLabel={`${streakValue} vitórias seguidas`}
            >
              <Text
                maxFontSizeMultiplier={1}
                style={[
                  artShadow,
                  {
                    fontFamily: displayFamily,
                    fontSize: METRIC_NUMBER,
                    lineHeight: METRIC_NUMBER,
                    color: artText,
                    fontVariant: ['tabular-nums'],
                    includeFontPadding: false,
                  },
                ]}
              >
                {streakValue}
              </Text>
              <View style={{ flexShrink: 1 }}>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1}
                  style={[
                    artShadow,
                    {
                      fontSize: METRIC_LABEL,
                      lineHeight: METRIC_LABEL + 2,
                      fontWeight: '800',
                      letterSpacing: 0.6,
                      textTransform: 'uppercase',
                      color: artText,
                      includeFontPadding: false,
                    },
                  ]}
                >
                  WIN STREAK
                </Text>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1}
                  style={[
                    artShadow,
                    {
                      fontSize: METRIC_SUB,
                      lineHeight: METRIC_SUB + 2,
                      color: artMuted,
                      includeFontPadding: false,
                    },
                  ]}
                >
                  vitórias seguidas
                </Text>
              </View>
            </View>
            {chrome.checkin ? (
              <View
                style={{ alignItems: 'flex-end', gap: 1, flexShrink: 1 }}
                accessible
                accessibilityLabel={`${chrome.checkin}${chrome.wallet ? `. ${chrome.wallet}` : ''}`}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  maxFontSizeMultiplier={1}
                  style={[
                    artShadow,
                    {
                      fontSize: CHECKIN_SIZE,
                      lineHeight: CHECKIN_SIZE + 4,
                      fontWeight: '800',
                      color: artText,
                      fontVariant: ['tabular-nums'],
                      includeFontPadding: false,
                    },
                  ]}
                >
                  {chrome.checkin}
                </Text>
                {chrome.wallet ? (
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={1}
                    style={[
                      artShadow,
                      {
                        fontSize: WALLET_SIZE,
                        lineHeight: WALLET_SIZE + 3,
                        color: artMuted,
                        includeFontPadding: false,
                      },
                    ]}
                  >
                    {chrome.wallet}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>

          {/* 4. Insígnias: resumo e "Ver todas" só no own; três slots com arte + nome. */}
          <View
            style={{
              marginTop: 6,
              borderTopWidth: 1,
              borderTopColor: artDivider,
              paddingTop: 6,
            }}
          >
            {chrome.badgeSummary ? (
              chrome.badgeSummary === PROFILE_CARD_BADGE_EMPTY_LABEL ? (
                <View
                  accessible
                  accessibilityLabel={chrome.badgeSummary}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <Icon name="shield" size={13} color={artText} />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={1}
                    style={[
                      artShadow,
                      {
                        flexShrink: 1,
                        fontSize: BADGE_TEXT,
                        lineHeight: BADGE_TEXT + 3,
                        fontWeight: '700',
                        color: artText,
                        textAlign: 'center',
                        includeFontPadding: false,
                      },
                    ]}
                  >
                    {chrome.badgeSummary}
                  </Text>
                </View>
              ) : (
                <Pressable
                  onPress={onPressBadges}
                  disabled={!onPressBadges}
                  accessibilityRole={onPressBadges ? 'button' : undefined}
                  accessibilityLabel={chrome.badgeSummary}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      flex: 1,
                      minWidth: 0,
                    }}
                  >
                    <Icon name="shield" size={13} color={artText} />
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      maxFontSizeMultiplier={1}
                      style={[
                        artShadow,
                        {
                          flexShrink: 1,
                          fontSize: BADGE_TEXT,
                          lineHeight: BADGE_TEXT + 3,
                          fontWeight: '700',
                          color: artText,
                          includeFontPadding: false,
                        },
                      ]}
                    >
                      {chrome.badgeSummary}
                    </Text>
                  </View>
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1}
                    style={[
                      artShadow,
                      {
                        fontSize: BADGE_TEXT,
                        lineHeight: BADGE_TEXT + 3,
                        color: artMuted,
                        includeFontPadding: false,
                      },
                    ]}
                  >
                    {chrome.seeAll}
                  </Text>
                </Pressable>
              )
            ) : null}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                justifyContent: 'center',
                gap: 8,
                marginTop: chrome.badgeSummary ? 5 : 0,
              }}
            >
              {badgeSlots.map((badge, index) => (
                <View
                  key={`${badge ?? 'empty'}-${index}`}
                  style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 4 }}
                  accessible
                  accessibilityLabel={badge ? `Insígnia ${badge}` : 'Espaço de insígnia vago'}
                >
                  <View
                    style={{
                      width: BADGE_ICON,
                      height: BADGE_ICON,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {badge ? (
                      <InsigniaMark
                        name={badge}
                        size={BADGE_ICON}
                        fallback={<Icon name="medal" size={BADGE_ICON * 0.7} color={artMuted} />}
                      />
                    ) : (
                      <Image
                        source={INSIGNIA_ART.fundador}
                        style={{
                          width: EMPTY_BADGE_ART,
                          height: EMPTY_BADGE_ART,
                          opacity: surface.emptyBadgeOpacity,
                          tintColor: artMuted,
                        }}
                        resizeMode="contain"
                        accessibilityIgnoresInvertColors
                      />
                    )}
                  </View>
                  {badge ? (
                    <Text
                      numberOfLines={2}
                      adjustsFontSizeToFit
                      minimumFontScale={0.78}
                      maxFontSizeMultiplier={1}
                      style={[
                        artShadow,
                        {
                          alignSelf: 'stretch',
                          fontSize: BADGE_NAME,
                          lineHeight: BADGE_NAME_LINE,
                          fontWeight: '700',
                          color: artText,
                          textAlign: 'center',
                          includeFontPadding: false,
                        },
                      ]}
                    >
                      {badge}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          </View>

          {/* 5. Três colunas: valor real ou "—" para ausência, sem inventar número. */}
          <View
            style={{
              marginTop: 6,
              borderTopWidth: 1,
              borderTopColor: artDivider,
              paddingTop: 5,
              flexDirection: 'row',
            }}
          >
            {metrics.map((metric, index) => (
              <View
                key={metric.label}
                style={{
                  flex: 1,
                  minWidth: 0,
                  alignItems: 'center',
                  gap: 1,
                  borderLeftWidth: index === 0 ? 0 : 1,
                  borderLeftColor: artDivider,
                  paddingHorizontal: 4,
                }}
                accessible
                accessibilityLabel={`${metric.label}: ${metric.value}`}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}
                  maxFontSizeMultiplier={1}
                  style={[
                    artShadow,
                    {
                      fontFamily: displayFamily,
                      fontSize: COLUMN_VALUE,
                      lineHeight: COLUMN_VALUE + 1,
                      color: artText,
                      fontVariant: ['tabular-nums'],
                      includeFontPadding: false,
                    },
                  ]}
                >
                  {metric.value}
                </Text>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1}
                  style={[
                    artShadow,
                    {
                      fontSize: COLUMN_LABEL,
                      lineHeight: COLUMN_LABEL + 2,
                      fontWeight: '800',
                      letterSpacing: 0.7,
                      textTransform: 'uppercase',
                      color: artMuted,
                      includeFontPadding: false,
                    },
                  ]}
                >
                  {metric.label}
                </Text>
              </View>
            ))}
          </View>

          {/* 6. Bloco do elo: emblema + "SEU ELO"/"ELO" e a colocação. */}
          <View
            style={{
              marginTop: 9,
              borderWidth: 1,
              borderColor: surface.panelBorder,
              borderRadius: 12,
              overflow: 'hidden',
              backgroundColor: surface.panelBackground ?? undefined,
            }}
            accessible
            accessibilityLabel={eloBlockAccessibility}
          >
            {surface.panelBackground == null && surface.panelOverlayColor ? (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: 0,
                  right: 0,
                  bottom: 0,
                  left: 0,
                  backgroundColor: surface.panelOverlayColor,
                  opacity: surface.panelOverlayOpacity,
                }}
              />
            ) : null}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                paddingHorizontal: 10,
                paddingVertical: 8,
              }}
            >
              {eloArtKey ? (
                <Image
                  source={ELO_ART[eloArtKey]}
                  style={{ width: ELO_ART_SIZE, height: ELO_ART_SIZE }}
                  resizeMode="contain"
                  accessibilityIgnoresInvertColors
                />
              ) : (
                <Icon name="shield" size={Math.round(ELO_ART_SIZE * 0.78)} color={artMuted} />
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.65}
                  maxFontSizeMultiplier={1}
                  style={[
                    artShadow,
                    {
                      fontSize: KICKER_SIZE - 1,
                      lineHeight: KICKER_SIZE + 1,
                      fontWeight: '800',
                      letterSpacing: 1.2,
                      textTransform: 'uppercase',
                      color: artMuted,
                      includeFontPadding: false,
                    },
                  ]}
                >
                  {eloBlockLabel}
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.55}
                  maxFontSizeMultiplier={1}
                  style={[
                    artShadow,
                    {
                      marginTop: 1,
                      fontFamily: displayFamily,
                      fontSize: ELO_TITLE,
                      lineHeight: ELO_TITLE + 2,
                      textTransform: 'uppercase',
                      color: artText,
                      includeFontPadding: false,
                    },
                  ]}
                >
                  {placementLabel}
                </Text>
              </View>
              {eloBlock.op != null ? (
                <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1}
                    style={[
                      artShadow,
                      {
                        fontFamily: displayFamily,
                        fontSize: ELO_TITLE,
                        lineHeight: ELO_TITLE + 2,
                        color: artText,
                        fontVariant: ['tabular-nums'],
                        includeFontPadding: false,
                      },
                    ]}
                  >
                    {eloBlock.op}
                  </Text>
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1}
                    style={[
                      artShadow,
                      {
                        fontSize: KICKER_SIZE - 1,
                        lineHeight: KICKER_SIZE + 1,
                        fontWeight: '800',
                        letterSpacing: 1.2,
                        textTransform: 'uppercase',
                        color: artMuted,
                        includeFontPadding: false,
                      },
                    ]}
                  >
                    OP
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* 7. Rodapé: nome do tema atual e a posição geral, quando existe. */}
          <View
            style={{
              marginTop: 'auto',
              borderTopWidth: 1,
              borderTopColor: artDivider,
              paddingTop: 5,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                flexShrink: 1,
                minWidth: 0,
              }}
            >
              <View
                style={{ width: 14, height: 2, borderRadius: 1, backgroundColor: surface.accent }}
              />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1}
                style={[
                  artShadow,
                  {
                    flexShrink: 1,
                    fontSize: FOOTER_SIZE,
                    lineHeight: FOOTER_SIZE + 2,
                    fontWeight: '800',
                    letterSpacing: 1.1,
                    textTransform: 'uppercase',
                    color: artMuted,
                    includeFontPadding: false,
                  },
                ]}
              >
                {themeLabel}
              </Text>
            </View>
            {positionLabel ? (
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1}
                accessibilityLabel={`Posição geral: ${positionLabel.replace(' GERAL', '')}`}
                style={[
                  artShadow,
                  {
                    flexShrink: 0,
                    fontSize: FOOTER_SIZE,
                    lineHeight: FOOTER_SIZE + 2,
                    fontWeight: '800',
                    letterSpacing: 1.1,
                    textTransform: 'uppercase',
                    color: artText,
                    fontVariant: ['tabular-nums'],
                    includeFontPadding: false,
                  },
                ]}
              >
                {positionLabel}
              </Text>
            ) : null}
          </View>
        </View>
      </View>
    </Card>
  );
}
