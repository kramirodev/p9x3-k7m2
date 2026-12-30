"""Ciclo automático (Q-159): ordem, isolamento, timeout, lock e idempotência."""

from __future__ import annotations

import json
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.infrastructure.database.base import Base
from app.infrastructure.database.models import load_models
from app.modules.automation.registry import CYCLE_ROUTINES, DEDICATED_ROUTINES, RoutineDefinition
from app.modules.bookings.models import Booking
from app.modules.matches.models import Match
from app.modules.matchmaking.models import Lobby
from app.modules.observability.models import LogEvent
from app.modules.payments.models import VenueRelease
from app.modules.season.models import Season, SeasonTrackLevel
from app.modules.season.service import seed_current_season, seed_season_track
from workers.automatic_cycle import (
    AutomaticCycleWorker,
    Routine,
    RoutineContext,
    RoutineFailed,
    RoutineOutcome,
)

NOW = datetime(2026, 12, 26, 12, 0, tzinfo=UTC)


def make_settings(**overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "_env_file": None,
        "environment": "test",
        "observability_enabled": False,
        "psp_provider": "simulator",
        "automation_cycle_interval_seconds": 300,
        "automation_cycle_routine_timeout_seconds": 5,
        "automation_cycle_stale_after_seconds": 900,
    }
    values.update(overrides)
    return Settings(**values)


@pytest.fixture
def cycle_engine(tmp_path: Path) -> Iterator[Engine]:
    load_models()
    path = tmp_path / "cycle.sqlite"
    engine = create_engine(
        f"sqlite+pysqlite:///{path.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(engine)
    yield engine
    engine.dispose()


def fake_routine(
    key: str,
    run: Any,
    *,
    title: str | None = None,
    job: str | None = None,
) -> Routine:
    definition = RoutineDefinition(key, title or key, job or f"cycle.{key}")
    return Routine(definition, run)


def events_for(engine: Engine, job: str) -> list[LogEvent]:
    with Session(engine) as session:
        return list(
            session.scalars(
                select(LogEvent)
                .where(LogEvent.category == "job", LogEvent.module == job)
                .order_by(LogEvent.occurred_at)
            ).all()
        )


def test_cycle_runs_routines_in_order_and_logs_each_one(cycle_engine: Engine) -> None:
    calls: list[str] = []

    def make(key: str) -> Routine:
        def run(_ctx: RoutineContext) -> RoutineOutcome:
            calls.append(key)
            return RoutineOutcome({"processed": 1})

        return fake_routine(key, run)

    worker = AutomaticCycleWorker(
        make_settings(),
        engine=cycle_engine,
        routines=(make("first"), make("second"), make("third")),
        routine_timeout_seconds=2,
    )
    report = worker.run_cycle()

    assert report.status == "finished"
    assert calls == ["first", "second", "third"]
    assert [item.status for item in report.routines] == ["finished", "finished", "finished"]
    for key in ("first", "second", "third"):
        events = events_for(cycle_engine, f"cycle.{key}")
        # Q-200: um único log final por rotina (sem evento "started").
        assert [event.details["status"] for event in events if event.details] == ["finished"]
    cycle_events = events_for(cycle_engine, "cycle.run")
    latest = cycle_events[-1]
    assert latest.details is not None
    assert latest.details["status"] == "finished"
    assert latest.details["routines_total"] == 3
    assert latest.details["routines_finished"] == 3
    assert latest.details["routines_failed"] == 0


def test_cycle_isolates_failure_and_never_logs_exception_message(cycle_engine: Engine) -> None:
    calls: list[str] = []
    secret = "valor-sensivel-de-teste"

    def failing(_ctx: RoutineContext) -> RoutineOutcome:
        calls.append("failing")
        raise RuntimeError(f"falha com {secret}")

    def healthy(_ctx: RoutineContext) -> RoutineOutcome:
        calls.append("healthy")
        return RoutineOutcome({"processed": 2})

    worker = AutomaticCycleWorker(
        make_settings(),
        engine=cycle_engine,
        routines=(
            fake_routine("failing", failing),
            fake_routine("healthy", healthy),
        ),
        routine_timeout_seconds=2,
    )
    report = worker.run_cycle()

    assert report.status == "failed"
    statuses = {item.name: item.status for item in report.routines}
    assert statuses == {"failing": "failed", "healthy": "finished"}
    assert calls == ["failing", "healthy"]

    failing_events = events_for(cycle_engine, "cycle.failing")
    latest = failing_events[-1]
    assert latest.level == "error"
    assert latest.details is not None
    assert latest.details["status"] == "failed"
    assert latest.details["reason"] == "RuntimeError"
    assert latest.stack is None
    assert latest.error_code is None

    all_events = (
        events_for(cycle_engine, "cycle.failing")
        + events_for(cycle_engine, "cycle.healthy")
        + events_for(cycle_engine, "cycle.run")
    )
    dump = "\n".join(
        f"{event.message or ''}{json.dumps(event.details or {})}{event.stack or ''}"
        for event in all_events
    )
    assert secret not in dump
    cycle_latest = events_for(cycle_engine, "cycle.run")[-1]
    assert cycle_latest.details is not None
    assert cycle_latest.details["status"] == "failed"
    assert cycle_latest.details["routines_failed"] == 1
    assert cycle_latest.details["routines_finished"] == 1


def test_cycle_records_known_failure_details(cycle_engine: Engine) -> None:
    def partial(_ctx: RoutineContext) -> RoutineOutcome:
        raise RoutineFailed("ratings_failed", {"matches": 2, "applied": 1, "failed": 1})

    worker = AutomaticCycleWorker(
        make_settings(),
        engine=cycle_engine,
        routines=(fake_routine("apply_ratings", partial),),
        routine_timeout_seconds=2,
    )
    report = worker.run_cycle()

    routine = report.routines[0]
    assert routine.status == "failed"
    assert routine.reason == "ratings_failed"
    assert routine.details == {"matches": 2, "applied": 1, "failed": 1, "reason": "ratings_failed"}
    latest = events_for(cycle_engine, "cycle.apply_ratings")[-1]
    assert latest.details is not None
    assert latest.details["reason"] == "ratings_failed"
    assert latest.details["matches"] == 2


def test_cycle_timeout_does_not_block_others_and_skips_overlap(cycle_engine: Engine) -> None:
    gate = threading.Event()
    entered = threading.Event()
    finished = threading.Event()
    calls: list[str] = []

    def slow(_ctx: RoutineContext) -> RoutineOutcome:
        calls.append("slow")
        entered.set()
        gate.wait(2)
        finished.set()
        return RoutineOutcome()

    def fast(_ctx: RoutineContext) -> RoutineOutcome:
        calls.append("fast")
        return RoutineOutcome()

    worker = AutomaticCycleWorker(
        make_settings(),
        engine=cycle_engine,
        routines=(fake_routine("slow", slow), fake_routine("fast", fast)),
        routine_timeout_seconds=0.05,
    )
    try:
        first = worker.run_cycle()
        assert entered.is_set()
        assert first.status == "failed"
        assert first.routines[0].status == "timeout"
        assert first.routines[0].reason == "timeout"
        assert first.routines[1].status == "finished"
        assert calls == ["slow", "fast"]

        second = worker.run_cycle()
        assert second.status == "failed"
        assert second.routines[0].status == "skipped"
        assert second.routines[0].reason == "overlap"
        assert second.routines[1].status == "finished"
        assert calls == ["slow", "fast", "fast"]

        skipped_event = events_for(cycle_engine, "cycle.slow")[-1]
        assert skipped_event.details is not None
        assert skipped_event.details["status"] == "skipped"
        assert skipped_event.details["reason"] == "overlap"
    finally:
        gate.set()
    assert finished.wait(2)

    deadline = time.monotonic() + 2
    third = worker.run_cycle()
    while third.routines[0].status != "finished" and time.monotonic() < deadline:
        time.sleep(0.02)
        third = worker.run_cycle()
    assert third.routines[0].status == "finished"
    assert calls.count("slow") == 2


def test_cycle_skips_when_global_lock_is_busy(cycle_engine: Engine) -> None:
    called: list[str] = []

    def run(_ctx: RoutineContext) -> RoutineOutcome:
        called.append("ran")
        return RoutineOutcome()

    @contextmanager
    def busy_lock(_bind: Any) -> Iterator[bool]:
        yield False

    worker = AutomaticCycleWorker(
        make_settings(),
        engine=cycle_engine,
        routines=(fake_routine("only", run),),
        lock=busy_lock,
        routine_timeout_seconds=2,
    )
    report = worker.run_cycle()

    assert report.status == "skipped"
    assert report.skipped_reason == "locked"
    assert report.routines == ()
    assert called == []
    latest = events_for(cycle_engine, "cycle.run")[-1]
    assert latest.details is not None
    assert latest.details["status"] == "skipped"
    assert latest.details["reason"] == "locked"


def test_worker_validates_interval_and_timeout(cycle_engine: Engine) -> None:
    with pytest.raises(ValueError, match="intervalo"):
        AutomaticCycleWorker(make_settings(), engine=cycle_engine, interval_seconds=0)
    with pytest.raises(ValueError, match="timeout"):
        AutomaticCycleWorker(make_settings(), engine=cycle_engine, routine_timeout_seconds=0)


def test_start_sh_runs_automatic_cycle_without_duplicate_season_loop() -> None:
    root = Path(__file__).resolve().parents[2]
    text = (root / "deploy" / "start.sh").read_text(encoding="utf-8")

    assert "python -m workers.automatic_cycle &" in text
    assert "python -m scripts.close_seasons --loop" not in text
    assert "python -m workers.notification_dispatch &" in text
    assert "--interval 600" not in text
    assert DEDICATED_ROUTINES[0].job == "notification.worker"


def test_default_cycle_is_idempotent_on_seeded_database(cycle_engine: Engine) -> None:
    with Session(cycle_engine) as session:
        season = seed_current_season(session, now=NOW)
        seed_season_track(session, season)
        session.commit()

    worker = AutomaticCycleWorker(
        make_settings(),
        engine=cycle_engine,
        routine_timeout_seconds=20,
    )
    first = worker.run_cycle()
    assert first.status == "finished", [
        (item.name, item.status, item.reason) for item in first.routines
    ]
    assert [item.name for item in first.routines] == [item.key for item in CYCLE_ROUTINES]
    model_counts = (Season, SeasonTrackLevel, Lobby, Match, Booking, VenueRelease)

    def counts() -> tuple[int, ...]:
        with Session(cycle_engine) as session:
            return tuple(
                int(session.scalar(select(func.count()).select_from(model)) or 0)
                for model in model_counts
            )

    after_first = counts()
    analytics = {item.name: item for item in first.routines}["analytics_outbox"]
    assert analytics.status == "finished"
    assert analytics.details.get("reason") == "provider_not_configured"

    second = worker.run_cycle()
    assert second.status == "finished", [
        (item.name, item.status, item.reason) for item in second.routines
    ]
    assert counts() == after_first
    with Session(cycle_engine) as session:
        seasons = list(session.scalars(select(Season)).all())
        assert len(seasons) == 1
        levels = list(session.scalars(select(SeasonTrackLevel)).all())
        assert len(levels) == after_first[1]
        assert len(levels) == 30  # temporada legada semeada em 2026-12-26
    for definition in CYCLE_ROUTINES:
        latest = events_for(cycle_engine, definition.job)[-1]
        assert latest.details is not None
        assert latest.details["status"] == "finished"
