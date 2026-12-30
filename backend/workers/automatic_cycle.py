"""Ciclo automático das rotinas centrais do jogo (Q-159).

Roda como processo separado no mesmo container da API:

    python -m workers.automatic_cycle            # loop (padrão 300 s)
    python -m workers.automatic_cycle --once     # um ciclo e encerra

O worker só orquestra os scripts/serviços existentes, na ordem de
``app.modules.automation.registry.CYCLE_ROUTINES``. Cada rotina roda em sessão
própria, sequencialmente, com timeout; falha/timeout de uma não impede as
demais nem derruba API/Caddy. Um advisory lock impede dois ciclos simultâneos
(outro processo ou ``--once`` manual). Os logs de job guardam só status,
duração e contadores; mensagem de exceção/stack não vão para ``log_events``.
"""

from __future__ import annotations

import argparse
import logging
import signal
import threading
import time
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from dataclasses import dataclass, field
from datetime import datetime
from types import FrameType
from typing import Any

from sqlalchemy.engine import Connection, Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.infrastructure.database.engine import build_engine
from app.infrastructure.database.models import load_models
from app.modules.analytics.dispatcher import drain_analytics_outbox
from app.modules.analytics.drain_lock import analytics_drain_lock
from app.modules.analytics.posthog import build_posthog_sender
from app.modules.automation.lock import automation_cycle_lock
from app.modules.automation.registry import CYCLE_JOB, CYCLE_ROUTINES, RoutineDefinition
from app.modules.identity.clock import utcnow
from app.modules.observability.service import log_job
from app.modules.payments.adapter import build_psp_adapter
from scripts import (
    advance_bookings,
    advance_matches,
    apply_ratings,
    close_seasons,
    deliver_pass_months,
    reactivate_suspensions,
    release_payments,
    retry_webhooks,
    run_matchmaking,
)

logger = logging.getLogger("joga.automation")

CycleLock = Callable[[Engine | Connection], AbstractContextManager[bool]]
LogJob = Callable[..., None]


@dataclass(frozen=True, slots=True)
class RoutineContext:
    """Dependências compartilhadas passadas a cada rotina."""

    settings: Settings
    engine: Engine
    session_factory: sessionmaker[Session]
    now: Callable[[], datetime]


@dataclass(frozen=True, slots=True)
class RoutineOutcome:
    """Resultado de sucesso de uma rotina (apenas contadores seguros)."""

    details: dict[str, Any] = field(default_factory=dict)


class RoutineFailed(RuntimeError):
    """Falha conhecida de uma rotina, com código estável e contadores."""

    def __init__(self, code: str, details: dict[str, Any] | None = None) -> None:
        super().__init__(code)
        self.code = code
        self.details = dict(details or {})


@dataclass(frozen=True, slots=True)
class Routine:
    definition: RoutineDefinition
    run: Callable[[RoutineContext], RoutineOutcome]


@dataclass(frozen=True, slots=True)
class RoutineReport:
    name: str
    status: str
    duration_ms: int
    details: dict[str, Any] = field(default_factory=dict)
    reason: str | None = None


@dataclass(frozen=True, slots=True)
class CycleReport:
    status: str
    duration_ms: int
    routines: tuple[RoutineReport, ...] = ()
    skipped_reason: str | None = None


# -- rotinas existentes (somente orquestração) ----------------------------
def _script_runner(
    script_run: Callable[[Session], int],
    failure_code: str,
) -> Callable[[RoutineContext], RoutineOutcome]:
    def runner(ctx: RoutineContext) -> RoutineOutcome:
        with ctx.session_factory() as session:
            code = script_run(session)
        if code != 0:
            raise RoutineFailed(failure_code)
        return RoutineOutcome()

    return runner


def _run_reactivate_suspensions(ctx: RoutineContext) -> RoutineOutcome:
    with ctx.session_factory() as session:
        reactivated = reactivate_suspensions.run_once(session)
    return RoutineOutcome({"reactivated_accounts": reactivated})


def _run_apply_ratings(ctx: RoutineContext) -> RoutineOutcome:
    result = apply_ratings.run_once(ctx.engine, limit=100)
    details = {
        "matches": result.matches,
        "applied": result.applied,
        "skipped": result.skipped,
        "failed": result.failed,
    }
    if result.failed:
        raise RoutineFailed("ratings_failed", details)
    return RoutineOutcome(details)


def _run_retry_webhooks(ctx: RoutineContext) -> RoutineOutcome:
    adapter = build_psp_adapter(ctx.settings)
    try:
        with ctx.session_factory() as session:
            results = retry_webhooks.retry_pending(session, adapter, limit=50)
    finally:
        close = getattr(adapter, "close", None)
        if callable(close):
            close()
    processed = sum(1 for item in results if item.endswith(":processed"))
    failed = sum(1 for item in results if item.endswith(":failed"))
    missing = sum(1 for item in results if item.endswith(":missing"))
    details = {"processed": processed, "failed": failed, "missing": missing}
    if failed or missing:
        raise RoutineFailed("webhook_retry_failed", details)
    return RoutineOutcome(details)


def _run_analytics_outbox(ctx: RoutineContext) -> RoutineOutcome:
    sender = build_posthog_sender(ctx.settings)
    if sender is None:
        return RoutineOutcome({"skipped": True, "reason": "provider_not_configured"})
    try:
        with analytics_drain_lock(ctx.engine) as acquired:
            if not acquired:
                return RoutineOutcome({"skipped": True, "reason": "lock_busy"})
            with ctx.session_factory() as session:
                try:
                    report = drain_analytics_outbox(
                        session,
                        sender,
                        batch_size=ctx.settings.analytics_outbox_batch_size,
                        max_attempts=ctx.settings.analytics_outbox_max_attempts,
                        retry_base_seconds=ctx.settings.analytics_outbox_retry_base_seconds,
                        now=ctx.now(),
                    )
                    session.commit()
                except Exception:
                    session.rollback()
                    raise
    finally:
        sender.close()
    details = {"selected": report.selected, "sent": report.sent, "failed": report.failed}
    if report.failed:
        raise RoutineFailed("analytics_failed", details)
    return RoutineOutcome(details)


_ROUTINE_RUNNERS: dict[str, Callable[[RoutineContext], RoutineOutcome]] = {
    "advance_bookings": _script_runner(advance_bookings.run_once, "advance_bookings_failed"),
    "matchmaking": _script_runner(run_matchmaking.run_once, "matchmaking_failed"),
    "advance_matches": _script_runner(advance_matches.run_once, "advance_matches_failed"),
    "apply_ratings": _run_apply_ratings,
    "close_seasons": _script_runner(close_seasons.run_once, "close_seasons_failed"),
    "deliver_pass_months": _script_runner(
        deliver_pass_months.run_once, "deliver_pass_months_failed"
    ),
    "retry_webhooks": _run_retry_webhooks,
    "release_payments": _script_runner(release_payments.run_once, "release_payments_failed"),
    "reactivate_suspensions": _run_reactivate_suspensions,
    "analytics_outbox": _run_analytics_outbox,
}


def build_default_routines() -> tuple[Routine, ...]:
    """Rotinas centrais na ordem canônica do registro."""

    return tuple(
        Routine(definition, _ROUTINE_RUNNERS[definition.key]) for definition in CYCLE_ROUTINES
    )


# -- worker ----------------------------------------------------------------
class AutomaticCycleWorker:
    """Loop recorrente e isolado por rotina; uma instância por processo."""

    def __init__(
        self,
        settings: Settings,
        *,
        engine: Engine,
        session_factory: sessionmaker[Session] | None = None,
        routines: Sequence[Routine] | None = None,
        interval_seconds: int | None = None,
        routine_timeout_seconds: float | None = None,
        stop_event: threading.Event | None = None,
        now: Callable[[], datetime] = utcnow,
        lock: CycleLock = automation_cycle_lock,
        log_job_fn: LogJob = log_job,
    ) -> None:
        interval = (
            settings.automation_cycle_interval_seconds
            if interval_seconds is None
            else interval_seconds
        )
        if interval < 1:
            raise ValueError("intervalo do ciclo automático deve ser de ao menos 1 segundo")
        timeout = (
            float(settings.automation_cycle_routine_timeout_seconds)
            if routine_timeout_seconds is None
            else float(routine_timeout_seconds)
        )
        if timeout <= 0:
            raise ValueError("timeout por rotina deve ser positivo")
        self._settings = settings
        self._engine = engine
        self._session_factory = session_factory or sessionmaker(bind=engine)
        self._routines = tuple(routines) if routines is not None else build_default_routines()
        self._interval = interval
        self._routine_timeout = timeout
        self._stop = stop_event or threading.Event()
        self._now = now
        self._lock = lock
        self._log_job_fn = log_job_fn
        # Threads que estouraram o timeout continuam vivas até o I/O voltar.
        # Elas ficam aqui para o próximo ciclo pular a mesma rotina (sem sobrepor).
        self._active: dict[str, threading.Thread] = {}
        self._log_lock = threading.Lock()

    @classmethod
    def from_settings(
        cls,
        settings: Settings,
        *,
        stop_event: threading.Event | None = None,
        interval_seconds: int | None = None,
    ) -> AutomaticCycleWorker:
        engine = build_engine(settings)
        return cls(
            settings,
            engine=engine,
            stop_event=stop_event,
            interval_seconds=interval_seconds,
        )

    def close(self) -> None:
        self._engine.dispose()

    # Logging à prova de falha: banco fora não pode derrubar o ciclo.
    def _log(self, job: str, status: str, **kwargs: Any) -> None:
        self._log_many([(job, status, kwargs)])

    def _log_many(self, entries: Sequence[tuple[str, str, dict[str, Any]]]) -> None:
        """Grava o lote de logs do ciclo em uma única sessão/commit (Q-200)."""
        if not entries:
            return
        with self._log_lock:
            try:
                with self._session_factory() as session:
                    for job, status, kwargs in entries:
                        self._log_job_fn(session, job=job, status=status, **kwargs)
                    session.commit()
            except Exception as exc:
                logger.warning(
                    "ciclo: falha ao registrar log_job lote=%s (%s)",
                    len(entries),
                    type(exc).__name__,
                )

    def _run_routine(
        self,
        routine: Routine,
        ctx: RoutineContext,
        logs: list[tuple[str, str, dict[str, Any]]],
    ) -> RoutineReport:
        definition = routine.definition
        key = definition.key
        job = definition.job
        previous = self._active.get(key)
        if previous is not None:
            if previous.is_alive():
                overlap_details: dict[str, Any] = {"reason": "overlap"}
                logs.append((job, "skipped", {"duration_ms": 0, "details": overlap_details}))
                logger.warning("ciclo: rotina=%s pulada (execução anterior ainda ativa)", key)
                return RoutineReport(
                    name=key,
                    status="skipped",
                    duration_ms=0,
                    details=overlap_details,
                    reason="overlap",
                )
            self._active.pop(key, None)

        started = time.perf_counter()
        box: dict[str, Any] = {}

        def target() -> None:
            try:
                box["value"] = routine.run(ctx)
            except BaseException as exc:  # noqa: BLE001 - isolamento da rotina
                box["error"] = exc

        thread = threading.Thread(
            target=target,
            name=f"joga-cycle-{key}",
            daemon=True,
        )
        thread.start()
        thread.join(self._routine_timeout)
        duration_ms = int((time.perf_counter() - started) * 1000)
        if thread.is_alive():
            self._active[key] = thread
            timeout_details: dict[str, Any] = {
                "reason": "timeout",
                "timeout_seconds": self._routine_timeout,
            }
            logs.append((job, "timeout", {"duration_ms": duration_ms, "details": timeout_details}))
            logger.warning(
                "ciclo: rotina=%s timeout duracao_ms=%s timeout_s=%s",
                key,
                duration_ms,
                self._routine_timeout,
            )
            return RoutineReport(
                name=key,
                status="timeout",
                duration_ms=duration_ms,
                details=timeout_details,
                reason="timeout",
            )

        error = box.get("error")
        if error is not None:
            if isinstance(error, RoutineFailed):
                reason = error.code
                failure_details: dict[str, Any] = dict(error.details)
            else:
                reason = type(error).__name__
                failure_details = {}
            failure_details["reason"] = reason
            logs.append((job, "failed", {"duration_ms": duration_ms, "details": failure_details}))
            logger.warning(
                "ciclo: rotina=%s status=failed duracao_ms=%s motivo=%s",
                key,
                duration_ms,
                reason,
            )
            return RoutineReport(
                name=key,
                status="failed",
                duration_ms=duration_ms,
                details=failure_details,
                reason=reason,
            )

        outcome = box.get("value")
        if not isinstance(outcome, RoutineOutcome):
            outcome = RoutineOutcome()
        logs.append((job, "finished", {"duration_ms": duration_ms, "details": outcome.details}))
        logger.info("ciclo: rotina=%s status=finished duracao_ms=%s", key, duration_ms)
        return RoutineReport(
            name=key,
            status="finished",
            duration_ms=duration_ms,
            details=outcome.details,
        )

    def run_cycle(self) -> CycleReport:
        """Executa um ciclo completo, se o lock global permitir."""

        started = time.perf_counter()
        with self._lock(self._engine) as acquired:
            if not acquired:
                duration_ms = int((time.perf_counter() - started) * 1000)
                locked_details: dict[str, Any] = {"reason": "locked"}
                self._log(CYCLE_JOB, "skipped", duration_ms=duration_ms, details=locked_details)
                logger.info("ciclo: ignorado; outro ciclo já está em execução")
                return CycleReport(
                    status="skipped",
                    duration_ms=duration_ms,
                    skipped_reason="locked",
                )
            load_models()
            ctx = RoutineContext(
                settings=self._settings,
                engine=self._engine,
                session_factory=self._session_factory,
                now=self._now,
            )
            logs: list[tuple[str, str, dict[str, Any]]] = []
            reports = tuple(self._run_routine(routine, ctx, logs) for routine in self._routines)
            duration_ms = int((time.perf_counter() - started) * 1000)
            failed = [item for item in reports if item.status != "finished"]
            finished = sum(1 for item in reports if item.status == "finished")
            details: dict[str, Any] = {
                "routines_total": len(reports),
                "routines_finished": finished,
                "routines_failed": sum(1 for item in reports if item.status == "failed"),
                "routines_timeout": sum(1 for item in reports if item.status == "timeout"),
                "routines_skipped": sum(1 for item in reports if item.status == "skipped"),
            }
            if failed:
                details["failed_routines"] = [item.name for item in failed]
            status = "failed" if failed else "finished"
            logs.append((CYCLE_JOB, status, {"duration_ms": duration_ms, "details": details}))
            self._log_many(logs)
            logger.info(
                "ciclo: status=%s duracao_ms=%s total=%s falhas=%s",
                status,
                duration_ms,
                len(reports),
                len(failed),
            )
            return CycleReport(
                status=status,
                duration_ms=duration_ms,
                routines=reports,
            )

    def run(self, *, max_cycles: int | None = None) -> None:
        """Loop com parada graciosa; ``max_cycles`` existe para testes."""

        if max_cycles is not None and max_cycles < 1:
            raise ValueError("max_cycles deve ser positivo")
        cycles = 0
        while not self._stop.is_set():
            try:
                self.run_cycle()
            except Exception as exc:  # noqa: BLE001 - ciclo nunca derruba o processo
                logger.warning("ciclo: falha inesperada (%s)", type(exc).__name__)
            cycles += 1
            if max_cycles is not None and cycles >= max_cycles:
                break
            if self._stop.wait(self._interval):
                break
        logger.info("ciclo automático encerrado")


def _install_stop_handlers(stop: threading.Event) -> None:
    def _handle(signum: int, _frame: FrameType | None) -> None:
        logger.info("ciclo: sinal %s recebido; encerrando após o ciclo atual", signum)
        stop.set()

    signal.signal(signal.SIGINT, _handle)
    signal.signal(signal.SIGTERM, _handle)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true", help="executa um ciclo e encerra")
    parser.add_argument(
        "--interval",
        type=int,
        default=None,
        help="sobrescreve JOGA_AUTOMATION_CYCLE_INTERVAL_SECONDS (segundos)",
    )
    args = parser.parse_args(argv)
    if args.interval is not None and args.interval <= 0:
        parser.error("--interval deve ser positivo")
    settings = get_settings()
    logging.basicConfig(
        level=settings.log_level.upper(),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    stop = threading.Event()
    worker = AutomaticCycleWorker.from_settings(
        settings,
        stop_event=stop,
        interval_seconds=args.interval,
    )
    try:
        if args.once:
            report = worker.run_cycle()
            return 0 if report.status == "finished" else 1
        _install_stop_handlers(stop)
        worker.run()
    finally:
        worker.close()
    return 0


__all__ = [
    "AutomaticCycleWorker",
    "CycleReport",
    "Routine",
    "RoutineContext",
    "RoutineFailed",
    "RoutineOutcome",
    "RoutineReport",
    "build_default_routines",
    "main",
]


if __name__ == "__main__":
    raise SystemExit(main())
