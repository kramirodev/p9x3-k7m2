"""Snapshot público do cartão de perfil.

O perfil de outro jogador precisa renderizar exatamente o mesmo ``ProfileCard``
do dono: tema, identidade visual, tier/nível, divisão, temporada, recorde e
sequência de vitórias. Este módulo lê as fontes já existentes (perfil, esporte
principal, visual, temporada, rating e estatística) sem criar escrita em rota
de leitura e sem expor MMR bruto, e-mail, telefone, CPF ou localização.

O elo público (OP/degrau/subdivisão/colocação) e a posição no ranking global
seguem o mesmo contrato do perfil próprio (``GET /ratings/me`` e
``GET /rankings`` sem filtros, cujo ``me.position`` é a posição global).
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.identity.clock import utcnow
from app.modules.op.models import PlayerSeasonOp
from app.modules.op.service import OpService
from app.modules.profile.models import Sport, SportFormat
from app.modules.profile.service import normalize_profile_theme_id, resolve_main_format_id
from app.modules.ratings.engine import DEFAULT_RATING, division_progress
from app.modules.ratings.service import RatingService
from app.modules.season.models import Badge, PlayerBadge, Season, WinStreak
from app.modules.season.service import (
    effective_streak,
    get_progress,
    level_for,
    level_thresholds,
    quarter_bounds,
    rules_for,
    tier_for,
)
from app.modules.stats.service import player_totals
from app.modules.visual.service import get_identity

MAX_CARD_BADGES = 3

# Rótulos que o cartão do dono exibe (mobile: divisionLabel(division).toUpperCase()).
DIVISION_LABELS: dict[str, str] = {
    "INICIADO": "INICIADO",
    "COMPETIDOR": "COMPETIDOR",
    "CAMPEAO": "CAMPEÃO",
    "COROADO": "COROADO",
    "LENDA": "LENDA",
    "PROVISIONAL": "PROVISÓRIO",
}


@dataclass(frozen=True)
class CardVisual:
    icon_key: str | None
    frame_key: str | None
    accent_key: str | None
    entry_key: str | None
    emote_key: str | None
    badge_key: str | None
    catalog_version: int


@dataclass(frozen=True)
class CardBadge:
    code: str
    name: str
    kind: str


@dataclass(frozen=True)
class PublicPrimaryFormat:
    """Esporte e formato efetivos do elo exibido (mesmos nomes de ``/me/profile``)."""

    format_id: uuid.UUID
    sport_slug: str
    sport_name: str
    format_name: str


@dataclass(frozen=True)
class PublicElo:
    """Bloco de elo público; mesmos nomes de ``GET /ratings/me``, sem MMR/RD."""

    format_id: uuid.UUID
    division: str
    provisional: bool
    progress: float | None
    op: int
    elo: str | None
    subdivision: int | None
    in_placement: bool
    placement_matches_played: int
    in_legend: bool


@dataclass(frozen=True)
class PublicCard:
    theme_id: str | None
    visual: CardVisual
    tier: str | None
    level: int | None
    qualifier: str | None
    season_label: str
    record: int
    win_streak: int
    badges: list[CardBadge]
    # Bloco de elo do card (espelho de ``PublicElo``/``GET /ratings/me``).
    op: int | None
    elo: str | None
    subdivision: int | None
    in_placement: bool | None
    placement_matches_played: int | None
    in_legend: bool | None
    progress: float | None
    # Posição no ranking global (mesmo ``me.position`` de ``GET /rankings``).
    position: int | None
    # Esporte + formato do elo principal, para o rótulo "ELO · ESPORTE FORMATO".
    sport_name: str | None
    format_name: str | None


@dataclass(frozen=True)
class PublicProfile:
    """Leitura pública coerente do jogador (card + formato principal + elo + posição)."""

    card: PublicCard
    primary_format: PublicPrimaryFormat | None
    elo: PublicElo | None
    position: int | None


def _equipped_badges(session: Session, user_id: uuid.UUID) -> list[CardBadge]:
    rows = session.execute(
        select(PlayerBadge, Badge)
        .join(Badge, Badge.id == PlayerBadge.badge_id)
        .where(
            PlayerBadge.user_id == user_id,
            PlayerBadge.equipped_slot.is_not(None),
        )
        .order_by(PlayerBadge.equipped_slot.asc())
        .limit(MAX_CARD_BADGES)
    ).all()
    return [CardBadge(code=badge.code, name=badge.name, kind=badge.kind) for _row, badge in rows]


def _primary_format(
    session: Session,
    format_id: uuid.UUID,
) -> PublicPrimaryFormat | None:
    row = session.execute(
        select(SportFormat, Sport)
        .join(Sport, Sport.id == SportFormat.sport_id)
        .where(SportFormat.id == format_id, SportFormat.active.is_(True))
    ).first()
    if row is None:
        return None
    sport_format, sport = row
    return PublicPrimaryFormat(
        format_id=format_id,
        sport_slug=sport.slug,
        sport_name=sport.name,
        format_name=sport_format.name,
    )


def _public_elo(
    session: Session,
    service: RatingService,
    user_id: uuid.UUID,
    format_id: uuid.UUID,
    season: Season | None,
) -> tuple[PublicElo, str | None, float | None]:
    """Elo público do formato principal, espelhando ``GET /ratings/me``."""

    account = service.account_for(user_id, format_id)
    placed = service.placement_matches(user_id, season.id) if season is not None else 0
    if account is None:
        progress_data = division_progress(DEFAULT_RATING, 0)
    else:
        effective_matches = placed if season is not None else account.matches_played
        progress_data = division_progress(account.rating, effective_matches)

    division = str(progress_data["division"])
    qualifier = DIVISION_LABELS.get(division, division)
    progress = float(progress_data["progress"]) if progress_data["progress"] is not None else None
    state = (
        session.get(PlayerSeasonOp, (user_id, format_id, season.id)) if season is not None else None
    )
    placed_at = state.placed_at if state is not None else None
    snapshot = PublicElo(
        format_id=format_id,
        division=division,
        provisional=bool(progress_data["provisional"]),
        progress=progress,
        op=state.op if state is not None else 0,
        elo=state.elo if state is not None else None,
        subdivision=state.subdivision if state is not None else None,
        in_placement=placed_at is None,
        placement_matches_played=state.placement_matches if state is not None else 0,
        in_legend=bool(state.lenda) if state is not None else False,
    )
    return snapshot, qualifier, progress


def build_public_profile(
    session: Session,
    user_id: uuid.UUID,
    *,
    theme_id: str | None,
    now: datetime | None = None,
) -> PublicProfile:
    """Monta o perfil público a partir de uma leitura por bloco (sem N+1)."""

    moment = now or utcnow()
    service = RatingService(session)
    season = service.current_season(moment)

    primary_format: PublicPrimaryFormat | None = None
    elo: PublicElo | None = None
    qualifier: str | None = None
    progress: float | None = None
    format_id = resolve_main_format_id(session, user_id)
    if format_id is not None:
        primary_format = _primary_format(session, format_id)
        if primary_format is not None:
            elo, qualifier, progress = _public_elo(
                session,
                service,
                user_id,
                format_id,
                season,
            )

    position: int | None = None
    if season is not None:
        position = OpService(session).global_position_for(user_id, season=season)

    tier: str | None = None
    level: int | None = None
    if season is not None:
        season_progress = get_progress(session, user_id, season)
        rules = rules_for(session, season)
        thresholds = level_thresholds(rules)
        level = level_for(
            season_progress.xp_total if season_progress is not None else 0,
            thresholds=thresholds,
        )
        tier = tier_for(level, rules=rules)

    identity = get_identity(session, user_id)
    streak = session.get(WinStreak, user_id)
    quarter, _starts, _ends = quarter_bounds(moment)

    # Sem formato principal/elo resolvido (ex.: conta recém-criada), o card
    # público segue o mesmo estado do próprio perfil: colocado (PROVISÓRIO /
    # EM COLOCAÇÃO), sem inventar partidas jogadas. Com elo resolvido, os
    # campos continuam vindo de ``_public_elo`` sem alteração.
    card_qualifier = DIVISION_LABELS["PROVISIONAL"] if elo is None else qualifier
    card_in_placement: bool | None = True if elo is None else elo.in_placement
    card_placement_matches: int | None = None if elo is None else elo.placement_matches_played

    card = PublicCard(
        theme_id=normalize_profile_theme_id(theme_id),
        visual=CardVisual(
            icon_key=identity.icon_key,
            frame_key=identity.frame_key,
            accent_key=identity.accent_key,
            entry_key=identity.entry_key,
            emote_key=identity.emote_key,
            badge_key=identity.badge_key,
            catalog_version=identity.catalog_version,
        ),
        tier=tier,
        level=level,
        qualifier=card_qualifier,
        season_label=f"T{quarter} {moment.year}",
        record=player_totals(session, user_id).matches,
        win_streak=effective_streak(streak, moment) if streak is not None else 0,
        badges=_equipped_badges(session, user_id),
        op=elo.op if elo is not None else None,
        elo=elo.elo if elo is not None else None,
        subdivision=elo.subdivision if elo is not None else None,
        in_placement=card_in_placement,
        placement_matches_played=card_placement_matches,
        in_legend=elo.in_legend if elo is not None else None,
        progress=progress,
        position=position,
        sport_name=primary_format.sport_name if primary_format is not None else None,
        format_name=primary_format.format_name if primary_format is not None else None,
    )
    return PublicProfile(
        card=card,
        primary_format=primary_format,
        elo=elo,
        position=position,
    )


def build_public_card(
    session: Session,
    user_id: uuid.UUID,
    *,
    theme_id: str | None,
    now: datetime | None = None,
) -> PublicCard:
    """Compatibilidade: apenas o cartão do snapshot público."""

    return build_public_profile(session, user_id, theme_id=theme_id, now=now).card


__all__ = [
    "CardBadge",
    "CardVisual",
    "DIVISION_LABELS",
    "PublicCard",
    "PublicElo",
    "PublicPrimaryFormat",
    "PublicProfile",
    "build_public_card",
    "build_public_profile",
]
