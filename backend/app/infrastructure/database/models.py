"""Bootstrap explícito de todos os models ORM no metadata do SQLAlchemy.

Processos standalone (scripts, workers e CLI) usam sessão/ORM sem passar pelo
FastAPI. As FKs entre módulos só resolvem no mapper quando todas as tabelas
referenciadas foram importadas; carregar este módulo (ou chamar
``load_models()``) garante o grafo completo sem subir o app. Idempotente.
"""

from __future__ import annotations

import importlib

MODEL_MODULES: tuple[str, ...] = (
    "app.modules.analytics.models",
    "app.modules.avatar.models",
    "app.modules.bookings.models",
    "app.modules.catalog_v2.models",
    "app.modules.chat.models",
    "app.modules.clans.models",
    "app.modules.closed_lobbies.models",
    "app.modules.email.models",
    "app.modules.finance.models",
    "app.modules.fiscal.models",
    "app.modules.geo.models",
    "app.modules.idempotency.models",
    "app.modules.identity.models",
    "app.modules.ledger.models",
    "app.modules.legal.models",
    "app.modules.lobby_keys.models",
    "app.modules.matches.models",
    "app.modules.matchmaking.models",
    "app.modules.moderation.models",
    "app.modules.notifications.models",
    "app.modules.observability.models",
    "app.modules.op.models",
    "app.modules.organizations.models",
    "app.modules.outbox.models",
    "app.modules.passes.models",
    "app.modules.payments.models",
    "app.modules.pricing.models",
    "app.modules.privacy.models",
    "app.modules.profile.models",
    "app.modules.ratelimit.models",
    "app.modules.ratings.models",
    "app.modules.referrals.models",
    "app.modules.results.models",
    "app.modules.season.models",
    "app.modules.social.models",
    "app.modules.tickets.models",
    "app.modules.venue_trust.models",
    "app.modules.venues.models",
    "app.modules.visual.models",
)


def load_models() -> None:
    """Importa todos os módulos de models para registrar o metadata completo."""

    for module_name in MODEL_MODULES:
        importlib.import_module(module_name)
