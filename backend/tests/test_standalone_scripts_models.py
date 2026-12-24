"""Scripts standalone (/start_season e close_seasons) em processo limpo (Q-141).

Reproduz o cenário do beta: um interpreter novo importa apenas o script (sem
``app.main``/FastAPI/conftest) e usa ORM/auditoria contra um banco SQLite
descartável. Sem o bootstrap explícito de models, FKs entre módulos (ex.:
``audit_logs.organization_id`` -> ``organizations``) falham no mapper/flush.
"""

from __future__ import annotations

import os
import subprocess
import sys
import textwrap
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.infrastructure.database.base import Base
from app.infrastructure.database.models import MODEL_MODULES
from app.modules.season.service import seed_current_season, seed_season_track

BACKEND_ROOT = Path(__file__).resolve().parents[1]
LEGACY_NOW = datetime(2026, 12, 10, 15, 0, tzinfo=UTC)


def _make_sqlite_db(tmp_path: Path) -> Path:
    path = tmp_path / "standalone.sqlite"
    engine = create_engine(f"sqlite+pysqlite:///{path.as_posix()}")
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        season = seed_current_season(session, now=LEGACY_NOW)
        seed_season_track(session, season)
        session.commit()
    engine.dispose()
    return path


def _run_in_clean_process(code: str, db_path: Path) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    return subprocess.run(
        [sys.executable, "-c", textwrap.dedent(code), str(db_path)],
        cwd=BACKEND_ROOT,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


def test_load_models_lists_every_module_models_file() -> None:
    modules_dir = BACKEND_ROOT / "app" / "modules"
    discovered = {
        f"app.modules.{path.parent.name}.models"
        for path in modules_dir.glob("*/models.py")
        if path.is_file()
    }
    assert discovered <= set(MODEL_MODULES)


def test_start_season_runs_in_clean_process(tmp_path: Path) -> None:
    db_path = _make_sqlite_db(tmp_path)
    result = _run_in_clean_process(
        """
        import sys
        from datetime import UTC, datetime

        from sqlalchemy import create_engine, select
        from sqlalchemy.orm import Session

        from app.modules.season.models import Season
        from scripts.start_season import run

        engine = create_engine("sqlite+pysqlite:///" + sys.argv[1])
        with Session(engine) as session:
            legacy = session.scalars(select(Season).where(Season.code == "2026-Q4")).one()
            assert legacy.status == "active"
            assert run(session, "T1", now=datetime(2026, 12, 24, 15, 0, tzinfo=UTC)) == 0
            legacy = session.scalars(select(Season).where(Season.code == "2026-Q4")).one()
            t1 = session.scalars(select(Season).where(Season.code == "T1")).one()
            assert legacy.status == "closed"
            assert t1.status == "active"
            assert t1.track_version == 2
        print("START_OK")
        """,
        db_path,
    )

    assert result.returncode == 0, f"stdout:\n{result.stdout}\nstderr:\n{result.stderr}"
    assert "START_OK" in result.stdout


def test_close_seasons_runs_in_clean_process(tmp_path: Path) -> None:
    db_path = _make_sqlite_db(tmp_path)
    result = _run_in_clean_process(
        """
        import sys
        from datetime import UTC, datetime

        from sqlalchemy import create_engine, select
        from sqlalchemy.orm import Session

        import app.modules.season.service as season_service
        from app.modules.season.models import Season
        from scripts.close_seasons import run_once

        fixed = datetime(2027, 1, 1, 0, 5, tzinfo=UTC)
        season_service.utcnow = lambda: fixed
        engine = create_engine("sqlite+pysqlite:///" + sys.argv[1])
        with Session(engine) as session:
            assert run_once(session) == 0
            legacy = session.scalars(select(Season).where(Season.code == "2026-Q4")).one()
            t1 = session.scalars(select(Season).where(Season.code == "T1")).one()
            assert legacy.status == "closed"
            assert t1.status == "active"
            assert t1.track_version == 2
        print("CLOSE_OK")
        """,
        db_path,
    )

    assert result.returncode == 0, f"stdout:\n{result.stdout}\nstderr:\n{result.stderr}"
    assert "CLOSE_OK" in result.stdout
