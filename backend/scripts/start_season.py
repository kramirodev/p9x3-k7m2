"""Inicia uma temporada ``T{n}`` por virada forçada (antecipada), idempotente.

Uso (a partir de ``backend/``):

    $env:JOGA_DATABASE_URL="postgresql+psycopg://..."
    python -m scripts.start_season --code T1 --force

O script lê a URL do banco de ``JOGA_DATABASE_URL`` (ambiente ou ``.env`` via
configuração do backend) e nunca imprime credenciais. Ele fecha a temporada
ativa atual mesmo antes de ``ends_at`` usando os mesmos serviços do
fechamento normal (evento ``season.closed``, snapshot de troféus de clã e
``OpService.reset_season``), cria/garante a temporada ``T{n}`` com
``starts_at=now`` UTC, ``ends_at`` no fim do trimestre, ``track_version=2``,
``SeasonRules(500, 2400, 11)`` e a trilha curta (11 níveis/cards/insígnia
Fundador). Rodar de novo não duplica temporada, níveis, itens nem eventos.
"""

from __future__ import annotations

import argparse
import logging
import time
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.infrastructure.database.engine import build_engine
from app.infrastructure.database.models import load_models
from app.modules.identity.clock import ensure_utc
from app.modules.observability.service import log_audit, log_job
from app.modules.season.service import (
    rules_for,
    short_season_number,
    start_short_season,
    track_for,
)

logger = logging.getLogger("joga.season")


def run(session: Session, code: str, *, now: datetime | None = None) -> int:
    # Processo standalone não passa pelo app: registra todos os models antes
    # de qualquer flush/auditoria (FKs entre módulos, ex.: audit_logs).
    load_models()
    started = time.perf_counter()
    log_job(session, job="season.start", status="started", details={"season": code})
    session.commit()
    try:
        result = start_short_season(session, code, now=now)
        season = result.season
        rules = rules_for(session, season)
        levels = track_for(session, season)
        details: dict[str, Any] = {
            "season": season.code,
            "created": result.created,
            "closed_seasons": list(result.closed_codes),
            "starts_at": ensure_utc(season.starts_at).isoformat(),
            "ends_at": ensure_utc(season.ends_at).isoformat(),
            "season_status": season.status,
            "track_version": season.track_version,
            "levels": len(levels),
            "daily_xp_cap": rules.daily_xp_cap if rules is not None else None,
            "total_xp": rules.total_xp if rules is not None else None,
            "levels_count": rules.levels_count if rules is not None else None,
        }
        log_audit(
            session,
            actor_user_id=None,
            action="season.start_forced",
            resource_type="season",
            resource_id=season.id,
            reason=f"virada de temporada para {season.code}",
            details=details,
        )
        log_job(
            session,
            job="season.start",
            status="finished",
            duration_ms=int((time.perf_counter() - started) * 1000),
            details=details,
        )
        session.commit()
    except Exception as exc:  # noqa: BLE001 - script operacional devolve exit code
        session.rollback()
        logger.exception("início forçado de temporada falhou")
        log_job(
            session,
            job="season.start",
            status="failed",
            duration_ms=int((time.perf_counter() - started) * 1000),
            error=exc,
            details={"season": code},
        )
        session.commit()
        return 1
    logger.info(
        "temporada: %s criada=%s fechadas=%s níveis=%s",
        season.code,
        result.created,
        ",".join(result.closed_codes) or "-",
        len(levels),
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--code", default="T1", help="código da temporada a iniciar (T1, T2, ...)")
    parser.add_argument(
        "--force",
        action="store_true",
        help="confirma o fechamento antecipado da temporada ativa",
    )
    args = parser.parse_args()
    if not args.force:
        parser.error("--force é obrigatório para fechar a temporada ativa antes do fim")
    if short_season_number(args.code) is None:
        parser.error("--code deve seguir T<n> (ex.: T1)")

    logging.basicConfig(level=get_settings().log_level)
    engine = build_engine(get_settings())
    try:
        with Session(engine) as session:
            return run(session, args.code)
    finally:
        engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
