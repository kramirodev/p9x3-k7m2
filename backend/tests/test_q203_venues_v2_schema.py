"""Q-203 / ADR 0098: migração, constraints e triggers da base v2 (PostgreSQL).

Requer ``JOGA_TEST_DATABASE_URL`` (PostgreSQL descartável). Valida upgrade,
downgrade, re-upgrade, ``alembic check`` e as constraints/triggers novos com
dados legados representativos da v1.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError

BACKEND_ROOT = Path(__file__).resolve().parents[1]
PREVIOUS_REVISION = "a444b5c6d7e8"
HEAD_REVISION = "q203a1b2c3d4"
SCHEMA = "q203_v2_schema_test"
TEST_DATABASE_URL = os.environ.get("JOGA_TEST_DATABASE_URL")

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


def _seed_legacy(connection: Connection) -> dict[str, uuid.UUID]:
    ids: dict[str, uuid.UUID] = {}
    now = datetime.now(UTC)
    ids["futebol"] = uuid.UUID("11111111-1111-4111-8111-111111111111")
    ids["volei"] = uuid.UUID("22222222-2222-4222-8222-222222222222")
    ids["futebol_format"] = uuid.UUID("33333333-3333-4333-8333-333333333333")
    ids["venue"] = uuid.uuid4()
    ids["org"] = uuid.uuid4()
    ids["other_org"] = uuid.uuid4()
    ids["org_venue"] = uuid.uuid4()
    ids["orphan_org_venue"] = uuid.uuid4()
    ids["space"] = uuid.uuid4()
    ids["availability"] = uuid.uuid4()

    connection.execute(
        text(
            """
            INSERT INTO organizations (id, name, is_platform, status, payout_status)
            VALUES (:org, 'Arena Legacy', true, 'active', 'blocked'),
                   (:other_org, 'Arena Terceiros', false, 'active', 'pending')
            """
        ),
        {"org": ids["org"], "other_org": ids["other_org"]},
    )
    connection.execute(
        text(
            """
            INSERT INTO venues
                (id, name, kind, city, state, cep, address, lat, lng, active, created_at)
            VALUES
                (:venue, 'Espaço esportivo público sem nome (OSM way/1)', 'public',
                 'São Paulo', 'SP', '01001000', 'Rua A, 1', -23.55, -46.63, true, :now),
                (:other, 'Quadra Antiga', 'public',
                 'Rio de Janeiro', 'RJ', '20000000', 'Rua B, 2', -22.9, -43.2, true, :now)
            """
        ),
        {"venue": ids["venue"], "other": uuid.uuid4(), "now": now},
    )
    connection.execute(
        text(
            """
            INSERT INTO organization_venues
                (id, organization_id, venue_id, name, city, state, address_line,
                 postal_code, latitude, longitude, timezone, is_public, status,
                 created_at, updated_at)
            VALUES
                (:org_venue, :org, :venue, 'Espaço esportivo público sem nome (OSM way/1)',
                 'São Paulo', 'SP', 'Rua A, 1', '01001000', -23.55, -46.63,
                 'America/Sao_Paulo', true, 'active', :now, :now),
                (:orphan, :other_org, NULL, 'Arena Sem Local',
                 'Curitiba', 'PR', 'Rua C, 3', '80000000', -25.4, -49.2,
                 'America/Sao_Paulo', false, 'active', :now, :now)
            """
        ),
        {
            "org_venue": ids["org_venue"],
            "orphan": ids["orphan_org_venue"],
            "org": ids["org"],
            "other_org": ids["other_org"],
            "venue": ids["venue"],
            "now": now,
        },
    )
    connection.execute(
        text(
            """
            INSERT INTO venue_spaces
                (id, organization_venue_id, name, status, created_at, updated_at)
            VALUES (:space, :org_venue, 'Quadra 1', 'active', :now, :now)
            """
        ),
        {"space": ids["space"], "org_venue": ids["org_venue"], "now": now},
    )
    connection.execute(
        text(
            """
            INSERT INTO venue_sports (id, venue_space_id, sport_id, created_at)
            VALUES (:id, :space, :futebol, :now)
            """
        ),
        {"id": uuid.uuid4(), "space": ids["space"], "futebol": ids["futebol"], "now": now},
    )
    connection.execute(
        text(
            """
            INSERT INTO venue_availability
                (id, venue_space_id, weekday, start_time, end_time, price_cents, slot_minutes,
                 created_at, updated_at)
            VALUES (:id, :space, 1, '17:00', '23:00', 0, 60, :now, :now)
            """
        ),
        {"id": ids["availability"], "space": ids["space"], "now": now},
    )
    connection.commit()
    return ids


def _constraint_def(connection: Connection, table: str, name: str) -> str | None:
    return connection.scalar(
        text(
            "SELECT pg_get_constraintdef(c.oid) AS definition "
            "FROM pg_constraint c "
            "JOIN pg_class t ON t.oid = c.conrelid "
            "JOIN pg_namespace n ON n.oid = t.relnamespace "
            "WHERE n.nspname = :schema AND t.relname = :table AND c.conname = :name"
        ),
        {"schema": SCHEMA, "table": table, "name": name},
    )


def test_upgrade_downgrade_upgrade_and_constraints(
    alembic_env: tuple[Config, Connection],
) -> None:
    config, connection = alembic_env
    command.upgrade(config, PREVIOUS_REVISION)
    connection.commit()
    ids = _seed_legacy(connection)

    command.upgrade(config, HEAD_REVISION)
    connection.commit()
    assert connection.scalar(text("SELECT version_num FROM alembic_version")) == HEAD_REVISION

    # 64 esportes canônicos, 3 ativos; linhas antigas reaproveitadas pelo slug.
    assert connection.scalar(text("SELECT count(*) FROM sports")) == 64
    assert connection.scalar(text("SELECT count(*) FROM sports WHERE active")) == 3
    active_slugs = set(connection.scalars(text("SELECT slug FROM sports WHERE active")))
    assert active_slugs == {"futebol", "volei", "futevolei"}
    assert connection.scalar(text("SELECT count(*) FROM sports WHERE slug = 'futebol'")) == 1
    assert (
        connection.scalar(text("SELECT is_beach FROM sports WHERE slug = 'volei_de_praia'")) is True
    )

    # Local único dono do endereço/território/fuso/proveniência.
    venue_columns = set(
        connection.scalars(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = :schema AND table_name = 'venues'"
            ),
            {"schema": SCHEMA},
        )
    )
    assert {
        "bairro",
        "municipio_ibge",
        "regiao",
        "timezone",
        "geocoding_source",
        "geocoding_precision",
        "source",
        "source_id",
        "source_url",
        "collected_at",
        "confidence",
        "evidence",
        "raw_payload",
        "merged_source_ids",
        "name_osm",
        "name_source",
        "display_name",
        "deleted_at",
        "active",
        "kind",
        "lat",
        "lng",
    } <= venue_columns
    org_columns = set(
        connection.scalars(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = :schema AND table_name = 'organization_venues'"
            ),
            {"schema": SCHEMA},
        )
    )
    assert org_columns == {
        "id",
        "organization_id",
        "venue_id",
        "is_public",
        "status",
        "created_at",
        "updated_at",
    }
    # Backfill: estabelecimento sem vínculo ganhou um local canônico.
    assert (
        connection.scalar(text("SELECT count(*) FROM organization_venues WHERE venue_id IS NULL"))
        == 0
    )
    assert connection.scalar(text("SELECT count(*) FROM venues")) == 3
    # Placeholder v1 virou nome nulo + display_name gerado.
    row = connection.execute(
        text("SELECT name, name_source, display_name FROM venues WHERE id = :id"),
        {"id": ids["venue"]},
    ).one()
    assert row.name is None
    assert row.name_source == "generated"
    assert row.display_name == "Quadra Pública — São Paulo"

    # unique (source, source_id) e merged_source_ids.
    assert _constraint_def(connection, "venues", "uq_venues_source_source_id") is not None
    assert connection.scalar(text("SELECT merged_source_ids FROM venues LIMIT 1")) == []

    # venue_sports N:N no local; associação antiga preservada por espaço.
    assert _constraint_def(connection, "venue_sports", "pk_venue_sports") is not None
    assert (
        connection.scalar(
            text("SELECT count(*) FROM venue_sports WHERE venue_id = :id"),
            {"id": ids["venue"]},
        )
        == 1
    )
    assert connection.scalar(text("SELECT count(*) FROM venue_space_sports")) == 1
    assert "source_sport_raw" in set(
        connection.scalars(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = :schema AND table_name = 'venue_sports'"
            ),
            {"schema": SCHEMA},
        )
    )

    # venue_spaces.price_cents removido; horário presumido disponível.
    assert "price_cents" not in set(
        connection.scalars(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = :schema AND table_name = 'venue_spaces'"
            ),
            {"schema": SCHEMA},
        )
    )
    avail_columns = set(
        connection.scalars(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = :schema AND table_name = 'venue_availability'"
            ),
            {"schema": SCHEMA},
        )
    )
    assert {
        "schedule_source",
        "raw_opening_hours",
        "horario_status",
        "is_presumed",
        "horario_obs",
    } <= avail_columns

    # Constraints e triggers ativos.
    assert "price_cents >= 0" in (
        _constraint_def(
            connection, "venue_availability", "ck_venue_availability_price_non_negative"
        )
        or ""
    )
    assert "start_time < end_time" in (
        _constraint_def(connection, "venue_availability", "ck_venue_availability_time_order_valid")
        or ""
    )
    assert "weekday >= 1" in (
        _constraint_def(connection, "venue_availability", "ck_venue_availability_weekday_valid")
        or ""
    )
    assert "= 60" in (
        _constraint_def(
            connection, "venue_availability", "ck_venue_availability_slot_minutes_valid"
        )
        or ""
    )
    assert "<= 120" in (_constraint_def(connection, "venues", "ck_venues_name_max_length") or "")
    assert "<= 200" in (_constraint_def(connection, "venues", "ck_venues_address_max_length") or "")
    assert (
        connection.scalar(
            text(
                "SELECT count(*) FROM pg_trigger "
                "WHERE tgname = 'trg_organization_venues_public_platform' "
                "AND tgrelid = CAST(:table AS regclass)"
            ),
            {"table": f"{SCHEMA}.organization_venues"},
        )
        == 1
    )
    assert (
        connection.scalar(
            text(
                "SELECT count(*) FROM pg_trigger "
                "WHERE tgname = 'trg_venue_availability_no_overlap' "
                "AND tgrelid = CAST(:table AS regclass)"
            ),
            {"table": f"{SCHEMA}.venue_availability"},
        )
        == 1
    )

    command.check(config)
    connection.commit()

    # Tabelas vazias de roadmap permanecem.
    for table in (
        "venue_business_hours",
        "venue_closures",
        "venue_blackouts",
        "venue_photos",
        "venue_releases",
        "venue_trust_accounts",
        "venue_trust_events",
    ):
        assert (
            connection.scalar(
                text("SELECT to_regclass(:name) IS NOT NULL"),
                {"name": f"{SCHEMA}.{table}"},
            )
            is True
        )

    # Tentativas que violam constraints/triggers falham no banco.
    with pytest.raises(IntegrityError):
        with connection.begin_nested():
            connection.execute(
                text(
                    "INSERT INTO venue_availability "
                    "(id, venue_space_id, weekday, start_time, end_time, "
                    "price_cents, slot_minutes) "
                    "VALUES (:id, :space, 1, '22:00', '23:30', 0, 60)"
                ),
                {"id": uuid.uuid4(), "space": ids["space"]},
            )
    with pytest.raises(IntegrityError):
        with connection.begin_nested():
            connection.execute(
                text("UPDATE venue_availability SET price_cents = -1 WHERE id = :id"),
                {"id": ids["availability"]},
            )
    with pytest.raises(IntegrityError):
        with connection.begin_nested():
            connection.execute(
                text("INSERT INTO venue_sports (venue_id, sport_id) VALUES (:venue, :sport)"),
                {"venue": ids["venue"], "sport": ids["futebol"]},
            )
    with pytest.raises(IntegrityError):
        with connection.begin_nested():
            connection.execute(
                text("UPDATE organization_venues SET is_public = true WHERE id = :id"),
                {"id": ids["orphan_org_venue"]},
            )

    command.downgrade(config, PREVIOUS_REVISION)
    connection.commit()
    assert connection.scalar(text("SELECT version_num FROM alembic_version")) == PREVIOUS_REVISION
    assert connection.scalar(text("SELECT count(*) FROM sports")) == 3
    assert "city" in set(
        connection.scalars(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = :schema AND table_name = 'organization_venues'"
            ),
            {"schema": SCHEMA},
        )
    )

    command.upgrade(config, HEAD_REVISION)
    connection.commit()
    command.check(config)
    connection.commit()
