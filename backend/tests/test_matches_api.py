"""Testes da API de partidas."""

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, select
from sqlalchemy.orm import Session

from app.core.config import DEFAULT_TOKEN_HASH_SECRET
from app.infrastructure.database.dependency import get_session
from app.modules.identity.models import User
from app.modules.identity.sessions import SessionService
from app.modules.matches.models import Match, MatchParticipant
from app.modules.matches.service import create_match_for_lobby
from app.modules.matchmaking.models import Lobby, LobbyParticipant, QueueEntry
from app.modules.organizations.models import Organization, OrganizationVenue
from app.modules.profile.models import (
    Sport,
    SportFormat,
    UserRegion,
    UserSportProfile,
)
from app.modules.venues.models import VenueSpace


@pytest.fixture
def api(client: TestClient, db_session: Session) -> TestClient:
    def override_session() -> Iterator[Session]:
        yield db_session

    client.app.dependency_overrides[get_session] = override_session
    return client


def make_user(session: Session) -> uuid.UUID:
    user = User(status="active")
    session.add(user)
    session.flush()
    return user.id


def make_token(session: Session, user_id: uuid.UUID) -> str:
    tokens = SessionService(
        session,
        DEFAULT_TOKEN_HASH_SECRET,
        access_ttl_seconds=600,
        refresh_absolute_ttl_days=30,
        refresh_idle_ttl_days=7,
    ).issue(user_id)
    session.commit()
    return tokens.access_token


def build_match(session: Session, *, start_delta_hours: int = 48) -> tuple[Match, list[uuid.UUID]]:
    now = datetime.now(UTC)
    start = now + timedelta(hours=start_delta_hours)
    sport = session.scalar(select(Sport).where(Sport.slug == "futebol"))
    if sport is None:
        sport = Sport(slug="futebol", name="Futebol")
        session.add(sport)
        session.flush()
    sport_format = session.scalar(select(SportFormat).where(SportFormat.slug == "futebol-5x5"))
    if sport_format is None:
        sport_format = SportFormat(
            sport_id=sport.id,
            slug="futebol-5x5",
            name="Futebol 5x5",
            team_size=5,
            total_participants=10,
            play_minutes=50,
            break_minutes=10,
            duration_minutes=60,
            version=1,
        )
        session.add(sport_format)
        session.flush()
    lobby = Lobby(
        format_id=sport_format.id,
        format_version=1,
        origin="matchmaking",
        mode="casual",
        status="scheduled",
        court_preference="ANY",
        scheduled_start_at=start,
        scheduled_end_at=start + timedelta(minutes=60),
        duration_minutes=60,
        center_lat=-23.55,
        center_lng=-46.63,
        radius_km=10,
        algorithm_version="level_v1",
    )
    session.add(lobby)
    session.flush()

    users: list[uuid.UUID] = []
    participants: list[LobbyParticipant] = []
    for index in range(10):
        user_id = make_user(session)
        session.add(
            UserRegion(
                user_id=user_id,
                source="cep",
                cep="01001000",
                city="São Paulo",
                state="SP",
                radius_km=10,
                center_lat=-23.55,
                center_lng=-46.63,
            )
        )
        session.add(
            UserSportProfile(
                user_id=user_id,
                format_id=sport_format.id,
                level="intermediate",
                court_preference="ANY",
            )
        )
        entry = QueueEntry(
            user_id=user_id,
            format_id=sport_format.id,
            mode="casual",
            court_preference="ANY",
            level="intermediate",
            status="matched",
            center_lat=-23.55,
            center_lng=-46.63,
            radius_km=10,
            lobby_id=lobby.id,
            expires_at=now + timedelta(hours=48),
        )
        session.add(entry)
        session.flush()
        participant = LobbyParticipant(
            lobby_id=lobby.id,
            user_id=user_id,
            queue_entry_id=entry.id,
            team=1 if index < 5 else 2,
            level="intermediate",
        )
        session.add(participant)
        participants.append(participant)
        users.append(user_id)
    session.flush()

    match = create_match_for_lobby(session, lobby, participants, now=now)
    session.commit()
    return match, users


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_matches_require_authentication(api: TestClient) -> None:
    assert api.get("/api/v1/matches").status_code == 401


def test_only_participants_see_match(api: TestClient, db_session: Session) -> None:
    match, _ = build_match(db_session)
    outsider = make_user(db_session)
    token = make_token(db_session, outsider)

    assert api.get(f"/api/v1/matches/{match.id}", headers=bearer(token)).status_code == 404
    assert api.post(f"/api/v1/matches/{match.id}/confirm", headers=bearer(token)).status_code == 404


def test_participant_lists_and_confirms_idempotently(
    api: TestClient,
    db_session: Session,
) -> None:
    match, users = build_match(db_session)
    token = make_token(db_session, users[0])

    listing = api.get("/api/v1/matches", headers=bearer(token))
    assert listing.status_code == 200
    summary = listing.json()["matches"][0]
    assert summary["id"] == str(match.id)
    assert summary["participant_count"] == 10
    assert summary["confirmed_count"] == 0
    assert summary["participants"] is None

    first = api.post(f"/api/v1/matches/{match.id}/confirm", headers=bearer(token))
    second = api.post(f"/api/v1/matches/{match.id}/confirm", headers=bearer(token))

    assert first.status_code == 200
    assert first.json()["my_status"] == "confirmed"
    assert second.status_code == 200
    assert second.json()["my_status"] == "confirmed"
    assert second.json()["state"] == "PENDING_CONFIRMATION"

    detail = api.get(f"/api/v1/matches/{match.id}", headers=bearer(token))
    assert detail.status_code == 200
    assert len(detail.json()["participants"]) == 10
    assert detail.json()["participant_count"] == 10
    assert detail.json()["confirmed_count"] == 1
    assert first.json()["participant_count"] == 10
    assert first.json()["confirmed_count"] == 1


def test_all_confirm_makes_match_ready(api: TestClient, db_session: Session) -> None:
    match, users = build_match(db_session)
    tokens = [make_token(db_session, user_id) for user_id in users]

    for token in tokens:
        response = api.post(f"/api/v1/matches/{match.id}/confirm", headers=bearer(token))
        assert response.status_code == 200

    assert response.json()["state"] == "READY"
    assert sum(1 for item in response.json()["participants"] if item["status"] == "confirmed") == 10


def test_decline_cancels_match(api: TestClient, db_session: Session) -> None:
    match, users = build_match(db_session)
    token = make_token(db_session, users[0])

    response = api.post(f"/api/v1/matches/{match.id}/decline", headers=bearer(token))

    assert response.status_code == 200
    assert response.json()["state"] == "CANCELLED"
    assert response.json()["cancelled_reason"] == "declined"


def test_check_in_respects_window(api: TestClient, db_session: Session) -> None:
    match, users = build_match(db_session)
    now = datetime.now(UTC)
    match.state = "READY"
    match.check_in_opens_at = now - timedelta(minutes=5)
    match.check_in_deadline = now + timedelta(minutes=5)
    lobby = db_session.get(Lobby, match.lobby_id)
    assert lobby is not None
    organization = Organization(name="Arena Check-in API")
    db_session.add(organization)
    db_session.flush()
    venue = OrganizationVenue(
        organization_id=organization.id,
        name="Arena Check-in API",
        timezone="UTC",
        latitude=-23.55,
        longitude=-46.63,
    )
    db_session.add(venue)
    db_session.flush()
    space = VenueSpace(organization_venue_id=venue.id, name="Quadra Check-in API")
    db_session.add(space)
    db_session.flush()
    lobby.organization_venue_id = venue.id
    lobby.venue_space_id = space.id
    participant = db_session.scalar(
        select(MatchParticipant).where(
            MatchParticipant.match_id == match.id,
            MatchParticipant.user_id == users[0],
        )
    )
    assert participant is not None
    participant.status = "confirmed"
    db_session.commit()
    token = make_token(db_session, users[0])

    payload = {
        "method": "GPS",
        "latitude": -23.55,
        "longitude": -46.63,
        "accuracy_m": 10,
    }
    # Sem localização o antigo botão não confirma presença.
    without_location = api.post(f"/api/v1/matches/{match.id}/check-in", headers=bearer(token))
    assert without_location.status_code == 409
    assert without_location.json()["detail"] == {"code": "coordinates_required"}

    far = api.post(
        f"/api/v1/matches/{match.id}/check-in",
        headers=bearer(token),
        json={"method": "GPS", "latitude": -22.0, "longitude": -43.0, "accuracy_m": 10},
    )
    assert far.status_code == 200
    assert far.json()["my_status"] == "confirmed"  # GPS fora do raio: UNVERIFIED

    response = api.post(
        f"/api/v1/matches/{match.id}/check-in",
        headers=bearer(token),
        json=payload,
    )

    assert response.status_code == 200
    assert response.json()["my_status"] == "checked_in"
    assert response.json()["participant_count"] == 10
    assert response.json()["confirmed_count"] == 1

    closed = api.post(
        f"/api/v1/matches/{match.id}/check-in",
        headers=bearer(token),
        json=payload,
    )
    assert closed.status_code == 200  # idempotente


def test_counts_ignore_substitutes_and_accept_confirmed_or_checked_in(
    api: TestClient,
    db_session: Session,
) -> None:
    match, users = build_match(db_session)
    now = datetime.now(UTC)
    rows = {
        row.user_id: row
        for row in db_session.scalars(
            select(MatchParticipant).where(MatchParticipant.match_id == match.id)
        )
    }
    rows[users[0]].confirmed_at = now
    rows[users[1]].checked_in_at = now  # sem confirmed_at: ainda conta
    rows[users[2]].confirmed_at = now
    rows[users[2]].checked_in_at = now  # não conta duas vezes
    rows[users[3]].is_substitute = True
    rows[users[3]].confirmed_at = now  # substituto ignorado
    db_session.commit()
    token = make_token(db_session, users[0])

    listing = api.get("/api/v1/matches", headers=bearer(token))
    assert listing.status_code == 200
    summary = listing.json()["matches"][0]
    assert summary["participant_count"] == 9
    assert summary["confirmed_count"] == 3
    assert summary["participants"] is None

    detail = api.get(f"/api/v1/matches/{match.id}", headers=bearer(token))
    assert detail.status_code == 200
    assert detail.json()["participant_count"] == 9
    assert detail.json()["confirmed_count"] == 3
    assert len(detail.json()["participants"]) == 10


def test_counts_are_zero_without_non_substitute_participants(
    api: TestClient,
    db_session: Session,
) -> None:
    match, users = build_match(db_session)
    others = db_session.scalars(
        select(MatchParticipant).where(
            MatchParticipant.match_id == match.id,
            MatchParticipant.user_id != users[0],
        )
    ).all()
    for row in others:
        db_session.delete(row)
    own = db_session.scalar(
        select(MatchParticipant).where(
            MatchParticipant.match_id == match.id,
            MatchParticipant.user_id == users[0],
        )
    )
    assert own is not None
    own.is_substitute = True
    db_session.commit()
    token = make_token(db_session, users[0])

    listing = api.get("/api/v1/matches", headers=bearer(token))
    assert listing.status_code == 200
    summary = listing.json()["matches"][0]
    assert summary["participant_count"] == 0
    assert summary["confirmed_count"] == 0

    detail = api.get(f"/api/v1/matches/{match.id}", headers=bearer(token))
    assert detail.status_code == 200
    assert detail.json()["participant_count"] == 0
    assert detail.json()["confirmed_count"] == 0


def test_match_list_does_not_scale_queries_with_match_count(
    api: TestClient,
    db_session: Session,
) -> None:
    first_match, users = build_match(db_session)
    user_id = users[0]
    token = make_token(db_session, user_id)

    def list_statement_count() -> int:
        statements: list[str] = []
        bind = db_session.get_bind()

        def record(
            _conn: object,
            _cursor: object,
            statement: str,
            _parameters: object,
            _context: object,
            _executemany: object,
        ) -> None:
            statements.append(statement)

        event.listen(bind, "before_cursor_execute", record)
        try:
            response = api.get("/api/v1/matches", headers=bearer(token))
        finally:
            event.remove(bind, "before_cursor_execute", record)
        assert response.status_code == 200, response.text
        assert len(response.json()["matches"]) >= 1
        return len(statements)

    with_one = list_statement_count()

    for _ in range(2):
        extra_match, _ = build_match(db_session)
        db_session.add(
            MatchParticipant(
                match_id=extra_match.id,
                user_id=user_id,
                team=1,
                level="intermediate",
                status="invited",
            )
        )
    db_session.commit()
    assert first_match.id is not None

    with_three = list_statement_count()
    assert with_three == with_one
