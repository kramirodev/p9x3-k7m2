"""Q-94: desativar esporte/formato encerra as buscas abertas do formato.

Regra do dono: a desativação no catálogo só afeta entradas ``waiting`` daquele
formato (motivo ``format_deactivated``); entradas ``matched`` e lobbies/partidas
formados permanecem intactos. A operação é idempotente e o app vê a fila pelo
estado canônico de ``GET /api/v1/matchmaking/queue``.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, time, timedelta
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.infrastructure.database.dependency import get_session
from app.modules.analytics.models import AnalyticsEvent
from app.modules.matchmaking.models import Lobby, QueueEntry
from app.modules.matchmaking.service import InvalidFormat, MatchmakingService
from app.modules.profile.models import (
    Availability,
    Sport,
    SportFormat,
    UserRegion,
    UserSportProfile,
)
from tests.helpers_results import make_token, make_user
from tests.matchmaking_court_helpers import add_court

NOW = datetime(2026, 12, 15, 18, 0, tzinfo=UTC)
REASON = {"reason": "formato descontinuado no catálogo"}


# --- Infra de teste ---------------------------------------------------------


def admin_client(client: TestClient, db_session: Session, *, admin_id: UUID) -> TestClient:
    def override_session() -> Iterator[Session]:
        yield db_session

    client.app.dependency_overrides[get_session] = override_session
    client.app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None,
        platform_admins=str(admin_id),
        ticket_purchase_enabled=True,
    )
    return client


def admin_headers(db_session: Session) -> tuple[UUID, dict[str, str]]:
    admin_id = make_user(db_session)
    return admin_id, {"Authorization": f"Bearer {make_token(db_session, admin_id)}"}


def seed_sport(
    db_session: Session,
    *,
    slug: str = "futsal",
    team_sizes: tuple[int, ...] = (5, 3),
) -> tuple[Sport, list[SportFormat]]:
    suffix = uuid.uuid4().hex[:6]
    sport = Sport(slug=f"{slug}-{suffix}", name=slug.title(), active=True)
    db_session.add(sport)
    db_session.flush()
    formats: list[SportFormat] = []
    for team_size in team_sizes:
        row = SportFormat(
            sport_id=sport.id,
            slug=f"{sport.slug}-{team_size}x{team_size}",
            name=f"{slug.title()} {team_size}x{team_size}",
            team_size=team_size,
            total_participants=team_size * 2,
            play_minutes=50,
            break_minutes=10,
            duration_minutes=60,
            version=1,
            active=True,
        )
        db_session.add(row)
        db_session.flush()
        add_court(db_session, row)
        formats.append(row)
    return sport, formats


def make_player(db_session: Session, *format_ids: UUID) -> UUID:
    user_id = make_user(db_session, available=False)
    db_session.add(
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
    for format_id in format_ids:
        db_session.add(
            UserSportProfile(
                user_id=user_id,
                format_id=format_id,
                level="intermediate",
                court_preference="ANY",
            )
        )
    for weekday in range(1, 8):
        db_session.add(
            Availability(
                user_id=user_id,
                weekday=weekday,
                start_time=time(6, 0),
                end_time=time(23, 0),
                timezone="America/Sao_Paulo",
            )
        )
    db_session.flush()
    return user_id


def enqueue(
    db_session: Session,
    format_id: UUID,
    *format_ids: UUID,
    mode: str = "casual",
) -> QueueEntry:
    user_id = make_player(db_session, format_id, *format_ids)
    entry = MatchmakingService(db_session).enqueue(user_id, format_id, mode=mode, now=NOW)
    db_session.flush()
    return entry


def mark_matched(db_session: Session, entry: QueueEntry) -> None:
    entry.status = "matched"
    entry.matched_at = NOW
    db_session.flush()


def cancelled_events(db_session: Session) -> list[AnalyticsEvent]:
    return list(
        db_session.scalars(
            select(AnalyticsEvent)
            .where(AnalyticsEvent.event_name == "queue_cancelled")
            .order_by(AnalyticsEvent.id)
        )
    )


def reload(db_session: Session, entry: QueueEntry) -> QueueEntry:
    db_session.refresh(entry)
    return entry


# --- Desativar formato ------------------------------------------------------


def test_deactivate_format_closes_only_waiting_of_that_format(
    client: TestClient, db_session: Session
) -> None:
    admin_id, headers = admin_headers(db_session)
    api = admin_client(client, db_session, admin_id=admin_id)
    sport, (target, other) = seed_sport(db_session)
    casual = enqueue(db_session, target.id)
    ranked = enqueue(db_session, target.id, mode="ranked")
    untouched = enqueue(db_session, other.id)
    matched = enqueue(db_session, target.id)
    mark_matched(db_session, matched)

    response = api.post(
        f"/api/v1/admin/sports/{sport.slug}/formats/{target.id}/deactivate",
        headers=headers,
        json=REASON,
    )

    assert response.status_code == 200, response.text
    assert response.json()["active"] is False
    assert reload(db_session, sport).active is True  # esporte continua publicado
    assert reload(db_session, target).active is False
    assert reload(db_session, other).active is True

    for entry in (casual, ranked):
        reload(db_session, entry)
        assert entry.status == "cancelled"
        assert entry.close_reason == "format_deactivated"
        assert entry.closed_at is not None

    assert reload(db_session, untouched).status == "waiting"
    assert reload(db_session, matched).status == "matched"
    assert matched.closed_at is None
    assert matched.close_reason is None

    events = cancelled_events(db_session)
    assert {row.properties["entry_id"] for row in events} == {str(casual.id), str(ranked.id)}
    assert {row.properties["reason"] for row in events} == {"format_deactivated"}


def test_deactivate_format_already_inactive_still_closes_waiting(
    client: TestClient, db_session: Session
) -> None:
    """Formato inativo com ``waiting`` remanescente também é encerrado."""

    admin_id, headers = admin_headers(db_session)
    api = admin_client(client, db_session, admin_id=admin_id)
    sport, (target, _) = seed_sport(db_session)
    entry = enqueue(db_session, target.id)
    target.active = False
    db_session.flush()

    response = api.post(
        f"/api/v1/admin/sports/{sport.slug}/formats/{target.id}/deactivate",
        headers=headers,
        json=REASON,
    )

    assert response.status_code == 200, response.text
    reload(db_session, entry)
    assert entry.status == "cancelled"
    assert entry.close_reason == "format_deactivated"
    assert len(cancelled_events(db_session)) == 1


def test_deactivate_format_is_idempotent(client: TestClient, db_session: Session) -> None:
    admin_id, headers = admin_headers(db_session)
    api = admin_client(client, db_session, admin_id=admin_id)
    sport, (target, _) = seed_sport(db_session)
    first = enqueue(db_session, target.id)
    second = enqueue(db_session, target.id, mode="ranked")

    url = f"/api/v1/admin/sports/{sport.slug}/formats/{target.id}/deactivate"
    assert api.post(url, headers=headers, json=REASON).status_code == 200
    closed_at = {entry.id: reload(db_session, entry).closed_at for entry in (first, second)}
    assert len(cancelled_events(db_session)) == 2

    assert api.post(url, headers=headers, json=REASON).status_code == 200

    for entry in (first, second):
        reload(db_session, entry)
        assert entry.status == "cancelled"
        assert entry.close_reason == "format_deactivated"
        assert entry.closed_at == closed_at[entry.id]
    assert len(cancelled_events(db_session)) == 2  # sem evento duplicado


# --- Desativar esporte ------------------------------------------------------


def test_deactivate_sport_closes_waiting_of_all_its_formats(
    client: TestClient, db_session: Session
) -> None:
    admin_id, headers = admin_headers(db_session)
    api = admin_client(client, db_session, admin_id=admin_id)
    sport, (active_format, retired_format) = seed_sport(db_session)
    _, (other_sport_format,) = seed_sport(db_session, slug="volei", team_sizes=(2,))
    active_entry = enqueue(db_session, active_format.id)
    # Formato historicamente inativo, mas ainda com busca aberta remanescente.
    retired_entry = enqueue(db_session, retired_format.id, mode="ranked")
    retired_format.active = False
    db_session.flush()
    other_entry = enqueue(db_session, other_sport_format.id)

    response = api.post(
        f"/api/v1/admin/sports/{sport.slug}/deactivate",
        headers=headers,
        json=REASON,
    )

    assert response.status_code == 200, response.text
    assert response.json()["active"] is False
    assert reload(db_session, sport).active is False
    # Formatos continuam existindo com a visibilidade que tinham.
    assert reload(db_session, active_format).active is True
    assert reload(db_session, retired_format).active is False

    for entry in (active_entry, retired_entry):
        reload(db_session, entry)
        assert entry.status == "cancelled"
        assert entry.close_reason == "format_deactivated"
        assert entry.closed_at is not None

    assert reload(db_session, other_entry).status == "waiting"
    events = cancelled_events(db_session)
    assert {row.properties["entry_id"] for row in events} == {
        str(active_entry.id),
        str(retired_entry.id),
    }


def test_deactivate_sport_does_not_touch_matched_entries(
    client: TestClient, db_session: Session
) -> None:
    admin_id, headers = admin_headers(db_session)
    api = admin_client(client, db_session, admin_id=admin_id)
    sport, (target, _) = seed_sport(db_session)
    matched = enqueue(db_session, target.id)
    mark_matched(db_session, matched)

    response = api.post(
        f"/api/v1/admin/sports/{sport.slug}/deactivate",
        headers=headers,
        json=REASON,
    )

    assert response.status_code == 200, response.text
    reload(db_session, matched)
    assert matched.status == "matched"
    assert matched.closed_at is None
    assert cancelled_events(db_session) == []


# --- Worker e nova entrada --------------------------------------------------


def test_cancelled_entries_never_become_lobby_or_match(db_session: Session) -> None:
    _, (closed_format, open_format) = seed_sport(db_session, team_sizes=(2, 3))
    waiting = [enqueue(db_session, closed_format.id) for _ in range(4)]
    survivors = [enqueue(db_session, open_format.id) for _ in range(6)]

    service = MatchmakingService(db_session)
    cancelled = service.cancel_waiting_for_formats([closed_format.id], now=NOW)
    db_session.flush()
    assert cancelled == 4

    result = service.run_once(NOW + timedelta(minutes=5))
    db_session.flush()

    assert result.lobbies_formed == 1
    lobbies = list(db_session.scalars(select(Lobby)))
    assert [lobby.format_id for lobby in lobbies] == [open_format.id]
    for entry in waiting:
        reload(db_session, entry)
        assert entry.status == "cancelled"
        assert entry.lobby_id is None
    for entry in survivors:
        reload(db_session, entry)
        assert entry.status == "matched"


def test_enqueue_after_deactivation_is_rejected(db_session: Session) -> None:
    _, (target, _) = seed_sport(db_session)
    user_id = make_player(db_session, target.id)
    service = MatchmakingService(db_session)
    service.cancel_waiting_for_formats([target.id], now=NOW)
    target.active = False
    db_session.flush()

    with pytest.raises(InvalidFormat):
        service.enqueue(user_id, target.id, now=NOW)


def test_check_constraint_accepts_format_deactivated(db_session: Session) -> None:
    """A constraint do modelo (SQLite) aceita o novo motivo com ``closed_at``."""

    _, (target,) = seed_sport(db_session, team_sizes=(2,))
    entry = enqueue(db_session, target.id)
    entry.status = "cancelled"
    entry.close_reason = "format_deactivated"
    entry.closed_at = NOW
    db_session.flush()

    stored = db_session.scalar(
        select(func.count())
        .select_from(QueueEntry)
        .where(QueueEntry.close_reason == "format_deactivated")
    )
    assert stored == 1
