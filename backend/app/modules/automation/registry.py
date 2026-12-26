"""Registro ordenado das rotinas do ciclo automático (Q-159).

A ordem é a de execução no worker ``workers.automatic_cycle`` e a mesma
exibida pelo endpoint administrativo de saúde. O worker registra cada rotina
com ``log_job`` no job ``cycle.<key>``; o ciclo inteiro usa ``cycle.run``.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

RunnerKind = Literal["cycle", "dedicated"]

CYCLE_JOB = "cycle.run"


@dataclass(frozen=True, slots=True)
class RoutineDefinition:
    key: str
    title: str
    job: str
    runner: RunnerKind = "cycle"


# Ordem de execução:
# 1. prazos de reserva liberam quadras/horários antes do matchmaking;
# 2. matchmaking forma lobbies/partidas com o que está livre;
# 3. partidas/resultados avançam prazos, check-in e rodadas;
# 4. MMR é aplicado às partidas finalizadas neste ciclo;
# 5. fechamento de temporada roda depois de resultados/MMR;
# 6. passe mensal e expiração de lotes;
# 7. webhooks pendentes são reprocessados antes de calcular repasses;
# 8. repasses vencidos são liberados;
# 9. suspensões vencidas são reativadas;
# 10. analytics drena por último os eventos gerados pelas rotinas anteriores.
CYCLE_ROUTINES: tuple[RoutineDefinition, ...] = (
    RoutineDefinition(
        "advance_bookings", "Reservas, presenças e reembolsos", "cycle.advance_bookings"
    ),
    RoutineDefinition("matchmaking", "Matchmaking", "cycle.matchmaking"),
    RoutineDefinition("advance_matches", "Partidas e resultados", "cycle.advance_matches"),
    RoutineDefinition("apply_ratings", "Aplicação de MMR", "cycle.apply_ratings"),
    RoutineDefinition("close_seasons", "Fechamento de temporada", "cycle.close_seasons"),
    RoutineDefinition(
        "deliver_pass_months", "Entrega mensal do passe", "cycle.deliver_pass_months"
    ),
    RoutineDefinition("retry_webhooks", "Retry de webhooks do PSP", "cycle.retry_webhooks"),
    RoutineDefinition("release_payments", "Repasses financeiros", "cycle.release_payments"),
    RoutineDefinition(
        "reactivate_suspensions",
        "Reativação de suspensões",
        "cycle.reactivate_suspensions",
    ),
    RoutineDefinition(
        "analytics_outbox", "Analytics (Outbox -> PostHog)", "cycle.analytics_outbox"
    ),
)

# Rotinas que continuam em processo dedicado no `deploy/start.sh`. Entram na
# saúde apenas como leitura do job já existente; o ciclo não as duplica.
DEDICATED_ROUTINES: tuple[RoutineDefinition, ...] = (
    RoutineDefinition(
        "notifications",
        "Avisos push (worker dedicado)",
        "notification.worker",
        "dedicated",
    ),
)

ALL_ROUTINES: tuple[RoutineDefinition, ...] = CYCLE_ROUTINES + DEDICATED_ROUTINES
ROUTINE_BY_KEY: dict[str, RoutineDefinition] = {item.key: item for item in ALL_ROUTINES}
CYCLE_JOB_NAMES: tuple[str, ...] = (CYCLE_JOB, *(item.job for item in CYCLE_ROUTINES))
ALL_JOB_NAMES: tuple[str, ...] = (
    CYCLE_JOB,
    *(item.job for item in ALL_ROUTINES),
)

__all__ = [
    "ALL_JOB_NAMES",
    "ALL_ROUTINES",
    "CYCLE_JOB",
    "CYCLE_JOB_NAMES",
    "CYCLE_ROUTINES",
    "DEDICATED_ROUTINES",
    "ROUTINE_BY_KEY",
    "RoutineDefinition",
    "RunnerKind",
]
