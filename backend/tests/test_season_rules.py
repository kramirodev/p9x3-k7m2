"""Regras de temporada (``season_rules``): trilha curta, teto e claims.

A temporada 2026-Q4 continua com 30 níveis, 150 XP por nível e teto de 1.000.
A partir de 2027-Q1 a temporada tem 11 níveis com limiares proporcionais
fechando em 2.400 XP e teto de 500 XP por dia (Q-88). Nenhum número fica
hardcoded no fluxo: tudo vem da regra.
"""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1.progress import build_progress
from app.modules.finance.models import FinanceEvent
from app.modules.lobby_keys.models import LobbyKey
from app.modules.season.models import (
    Badge,
    PlayerBadge,
    PlayerItem,
    Season,
    SeasonItem,
    SeasonTrackLevel,
)
from app.modules.season.service import (
    DAILY_XP_CAP,
    ClaimError,
    award_xp,
    claim_level,
    level_for,
    level_thresholds,
    progress_for,
    rules_for,
    seed_current_season,
    seed_season_track,
    tier_for,
    xp_day,
    xp_for_level,
)
from app.modules.tickets.service import get_balance
from tests.helpers_results import make_user
from tests.migration_head import BACKEND_ROOT

NOW_2026 = datetime(2026, 12, 10, 15, 0, tzinfo=UTC)
NOW_2027 = datetime(2027, 2, 10, 15, 0, tzinfo=UTC)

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
SHORT_TICKETS = [0] * 11
SHORT_KEYS = [1, 0, 0, 1, 0, 1, 0, 0, 2, 0, 0]
SHORT_PASS_LEVELS = {3, 7, 9, 10}
CARD_ITEMS = {
    "card_basquete": ("Card Basquete", "cards/basquete"),
    "card_praia_sunset": ("Card Praia Sunset", "cards/praia-sunset"),
    "card_futebol": ("Card Futebol", "cards/futebol"),
    "card_ceu_branco": ("Card Céu Branco", "cards/ceu-branco"),
    "card_volei": ("Card Vôlei", "cards/volei"),
    "card_ceu_preto": ("Card Céu Preto", "cards/ceu-preto"),
}


def new_season(db_session: Session) -> Season:
    return seed_current_season(db_session, now=NOW_2027)


def short_track(db_session: Session, season: Season) -> list[SeasonTrackLevel]:
    return list(
        db_session.scalars(
            select(SeasonTrackLevel)
            .where(SeasonTrackLevel.season_id == season.id)
            .order_by(SeasonTrackLevel.level)
        ).all()
    )


def test_new_season_gets_short_rules_and_track(db_session: Session) -> None:
    season = new_season(db_session)
    rules = rules_for(db_session, season)
    assert rules is not None
    assert (
        rules.daily_xp_cap,
        rules.total_xp,
        rules.levels_count,
    ) == (500, 2400, 11)

    seed_season_track(db_session, season)
    levels = short_track(db_session, season)
    assert [row.level for row in levels] == list(range(1, 12))
    assert [row.xp_required for row in levels] == SHORT_XP
    assert levels[-1].xp_required == 2400
    assert [row.item_code for row in levels] == SHORT_ITEM_ORDER
    assert [row.free_tickets for row in levels] == SHORT_TICKETS
    assert sum(row.free_tickets for row in levels) == 0
    assert [row.lobby_keys for row in levels] == SHORT_KEYS
    assert sum(row.lobby_keys for row in levels) == 5
    assert {row.level for row in levels if row.track == "pass"} == SHORT_PASS_LEVELS
    assert {row.level for row in levels if row.track == "free"} == {1, 2, 4, 5, 6, 8, 11}

    # Cards são itens reais de categoria ``card`` e a insígnia é ``badge``.
    for code, (name, artwork_ref) in CARD_ITEMS.items():
        item = db_session.scalar(select(SeasonItem).where(SeasonItem.code == code))
        assert item is not None
        assert (item.name, item.category, item.artwork_ref) == (name, "card", artwork_ref)
    founder = db_session.scalar(select(SeasonItem).where(SeasonItem.code == "badge_fundador"))
    assert founder is not None
    assert (founder.name, founder.category, founder.artwork_ref) == (
        "Insígnia Fundador",
        "badge",
        "insignias/fundador",
    )

    # Idempotente: semear de novo não duplica degraus nem itens.
    item_count = db_session.scalar(select(func.count()).select_from(SeasonItem))
    seed_season_track(db_session, season)
    assert len(short_track(db_session, season)) == 11
    assert db_session.scalar(select(func.count()).select_from(SeasonItem)) == item_count


def test_short_track_thresholds_are_exact_and_proportional(db_session: Session) -> None:
    season = new_season(db_session)
    rules = rules_for(db_session, season)
    thresholds = level_thresholds(rules)
    assert list(thresholds) == SHORT_XP
    assert thresholds[-1] == 2400
    assert all(left < right for left, right in zip(thresholds, thresholds[1:], strict=False))

    for level, required in enumerate(SHORT_XP, start=1):
        assert level_for(required - 1, thresholds=thresholds) == level - 1
        assert level_for(required, thresholds=thresholds) == level
        assert xp_for_level(level, thresholds=thresholds) == required
    assert xp_for_level(12, thresholds=thresholds) == 2400
    assert level_for(2_400, thresholds=thresholds) == 11
    assert level_for(9_999, thresholds=thresholds) == 11


def test_2026_q4_keeps_thirty_levels_and_untouched(db_session: Session) -> None:
    season = seed_current_season(db_session, now=NOW_2026)
    assert season.code == "2026-Q4"
    assert rules_for(db_session, season) is None

    seed_season_track(db_session, season)
    levels = short_track(db_session, season)
    assert len(levels) == 30
    assert levels[0].xp_required == 150
    assert levels[-1].xp_required == 150 * 30
    assert sum(row.free_tickets for row in levels) == 6
    assert level_for(150 * 30) == 30
    assert DAILY_XP_CAP == 1_000

    # Criar a temporada nova não altera a trilha nem cria regra na anterior.
    new_season(db_session)
    assert rules_for(db_session, season) is None
    assert len(short_track(db_session, season)) == 30


def test_short_track_drives_level_and_next_level_xp(db_session: Session) -> None:
    season = new_season(db_session)
    seed_season_track(db_session, season)
    user_id = make_user(db_session)
    award_xp(
        db_session,
        user_id=user_id,
        season=season,
        amount=600,
        source="admin",
        idempotency_key="admin:600",
        now=NOW_2027,
    )
    db_session.commit()

    view = build_progress(db_session, user_id, NOW_2027)
    assert view is not None
    # 600 XP passa dos limiares 218 e 436; o próximo degrau é 655.
    assert (view.xp_total, view.level, view.next_level_xp) == (600, 2, 655)

    award_xp(
        db_session,
        user_id=user_id,
        season=season,
        amount=1_800,
        source="admin",
        idempotency_key="admin:1800",
        now=NOW_2027,
    )
    db_session.commit()
    view = build_progress(db_session, user_id, NOW_2027)
    assert view is not None
    assert (view.level, view.next_level_xp, view.tier) == (11, None, "ouro")


def test_tier_cutoffs_follow_track_format(db_session: Session) -> None:
    short = new_season(db_session)
    short_rules = rules_for(db_session, short)
    assert short_rules is not None
    assert [tier_for(level, rules=short_rules) for level in (3, 4, 7, 8, 11)] == [
        "bronze",
        "prata",
        "prata",
        "ouro",
        "ouro",
    ]

    legacy = seed_current_season(db_session, now=NOW_2026)
    legacy_rules = rules_for(db_session, legacy)
    assert legacy_rules is None
    assert [tier_for(level, rules=legacy_rules) for level in (9, 10, 20)] == [
        "bronze",
        "prata",
        "ouro",
    ]


def test_daily_cap_is_500_on_new_season(db_session: Session) -> None:
    season = new_season(db_session)
    user_id = make_user(db_session)

    record = award_xp(
        db_session,
        user_id=user_id,
        season=season,
        amount=600,
        source="match",
        idempotency_key="match:600",
        now=NOW_2027,
    )
    assert record.xp_total == 500
    # 500 XP já cruzou os limiares 218 e 436 (nível 2), longe do 655.
    assert record.level == 2

    events = list(
        db_session.scalars(select(FinanceEvent).where(FinanceEvent.event_type == "xp.capped")).all()
    )
    assert len(events) == 1
    metadata = events[0].event_metadata
    assert metadata["cap"] == 500
    assert metadata["xp_gross"] == 600
    assert metadata["xp_credited"] == 500
    assert metadata["day"] == xp_day(NOW_2027).isoformat()

    # Segundo crédito no mesmo dia não passa do teto nem duplica o evento.
    again = award_xp(
        db_session,
        user_id=user_id,
        season=season,
        amount=100,
        source="match",
        idempotency_key="match:100",
        now=NOW_2027,
    )
    assert again.xp_total == 500
    assert (
        db_session.scalar(
            select(func.count())
            .select_from(FinanceEvent)
            .where(FinanceEvent.event_type == "xp.capped")
        )
        == 1
    )


def test_daily_cap_stays_1000_on_2026_q4(db_session: Session) -> None:
    season = seed_current_season(db_session, now=NOW_2026)
    user_id = make_user(db_session)

    record = award_xp(
        db_session,
        user_id=user_id,
        season=season,
        amount=1_200,
        source="match",
        idempotency_key="match:1200",
        now=NOW_2026,
    )
    assert record.xp_total == 1_000
    event = db_session.scalar(select(FinanceEvent).where(FinanceEvent.event_type == "xp.capped"))
    assert event is not None and event.event_metadata["cap"] == 1_000


def lobby_key_count(db_session: Session, user_id: object) -> int:
    return int(
        db_session.scalar(
            select(func.count()).select_from(LobbyKey).where(LobbyKey.user_id == user_id)
        )
        or 0
    )


def owned_item_codes(db_session: Session, user_id: object) -> set[str]:
    return set(
        db_session.scalars(select(PlayerItem.item_code).where(PlayerItem.user_id == user_id)).all()
    )


def test_claim_short_track_rewards_and_pass_rules(db_session: Session) -> None:
    season = new_season(db_session)
    seed_season_track(db_session, season)
    user_id = make_user(db_session)
    progress_for(db_session, user_id, season).xp_total = 2_400
    db_session.commit()

    # Níveis pagos exigem passe antes de qualquer concessão.
    for level in sorted(SHORT_PASS_LEVELS):
        with pytest.raises(ClaimError, match="pass_required"):
            claim_level(db_session, user_id=user_id, season=season, level=level)

    # Chaves dos níveis free (1, 4, 6) não exigem passe; trilha não dá ingressos.
    for level, expected_keys in ((1, 1), (4, 2), (6, 3)):
        _claim, item_code, tickets = claim_level(
            db_session, user_id=user_id, season=season, level=level
        )
        assert (item_code, tickets) == (None, 0)
        assert lobby_key_count(db_session, user_id) == expected_keys
    assert get_balance(db_session, user_id) == 0

    # Cards free (N2, N5, N8) viram PlayerItem.
    for level, code in ((2, "card_basquete"), (5, "card_futebol"), (8, "card_volei")):
        _claim, item_code, _tickets = claim_level(
            db_session, user_id=user_id, season=season, level=level
        )
        assert item_code == code
    assert owned_item_codes(db_session, user_id) == {
        "card_basquete",
        "card_futebol",
        "card_volei",
    }

    # Cards pagos com passe (N3, N7, N10) e 2 chaves do N9 (pago, com passe).
    for level, code in (
        (3, "card_praia_sunset"),
        (7, "card_ceu_branco"),
        (10, "card_ceu_preto"),
    ):
        _claim, item_code, _tickets = claim_level(
            db_session, user_id=user_id, season=season, level=level, has_pass=True
        )
        assert item_code == code
    assert "card_praia_sunset" in owned_item_codes(db_session, user_id)
    assert "card_ceu_branco" in owned_item_codes(db_session, user_id)
    assert "card_ceu_preto" in owned_item_codes(db_session, user_id)

    claim_level(db_session, user_id=user_id, season=season, level=9, has_pass=True)
    assert lobby_key_count(db_session, user_id) == 5

    # N11 (free) premia a Badge existente ``fundador``, não a da temporada.
    _claim, item_code, _tickets = claim_level(db_session, user_id=user_id, season=season, level=11)
    assert item_code == "badge_fundador"
    badge = db_session.scalar(
        select(Badge)
        .join(PlayerBadge, PlayerBadge.badge_id == Badge.id)
        .where(PlayerBadge.user_id == user_id)
    )
    assert badge is not None
    assert (badge.code, badge.kind) == ("fundador", "founder")
    assert (
        db_session.scalar(
            select(func.count()).select_from(PlayerBadge).where(PlayerBadge.user_id == user_id)
        )
        == 1
    )

    # Reivindicar de novo não duplica ingresso, chave, item nem insígnia.
    claim_level(db_session, user_id=user_id, season=season, level=1)
    claim_level(db_session, user_id=user_id, season=season, level=9, has_pass=True)
    claim_level(db_session, user_id=user_id, season=season, level=11)
    assert get_balance(db_session, user_id) == 0
    assert lobby_key_count(db_session, user_id) == 5
    assert owned_item_codes(db_session, user_id) == {
        "card_basquete",
        "card_praia_sunset",
        "card_futebol",
        "card_ceu_branco",
        "card_volei",
        "card_ceu_preto",
    }
    assert (
        db_session.scalar(
            select(func.count()).select_from(PlayerBadge).where(PlayerBadge.user_id == user_id)
        )
        == 1
    )


def test_founder_badge_reuses_existing_seed_without_duplicate(db_session: Session) -> None:
    season = new_season(db_session)
    seed_season_track(db_session, season)
    user_id = make_user(db_session)
    progress_for(db_session, user_id, season).xp_total = 2_400
    existing = Badge(code="fundador", name="Fundadora", kind="founder")
    db_session.add(existing)
    db_session.flush()

    claim_level(db_session, user_id=user_id, season=season, level=11)
    db_session.flush()

    assert (
        db_session.scalar(select(func.count()).select_from(Badge).where(Badge.code == "fundador"))
        == 1
    )
    record = db_session.scalar(select(PlayerBadge).where(PlayerBadge.user_id == user_id))
    assert record is not None
    assert record.badge_id == existing.id
    assert existing.name == "Fundadora"


def test_legacy_track_keeps_keys_behind_pass_and_season_badge(db_session: Session) -> None:
    season = seed_current_season(db_session, now=NOW_2026)
    seed_season_track(db_session, season)
    without_pass = make_user(db_session)
    with_pass = make_user(db_session)
    for user_id in (without_pass, with_pass):
        progress_for(db_session, user_id, season).xp_total = 4_500
    db_session.commit()

    # Nível legado pago continua barrado sem passe.
    with pytest.raises(ClaimError, match="pass_required"):
        claim_level(db_session, user_id=without_pass, season=season, level=12)
    # Nível legado 20 tem chave, mas sem passe não gera chave.
    claim_level(db_session, user_id=without_pass, season=season, level=20, has_pass=False)
    assert lobby_key_count(db_session, without_pass) == 0

    claim_level(db_session, user_id=with_pass, season=season, level=20, has_pass=True)
    assert lobby_key_count(db_session, with_pass) == 1
    claim_level(db_session, user_id=with_pass, season=season, level=30, has_pass=False)
    badge = db_session.scalar(
        select(Badge)
        .join(PlayerBadge, PlayerBadge.badge_id == Badge.id)
        .where(PlayerBadge.user_id == with_pass)
    )
    assert badge is not None
    assert badge.code == "season_2026_q4"
    assert badge.kind == "season"
    assert db_session.scalar(select(Badge).where(Badge.code == "fundador")) is None


def test_season_rules_migration_is_reviewable_and_single_head() -> None:
    config = Config(str(BACKEND_ROOT / "alembic.ini"))
    script = ScriptDirectory.from_config(config)
    heads = script.get_heads()
    assert len(heads) == 1
    revision = script.get_revision(heads[0])
    assert revision is not None and revision.down_revision is not None

    versions = Path(revision.path).parent
    sources = "\n".join(path.read_text(encoding="utf-8") for path in versions.glob("*.py"))
    assert '"season_rules"' in sources
