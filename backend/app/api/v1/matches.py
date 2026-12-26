"""Endpoints de consulta e ações do ciclo de partida."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.v1.auth import get_current_session
from app.api.v1.court_views import ChosenCourtView, build_chosen_court_view
from app.api.v1.visual_views import PublicVisualResponse, public_visual
from app.infrastructure.database.dependency import get_session
from app.modules.avatar.public import avatar_urls_for
from app.modules.bookings.presence import (
    PresenceClosed,
    PresenceForbidden,
    PresenceInvalid,
    PresenceWindowError,
)
from app.modules.closed_lobbies.models import ClosedLobby
from app.modules.identity.sessions import AuthenticatedSession
from app.modules.matches.honors import (
    HonorAlreadySubmitted,
    HonorError,
    HonorLimitExceeded,
    HonorNotParticipant,
    HonorSelfInvalid,
    HonorState,
    HonorWindowClosed,
    MatchHonorService,
)
from app.modules.matches.models import Match, MatchParticipant
from app.modules.matches.service import (
    ActionNotAllowed,
    CheckInClosed,
    ClosedLobbyLeaveRequired,
    InvalidTransition,
    MatchNotFound,
    MatchService,
)
from app.modules.matchmaking.models import Lobby
from app.modules.profile.models import UserProfile

router = APIRouter(prefix="/matches", tags=["matches"])


class MatchParticipantResponse(BaseModel):
    user_id: UUID
    display_name: str | None
    avatar_url: str | None
    team: int
    level: str
    status: str
    is_substitute: bool
    confirmed_at: datetime | None
    checked_in_at: datetime | None
    visual: PublicVisualResponse


class MatchSummary(BaseModel):
    id: UUID
    lobby_id: UUID | None
    closed_lobby_id: UUID | None
    state: str
    scheduled_start_at: datetime
    scheduled_end_at: datetime
    confirmation_deadline: datetime
    check_in_opens_at: datetime
    check_in_deadline: datetime
    substitution_deadline: datetime
    cancelled_reason: str | None
    my_status: str
    participant_count: int = 0
    confirmed_count: int = 0
    participants: list[MatchParticipantResponse] | None = None
    court: ChosenCourtView | None = None


class MatchListResponse(BaseModel):
    matches: list[MatchSummary]


class HonorSubmitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_ids: list[UUID]


class MatchPresenceRequest(BaseModel):
    target_user_id: UUID | None = None
    method: Literal["GPS", "VENUE"]
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    accuracy_m: int | None = Field(default=None, ge=0, le=5000)


class HonorStateResponse(BaseModel):
    match_id: UUID
    submitted: bool
    skipped: bool
    my_honoree_ids: list[UUID]
    window_open: bool
    window_closes_at: datetime


def get_match_service(
    session: Annotated[Session, Depends(get_session)],
) -> MatchService:
    return MatchService(session)


def _error(code: str, status_code: int) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"code": code})


def _honor_error(exc: HonorError) -> HTTPException:
    if isinstance(exc, HonorWindowClosed):
        return _error("honor_window_closed", status.HTTP_409_CONFLICT)
    if isinstance(exc, HonorAlreadySubmitted):
        return _error("honor_already_submitted", status.HTTP_409_CONFLICT)
    if isinstance(exc, HonorLimitExceeded):
        return _error("honor_limit_exceeded", status.HTTP_422_UNPROCESSABLE_CONTENT)
    if isinstance(exc, HonorSelfInvalid):
        return _error("honor_self_invalid", status.HTTP_422_UNPROCESSABLE_CONTENT)
    if isinstance(exc, HonorNotParticipant):
        return _error("honor_not_participant", status.HTTP_403_FORBIDDEN)
    return _error("honor_error", status.HTTP_409_CONFLICT)


def _honor_state(state: HonorState) -> HonorStateResponse:
    return HonorStateResponse(
        match_id=state.match_id,
        submitted=state.submitted,
        skipped=state.skipped,
        my_honoree_ids=list(state.honoree_ids),
        window_open=state.window_open,
        window_closes_at=state.window_closes_at,
    )


def _status_for(session: Session, match_id: UUID, user_id: UUID) -> str:
    participant = session.scalar(
        select(MatchParticipant).where(
            MatchParticipant.match_id == match_id,
            MatchParticipant.user_id == user_id,
        )
    )
    return participant.status if participant else "unknown"


def _participant_counts(
    session: Session,
    match_ids: Iterable[UUID],
) -> dict[UUID, tuple[int, int]]:
    """Contagens (não-substitutos, confirmados) por partida em uma única query.

    Confirmado é qualquer participante não-substituto com ``confirmed_at`` ou
    ``checked_in_at`` preenchido.
    """

    ids = list(match_ids)
    if not ids:
        return {}
    confirmed = func.count().filter(
        or_(
            MatchParticipant.confirmed_at.is_not(None),
            MatchParticipant.checked_in_at.is_not(None),
        )
    )
    rows = session.execute(
        select(MatchParticipant.match_id, func.count(), confirmed)
        .where(
            MatchParticipant.match_id.in_(ids),
            MatchParticipant.is_substitute.is_(False),
        )
        .group_by(MatchParticipant.match_id)
    ).all()
    return {
        match_id: (int(participant_count), int(confirmed_count))
        for match_id, participant_count, confirmed_count in rows
    }


def _statuses_for(
    session: Session,
    user_id: UUID,
    match_ids: Iterable[UUID],
) -> dict[UUID, str]:
    ids = list(match_ids)
    if not ids:
        return {}
    rows = session.execute(
        select(MatchParticipant.match_id, MatchParticipant.status).where(
            MatchParticipant.match_id.in_(ids),
            MatchParticipant.user_id == user_id,
        )
    ).all()
    return {match_id: participant_status for match_id, participant_status in rows}


_UNSET = object()


def _court_pair(session: Session, match: Match) -> tuple[UUID | None, UUID | None]:
    if match.lobby_id is not None:
        lobby = session.get(Lobby, match.lobby_id)
        if lobby is not None:
            return lobby.organization_venue_id, lobby.venue_space_id
    elif match.closed_lobby_id is not None:
        closed_lobby = session.get(ClosedLobby, match.closed_lobby_id)
        if closed_lobby is not None:
            return closed_lobby.venue_id, closed_lobby.space_id
    return None, None


def _court_pairs(
    session: Session,
    matches: Iterable[Match],
) -> dict[UUID, tuple[UUID | None, UUID | None]]:
    """Resolve a quadra de todas as partidas em duas consultas (sem N+1)."""

    items = list(matches)
    lobby_ids = [match.lobby_id for match in items if match.lobby_id is not None]
    closed_ids = [match.closed_lobby_id for match in items if match.closed_lobby_id is not None]
    by_lobby: dict[UUID, tuple[UUID | None, UUID | None]] = {}
    if lobby_ids:
        for lobby_id, venue_id, space_id in session.execute(
            select(Lobby.id, Lobby.organization_venue_id, Lobby.venue_space_id).where(
                Lobby.id.in_(lobby_ids)
            )
        ):
            by_lobby[lobby_id] = (venue_id, space_id)
    by_closed: dict[UUID, tuple[UUID | None, UUID | None]] = {}
    if closed_ids:
        for closed_id, venue_id, space_id in session.execute(
            select(ClosedLobby.id, ClosedLobby.venue_id, ClosedLobby.space_id).where(
                ClosedLobby.id.in_(closed_ids)
            )
        ):
            by_closed[closed_id] = (venue_id, space_id)
    pairs: dict[UUID, tuple[UUID | None, UUID | None]] = {}
    for match in items:
        if match.lobby_id is not None:
            pairs[match.id] = by_lobby.get(match.lobby_id, (None, None))
        elif match.closed_lobby_id is not None:
            pairs[match.id] = by_closed.get(match.closed_lobby_id, (None, None))
        else:
            pairs[match.id] = (None, None)
    return pairs


def _summary(
    session: Session,
    match: Match,
    user_id: UUID,
    *,
    with_participants: bool,
    counts: tuple[int, int] | None = None,
    my_status: str | None = None,
    court_pair: tuple[UUID | None, UUID | None] | object = _UNSET,
) -> MatchSummary:
    if counts is None:
        counts = _participant_counts(session, [match.id]).get(match.id, (0, 0))
    if my_status is None:
        my_status = _status_for(session, match.id, user_id)
    participants = None
    if with_participants:
        rows = session.scalars(
            select(MatchParticipant)
            .where(MatchParticipant.match_id == match.id)
            .order_by(MatchParticipant.team, MatchParticipant.is_substitute)
        ).all()
        avatars = avatar_urls_for(session, [row.user_id for row in rows])
        participants = []
        for row in rows:
            profile = session.get(UserProfile, row.user_id)
            participants.append(
                MatchParticipantResponse(
                    user_id=row.user_id,
                    display_name=profile.display_name if profile else None,
                    avatar_url=avatars.get(row.user_id),
                    team=row.team,
                    level=row.level,
                    status=row.status,
                    is_substitute=row.is_substitute,
                    confirmed_at=row.confirmed_at,
                    checked_in_at=row.checked_in_at,
                    visual=public_visual(session, row.user_id),
                )
            )
    if isinstance(court_pair, tuple):
        venue_id, space_id = court_pair
    else:
        venue_id, space_id = _court_pair(session, match)
    court = build_chosen_court_view(
        session,
        venue_id=venue_id,
        space_id=space_id,
        starts_at=match.scheduled_start_at,
        ends_at=match.scheduled_end_at,
    )
    return MatchSummary(
        id=match.id,
        lobby_id=match.lobby_id,
        closed_lobby_id=match.closed_lobby_id,
        state=match.state,
        scheduled_start_at=match.scheduled_start_at,
        scheduled_end_at=match.scheduled_end_at,
        confirmation_deadline=match.confirmation_deadline,
        check_in_opens_at=match.check_in_opens_at,
        check_in_deadline=match.check_in_deadline,
        substitution_deadline=match.substitution_deadline,
        cancelled_reason=match.cancelled_reason,
        my_status=my_status,
        participant_count=counts[0],
        confirmed_count=counts[1],
        participants=participants,
        court=court,
    )


@router.get("", response_model=MatchListResponse)
def list_matches(
    current: Annotated[AuthenticatedSession, Depends(get_current_session)],
    session: Annotated[Session, Depends(get_session)],
    service: Annotated[MatchService, Depends(get_match_service)],
) -> MatchListResponse:
    """Partidas do usuário autenticado."""
    matches = service.list_for_user(current.user_id)
    match_ids = [match.id for match in matches]
    counts = _participant_counts(session, match_ids)
    statuses = _statuses_for(session, current.user_id, match_ids)
    court_pairs = _court_pairs(session, matches)
    return MatchListResponse(
        matches=[
            _summary(
                session,
                match,
                current.user_id,
                with_participants=False,
                counts=counts.get(match.id, (0, 0)),
                my_status=statuses.get(match.id, "unknown"),
                court_pair=court_pairs.get(match.id, (None, None)),
            )
            for match in matches
        ]
    )


@router.get("/{match_id}", response_model=MatchSummary)
def get_match(
    match_id: UUID,
    current: Annotated[AuthenticatedSession, Depends(get_current_session)],
    session: Annotated[Session, Depends(get_session)],
    service: Annotated[MatchService, Depends(get_match_service)],
) -> MatchSummary:
    """Detalhe visível apenas para participantes."""
    try:
        match = service.get_for_user(match_id, current.user_id)
    except MatchNotFound:
        raise _error("match_not_found", status.HTTP_404_NOT_FOUND) from None
    return _summary(session, match, current.user_id, with_participants=True)


@router.post("/{match_id}/confirm", response_model=MatchSummary)
def confirm_match(
    match_id: UUID,
    current: Annotated[AuthenticatedSession, Depends(get_current_session)],
    session: Annotated[Session, Depends(get_session)],
    service: Annotated[MatchService, Depends(get_match_service)],
) -> MatchSummary:
    try:
        match = service.confirm(match_id, current.user_id)
        session.commit()
    except MatchNotFound:
        raise _error("match_not_found", status.HTTP_404_NOT_FOUND) from None
    except ActionNotAllowed:
        raise _error("action_not_allowed", status.HTTP_409_CONFLICT) from None
    except InvalidTransition:
        raise _error("invalid_transition", status.HTTP_409_CONFLICT) from None
    session.refresh(match)
    return _summary(session, match, current.user_id, with_participants=True)


@router.post("/{match_id}/decline", response_model=MatchSummary)
def decline_match(
    match_id: UUID,
    current: Annotated[AuthenticatedSession, Depends(get_current_session)],
    session: Annotated[Session, Depends(get_session)],
    service: Annotated[MatchService, Depends(get_match_service)],
) -> MatchSummary:
    try:
        match = service.decline(match_id, current.user_id)
        session.commit()
    except MatchNotFound:
        raise _error("match_not_found", status.HTTP_404_NOT_FOUND) from None
    except ClosedLobbyLeaveRequired:
        raise _error("use_closed_lobby_leave", status.HTTP_409_CONFLICT) from None
    except (ActionNotAllowed, InvalidTransition):
        raise _error("action_not_allowed", status.HTTP_409_CONFLICT) from None
    session.refresh(match)
    return _summary(session, match, current.user_id, with_participants=True)


@router.post("/{match_id}/check-in", response_model=MatchSummary)
def check_in(
    match_id: UUID,
    current: Annotated[AuthenticatedSession, Depends(get_current_session)],
    session: Annotated[Session, Depends(get_session)],
    service: Annotated[MatchService, Depends(get_match_service)],
    payload: MatchPresenceRequest | None = None,
) -> MatchSummary:
    """Confirma presença por localização (GPS ou recepção), fluxo único.

    Sem ``payload`` não há confirmação: o antigo botão sem localização deixou
    de valer como presença. Com reserva vinculada, o mesmo registro alimenta
    reserva e partida.
    """

    if payload is None:
        raise _error("coordinates_required", status.HTTP_409_CONFLICT)
    try:
        match = service.confirm_presence(
            current.user_id,
            match_id,
            payload.target_user_id or current.user_id,
            method=payload.method,
            latitude=payload.latitude,
            longitude=payload.longitude,
            accuracy_m=payload.accuracy_m,
        )
        session.commit()
    except MatchNotFound:
        raise _error("match_not_found", status.HTTP_404_NOT_FOUND) from None
    except CheckInClosed:
        raise _error("check_in_closed", status.HTTP_409_CONFLICT) from None
    except PresenceClosed:
        raise _error("presence_closed", status.HTTP_409_CONFLICT) from None
    except PresenceForbidden:
        raise _error("forbidden", status.HTTP_403_FORBIDDEN) from None
    except PresenceWindowError:
        raise _error("check_in_closed", status.HTTP_409_CONFLICT) from None
    except PresenceInvalid as exc:
        code = str(exc.args[0]) if exc.args else "action_not_allowed"
        if code == "booking_not_confirmed":
            code = "action_not_allowed"
        raise _error(code, status.HTTP_409_CONFLICT) from None
    except ActionNotAllowed:
        raise _error("action_not_allowed", status.HTTP_409_CONFLICT) from None
    session.refresh(match)
    return _summary(session, match, current.user_id, with_participants=True)


@router.post("/{match_id}/honors", response_model=HonorStateResponse)
def submit_honors(
    match_id: UUID,
    payload: HonorSubmitRequest,
    current: Annotated[AuthenticatedSession, Depends(get_current_session)],
    session: Annotated[Session, Depends(get_session)],
) -> HonorStateResponse:
    """Envia 0–2 honras do próprio participante; repetir a mesma lista é idempotente."""

    service = MatchHonorService(session)
    try:
        state = service.submit(match_id, current.user_id, payload.user_ids)
        session.commit()
    except HonorError as exc:
        session.rollback()
        raise _honor_error(exc) from None
    return _honor_state(state)


@router.get("/{match_id}/honors", response_model=HonorStateResponse)
def read_honors(
    match_id: UUID,
    current: Annotated[AuthenticatedSession, Depends(get_current_session)],
    session: Annotated[Session, Depends(get_session)],
) -> HonorStateResponse:
    """Estado do votante; não revela honras de terceiros nem contagem pública."""

    try:
        state = MatchHonorService(session).state(match_id, current.user_id)
    except HonorError as exc:
        raise _honor_error(exc) from None
    return _honor_state(state)
