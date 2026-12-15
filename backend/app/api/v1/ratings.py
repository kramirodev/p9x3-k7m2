"""Endpoints de leitura do rating competitivo e ranking."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.v1.auth import get_current_session
from app.infrastructure.database.dependency import get_session
from app.modules.avatar.public import avatar_urls_for
from app.modules.identity.clock import utcnow
from app.modules.identity.sessions import AuthenticatedSession
from app.modules.op.models import ELOS
from app.modules.op.service import OpLeaderboardRow, OpService
from app.modules.profile.models import Sport, SportFormat
from app.modules.profile.service import resolve_main_format_id
from app.modules.ratings.engine import (
    DEFAULT_RATING,
    PLACEMENT_MATCHES,
    division_for,
    division_progress,
)
from app.modules.ratings.models import ALGORITHM_VERSION
from app.modules.ratings.service import RatingService

router = APIRouter(tags=["ratings"])


class MyRatingResponse(BaseModel):
    format_id: UUID
    algorithm_version: str
    division: str
    provisional: bool
    placement_matches_remaining: int
    progress: float | None
    next_division: str | None
    position: int | None
    matches_played: int
    last_rated_at: datetime | None
    # Leitura de OP (ADR 0092 §2.11): elo, subdivisão, OP e colocação.
    # ``elo``/``subdivision`` são nulos durante a colocação e em Lenda.
    op: int
    elo: str | None
    subdivision: int | None
    in_placement: bool
    placement_matches_played: int
    in_legend: bool
    placed_at: datetime | None


class RankingEntry(BaseModel):
    position: int
    user_id: UUID
    display_name: str | None
    avatar_url: str | None
    division: str
    matches_played: int
    # Leitura por OP (ADR 0092 §2.11): degrau visível e vaga de Lenda.
    op: int
    elo: str | None
    subdivision: int | None
    in_legend: bool
    # Esporte/formato sobre o qual o elo/OP é exibido (Q-86).
    format_id: UUID
    sport_slug: str
    sport_name: str
    format_name: str
    # Vitórias / partidas ranqueadas finalizadas com presença na temporada.
    winrate: float


class RankingFilters(BaseModel):
    elo: list[str]
    sport: list[str]
    format_ids: list[UUID]
    position_min: int | None
    position_max: int | None


class RankingScope(BaseModel):
    global_ranking: bool
    season_id: UUID | None
    season_code: str | None
    legacy_fallback: bool


class RankingResponse(BaseModel):
    format_id: UUID | None
    algorithm_version: str
    placement_matches: int
    total: int
    limit: int
    offset: int
    entries: list[RankingEntry]
    # Entrada do usuário autenticado no conjunto filtrado, ignorando a faixa
    # de posição e a paginação; nula quando não está colocado ou não atende
    # aos filtros.
    me: RankingEntry | None = None
    filters: RankingFilters
    scope: RankingScope


def _error(code: str, status_code: int) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"code": code})


def _format_or_404(session: Session, format_id: UUID) -> SportFormat:
    sport_format = session.get(SportFormat, format_id)
    if sport_format is None or not sport_format.active:
        raise _error("format_not_found", status.HTTP_404_NOT_FOUND)
    return sport_format


def _sport_of(session: Session, sport_format: SportFormat) -> Sport:
    sport = session.get(Sport, sport_format.sport_id)
    if sport is None:  # pragma: no cover - FK garante o esporte do formato
        raise _error("format_not_found", status.HTTP_404_NOT_FOUND)
    return sport


def _unique(values: list[str] | None) -> list[str]:
    seen: list[str] = []
    for value in values or []:
        if value not in seen:
            seen.append(value)
    return seen


def _normalized_elos(values: list[str] | None) -> list[str]:
    normalized: list[str] = []
    for value in values or []:
        token = value.strip().upper()
        if token not in ELOS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={"code": "invalid_elo"},
            )
        if token not in normalized:
            normalized.append(token)
    return normalized


def _normalized_sports(values: list[str] | None) -> list[str]:
    return _unique([value.strip().lower() for value in values or [] if value.strip()])


def _entry_from_row(row: OpLeaderboardRow, avatar: str | None) -> RankingEntry:
    return RankingEntry(
        position=row.position,
        user_id=row.user_id,
        display_name=row.display_name,
        avatar_url=avatar,
        division=row.division,
        matches_played=row.matches_played,
        op=row.op,
        elo=row.elo,
        subdivision=row.subdivision,
        in_legend=row.in_legend,
        format_id=row.format_id,
        sport_slug=row.sport_slug,
        sport_name=row.sport_name,
        format_name=row.format_name,
        winrate=row.winrate,
    )


@router.get("/ratings/me", response_model=MyRatingResponse)
def get_my_rating(
    current: Annotated[AuthenticatedSession, Depends(get_current_session)],
    session: Annotated[Session, Depends(get_session)],
    format_id: Annotated[UUID | None, Query()] = None,
) -> MyRatingResponse:
    """Divisão e progresso do usuário, sem expor MMR bruto ou Trust Factor.

    Sem ``format_id`` explícito, usa o esporte principal do perfil (a escolha
    ou o fallback determinístico). Sem formato nenhum, responde 409
    ``main_format_not_set`` e o app precisa enviar ``format_id``.
    """

    if format_id is None:
        format_id = resolve_main_format_id(session, current.user_id)
    if format_id is None:
        raise _error("main_format_not_set", status.HTTP_409_CONFLICT)
    _format_or_404(session, format_id)
    service = RatingService(session)
    moment = utcnow()
    season = service.current_season(moment)
    op_service = OpService(session)
    snapshot = op_service.read(current.user_id, format_id, now=moment)
    account = service.account_for(current.user_id, format_id)
    placed = service.placement_matches(current.user_id, season.id) if season is not None else 0
    if account is None:
        progress_data = division_progress(DEFAULT_RATING, 0)
        return MyRatingResponse(
            format_id=format_id,
            algorithm_version=ALGORITHM_VERSION,
            division=str(progress_data["division"]),
            provisional=True,
            placement_matches_remaining=int(progress_data["placement_matches_remaining"] or 0),
            progress=None,
            next_division=None,
            position=None,
            matches_played=0,
            last_rated_at=None,
            op=snapshot.op,
            elo=snapshot.elo,
            subdivision=snapshot.subdivision,
            in_placement=snapshot.in_placement,
            placement_matches_played=snapshot.placement_matches,
            in_legend=snapshot.in_legend,
            placed_at=snapshot.placed_at,
        )

    effective_matches = placed if season is not None else account.matches_played
    progress_data = division_progress(account.rating, effective_matches)
    position = op_service.position_for(current.user_id, format_id, now=moment)
    if position is None:
        position = service.position_for(
            account,
            season_id=season.id if season is not None else None,
        )
    return MyRatingResponse(
        format_id=format_id,
        algorithm_version=account.algorithm_version,
        division=str(progress_data["division"]),
        provisional=bool(progress_data["provisional"]),
        placement_matches_remaining=int(progress_data["placement_matches_remaining"] or 0),
        progress=(
            float(progress_data["progress"]) if progress_data["progress"] is not None else None
        ),
        next_division=(
            str(progress_data["next_division"])
            if progress_data["next_division"] is not None
            else None
        ),
        position=position,
        matches_played=effective_matches,
        last_rated_at=account.last_rated_at,
        op=snapshot.op,
        elo=snapshot.elo,
        subdivision=snapshot.subdivision,
        in_placement=snapshot.in_placement,
        placement_matches_played=snapshot.placement_matches,
        in_legend=snapshot.in_legend,
        placed_at=snapshot.placed_at,
    )


@router.get("/rankings", response_model=RankingResponse)
def get_ranking(
    current: Annotated[AuthenticatedSession, Depends(get_current_session)],
    session: Annotated[Session, Depends(get_session)],
    format_id: Annotated[list[UUID] | None, Query()] = None,
    elo: Annotated[list[str] | None, Query()] = None,
    sport: Annotated[list[str] | None, Query()] = None,
    position_min: Annotated[int | None, Query(ge=1)] = None,
    position_max: Annotated[int | None, Query(ge=1)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> RankingResponse:
    """Ranking global por elo/OP da temporada ativa, com filtros.

    Sem ``format_id`` a leitura é global entre esportes; qualquer combinação de
    ``elo``, ``sport`` e ``format_id`` restringe o conjunto. ``position_min`` e
    ``position_max`` se aplicam à posição recalculada dentro do conjunto
    filtrado. ``me`` é a entrada do usuário autenticado nesse conjunto,
    ignorando a faixa de posição e a paginação. Sem temporada ativa, apenas um
    ``format_id`` explícito mantém o fallback legado por MMR; a leitura global
    responde vazio.
    """
    format_ids = _unique([str(item) for item in format_id or []])
    format_uuids = [UUID(item) for item in format_ids]
    for item in format_uuids:
        _format_or_404(session, item)
    elos = _normalized_elos(elo)
    sports = _normalized_sports(sport)
    filters = RankingFilters(
        elo=elos,
        sport=sports,
        format_ids=format_uuids,
        position_min=position_min,
        position_max=position_max,
    )
    single_format_id = format_uuids[0] if len(format_uuids) == 1 else None
    moment = utcnow()
    rating_service = RatingService(session)
    season = rating_service.current_season(moment)

    if season is None:
        if single_format_id is None:
            return RankingResponse(
                format_id=None,
                algorithm_version=ALGORITHM_VERSION,
                placement_matches=PLACEMENT_MATCHES,
                total=0,
                limit=limit,
                offset=offset,
                entries=[],
                me=None,
                filters=filters,
                scope=RankingScope(
                    global_ranking=True,
                    season_id=None,
                    season_code=None,
                    legacy_fallback=False,
                ),
            )
        # Fora de temporada não existe OP; mantém a leitura legada por MMR.
        sport_format = _format_or_404(session, single_format_id)
        sport_row = _sport_of(session, sport_format)
        rows, total = rating_service.leaderboard(single_format_id, limit=limit, offset=offset)
        avatars = avatar_urls_for(session, [account.user_id for account, _, _ in rows])
        entries = [
            RankingEntry(
                position=offset + index + 1,
                user_id=account.user_id,
                display_name=display_name,
                avatar_url=avatars.get(account.user_id),
                division=division_for(account.rating, matches),
                matches_played=matches,
                op=0,
                elo=None,
                subdivision=None,
                in_legend=False,
                format_id=single_format_id,
                sport_slug=sport_row.slug,
                sport_name=sport_row.name,
                format_name=sport_format.name,
                winrate=0.0,
            )
            for index, (account, display_name, matches) in enumerate(rows)
        ]
        return RankingResponse(
            format_id=single_format_id,
            algorithm_version=ALGORITHM_VERSION,
            placement_matches=PLACEMENT_MATCHES,
            total=total,
            limit=limit,
            offset=offset,
            entries=entries,
            me=None,
            filters=filters,
            scope=RankingScope(
                global_ranking=False,
                season_id=None,
                season_code=None,
                legacy_fallback=True,
            ),
        )

    result = OpService(session).global_leaderboard(
        elos=elos,
        sport_slugs=sports,
        format_ids=format_uuids,
        position_min=position_min,
        position_max=position_max,
        limit=limit,
        offset=offset,
        me_user_id=current.user_id,
        now=moment,
    )
    user_ids = [row.user_id for row in result.entries]
    if result.me is not None:
        user_ids.append(result.me.user_id)
    avatars = avatar_urls_for(session, user_ids)
    entries = [_entry_from_row(row, avatars.get(row.user_id)) for row in result.entries]
    me = _entry_from_row(result.me, avatars.get(result.me.user_id)) if result.me else None
    return RankingResponse(
        format_id=single_format_id,
        algorithm_version=ALGORITHM_VERSION,
        placement_matches=PLACEMENT_MATCHES,
        total=result.total,
        limit=limit,
        offset=offset,
        entries=entries,
        me=me,
        filters=filters,
        scope=RankingScope(
            global_ranking=True,
            season_id=season.id,
            season_code=season.code,
            legacy_fallback=False,
        ),
    )
