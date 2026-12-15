"""Migração Q-94: ``close_reason = 'format_deactivated'`` no CHECK da fila.

Requer ``JOGA_TEST_DATABASE_URL`` (PostgreSQL descartável). Valida que o CHECK
``ck_queue_entries_close_reason_valid`` aceita o novo motivo, que a reversão
volta ao conjunto anterior (reclassificando as linhas) e que não sobrou drift
(``alembic check``).
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection

TEST_DATABASE_URL = os.environ.get("JOGA_TEST_DATABASE_URL")
SCHEMA = "deactivate_queue_migration_test"
BACKEND_ROOT = Path(__file__).resolve().parents[1]
PREVIOUS_REVISION = "3ba80004bdcb"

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


def _close_reason_check(connection: Connection) -> str:
    definition = connection.execute(
        text(
            "SELECT pg_get_constraintdef(c.oid) AS definition "
            "FROM pg_constraint c "
            "JOIN pg_class t ON t.oid = c.conrelid "
            "JOIN pg_namespace n ON n.oid = t.relnamespace "
            "WHERE n.nspname = :schema "
            "AND t.relname = 'queue_entries' "
            "AND c.conname = 'ck_queue_entries_close_reason_valid'"
        ),
        {"schema": SCHEMA},
    ).scalar_one()
    return str(definition)


def _seed_closed_entry(connection: Connection, close_reason: str) -> uuid.UUID:
    user_id = uuid.uuid4()
    sport_id = uuid.uuid4()
    format_id = uuid.uuid4()
    entry_id = uuid.uuid4()
    connection.execute(
        text(
            "INSERT INTO users (id, tag, status, created_at, updated_at) "
            "VALUES (:id, :tag, 'active', now(), now())"
        ),
        {"id": user_id, "tag": f"#{uuid.uuid4().hex[:3].upper()}"},
    )
    connection.execute(
        text(
            "INSERT INTO sports (id, slug, name, category, icon_key, sort_order, active, "
            "created_at) VALUES (:id, :slug, 'Q94', 'collective', 'icon-app-escudo', 0, "
            "true, now())"
        ),
        {"id": sport_id, "slug": f"q94-{uuid.uuid4().hex[:8]}"},
    )
    connection.execute(
        text(
            "INSERT INTO sport_formats (id, sport_id, slug, name, team_size, "
            "players_per_team, total_participants, play_minutes, break_minutes, "
            "duration_minutes, period_count, score_model, positions, version, active, "
            "created_at) VALUES (:id, :sport_id, :slug, 'Q94 2x2', 2, 5, 4, 50, 10, "
            "60, 1, 'sets_points', '[]', 1, true, now())"
        ),
        {"id": format_id, "sport_id": sport_id, "slug": f"q94-{uuid.uuid4().hex[:8]}"},
    )
    connection.execute(
        text(
            "INSERT INTO queue_entries (id, user_id, format_id, mode, court_preference, "
            "level, status, center_lat, center_lng, radius_km, created_at, updated_at, "
            "expires_at, closed_at, close_reason) VALUES (:id, :user_id, :format_id, "
            "'casual', 'ANY', 'intermediate', 'cancelled', -23.55, -46.63, 10, now(), "
            "now(), now(), now(), :close_reason)"
        ),
        {
            "id": entry_id,
            "user_id": user_id,
            "format_id": format_id,
            "close_reason": close_reason,
        },
    )
    connection.commit()
    return entry_id


def _close_reason_of(connection: Connection, entry_id: uuid.UUID) -> str | None:
    return connection.execute(
        text("SELECT close_reason FROM queue_entries WHERE id = :id"),
        {"id": entry_id},
    ).scalar_one()


def test_close_reason_accepts_format_deactivated_and_reverts(
    alembic_env: tuple[Config, Connection],
) -> None:
    config, connection = alembic_env

    command.upgrade(config, "head")
    connection.commit()

    definition = _close_reason_check(connection)
    assert "'format_deactivated'" in definition
    for reason in ("user_leave", "replaced", "expired"):
        assert f"'{reason}'" in definition
    assert "closed_at IS NOT NULL" in definition

    # O banco aceita a transição que o serviço de matchmaking grava.
    entry_id = _seed_closed_entry(connection, "format_deactivated")

    # A reversão reclassifica as linhas antes de restaurar o CHECK antigo.
    command.downgrade(config, PREVIOUS_REVISION)
    connection.commit()
    definition = _close_reason_check(connection)
    assert "'format_deactivated'" not in definition
    assert "'user_leave'" in definition
    assert _close_reason_of(connection, entry_id) == "replaced"

    command.upgrade(config, "head")
    connection.commit()
    assert "'format_deactivated'" in _close_reason_check(connection)
    command.check(config)
    connection.commit()
