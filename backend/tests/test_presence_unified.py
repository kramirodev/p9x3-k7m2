"""Presença única por localização entre partida e reserva (Q-163 / #378)."""

from __future__ import annotations

import uuid
from datetime import timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.bookings.models import Booking, BookingParticipant, BookingSubstitution
from app.modules.bookings.presence import (
    BookingPresenceService,
    PresenceInvalid,
)
from app.modules.matches.models import Match, MatchParticipant
from app.modules.matches.service import MatchService, create_match_for_lobby
from app.modules.matchmaking.models import LobbyParticipant
from app.modules.ratings.models import TrustEvent
from app.modules.results.service import ResultsService
from tests.test_bookings_api import api_client, setup_booking
from tests.test_substitutions import aware, confirmed_booking

GPS = {"method": "GPS", "latitude": -22.9, "longitude": -43.2, "accuracy_m": 10}


def linked_context(client, db_session: Session) -> dict[str, object]:
    """Reserva confirmada de lobby de matchmaking com a partida vinculada."""

    api = api_client(client, db_session)
    context = setup_booking(db_session)
    booking_view = confirmed_booking(api, context)
    booking = db_session.get(Booking, uuid.UUID(booking_view["id"]))
    assert booking is not None
    venue = context["venue"]
    venue.latitude = -22.9
    venue.longitude = -43.2
    lobby = context["lobbies"][0]
    participants = list(
        db_session.scalars(
            select(LobbyParticipant).where(LobbyParticipant.lobby_id == lobby.id)
        ).all()
    )
    starts_at = aware(booking.starts_at)
    match = create_match_for_lobby(
        db_session,
        lobby,
        participants,
        now=starts_at - timedelta(hours=10),
    )
    match.state = "READY"
    for row in db_session.scalars(
        select(MatchParticipant).where(MatchParticipant.match_id == match.id)
    ).all():
        row.status = "confirmed"
        row.confirmed_at = starts_at - timedelta(hours=9)
    db_session.flush()
    context.update({"booking": booking, "match": match})
    return context


def match_participant(
    session: Session, match_id: uuid.UUID, user_id: uuid.UUID
) -> MatchParticipant:
    return session.scalars(
        select(MatchParticipant).where(
            MatchParticipant.match_id == match_id,
            MatchParticipant.user_id == user_id,
        )
    ).one()


def booking_participant(
    session: Session, booking_id: uuid.UUID, user_id: uuid.UUID
) -> BookingParticipant:
    return session.scalars(
        select(BookingParticipant).where(
            BookingParticipant.booking_id == booking_id,
            BookingParticipant.user_id == user_id,
        )
    ).one()


def test_booking_location_marks_linked_match_and_result_eligibility(
    client,
    db_session: Session,
) -> None:
    context = linked_context(client, db_session)
    booking = context["booking"]
    match = context["match"]
    users = context["users"]
    assert isinstance(booking, Booking) and isinstance(match, Match)
    now = aware(booking.starts_at) - timedelta(minutes=45)

    presence = BookingPresenceService(db_session).confirm(
        users[0], booking.id, users[0], now=now, **GPS
    )
    assert presence.presence_status == "PRESENT"
    assert presence.presence_method == "GPS"
    participant = match_participant(db_session, match.id, users[0])
    assert participant.status == "checked_in"
    assert participant.checked_in_at is not None
    assert participant.checked_in_at.replace(tzinfo=None) == presence.presence_confirmed_at.replace(
        tzinfo=None
    )

    # O resultado elegível enxerga a mesma presença registrada na reserva.
    match.state = "IN_PROGRESS"
    db_session.flush()
    assert ResultsService(db_session)._open_first_round(match) is True
    round_row = ResultsService(db_session).current_round(match.id)
    assert round_row is not None
    assert round_row.eligible_count == 1


def test_match_location_marks_booking_and_reception_fallback_works(
    client,
    db_session: Session,
) -> None:
    context = linked_context(client, db_session)
    booking = context["booking"]
    match = context["match"]
    users = context["users"]
    assert isinstance(booking, Booking) and isinstance(match, Match)
    now = aware(booking.starts_at) - timedelta(minutes=45)
    service = MatchService(db_session)

    service.confirm_presence(users[0], match.id, users[0], now=now, **GPS)
    self_presence = booking_participant(db_session, booking.id, users[0])
    assert self_presence.presence_status == "PRESENT"
    assert self_presence.presence_method == "GPS"
    assert match_participant(db_session, match.id, users[0]).status == "checked_in"

    # Fallback combinado: a recepção (gestão da quadra) confirma presença.
    service.confirm_presence(
        users[0],
        match.id,
        users[1],
        method="VENUE",
        now=now,
    )
    fallback = booking_participant(db_session, booking.id, users[1])
    assert fallback.presence_status == "PRESENT"
    assert fallback.presence_method == "VENUE"
    assert match_participant(db_session, match.id, users[1]).status == "checked_in"


def test_location_without_booking_is_required_and_close_marks_absence_once(
    client,
    db_session: Session,
) -> None:
    context = linked_context(client, db_session)
    booking = context["booking"]
    match = context["match"]
    users = context["users"]
    assert isinstance(booking, Booking) and isinstance(match, Match)
    starts_at = aware(booking.starts_at)
    service = MatchService(db_session)

    with pytest.raises(PresenceInvalid):
        service.confirm_presence(
            users[0], match.id, users[0], now=starts_at - timedelta(minutes=45)
        )
    assert booking_participant(db_session, booking.id, users[0]).presence_status == "PENDING"
    assert match_participant(db_session, match.id, users[0]).status == "confirmed"

    # Check-in antigo sem localização não vale: reserva manda no fechamento.
    legacy = match_participant(db_session, match.id, users[0])
    legacy.status = "checked_in"
    legacy.checked_in_at = starts_at - timedelta(minutes=44)
    db_session.flush()

    # GPS fora do raio fica UNVERIFIED e não marca presença na partida.
    service.confirm_presence(
        users[1],
        match.id,
        users[1],
        method="GPS",
        latitude=-22.0,
        longitude=-43.0,
        accuracy_m=10,
        now=starts_at - timedelta(minutes=45),
    )
    assert booking_participant(db_session, booking.id, users[1]).presence_status == "UNVERIFIED"
    assert match_participant(db_session, match.id, users[1]).status == "confirmed"

    no_shows = BookingPresenceService(db_session).close_due(now=starts_at - timedelta(minutes=30))
    db_session.flush()
    assert no_shows == 4
    for user_id in users:
        assert booking_participant(db_session, booking.id, user_id).presence_status == "NO_SHOW"
        assert match_participant(db_session, match.id, user_id).status == "no_show"
    assert (
        db_session.scalar(
            select(func.count())
            .select_from(TrustEvent)
            .where(TrustEvent.user_id == users[1], TrustEvent.event_type == "no_show")
        )
        == 1
    )
    assert (
        db_session.scalar(
            select(func.count())
            .select_from(BookingSubstitution)
            .where(BookingSubstitution.booking_id == booking.id)
        )
        == 4
    )

    # Repetir o fechamento ou avançar a partida não duplica ausência/Trust.
    assert BookingPresenceService(db_session).close_due(now=starts_at - timedelta(minutes=29)) == 0
    service.advance(now=starts_at - timedelta(minutes=14))
    db_session.refresh(booking)
    assert booking.status == "CONFIRMED"  # reserva paga não é cancelada pela partida
    assert (
        db_session.scalar(
            select(func.count())
            .select_from(TrustEvent)
            .where(TrustEvent.user_id == users[1], TrustEvent.event_type == "no_show")
        )
        == 1
    )
