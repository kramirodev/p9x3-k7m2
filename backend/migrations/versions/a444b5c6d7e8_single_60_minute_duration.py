"""duração única de 60 minutos em todo o app

Revision ID: a444b5c6d7e8
Revises: f7e6d5c4b3a2
Create Date: 2026-12-27 00:00:00.000000

Decisão do dono (Q-193/#444): toda sessão (lobby, formato, partida e vaga de
quadra) tem 60 minutos fixos. A migração ajusta os dados existentes que
violam a regra e troca as constraints de duração para 60. É reversível na
estrutura (as constraints antigas voltam no downgrade); os dados migrados
permanecem em 60, que é válido também no schema anterior.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "a444b5c6d7e8"
down_revision: str | Sequence[str] | None = "f7e6d5c4b3a2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Normaliza formatos, vagas e lobbies abertos para 60 minutos."""
    # Formatos esportivos: total 60 e play + break = 60. Quando o jogo já passa
    # de 60, zera o intervalo; senão o intervalo completa os 60 minutos.
    op.execute(
        sa.text(
            """
            UPDATE sport_formats
            SET play_minutes = CASE WHEN play_minutes <= 60 THEN play_minutes ELSE 60 END,
                break_minutes = CASE WHEN play_minutes <= 60 THEN 60 - play_minutes ELSE 0 END,
                duration_minutes = 60
            WHERE duration_minutes <> 60
               OR play_minutes + break_minutes <> 60
            """
        )
    )
    op.create_check_constraint(
        op.f("ck_sport_formats_duration_60"),
        "sport_formats",
        "duration_minutes = 60",
    )

    # Vagas de quadra: toda janela vira vaga de 60 minutos.
    op.execute(
        sa.text(
            """
            UPDATE venue_availability
            SET slot_minutes = 60
            WHERE slot_minutes <> 60
            """
        )
    )
    op.drop_constraint(
        op.f("ck_venue_availability_slot_minutes_valid"),
        "venue_availability",
        type_="check",
    )
    op.create_check_constraint(
        op.f("ck_venue_availability_slot_minutes_valid"),
        "venue_availability",
        "slot_minutes = 60",
    )

    # Lobbies abertos existentes com mais de 60 minutos: encurta para 60 e
    # recalcula o término. Lobbies já encerrados/cancelados ficam como histórico.
    op.execute(
        sa.text(
            """
            UPDATE lobbies
            SET duration_minutes = 60,
                scheduled_end_at = scheduled_start_at + INTERVAL '60 minutes'
            WHERE status = 'scheduled'
              AND duration_minutes > 60
            """
        )
    )
    op.execute(
        sa.text(
            """
            UPDATE closed_lobbies
            SET duration_minutes = 60,
                scheduled_end_at = scheduled_start_at + INTERVAL '60 minutes'
            WHERE status <> 'CANCELLED'
              AND scheduled_end_at > now()
              AND duration_minutes > 60
            """
        )
    )


def downgrade() -> None:
    """Restaura as constraints anteriores (os dados ficam em 60 min)."""
    op.drop_constraint(
        op.f("ck_venue_availability_slot_minutes_valid"),
        "venue_availability",
        type_="check",
    )
    op.create_check_constraint(
        op.f("ck_venue_availability_slot_minutes_valid"),
        "venue_availability",
        "slot_minutes BETWEEN 15 AND 240",
    )
    op.drop_constraint(
        op.f("ck_sport_formats_duration_60"),
        "sport_formats",
        type_="check",
    )
