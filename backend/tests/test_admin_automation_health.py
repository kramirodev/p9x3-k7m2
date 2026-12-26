"""Saúde do ciclo automático (Q-159): autorização, status, staleness e filtragem."""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.infrastructure.database.dependency import get_session
from app.modules.automation.registry import ALL_ROUTINES, CYCLE_JOB, CYCLE_ROUTINES
from app.modules.observability.models import LogEvent
from tests.helpers_results import make_token, make_user

URL = "/api/v1/admin/automation/health"


def health_settings(*, admin_id: uuid.UUID | None, **overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "_env_file": None,
        "environment": "test",
        "observability_enabled": False,
        "platform_admins": str(admin_id) if admin_id is not None else "",
    }
    values.update(overrides)
    return Settings(**values)


def api_client(
    client: TestClient,
    db_session: Session,
    *,
    admin_id: uuid.UUID | None,
    **overrides: Any,
) -> TestClient:
    settings = health_settings(admin_id=admin_id, **overrides)

    def override_session() -> Iterator[Session]:
        yield db_session

    client.app.dependency_overrides[get_session] = override_session
    client.app.dependency_overrides[get_settings] = lambda: settings
    return client


def bearer(session: Session, user_id: uuid.UUID) -> dict[str, str]:
    return {"Authorization": f"Bearer {make_token(session, user_id)}"}


def add_job(
    session: Session,
    *,
    job: str,
    status: str,
    occurred_at: datetime,
    duration_ms: int = 12,
    details: dict[str, Any] | None = None,
    message: str | None = None,
    stack: str | None = None,
    error_code: str | None = None,
) -> LogEvent:
    payload = dict(details or {})
    payload["status"] = status
    event = LogEvent(
        occurred_at=occurred_at,
        level="error" if status == "failed" else "info",
        category="job",
        module=job,
        message=message or f"job {job} {status}",
        duration_ms=duration_ms,
        stack=stack,
        error_code=error_code,
        details=payload,
    )
    session.add(event)
    session.commit()
    return event


def seed_healthy_cycle(session: Session, *, at: datetime) -> None:
    for definition in CYCLE_ROUTINES:
        add_job(
            session,
            job=definition.job,
            status="finished",
            occurred_at=at,
            details={"count": 1},
        )
    add_job(
        session,
        job=CYCLE_JOB,
        status="finished",
        occurred_at=at + timedelta(seconds=1),
        details={"routines_total": len(CYCLE_ROUTINES), "routines_failed": 0},
    )


def test_health_requires_platform_admin(client: TestClient, db_session: Session) -> None:
    admin_id = make_user(db_session)
    other_id = make_user(db_session)
    api_client(client, db_session, admin_id=admin_id)

    assert client.get(URL).status_code == 401
    assert client.get(URL, headers=bearer(db_session, other_id)).status_code == 403
    response = client.get(URL, headers=bearer(db_session, admin_id))
    assert response.status_code == 200, response.text


def test_health_reports_fresh_cycle_and_dedicated_worker_without_degrading(
    client: TestClient, db_session: Session
) -> None:
    admin_id = make_user(db_session)
    api_client(client, db_session, admin_id=admin_id)
    now = datetime.now(UTC)
    seed_healthy_cycle(db_session, at=now - timedelta(seconds=20))
    # Evento antigo de falha não pode esconder o finished mais recente.
    add_job(
        db_session,
        job=CYCLE_ROUTINES[0].job,
        status="failed",
        occurred_at=now - timedelta(minutes=30),
        details={"reason": "old_failure"},
    )
    add_job(
        db_session,
        job="notification.worker",
        status="finished",
        occurred_at=now - timedelta(seconds=5),
        details={"processed": 0, "failed": 0},
    )

    response = client.get(URL, headers=bearer(db_session, admin_id))
    assert response.status_code == 200, response.text
    body = response.json()

    assert body["status"] == "ok"
    assert body["interval_seconds"] == 300
    assert body["routine_timeout_seconds"] == 45
    assert body["stale_after_seconds"] == 900
    assert body["cycle"]["status"] == "finished"
    assert body["cycle"]["stale"] is False
    routines = {item["name"]: item for item in body["routines"]}
    assert set(routines) == {item.key for item in ALL_ROUTINES}
    for definition in CYCLE_ROUTINES:
        item = routines[definition.key]
        assert item["status"] == "finished"
        assert item["runner"] == "cycle"
        assert item["stale"] is False
        assert item["error_code"] is None
    notifications = routines["notifications"]
    assert notifications["runner"] == "dedicated"
    assert notifications["status"] == "finished"


def test_health_ignores_dedicated_worker_never_and_keeps_cycle_ok(
    client: TestClient, db_session: Session
) -> None:
    admin_id = make_user(db_session)
    api_client(client, db_session, admin_id=admin_id)
    seed_healthy_cycle(db_session, at=datetime.now(UTC) - timedelta(seconds=10))

    response = client.get(URL, headers=bearer(db_session, admin_id))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "ok"
    notifications = {item["name"]: item for item in body["routines"]}["notifications"]
    assert notifications["status"] == "never"
    assert notifications["stale"] is True
    assert notifications["runner"] == "dedicated"


def test_health_shows_failure_staleness_and_filters_sensitive_fields(
    client: TestClient, db_session: Session
) -> None:
    admin_id = make_user(db_session)
    api_client(client, db_session, admin_id=admin_id)
    now = datetime.now(UTC)
    secret = "SEGREDO_NAO_PODE_VAZAR"
    seed_healthy_cycle(db_session, at=now - timedelta(minutes=40))
    failed_job = CYCLE_ROUTINES[1].job
    add_job(
        db_session,
        job=failed_job,
        status="failed",
        occurred_at=now - timedelta(minutes=20),
        message=f"job {failed_job} failed token={secret}",
        stack=f"Traceback {secret}",
        details={
            "reason": "RuntimeError",
            "processed": 3,
            "nested": {"secret": secret},
            "long_text": "x" * 200,
            "message": secret,
        },
        duration_ms=77,
    )
    add_job(
        db_session,
        job=CYCLE_JOB,
        status="failed",
        occurred_at=now - timedelta(seconds=5),
        details={"routines_total": len(CYCLE_ROUTINES), "routines_failed": 1},
    )

    response = client.get(URL, headers=bearer(db_session, admin_id))
    assert response.status_code == 200, response.text
    body = response.json()

    assert body["status"] == "attention"
    assert body["cycle"]["status"] == "failed"
    assert secret not in response.text
    assert "Traceback" not in response.text
    routines = {item["name"]: item for item in body["routines"]}
    failed = routines[CYCLE_ROUTINES[1].key]
    assert failed["status"] == "failed"
    assert failed["error_code"] == "RuntimeError"
    assert failed["duration_ms"] == 77
    assert failed["stale"] is True
    assert failed["details"]["reason"] == "RuntimeError"
    assert failed["details"]["processed"] == 3
    assert len(failed["details"]["long_text"]) == 120
    assert "nested" not in failed["details"]
    assert "message" not in failed
    assert "stack" not in failed
    assert all("message" not in item and "stack" not in item for item in body["routines"])


def test_health_marks_attention_when_cycle_run_is_stale(
    client: TestClient, db_session: Session
) -> None:
    admin_id = make_user(db_session)
    api_client(client, db_session, admin_id=admin_id)
    seed_healthy_cycle(db_session, at=datetime.now(UTC) - timedelta(minutes=30))

    response = client.get(URL, headers=bearer(db_session, admin_id))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "attention"
    assert body["cycle"]["stale"] is True
    assert all(item["stale"] is True for item in body["routines"] if item["runner"] == "cycle")
