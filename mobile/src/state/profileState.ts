/**
 * Regras puras do perfil: tag canônica, clã, visibilidade do perfil público e
 * destinos do toque no avatar.
 *
 * A autorização continua no servidor. Aqui só traduzimos o que o contrato já
 * devolve (`profile.tag`, `clan`, `relation`) para texto e ações da tela.
 */

import type { Badge, MyRating, Profile, PublicPlayer, VisualIdentity } from '../api/types';
import { resolveCardThemeId } from '../ui/themes.ts';

/**
 * Nome do esporte + formato para acompanhar o elo, sem repetir o nome do
 * esporte quando o formato já o contém ("Futevôlei" + "Futevôlei 2x2" vira
 * "Futevôlei 2x2"; "Futevôlei" + "2x2" vira "Futevôlei 2x2").
 */
export function formatSportLabel(
  sportName: string | null | undefined,
  formatName: string | null | undefined,
): string | null {
  const sport = (sportName ?? '').trim();
  const format = (formatName ?? '').trim();
  if (!sport && !format) {
    return null;
  }
  if (!sport) {
    return format;
  }
  if (!format) {
    return sport;
  }
  const sportLower = sport.toLowerCase();
  const formatLower = format.toLowerCase();
  if (formatLower === sportLower) {
    return format;
  }
  if (formatLower.includes(sportLower)) {
    return format;
  }
  if (sportLower.includes(formatLower)) {
    return sport;
  }
  return `${sport} ${format}`;
}

/**
 * Esporte + formato do elo principal a partir do perfil do servidor. Usa os
 * rótulos efetivos de `main_*`; sem eles, procura o formato principal em
 * `profile.sports` (ou o primeiro formato do jogador).
 */
export function profileMainSportLabel(
  profile:
    | Pick<Profile, 'main_format_id' | 'main_sport_name' | 'main_format_name' | 'sports'>
    | null
    | undefined,
  fallbackFormatId?: string | null,
): string | null {
  if (!profile) {
    return null;
  }
  const fromMain = formatSportLabel(profile.main_sport_name, profile.main_format_name);
  if (fromMain) {
    return fromMain;
  }
  const targetId = profile.main_format_id ?? fallbackFormatId ?? null;
  const sports = profile.sports ?? [];
  const match =
    (targetId ? sports.find((sport) => sport.format_id === targetId) : undefined) ?? sports[0];
  return match ? formatSportLabel(match.sport_name, match.format_name) : null;
}

export type PublicProfileStatus =
  'self' | 'friend' | 'incoming_request' | 'outgoing_request' | 'public';

/** Remove `#`, espaços e caixa; a tag do servidor já vem no formato canônico. */
export function normalizeProfileTag(tag: string | null | undefined): string {
  return (tag ?? '').replace(/#/g, '').replace(/\s+/g, '').trim().toUpperCase();
}

/**
 * Tag canônica de exibição: tag hexadecimal longa (demo atrás da migração)
 * vira os 4 primeiros caracteres. Tags de clã não hexadecimais passam inteiras.
 */
export function canonicalTagValue(tag: string | null | undefined): string {
  const bare = normalizeProfileTag(tag);
  return /^[0-9A-F]{5,}$/.test(bare) ? bare.slice(0, 4) : bare;
}

/** Tag pronta para exibição, sem duplicar `#`; ausência vira travessão. */
export function profileTagLabel(tag: string | null | undefined): string {
  const bare = canonicalTagValue(tag);
  return bare ? `#${bare}` : '—';
}

/** O cartão já imprime `#`; recebe apenas os caracteres da tag. */
export function profileTagForCard(tag: string | null | undefined): string {
  return canonicalTagValue(tag) || '—';
}

/**
 * Nome do clã no primeiro frame. Sem clã só é "Sem clã" depois que a carga
 * terminou; antes disso mostramos travessão para não afirmar algo falso.
 */
export function profileClanName(name: string | null | undefined, loaded: boolean): string {
  const clean = (name ?? '').trim();
  if (clean) {
    return clean;
  }
  return loaded ? 'Sem clã' : '—';
}

/** Estado do perfil público derivado do próprio usuário e da relação do servidor. */
export function publicProfileStatus(
  isSelf: boolean,
  relation: string | null | undefined,
): PublicProfileStatus {
  if (isSelf) {
    return 'self';
  }
  switch (relation) {
    case 'friend':
      return 'friend';
    case 'incoming_request':
      return 'incoming_request';
    case 'outgoing_request':
      return 'outgoing_request';
    default:
      return 'public';
  }
}

/** Só o perfil de outra pessoa sem vínculo oferece "Adicionar amigo". */
export function canRequestFriendship(
  isSelf: boolean,
  relation: string | null | undefined,
): boolean {
  return !isSelf && (relation ?? 'none') === 'none';
}

export function publicProfileStatusLabel(status: PublicProfileStatus): string {
  switch (status) {
    case 'self':
      return 'VOCÊ';
    case 'friend':
      return 'AMIGO';
    case 'incoming_request':
      return 'PEDIDO RECEBIDO';
    case 'outgoing_request':
      return 'PEDIDO ENVIADO';
    default:
      return 'PERFIL PÚBLICO';
  }
}

/** Pré-preenchimento da busca de amigos, sem inventar nome nem tag. */
export function friendSearchPrefill(
  name: string | null | undefined,
  tag: string | null | undefined,
): { name: string; tag: string } {
  return { name: (name ?? '').trim(), tag: normalizeProfileTag(tag) };
}

export type AvatarTarget = 'profile-edit' | 'profile-other' | null;

/**
 * Toque no avatar do próprio perfil: abre a edição. A foto é editada ali pelo
 * `AvatarSheet`; não existe mais destino de seleção de ícone.
 */
export function avatarTargetFor(screen: 'me' | 'edit' | 'other'): AvatarTarget {
  if (screen === 'me') {
    return 'profile-edit';
  }
  return null;
}

export type PublicCardFields = {
  tier: string | null;
  level: number | null;
  qualifier: string | null;
  seasonLabel: string | null;
  divisionProgress: number | null;
  record: number | null;
  winstreak: number | null;
  badges: string[];
  visual: Partial<VisualIdentity> | null;
  themeId: string | null;
  /** Posição global, quando o contrato público passar a expor; ausente = null. */
  position: number | null;
  /** Esporte + formato do elo público, quando o servidor expor; ausente = null. */
  sportLabel: string | null;
  /** Bloco de elo do formato principal (mesmo contrato de `GET /ratings/me`). */
  op: number | null;
  elo: string | null;
  subdivision: number | null;
  inPlacement: boolean | null;
  placementMatchesPlayed: number | null;
  inLegend: boolean | null;
};

const EMPTY_PUBLIC_CARD: PublicCardFields = {
  tier: null,
  level: null,
  qualifier: null,
  seasonLabel: null,
  divisionProgress: null,
  record: null,
  winstreak: null,
  badges: [],
  visual: null,
  themeId: null,
  position: null,
  sportLabel: null,
  op: null,
  elo: null,
  subdivision: null,
  inPlacement: null,
  placementMatchesPlayed: null,
  inLegend: null,
};

/**
 * Traduz o snapshot público para os campos do `ProfileCard`. Ausência continua
 * ausência: nada aqui preenche tier, nível, recorde ou badge por conta própria.
 */
export function publicCardFields(player: PublicPlayer | null | undefined): PublicCardFields {
  const card = player?.card;
  if (!card) {
    return { ...EMPTY_PUBLIC_CARD, badges: [] };
  }
  return {
    tier: card.tier ?? null,
    level: card.level ?? null,
    qualifier: card.qualifier ?? null,
    seasonLabel: card.season_label ?? null,
    divisionProgress: card.progress ?? null,
    record: card.record ?? null,
    winstreak: card.win_streak ?? null,
    badges: (card.badges ?? []).slice(0, 3).map((badge) => badge.name),
    visual: card.visual ?? null,
    themeId: card.theme_id == null ? null : resolveCardThemeId(card.theme_id),
    position:
      card.position != null && Number.isFinite(card.position) ? Math.trunc(card.position) : null,
    sportLabel: formatSportLabel(card.sport_name, card.format_name),
    op: card.op != null && Number.isFinite(card.op) ? Math.trunc(card.op) : null,
    elo: card.elo ?? null,
    subdivision:
      card.subdivision != null && Number.isFinite(card.subdivision)
        ? Math.trunc(card.subdivision)
        : null,
    inPlacement: card.in_placement ?? null,
    placementMatchesPlayed:
      card.placement_matches_played != null && Number.isFinite(card.placement_matches_played)
        ? Math.trunc(card.placement_matches_played)
        : null,
    inLegend: card.in_legend ?? null,
  };
}

/** Insígnias dos quadros do cartão: só as equipadas, na ordem dos slots. */
export function equippedBadges(badges: Badge[] | null | undefined): Badge[] {
  return (badges ?? [])
    .filter((badge) => badge.equipped_slot != null)
    .sort((first, second) => (first.equipped_slot ?? 0) - (second.equipped_slot ?? 0))
    .slice(0, 3);
}

/** Nomes das insígnias equipadas, para os três quadros do cartão. */
export function equippedBadgeNames(badges: Badge[] | null | undefined): string[] {
  return equippedBadges(badges).map((badge) => badge.name);
}

/**
 * Bio do próprio perfil (ou pública): só texto preenchido, sem espaços nas
 * pontas. Ausente/vazia não vira placeholder nem card vazio.
 */
export function profileBioText(
  profile: Pick<Profile, 'bio'> | { bio?: string | null } | null | undefined,
): string {
  return profile?.bio?.trim() ?? '';
}

/**
 * Rating confirmado do formato principal. Ignora entrada guardada sob outra
 * chave/formato (cache antigo ou resposta trocada): o `format_id` do próprio
 * rating precisa bater com o formato pedido, senão o perfil fica sem elo em
 * vez de exibir o emblema de outro formato.
 */
export function ratingForFormat(
  ratings: Record<string, MyRating> | null | undefined,
  formatId: string | null | undefined,
): MyRating | undefined {
  if (!formatId) {
    return undefined;
  }
  const rating = ratings?.[formatId];
  if (!rating) {
    return undefined;
  }
  if (rating.format_id && rating.format_id !== formatId) {
    return undefined;
  }
  return rating;
}
