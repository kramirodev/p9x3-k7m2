import { dark, light, type Palette } from './theme.ts';

export type ThemeArtKey =
  | 'noite-quadra'
  | 'golden-hour'
  | 'dia-de-jogo'
  | 'ceu-vermelho'
  | 'ceu-claro'
  | 'basquete'
  | 'praia-sunset'
  | 'futebol'
  | 'ceu-branco'
  | 'volei'
  | 'ceu-preto';

export type ThemeId =
  | 'claro'
  | 'escuro'
  | 'noite-quadra'
  | 'golden-hour'
  | 'dia-de-jogo'
  | 'ceu-vermelho'
  | 'ceu-claro';

/** Card padrão, sempre disponível, independente da posse de cards da temporada. */
export const DEFAULT_CARD_THEME_ID = 'noite-quadra' as const;

/**
 * Cards reais da temporada (Q-88), na ordem canônica do backend e do seletor.
 * `owned_theme_ids` do servidor nunca inclui o card padrão e é normalizado
 * por esta ordem.
 */
export const SEASON_CARD_THEME_IDS = [
  'basquete',
  'praia-sunset',
  'futebol',
  'ceu-branco',
  'volei',
  'ceu-preto',
] as const;

export type SeasonCardThemeId = (typeof SEASON_CARD_THEME_IDS)[number];

/** Todos os cards de perfil válidos: padrão primeiro, depois os da temporada. */
export const CARD_THEME_IDS = [DEFAULT_CARD_THEME_ID, ...SEASON_CARD_THEME_IDS] as const;

export type CardThemeId = (typeof CARD_THEME_IDS)[number];

export type CardThemeTrack = 'free' | 'pass';

export type CardTheme = {
  id: CardThemeId;
  /** Nome curto em pt-BR usado no seletor, no card e na trilha. */
  name: string;
  /**
   * Arte canônica do card. O card padrão não a renderiza (usa as cores do tema
   * do app via `resolveCardThemeAppearance`/`cardThemeArtwork`); o campo fica
   * tipado como `ThemeArtKey` para a trilha e a cerimônia dos cards reais.
   */
  art: ThemeArtKey;
  dark: boolean;
  palette: Palette;
  /** Nível da temporada que entrega o card; `null` no card padrão. */
  level: number | null;
  /** Trilha que entrega o card; `null` no card padrão. */
  track: CardThemeTrack | null;
  /** Código do SeasonItem no backend (`category='card'`); `null` no padrão. */
  itemCode: string | null;
};

export type CardThemeAppTheme = { palette: Palette; dark: boolean };

export type CardThemeAppearance = {
  card: CardTheme;
  /** `null` no card padrão: sem arte/imagem, só as cores do tema do app. */
  art: ThemeArtKey | null;
  dark: boolean;
  palette: Palette;
  isDefault: boolean;
};

/** Camada retangular de véu sobre a arte, em porcentagem da altura do card. */
export type CardArtVeil = {
  topPct: number;
  heightPct: number;
  color: string;
  opacity: number;
};

export type CardSurfaceMode = 'dark-art' | 'light-art' | 'default-dark' | 'default-light';

/**
 * Tokens de pintura do card resolvidos para o `ProfileCard`, o story e o
 * compartilhável. Os cards escuros preservam exatamente os véus e overlays
 * aprovados; os claros ganham tratamento próprio de papel, tinta e hierarquia.
 */
export type CardThemeSurface = {
  mode: CardSurfaceMode;
  background: string;
  borderColor: string;
  cardShadow: {
    color: string;
    opacity: number;
    radius: number;
    offsetY: number;
    elevation: number;
  } | null;
  veils: CardArtVeil[];
  ink: string;
  muted: string;
  /** Rótulo pequeno de destaque acima do nome (ex.: "COROADO III"). */
  kicker: string;
  /** Traços de acento (marca curta ao lado de kicker e rodapé). */
  accent: string;
  divider: string;
  panelBorder: string;
  /** Fundo opaco do bloco do elo nos cards claros; `null` usa o overlay dos escuros. */
  panelBackground: string | null;
  panelOverlayColor: string | null;
  panelOverlayOpacity: number;
  textShadow: { color: string; offsetY: number; radius: number } | null;
  emptyBadgeOpacity: number;
  /** Véu do palco 9:16 do story quando há arte; `null` no card padrão. */
  storyVeil: { color: string; opacity: number } | null;
};

/**
 * Pior caso de cor da arte do `ceu-branco`: a sombra mais escura da lua
 * vermelha (amostra da arte, ~#190E0A). É contra ela que o véu de papel e a
 * tinta precisam manter contraste.
 */
export const LIGHT_ART_WORST_BG = '#190E0A';

const LIGHT_ART_PAPER = '#F7F2E9';
const LIGHT_ART_BASE_VEIL = 0.72;
const LIGHT_ART_WASH_START_PCT = 40;
const LIGHT_ART_WASH_BANDS = 12;
const LIGHT_ART_WASH_TOTAL = 0.55;

function lightArtVeils(color: string): CardArtVeil[] {
  const veils: CardArtVeil[] = [{ topPct: 0, heightPct: 100, color, opacity: LIGHT_ART_BASE_VEIL }];
  const span = 100 - LIGHT_ART_WASH_START_PCT;
  const bandHeight = span / LIGHT_ART_WASH_BANDS;
  for (let index = 1; index <= LIGHT_ART_WASH_BANDS; index += 1) {
    const t = index / LIGHT_ART_WASH_BANDS;
    // Cada faixa é um véu próprio sobre a base; a rampa sobe suave e fecha
    // quase opaca no rodapé (alfa acumulado = 1 - (1 - base) * (1 - faixa)).
    const opacity = LIGHT_ART_WASH_TOTAL * (1 - (1 - t) ** 1.7);
    veils.push({
      topPct: LIGHT_ART_WASH_START_PCT + (index - 1) * bandHeight,
      // Sobreposição mínima evita fresta de 1px entre faixas no render.
      heightPct: bandHeight + 0.25,
      color,
      opacity: Math.round(opacity * 1000) / 1000,
    });
  }
  return veils;
}

/**
 * Aparência efetiva do card: o card padrão (id interno legado `noite-quadra`)
 * não tem arte própria e usa a paleta claro/escuro do tema atual do app. Os
 * seis cards da temporada mantêm arte e paleta canônicas.
 */
export function resolveCardThemeAppearance(
  id: string | null | undefined,
  appTheme: CardThemeAppTheme,
): CardThemeAppearance {
  const card = cardThemeById(id);
  if (card.id === DEFAULT_CARD_THEME_ID) {
    return {
      card,
      art: null,
      dark: appTheme.dark,
      palette: appTheme.palette,
      isDefault: true,
    };
  }
  return {
    card,
    art: card.art,
    dark: card.dark,
    palette: card.palette,
    isDefault: false,
  };
}

/**
 * Tokens de pintura do card a partir da aparência resolvida.
 *
 * - `dark-art`: cards escuros aprovados, com os mesmos véus/overlay de antes.
 * - `light-art`: `ceu-branco` sobre véu de papel forte (0,72) + lavagem suave
 *   até o rodapé; tinta espresso, sépia e acento vinho legíveis até sobre a
 *   sombra mais escura da lua, sem glow branco no texto.
 * - `default-light`: card Padrão sem arte no tema claro do app — superfície
 *   cinza-claro sobre a página branca, borda/sombra, divisores e bloco do elo
 *   com contraste real.
 * - `default-dark`: card Padrão sem arte no tema escuro, preservado.
 */
export function resolveCardSurface(appearance: CardThemeAppearance): CardThemeSurface {
  const { palette, dark, art, isDefault } = appearance;
  if (isDefault) {
    if (!dark) {
      return {
        mode: 'default-light',
        background: palette.surface2,
        borderColor: '#D4D4DA',
        cardShadow: { color: '#000000', opacity: 0.08, radius: 14, offsetY: 4, elevation: 3 },
        veils: [],
        ink: palette.ink,
        muted: palette.inkSoft,
        kicker: palette.brand,
        accent: palette.brand,
        divider: '#8A8A93',
        panelBorder: '#8A8A93',
        panelBackground: palette.surface,
        panelOverlayColor: null,
        panelOverlayOpacity: 0,
        textShadow: null,
        emptyBadgeOpacity: 0.3,
        storyVeil: null,
      };
    }
    return {
      mode: 'default-dark',
      background: palette.bg,
      borderColor: 'transparent',
      cardShadow: null,
      veils: [],
      ink: palette.ink,
      muted: palette.muted,
      kicker: palette.muted,
      accent: palette.lime,
      divider: palette.lineOnInk,
      panelBorder: palette.lineOnInk,
      panelBackground: null,
      panelOverlayColor: palette.bg,
      panelOverlayOpacity: 0.32,
      textShadow: null,
      emptyBadgeOpacity: 0.18,
      storyVeil: null,
    };
  }
  if (!dark && art) {
    return {
      mode: 'light-art',
      background: palette.bg,
      borderColor: '#D9CDBC',
      cardShadow: { color: '#2A170D', opacity: 0.16, radius: 14, offsetY: 4, elevation: 3 },
      veils: lightArtVeils(LIGHT_ART_PAPER),
      ink: palette.ink,
      muted: palette.muted,
      kicker: palette.limeDeep,
      accent: palette.lime,
      divider: palette.line,
      panelBorder: palette.lineSubtle,
      panelBackground: palette.surface,
      panelOverlayColor: null,
      panelOverlayOpacity: 0,
      textShadow: null,
      emptyBadgeOpacity: 0.3,
      storyVeil: { color: LIGHT_ART_PAPER, opacity: 0.78 },
    };
  }
  return {
    mode: 'dark-art',
    background: palette.bg,
    borderColor: 'transparent',
    cardShadow: null,
    veils: [
      { topPct: 0, heightPct: 100, color: palette.bg, opacity: 0.45 },
      { topPct: 45, heightPct: 55, color: palette.bg, opacity: 0.2 },
      { topPct: 78, heightPct: 22, color: palette.bg, opacity: 0.16 },
    ],
    ink: palette.onInk,
    muted: palette.softOnInk,
    kicker: palette.softOnInk,
    accent: palette.lime,
    divider: palette.lineOnInk,
    panelBorder: palette.lineOnInk,
    panelBackground: null,
    panelOverlayColor: palette.bg,
    panelOverlayOpacity: 0.32,
    textShadow: { color: 'rgba(0, 0, 0, 0.82)', offsetY: 1, radius: 6 },
    emptyBadgeOpacity: 0.18,
    storyVeil: { color: palette.bg, opacity: 0.42 },
  };
}

/** Arte renderizada do card; o padrão não tem arte (só as cores do tema). */
export function cardThemeArtwork(card: CardTheme): ThemeArtKey | null {
  return card.id === DEFAULT_CARD_THEME_ID ? null : card.art;
}

/**
 * Resolve qualquer `theme_id` para um card canônico: nulo, cache antigo, arte
 * removida, tema do app ou valor desconhecido caem no card padrão.
 */
export function resolveCardThemeId(id: string | null | undefined): CardThemeId {
  return isCardThemeId(id) ? id : DEFAULT_CARD_THEME_ID;
}

export type Theme = {
  id: ThemeId;
  /** Nome curto em pt-BR mostrado no seletor. */
  name: string;
  dark: boolean;
  palette: Palette;
  art: ThemeArtKey;
};

const noiteQuadra: Palette = {
  bg: '#070B16',
  surface: '#0D1524',
  surface2: '#121D31',
  surface3: '#182640',
  ink: '#EAF2FF',
  inkSoft: '#9CB3CE',
  muted: '#A9BED8',
  subtle: '#7E94B2',
  line: '#1D2B42',
  lineSubtle: '#2A3C58',
  lineStrong: '#7A93B4',
  lime: '#38F2C8',
  limeDeep: '#7AFFDF',
  limeSoft: '#102C2C',
  brand: '#38F2C8',
  brandStrong: '#8CFFE6',
  brandInk: '#03130F',
  focus: '#8CFFE6',
  blue: '#7AA7FF',
  blueSoft: '#12213F',
  green: '#5BE3B8',
  greenSoft: '#0F2A26',
  orange: '#FFC46B',
  orangeSoft: '#2C2213',
  red: '#FF8C8C',
  redSoft: '#2E161B',
  success: '#5BE3B8',
  warning: '#FFC46B',
  danger: '#FF8C8C',
  info: '#7AA7FF',
  onInk: '#EAF2FF',
  softOnInk: '#A9BED8',
  lineOnInk: '#2A3C58',
  heat1: '#0D1524',
  heat2: '#121D31',
  heat3: '#7E94B2',
  heat4: '#38F2C8',
  progressTrack: '#1D2B42',
};

const goldenHour: Palette = {
  bg: '#160B26',
  surface: '#211231',
  surface2: '#2B183F',
  surface3: '#3A2153',
  ink: '#FFF3DC',
  inkSoft: '#D3B7DA',
  muted: '#D8C0DE',
  subtle: '#B298BE',
  line: '#3B2452',
  lineSubtle: '#4A2F63',
  lineStrong: '#B08FC2',
  lime: '#FFC94A',
  limeDeep: '#FFE08A',
  limeSoft: '#3A2917',
  brand: '#FFC94A',
  brandStrong: '#FFE08A',
  brandInk: '#221403',
  focus: '#FFE08A',
  blue: '#9DB8FF',
  blueSoft: '#241F44',
  green: '#8FE0B0',
  greenSoft: '#1B3225',
  orange: '#FF9F35',
  orangeSoft: '#3A2410',
  red: '#FF8A8A',
  redSoft: '#3A1620',
  success: '#8FE0B0',
  warning: '#FFC94A',
  danger: '#FF8A8A',
  info: '#9DB8FF',
  onInk: '#FFF3DC',
  softOnInk: '#D8C0DE',
  lineOnInk: '#4A2F63',
  heat1: '#211231',
  heat2: '#2B183F',
  heat3: '#B298BE',
  heat4: '#FFC94A',
  progressTrack: '#3B2452',
};

const diaDeJogo: Palette = {
  bg: '#F6EDDC',
  surface: '#FFFBF2',
  surface2: '#EFE2C9',
  surface3: '#E7D6B8',
  ink: '#1C241C',
  inkSoft: '#58614F',
  muted: '#555F4C',
  subtle: '#5F6A53',
  line: '#DCCDAF',
  lineSubtle: '#E5D9C0',
  lineStrong: '#8C8168',
  lime: '#2F5540',
  limeDeep: '#3C6B50',
  limeSoft: '#DDE9DB',
  brand: '#2F5540',
  brandStrong: '#8FBE9C',
  brandInk: '#FFFBF2',
  focus: '#2F5540',
  blue: '#2B5B75',
  blueSoft: '#DAE8EF',
  green: '#2F6B4B',
  greenSoft: '#DDE9DB',
  orange: '#7A4A12',
  orangeSoft: '#F5E2C4',
  red: '#A33127',
  redSoft: '#F5DCD3',
  success: '#2F6B4B',
  warning: '#7A4A12',
  danger: '#A33127',
  info: '#2B5B75',
  onInk: '#FFFBF2',
  softOnInk: '#D6CBB3',
  lineOnInk: '#4A4534',
  heat1: '#EFE2C9',
  heat2: '#E5D9C0',
  heat3: '#8A8B77',
  heat4: '#2F5540',
  progressTrack: '#DCCDAF',
};

const ceuVermelho: Palette = {
  bg: '#080104',
  surface: '#150409',
  surface2: '#1F060C',
  surface3: '#2C0911',
  ink: '#FFEDEB',
  inkSoft: '#CFA4A4',
  muted: '#D9B2B1',
  subtle: '#B38282',
  line: '#3A0D14',
  lineSubtle: '#4E121B',
  lineStrong: '#B65A62',
  lime: '#FF5C63',
  limeDeep: '#FF9AA0',
  limeSoft: '#2C0911',
  brand: '#FF5C63',
  brandStrong: '#FF9AA0',
  brandInk: '#1A0204',
  focus: '#FF9AA0',
  blue: '#9DB8FF',
  blueSoft: '#1A1630',
  green: '#8FD9B8',
  greenSoft: '#10281F',
  orange: '#FFC46B',
  orangeSoft: '#2E2110',
  red: '#FF8A80',
  redSoft: '#2C0911',
  success: '#8FD9B8',
  warning: '#FFC46B',
  danger: '#FF8A80',
  info: '#9DB8FF',
  onInk: '#FFEDEB',
  softOnInk: '#D9B2B1',
  lineOnInk: '#4E121B',
  heat1: '#150409',
  heat2: '#1F060C',
  heat3: '#B38282',
  heat4: '#FF5C63',
  progressTrack: '#3A0D14',
};

const ceuClaro: Palette = {
  bg: '#F4F0E8',
  surface: '#FDFBF7',
  surface2: '#ECE6DC',
  surface3: '#E4DDD1',
  ink: '#241B17',
  inkSoft: '#625A53',
  muted: '#5F574F',
  subtle: '#6F675E',
  line: '#DCD3C6',
  lineSubtle: '#E5DED2',
  lineStrong: '#968A7B',
  lime: '#B3261E',
  limeDeep: '#8F1D17',
  limeSoft: '#F2DCD7',
  brand: '#B3261E',
  brandStrong: '#FF9C90',
  brandInk: '#FFF9F5',
  focus: '#B3261E',
  blue: '#2C5D7A',
  blueSoft: '#DDE8EE',
  green: '#2F6A4C',
  greenSoft: '#DCE8DE',
  orange: '#7C4A12',
  orangeSoft: '#F3E1C4',
  red: '#A32820',
  redSoft: '#F2DBD6',
  success: '#2F6A4C',
  warning: '#7C4A12',
  danger: '#A32820',
  info: '#2C5D7A',
  onInk: '#FFF9F5',
  softOnInk: '#D9CFC6',
  lineOnInk: '#4A413A',
  heat1: '#ECE6DC',
  heat2: '#E5DED2',
  heat3: '#948B81',
  heat4: '#B3261E',
  progressTrack: '#DCD3C6',
};

/**
 * Paleta do card `ceu-branco`: papel quente com tinta espresso, texto
 * secundário sépia escuro e linhas fortes o bastante para atravessar o véu de
 * papel sobre a lua vermelha. É separada de `ceuClaro` (tema de app
 * `ceu-claro`) para não mexer nas demais telas.
 */
const ceuBrancoPalette: Palette = {
  ...ceuClaro,
  bg: '#F4F0E8',
  surface: '#FAF6EE',
  surface2: '#EFE9DD',
  surface3: '#E7DECF',
  ink: '#1F1813',
  inkSoft: '#43382F',
  muted: '#43382F',
  subtle: '#5E5248',
  line: '#665545',
  lineSubtle: '#7A6855',
  lineStrong: '#54463A',
  lime: '#9E211A',
  limeDeep: '#7E1A14',
  limeSoft: '#F2DCD7',
  brand: '#9E211A',
  brandStrong: '#B3261E',
  brandInk: '#FFF9F5',
  focus: '#7E1A14',
  onInk: '#FFF9F5',
  softOnInk: '#43382F',
  lineOnInk: '#665545',
  heat4: '#9E211A',
  progressTrack: '#E5DED2',
};

const basquetePalette: Palette = {
  ...noiteQuadra,
  bg: '#0A0B10',
  surface: '#12141C',
  surface2: '#191C26',
  lime: '#FF9A4D',
  limeDeep: '#FFB77A',
  brand: '#FF9A4D',
  brandStrong: '#FFC69A',
  brandInk: '#1B0D02',
  focus: '#FFB77A',
  heat4: '#FF9A4D',
};

const praiaSunsetPalette: Palette = {
  ...goldenHour,
  bg: '#160B18',
  surface: '#211122',
  surface2: '#2C1830',
  ink: '#FFF4EC',
  muted: '#F2D1C2',
  subtle: '#D9B3A6',
  lime: '#FF9D6C',
  limeDeep: '#FFC09B',
  brand: '#FF9D6C',
  brandStrong: '#FFC09B',
  brandInk: '#240F04',
  focus: '#FFC09B',
  line: '#3D2440',
  lineSubtle: '#4C3152',
  lineStrong: '#F2C4A8',
  onInk: '#FFF4EC',
  softOnInk: '#F2D1C2',
  lineOnInk: '#5C3D4E',
  heat4: '#FF9D6C',
};

const futebolPalette: Palette = {
  ...noiteQuadra,
  bg: '#06110C',
  surface: '#0B1A13',
  surface2: '#10241A',
  ink: '#F0FBF4',
  lime: '#7BE3A3',
  limeDeep: '#A8F3C5',
  brand: '#7BE3A3',
  brandStrong: '#B8FFD4',
  brandInk: '#03170C',
  focus: '#A8F3C5',
  heat4: '#7BE3A3',
};

const voleiPalette: Palette = {
  ...noiteQuadra,
  bg: '#07101F',
  surface: '#0D182B',
  surface2: '#13203A',
  ink: '#F4F7FF',
  lime: '#FFD24A',
  limeDeep: '#FFE28C',
  brand: '#FFD24A',
  brandStrong: '#FFE9A8',
  brandInk: '#1B1400',
  focus: '#FFE28C',
  heat4: '#FFD24A',
};

/**
 * Cards de perfil: o card padrão (sempre disponível) e os seis cards reais
 * entregues pela trilha da temporada. A paleta acompanha a arte e garante o
 * contraste do texto/overlay existente do `ProfileCard`; `ceu-branco` é o
 * único card claro.
 */
export const CARD_THEMES: readonly CardTheme[] = [
  {
    id: DEFAULT_CARD_THEME_ID,
    name: 'Padrão',
    // Arte legada mantida só como referência interna do catálogo; o card
    // padrão nunca a desenha (ver `cardThemeArtwork`).
    art: 'noite-quadra',
    // Valores neutros de fallback: a renderização efetiva do card padrão usa
    // sempre `resolveCardThemeAppearance` com o tema claro/escuro do app.
    dark: false,
    palette: light,
    level: null,
    track: null,
    itemCode: null,
  },
  {
    id: 'basquete',
    name: 'Basquete',
    art: 'basquete',
    dark: true,
    palette: basquetePalette,
    level: 2,
    track: 'free',
    itemCode: 'card_basquete',
  },
  {
    id: 'praia-sunset',
    name: 'Praia sunset',
    art: 'praia-sunset',
    dark: true,
    palette: praiaSunsetPalette,
    level: 3,
    track: 'pass',
    itemCode: 'card_praia_sunset',
  },
  {
    id: 'futebol',
    name: 'Futebol',
    art: 'futebol',
    dark: true,
    palette: futebolPalette,
    level: 5,
    track: 'free',
    itemCode: 'card_futebol',
  },
  {
    id: 'ceu-branco',
    name: 'Céu branco',
    art: 'ceu-branco',
    dark: false,
    palette: ceuBrancoPalette,
    level: 7,
    track: 'pass',
    itemCode: 'card_ceu_branco',
  },
  {
    id: 'volei',
    name: 'Vôlei',
    art: 'volei',
    dark: true,
    palette: voleiPalette,
    level: 8,
    track: 'free',
    itemCode: 'card_volei',
  },
  {
    id: 'ceu-preto',
    name: 'Céu preto',
    art: 'ceu-preto',
    dark: true,
    palette: ceuVermelho,
    level: 10,
    track: 'pass',
    itemCode: 'card_ceu_preto',
  },
];

/**
 * Catálogo único de temas. A ordem é a do seletor: as duas bases primeiro e
 * depois as artes. `claro` fica em primeiro para ser o fallback de id inválido.
 */
export const themes: Theme[] = [
  { id: 'claro', name: 'Claro', dark: false, palette: light, art: 'ceu-claro' },
  { id: 'escuro', name: 'Escuro', dark: true, palette: dark, art: 'noite-quadra' },
  {
    id: 'noite-quadra',
    name: 'Noite na quadra',
    dark: true,
    palette: noiteQuadra,
    art: 'noite-quadra',
  },
  {
    id: 'golden-hour',
    name: 'Fim de tarde',
    dark: true,
    palette: goldenHour,
    art: 'golden-hour',
  },
  {
    id: 'dia-de-jogo',
    name: 'Dia de jogo',
    dark: false,
    palette: diaDeJogo,
    art: 'dia-de-jogo',
  },
  {
    id: 'ceu-vermelho',
    name: 'Céu vermelho',
    dark: true,
    palette: ceuVermelho,
    art: 'ceu-vermelho',
  },
  {
    id: 'ceu-claro',
    name: 'Céu claro',
    dark: false,
    palette: ceuClaro,
    art: 'ceu-claro',
  },
];

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && themes.some((theme) => theme.id === value);
}

/** Aceita apenas os cards canônicos: padrão + seis cards da temporada. */
export function isCardThemeId(value: unknown): value is CardThemeId {
  return typeof value === 'string' && (CARD_THEME_IDS as readonly string[]).includes(value);
}

/**
 * Definição canônica do card (nome, arte, paleta, nível/origem). Id legado,
 * desconhecido ou nulo cai no card padrão.
 */
export function cardThemeById(id: string | null | undefined): CardTheme {
  const resolved = resolveCardThemeId(id);
  return CARD_THEMES.find((card) => card.id === resolved) ?? CARD_THEMES[0];
}

/**
 * Nome legível do card do perfil. Qualquer id legado/removido cai no card
 * padrão, então o rodapé nunca anuncia um tema que deixou de existir.
 */
export function cardThemeName(id: string | null | undefined): string {
  return cardThemeById(id).name;
}

/** Card da temporada correspondente ao `item_code` (ex.: `card_basquete`). */
export function cardThemeForItemCode(itemCode: string | null | undefined): CardTheme | null {
  if (!itemCode) {
    return null;
  }
  return CARD_THEMES.find((card) => card.itemCode === itemCode) ?? null;
}

/**
 * `owned_theme_ids` do servidor → cards conhecidos, sem duplicatas, na ordem
 * canônica e sem o card padrão (que é sempre disponível). Qualquer id legado
 * ou desconhecido é descartado; nunca há posse vinda de cache local.
 */
export function normalizeOwnedThemeIds(
  ids: readonly unknown[] | null | undefined,
): SeasonCardThemeId[] {
  if (!Array.isArray(ids)) {
    return [];
  }
  const owned = new Set(ids.filter((id): id is string => typeof id === 'string'));
  return SEASON_CARD_THEME_IDS.filter((id) => owned.has(id));
}

/** Opções selecionáveis no seletor: o padrão primeiro, depois os cards possuídos. */
export function selectableCardThemeIds(
  ownedIds: readonly unknown[] | null | undefined,
): CardThemeId[] {
  return [DEFAULT_CARD_THEME_ID, ...normalizeOwnedThemeIds(ownedIds)];
}

/** O padrão é sempre selecionável; um card da temporada exige posse do servidor. */
export function isCardThemeSelectable(
  id: CardThemeId,
  ownedIds: readonly unknown[] | null | undefined,
): boolean {
  return id === DEFAULT_CARD_THEME_ID || normalizeOwnedThemeIds(ownedIds).includes(id);
}

/** Card bloqueado no seletor: ainda não conquistado segundo o servidor. */
export function isCardThemeLocked(
  id: CardThemeId,
  ownedIds: readonly unknown[] | null | undefined,
): boolean {
  return !isCardThemeSelectable(id, ownedIds);
}

/**
 * Card efetivamente aplicado a partir do perfil do servidor. O `theme_id`
 * confirmado é a fonte do que está aplicado (um card canônico é aceito mesmo
 * que a lista de posse venha inconsistente); `owned_theme_ids` só habilita
 * opções no seletor. Nulo/legado/desconhecido cai no card padrão.
 */
export function resolveAppliedCardTheme(input: {
  themeId?: string | null;
  ownedThemeIds?: readonly unknown[] | null;
}): CardThemeId {
  return resolveCardThemeId(input.themeId);
}

/** Texto curto do estado bloqueado no seletor (sem inventar preço). */
export function cardThemeUnlockHint(card: CardTheme): string {
  if (card.level == null) {
    return 'Conquiste na temporada';
  }
  return `Conquiste na temporada · Nível ${card.level}`;
}

export type CardThemeErrorKind = 'theme_locked' | 'invalid_theme' | 'offline' | 'unknown';

export type CardThemeErrorState = {
  kind: CardThemeErrorKind;
  locked: boolean;
  /** Mensagem amigável em pt-BR, sem código cru. */
  message: string;
  /** Vale a pena reler o perfil para corrigir a posse exibida. */
  refreshProfile: boolean;
};

/**
 * Traduz o erro de `PUT /me/theme` para o estado de UI. `theme_locked` vira
 * bloqueio amigável e pede releitura da posse no servidor; nunca expõe o
 * código cru.
 */
export function cardThemeErrorState(
  error: { code?: string | null; status?: number | null } | string | null | undefined,
): CardThemeErrorState {
  const code = typeof error === 'string' ? error : (error?.code ?? null);
  if (code === 'theme_locked') {
    return {
      kind: 'theme_locked',
      locked: true,
      message: 'Você ainda não conquistou este card. Ele é recompensa da temporada.',
      refreshProfile: true,
    };
  }
  if (code === 'invalid_theme') {
    return {
      kind: 'invalid_theme',
      locked: false,
      message: 'Esse card não está disponível. O card atual foi mantido.',
      refreshProfile: true,
    };
  }
  if (code === 'network_unavailable' || code === 'request_timeout') {
    return {
      kind: 'offline',
      locked: false,
      message: 'Sem conexão com o servidor. O card atual foi mantido.',
      refreshProfile: false,
    };
  }
  return {
    kind: 'unknown',
    locked: false,
    message: 'Não foi possível trocar o card agora. O card atual foi mantido.',
    refreshProfile: true,
  };
}

/** Resultado da ação de troca de card exposta pelo estado global. */
export type CardThemeSelectionResult =
  { ok: true; cardThemeId: CardThemeId } | { ok: false; code: CardThemeErrorKind; message: string };

/** Fallback tolerante: id desconhecido cai no tema claro. */
export function themeById(id: string): Theme {
  return themes.find((theme) => theme.id === id) ?? themes[0];
}

function channelLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((char) => `${char}${char}`)
          .join('')
      : value;
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    throw new Error(`Cor inválida: ${hex}`);
  }
  const [red, green, blue] = [0, 2, 4].map((offset) =>
    channelLuminance(parseInt(full.slice(offset, offset + 2), 16)),
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Razão de contraste WCAG 2.x entre duas cores hex, arredondada em 2 casas. */
export function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const [lighter, darker] = first > second ? [first, second] : [second, first];
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

function hexChannels(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((char) => `${char}${char}`)
          .join('')
      : value;
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    throw new Error(`Cor inválida: ${hex}`);
  }
  return [0, 2, 4].map((offset) => parseInt(full.slice(offset, offset + 2), 16)) as [
    number,
    number,
    number,
  ];
}

/**
 * Compõe uma cor hex sobre outra com alfa (0..1), como o Android/iOS fazem ao
 * desenhar um véu semitransparente. Usado no teste de contraste sobre a arte.
 */
export function compositeHex(base: string, overlay: string, alpha: number): string {
  const bottom = hexChannels(base);
  const top = hexChannels(overlay);
  const ratio = Math.min(1, Math.max(0, alpha));
  return `#${bottom
    .map((channel, index) =>
      Math.round(channel * (1 - ratio) + top[index] * ratio)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
    .toUpperCase()}`;
}

/** Alfa efetivo acumulado dos véus do card na altura `yPct` (0..100). */
export function cardVeilAlphaAt(veils: readonly CardArtVeil[], yPct: number): number {
  let remaining = 1;
  for (const veil of veils) {
    if (yPct >= veil.topPct && yPct < veil.topPct + veil.heightPct) {
      remaining *= 1 - veil.opacity;
    }
  }
  return Math.round((1 - remaining) * 10000) / 10000;
}
