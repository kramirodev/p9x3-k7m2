"""lobby de matchmaking: quadra concreta escolhida pelo sistema

Revision ID: f7e6d5c4b3a2
Revises: c1a2b3c4d5e6
Create Date: 2026-12-26 00:00:00.000000

Aditiva e reversível (Q-154). O matchmaking passa a escolher a quadra
(``organization_venues`` + ``venue_spaces``) e amarrá-la ao lobby; os campos
são nulos para lobbies antigos/manuais sem quadra selecionada. ``venue_id``
legado (catálogo ``venues``) é preservado sem alteração.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f7e6d5c4b3a2"
down_revision: str | Sequence[str] | None = "c1a2b3c4d5e6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "lobbies",
        sa.Column("organization_venue_id", sa.Uuid(), nullable=True),
    )
    op.add_column(
        "lobbies",
        sa.Column("venue_space_id", sa.Uuid(), nullable=True),
    )
    op.create_foreign_key(
        op.f("fk_lobbies_organization_venue_id_organization_venues"),
        "lobbies",
        "organization_venues",
        ["organization_venue_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_foreign_key(
        op.f("fk_lobbies_venue_space_id_venue_spaces"),
        "lobbies",
        "venue_spaces",
        ["venue_space_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_check_constraint(
        op.f("ck_lobbies_court_pair_valid"),
        "lobbies",
        "(organization_venue_id IS NULL AND venue_space_id IS NULL) "
        "OR (organization_venue_id IS NOT NULL AND venue_space_id IS NOT NULL)",
    )
    op.create_index(
        "ix_lobbies_space_schedule",
        "lobbies",
        ["venue_space_id", "scheduled_start_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_lobbies_space_schedule", table_name="lobbies")
    op.drop_constraint(
        op.f("ck_lobbies_court_pair_valid"),
        "lobbies",
        type_="check",
    )
    op.drop_constraint(
        op.f("fk_lobbies_venue_space_id_venue_spaces"),
        "lobbies",
        type_="foreignkey",
    )
    op.drop_constraint(
        op.f("fk_lobbies_organization_venue_id_organization_venues"),
        "lobbies",
        type_="foreignkey",
    )
    op.drop_column("lobbies", "venue_space_id")
    op.drop_column("lobbies", "organization_venue_id")
