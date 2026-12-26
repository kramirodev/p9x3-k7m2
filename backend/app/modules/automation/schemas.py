"""Contrato de saúde do ciclo automático (Q-159)."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

RoutineStatus = Literal["finished", "failed", "timeout", "skipped", "running", "never"]
HealthStatus = Literal["ok", "attention"]
RunnerKind = Literal["cycle", "dedicated"]


class RoutineHealth(BaseModel):
    """Último estado conhecido de uma rotina, derivado de ``log_events``."""

    name: str
    title: str
    job: str
    runner: RunnerKind
    status: RoutineStatus
    last_event_at: datetime | None = None
    last_run_at: datetime | None = None
    duration_ms: int | None = None
    error_code: str | None = None
    stale: bool
    stale_after_seconds: int
    details: dict[str, Any] = Field(default_factory=dict)


class CycleHealth(BaseModel):
    """Resumo do último ciclo (job ``cycle.run``)."""

    job: str
    status: RoutineStatus
    last_event_at: datetime | None = None
    last_run_at: datetime | None = None
    duration_ms: int | None = None
    stale: bool
    stale_after_seconds: int
    details: dict[str, Any] = Field(default_factory=dict)


class AutomationHealthResponse(BaseModel):
    status: HealthStatus
    checked_at: datetime
    interval_seconds: int
    routine_timeout_seconds: int
    stale_after_seconds: int
    cycle: CycleHealth
    routines: list[RoutineHealth]


__all__ = [
    "AutomationHealthResponse",
    "CycleHealth",
    "HealthStatus",
    "RoutineHealth",
    "RoutineStatus",
    "RunnerKind",
]
