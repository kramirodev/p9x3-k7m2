import { api } from '../api/client';
import type {
  Availability,
  ClosedLobbyDetail,
  ClosedLobbyJoinRequest,
  ClosedLobbySuggestion,
  ClosedLobbySummary,
} from '../api/types';
import { cache, CACHE_TTL, userCacheKey } from '../cache';
import {
  DEFAULT_LOBBY_FILTERS,
  forgetLobbyForUser,
  lobbyFilterParams,
  lobbyModesForFilter,
  rememberLobbyForUser,
  rememberedLobbiesForUser,
  type LobbyFilters,
} from './lobbies';

/**
 * Dados compartilhados da tela Explorar/Lobbies.
 *
 * O warm-up do tutorial (Q-171) precisa disparar exatamente os mesmos
 * carregamentos da tela, com as mesmas chaves de cache, sem montar a tela.
 * Por isso os fetchers e as chaves vivem aqui e são usados tanto por
 * `LobbiesScreen` quanto pelo warm-up.
 */
export type LobbyMode = 'AUTO' | 'APPROVAL';

export type LobbyModePage = {
  items: ClosedLobbySummary[];
  total: number;
  offset: number;
};

export type LobbyPages = Partial<Record<LobbyMode, LobbyModePage>>;

export type LobbyOverview = {
  suggestions: Record<string, ClosedLobbySuggestion>;
  mine: ClosedLobbyDetail[];
  ownerRequests: Record<string, ClosedLobbyJoinRequest[]>;
  myRequests: ClosedLobbyJoinRequest[];
};

export const LOBBY_PAGE_SIZE = 10;

export function lobbyListCacheKey(
  userId: string | null | undefined,
  filters: LobbyFilters,
  now: Date = new Date(),
  availability: Availability[] = [],
): string | null {
  const params = lobbyFilterParams(filters, now, availability);
  return userCacheKey(
    `lobbies.list.${JSON.stringify(params)}.${lobbyModesForFilter(filters.mode).join(',')}`,
    userId,
  );
}

export function lobbyOverviewCacheKey(userId: string | null | undefined): string | null {
  return userCacheKey('lobbies.overview', userId);
}

export async function fetchLobbyList(
  token: string,
  filters: LobbyFilters,
  now: Date,
  availability: Availability[],
  pageSize: number = LOBBY_PAGE_SIZE,
): Promise<LobbyPages> {
  const params = lobbyFilterParams(filters, now, availability);
  const modes = lobbyModesForFilter(filters.mode);
  const pageResults = await Promise.all(
    modes.map((mode) =>
      api.closedLobbies.list(token, {
        ...params,
        queue_join_mode: mode,
        limit: pageSize,
        offset: 0,
      }),
    ),
  );
  const nextPages: LobbyPages = {};
  modes.forEach((mode, index) => {
    const page = pageResults[index];
    nextPages[mode] = {
      items: page.items,
      total: page.total,
      offset: page.offset + page.limit,
    };
  });
  return nextPages;
}

export async function fetchLobbyOverview(token: string, userId: string): Promise<LobbyOverview> {
  const [allPage, suggestionList] = await Promise.all([
    api.closedLobbies.list(token, { limit: 50 }),
    api.matchmaking.lobbySuggestions(token, { limit: 50 }).catch(() => []),
  ]);
  const suggestionMap: Record<string, ClosedLobbySuggestion> = {};
  for (const suggestion of suggestionList) {
    suggestionMap[suggestion.id] = suggestion;
  }
  const owned = allPage.items.filter((lobby) => lobby.owner.user_id === userId);
  const pendingSuggestionIds = suggestionList
    .filter((suggestion) => suggestion.has_pending_request)
    .map((suggestion) => suggestion.id);
  const detailIds = [
    ...new Set([
      ...owned.map((lobby) => lobby.id),
      ...suggestionList.filter((s) => s.is_member).map((s) => s.id),
      ...pendingSuggestionIds,
      ...rememberedLobbiesForUser(userId),
    ]),
  ];
  const detailResults = await Promise.all(
    detailIds.map((id) => api.closedLobbies.get(token, id).catch(() => null)),
  );
  const details = detailResults.filter((detail): detail is ClosedLobbyDetail => detail !== null);
  const moment = Date.now();
  for (const detail of details) {
    const ended =
      detail.status === 'CANCELLED' || new Date(detail.scheduled_end_at).getTime() <= moment;
    if (ended) {
      forgetLobbyForUser(userId, detail.id);
    } else if (detail.viewer.is_owner || detail.viewer.is_member) {
      rememberLobbyForUser(userId, detail.id);
    }
  }
  const requestIds = new Set<string>(pendingSuggestionIds);
  for (const detail of details) {
    if (!detail.viewer.is_owner) {
      requestIds.add(detail.id);
    }
  }
  const [requestResults, ownerRequestResults] = await Promise.all([
    Promise.all(
      [...requestIds].map((id) => api.closedLobbies.joinRequests(token, id).catch(() => [])),
    ),
    Promise.all(
      details
        .filter((detail) => detail.viewer.is_owner)
        .map((detail) =>
          api.closedLobbies.joinRequests(token, detail.id, 'PENDING').catch(() => []),
        ),
    ),
  ]);
  const ownerRequestMap: Record<string, ClosedLobbyJoinRequest[]> = {};
  details
    .filter((detail) => detail.viewer.is_owner)
    .forEach((detail, index) => {
      ownerRequestMap[detail.id] = ownerRequestResults[index] ?? [];
    });
  return {
    suggestions: suggestionMap,
    mine: details.filter((detail) => detail.viewer.is_owner || detail.viewer.is_member),
    ownerRequests: ownerRequestMap,
    myRequests: requestResults.flat(),
  };
}

/**
 * Warm-up da aba Explorar (Lobbies) na primeira abertura do tutorial: enche o
 * cache da lista padrão e da visão da conta em paralelo. Não rejeita; o
 * chamador já roda dentro do teto total de `runTutorialWarmup`.
 */
export async function preloadTutorialLobbies(token: string, userId: string): Promise<void> {
  const now = new Date();
  const listKey = lobbyListCacheKey(userId, DEFAULT_LOBBY_FILTERS, now, []);
  const overviewKey = lobbyOverviewCacheKey(userId);
  await Promise.allSettled([
    listKey
      ? cache.load(listKey, () => fetchLobbyList(token, DEFAULT_LOBBY_FILTERS, now, []), {
          ttlMs: CACHE_TTL.lobbies,
        })
      : Promise.resolve(null),
    overviewKey
      ? cache.load(overviewKey, () => fetchLobbyOverview(token, userId), {
          ttlMs: CACHE_TTL.lobbies,
        })
      : Promise.resolve(null),
  ]);
}
