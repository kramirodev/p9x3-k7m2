"""Migração Q-193: duração única de 60 minutos (formatos, vagas e lobbies).

Requer ``JOGA_TEST_DATABASE_URL`` (PostgreSQL descartável). Valida a
normalização dos dados legados, as constraints novas, o downgrade e o
``alembic check`` sem drift.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.closed_lobbies.models import ClosedLobby
from app.modules.identity.models import User
from app.modules.matchmaking.models import Lobby
from app.modules.organizations.models import Organization
from app.modules.profile.models import SportFormat
from app.modules.venues.models import VenueSpace
from tests.migration_head import current_alembic_head

TEST_DATABASE_URL = os.environ.get("JOGA_TEST_DATABASE_URL")
SCHEMA = "q193_duration_migration_test"
BACKEND_ROOT = Path(__file__).resolve().parents[1]
PREVIOUS_REVISION = "f7e6d5c4b3a2"
HEAD_REVISION = current_alembic_head()

pytestmark = pytest.mark.skipif(
    not TEST_DATABASE_URL,
    reason="JOGA_TEST_DATABASE_URL não definido; teste de migração ignorado",
)


@pytest.fixture
def alembic_env() -> Iterator[tuple[Config, Connection]]:
    assert TEST_DATABASE_URL is not None
    admin_engine = create_engine(TEST_DATABASE_URL, pool_pre_ping=True)
    with admin_engine.begin() as connection:
        connection.execute(text(f"DROP SCHEMA IF EXISTS {SCHEMA} CASCADE"))
        connection.execute(text(f"CREATE SCHEMA {SCHEMA}"))

    engine = create_engine(TEST_DATABASE_URL, pool_pre_ping=True)
    connection = engine.connect()
    connection.execute(text(f"SET search_path TO {SCHEMA}, public, extensions"))
    connection.commit()

    config = Config(str(BACKEND_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_ROOT / "migrations"))
    config.attributes["connection"] = connection
    config.attributes["version_table_schema"] = SCHEMA
    try:
        yield config, connection
    finally:
        connection.close()
        engine.dispose()
        with admin_engine.begin() as admin_connection:
            admin_connection.execute(text(f"DROP SCHEMA IF EXISTS {SCHEMA} CASCADE"))
        admin_engine.dispose()


def _constraint_def(connection: Connection, table: str, name: str) -> str | None:
    return connection.scalar(
        text(
            "SELECT pg_get_constraintdef(c.oid) AS definition "
            "FROM pg_constraint c "
            "JOIN pg_class t ON t.oid = c.conrelid "
            "JOIN pg_namespace n ON n.oid = t.relnamespace "
            "WHERE n.nspname = :schema "
            "AND t.relname = :table "
            "AND c.conname = :name"
        ),
        {"schema": SCHEMA, "table": table, "name": name},
    )


def _seed_legacy(connection: Connection) -> dict[str, uuid.UUID]:
    now = datetime.now(UTC)
    start = now + timedelta(days=1)
    ids: dict[str, uuid.UUID] = {}

    with Session(connection) as session:
        user = User(status="active")
        session.add(user)
        session.flush()
        ids["user"] = user.id

        # Seed com SQL bruto: este teste roda sobre o schema antigo (f7e6d5c4b3a2),
        # anterior às colunas Q-203 (`sports.is_beach`, `venues`, etc.).
        sport_id = uuid.uuid4()
        connection.execute(
            text(
                "INSERT INTO sports (id, slug, name, active, category, icon_key, sort_order) "
                "VALUES (:id, 'q193', 'Q193', true, 'collective', 'icon-app-escudo', 0)"
            ),
            {"id": sport_id},
        )
        short = SportFormat(
            sport_id=sport_id,
            slug="q193-curto",
            name="Q193 curto",
            team_size=2,
            players_per_team=2,
            total_participants=4,
            play_minutes=45,
            break_minutes=0,
            duration_minutes=45,
            version=1,
            active=True,
        )
        long = SportFormat(
            sport_id=sport_id,
            slug="q193-longo",
            name="Q193 longo",
            team_size=2,
            players_per_team=2,
            total_participants=4,
            play_minutes=90,
            break_minutes=0,
            duration_minutes=90,
            version=1,
            active=True,
        )
        session.add_all([short, long])
        session.flush()
        ids["short"] = short.id
        ids["long"] = long.id

        organization = Organization(name="Q193 Arena")
        session.add(organization)
        session.flush()
        venue_id = uuid.uuid4()
        connection.execute(
            text(
                "INSERT INTO organization_venues "
                "(id, organization_id, name, city, state, latitude, longitude, "
                " timezone, is_public, status, created_at, updated_at) "
                "VALUES (:id, :organization_id, 'Q193', 'São Paulo', 'SP', -23.55, -46.63, "
                " 'America/Sao_Paulo', false, 'active', :now, :now)"
            ),
            {"id": venue_id, "organization_id": organization.id, "now": now},
        )
        space = VenueSpace(organization_venue_id=venue_id, name="Quadra Q193")
        session.add(space)
        session.flush()
        availability_id = uuid.uuid4()
        connection.execute(
            text(
                "INSERT INTO venue_availability "
                "(id, venue_space_id, weekday, start_time, end_time, price_cents, slot_minutes) "
                "VALUES (:id, :space_id, 1, '18:00', '22:00', 10000, 30)"
            ),
            {"id": availability_id, "space_id": space.id},
        )
        ids["availability"] = availability_id

        scheduled = Lobby(
            format_id=short.id,
            format_version=1,
            origin="matchmaking",
            mode="casual",
            status="scheduled",
            court_preference="ANY",
            scheduled_start_at=start,
            scheduled_end_at=start + timedelta(minutes=90),
            duration_minutes=90,
            center_lat=-23.55,
            center_lng=-46.63,
            radius_km=10,
            algorithm_version="q193",
        )
        cancelled = Lobby(
            format_id=short.id,
            format_version=1,
            origin="matchmaking",
            mode="casual",
            status="cancelled",
            court_preference="ANY",
            scheduled_start_at=start,
            scheduled_end_at=start + timedelta(minutes=90),
            duration_minutes=90,
            center_lat=-23.55,
            center_lng=-46.63,
            radius_km=10,
            algorithm_version="q193",
        )
        session.add_all([scheduled, cancelled])
        session.flush()
        ids["scheduled_lobby"] = scheduled.id
        ids["cancelled_lobby"] = cancelled.id

        def closed(status: str) -> ClosedLobby:
            return ClosedLobby(
                owner_id=user.id,
                format_id=short.id,
                format_version=1,
                court_type="PUBLIC",
                payment_split="OWNER_100",
                status=status,
                queue_join_mode="CLOSED",
                level="intermediate",
                scheduled_start_at=start,
                scheduled_end_at=start + timedelta(minutes=90),
                duration_minutes=90,
                min_players=2,
                max_players=4,
            )

        open_lobby = closed("OPEN")
        cancelled_lobby = closed("CANCELLED")
        session.add_all([open_lobby, cancelled_lobby])
        session.flush()
        ids["open_closed_lobby"] = open_lobby.id
        ids["cancelled_closed_lobby"] = cancelled_lobby.id
        session.commit()

    return ids


def test_single_60_minute_migration_updates_data_and_constraints(
    alembic_env: tuple[Config, Connection],
) -> None:
    config, connection = alembic_env

    command.upgrade(config, PREVIOUS_REVISION)
    connection.commit()
    ids = _seed_legacy(connection)

    command.upgrade(config, "head")
    connection.commit()
    assert connection.scalar(text("SELECT version_num FROM alembic_version")) == HEAD_REVISION

    short = connection.execute(
        text(
            "SELECT play_minutes, break_minutes, duration_minutes FROM sport_formats WHERE id = :id"
        ),
        {"id": ids["short"]},
    ).one()
    assert tuple(short) == (45, 15, 60)
    long = connection.execute(
        text(
            "SELECT play_minutes, break_minutes, duration_minutes FROM sport_formats WHERE id = :id"
        ),
        {"id": ids["long"]},
    ).one()
    assert tuple(long) == (60, 0, 60)
    seeded = connection.execute(
        text(
            "SELECT play_minutes, break_minutes, duration_minutes "
            "FROM sport_formats WHERE slug = 'futevolei-3x3'"
        )
    ).one()
    assert tuple(seeded) == (45, 15, 60)

    assert (
        connection.scalar(
            text("SELECT slot_minutes FROM venue_availability WHERE id = :id"),
            {"id": ids["availability"]},
        )
        == 60
    )

    scheduled = connection.execute(
        text(
            "SELECT duration_minutes, scheduled_start_at, scheduled_end_at "
            "FROM lobbies WHERE id = :id"
        ),
        {"id": ids["scheduled_lobby"]},
    ).one()
    assert scheduled.duration_minutes == 60
    assert scheduled.scheduled_end_at - scheduled.scheduled_start_at == timedelta(minutes=60)
    assert (
        connection.scalar(
            text("SELECT duration_minutes FROM lobbies WHERE id = :id"),
            {"id": ids["cancelled_lobby"]},
        )
        == 90
    )

    open_closed = connection.execute(
        text(
            "SELECT duration_minutes, scheduled_start_at, scheduled_end_at "
            "FROM closed_lobbies WHERE id = :id"
        ),
        {"id": ids["open_closed_lobby"]},
    ).one()
    assert open_closed.duration_minutes == 60
    assert open_closed.scheduled_end_at - open_closed.scheduled_start_at == timedelta(minutes=60)
    assert (
        connection.scalar(
            text("SELECT duration_minutes FROM closed_lobbies WHERE id = :id"),
            {"id": ids["cancelled_closed_lobby"]},
        )
        == 90
    )

    slot_constraint = _constraint_def(
        connection, "venue_availability", "ck_venue_availability_slot_minutes_valid"
    )
    assert slot_constraint is not None
    assert "60" in slot_constraint
    assert "240" not in slot_constraint
    format_constraint = _constraint_def(connection, "sport_formats", "ck_sport_formats_duration_60")
    assert format_constraint is not None
    assert "60" in format_constraint
    command.check(config)
    connection.commit()

    with pytest.raises(IntegrityError):
        with connection.begin_nested():
            connection.execute(
                text("UPDATE venue_availability SET slot_minutes = 30 WHERE id = :id"),
                {"id": ids["availability"]},
            )
    with pytest.raises(IntegrityError):
        with connection.begin_nested():
            connection.execute(
                text("UPDATE sport_formats SET duration_minutes = 45 WHERE id = :id"),
                {"id": ids["short"]},
            )

    command.downgrade(config, PREVIOUS_REVISION)
    connection.commit()
    assert connection.scalar(text("SELECT version_num FROM alembic_version")) == PREVIOUS_REVISION
    reverted_slot = _constraint_def(
        connection, "venue_availability", "ck_venue_availability_slot_minutes_valid"
    )
    assert reverted_slot is not None
    assert "15" in reverted_slot and "240" in reverted_slot
    assert _constraint_def(connection, "sport_formats", "ck_sport_formats_duration_60") is None

    command.upgrade(config, "head")
    connection.commit()
    command.check(config)
