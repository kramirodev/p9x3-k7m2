"""Temporada T1 (Q-141): virada antecipada, trilha curta e T2 sequencial."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1 import progress as progress_api
from app.infrastructure.database.dependency import get_session
from app.modules.finance.models import FinanceEvent
from app.modules.identity.clock import ensure_utc
from app.modules.identity.models import AuditLog
from app.modules.observability.models import LogEvent
from app.modules.op.models import OpEvent, PlayerSeasonOp
from app.modules.ratings.models import RatingAccount
from app.modules.season.models import (
    Season,
    SeasonItem,
    SeasonRules,
    SeasonTrackLevel,
)
from app.modules.season.service import (
    FIRST_SHORT_SEASON_ENDS_AT,
    SHORT_TRACK_ITEMS,
    SHORT_TRACK_REWARDS,
    active_season,
    close_expired_season,
    rules_for,
    seed_current_season,
    short_season_number,
    start_short_season,
)
from scripts.start_season import run as run_start_season
from tests.helpers_results import make_format, make_token, make_user

NOW = datetime(2026, 12, 24, 15, 0, tzinfo=UTC)
T1_ENDS = datetime(2027, 4, 1, 3, 0, tzinfo=UTC)
T2_ENDS = datetime(2027, 7, 1, 3, 0, tzinfo=UTC)
SHORT_XP = [218, 436, 655, 873, 1091, 1309, 1527, 1745, 1964, 2182, 2400]
SHORT_ITEM_ORDER = [
    None,
    "card_basquete",
    "card_praia_sunset",
    None,
    "card_futebol",
    None,
    "card_ceu_branco",
    "card_volei",
    None,
    "card_ceu_preto",
    "badge_fundador",
]
SHORT_KEYS = [1, 0, 0, 1, 0, 1, 0, 0, 2, 0, 0]


def api_client(client: TestClient, db_session: Session) -> TestClient:
    def override_session() -> Iterator[Session]:
        yield db_session

    client.app.dependency_overrides[get_session] = override_session
    return client


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def season_by_code(session: Session, code: str) -> Season | None:
    return session.scalars(select(Season).where(Season.code == code)).first()


def track_levels(session: Session, season: Season) -> list[SeasonTrackLevel]:
    return list(
        session.scalars(
            select(SeasonTrackLevel)
            .where(SeasonTrackLevel.season_id == season.id)
            .order_by(SeasonTrackLevel.level)
        ).all()
    )


def count(session: Session, model: type[object]) -> int:
    return int(session.scalar(select(func.count()).select_from(model)) or 0)


def test_force_start_t1_closes_legacy_and_seeds_short_track(db_session: Session) -> None:
    legacy = season_by_code(db_session, "2026-Q4")
    assert legacy is not None
    assert legacy.status == "active"
    legacy_bounds = (legacy.starts_at, legacy.ends_at)

    # Jogador com rating/OP na temporada legada para conferir o reset suave.
    _, sport_format = make_format(db_session)
    user_id = make_user(db_session)
    account = RatingAccount(
        user_id=user_id,
        format_id=sport_format.id,
        rating=2000.0,
        rating_deviation=55.0,
        volatility=0.05,
        matches_played=5,
    )
    db_session.add(account)
    db_session.flush()
    db_session.add(
        PlayerSeasonOp(
            user_id=user_id,
            format_id=sport_format.id,
            season_id=legacy.id,
            elo="COROADO",
            subdivision=1,
            op=90,
            lenda=False,
            placement_matches=5,
            placed_at=legacy.starts_at,
        )
    )
    db_session.flush()

    result = start_short_season(db_session, "T1", now=NOW)
    db_session.commit()

    assert result.created is True
    assert result.closed_codes == ("2026-Q4",)
    season = result.season
    assert season.code == "T1"
    assert season.status == "active"
    assert season.track_version == 2
    assert ensure_utc(season.starts_at) == NOW
    assert ensure_utc(season.ends_at) == T1_ENDS == FIRST_SHORT_SEASON_ENDS_AT
    assert short_season_number("T1") == 1
    assert short_season_number("2026-Q4") is None

    # A legada fecha e permanece intacta no histórico, sem regra nova.
    assert legacy.status == "closed"
    assert (legacy.starts_at, legacy.ends_at) == legacy_bounds
    assert rules_for(db_session, legacy) is None
    assert len(track_levels(db_session, legacy)) == 30

    # SeasonRules(500, 2400, 11) e trilha curta completa.
    rules = rules_for(db_session, season)
    assert rules is not None
    assert (rules.daily_xp_cap, rules.total_xp, rules.levels_count) == (500, 2400, 11)
    levels = track_levels(db_session, season)
    assert len(levels) == 11
    assert [row.level for row in levels] == list(range(1, 12))
    assert [row.xp_required for row in levels] == SHORT_XP
    assert [row.item_code for row in levels] == SHORT_ITEM_ORDER
    assert [row.lobby_keys for row in levels] == SHORT_KEYS
    assert [row.track for row in levels] == [reward[1] for reward in SHORT_TRACK_REWARDS]
    assert [row.free_tickets for row in levels] == [0] * 11
    assert "q4_emote_joinha" not in {row.item_code for row in levels}
    assert {row.item_code for row in levels if row.item_code} == {
        code for code, _name, _category, _art in SHORT_TRACK_ITEMS
    }

    # Itens da trilha nova criados com nome, categoria e arte.
    for code, name, category, artwork_ref in SHORT_TRACK_ITEMS:
        item = db_session.scalar(select(SeasonItem).where(SeasonItem.code == code))
        assert item is not None
        assert (item.name, item.category, item.artwork_ref) == (name, category, artwork_ref)

    # T1 está ativa agora e até a fronteira final do trimestre.
    assert active_season(db_session, NOW).id == season.id
    assert active_season(db_session, T1_ENDS - timedelta(seconds=1)).id == season.id

    # Fechamento suave: MMR −25%, OP zerado na T1 e histórico preservado.
    db_session.refresh(account)
    assert account.rating == pytest.approx(1875.0)
    old_state = db_session.get(PlayerSeasonOp, (user_id, sport_format.id, legacy.id))
    assert old_state is not None and old_state.op == 90
    new_state = db_session.get(PlayerSeasonOp, (user_id, sport_format.id, season.id))
    assert new_state is not None
    assert (new_state.op, new_state.elo, new_state.placed_at) == (0, None, None)
    closed_events = list(
        db_session.scalars(select(FinanceEvent).where(FinanceEvent.event_type == "season.closed"))
    )
    assert len(closed_events) == 1
    assert closed_events[0].event_metadata["season"] == "2026-Q4"
    assert closed_events[0].event_metadata["following_season"] == "T1"
    resets = list(
        db_session.scalars(
            select(OpEvent).where(
                OpEvent.season_id == season.id,
                OpEvent.event_type == "season_reset",
            )
        )
    )
    assert len(resets) == 1


def test_force_start_t1_is_idempotent(db_session: Session) -> None:
    first = start_short_season(db_session, "T1", now=NOW)
    db_session.commit()
    assert first.created is True
    seasons_before = count(db_session, Season)
    items_before = count(db_session, SeasonItem)
    rules_before = count(db_session, SeasonRules)
    levels_before = count(db_session, SeasonTrackLevel)
    closed_events_before = list(
        db_session.scalars(select(FinanceEvent).where(FinanceEvent.event_type == "season.closed"))
    )
    resets_before = count(db_session, OpEvent)

    second = start_short_season(db_session, "T1", now=NOW + timedelta(hours=1))
    db_session.commit()

    assert second.created is False
    assert second.closed_codes == ()
    assert second.season.id == first.season.id
    assert second.season.code == "T1"
    # A virada repetida não reescreve o início nem duplica nada.
    assert ensure_utc(second.season.starts_at) == NOW
    assert ensure_utc(second.season.ends_at) == T1_ENDS
    assert second.season.status == "active"
    assert season_by_code(db_session, "2026-Q4") is not None
    assert season_by_code(db_session, "2026-Q4").status == "closed"  # type: ignore[union-attr]
    assert count(db_session, Season) == seasons_before == 2
    assert count(db_session, SeasonItem) == items_before
    assert count(db_session, SeasonRules) == rules_before == 1
    assert count(db_session, SeasonTrackLevel) == levels_before
    assert len(track_levels(db_session, first.season)) == 11
    after_events = list(
        db_session.scalars(select(FinanceEvent).where(FinanceEvent.event_type == "season.closed"))
    )
    assert len(after_events) == len(closed_events_before) == 1
    assert count(db_session, OpEvent) == resets_before


def test_close_expired_t1_creates_t2_and_keeps_short_track(db_session: Session) -> None:
    t1 = start_short_season(db_session, "T1", now=NOW).season
    db_session.commit()

    t2 = close_expired_season(db_session, now=T1_ENDS)
    assert t2 is not None
    assert t2.code == "T2"
    assert t2.status == "active"
    assert t2.track_version == 2
    assert ensure_utc(t2.starts_at) == ensure_utc(t1.ends_at) == T1_ENDS
    assert ensure_utc(t2.ends_at) == T2_ENDS
    assert season_by_code(db_session, "T1").status == "closed"  # type: ignore[union-attr]

    rules = rules_for(db_session, t2)
    assert rules is not None
    assert (rules.daily_xp_cap, rules.total_xp, rules.levels_count) == (500, 2400, 11)
    levels = track_levels(db_session, t2)
    assert [row.xp_required for row in levels] == SHORT_XP
    assert [row.item_code for row in levels] == SHORT_ITEM_ORDER
    assert [row.lobby_keys for row in levels] == SHORT_KEYS
    assert active_season(db_session, T1_ENDS).id == t2.id
    assert active_season(db_session, T2_ENDS - timedelta(seconds=1)).id == t2.id

    # T3 segue o mesmo calendário trimestral sequencial.
    t3 = close_expired_season(db_session, now=T2_ENDS)
    assert t3 is not None
    assert t3.code == "T3"
    assert t3.track_version == 2
    assert ensure_utc(t3.starts_at) == T2_ENDS
    assert ensure_utc(t3.ends_at) == datetime(2027, 10, 1, 3, 0, tzinfo=UTC)
    assert [row.xp_required for row in track_levels(db_session, t3)] == SHORT_XP
    assert season_by_code(db_session, "T2").status == "closed"  # type: ignore[union-attr]


def test_seed_current_season_after_t1_expiry_opens_t2(db_session: Session) -> None:
    t1 = start_short_season(db_session, "T1", now=NOW).season
    db_session.flush()

    t2 = seed_current_season(db_session, now=T1_ENDS)
    assert t2.code == "T2"
    assert ensure_utc(t2.starts_at) == ensure_utc(t1.ends_at) == T1_ENDS
    assert ensure_utc(t2.ends_at) == T2_ENDS
    assert t2.track_version == 2
    assert rules_for(db_session, t2) is not None


def test_start_season_script_logs_job_and_audit(db_session: Session) -> None:
    assert run_start_season(db_session, "T1", now=NOW) == 0

    season = season_by_code(db_session, "T1")
    assert season is not None and season.status == "active"
    jobs = list(
        db_session.scalars(
            select(LogEvent)
            .where(LogEvent.category == "job", LogEvent.module == "season.start")
            .order_by(LogEvent.occurred_at.asc())
        )
    )
    statuses = {row.details.get("status") for row in jobs if isinstance(row.details, dict)}
    assert {"started", "finished"} <= statuses
    finished = next(
        row
        for row in jobs
        if isinstance(row.details, dict) and row.details.get("status") == "finished"
    )
    assert finished.details["season"] == "T1"
    assert finished.details["closed_seasons"] == ["2026-Q4"]
    assert finished.details["levels"] == 11
    audits = list(
        db_session.scalars(select(AuditLog).where(AuditLog.action == "season.start_forced"))
    )
    assert len(audits) == 1
    assert audits[0].resource_type == "season"
    assert audits[0].resource_id == str(season.id)
    assert isinstance(audits[0].details, dict)
    assert audits[0].details["season"] == "T1"

    # Rodar o script de novo é idempotente e não duplica a temporada.
    assert run_start_season(db_session, "T1", now=NOW + timedelta(minutes=5)) == 0
    assert count(db_session, Season) == 2
    assert count(db_session, SeasonTrackLevel) == 30 + 11


def test_track_endpoint_exposes_t1_short_track(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    api = api_client(client, db_session)
    start_short_season(db_session, "T1", now=NOW)
    user_id = make_user(db_session)
    token = make_token(db_session, user_id)
    db_session.commit()
    monkeypatch.setattr(progress_api, "utcnow", lambda: NOW)

    response = api.get("/api/v1/me/progress/track", headers=bearer(token))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["season"]["code"] == "T1"
    assert body["season"]["starts_at"].startswith("2026-12-24T15:00:00")
    assert body["season"]["ends_at"].startswith("2027-04-01T03:00:00")
    assert len(body["levels"]) == 11
    assert [row["xp_required"] for row in body["levels"]] == SHORT_XP
    assert [row["item_code"] for row in body["levels"]] == SHORT_ITEM_ORDER
    assert all(row["item_code"] != "q4_emote_joinha" for row in body["levels"])
    assert body["levels"][1]["item_name"] == "Card Basquete"
    assert body["levels"][10]["item_name"] == "Insígnia Fundador"


def test_track_endpoint_on_legacy_2026_q4_stays_thirty_levels(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    api = api_client(client, db_session)
    user_id = make_user(db_session)
    token = make_token(db_session, user_id)
    db_session.commit()
    monkeypatch.setattr(progress_api, "utcnow", lambda: NOW)

    response = api.get("/api/v1/me/progress/track", headers=bearer(token))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["season"]["code"] == "2026-Q4"
    assert len(body["levels"]) == 30
    assert body["levels"][3]["item_code"] == "q4_emote_joinha"
