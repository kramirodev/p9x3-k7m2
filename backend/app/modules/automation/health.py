"""Leitura da saúde do ciclo automático a partir de ``log_events`` (Q-159).

Não cria tabela nova: o worker registra ``log_job`` por rotina (``cycle.<key>``)
e por ciclo (``cycle.run``); este módulo lê o evento mais recente de cada job e
devolve apenas status, horários, duração, tipo/código de erro e contadores
seguros. Mensagem livre, stack e detalhes aninhados não saem na resposta.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.modules.automation.registry import (
    ALL_ROUTINES,
    CYCLE_JOB,
    CYCLE_ROUTINES,
    RoutineDefinition,
)
from app.modules.automation.schemas import (
    AutomationHealthResponse,
    CycleHealth,
    HealthStatus,
    RoutineHealth,
    RoutineStatus,
)
from app.modules.identity.clock import ensure_utc, utcnow
from app.modules.observability.models import LogEvent
from app.modules.observability.redaction import redact_value

_EVENT_STATUS: dict[str, RoutineStatus] = {
    "started": "running",
    "finished": "finished",
    "failed": "failed",
    "timeout": "timeout",
    "skipped": "skipped",
}
_MESSAGE_SUFFIXES: tuple[tuple[str, RoutineStatus], ...] = (
    (" started", "running"),
    (" finished", "finished"),
    (" failed", "failed"),
    (" timeout", "timeout"),
    (" skipped", "skipped"),
)
_SAFE_DETAIL_KEYS = 20
_SAFE_DETAIL_CHARS = 120
_DROPPED_DETAIL_KEYS = frozenset({"message", "stack", "traceback", "error", "exception", "details"})


def _latest_event(session: Session, job: str) -> LogEvent | None:
    return session.scalars(
        select(LogEvent)
        .where(LogEvent.category == "job", LogEvent.module == job)
        .order_by(LogEvent.occurred_at.desc())
        .limit(1)
    ).first()


def _event_status(event: LogEvent) -> RoutineStatus:
    details = event.details if isinstance(event.details, dict) else {}
    raw = details.get("status")
    if not isinstance(raw, str):
        message = event.message or ""
        raw = next(
            (suffix.strip() for suffix, _ in _MESSAGE_SUFFIXES if message.endswith(suffix)),
            None,
        )
    if raw is None:
        return "failed"
    return _EVENT_STATUS.get(raw, "failed")


def _safe_details(value: Any) -> dict[str, Any]:
    """Mantém só escalares curtos; nunca devolve listas, dicts ou texto longo."""

    if not isinstance(value, dict):
        return {}
    redacted = redact_value(value)
    if not isinstance(redacted, dict):
        return {}
    safe: dict[str, Any] = {}
    for key, item in list(redacted.items())[:_SAFE_DETAIL_KEYS]:
        name = str(key)[:40]
        if name.lower() in _DROPPED_DETAIL_KEYS:
            continue
        if item is None or isinstance(item, bool | int | float):
            safe[name] = item
        elif isinstance(item, str):
            safe[name] = item[:_SAFE_DETAIL_CHARS]
    return safe


def _error_code(event: LogEvent, status: RoutineStatus, details: dict[str, Any]) -> str | None:
    if event.error_code:
        return event.error_code
    if status in {"failed", "timeout", "skipped"}:
        reason = details.get("reason")
        if isinstance(reason, str):
            return reason
        if status == "timeout":
            return "timeout"
    return None


def _age_seconds(moment: datetime, occurred_at: datetime) -> float:
    return max(0.0, (moment - occurred_at).total_seconds())


def _routine_health(
    session: Session,
    definition: RoutineDefinition,
    *,
    moment: datetime,
    stale_after_seconds: int,
) -> RoutineHealth:
    event = _latest_event(session, definition.job)
    if event is None:
        return RoutineHealth(
            name=definition.key,
            title=definition.title,
            job=definition.job,
            runner=definition.runner,
            status="never",
            last_event_at=None,
            last_run_at=None,
            duration_ms=None,
            error_code=None,
            stale=True,
            stale_after_seconds=stale_after_seconds,
            details={},
        )
    status = _event_status(event)
    occurred_at = ensure_utc(event.occurred_at)
    details = _safe_details(event.details)
    stale = _age_seconds(moment, occurred_at) > stale_after_seconds
    return RoutineHealth(
        name=definition.key,
        title=definition.title,
        job=definition.job,
        runner=definition.runner,
        status=status,
        last_event_at=occurred_at,
        last_run_at=None if status == "running" else occurred_at,
        duration_ms=event.duration_ms,
        error_code=_error_code(event, status, details),
        stale=stale,
        stale_after_seconds=stale_after_seconds,
        details=details,
    )


def _cycle_health(
    session: Session,
    *,
    moment: datetime,
    stale_after_seconds: int,
) -> CycleHealth:
    event = _latest_event(session, CYCLE_JOB)
    if event is None:
        return CycleHealth(
            job=CYCLE_JOB,
            status="never",
            last_event_at=None,
            last_run_at=None,
            duration_ms=None,
            stale=True,
            stale_after_seconds=stale_after_seconds,
            details={},
        )
    status = _event_status(event)
    occurred_at = ensure_utc(event.occurred_at)
    return CycleHealth(
        job=CYCLE_JOB,
        status=status,
        last_event_at=occurred_at,
        last_run_at=None if status == "running" else occurred_at,
        duration_ms=event.duration_ms,
        stale=_age_seconds(moment, occurred_at) > stale_after_seconds,
        stale_after_seconds=stale_after_seconds,
        details=_safe_details(event.details),
    )


def build_automation_health(
    session: Session,
    *,
    settings: Settings,
    now: datetime | None = None,
) -> AutomationHealthResponse:
    """Monta a visão de saúde do ciclo e das rotinas registradas."""

    moment = ensure_utc(now or utcnow())
    stale_after = settings.automation_cycle_stale_after_seconds
    cycle = _cycle_health(session, moment=moment, stale_after_seconds=stale_after)
    routines = [
        _routine_health(
            session,
            definition,
            moment=moment,
            stale_after_seconds=stale_after,
        )
        for definition in ALL_ROUTINES
    ]
    cycle_routines = {definition.key for definition in CYCLE_ROUTINES}
    routine_entries_ok = all(
        item.status == "finished" and not item.stale
        for item in routines
        if item.name in cycle_routines
    )
    overall: HealthStatus = (
        "ok"
        if cycle.status == "finished" and not cycle.stale and routine_entries_ok
        else "attention"
    )
    return AutomationHealthResponse(
        status=overall,
        checked_at=moment,
        interval_seconds=settings.automation_cycle_interval_seconds,
        routine_timeout_seconds=settings.automation_cycle_routine_timeout_seconds,
        stale_after_seconds=stale_after,
        cycle=cycle,
        routines=routines,
    )


__all__ = ["build_automation_health"]
