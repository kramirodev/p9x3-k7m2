"""season_items: categoria ``card`` para cards reais de perfil

Revision ID: d0c1e2f3a4b5
Revises: 4cb9a1d2e3f4
Create Date: 2026-12-15 00:00:00.000000

Decisão do dono (Q-88): a trilha nova de 11 níveis/2.400 XP premia cards reais
de perfil (``basquete``, ``praia-sunset``, ``futebol``, ``ceu-branco``,
``volei``, ``ceu-preto``) e a insígnia de fundador. O CHECK ``category_valid``
de ``season_items`` precisa aceitar ``card``.

Migração de constraint apenas: nenhuma coluna muda e nenhum dado da 2026-Q4 é
tocado. No downgrade, linhas com ``category = 'card'`` são removidas antes de
restaurar o CHECK antigo (as referências em ``player_items``/``season_track_levels``
são por código, sem FK, então a constraint não falha com histórico existente).
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "d0c1e2f3a4b5"
down_revision: str | Sequence[str] | None = "4cb9a1d2e3f4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CATEGORY_CHECK = "category IN ('accessory','emote','lobby_animation','entry_icon','badge','card')"
PREVIOUS_CATEGORY_CHECK = "category IN ('accessory','emote','lobby_animation','entry_icon','badge')"


def upgrade() -> None:
    op.drop_constraint(
        op.f("ck_season_items_category_valid"),
        "season_items",
        type_="check",
    )
    op.create_check_constraint(
        op.f("ck_season_items_category_valid"),
        "season_items",
        CATEGORY_CHECK,
    )


def downgrade() -> None:
    op.execute("DELETE FROM season_items WHERE category = 'card'")
    op.drop_constraint(
        op.f("ck_season_items_category_valid"),
        "season_items",
        type_="check",
    )
    op.create_check_constraint(
        op.f("ck_season_items_category_valid"),
        "season_items",
        PREVIOUS_CATEGORY_CHECK,
    )
