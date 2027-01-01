"""Q-203 / ADR 0098: schema v2 da base de quadras públicas.

Local (`venues`) é o único dono de endereço, bairro, município/UF, IBGE,
região, CEP, coordenadas, fuso, proveniência e nome de exibição.
`organization_venues` passa a ser só o anúncio/unidade publicada, apontando
para `venues`. Esportes viram N:N no nível do local (`venue_sports`), com
`venue_space_sports` como subconjunto por espaço na quadra privada.

Sem carga dos 4.317 locais (Q-204): apenas estrutura, constraints, triggers,
backfill seguro dos dados existentes e catálogo base de 64 esportes.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "q203a1b2c3d4"
down_revision: str | Sequence[str] | None = "a444b5c6d7e8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ACTIVE_SPORTS = frozenset({"futebol", "volei", "futevolei"})
ACTIVE_ICON_KEYS = {
    "futebol": "icon-sport-futebol-5x5",
    "volei": "icon-sport-volei-6x6",
    "futevolei": "icon-sport-futevolei-3x3",
}
ACTIVE_SORT_ORDER = {"futebol": 10, "volei": 20, "futevolei": 30}

# 64 esportes canônicos da pesquisa v2 (dataset_final.json / Modalidades).
# Categoria em português da pesquisa mapeada para o enum existente do catálogo
# (`collective`, `individual`, `racket`, `beach`); `is_beach` marca areia/praia.
CANONICAL_SPORTS: tuple[tuple[str, str, str], ...] = (
    ("futebol", "Futebol", "collective"),
    ("volei", "Vôlei", "collective"),
    ("basquete", "Basquete", "collective"),
    ("futsal", "Futsal", "collective"),
    ("volei_de_praia", "Vôlei de praia", "beach"),
    ("skate", "Skate", "individual"),
    ("futebol_de_areia", "Futebol de areia", "beach"),
    ("tenis", "Tênis", "racket"),
    ("handebol", "Handebol", "collective"),
    ("hipismo", "Hipismo", "individual"),
    ("fitness", "Fitness", "individual"),
    ("bocha", "Bocha", "individual"),
    ("atletismo", "Atletismo", "individual"),
    ("corrida", "Corrida", "individual"),
    ("tenis_de_praia", "Tênis de praia", "beach"),
    ("tenis_de_mesa", "Tênis de mesa", "racket"),
    ("beisebol", "Beisebol", "collective"),
    ("futevolei", "Futevôlei", "beach"),
    ("ginastica", "Ginástica", "individual"),
    ("patins", "Patins", "individual"),
    ("futebol_americano", "Futebol americano", "collective"),
    ("gateball", "Gateball", "individual"),
    ("badminton", "Badminton", "racket"),
    ("bmx", "BMX", "individual"),
    ("ciclismo", "Ciclismo", "individual"),
    ("natacao", "Natação", "individual"),
    ("turfe", "Turfe", "individual"),
    ("xadrez", "Xadrez", "individual"),
    ("yoga", "Yoga", "individual"),
    ("arco_e_flecha", "Arco e flecha", "individual"),
    ("futebol_de_mesa", "Futebol de mesa", "collective"),
    ("handebol_americano", "Handebol americano", "collective"),
    ("padel", "Padel", "racket"),
    ("queimada", "Queimada", "collective"),
    ("rugbi", "Rúgbi", "collective"),
    ("softbol", "Softbol", "collective"),
    ("voo_livre", "Voo livre", "individual"),
    ("10pin", "10pin", "collective"),
    ("aeromodelismo", "Aeromodelismo", "individual"),
    ("balestra", "Balestra", "individual"),
    ("caca", "Caca", "individual"),
    ("criquete", "Criquete", "collective"),
    ("crossfit", "Crossfit", "individual"),
    ("crossfut", "Crossfut", "individual"),
    ("dardos", "Dardos", "individual"),
    ("equitacao", "Equitação", "individual"),
    ("four_square", "Four Square", "collective"),
    ("freshnessball", "Freshnessball", "racket"),
    ("judo", "Judô", "individual"),
    ("karate", "Karatê", "individual"),
    ("malha", "Malha", "individual"),
    ("montaria_em_touros", "Montaria em touros", "individual"),
    ("motociclismo", "Motociclismo", "individual"),
    ("parapente", "Parapente", "individual"),
    ("pelota", "Pelota", "individual"),
    ("pickleball", "Pickleball", "racket"),
    ("rodeio", "Rodeio", "individual"),
    ("shuffleboard", "Shuffleboard", "individual"),
    ("socce", "Socce", "collective"),
    ("speedway", "Speedway", "individual"),
    ("stand_up_paddle", "Stand up paddle", "individual"),
    ("teqball", "Teqball", "collective"),
    ("tiro", "Tiro esportivo", "individual"),
    ("ultimate", "Ultimate frisbee", "collective"),
)

PLATFORM_PUBLIC_TRIGGER = "trg_organization_venues_public_platform"
AVAILABILITY_OVERLAP_TRIGGER = "trg_venue_availability_no_overlap"
JSON_TYPE = sa.JSON().with_variant(JSONB(astext_type=sa.Text()), "postgresql")


def _create_triggers() -> None:
    """Constraints entre tabelas e exclusão de janelas sobrepostas."""

    op.execute(
        """
        CREATE OR REPLACE FUNCTION organization_venue_public_platform_check()
        RETURNS trigger AS $$
        BEGIN
            IF NEW.is_public AND NOT EXISTS (
                SELECT 1 FROM organizations o
                WHERE o.id = NEW.organization_id AND o.is_platform = true
            ) THEN
                RAISE EXCEPTION 'organization_venues.is_public requires platform organization'
                    USING ERRCODE = 'check_violation';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        f"""
        CREATE TRIGGER {PLATFORM_PUBLIC_TRIGGER}
        BEFORE INSERT OR UPDATE OF is_public, organization_id ON organization_venues
        FOR EACH ROW EXECUTE FUNCTION organization_venue_public_platform_check()
        """
    )
    op.execute(
        """
        CREATE OR REPLACE FUNCTION venue_availability_no_overlap()
        RETURNS trigger AS $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM venue_availability va
                WHERE va.venue_space_id = NEW.venue_space_id
                  AND va.weekday = NEW.weekday
                  AND va.id <> NEW.id
                  AND va.start_time < NEW.end_time
                  AND va.end_time > NEW.start_time
            ) THEN
                RAISE EXCEPTION 'overlapping venue_availability window'
                    USING ERRCODE = 'exclusion_violation';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        f"""
        CREATE TRIGGER {AVAILABILITY_OVERLAP_TRIGGER}
        BEFORE INSERT OR UPDATE ON venue_availability
        FOR EACH ROW EXECUTE FUNCTION venue_availability_no_overlap()
        """
    )


def _drop_triggers() -> None:
    op.execute(f"DROP TRIGGER IF EXISTS {PLATFORM_PUBLIC_TRIGGER} ON organization_venues")
    op.execute(f"DROP TRIGGER IF EXISTS {AVAILABILITY_OVERLAP_TRIGGER} ON venue_availability")
    op.execute("DROP FUNCTION IF EXISTS organization_venue_public_platform_check()")
    op.execute("DROP FUNCTION IF EXISTS venue_availability_no_overlap()")


def upgrade() -> None:
    dialect = op.get_context().dialect.name

    # -- 1. venues: local canônico de endereço, território, fuso e proveniência
    op.alter_column("venues", "name", existing_type=sa.String(length=120), nullable=True)
    op.alter_column("venues", "city", existing_type=sa.String(length=120), nullable=True)
    op.alter_column("venues", "state", existing_type=sa.String(length=2), nullable=True)
    op.alter_column("venues", "lat", existing_type=sa.Float(), nullable=True)
    op.alter_column("venues", "lng", existing_type=sa.Float(), nullable=True)

    op.drop_constraint(op.f("ck_venues_lat_valid"), "venues", type_="check")
    op.drop_constraint(op.f("ck_venues_lng_valid"), "venues", type_="check")

    op.add_column("venues", sa.Column("display_name", sa.String(length=120), nullable=True))
    op.add_column("venues", sa.Column("name_osm", sa.String(length=120), nullable=True))
    op.add_column(
        "venues",
        sa.Column(
            "name_source",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'osm'"),
        ),
    )
    op.add_column("venues", sa.Column("bairro", sa.String(length=120), nullable=True))
    op.add_column("venues", sa.Column("municipio_ibge", sa.CHAR(length=7), nullable=True))
    op.add_column("venues", sa.Column("regiao", sa.String(length=40), nullable=True))
    op.add_column(
        "venues",
        sa.Column(
            "timezone",
            sa.String(length=64),
            nullable=False,
            server_default=sa.text("'America/Sao_Paulo'"),
        ),
    )
    op.add_column("venues", sa.Column("geocoding_source", sa.String(length=40), nullable=True))
    op.add_column("venues", sa.Column("geocoding_precision", sa.String(length=20), nullable=True))
    op.add_column("venues", sa.Column("geocoded_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("venues", sa.Column("source", sa.String(length=40), nullable=True))
    op.add_column("venues", sa.Column("source_id", sa.String(length=120), nullable=True))
    op.add_column("venues", sa.Column("source_url", sa.String(length=255), nullable=True))
    op.add_column("venues", sa.Column("collected_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("venues", sa.Column("confidence", sa.String(length=20), nullable=True))
    op.add_column("venues", sa.Column("evidence", sa.String(length=500), nullable=True))
    op.add_column("venues", sa.Column("raw_payload", JSON_TYPE, nullable=True))
    op.add_column(
        "venues",
        sa.Column(
            "merged_source_ids",
            JSON_TYPE,
            nullable=False,
            server_default=sa.text("'[]'"),
        ),
    )
    op.add_column("venues", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))

    # Backfill seguro antes das constraints novas: nomes placeholder da v1 viram
    # `name=NULL` + nome de exibição gerado, preservando o UUID da linha.
    op.execute(
        """
        UPDATE venues
        SET name_osm = NULL,
            name = NULL,
            name_source = 'generated',
            display_name = 'Quadra Pública — ' || COALESCE(NULLIF(city, ''), 'Brasil')
        WHERE name LIKE 'Espaço esportivo público sem nome (OSM %'
        """
    )
    op.execute(
        """
        UPDATE venues
        SET display_name = name
        WHERE display_name IS NULL AND name IS NOT NULL AND btrim(name) <> ''
        """
    )
    op.execute(
        """
        UPDATE venues
        SET display_name = 'Quadra Pública — ' || COALESCE(NULLIF(city, ''), 'Brasil')
        WHERE display_name IS NULL
        """
    )
    op.execute(
        """
        UPDATE venues
        SET source = 'osm',
            geocoding_precision = COALESCE(geocoding_precision, 'venue')
        WHERE source IS NULL AND display_name IS NOT NULL
        """
    )

    op.create_check_constraint("lat_valid", "venues", "lat IS NULL OR lat BETWEEN -90 AND 90")
    op.create_check_constraint("lng_valid", "venues", "lng IS NULL OR lng BETWEEN -180 AND 180")
    op.create_check_constraint("name_max_length", "venues", "name IS NULL OR length(name) <= 120")
    op.create_check_constraint(
        "display_name_max_length",
        "venues",
        "display_name IS NULL OR length(display_name) <= 120",
    )
    op.create_check_constraint(
        "address_max_length", "venues", "address IS NULL OR length(address) <= 200"
    )
    op.create_check_constraint(
        "bairro_max_length", "venues", "bairro IS NULL OR length(bairro) <= 120"
    )
    op.create_check_constraint("city_max_length", "venues", "city IS NULL OR length(city) <= 120")
    op.create_check_constraint("state_length", "venues", "state IS NULL OR length(state) = 2")
    op.create_check_constraint(
        "municipio_ibge_valid",
        "venues",
        "municipio_ibge IS NULL OR length(municipio_ibge) = 7",
    )
    op.create_check_constraint(
        "name_source_valid",
        "venues",
        "name_source IN ('osm', 'generated', 'official')",
    )
    op.create_check_constraint(
        "geocoding_precision_valid",
        "venues",
        "geocoding_precision IS NULL OR geocoding_precision IN "
        "('street', 'venue', 'approximate', 'manual')",
    )
    op.create_unique_constraint("uq_venues_source_source_id", "venues", ["source", "source_id"])
    op.create_index("ix_venues_deleted_at", "venues", ["deleted_at"])

    # -- 2. organization_venues: backfill e remoção da localização duplicada
    if dialect == "postgresql":
        # Um `venues` por estabelecimento sem vínculo, sem heurística de match.
        op.execute(
            """
            DO $$
            DECLARE
                ov RECORD;
                new_venue_id uuid;
            BEGIN
                FOR ov IN SELECT * FROM organization_venues WHERE venue_id IS NULL LOOP
                    INSERT INTO venues (
                        id, name, display_name, name_source, kind, city, state, cep, address,
                        lat, lng, active, timezone, geocoding_source, geocoding_precision,
                        geocoded_at, source, created_at
                    )
                    VALUES (
                        gen_random_uuid(), ov.name, ov.name, 'official',
                        CASE WHEN ov.is_public THEN 'public' ELSE 'private' END,
                        ov.city, ov.state, ov.postal_code, ov.address_line,
                        ov.latitude, ov.longitude, true, ov.timezone,
                        ov.geocoding_source, ov.geocoding_precision, ov.geocoded_at,
                        'manual', ov.created_at
                    )
                    RETURNING id INTO new_venue_id;
                    UPDATE organization_venues SET venue_id = new_venue_id WHERE id = ov.id;
                END LOOP;
            END;
            $$ LANGUAGE plpgsql
            """
        )
    op.execute(
        """
        UPDATE venues v
        SET city = COALESCE(v.city, ov.city),
            state = COALESCE(v.state, ov.state),
            cep = COALESCE(v.cep, ov.postal_code),
            address = COALESCE(v.address, ov.address_line),
            lat = COALESCE(v.lat, ov.latitude),
            lng = COALESCE(v.lng, ov.longitude),
            timezone = COALESCE(v.timezone, ov.timezone),
            geocoding_source = COALESCE(v.geocoding_source, ov.geocoding_source),
            geocoding_precision = COALESCE(v.geocoding_precision, ov.geocoding_precision),
            geocoded_at = COALESCE(v.geocoded_at, ov.geocoded_at)
        FROM organization_venues ov
        WHERE ov.venue_id = v.id
        """
    )
    op.alter_column(
        "organization_venues",
        "venue_id",
        existing_type=sa.Uuid(),
        nullable=False,
    )
    op.drop_constraint(
        op.f("fk_organization_venues_venue_id_venues"),
        "organization_venues",
        type_="foreignkey",
    )
    op.create_foreign_key(
        "fk_organization_venues_venue_id_venues",
        "organization_venues",
        "venues",
        ["venue_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.drop_constraint(
        op.f("ck_organization_venues_latitude_valid"), "organization_venues", type_="check"
    )
    op.drop_constraint(
        op.f("ck_organization_venues_longitude_valid"), "organization_venues", type_="check"
    )
    op.drop_constraint(
        op.f("ck_organization_venues_geocoding_precision_valid"),
        "organization_venues",
        type_="check",
    )
    for column in (
        "name",
        "city",
        "state",
        "address_line",
        "latitude",
        "longitude",
        "postal_code",
        "geocoding_source",
        "geocoding_precision",
        "geocoded_at",
        "timezone",
    ):
        op.drop_column("organization_venues", column)

    # -- 3. sports: 64 esportes canônicos, reaproveitando linhas existentes
    op.add_column(
        "sports",
        sa.Column(
            "is_beach",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    sports_table = sa.table(
        "sports",
        sa.column("id", sa.Uuid()),
        sa.column("slug", sa.String()),
        sa.column("name", sa.String()),
        sa.column("category", sa.String()),
        sa.column("icon_key", sa.String()),
        sa.column("sort_order", sa.Integer()),
        sa.column("active", sa.Boolean()),
        sa.column("is_beach", sa.Boolean()),
    )
    connection = op.get_bind()
    for index, (slug, name, category) in enumerate(CANONICAL_SPORTS):
        active = slug in ACTIVE_SPORTS
        existing = connection.execute(
            sa.select(sports_table.c.id, sports_table.c.icon_key).where(sports_table.c.slug == slug)
        ).first()
        values = {
            "name": name,
            "category": category,
            "sort_order": ACTIVE_SORT_ORDER.get(slug, 100 + index),
            "active": active,
            "is_beach": category == "beach",
        }
        if existing is None:
            op.bulk_insert(
                sports_table,
                [
                    {
                        "id": uuid.uuid4(),
                        "slug": slug,
                        "icon_key": ACTIVE_ICON_KEYS.get(slug, "icon-app-escudo"),
                        **values,
                    }
                ],
            )
        else:
            connection.execute(
                sa.update(sports_table)
                .where(sports_table.c.id == existing.id)
                .values(
                    **values,
                    icon_key=ACTIVE_ICON_KEYS.get(slug, existing.icon_key or "icon-app-escudo"),
                )
            )

    # -- 4. venue_sports (N:N no local) e venue_space_sports (por espaço)
    if dialect == "postgresql":
        op.rename_table("venue_sports", "venue_space_sports")
        op.execute(
            "ALTER TABLE venue_space_sports RENAME CONSTRAINT pk_venue_sports "
            "TO pk_venue_space_sports"
        )
        op.execute(
            "ALTER TABLE venue_space_sports RENAME CONSTRAINT uq_venue_sports_space_sport "
            "TO uq_venue_space_sports_space_sport"
        )
        op.execute(
            "ALTER TABLE venue_space_sports RENAME CONSTRAINT "
            "fk_venue_sports_venue_space_id_venue_spaces "
            "TO fk_venue_space_sports_venue_space_id_venue_spaces"
        )
        op.execute(
            "ALTER TABLE venue_space_sports RENAME CONSTRAINT fk_venue_sports_sport_id_sports "
            "TO fk_venue_space_sports_sport_id_sports"
        )
        op.execute("ALTER INDEX ix_venue_sports_sport_id RENAME TO ix_venue_space_sports_sport_id")
    else:
        # SQLite (testes de modelo via create_all; migração Alembic roda em Postgres)
        op.rename_table("venue_sports", "venue_space_sports")

    op.create_table(
        "venue_sports",
        sa.Column("venue_id", sa.Uuid(), nullable=False),
        sa.Column("sport_id", sa.Uuid(), nullable=False),
        sa.Column("source_sport_raw", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(
            ["venue_id"], ["venues.id"], name="fk_venue_sports_venue_id_venues", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["sport_id"], ["sports.id"], name="fk_venue_sports_sport_id_sports", ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("venue_id", "sport_id", name="pk_venue_sports"),
    )
    op.create_index("ix_venue_sports_sport_id", "venue_sports", ["sport_id"])
    op.execute(
        """
        INSERT INTO venue_sports (venue_id, sport_id, source_sport_raw)
        SELECT DISTINCT ov.venue_id, vss.sport_id, NULL
        FROM venue_space_sports vss
        JOIN venue_spaces vs ON vs.id = vss.venue_space_id
        JOIN organization_venues ov ON ov.id = vs.organization_venue_id
        """
    )

    # -- 5. venue_spaces: preço canônico só em venue_availability
    op.drop_constraint(op.f("ck_venue_spaces_price_non_negative"), "venue_spaces", type_="check")
    op.drop_column("venue_spaces", "price_cents")

    # -- 6. venue_availability: origem, texto bruto e status do horário
    op.add_column(
        "venue_availability",
        sa.Column(
            "schedule_source",
            sa.String(length=40),
            nullable=False,
            server_default=sa.text("'manual'"),
        ),
    )
    op.add_column(
        "venue_availability", sa.Column("raw_opening_hours", sa.String(length=500), nullable=True)
    )
    op.add_column(
        "venue_availability",
        sa.Column(
            "horario_status",
            sa.String(length=30),
            nullable=False,
            server_default=sa.text("'ok'"),
        ),
    )
    op.add_column(
        "venue_availability",
        sa.Column(
            "is_presumed",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "venue_availability", sa.Column("horario_obs", sa.String(length=500), nullable=True)
    )
    op.create_check_constraint(
        "schedule_source_valid",
        "venue_availability",
        "schedule_source IN ('osm_explicito', 'presumido_sem_horario_osm', 'oficial', 'manual')",
    )
    op.create_check_constraint(
        "horario_status_valid",
        "venue_availability",
        "horario_status IN ('ok', 'presumido_dia_inteiro', 'nao_convertivel')",
    )

    if dialect == "postgresql":
        _create_triggers()


def downgrade() -> None:
    dialect = op.get_context().dialect.name
    if dialect == "postgresql":
        _drop_triggers()

    op.drop_constraint(
        op.f("ck_venue_availability_horario_status_valid"), "venue_availability", type_="check"
    )
    op.drop_constraint(
        op.f("ck_venue_availability_schedule_source_valid"), "venue_availability", type_="check"
    )
    for column in (
        "horario_obs",
        "is_presumed",
        "horario_status",
        "raw_opening_hours",
        "schedule_source",
    ):
        op.drop_column("venue_availability", column)

    op.add_column("venue_spaces", sa.Column("price_cents", sa.Integer(), nullable=True))
    op.execute(
        """
        UPDATE venue_spaces vs
        SET price_cents = (
            SELECT MIN(va.price_cents) FROM venue_availability va
            WHERE va.venue_space_id = vs.id
        )
        """
    )
    op.create_check_constraint(
        "price_non_negative",
        "venue_spaces",
        "price_cents IS NULL OR price_cents >= 0",
    )

    op.drop_table("venue_sports")
    if dialect == "postgresql":
        op.execute(
            "ALTER TABLE venue_space_sports RENAME CONSTRAINT pk_venue_space_sports "
            "TO pk_venue_sports"
        )
        op.execute(
            "ALTER TABLE venue_space_sports RENAME CONSTRAINT "
            "uq_venue_space_sports_space_sport TO uq_venue_sports_space_sport"
        )
        op.execute(
            "ALTER TABLE venue_space_sports RENAME CONSTRAINT "
            "fk_venue_space_sports_venue_space_id_venue_spaces "
            "TO fk_venue_sports_venue_space_id_venue_spaces"
        )
        op.execute(
            "ALTER TABLE venue_space_sports RENAME CONSTRAINT "
            "fk_venue_space_sports_sport_id_sports TO fk_venue_sports_sport_id_sports"
        )
        op.execute("ALTER INDEX ix_venue_space_sports_sport_id RENAME TO ix_venue_sports_sport_id")
    op.rename_table("venue_space_sports", "venue_sports")

    inactive_slugs = ", ".join(
        f"'{slug}'" for slug, _, _ in CANONICAL_SPORTS if slug not in ACTIVE_SPORTS
    )
    op.execute(
        f"""
        DELETE FROM venue_sports WHERE sport_id IN (
            SELECT id FROM sports WHERE slug IN ({inactive_slugs})
        )
        """
    )
    op.execute(f"DELETE FROM sports WHERE slug IN ({inactive_slugs})")
    op.execute("UPDATE sports SET active = false WHERE slug = 'futevolei'")
    op.drop_column("sports", "is_beach")

    # Recria colunas de localização em organization_venues a partir de venues.
    op.add_column(
        "organization_venues",
        sa.Column("name", sa.String(length=120), nullable=True),
    )
    op.add_column("organization_venues", sa.Column("city", sa.String(length=120), nullable=True))
    op.add_column("organization_venues", sa.Column("state", sa.String(length=2), nullable=True))
    op.add_column(
        "organization_venues", sa.Column("address_line", sa.String(length=200), nullable=True)
    )
    op.add_column("organization_venues", sa.Column("latitude", sa.Float(), nullable=True))
    op.add_column("organization_venues", sa.Column("longitude", sa.Float(), nullable=True))
    op.add_column(
        "organization_venues", sa.Column("postal_code", sa.String(length=8), nullable=True)
    )
    op.add_column(
        "organization_venues", sa.Column("geocoding_source", sa.String(length=40), nullable=True)
    )
    op.add_column(
        "organization_venues", sa.Column("geocoding_precision", sa.String(length=20), nullable=True)
    )
    op.add_column(
        "organization_venues",
        sa.Column("geocoded_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "organization_venues",
        sa.Column(
            "timezone",
            sa.String(length=64),
            nullable=False,
            server_default=sa.text("'America/Sao_Paulo'"),
        ),
    )
    op.execute(
        """
        UPDATE organization_venues ov
        SET name = v.display_name,
            city = v.city,
            state = v.state,
            address_line = v.address,
            latitude = v.lat,
            longitude = v.lng,
            postal_code = v.cep,
            geocoding_source = v.geocoding_source,
            geocoding_precision = v.geocoding_precision,
            geocoded_at = v.geocoded_at,
            timezone = v.timezone
        FROM venues v
        WHERE v.id = ov.venue_id
        """
    )
    op.execute("UPDATE organization_venues SET name = '' WHERE name IS NULL")
    op.alter_column(
        "organization_venues", "name", existing_type=sa.String(length=120), nullable=False
    )
    op.create_check_constraint(
        "latitude_valid",
        "organization_venues",
        "latitude IS NULL OR latitude BETWEEN -90 AND 90",
    )
    op.create_check_constraint(
        "longitude_valid",
        "organization_venues",
        "longitude IS NULL OR longitude BETWEEN -180 AND 180",
    )
    op.create_check_constraint(
        "geocoding_precision_valid",
        "organization_venues",
        "geocoding_precision IS NULL OR geocoding_precision IN "
        "('street', 'venue', 'approximate', 'manual')",
    )
    op.drop_constraint(
        op.f("fk_organization_venues_venue_id_venues"),
        "organization_venues",
        type_="foreignkey",
    )
    op.create_foreign_key(
        "fk_organization_venues_venue_id_venues",
        "organization_venues",
        "venues",
        ["venue_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.alter_column("organization_venues", "venue_id", existing_type=sa.Uuid(), nullable=True)

    op.drop_index("ix_venues_deleted_at", table_name="venues")
    op.drop_constraint(op.f("uq_venues_source_source_id"), "venues", type_="unique")
    for name in (
        op.f("ck_venues_geocoding_precision_valid"),
        op.f("ck_venues_name_source_valid"),
        op.f("ck_venues_municipio_ibge_valid"),
        op.f("ck_venues_state_length"),
        op.f("ck_venues_city_max_length"),
        op.f("ck_venues_bairro_max_length"),
        op.f("ck_venues_address_max_length"),
        op.f("ck_venues_display_name_max_length"),
        op.f("ck_venues_name_max_length"),
        op.f("ck_venues_lat_valid"),
        op.f("ck_venues_lng_valid"),
    ):
        op.drop_constraint(name, "venues", type_="check")
    op.create_check_constraint("lat_valid", "venues", "lat BETWEEN -90 AND 90")
    op.create_check_constraint("lng_valid", "venues", "lng BETWEEN -180 AND 180")
    # O schema anterior exigia name/city/state/lat/lng não nulos; restaura
    # valores a partir do nome de exibição e de defaults explícitos (rollback).
    op.execute(
        """
        UPDATE venues
        SET name = COALESCE(name, display_name, 'Local esportivo'),
            city = COALESCE(city, ''),
            state = COALESCE(state, ''),
            lat = COALESCE(lat, 0),
            lng = COALESCE(lng, 0)
        WHERE name IS NULL OR city IS NULL OR state IS NULL OR lat IS NULL OR lng IS NULL
        """
    )
    for column in (
        "deleted_at",
        "merged_source_ids",
        "raw_payload",
        "evidence",
        "confidence",
        "collected_at",
        "source_url",
        "source_id",
        "source",
        "geocoded_at",
        "geocoding_precision",
        "geocoding_source",
        "timezone",
        "regiao",
        "municipio_ibge",
        "bairro",
        "name_source",
        "name_osm",
        "display_name",
    ):
        op.drop_column("venues", column)
    op.alter_column("venues", "name", existing_type=sa.String(length=120), nullable=False)
    op.alter_column("venues", "city", existing_type=sa.String(length=120), nullable=False)
    op.alter_column("venues", "state", existing_type=sa.String(length=2), nullable=False)
    op.alter_column("venues", "lat", existing_type=sa.Float(), nullable=False)
    op.alter_column("venues", "lng", existing_type=sa.Float(), nullable=False)
