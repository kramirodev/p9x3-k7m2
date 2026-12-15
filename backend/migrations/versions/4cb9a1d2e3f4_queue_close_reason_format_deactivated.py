"""fila: motivo de fechamento ``format_deactivated``

Revision ID: 4cb9a1d2e3f4
Revises: 3ba80004bdcb
Create Date: 2026-12-15 00:00:00.000000

Decisão do dono (Q-94): desativar um esporte ou formato no catálogo encerra as
buscas abertas daquele formato. As entradas ``waiting`` passam para
``cancelled`` com ``close_reason = 'format_deactivated'``; o CHECK
``close_reason_valid`` precisa aceitar o novo valor.

Migração de constraint apenas: nenhuma coluna muda e não há backfill. Entradas
``matched`` e lobbies/partidas formados continuam intocados.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "4cb9a1d2e3f4"
down_revision: str | Sequence[str] | None = "3ba80004bdcb"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CLOSE_REASON_CHECK = (
    "("
    "status IN ('waiting', 'matched')"
    " AND close_reason IS NULL AND closed_at IS NULL"
    ") OR ("
    "status IN ('cancelled', 'expired')"
    " AND ("
    "close_reason IS NULL"
    " OR ("
    "close_reason IN "
    "('user_leave', 'replaced', 'expired', 'format_deactivated')"
    " AND closed_at IS NOT NULL"
    ")"
    ")"
    ")"
)

PREVIOUS_CLOSE_REASON_CHECK = (
    "("
    "status IN ('waiting', 'matched')"
    " AND close_reason IS NULL AND closed_at IS NULL"
    ") OR ("
    "status IN ('cancelled', 'expired')"
    " AND ("
    "close_reason IS NULL"
    " OR ("
    "close_reason IN ('user_leave', 'replaced', 'expired')"
    " AND closed_at IS NOT NULL"
    ")"
    ")"
    ")"
)


def upgrade() -> None:
    op.drop_constraint(
        op.f("ck_queue_entries_close_reason_valid"),
        "queue_entries",
        type_="check",
    )
    op.create_check_constraint(
        op.f("ck_queue_entries_close_reason_valid"),
        "queue_entries",
        CLOSE_REASON_CHECK,
    )


def downgrade() -> None:
    # Antes de voltar ao CHECK antigo, as linhas fechadas por desativação
    # precisam de um motivo aceito: ``replaced`` é o mais próximo (a busca
    # deixou de existir sem ação do usuário) e preserva ``closed_at``.
    op.execute(
        "UPDATE queue_entries "
        "SET close_reason = 'replaced' "
        "WHERE close_reason = 'format_deactivated'"
    )
    op.drop_constraint(
        op.f("ck_queue_entries_close_reason_valid"),
        "queue_entries",
        type_="check",
    )
    op.create_check_constraint(
        op.f("ck_queue_entries_close_reason_valid"),
        "queue_entries",
        PREVIOUS_CLOSE_REASON_CHECK,
    )
