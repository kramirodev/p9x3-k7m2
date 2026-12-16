"""Passe de Elite: preço R$ 24,99 pela temporada inteira

Revision ID: c1a2b3c4d5e6
Revises: d0c1e2f3a4b5
Create Date: 2026-12-16 00:00:00.000000

Decisão do dono (Q-111): o Passe de Elite passa a custar R$ 24,99 no Pix pela
temporada inteira, com cartão 1x R$ 26,45 e 3x R$ 27,63 pelo gross-up vigente
da ADR 0079 §2 (4,99%/9,05% + provisão de 0,5%, arredondado para cima).

- Atualiza in-place as linhas de preço existentes do produto
  ``passe_temporada`` em todas as versões/linhas presentes em
  ``catalog_v2_prices``. A versão 2 do catálogo e a tabela de assinaturas não
  mudam: não há mudança de taxa, apenas de preço de tabela do passe. O
  histórico de compras permanece congelado em
  ``catalog_v2_season_passes.amount_cents``/``price_snapshot`` e em
  ``purchase_payments``; nenhuma linha de compra ou reembolso é alterada.
- Atualiza o rótulo do produto para deixar explícito que o pagamento é pela
  temporada inteira: "Passe de Elite" -> "Passe de Elite · temporada inteira".
- O downgrade restaura os preços anteriores (Pix 4.250, cartão 1x 4.497,
  cartão 3x 4.699) e o rótulo anterior ("Passe de Elite").
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op
from sqlalchemy import text

revision: str = "c1a2b3c4d5e6"
down_revision: str | Sequence[str] | None = "d0c1e2f3a4b5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PASS_CODE = "passe_temporada"
OLD_LABEL = "Passe de Elite"
NEW_LABEL = "Passe de Elite · temporada inteira"
OLD_PRICES: dict[tuple[str, int], int] = {
    ("pix", 1): 4_250,
    ("card", 1): 4_497,
    ("card", 3): 4_699,
}
NEW_PRICES: dict[tuple[str, int], int] = {
    ("pix", 1): 2_499,
    ("card", 1): 2_645,
    ("card", 3): 2_763,
}


def _apply_label(label: str) -> None:
    bind = op.get_bind()
    bind.execute(
        text("UPDATE catalog_v2_products SET label = :label WHERE code = :code"),
        {"label": label, "code": PASS_CODE},
    )


def _apply_prices(prices: dict[tuple[str, int], int]) -> None:
    bind = op.get_bind()
    for (payment_method, installments), amount_cents in prices.items():
        bind.execute(
            text(
                "UPDATE catalog_v2_prices "
                "SET amount_cents = :amount_cents "
                "WHERE payment_method = :payment_method "
                "AND installments = :installments "
                "AND product_id = ("
                "  SELECT id FROM catalog_v2_products WHERE code = :code"
                ")"
            ),
            {
                "amount_cents": amount_cents,
                "payment_method": payment_method,
                "installments": installments,
                "code": PASS_CODE,
            },
        )


def upgrade() -> None:
    _apply_prices(NEW_PRICES)
    _apply_label(NEW_LABEL)


def downgrade() -> None:
    _apply_prices(OLD_PRICES)
    _apply_label(OLD_LABEL)
