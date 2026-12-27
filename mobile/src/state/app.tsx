import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState, Appearance } from 'react-native';

import {
  api,
  ApiError,
  setCurrentTokenProvider,
  setRefreshHandler,
  setSessionExpiredHandler,
  setSuspensionHandler,
  setUpdateRequiredHandler,
  type RefreshResult,
} from '../api/client';
import { startRealtime, stopRealtime, subscribeRealtime } from '../api/realtime';
import { signOutGoogleSession } from '../auth/googleSession';
import { classifyRefreshFailure } from '../api/refreshPolicy';
import { cache, CACHE_TTL, userCacheKey } from '../cache';
import type { CacheLoadResult } from '../cache/swr';
import {
  bootstrapPatch,
  bootstrapQueue,
  mergeBadges,
  mergeSeasonPass,
  mergeTrack,
  mergeWallet,
  resolveBootstrap,
} from './bootstrap';
import {
  defaultAccessibility,
  loadAccessibility,
  saveAccessibility,
  type AccessibilityPreferences,
} from '../accessibility';
import { levelUpSignal, missionSignals, pruneMissionEvents, seedMissionCodes } from './progression';
import {
  keyMovement,
  lobbyKeysBalanceOf,
  mergeKeyMovements,
  mergeTicketMovements,
  pruneBalanceEvents,
  pushBalanceEvent,
  ratingCeremonyPlan,
  removeBalanceEvent,
  startBalanceEvent,
  ticketMovement,
  type CeremonyPlan,
  type KeyMovement,
  type RankingPositionChange,
  type RankingSceneRow,
  type TicketMovement,
} from './ceremonies';
import type {
  Availability,
  AvatarMetadata,
  Badge,
  BillingCatalog,
  Booking,
  BootstrapPrivacySummary,
  Clan,
  ClanMember,
  ClanMessage,
  Friend,
  FriendRequest,
  LobbyInvite,
  LobbyKeys,
  MatchSummary,
  Mission,
  ModerationAction,
  ModerationAppeal,
  MyRating,
  Network,
  Notification,
  PassPlan,
  PassSubscription,
  Profile,
  Progress,
  QueueEntry,
  QueueCourtPreference,
  QueueSelectionPayload,
  QueueStateResponse,
  SeasonPassState,
  Sport,
  Stats,
  Track,
  Wallet,
  Venue,
  VisualCatalog,
  VisualIdentity,
  VisualIdentityResponse,
} from '../api/types';
import {
  clearSession,
  loadSession,
  refreshSession,
  refreshStoredSession,
  saveSession,
  type Session,
} from '../session';
import {
  DEFAULT_IDENTITY,
  LOCAL_VISUAL_CATALOG,
  normalizeIdentity,
  visualUpdatePayload,
} from '../ui/identity';
import {
  cardThemeById,
  cardThemeErrorState,
  DEFAULT_CARD_THEME_ID,
  normalizeOwnedThemeIds,
  resolveAppliedCardTheme,
  themeById,
  type CardThemeId,
  type CardThemeSelectionResult,
  type SeasonCardThemeId,
  type ThemeId,
} from '../ui/themes';
import { decideCardThemeSelection } from './cardThemeSync';
import { takeCurrentPushTokenForLogout } from './pushTokenStore';
import { clearAvatarImageCache } from '../ui/avatarImage';
import { prefetchThemeArt } from '../ui/themeArtView';
import {
  applyNetworkFailure,
  cancelOutcome,
  emptySnapshot,
  formatLabelFromCatalog,
  isCourtPreference,
  isExpired,
  isNetworkFailure,
  isStaleRevision,
  itemsToPairs,
  reconcileEntries,
  selectionItemsError,
  snapshotCoversPairs,
  snapshotFromEntries,
  type QueueCancelOutcome,
  type QueueReplaceOutcome,
  type QueueSnapshot,
} from './queueState';
import { useQueueWatcher } from './queueWatcher';
import { createPresenceHeartbeat } from './presenceHeartbeat';
import {
  clearCardThemeId,
  loadThemeId,
  saveCardThemeUploadPending,
  saveThemeId,
} from './themePreference';
import { avatarMergeMetadata, avatarVersionedMetadata } from './avatar';

export type OnboardingState = {
  formats: string[];
  level: string;
  courtPreference: string;
  windows: Availability[];
  displayName: string;
  visual: VisualIdentity;
};

export type AuthState = {
  purpose: 'registration' | 'login' | 'password_reset';
  phone: string;
  email: string;
  challengeId: string | null;
  verifiedChallengeId: string | null;
};

/** `force` ignora o TTL: a tela pede atualização mesmo com snapshot fresco. */
export type RefreshOptions = { force?: boolean };
/**
 * Catálogo: `awaitRefresh` força a rede e espera o resultado antes de devolver,
 * usado no 400 `invalid_format` para não confirmar com catálogo velho.
 */
export type CatalogRefreshOptions = RefreshOptions & { awaitRefresh?: boolean };

/**
 * Evento one-shot de progressão. `id` só existe para keys/animações; o dado
 * exibido é sempre o intervalo real devolvido pelo servidor.
 */
export type LevelUpEvent = { id: number; from: number; to: number };
export type MissionDoneEvent = { id: number; code: string; xp: number };
/** Cena 1/2 disparada só quando uma leitura nova do servidor muda OP/elo/posição. */
export type RatingCeremonyEvent = { id: number; formatId: string; plan: CeremonyPlan };
/** Movimento local de ingressos (cena 6), sem overlay, em fila. */
export type TicketEvent = {
  id: number;
  movement: TicketMovement;
  createdAt: number;
  started?: boolean;
};
/** Movimento local de chave de lobby (seção 7), em fila. */
export type KeyEvent = {
  id: number;
  movement: KeyMovement;
  createdAt: number;
  started?: boolean;
};
/** Cena 5 (ranking global) com a leitura nova já confirmada pelo servidor. */
export type RankingPositionSceneEvent = {
  id: number;
  change: RankingPositionChange;
  rows: RankingSceneRow[];
};

type AppValue = {
  ready: boolean;
  hydrated: boolean;
  session: Session | null;
  /** Tema escolhido; a paleta e `dark` derivam dele. */
  themeId: ThemeId;
  setTheme: (themeId: ThemeId) => void;
  /** Card do perfil confirmado pelo servidor (padrão quando nulo/legado). */
  cardThemeId: CardThemeId;
  /** Cards da temporada conquistados, na ordem canônica do servidor. */
  ownedThemeIds: SeasonCardThemeId[];
  /**
   * Envia `PUT /me/theme` e só reflete o servidor na confirmação; em erro
   * mantém o card confirmado anterior e devolve mensagem amigável.
   */
  selectCardTheme: (themeId: CardThemeId) => Promise<CardThemeSelectionResult>;
  dark: boolean;
  setDark: (value: boolean) => void;
  auth: AuthState;
  setAuth: (patch: Partial<AuthState>) => void;
  onboarding: OnboardingState;
  setOnboarding: (patch: Partial<OnboardingState>) => void;
  catalog: Sport[];
  profile: Profile | null;
  /** Foto do próprio jogador; uma fonte só para perfil, card e listas. */
  avatar: AvatarMetadata | null;
  wallet: Wallet | null;
  /** Saldo de chaves do snapshot da home; `null` = desconhecido. */
  lobbyKeysBalance: number | null;
  /** Relê `GET /me/lobby-keys`, aplica o saldo confirmado e emite keyEvent. */
  refreshLobbyKeys: (options?: {
    heldIfUnchanged?: boolean;
    returnedIfGain?: boolean;
  }) => Promise<number | null>;
  /** Aplica uma leitura confirmada de chaves (ex.: tela Chaves de lobby). */
  applyConfirmedLobbyKeys: (data: LobbyKeys | null, fresh: boolean) => void;
  progress: Progress | null;
  track: Track | null;
  badges: Badge[];
  missions: Mission[];
  /**
   * Sinal one-shot de nível/missão. O shell consome `levelUp` abrindo a
   * cerimônia; `missionDone` é o primeiro da fila `missionQueue` e a área de
   * missões da tela visível (Home/Temporada/Missões) anima barra + XP no
   * próprio bloco, um por vez. Nunca são derivados de XP nem de cache antigo.
   */
  levelUp: LevelUpEvent | null;
  missionDone: MissionDoneEvent | null;
  missionQueue: MissionDoneEvent[];
  dismissLevelUp: () => void;
  ackMissionDone: () => void;
  ratingCeremony: RatingCeremonyEvent | null;
  dismissRatingCeremony: (id?: number) => void;
  ticketEvents: TicketEvent[];
  startTicketEvent: (id: number) => void;
  dismissTicketEvent: (id?: number) => void;
  keyEvents: KeyEvent[];
  startKeyEvent: (id: number) => void;
  dismissKeyEvent: (id?: number) => void;
  rankingScene: RankingPositionSceneEvent | null;
  showRankingPositionScene: (change: RankingPositionChange, rows: RankingSceneRow[]) => void;
  dismissRankingScene: (id?: number) => void;
  matches: MatchSummary[];
  /** Entradas `waiting` confirmadas pelo servidor (contrato 0057). */
  queue: QueueEntry[];
  /** Entrada `matched` devolvida no campo legado `entry`. */
  matchedEntry: QueueEntry | null;
  queueReconnecting: boolean;
  queueNotice: string | null;
  ratings: Record<string, MyRating>;
  pass: PassSubscription | null;
  passPlans: PassPlan[];
  billingCatalog: BillingCatalog | null;
  /** `/me/catalog` respondeu 404: a carteira mantém a UI legada. */
  billingLegacy: boolean;
  /** Entitlement do Passe de Elite decidido pelo servidor. */
  seasonPass: SeasonPassState | null;
  /** `/me/season-pass` respondeu 404: o app cai na UI legada sem erro técnico. */
  seasonPassUnavailable: boolean;
  /** Bloco de privacidade do bootstrap; ausente = não restrito. */
  privacy: BootstrapPrivacySummary | null;
  venues: Venue[];
  friends: Friend[];
  friendRequestsIncoming: FriendRequest[];
  friendRequestsOutgoing: FriendRequest[];
  blocks: Friend[];
  /** Seções sociais que falharam na última carga (`friends`, `incoming`...). */
  socialFailures: string[];
  invites: LobbyInvite[];
  clan: Clan | null;
  clanMembers: ClanMember[];
  clanMessages: ClanMessage[];
  stats: Stats | null;
  network: Network | null;
  bookings: Booking[];
  notifications: Notification[];
  unreadNotifications: number;
  suspended: boolean;
  updateRequired: boolean;
  moderationActions: ModerationAction[];
  moderationAppeals: ModerationAppeal[];
  email: string | null;
  emailReady: boolean;
  accessibility: AccessibilityPreferences;
  visual: VisualIdentity;
  visualCatalog: VisualCatalog;
  setAccessibility: (preferences: AccessibilityPreferences) => Promise<void>;
  setSession: (tokens: Parameters<typeof saveSession>[0]) => Promise<void>;
  signOut: () => Promise<void>;
  setProfile: (profile: Profile | null) => void;
  /**
   * Aplica o perfil devolvido por um PUT e atualiza o snapshot do cache.
   * Sem isso, o próximo `loadProfile` releria o perfil antigo e desfaria a
   * alteração na tela até o TTL vencer.
   */
  applyProfile: (profile: Profile) => void;
  /** Aplica a foto de imediato (upload) e versiona a URL para o cache do aparelho. */
  setAvatar: (next: AvatarMetadata | null) => void;
  setPass: (pass: PassSubscription | null) => void;
  setClan: (clan: Clan | null) => void;
  setMatches: (matches: MatchSummary[]) => void;
  setQueue: (entries: QueueEntry[], matched?: QueueEntry | null) => void;
  loadCatalog: (options?: CatalogRefreshOptions) => Promise<Sport[]>;
  loadProfile: (options?: RefreshOptions) => Promise<Profile | null>;
  loadAvatar: (options?: RefreshOptions) => Promise<AvatarMetadata | null>;
  loadWallet: (options?: RefreshOptions) => Promise<Wallet | null>;
  loadSeason: (options?: RefreshOptions) => Promise<void>;
  loadMatches: (options?: RefreshOptions) => Promise<MatchSummary[]>;
  loadQueue: (options?: RefreshOptions) => Promise<QueueSnapshot | null>;
  /** Um único `PUT` com `selections` explícitas (pares, sem produto cartesiano). */
  replaceQueue: (payload: QueueSelectionPayload) => Promise<QueueReplaceOutcome>;
  cancelQueue: () => Promise<QueueCancelOutcome>;
  clearQueueNotice: () => void;
  loadPass: (options?: RefreshOptions) => Promise<void>;
  loadBillingCatalog: (options?: RefreshOptions) => Promise<BillingCatalog | null>;
  loadSeasonPass: (options?: RefreshOptions) => Promise<SeasonPassState | null>;
  loadSocial: (options?: RefreshOptions) => Promise<void>;
  loadClan: (options?: RefreshOptions) => Promise<void>;
  loadClanMessages: (clanId: string) => Promise<ClanMessage[]>;
  loadStats: (options?: RefreshOptions) => Promise<void>;
  loadVenues: (options?: RefreshOptions) => Promise<Venue[]>;
  loadBookings: (options?: RefreshOptions) => Promise<Booking[]>;
  loadNotifications: (options?: RefreshOptions) => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  loadModerationActions: (options?: RefreshOptions) => Promise<void>;
  loadModerationAppeals: (options?: RefreshOptions) => Promise<void>;
  recheckSuspension: () => Promise<void>;
  loadEmail: (options?: RefreshOptions) => Promise<void>;
  saveEmail: (email: string | null) => Promise<void>;
  loadVisual: (options?: RefreshOptions) => Promise<void>;
  saveVisual: (
    patch: Partial<VisualIdentity>,
  ) => Promise<{ identity: VisualIdentity; synced: boolean; error?: string }>;
  loadRating: (formatId: string, options?: RefreshOptions) => Promise<MyRating | null>;
  refreshCore: (options?: RefreshOptions) => Promise<void>;
  /** Recursos cuja revalidação falhou; a tela mostra o snapshot com aviso. */
  cacheFailed: Record<string, boolean>;
  /** Quando o snapshot exibido foi recebido do servidor (ms epoch). */
  cacheUpdatedAt: Record<string, number>;
  formatForName: (name: string) => string | null;
  primaryFormatId: string | null;
};

const AppContext = createContext<AppValue | null>(null);

const initialAuth: AuthState = {
  purpose: 'registration',
  phone: '',
  email: '',
  challengeId: null,
  verifiedChallengeId: null,
};

const initialOnboarding: OnboardingState = {
  formats: [],
  level: 'intermediate',
  courtPreference: 'ANY',
  windows: [],
  displayName: '',
  visual: DEFAULT_IDENTITY,
};

export function AppProvider({ children }: PropsWithChildren) {
  const [ready, setReady] = useState(false);
  const [hydratedToken, setHydratedToken] = useState<string | null>(null);
  const [session, setSessionState] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(null);
  /** Revisão da foto escolhida no app; leituras antigas do servidor são ignoradas. */
  const avatarEditRef = useRef(0);
  const [themeId, setThemeId] = useState<ThemeId>(
    () => themeById(Appearance.getColorScheme() === 'dark' ? 'escuro' : 'claro').id,
  );
  const [cardThemeId, setCardThemeId] = useState<CardThemeId>(DEFAULT_CARD_THEME_ID);
  const [ownedThemeIds, setOwnedThemeIds] = useState<SeasonCardThemeId[]>([]);
  /** Espelhos síncronos do card/posse para guardas de respostas em voo. */
  const cardThemeIdRef = useRef<CardThemeId>(DEFAULT_CARD_THEME_ID);
  const ownedThemeIdsRef = useRef<SeasonCardThemeId[]>([]);
  /** Cada troca de card pedida pela UI invalida respostas antigas de perfil/PUT. */
  const cardEditRef = useRef(0);
  /** Troca de conta invalida respostas/PUTs da conta anterior. */
  const cardEpochRef = useRef(0);
  /** Preferência lida do aparelho; `ready` evita leituras duplicadas do SecureStore. */
  const themeLocalRef = useRef<{
    ready: boolean;
    themeId: ThemeId | null;
  }>({
    ready: false,
    themeId: null,
  });
  const themeLoadRef = useRef<Promise<ThemeId | null> | null>(null);
  const dark = themeById(themeId).dark;
  // Aquece a arte do card confirmado antes de a tela do perfil montar.
  useEffect(() => {
    prefetchThemeArt(cardThemeById(cardThemeId).art);
  }, [cardThemeId]);
  const [auth, setAuthState] = useState<AuthState>(initialAuth);
  const [onboarding, setOnboardingState] = useState<OnboardingState>(initialOnboarding);
  const [catalog, setCatalog] = useState<Sport[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  /** Revisão local do perfil: PUT/applyProfile invalida leituras antigas em voo. */
  const profileWriteRef = useRef(0);
  const [avatar, setAvatarState] = useState<AvatarMetadata | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [lobbyKeysBalance, setLobbyKeysBalance] = useState<number | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [track, setTrack] = useState<Track | null>(null);
  const [badges, setBadges] = useState<Badge[]>([]);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [levelUp, setLevelUp] = useState<LevelUpEvent | null>(null);
  const [missionQueue, setMissionQueue] = useState<MissionDoneEvent[]>([]);
  const [ratingCeremony, setRatingCeremonyState] = useState<RatingCeremonyEvent | null>(null);
  const ratingCeremonyRef = useRef<RatingCeremonyEvent | null>(null);
  const setRatingCeremony = useCallback((next: RatingCeremonyEvent | null) => {
    ratingCeremonyRef.current = next;
    setRatingCeremonyState(next);
  }, []);
  const [ticketEvents, setTicketEvents] = useState<TicketEvent[]>([]);
  const [keyEvents, setKeyEvents] = useState<KeyEvent[]>([]);
  const [rankingScene, setRankingScene] = useState<RankingPositionSceneEvent | null>(null);
  /** Último snapshot confirmado por conta/formato (base honesta para o diff). */
  const confirmedRatingsRef = useRef<Record<string, { userId: string; rating: MyRating }>>({});
  const confirmedWalletRef = useRef<{ userId: string; balance: number } | null>(null);
  const confirmedKeysRef = useRef<{ userId: string; balance: number } | null>(null);
  const walletRef = useRef<Wallet | null>(null);
  const progressSignalRef = useRef<{ userId: string | null; level: number }>({
    userId: null,
    level: 0,
  });
  const missionSignalRef = useRef<{ userId: string | null; seen: Set<string> }>({
    userId: null,
    seen: new Set<string>(),
  });
  const signalSeq = useRef(0);
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [queue, setQueueState] = useState<QueueEntry[]>([]);
  const [matchedEntry, setMatchedEntry] = useState<QueueEntry | null>(null);
  const [queueReconnecting, setQueueReconnecting] = useState(false);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);
  const [ratings, setRatings] = useState<Record<string, MyRating>>({});
  const [pass, setPass] = useState<PassSubscription | null>(null);
  const [passPlans, setPassPlans] = useState<PassPlan[]>([]);
  /** Catálogo v2; `billingLegacy` só fica true quando a rota responde 404. */
  const [billingCatalog, setBillingCatalog] = useState<BillingCatalog | null>(null);
  const [billingLegacy, setBillingLegacy] = useState(false);
  /** Passe de Elite: o servidor manda `active`, origem, validade e oferta. */
  const [seasonPass, setSeasonPass] = useState<SeasonPassState | null>(null);
  const [seasonPassUnavailable, setSeasonPassUnavailable] = useState(false);
  const [privacy, setPrivacy] = useState<BootstrapPrivacySummary | null>(null);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [friendRequestsIncoming, setFriendRequestsIncoming] = useState<FriendRequest[]>([]);
  const [friendRequestsOutgoing, setFriendRequestsOutgoing] = useState<FriendRequest[]>([]);
  const [blocks, setBlocks] = useState<Friend[]>([]);
  const [socialFailures, setSocialFailures] = useState<string[]>([]);
  const [invites, setInvites] = useState<LobbyInvite[]>([]);
  const [clan, setClan] = useState<Clan | null>(null);
  const [clanMembers, setClanMembers] = useState<ClanMember[]>([]);
  const [clanMessages, setClanMessages] = useState<ClanMessage[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [network, setNetwork] = useState<Network | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [suspended, setSuspended] = useState(false);
  const [updateRequired, setUpdateRequired] = useState(false);
  const [moderationActions, setModerationActions] = useState<ModerationAction[]>([]);
  const [moderationAppeals, setModerationAppeals] = useState<ModerationAppeal[]>([]);
  const [email, setEmail] = useState<string | null>(null);
  const [emailReady, setEmailReady] = useState(false);
  const [accessibility, setAccessibilityState] =
    useState<AccessibilityPreferences>(defaultAccessibility);
  const [visual, setVisual] = useState<VisualIdentity>(DEFAULT_IDENTITY);
  const [visualCatalog, setVisualCatalog] = useState<VisualCatalog>(LOCAL_VISUAL_CATALOG);
  /** Chaves confirmadas por `GET /me/visual`; autoridade para o próximo PUT. */
  const [confirmedVisual, setConfirmedVisual] = useState<VisualIdentityResponse | null>(null);
  const [cacheFailed, setCacheFailed] = useState<Record<string, boolean>>({});
  const [cacheUpdatedAt, setCacheUpdatedAt] = useState<Record<string, number>>({});
  const queueSnapshotRef = useRef<QueueSnapshot>(emptySnapshot());
  const queueRevisionRef = useRef(0);
  const socialRevisionRef = useRef(0);
  const socialFailureRef = useRef<Set<string>>(new Set());

  const token = session?.accessToken ?? null;
  const userId = session?.userId ?? null;

  const clearCacheFailure = useCallback((resource: string) => {
    setCacheFailed((current) => {
      if (!current[resource]) {
        return current;
      }
      const next = { ...current };
      delete next[resource];
      return next;
    });
  }, []);

  const markCacheFailure = useCallback((resource: string) => {
    setCacheFailed((current) => (current[resource] ? current : { ...current, [resource]: true }));
  }, []);

  /** Aplica um dado revalidado e remove o aviso de "desatualizado". */
  const cacheApply = useCallback(
    <T,>(resource: string, apply: (data: T) => void) =>
      (data: T) => {
        apply(data);
        clearCacheFailure(resource);
      },
    [clearCacheFailure],
  );

  /**
   * Registra o snapshot exibido. `stale` mantém o aviso até uma revalidação
   * bem-sucedida; cache fresco/network limpa o aviso anterior.
   */
  const noteCacheRead = useCallback(
    (resource: string, result: Pick<CacheLoadResult<unknown>, 'storedAt' | 'stale'>) => {
      setCacheUpdatedAt((current) =>
        current[resource] === result.storedAt
          ? current
          : { ...current, [resource]: result.storedAt },
      );
      if (!result.stale) {
        clearCacheFailure(resource);
      }
    },
    [clearCacheFailure],
  );

  /** O bootstrap é rede fresca: registra a hora e remove o aviso de falha. */
  const noteBootstrapFresh = useCallback(
    (resource: string) => {
      setCacheUpdatedAt((current) => ({ ...current, [resource]: Date.now() }));
      clearCacheFailure(resource);
    },
    [clearCacheFailure],
  );

  /**
   * Ponto único de aplicação do estado da fila. A UI nunca deriva entradas da
   * seleção local: só deste snapshot vindo do servidor.
   */
  const commitQueueSnapshot = useCallback(
    (snapshot: QueueSnapshot, announceExpired = false) => {
      const previous = queueSnapshotRef.current;
      const present = new Set(snapshot.entries.map((entry) => entry.id));
      if (snapshot.matched) {
        present.add(snapshot.matched.id);
      }
      const vanished = previous.entries.filter(
        (entry) => !present.has(entry.id) && isExpired(entry, Date.now()),
      );
      const expired = [...snapshot.expired, ...vanished].filter(
        (entry, index, all) => all.findIndex((item) => item.id === entry.id) === index,
      );
      if (announceExpired && expired.length > 0) {
        const names = Array.from(
          new Set(expired.map((entry) => formatLabelFromCatalog(catalog, entry.format_id))),
        );
        setQueueNotice(
          names.length === 1
            ? `Sua busca por ${names[0]} expirou. Você pode buscar de novo quando quiser.`
            : `${names.length} buscas expiraram. Você pode buscar de novo quando quiser.`,
        );
      }
      queueSnapshotRef.current = snapshot;
      setQueueState(snapshot.entries);
      setMatchedEntry(snapshot.matched);
    },
    [catalog],
  );

  const setQueue = useCallback(
    (entries: QueueEntry[], matched: QueueEntry | null = null) => {
      queueRevisionRef.current += 1;
      commitQueueSnapshot(snapshotFromEntries(entries, matched));
    },
    [commitQueueSnapshot],
  );

  const queueCacheKey = userCacheKey('queue.state', userId);

  const loadQueue = useCallback(
    async (options?: RefreshOptions): Promise<QueueSnapshot | null> => {
      if (!token || !queueCacheKey) {
        commitQueueSnapshot(emptySnapshot());
        return null;
      }
      const revision = queueRevisionRef.current;
      const apply = (response: QueueStateResponse) => {
        // Uma resposta de poll iniciada antes de `PUT`/`DELETE` não pode repor
        // entradas antigas nem reabrir a busca.
        if (isStaleRevision(revision, queueRevisionRef.current)) {
          return;
        }
        const snapshot = reconcileEntries(response, Date.now());
        commitQueueSnapshot(snapshot, true);
      };
      const result = await cache.load(queueCacheKey, () => api.queue.state(token), {
        ttlMs: CACHE_TTL.queue,
        force: options?.force,
        shouldApply: () => sessionRef.current?.userId === userId,
        onUpdate: cacheApply('queue', apply),
        onRevalidateError: () => markCacheFailure('queue'),
      });
      if (sessionRef.current?.userId !== userId) {
        return null;
      }
      apply(result.data);
      noteCacheRead('queue', result);
      return queueSnapshotRef.current;
    },
    [
      token,
      userId,
      queueCacheKey,
      commitQueueSnapshot,
      markCacheFailure,
      cacheApply,
      noteCacheRead,
    ],
  );

  const replaceQueue = useCallback(
    async (payload: QueueSelectionPayload): Promise<QueueReplaceOutcome> => {
      if (!token) {
        return {
          ok: false,
          code: 'unauthenticated',
          snapshot: queueSnapshotRef.current,
          reconciled: false,
        };
      }
      if (selectionItemsError(payload.selections)) {
        return {
          ok: false,
          code: 'invalid_selection',
          snapshot: queueSnapshotRef.current,
          reconciled: false,
        };
      }
      queueRevisionRef.current += 1;
      const revision = queueRevisionRef.current;
      setQueueNotice(null);
      // O PUT grava a quadra efetiva no perfil de cada formato (ADR 0067).
      // Refletimos em memória o que o servidor devolveu, sem PUT de perfil.
      const applyServerCourts = (snapshot: QueueSnapshot) => {
        const courts = new Map<string, QueueCourtPreference>();
        for (const entry of [
          ...snapshot.entries,
          ...(snapshot.matched ? [snapshot.matched] : []),
        ]) {
          if (isCourtPreference(entry.court_preference)) {
            courts.set(entry.format_id, entry.court_preference);
          }
        }
        if (courts.size === 0) {
          return;
        }
        setProfile((current) => {
          if (!current) {
            return current;
          }
          let changed = false;
          const sports = current.sports.map((sport) => {
            const court = courts.get(sport.format_id);
            if (!court || sport.court_preference === court) {
              return sport;
            }
            changed = true;
            return { ...sport, court_preference: court };
          });
          return changed ? { ...current, sports } : current;
        });
      };
      try {
        // Uma única chamada atômica com os pares explícitos. Sem `formats`,
        // `modes` ou `levels`: são mutuamente exclusivos com `selections`.
        const response = await api.queue.replace(token, payload);
        const snapshot = reconcileEntries(response, Date.now());
        if (revision === queueRevisionRef.current) {
          commitQueueSnapshot(snapshot);
          applyServerCourts(snapshot);
        }
        // Invalida GETs que começaram durante o PUT: eles podem trazer o
        // estado antigo e não podem repor a fila depois da substituição.
        queueRevisionRef.current += 1;
        if (queueCacheKey) {
          // O próximo GET pinta o estado confirmado sem esperar a rede.
          void cache.seed(queueCacheKey, response, CACHE_TTL.queue);
        }
        return { ok: true, snapshot, reconciled: false };
      } catch (caught) {
        const apiError = caught instanceof ApiError ? caught : null;
        const code = apiError?.code ?? 'request_failed';
        const networkFailure = isNetworkFailure(apiError?.status ?? 0, code);
        if (networkFailure) {
          // O PUT pode ter commitado; nunca desfazemos no cliente. Relemos.
          try {
            const reloaded = await api.queue.state(token);
            if (isStaleRevision(revision, queueRevisionRef.current)) {
              return {
                ok: false,
                code,
                snapshot: queueSnapshotRef.current,
                reconciled: true,
              };
            }
            const outcome = applyNetworkFailure(queueSnapshotRef.current, reloaded, Date.now());
            commitQueueSnapshot(outcome.snapshot);
            applyServerCourts(outcome.snapshot);
            queueRevisionRef.current += 1;
            if (snapshotCoversPairs(outcome.snapshot, itemsToPairs(payload.selections))) {
              return { ok: true, snapshot: outcome.snapshot, reconciled: true };
            }
            return {
              ok: false,
              code,
              snapshot: outcome.snapshot,
              reconciled: outcome.reconciled,
            };
          } catch {
            return {
              ok: false,
              code,
              snapshot: queueSnapshotRef.current,
              reconciled: false,
            };
          }
        }
        // 4xx: o backend valida tudo antes de escrever; a seleção anterior
        // permanece. Não limpamos a lista exibida.
        return {
          ok: false,
          code,
          snapshot: queueSnapshotRef.current,
          reconciled: false,
        };
      }
    },
    [token, commitQueueSnapshot, queueCacheKey],
  );

  const cancelQueue = useCallback(async (): Promise<QueueCancelOutcome> => {
    if (!token) {
      return {
        ok: false,
        cleared: false,
        code: 'unauthenticated',
        snapshot: queueSnapshotRef.current,
      };
    }
    queueRevisionRef.current += 1;
    const revision = queueRevisionRef.current;
    try {
      await api.queue.leave(token);
      const empty = emptySnapshot();
      if (revision === queueRevisionRef.current) {
        commitQueueSnapshot(empty);
      }
      if (queueCacheKey) {
        void cache.invalidate(queueCacheKey);
      }
      // GETs iniciados durante o DELETE não podem repor entradas canceladas.
      queueRevisionRef.current += 1;
      const confirmRevision = queueRevisionRef.current;
      setQueueNotice(null);
      // Confirmação best-effort: se falhar, o 204 já é a verdade.
      try {
        const response = await api.queue.state(token);
        if (confirmRevision === queueRevisionRef.current) {
          commitQueueSnapshot(reconcileEntries(response, Date.now()));
        }
      } catch {
        // Mantém o estado vazio confirmado pelo DELETE.
      }
      return { ok: true, cleared: true, code: null, snapshot: empty };
    } catch (caught) {
      const apiError = caught instanceof ApiError ? caught : null;
      const status = apiError?.status ?? 0;
      if (cancelOutcome(status) === 'cleared') {
        // 404 `not_queued`: já não havia fila; cancelar é idempotente.
        const empty = emptySnapshot();
        if (revision === queueRevisionRef.current) {
          commitQueueSnapshot(empty);
        }
        queueRevisionRef.current += 1;
        if (queueCacheKey) {
          void cache.invalidate(queueCacheKey);
        }
        setQueueNotice(null);
        return { ok: true, cleared: true, code: null, snapshot: empty };
      }
      return {
        ok: false,
        cleared: false,
        code: apiError?.code ?? 'request_failed',
        snapshot: queueSnapshotRef.current,
      };
    }
  }, [token, commitQueueSnapshot, queueCacheKey]);

  const clearQueueNotice = useCallback(() => setQueueNotice(null), []);
  const dismissLevelUp = useCallback(() => setLevelUp(null), []);
  const ackMissionDone = useCallback(() => {
    setMissionQueue((current) => current.slice(1));
  }, []);
  const dismissRatingCeremony = useCallback(
    (id?: number) => {
      if (id == null || ratingCeremonyRef.current?.id === id) {
        setRatingCeremony(null);
      }
    },
    [setRatingCeremony],
  );
  const dismissTicketEvent = useCallback((id?: number) => {
    setTicketEvents((current) => removeBalanceEvent(current, id));
  }, []);
  const startTicketEvent = useCallback((id: number) => {
    setTicketEvents((current) => {
      const next = startBalanceEvent(current, id);
      return next === current ? current : next;
    });
  }, []);
  const dismissKeyEvent = useCallback((id?: number) => {
    setKeyEvents((current) => removeBalanceEvent(current, id));
  }, []);
  const startKeyEvent = useCallback((id: number) => {
    setKeyEvents((current) => {
      const next = startBalanceEvent(current, id);
      return next === current ? current : next;
    });
  }, []);
  const showRankingPositionScene = useCallback(
    (change: RankingPositionChange, rows: RankingSceneRow[]) => {
      if (!rows.some((row) => row.isMe)) {
        return;
      }
      // Uma cerimônia por vez: ranking não abre por cima da cerimônia de rating.
      if (ratingCeremonyRef.current != null) {
        return;
      }
      signalSeq.current += 1;
      setRankingScene({ id: signalSeq.current, change, rows });
    },
    [],
  );
  const dismissRankingScene = useCallback((id?: number) => {
    setRankingScene((current) => (current && (id == null || current.id === id) ? null : current));
  }, []);

  /**
   * Aplica uma leitura de carteira e, só quando a leitura é nova do servidor e
   * já havia saldo confirmado nesta sessão, emite o movimento local da cena 6.
   * Erro/ausência de saldo nunca chega aqui e por isso nunca anima.
   */
  const applyConfirmedWallet = useCallback(
    (nextWallet: Wallet, fresh: boolean) => {
      walletRef.current = nextWallet;
      setWallet(nextWallet);
      if (!userId) {
        return;
      }
      const previous = confirmedWalletRef.current;
      // Todo leitura confirmada (inclusive cache) atualiza a base do diff para
      // a próxima leitura de rede não animar com `from` defasado.
      confirmedWalletRef.current = { userId, balance: nextWallet.balance };
      if (!previous || previous.userId !== userId) {
        return;
      }
      if (!fresh) {
        return;
      }
      const movement = ticketMovement(previous.balance, nextWallet.balance);
      if (!movement) {
        return;
      }
      signalSeq.current += 1;
      const event: TicketEvent = {
        id: signalSeq.current,
        movement,
        createdAt: Date.now(),
      };
      setTicketEvents((current) =>
        pushBalanceEvent(pruneBalanceEvents(current, Date.now()), event, mergeTicketMovements),
      );
    },
    [userId],
  );

  /**
   * Aplica saldo de chaves confirmado pelo servidor. Nunca anima na primeira
   * leitura; só uma leitura nova com mudança real emite `keyEvent`.
   */
  const applyConfirmedLobbyKeysBalance = useCallback(
    (nextBalance: number, fresh: boolean, options?: { returned?: boolean }): KeyMovement | null => {
      if (!userId) {
        return null;
      }
      const balance = Math.max(0, Math.trunc(nextBalance));
      const previous = confirmedKeysRef.current;
      confirmedKeysRef.current = { userId, balance };
      setLobbyKeysBalance(balance);
      if (!previous || previous.userId !== userId || !fresh) {
        return null;
      }
      const movement = keyMovement(previous.balance, balance, {
        returned: options?.returned === true,
      });
      if (!movement) {
        return null;
      }
      signalSeq.current += 1;
      const event: KeyEvent = {
        id: signalSeq.current,
        movement,
        createdAt: Date.now(),
      };
      setKeyEvents((current) =>
        pushBalanceEvent(pruneBalanceEvents(current, Date.now()), event, mergeKeyMovements),
      );
      return movement;
    },
    [userId],
  );

  /** Aplica uma leitura de `GET /me/lobby-keys` já recebida do servidor. */
  const applyConfirmedLobbyKeys = useCallback(
    (data: LobbyKeys | null, fresh: boolean) => {
      const balance = lobbyKeysBalanceOf(data);
      if (balance == null) {
        return;
      }
      if (fresh && userId) {
        const key = userCacheKey('lobbyKeys', userId);
        if (key) {
          void cache.seed(key, data, CACHE_TTL.keys);
        }
      }
      applyConfirmedLobbyKeysBalance(balance, fresh);
    },
    [applyConfirmedLobbyKeysBalance, userId],
  );

  /**
   * Relê `GET /me/lobby-keys` e aplica o saldo confirmado. Após criar/cancelar
   * lobby chama-se esta função; `heldIfUnchanged` mostra só o giro da chave
   * ("1 chave em uso") quando o saldo disponível não mudou.
   */
  const refreshLobbyKeys = useCallback(
    async (options?: {
      heldIfUnchanged?: boolean;
      returnedIfGain?: boolean;
    }): Promise<number | null> => {
      if (!token || !userId) {
        return null;
      }
      try {
        const data = await api.lobbyKeys.get(token);
        if (sessionRef.current?.userId !== userId) {
          return null;
        }
        const balance = lobbyKeysBalanceOf(data);
        if (balance == null) {
          return null;
        }
        const cacheKey = userCacheKey('lobbyKeys', userId);
        if (cacheKey) {
          void cache.seed(cacheKey, data, CACHE_TTL.keys);
        }
        const previous = confirmedKeysRef.current;
        const previousBalance = previous && previous.userId === userId ? previous.balance : null;
        const movement = applyConfirmedLobbyKeysBalance(balance, true, {
          returned: options?.returnedIfGain === true,
        });
        if (
          !movement &&
          options?.heldIfUnchanged &&
          previousBalance != null &&
          previousBalance === balance
        ) {
          const held = keyMovement(previousBalance, balance, { held: true });
          if (held) {
            signalSeq.current += 1;
            const event: KeyEvent = {
              id: signalSeq.current,
              movement: held,
              createdAt: Date.now(),
            };
            setKeyEvents((current) =>
              pushBalanceEvent(pruneBalanceEvents(current, Date.now()), event, mergeKeyMovements),
            );
          }
        }
        return balance;
      } catch {
        // Erro/rede/4xx: sem animação e sem contagem; o saldo anterior fica.
        return null;
      }
    },
    [applyConfirmedLobbyKeysBalance, token, userId],
  );

  const applyConfirmedRating = useCallback(
    (formatId: string, rating: MyRating, fresh: boolean) => {
      if (sessionRef.current?.userId !== userId) {
        return;
      }
      setRatings((current) => ({ ...current, [formatId]: rating }));
      const previous = confirmedRatingsRef.current[formatId];
      if (!previous || previous.userId !== userId) {
        confirmedRatingsRef.current[formatId] = { userId, rating };
        return;
      }
      if (!fresh) {
        return;
      }
      const plan = ratingCeremonyPlan(previous.rating, rating);
      confirmedRatingsRef.current[formatId] = { userId, rating };
      if (plan) {
        signalSeq.current += 1;
        setRatingCeremony({ id: signalSeq.current, formatId, plan });
      }
    },
    [setRatingCeremony, userId],
  );

  const setSession = useCallback(async (tokens: Parameters<typeof saveSession>[0]) => {
    const stored = await saveSession(tokens);
    sessionRef.current = stored;
    setSuspended(false);
    setSessionState(stored);
  }, []);

  /** Limpa estado local de sessão sem chamar `/auth/logout`. */
  const resetSessionState = useCallback(() => {
    sessionRef.current = null;
    setSessionState(null);
    profileWriteRef.current += 1;
    setProfile(null);
    setAvatarState(null);
    // Fotos do plano B ficam em memória por URL; no logout não podem sobreviver
    // para a próxima conta.
    clearAvatarImageCache();
    avatarEditRef.current += 1;
    walletRef.current = null;
    confirmedWalletRef.current = null;
    confirmedKeysRef.current = null;
    confirmedRatingsRef.current = {};
    setWallet(null);
    setRatingCeremony(null);
    setTicketEvents([]);
    setKeyEvents([]);
    setRankingScene(null);
    setLobbyKeysBalance(null);
    setProgress(null);
    setTrack(null);
    setBadges([]);
    setMissions([]);
    setLevelUp(null);
    setMissionQueue([]);
    progressSignalRef.current = { userId: null, level: 0 };
    missionSignalRef.current = { userId: null, seen: new Set<string>() };
    setMatches([]);
    setQueue([], null);
    setRatings({});
    setPass(null);
    setPassPlans([]);
    setBillingCatalog(null);
    setBillingLegacy(false);
    setSeasonPass(null);
    setSeasonPassUnavailable(false);
    setPrivacy(null);
    setVenues([]);
    setFriends([]);
    setFriendRequestsIncoming([]);
    setFriendRequestsOutgoing([]);
    setBlocks([]);
    setSocialFailures([]);
    socialFailureRef.current.clear();
    setInvites([]);
    setClan(null);
    setClanMembers([]);
    setClanMessages([]);
    setStats(null);
    setNetwork(null);
    setBookings([]);
    setNotifications([]);
    setUnreadNotifications(0);
    setSuspended(false);
    setModerationActions([]);
    setModerationAppeals([]);
    setEmail(null);
    setEmailReady(false);
    setVisual(DEFAULT_IDENTITY);
    setVisualCatalog(LOCAL_VISUAL_CATALOG);
    setConfirmedVisual(null);
    // O card e a posse são da conta no servidor; nada da conta anterior fica.
    cardEpochRef.current += 1;
    cardEditRef.current = 0;
    cardThemeIdRef.current = DEFAULT_CARD_THEME_ID;
    ownedThemeIdsRef.current = [];
    setCardThemeId(DEFAULT_CARD_THEME_ID);
    setOwnedThemeIds([]);
    // Limpa caches antigos do card neste aparelho.
    void clearCardThemeId();
    void saveCardThemeUploadPending(false);
    setAuthState(initialAuth);
    setOnboardingState(initialOnboarding);
    setCacheFailed({});
    setCacheUpdatedAt({});
    // Snapshots são por conta; ao sair, nada fica legível para a próxima.
    void cache.clearAll();
  }, [setQueue, setRatingCeremony]);

  const signOut = useCallback(async () => {
    if (token) {
      // Revoga o token de push desta conta antes de encerrar a sessão: o
      // aparelho não deve continuar recebendo avisos de quem saiu. Invalida
      // também qualquer registro assíncrono ainda em andamento.
      const pushToken = takeCurrentPushTokenForLogout();
      if (pushToken) {
        try {
          await api.pushTokens.revoke(token, pushToken);
        } catch {
          // Best-effort: o logout local acontece mesmo sem resposta do servidor.
        }
      }
      try {
        await api.auth.logout(token);
      } catch {
        // A sessao local e encerrada mesmo se o servidor nao responder.
      }
    }
    await signOutGoogleSession();
    await clearSession();
    resetSessionState();
  }, [token, resetSessionState]);

  /**
   * Sessão inválida (401 pós-refresh que não é suspensão): o token já não vale,
   * então não chamamos `/auth/logout` — isso geraria outro 401. Limpa o estado
   * local e o `Shell` volta para a tela de entrada/login.
   */
  const expireSession = useCallback(
    (accessToken?: string | null) => {
      // Um 401 atrasado de um token antigo não pode derrubar a sessão atual.
      if (!sessionRef.current) {
        return;
      }
      if (accessToken && sessionRef.current.accessToken !== accessToken) {
        return;
      }
      if (__DEV__) {
        console.warn('[session] sessão inválida; voltando ao login sem suspensão.');
      }
      resetSessionState();
      void clearSession().catch(() => undefined);
      void signOutGoogleSession();
    },
    [resetSessionState],
  );

  const setAuth = useCallback((patch: Partial<AuthState>) => {
    setAuthState((current) => ({ ...current, ...patch }));
  }, []);

  const setOnboarding = useCallback((patch: Partial<OnboardingState>) => {
    setOnboardingState((current) => ({ ...current, ...patch }));
  }, []);

  const loadCatalog = useCallback(
    async (options?: CatalogRefreshOptions) => {
      if (options?.awaitRefresh) {
        let storedAt = 0;
        const applyCatalog = cacheApply('catalog', (next: { sports: Sport[] }) =>
          setCatalog(next.sports),
        );
        const data = await cache.refresh('catalog', () => api.profile.catalog(), {
          ttlMs: CACHE_TTL.catalog,
          onUpdate: (next, meta) => {
            storedAt = meta.storedAt;
            applyCatalog(next);
          },
        });
        noteCacheRead('catalog', { storedAt: storedAt || Date.now(), stale: false });
        return data.sports;
      }
      const result = await cache.load('catalog', () => api.profile.catalog(), {
        ttlMs: CACHE_TTL.catalog,
        force: options?.force,
        onUpdate: cacheApply('catalog', (data) => setCatalog(data.sports)),
        onRevalidateError: () => markCacheFailure('catalog'),
      });
      setCatalog(result.data.sports);
      noteCacheRead('catalog', result);
      return result.data.sports;
    },
    [markCacheFailure, cacheApply, noteCacheRead],
  );

  /** Lê a preferência de tema claro/escuro local uma única vez. */
  const ensureThemeLocal = useCallback(async () => {
    if (themeLocalRef.current.ready) {
      return;
    }
    if (!themeLoadRef.current) {
      themeLoadRef.current = loadThemeId();
    }
    const stored = await themeLoadRef.current;
    if (themeLocalRef.current.ready) {
      // A UI trocou o tema enquanto o armazenamento respondia: a escolha nova manda.
      return;
    }
    themeLocalRef.current = { ready: true, themeId: stored };
  }, []);

  /**
   * Aplica card/posse confirmados pelo perfil do servidor (ou pelo cache de
   * uma resposta anterior do servidor). Nunca lê posse de cache local.
   */
  const applyServerCardState = useCallback(
    (data: Pick<Profile, 'theme_id' | 'owned_theme_ids'>) => {
      const nextCard = resolveAppliedCardTheme({
        themeId: data.theme_id,
        ownedThemeIds: data.owned_theme_ids,
      });
      const nextOwned = normalizeOwnedThemeIds(data.owned_theme_ids);
      cardThemeIdRef.current = nextCard;
      ownedThemeIdsRef.current = nextOwned;
      setCardThemeId(nextCard);
      setOwnedThemeIds(nextOwned);
    },
    [],
  );

  const loadProfile = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return null;
      }
      const key = userCacheKey('profile', userId);
      if (!key) {
        return null;
      }
      const editAtStart = cardEditRef.current;
      const writeAtStart = profileWriteRef.current;
      // Uma resposta de perfil iniciada antes de um PUT/applyProfile não pode
      // sobrescrever a edição confirmada (bio, nome, esportes) com snapshot
      // antigo; uma troca de card também preserva o card já confirmado.
      const applyProfileFromServer = (data: Profile) => {
        if (writeAtStart !== profileWriteRef.current) {
          return;
        }
        if (editAtStart === cardEditRef.current) {
          setProfile(data);
          applyServerCardState(data);
          return;
        }
        setProfile({
          ...data,
          theme_id: cardThemeIdRef.current,
          owned_theme_ids: [...ownedThemeIdsRef.current],
        });
      };
      if (options?.force) {
        // Refresh explícito (ex.: abrir Perfil/Editar perfil): vai à rede e
        // espera o servidor; nunca pinta um snapshot velho do cache por cima
        // do estado atual (bio nova sumindo até a revalidação).
        const fresh = await cache.refresh(key, () => api.profile.me(token), {
          ttlMs: CACHE_TTL.profile,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('profile', (data: Profile) => {
            applyProfileFromServer(data);
          }),
        });
        if (sessionRef.current?.userId !== userId) {
          return null;
        }
        applyProfileFromServer(fresh);
        noteBootstrapFresh('profile');
        return fresh;
      }
      const result = await cache.load(key, () => api.profile.me(token), {
        ttlMs: CACHE_TTL.profile,
        shouldApply: () => sessionRef.current?.userId === userId,
        onUpdate: cacheApply('profile', (data: Profile) => {
          applyProfileFromServer(data);
        }),
        onRevalidateError: () => markCacheFailure('profile'),
      });
      if (sessionRef.current?.userId !== userId) {
        return null;
      }
      applyProfileFromServer(result.data);
      noteCacheRead('profile', result);
      return result.data;
    },
    [
      token,
      userId,
      markCacheFailure,
      cacheApply,
      noteCacheRead,
      noteBootstrapFresh,
      applyServerCardState,
    ],
  );

  /**
   * Aplica o perfil devolvido por um PUT e atualiza o snapshot do cache.
   * Sem isso, o próximo `loadProfile` releria o perfil antigo e desfaria a
   * alteração na tela até o TTL vencer.
   */
  const applyProfile = useCallback(
    (next: Profile) => {
      profileWriteRef.current += 1;
      setProfile(next);
      applyServerCardState(next);
      if (!userId) {
        return;
      }
      const key = userCacheKey('profile', userId);
      if (key) {
        void cache.seed(key, next, CACHE_TTL.profile);
      }
    },
    [userId, applyServerCardState],
  );

  /**
   * Foto do jogador é uma só no provider. `setAvatar` aceita o upload e a
   * leitura do servidor, sempre versionando a URL. A revisão local impede que
   * uma leitura iniciada antes do upload apague a foto recém-enviada.
   */
  const setAvatar = useCallback((next: AvatarMetadata | null) => {
    avatarEditRef.current += 1;
    setAvatarState(avatarVersionedMetadata(next));
  }, []);
  const loadAvatar = useCallback(
    async (_options?: RefreshOptions) => {
      if (!token || !userId) {
        return null;
      }
      const revision = avatarEditRef.current;
      try {
        const next = await api.avatar.get(token);
        if (sessionRef.current?.userId !== userId) {
          return null;
        }
        if (avatarEditRef.current === revision) {
          setAvatarState((current) => avatarMergeMetadata(current, avatarVersionedMetadata(next)));
        }
        return next;
      } catch {
        // Rede/401 não apaga a foto que já está na tela.
        return null;
      }
    },
    [token, userId],
  );

  const loadWallet = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return null;
      }
      const key = userCacheKey('wallet', userId);
      if (!key) {
        return null;
      }
      const result = await cache.load(key, () => api.tickets.wallet(token), {
        ttlMs: CACHE_TTL.wallet,
        force: options?.force,
        shouldApply: () => sessionRef.current?.userId === userId,
        onUpdate: (data) => {
          if (sessionRef.current?.userId === userId) {
            applyConfirmedWallet(data, true);
          }
        },
        onRevalidateError: () => markCacheFailure('wallet'),
      });
      if (sessionRef.current?.userId !== userId) {
        return null;
      }
      // Miss de rede já aplicou pelo `onUpdate`; cache (inclusive stale) só
      // semeia o saldo confirmado e não dispara animação sozinho.
      if (result.source !== 'network') {
        applyConfirmedWallet(result.data, false);
      }
      noteCacheRead('wallet', result);
      return result.data;
    },
    [token, userId, markCacheFailure, applyConfirmedWallet, noteCacheRead],
  );

  const loadSeason = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return;
      }
      const seasonKey = (name: string) => userCacheKey(`season.${name}`, userId) as string;
      const [progressResult, trackResult, badgeResult, missionResult] = await Promise.all([
        cache.load<Progress>(seasonKey('progress'), () => api.progress.get(token), {
          ttlMs: CACHE_TTL.season,
          force: options?.force,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('season', setProgress),
          onRevalidateError: () => markCacheFailure('season'),
        }),
        cache.load<Track>(seasonKey('track'), () => api.progress.track(token), {
          ttlMs: CACHE_TTL.season,
          force: options?.force,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('season', setTrack),
          onRevalidateError: () => markCacheFailure('season'),
        }),
        cache.load<{ badges: Badge[] }>(seasonKey('badges'), () => api.progress.badges(token), {
          ttlMs: CACHE_TTL.season,
          force: options?.force,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('season', (data: { badges: Badge[] }) => setBadges(data.badges)),
          onRevalidateError: () => markCacheFailure('season'),
        }),
        cache.load<{ missions: Mission[] }>(
          seasonKey('missions'),
          () => api.progress.missions(token),
          {
            ttlMs: CACHE_TTL.season,
            force: options?.force,
            shouldApply: () => sessionRef.current?.userId === userId,
            onUpdate: cacheApply('season', (data: { missions: Mission[] }) =>
              setMissions(data.missions),
            ),
            onRevalidateError: () => markCacheFailure('season'),
          },
        ),
      ]);
      if (sessionRef.current?.userId !== userId) {
        return;
      }
      setProgress(progressResult.data);
      setTrack(trackResult.data);
      setBadges(badgeResult.data.badges);
      setMissions(missionResult.data.missions);
      setCacheUpdatedAt((current) =>
        current.season === progressResult.storedAt
          ? current
          : { ...current, season: progressResult.storedAt },
      );
      // "Desatualizado" só aparece quando a revalidação falha; TTL vencido com
      // rede boa é apenas revalidação em segundo plano.
      if (
        !progressResult.stale &&
        !trackResult.stale &&
        !badgeResult.stale &&
        !missionResult.stale
      ) {
        clearCacheFailure('season');
      }
    },
    [token, userId, markCacheFailure, cacheApply, clearCacheFailure],
  );

  const loadMatches = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return [];
      }
      const key = userCacheKey('matches', userId);
      if (!key) {
        return [];
      }
      const result = await cache.load(key, () => api.matches.list(token), {
        ttlMs: CACHE_TTL.matches,
        force: options?.force,
        shouldApply: () => sessionRef.current?.userId === userId,
        onUpdate: cacheApply('matches', (data) => setMatches(data.matches)),
        onRevalidateError: () => markCacheFailure('matches'),
      });
      if (sessionRef.current?.userId !== userId) {
        return [];
      }
      setMatches(result.data.matches);
      noteCacheRead('matches', result);
      return result.data.matches;
    },
    [token, userId, markCacheFailure, cacheApply, noteCacheRead],
  );

  const loadPass = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return;
      }
      const plansKey = userCacheKey('pass.plans', userId) as string;
      const currentKey = userCacheKey('pass.current', userId) as string;
      const [plans, current] = await Promise.all([
        cache.load(plansKey, () => api.passes.plans(token), {
          ttlMs: CACHE_TTL.passPlans,
          force: options?.force,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('pass', (data) => setPassPlans(data.plans)),
          onRevalidateError: () => markCacheFailure('pass'),
        }),
        cache.load(currentKey, () => api.passes.get(token), {
          ttlMs: CACHE_TTL.pass,
          force: options?.force,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('pass', (data) => setPass(data.subscription)),
          onRevalidateError: () => markCacheFailure('pass'),
        }),
      ]);
      if (sessionRef.current?.userId !== userId) {
        return;
      }
      setPassPlans(plans.data.plans);
      setPass(current.data.subscription);
      const passStoredAt = current.storedAt;
      setCacheUpdatedAt((state) =>
        state.pass === passStoredAt ? state : { ...state, pass: passStoredAt },
      );
      if (!plans.stale && !current.stale) {
        clearCacheFailure('pass');
      }
    },
    [token, userId, markCacheFailure, cacheApply, clearCacheFailure],
  );

  const loadBillingCatalog = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return null;
      }
      const key = userCacheKey('billing.catalog', userId) as string;
      try {
        const result = await cache.load(key, () => api.billing.catalog(token), {
          ttlMs: CACHE_TTL.billingCatalog,
          force: options?.force,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('billing', (data) => {
            setBillingCatalog(data);
            setBillingLegacy(false);
          }),
          onRevalidateError: (error) => {
            markCacheFailure('billing');
            if (error instanceof ApiError && error.status === 404) {
              setBillingCatalog(null);
              setBillingLegacy(true);
              void cache.invalidate(key);
            }
          },
        });
        if (sessionRef.current?.userId !== userId) {
          return null;
        }
        setBillingCatalog(result.data);
        setBillingLegacy(false);
        noteCacheRead('billing', result);
        return result.data;
      } catch (error) {
        // Só o 404 desliga o catálogo v2. Rede/5xx mantêm o erro visível para
        // a tela oferecer nova tentativa em vez de trocar de contrato sozinha.
        if (error instanceof ApiError && error.status === 404) {
          setBillingCatalog(null);
          setBillingLegacy(true);
          await cache.invalidate(key);
          return null;
        }
        throw error;
      }
    },
    [token, userId, markCacheFailure, cacheApply, noteCacheRead],
  );

  const loadSeasonPass = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return null;
      }
      const key = userCacheKey('seasonPass', userId) as string;
      try {
        const result = await cache.load(key, () => api.seasonPass.state(token), {
          ttlMs: CACHE_TTL.seasonPass,
          force: options?.force,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('seasonPass', (data) => {
            setSeasonPass(data);
            setSeasonPassUnavailable(false);
          }),
          onRevalidateError: (error) => {
            markCacheFailure('seasonPass');
            if (error instanceof ApiError && error.status === 404) {
              setSeasonPass(null);
              setSeasonPassUnavailable(true);
              void cache.invalidate(key);
            }
          },
        });
        if (sessionRef.current?.userId !== userId) {
          return null;
        }
        setSeasonPass(result.data);
        setSeasonPassUnavailable(false);
        noteCacheRead('seasonPass', result);
        return result.data;
      } catch (error) {
        // Demo atrás da main: sem a rota nova, a tela cai no estado legado sem
        // mostrar erro técnico. Rede/5xx continuam visíveis para nova tentativa.
        if (error instanceof ApiError && error.status === 404) {
          setSeasonPass(null);
          setSeasonPassUnavailable(true);
          await cache.invalidate(key);
          return null;
        }
        throw error;
      }
    },
    [token, userId, markCacheFailure, cacheApply, noteCacheRead],
  );

  const loadSocial = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return;
      }
      // Uma resposta antiga (boot, foreground, foco de tela) não pode sobrescrever
      // o resultado de uma recarga disparada depois de uma mutação.
      const revision = ++socialRevisionRef.current;
      const shouldApply = () =>
        sessionRef.current?.userId === userId && revision === socialRevisionRef.current;
      const noteFailure = (name: string, failed: boolean) => {
        if (!shouldApply()) {
          return;
        }
        if (failed) {
          socialFailureRef.current.add(name);
        } else {
          socialFailureRef.current.delete(name);
        }
        setSocialFailures([...socialFailureRef.current]);
      };

      // Paralelo tolerante: uma rota que falha não impede as outras de atualizar
      // a tela e não derruba as listas já carregadas. A seção afetada fica em
      // `socialFailures` para a tela avisar sem esconder o que está bom.
      async function section<T>(
        name: string,
        fetcher: () => Promise<T>,
        apply: (data: T) => void,
      ): Promise<void> {
        const key = userCacheKey(`social.${name}`, userId) as string;
        try {
          const result = await cache.load(key, fetcher, {
            ttlMs: CACHE_TTL.social,
            force: options?.force,
            shouldApply,
            onUpdate: (data) => {
              if (!shouldApply()) {
                return;
              }
              apply(data);
              noteFailure(name, false);
            },
            onRevalidateError: () => {
              noteFailure(name, true);
              markCacheFailure('social');
            },
          });
          if (!shouldApply()) {
            return;
          }
          apply(result.data);
          noteFailure(name, false);
        } catch {
          noteFailure(name, true);
          markCacheFailure('social');
        }
      }

      await Promise.all([
        section(
          'friends',
          () => api.social.friends(token),
          (data) => setFriends(data.friends),
        ),
        section(
          'incoming',
          () => api.social.friendRequests(token, 'incoming'),
          (data) => setFriendRequestsIncoming(data.requests),
        ),
        section(
          'outgoing',
          () => api.social.friendRequests(token, 'outgoing'),
          (data) => setFriendRequestsOutgoing(data.requests),
        ),
        section(
          'blocks',
          () => api.social.blocks(token),
          (data) => setBlocks(data.blocks),
        ),
        section(
          'invites',
          () => api.social.invites(token),
          (data) => setInvites(data.invites),
        ),
      ]);
    },
    [token, userId, markCacheFailure],
  );

  const loadClanDetails = useCallback(
    async (clanId: string, options?: RefreshOptions) => {
      if (!token || !userId) {
        return;
      }
      const membersKey = userCacheKey(`clan.members.${clanId}`, userId) as string;
      const messagesKey = userCacheKey(`clan.messages.${clanId}`, userId) as string;
      const [members, messages] = await Promise.all([
        cache.load(membersKey, () => api.clans.members(token, clanId), {
          ttlMs: CACHE_TTL.clanDetails,
          force: options?.force,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('clan', (data) => setClanMembers(data.members)),
          onRevalidateError: () => markCacheFailure('clan'),
        }),
        cache.load(messagesKey, () => api.clans.messages(token, clanId), {
          ttlMs: CACHE_TTL.clanDetails,
          force: options?.force,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('clan', (data) => setClanMessages(data.messages)),
          onRevalidateError: () => markCacheFailure('clan'),
        }),
      ]);
      if (sessionRef.current?.userId !== userId) {
        return;
      }
      setClanMembers(members.data.members);
      setClanMessages(messages.data.messages);
      const storedAt = members.storedAt;
      setCacheUpdatedAt((state) =>
        state.clan === storedAt ? state : { ...state, clan: storedAt },
      );
      if (!members.stale && !messages.stale) {
        clearCacheFailure('clan');
      }
    },
    [token, userId, markCacheFailure, cacheApply, clearCacheFailure],
  );

  const loadClan = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return;
      }
      const key = userCacheKey('clan.mine', userId) as string;
      const result = await cache.load(key, () => api.clans.mine(token), {
        ttlMs: CACHE_TTL.clan,
        force: options?.force,
        shouldApply: () => sessionRef.current?.userId === userId,
        onUpdate: cacheApply('clan', (current: Clan | null) => {
          setClan(current);
          if (current) {
            void loadClanDetails(current.id).catch(() => undefined);
          } else {
            setClanMembers([]);
            setClanMessages([]);
          }
        }),
        onRevalidateError: () => markCacheFailure('clan'),
      });
      if (sessionRef.current?.userId !== userId) {
        return;
      }
      setClan(result.data);
      noteCacheRead('clan', result);
      if (result.data) {
        await loadClanDetails(result.data.id, options);
      } else {
        setClanMembers([]);
        setClanMessages([]);
      }
    },
    [token, userId, loadClanDetails, markCacheFailure, cacheApply, noteCacheRead],
  );

  const loadClanMessages = useCallback(
    async (clanId: string) => {
      if (!token || !userId) {
        return [];
      }
      const key = userCacheKey(`clan.messages.${clanId}`, userId) as string;
      const result = await cache.refresh(key, () => api.clans.messages(token, clanId), {
        ttlMs: CACHE_TTL.clanDetails,
        shouldApply: () => sessionRef.current?.userId === userId,
        onUpdate: cacheApply('clan', (data) => setClanMessages(data.messages)),
      });
      if (sessionRef.current?.userId !== userId) {
        return [];
      }
      setClanMessages(result.messages);
      return result.messages;
    },
    [token, userId, cacheApply],
  );

  const loadStats = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return;
      }
      const statsKey = userCacheKey('stats.me', userId) as string;
      const networkKey = userCacheKey('stats.network', userId) as string;
      const [statsResult, networkResult] = await Promise.all([
        cache.load(statsKey, () => api.stats.me(token), {
          ttlMs: CACHE_TTL.stats,
          force: options?.force,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('stats', setStats),
          onRevalidateError: () => markCacheFailure('stats'),
        }),
        cache.load(networkKey, () => api.stats.network(token), {
          ttlMs: CACHE_TTL.network,
          force: options?.force,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('network', setNetwork),
          onRevalidateError: () => markCacheFailure('network'),
        }),
      ]);
      if (sessionRef.current?.userId !== userId) {
        return;
      }
      setStats(statsResult.data);
      setNetwork(networkResult.data);
      noteCacheRead('stats', statsResult);
      noteCacheRead('network', networkResult);
    },
    [token, userId, markCacheFailure, cacheApply, noteCacheRead],
  );

  const loadVenues = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return [];
      }
      const key = userCacheKey('venues', userId) as string;
      const result = await cache.load(key, () => api.profile.venues(token), {
        ttlMs: CACHE_TTL.venues,
        force: options?.force,
        shouldApply: () => sessionRef.current?.userId === userId,
        onUpdate: cacheApply('venues', (data) => setVenues(data.items)),
        onRevalidateError: () => markCacheFailure('venues'),
      });
      if (sessionRef.current?.userId !== userId) {
        return [];
      }
      setVenues(result.data.items);
      noteCacheRead('venues', result);
      return result.data.items;
    },
    [token, userId, markCacheFailure, cacheApply, noteCacheRead],
  );

  const loadBookings = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return [];
      }
      const key = userCacheKey('bookings', userId) as string;
      const result = await cache.load(key, () => api.bookings.list(token), {
        ttlMs: CACHE_TTL.bookings,
        force: options?.force,
        shouldApply: () => sessionRef.current?.userId === userId,
        onUpdate: cacheApply('bookings', (data) => setBookings(data.bookings)),
        onRevalidateError: () => markCacheFailure('bookings'),
      });
      if (sessionRef.current?.userId !== userId) {
        return [];
      }
      setBookings(result.data.bookings);
      noteCacheRead('bookings', result);
      return result.data.bookings;
    },
    [token, userId, markCacheFailure, cacheApply, noteCacheRead],
  );

  const loadNotifications = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return;
      }
      const key = userCacheKey('notifications', userId) as string;
      const result = await cache.load(key, () => api.notifications.list(token), {
        ttlMs: CACHE_TTL.notifications,
        force: options?.force,
        shouldApply: () => sessionRef.current?.userId === userId,
        onUpdate: cacheApply('notifications', (data) => {
          setNotifications(data.notifications);
          setUnreadNotifications(data.unread_count);
        }),
        onRevalidateError: () => markCacheFailure('notifications'),
      });
      if (sessionRef.current?.userId !== userId) {
        return;
      }
      setNotifications(result.data.notifications);
      setUnreadNotifications(result.data.unread_count);
      noteCacheRead('notifications', result);
    },
    [token, userId, markCacheFailure, cacheApply, noteCacheRead],
  );

  const markNotificationRead = useCallback(
    async (notificationId: string) => {
      if (!token) {
        return;
      }
      const wasUnread = notifications.some((item) => item.id === notificationId && !item.read_at);
      const updated = await api.notifications.markRead(token, notificationId);
      setNotifications((current) =>
        current.map((item) => (item.id === notificationId ? updated : item)),
      );
      if (wasUnread) {
        setUnreadNotifications((current) => Math.max(0, current - 1));
      }
    },
    [token, notifications],
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (!token) {
      return;
    }
    await api.notifications.markAllRead(token);
    setNotifications((current) =>
      current.map((item) => ({
        ...item,
        read_at: item.read_at ?? new Date().toISOString(),
      })),
    );
    setUnreadNotifications(0);
  }, [token]);

  const loadModerationActions = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return;
      }
      const key = userCacheKey('moderation.actions', userId) as string;
      const result = await cache.load(key, () => api.moderation.listMyActions(token), {
        ttlMs: CACHE_TTL.moderation,
        force: options?.force,
        shouldApply: () => sessionRef.current?.userId === userId,
        onUpdate: cacheApply('moderation', (data) => setModerationActions(data.actions)),
        onRevalidateError: () => markCacheFailure('moderation'),
      });
      if (sessionRef.current?.userId !== userId) {
        return;
      }
      setModerationActions(result.data.actions);
      noteCacheRead('moderation', result);
    },
    [token, userId, markCacheFailure, cacheApply, noteCacheRead],
  );

  const loadModerationAppeals = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        return;
      }
      const key = userCacheKey('moderation.appeals', userId) as string;
      const result = await cache.load(key, () => api.moderation.listMyAppeals(token), {
        ttlMs: CACHE_TTL.moderation,
        force: options?.force,
        shouldApply: () => sessionRef.current?.userId === userId,
        onUpdate: cacheApply('moderation', (data) => setModerationAppeals(data.appeals)),
        onRevalidateError: () => markCacheFailure('moderation'),
      });
      if (sessionRef.current?.userId !== userId) {
        return;
      }
      setModerationAppeals(result.data.appeals);
      noteCacheRead('moderation', result);
    },
    [token, userId, markCacheFailure, cacheApply, noteCacheRead],
  );

  const loadEmail = useCallback(
    async (options?: RefreshOptions) => {
      if (!token || !userId) {
        setEmail(null);
        setEmailReady(true);
        return;
      }
      const key = userCacheKey('email', userId) as string;
      try {
        const result = await cache.load(key, () => api.profile.email(token), {
          ttlMs: CACHE_TTL.email,
          force: options?.force,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('email', (data) => setEmail(data.email)),
          onRevalidateError: () => markCacheFailure('email'),
        });
        if (sessionRef.current?.userId !== userId) {
          return;
        }
        setEmail(result.data.email);
        noteCacheRead('email', result);
      } finally {
        setEmailReady(true);
      }
    },
    [token, userId, markCacheFailure, cacheApply, noteCacheRead],
  );

  const saveEmail = useCallback(
    async (value: string | null) => {
      if (!token || !userId) {
        return;
      }
      const result = await api.profile.updateEmail(token, value?.trim() || null);
      setEmail(result.email);
      setEmailReady(true);
      const key = userCacheKey('email', userId);
      if (key) {
        // A resposta do PATCH é a verdade nova; não deixe o próximo GET antigo.
        void cache.seed(key, result, CACHE_TTL.email);
      }
    },
    [token, userId],
  );

  const loadVisual = useCallback(
    async (options?: RefreshOptions) => {
      let catalog = LOCAL_VISUAL_CATALOG;
      try {
        const remote = await cache.load('visual.catalog', () => api.visual.catalog(), {
          ttlMs: CACHE_TTL.visualCatalog,
          force: options?.force,
          onUpdate: cacheApply('visualCatalog', (data: VisualCatalog) => {
            if (data?.items?.length) {
              setVisualCatalog(data);
            }
          }),
          onRevalidateError: () => markCacheFailure('visualCatalog'),
        });
        if (remote.data?.items?.length) {
          catalog = remote.data;
        }
        noteCacheRead('visualCatalog', remote);
      } catch (error) {
        if (__DEV__) {
          // O catálogo remoto ainda pode não existir; o fallback local mantém a UI.
          console.warn('catalog/visual indisponível, usando catálogo local', error);
        }
      }
      setVisualCatalog(catalog);
      if (!token || !userId) {
        setVisual((current) => normalizeIdentity(current, catalog));
        return;
      }
      const key = userCacheKey('visual.me', userId) as string;
      try {
        const remoteIdentity = await cache.load(key, () => api.visual.me(token), {
          ttlMs: CACHE_TTL.visual,
          force: options?.force,
          shouldApply: () => sessionRef.current?.userId === userId,
          onUpdate: cacheApply('visual', (data) => {
            setConfirmedVisual(data);
            setVisual(normalizeIdentity(data, catalog));
          }),
          onRevalidateError: () => markCacheFailure('visual'),
        });
        if (sessionRef.current?.userId !== userId) {
          return;
        }
        setConfirmedVisual(remoteIdentity.data);
        setVisual(normalizeIdentity(remoteIdentity.data, catalog));
        noteCacheRead('visual', remoteIdentity);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          // O `call` já passou pelo refresh single-flight e, se ele falhou,
          // acionou `sessionExpiredHandler`. Não trate 401 como “identidade
          // indisponível”: isso mascarava o logout e repetia o aviso.
          return;
        }
        if (__DEV__) {
          console.warn('me/visual indisponível, usando identidade padrão', error);
        }
        setVisual((current) => normalizeIdentity(current, catalog));
      }
    },
    [token, userId, markCacheFailure, cacheApply, noteCacheRead],
  );

  const saveVisual = useCallback(
    async (patch: Partial<VisualIdentity>) => {
      const next = normalizeIdentity({ ...visual, ...patch }, visualCatalog);
      setVisual(next);
      if (!token) {
        return { identity: next, synced: false };
      }
      // O PUT valida os seis slots. `entry`/`emote` não têm editor: preserva a
      // chave confirmada pelo servidor em vez de mandar o default local.
      const payload = visualUpdatePayload(next, visualCatalog, confirmedVisual);
      if (!payload) {
        return {
          identity: next,
          synced: false,
          error:
            'Não foi possível carregar os itens de identidade agora. Tente de novo quando houver conexão.',
        };
      }
      try {
        const saved = await api.visual.update(token, payload);
        setConfirmedVisual(saved);
        const normalized = normalizeIdentity(saved, visualCatalog);
        setVisual(normalized);
        return { identity: normalized, synced: true };
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.code === 'visual_item_locked' || error.code === 'invalid_visual_item')
        ) {
          setVisual(visual);
          return {
            identity: visual,
            synced: false,
            error:
              error.code === 'visual_item_locked'
                ? 'Este item ainda não está liberado.'
                : 'Item de identidade inválido.',
          };
        }
        if (__DEV__) {
          console.warn('PUT /me/visual falhou; identidade mantida localmente', error);
        }
        return {
          identity: next,
          synced: false,
          error: 'Salvo neste aparelho. Será atualizado quando houver conexão.',
        };
      }
    },
    [token, visual, visualCatalog, confirmedVisual],
  );

  const loadRating = useCallback(
    async (formatId: string, options?: RefreshOptions) => {
      if (!token || !userId) {
        return null;
      }
      const key = userCacheKey(`rating.${formatId}`, userId) as string;
      const result = await cache.load(key, () => api.ratings.me(token, formatId), {
        ttlMs: CACHE_TTL.rating,
        force: options?.force,
        shouldApply: () => sessionRef.current?.userId === userId,
        onUpdate: (data) => applyConfirmedRating(formatId, data, true),
        onRevalidateError: () => markCacheFailure('rating'),
      });
      if (sessionRef.current?.userId !== userId) {
        return null;
      }
      if (result.source !== 'network') {
        applyConfirmedRating(formatId, result.data, false);
      }
      noteCacheRead('rating', result);
      return result.data;
    },
    [token, userId, markCacheFailure, applyConfirmedRating, noteCacheRead],
  );

  /**
   * Abre a home com um único `GET /me/bootstrap`: hidrata o snapshot dos
   * blocos disponíveis e mantém o estado anterior quando um bloco específico
   * vem `available=false`. Telas de detalhe continuam usando as rotas
   * específicas (carteira, notificações paginadas, trilha, missões).
   *
   * `fallback` = backend antigo (404) ou resposta sem nenhum bloco utilizável;
   * `stale` = a sessão mudou durante a chamada e a resposta não pode ser usada.
   */
  const loadBootstrapHome = useCallback(async (): Promise<'bootstrap' | 'fallback' | 'stale'> => {
    if (!token || !userId) {
      return 'fallback';
    }
    const accessToken = token;
    const expectedUserId = userId;
    const editAtStart = cardEditRef.current;
    const writeAtStart = profileWriteRef.current;

    let payload: unknown;
    try {
      payload = await api.bootstrap.get(accessToken);
    } catch (error) {
      if (
        sessionRef.current?.userId !== expectedUserId ||
        sessionRef.current?.accessToken !== accessToken
      ) {
        return 'stale';
      }
      // 404 (backend antigo), rede ou 5xx: o caminho antigo assume.
      if (__DEV__) {
        console.warn('bootstrap indisponível; usando o caminho antigo', error);
      }
      return 'fallback';
    }

    // Resposta de outra conta/token não pode hidratar esta sessão.
    if (
      sessionRef.current?.userId !== expectedUserId ||
      sessionRef.current?.accessToken !== accessToken
    ) {
      return 'stale';
    }

    const resolution = resolveBootstrap(payload);
    if (resolution.kind !== 'apply') {
      if (__DEV__) {
        console.warn(`bootstrap ignorado (${resolution.reason}); usando o caminho antigo`);
      }
      return 'fallback';
    }

    const patch = bootstrapPatch(resolution.view);

    const nextProfile = patch.profile;
    if (nextProfile && writeAtStart === profileWriteRef.current) {
      if (editAtStart === cardEditRef.current) {
        setProfile(nextProfile);
        applyServerCardState(nextProfile);
      } else {
        setProfile({
          ...nextProfile,
          theme_id: cardThemeIdRef.current,
          owned_theme_ids: [...ownedThemeIdsRef.current],
        });
      }
      noteBootstrapFresh('profile');
      const key = userCacheKey('profile', expectedUserId);
      if (key) {
        void cache.seed(
          key,
          editAtStart === cardEditRef.current
            ? nextProfile
            : {
                ...nextProfile,
                theme_id: cardThemeIdRef.current,
                owned_theme_ids: [...ownedThemeIdsRef.current],
              },
          CACHE_TTL.profile,
        );
      }
    }

    const nextWallet = patch.wallet;
    if (nextWallet) {
      applyConfirmedWallet(mergeWallet(walletRef.current, nextWallet), true);
      noteBootstrapFresh('wallet');
    }

    if (patch.lobbyKeysBalance !== undefined) {
      if (patch.lobbyKeysBalance == null) {
        setLobbyKeysBalance(null);
      } else {
        applyConfirmedLobbyKeysBalance(patch.lobbyKeysBalance, true);
      }
    }

    const nextProgress = patch.progress;
    if (nextProgress) {
      setProgress(nextProgress);
      noteBootstrapFresh('season');
      const key = userCacheKey('season.progress', expectedUserId);
      if (key) {
        void cache.seed(key, nextProgress, CACHE_TTL.season);
      }
    }

    const nextTrack = patch.track;
    if (nextTrack) {
      const hasPass = patch.seasonPass?.active ?? false;
      setTrack((current) => mergeTrack(current, nextTrack, hasPass));
    }

    const nextBadges = patch.equippedBadges;
    if (nextBadges) {
      setBadges((current) => mergeBadges(current, nextBadges));
    }

    const nextSeasonPass = patch.seasonPass;
    if (nextSeasonPass) {
      setSeasonPass((current) => mergeSeasonPass(current, nextSeasonPass));
      setSeasonPassUnavailable(false);
      noteBootstrapFresh('seasonPass');
    }

    if (patch.privacy !== undefined) {
      setPrivacy(patch.privacy);
    }

    const currentQueue = bootstrapQueue(resolution.view);
    if (currentQueue) {
      // Invalida um poll/recarga em voo iniciado antes do snapshot.
      queueRevisionRef.current += 1;
      if (currentQueue.currentMatch) {
        commitQueueSnapshot(snapshotFromEntries([], currentQueue.currentMatch));
      } else if (currentQueue.state === 'idle') {
        commitQueueSnapshot(emptySnapshot());
      }
      // `waiting` não traz as entradas: a lista anterior (se houver) fica.
      noteBootstrapFresh('queue');
    }

    if (patch.unreadNotifications !== undefined) {
      setUnreadNotifications(patch.unreadNotifications);
      noteBootstrapFresh('notifications');
    }

    return 'bootstrap';
  }, [
    token,
    userId,
    commitQueueSnapshot,
    noteBootstrapFresh,
    applyServerCardState,
    applyConfirmedWallet,
    applyConfirmedLobbyKeysBalance,
  ]);

  const refreshCore = useCallback(
    async (options?: RefreshOptions) => {
      if (!token) {
        return;
      }
      const source = await loadBootstrapHome();
      if (source === 'stale') {
        return;
      }
      if (source === 'fallback') {
        // Compatibilidade: backend antigo ou bootstrap sem bloco utilizável.
        await Promise.allSettled([
          loadProfile(options),
          loadAvatar(options),
          loadWallet(options),
          loadMatches(options),
          loadQueue(options),
          loadSeason(options),
          loadSeasonPass(options),
          loadNotifications(options),
          loadModerationActions(options),
          loadEmail(options),
          loadSocial(options),
          loadClan(options),
          loadCatalog(options),
        ]);
        return;
      }
      // O bootstrap já cobriu os sete blocos da home; só o que ele não traz
      // (partidas, moderação, e-mail, social, clã e catálogo) continua aqui.
      await Promise.allSettled([
        loadAvatar(options),
        loadMatches(options),
        loadModerationActions(options),
        loadEmail(options),
        loadSocial(options),
        loadClan(options),
        loadCatalog(options),
      ]);
    },
    [
      token,
      loadBootstrapHome,
      loadProfile,
      loadAvatar,
      loadWallet,
      loadMatches,
      loadQueue,
      loadSeason,
      loadSeasonPass,
      loadNotifications,
      loadModerationActions,
      loadEmail,
      loadSocial,
      loadClan,
      loadCatalog,
    ],
  );

  const recheckSuspension = useCallback(async () => {
    if (!token) {
      return;
    }
    await Promise.allSettled([
      loadModerationActions({ force: true }),
      loadModerationAppeals({ force: true }),
    ]);
    try {
      const current = sessionRef.current;
      if (!current) {
        return;
      }
      await api.auth.me(current.accessToken, true);
      setSuspended(false);
      const after = sessionRef.current;
      if (after && after.accessToken !== current.accessToken) {
        // O refresh já trocou os tokens; o efeito de token recarrega os dados.
        return;
      }
      await refreshCore({ force: true });
    } catch {
      // A conta continua suspensa ou a rede falhou; a tela permanece.
    }
  }, [token, refreshCore, loadModerationActions, loadModerationAppeals]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        // `loadSession` já faz o refresh single-flight quando o access token
        // está perto de expirar. Só revogação explícita do refresh apaga a
        // sessão; rede/5xx/429 e `refresh_retry_required` a mantêm.
        const stored = await loadSession();
        if (stored && active) {
          sessionRef.current = stored;
          setSessionState(stored);
          setSuspended(stored.userStatus === 'suspended');
        }
      } finally {
        if (active) {
          setReady(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    loadAccessibility().then((preferences) => {
      if (active) {
        setAccessibilityState(preferences);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const setAccessibility = useCallback(async (preferences: AccessibilityPreferences) => {
    setAccessibilityState(preferences);
    await saveAccessibility(preferences);
  }, []);

  // Preferência do aparelho: só o tema claro/escuro do app; id antigo vira base.
  useEffect(() => {
    let active = true;
    ensureThemeLocal()
      .then(() => {
        if (!active) {
          return;
        }
        const stored = themeLocalRef.current.themeId;
        if (stored) {
          setThemeId(
            stored === 'escuro' || (stored !== 'claro' && themeById(stored).dark)
              ? 'escuro'
              : 'claro',
          );
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [ensureThemeLocal]);

  /**
   * Tema do app: apenas claro/escuro, salvo no aparelho. Não vai para o servidor
   * porque `theme_id` é o card do perfil; um id decorativo antigo cai na base
   * clara/escura correspondente sem tocar no card.
   */
  const setTheme = useCallback((next: ThemeId) => {
    const appTheme: ThemeId =
      next === 'escuro' || (next !== 'claro' && themeById(next).dark) ? 'escuro' : 'claro';
    setThemeId(appTheme);
    themeLocalRef.current = { ...themeLocalRef.current, ready: true, themeId: appTheme };
    // A gravação é best-effort: tema em memória vale mesmo sem SecureStore.
    void saveThemeId(appTheme);
  }, []);

  /** Compatibilidade com as telas atuais: claro/escuro mapeiam para os ids. */
  const setDark = useCallback(
    (value: boolean) => {
      setTheme(value ? 'escuro' : 'claro');
    },
    [setTheme],
  );

  /**
   * Troca de card: envia a intenção ao servidor e só aplica o `theme_id`
   * confirmado na resposta. Em `theme_locked`/erro mantém o card anterior
   * (nunca há aplicação otimista), remove da posse o card recusado e relê o
   * perfil para alinhar a posse inteira ao servidor.
   */
  const selectCardTheme = useCallback(
    async (nextThemeId: CardThemeId): Promise<CardThemeSelectionResult> => {
      if (!token) {
        const offline = cardThemeErrorState('network_unavailable');
        return { ok: false, code: offline.kind, message: offline.message };
      }
      const epoch = cardEpochRef.current;
      const seq = cardEditRef.current + 1;
      cardEditRef.current = seq;
      const currentCard = cardThemeIdRef.current;
      const currentOwned = ownedThemeIdsRef.current;
      let outcome:
        | { ok: true; themeId: string | null }
        | { ok: false; code: string | null; status: number | null };
      try {
        const response = await api.profile.updateTheme(token, nextThemeId);
        outcome = { ok: true, themeId: response?.theme_id ?? null };
      } catch (error) {
        outcome = {
          ok: false,
          code: error instanceof ApiError ? error.code : null,
          status: error instanceof ApiError ? error.status : null,
        };
      }
      if (epoch !== cardEpochRef.current || seq !== cardEditRef.current) {
        // Conta mudou ou há uma troca mais nova em voo: esta resposta não manda.
        if (outcome.ok) {
          return {
            ok: true,
            cardThemeId: resolveAppliedCardTheme({ themeId: outcome.themeId }),
          };
        }
        const stale = cardThemeErrorState(outcome);
        return { ok: false, code: stale.kind, message: stale.message };
      }
      const decision = decideCardThemeSelection({
        currentCardThemeId: currentCard,
        requestedCardThemeId: nextThemeId,
        ownedThemeIds: currentOwned,
        outcome,
      });
      if (decision.kind === 'applied') {
        cardThemeIdRef.current = decision.cardThemeId;
        setCardThemeId(decision.cardThemeId);
        setProfile((current) =>
          current ? { ...current, theme_id: decision.serverThemeId } : current,
        );
        return { ok: true, cardThemeId: decision.cardThemeId };
      }
      ownedThemeIdsRef.current = decision.ownedThemeIds;
      setOwnedThemeIds(decision.ownedThemeIds);
      if (decision.refreshProfile) {
        void loadProfile({ force: true }).catch(() => undefined);
      }
      return { ok: false, code: decision.error.kind, message: decision.error.message };
    },
    [token, loadProfile],
  );

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  // O cliente confere o token atual antes de renovar. Um 401 de um token já
  // rotacionado apenas repete a chamada com o token novo; sem isso, cada
  // requisição em voo dispara outra rotação e revoga a sessão em cascata.
  useLayoutEffect(() => {
    if (!token) {
      setCurrentTokenProvider(null);
      return;
    }
    setCurrentTokenProvider(() => sessionRef.current?.accessToken ?? null);
    return () => setCurrentTokenProvider(null);
  }, [token]);

  // Layout effect: o handler de refresh precisa existir antes de qualquer
  // efeito passivo que dispare chamadas autenticadas (ex.: `/me/visual`).
  useLayoutEffect(() => {
    if (!token) {
      setRefreshHandler(null);
      return;
    }
    setRefreshHandler(async (): Promise<RefreshResult> => {
      const current = sessionRef.current;
      if (!current) {
        return { ok: false, reason: 'expired' };
      }
      try {
        const refreshed = await refreshStoredSession(current);
        // Uma sessão nova pode ter assumido durante o refresh; nesse caso ela
        // manda, e não sobrescrevemos com um resultado antigo.
        const latest = sessionRef.current;
        if (latest && latest.refreshToken !== current.refreshToken) {
          return { ok: true, token: latest.accessToken };
        }
        sessionRef.current = refreshed;
        setSessionState(refreshed);
        if (refreshed.userStatus === 'suspended') {
          setSuspended(true);
          return { ok: false, reason: 'suspended' };
        }
        setSuspended(false);
        return { ok: true, token: refreshed.accessToken };
      } catch (error) {
        const apiError = error instanceof ApiError ? error : null;
        const reason = classifyRefreshFailure(apiError?.status ?? 0, apiError?.code);
        // Uma sessão nova pode ter assumido durante o refresh: não derrube a
        // sessão atual com o resultado de um token antigo.
        if (sessionRef.current?.refreshToken !== current.refreshToken) {
          return { ok: false, reason: 'unavailable' };
        }
        if (reason === 'suspended') {
          setSuspended(true);
        }
        return { ok: false, reason };
      }
    });
    return () => setRefreshHandler(null);
  }, [token]);

  useLayoutEffect(() => {
    setSessionExpiredHandler((accessToken) => expireSession(accessToken));
    return () => setSessionExpiredHandler(null);
  }, [expireSession]);

  useEffect(() => {
    setSuspensionHandler(() => {
      setSuspended(true);
    });
    return () => setSuspensionHandler(null);
  }, []);

  useEffect(() => {
    setUpdateRequiredHandler(() => {
      setUpdateRequired(true);
    });
    return () => setUpdateRequiredHandler(null);
  }, []);

  useEffect(() => {
    if (!token) {
      stopRealtime();
      return;
    }
    startRealtime(token);
    const unsubscribe = subscribeRealtime((event) => {
      if (event.type === 'lobby.invite.created') {
        loadNotifications().catch(() => undefined);
      }
    });
    return () => {
      unsubscribe();
      stopRealtime();
    };
  }, [token, loadNotifications]);

  useEffect(() => {
    if (!token) {
      return;
    }
    if (sessionRef.current?.userStatus === 'suspended') {
      // Nao chama as rotas normais: elas respondem 401 enquanto a conta estiver suspensa.
      setSuspended(true);
      setHydratedToken(token);
      return;
    }
    // Carga inicial e sincronizacao de sessao: chamadas assincronas atualizam o estado.
    refreshCore()
      .catch(() => undefined)
      .finally(() => setHydratedToken(token));
    loadCatalog().catch(() => undefined);
    loadVisual().catch(() => undefined);
  }, [token, refreshCore, loadCatalog, loadVisual]);

  // Presença: o servidor usa `last_seen_at` (janela de 3 min). Envia logo após
  // a sessão hidratar e a cada 60 s; pausa em background e reenvia no foreground.
  // 404 do demo e falhas de rede são silenciosos.
  useEffect(() => {
    if (!token) {
      return;
    }
    const heartbeat = createPresenceHeartbeat({
      send: () => api.presence.heartbeat(token),
    });
    if (AppState.currentState === 'active') {
      heartbeat.start();
    }
    const subscription = AppState.addEventListener('change', (state) => {
      heartbeat.handleAppState(state);
    });
    return () => {
      heartbeat.stop();
      subscription.remove();
    };
  }, [token]);

  const pollQueue = useCallback(async () => {
    if (!token || !queueCacheKey) {
      return;
    }
    const revision = queueRevisionRef.current;
    try {
      // Poll não pode ser servido pelo TTL: a partida pode aparecer em 5 s.
      await cache.refresh(queueCacheKey, () => api.queue.state(token), {
        ttlMs: CACHE_TTL.queue,
        shouldApply: () => sessionRef.current?.userId === userId,
        onUpdate: cacheApply('queue', (response: QueueStateResponse) => {
          if (isStaleRevision(revision, queueRevisionRef.current)) {
            return;
          }
          commitQueueSnapshot(reconcileEntries(response, Date.now()), true);
        }),
      });
      noteCacheRead('queue', { storedAt: Date.now(), stale: false });
      setQueueReconnecting(false);
    } catch (cause) {
      markCacheFailure('queue');
      setQueueReconnecting(true);
      throw cause;
    }
  }, [
    token,
    userId,
    queueCacheKey,
    commitQueueSnapshot,
    noteCacheRead,
    markCacheFailure,
    cacheApply,
  ]);

  // Um único poller global: ativo enquanto houver entradas `waiting`; pausa em
  // segundo plano e faz poll imediato ao voltar. Para quando a fila zera ou
  // quando uma entrada encontra partida.
  useQueueWatcher(pollQueue, !!token && queue.length > 0);

  useEffect(() => {
    if (!token || queue.length > 0) {
      return;
    }
    // Sem entradas ativas o watcher fica desligado; o foreground ainda
    // reconcilia para descobrir partida encontrada/estado externo.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        loadQueue().catch(() => undefined);
      }
    });
    return () => subscription.remove();
  }, [token, queue.length, loadQueue]);

  // Refresh oportunista no foreground: uma única tentativa, serializada pelo
  // mesmo single-flight de `session.ts` (nunca dois POSTs para o mesmo token).
  // Só roda quando o access token está perto de expirar; token válido não gira.
  useEffect(() => {
    if (!token) {
      return;
    }
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        return;
      }
      const current = sessionRef.current;
      if (!current) {
        return;
      }
      const expiresAt = Date.parse(current.accessExpiresAt);
      if (Number.isFinite(expiresAt) && expiresAt > Date.now() + 60_000) {
        return;
      }
      refreshSession(current)
        .then((refreshed) => {
          if (sessionRef.current?.refreshToken !== current.refreshToken) {
            return;
          }
          sessionRef.current = refreshed;
          setSessionState(refreshed);
          setSuspended(refreshed.userStatus === 'suspended');
        })
        .catch((error) => {
          if (sessionRef.current?.refreshToken !== current.refreshToken) {
            return;
          }
          const apiError = error instanceof ApiError ? error : null;
          const reason = classifyRefreshFailure(apiError?.status ?? 0, apiError?.code);
          if (reason === 'suspended') {
            setSuspended(true);
          } else if (reason === 'expired') {
            expireSession(current.accessToken);
          }
          // `unavailable` e `retry` mantêm a sessão; a próxima chamada tenta
          // de novo e a tela mostra erro de conexão.
        });
    });
    return () => subscription.remove();
  }, [token, expireSession]);

  const formatForName = useCallback(
    (name: string) => {
      const target = name.toLowerCase();
      for (const sport of catalog) {
        for (const format of sport.formats) {
          if (format.name.toLowerCase() === target) {
            return format.id;
          }
          if (
            target.includes(format.name.toLowerCase()) ||
            format.name.toLowerCase().includes(target)
          ) {
            return format.id;
          }
        }
      }
      return null;
    },
    [catalog],
  );

  const primaryFormatId = useMemo(() => {
    // O esporte principal é o `main_format_id` efetivo do servidor (que já
    // inclui o fallback para o primeiro formato); sem ele, usa o primeiro
    // formato do jogador.
    if (profile?.sports.length) {
      const mainId = profile.main_format_id ?? null;
      if (mainId && profile.sports.some((sport) => sport.format_id === mainId)) {
        return mainId;
      }
      return profile.sports[0].format_id;
    }
    for (const sport of catalog) {
      if (sport.formats.length) {
        return sport.formats[0].id;
      }
    }
    return null;
  }, [profile, catalog]);

  const hydrated = !token || hydratedToken === token;

  // Nível: primeiro aplicado da sessão semeia; só uma leitura posterior, maior,
  // vira evento. Cache antigo, mesmo nível e correção para baixo não celebram.
  useEffect(() => {
    if (!userId || !progress) {
      return;
    }
    const state = progressSignalRef.current;
    if (state.userId !== userId) {
      progressSignalRef.current = { userId, level: progress.level };
      return;
    }
    const signal = levelUpSignal(state.level, progress.level);
    if (signal) {
      signalSeq.current += 1;
      const id = signalSeq.current;
      setLevelUp((current) =>
        current
          ? { id, from: Math.min(current.from, signal.from), to: signal.to }
          : { id, ...signal },
      );
      progressSignalRef.current = { userId, level: progress.level };
      return;
    }
    if (progress.level !== state.level) {
      // Correção para baixo (ou leitura real depois de cache) atualiza a
      // memória sem celebrar; sem isso, 0 → N viraria uma festa falsa.
      progressSignalRef.current = { userId, level: progress.level };
    }
  }, [progress, userId]);

  // Missão: semeia na primeira lista real da sessão; depois só transição
  // `false → true` (reset semanal devolve false e libera a próxima).
  useEffect(() => {
    if (!userId || missions.length === 0) {
      return;
    }
    const state = missionSignalRef.current;
    if (state.userId !== userId) {
      missionSignalRef.current = { userId, seen: seedMissionCodes(missions) };
      return;
    }
    const result = missionSignals(state.seen, missions);
    missionSignalRef.current = { userId, seen: result.seen };
    // 2–3 missões concluindo juntas entram na fila na ordem do servidor e a
    // área de missões da tela visível anima uma por vez.
    const events = result.events.map((signal) => {
      signalSeq.current += 1;
      return { id: signalSeq.current, code: signal.code, xp: signal.xp };
    });
    setMissionQueue((current) => {
      const valid = pruneMissionEvents(current, missions);
      const base = valid.length === current.length ? current : valid;
      return events.length === 0 ? base : [...base, ...events];
    });
  }, [missions, userId]);

  const missionDone = missionQueue[0] ?? null;
  const value = useMemo<AppValue>(
    () => ({
      ready,
      hydrated,
      session,
      themeId,
      setTheme,
      cardThemeId,
      ownedThemeIds,
      selectCardTheme,
      dark,
      setDark,
      auth,
      setAuth,
      onboarding,
      setOnboarding,
      catalog,
      profile,
      avatar,
      wallet,
      lobbyKeysBalance,
      refreshLobbyKeys,
      applyConfirmedLobbyKeys,
      progress,
      track,
      badges,
      missions,
      levelUp,
      missionDone,
      missionQueue,
      dismissLevelUp,
      ackMissionDone,
      ratingCeremony,
      dismissRatingCeremony,
      ticketEvents,
      startTicketEvent,
      dismissTicketEvent,
      keyEvents,
      startKeyEvent,
      dismissKeyEvent,
      rankingScene,
      showRankingPositionScene,
      dismissRankingScene,
      matches,
      queue,
      matchedEntry,
      queueReconnecting: queueReconnecting && queue.length > 0,
      queueNotice,
      ratings,
      pass,
      passPlans,
      billingCatalog,
      billingLegacy,
      seasonPass,
      seasonPassUnavailable,
      privacy,
      venues,
      friends,
      friendRequestsIncoming,
      friendRequestsOutgoing,
      blocks,
      socialFailures,
      invites,
      clan,
      clanMembers,
      clanMessages,
      stats,
      network,
      bookings,
      notifications,
      unreadNotifications,
      suspended,
      updateRequired,
      moderationActions,
      moderationAppeals,
      email,
      emailReady,
      accessibility,
      visual,
      visualCatalog,
      setAccessibility,
      setSession,
      signOut,
      setProfile,
      applyProfile,
      setAvatar,
      setPass,
      setClan,
      setMatches,
      setQueue,
      loadCatalog,
      loadProfile,
      loadAvatar,
      loadWallet,
      loadSeason,
      loadMatches,
      loadQueue,
      replaceQueue,
      cancelQueue,
      clearQueueNotice,
      loadPass,
      loadBillingCatalog,
      loadSeasonPass,
      loadSocial,
      loadClan,
      loadClanMessages,
      loadStats,
      loadVenues,
      loadBookings,
      loadNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      loadModerationActions,
      loadModerationAppeals,
      loadEmail,
      saveEmail,
      loadVisual,
      saveVisual,
      recheckSuspension,
      loadRating,
      refreshCore,
      cacheFailed,
      cacheUpdatedAt,
      formatForName,
      primaryFormatId,
    }),
    [
      ready,
      hydrated,
      session,
      themeId,
      cardThemeId,
      ownedThemeIds,
      selectCardTheme,
      setTheme,
      dark,
      setDark,
      auth,
      setAuth,
      onboarding,
      setOnboarding,
      catalog,
      profile,
      avatar,
      wallet,
      lobbyKeysBalance,
      refreshLobbyKeys,
      applyConfirmedLobbyKeys,
      progress,
      track,
      badges,
      missions,
      levelUp,
      missionDone,
      missionQueue,
      dismissLevelUp,
      ackMissionDone,
      ratingCeremony,
      dismissRatingCeremony,
      ticketEvents,
      startTicketEvent,
      dismissTicketEvent,
      keyEvents,
      startKeyEvent,
      dismissKeyEvent,
      rankingScene,
      showRankingPositionScene,
      dismissRankingScene,
      matches,
      queue,
      matchedEntry,
      queueReconnecting,
      queueNotice,
      ratings,
      pass,
      passPlans,
      billingCatalog,
      billingLegacy,
      seasonPass,
      seasonPassUnavailable,
      privacy,
      venues,
      friends,
      friendRequestsIncoming,
      friendRequestsOutgoing,
      blocks,
      socialFailures,
      invites,
      clan,
      clanMembers,
      clanMessages,
      stats,
      network,
      bookings,
      notifications,
      unreadNotifications,
      suspended,
      updateRequired,
      moderationActions,
      moderationAppeals,
      email,
      emailReady,
      accessibility,
      visual,
      visualCatalog,
      setAccessibility,
      setSession,
      signOut,
      setAvatar,
      applyProfile,
      setQueue,
      loadCatalog,
      loadProfile,
      loadAvatar,
      loadWallet,
      loadSeason,
      loadMatches,
      loadQueue,
      replaceQueue,
      cancelQueue,
      clearQueueNotice,
      loadPass,
      loadBillingCatalog,
      loadSeasonPass,
      loadSocial,
      loadClan,
      loadClanMessages,
      loadStats,
      loadVenues,
      loadBookings,
      loadNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      loadModerationActions,
      loadModerationAppeals,
      loadEmail,
      saveEmail,
      loadVisual,
      saveVisual,
      recheckSuspension,
      loadRating,
      refreshCore,
      cacheFailed,
      cacheUpdatedAt,
      formatForName,
      primaryFormatId,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppValue {
  const value = useContext(AppContext);
  if (!value) {
    throw new Error('useApp fora do provider');
  }
  return value;
}
