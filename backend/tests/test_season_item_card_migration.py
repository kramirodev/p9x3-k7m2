"""Migração Q-88: ``season_items.category`` aceita ``card``.

Requer ``JOGA_TEST_DATABASE_URL`` (PostgreSQL descartável). Valida que o CHECK
``ck_season_items_category_valid`` aceita a nova categoria, que linhas legadas
continuam válidas, que a reversão remove apenas os cards e volta ao conjunto
anterior e que não sobrou drift (``alembic check``).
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
from sqlalchemy.exc import IntegrityError

TEST_DATABASE_URL = os.environ.get("JOGA_TEST_DATABASE_URL")
SCHEMA = "season_item_card_migration_test"
BACKEND_ROOT = Path(__file__).resolve().parents[1]
PREVIOUS_REVISION = "4cb9a1d2e3f4"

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


def _category_check(connection: Connection) -> str:
    definition = connection.execute(
        text(
            "SELECT pg_get_constraintdef(c.oid) AS definition "
            "FROM pg_constraint c "
            "JOIN pg_class t ON t.oid = c.conrelid "
            "JOIN pg_namespace n ON n.oid = t.relnamespace "
            "WHERE n.nspname = :schema "
            "AND t.relname = 'season_items' "
            "AND c.conname = 'ck_season_items_category_valid'"
        ),
        {"schema": SCHEMA},
    ).scalar_one()
    return str(definition)


def _insert_item(connection: Connection, *, code: str, category: str) -> uuid.UUID:
    item_id = uuid.uuid4()
    connection.execute(
        text(
            "INSERT INTO season_items (id, season_id, code, name, category, artwork_ref, "
            "created_at) VALUES (:id, NULL, :code, :name, :category, :artwork_ref, now())"
        ),
        {
            "id": item_id,
            "code": code,
            "name": f"Item {code}",
            "category": category,
            "artwork_ref": f"cards/{code}",
        },
    )
    return item_id


def test_season_item_category_accepts_card_and_reverts(
    alembic_env: tuple[Config, Connection],
) -> None:
    config, connection = alembic_env

    command.upgrade(config, "head")
    connection.commit()

    definition = _category_check(connection)
    assert "'card'" in definition
    assert "'badge'" in definition
    assert "'accessory'" in definition

    # Categoria inválida continua barrada.
    with pytest.raises(IntegrityError):
        _insert_item(connection, code="item_invalido", category="invalida")
    connection.rollback()

    # Cards e categorias legadas convivem.
    card_id = _insert_item(connection, code="card_basquete", category="card")
    legacy_id = _insert_item(connection, code="legacy_item", category="accessory")
    connection.commit()

    # A reversão remove só os cards e preserva o restante do catálogo.
    command.downgrade(config, PREVIOUS_REVISION)
    connection.commit()
    definition = _category_check(connection)
    assert "'card'" not in definition
    assert "'accessory'" in definition
    remaining = set(
        connection.execute(
            text("SELECT id FROM season_items WHERE id IN (:a, :b)"),
            {
                "a": card_id,
                "b": legacy_id,
            },
        ).scalars()
    )
    assert remaining == {legacy_id}

    command.upgrade(config, "head")
    connection.commit()
    assert "'card'" in _category_check(connection)
    command.check(config)
    connection.commit()
