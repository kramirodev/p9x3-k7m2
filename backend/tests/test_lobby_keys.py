"""Chaves de Lobby: serviço, API, passe e eventos (ADR 0082)."""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.infrastructure.database.dependency import get_session
from app.modules.catalog_v2.models import CatalogV2SeasonPass, CatalogV2Subscription
from app.modules.catalog_v2.seed import get_active_product, seed_catalog_v2
from app.modules.closed_lobbies.models import (
    ClosedLobby,
    ClosedLobbyParticipant,
)
from app.modules.closed_lobbies.service import ActiveLobbyExists, ClosedLobbyService
from app.modules.lobby_keys.models import LobbyKey, LobbyKeyEvent
from app.modules.lobby_keys.service import (
    LobbyKeyRequired,
    balance,
    consume_for_lobby,
    expire_lazy,
    grant,
    hold_for_lobby,
    release_for_lobby,
)
from app.modules.profile.models import SportFormat
from app.modules.season.service import (
    claim_level,
    progress_for,
    seed_current_season,
    seed_season_track,
)
from tests.helpers_results import make_format, make_token, make_user

NOW = datetime(2026, 12, 10, 15, 0, tzinfo=UTC)


@pytest.fixture
def api(client: TestClient, db_session: Session) -> TestClient:
    def override_session() -> Iterator[Session]:
        yield db_session

    client.app.dependency_overrides[get_session] = override_session
    return client


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def create_body(sport_format: SportFormat, mode: str = "CLOSED") -> dict[str, object]:
    return {
        "format_id": str(sport_format.id),
        "court_type": "PUBLIC",
        "payment_split": "OWNER_100",
        "level": "intermediate",
        "scheduled_start_at": (NOW + timedelta(days=1)).isoformat(),
        "queue_join_mode": mode,
    }


def direct_lobby(
    session: Session,
    sport_format: SportFormat,
    owner_id: uuid.UUID,
    *,
    mode: str = "AUTO",
) -> ClosedLobby:
    lobby = ClosedLobby(
        owner_id=owner_id,
        format_id=sport_format.id,
        format_version=sport_format.version,
        court_type="PUBLIC",
        payment_split="OWNER_100",
        status="OPEN",
        queue_join_mode=mode,
        level="intermediate",
        scheduled_start_at=NOW + timedelta(days=1),
        scheduled_end_at=NOW + timedelta(days=1, hours=1),
        duration_minutes=60,
        min_players=2,
        max_players=sport_format.total_participants,
    )
    session.add(lobby)
    session.flush()
    session.add(
        ClosedLobbyParticipant(
            lobby_id=lobby.id,
            user_id=owner_id,
            team=1,
            level="intermediate",
        )
    )
    session.flush()
    return lobby


def give_key(
    session: Session, user_id: uuid.UUID, *, expires_at: datetime | None = None
) -> LobbyKey:
    return grant(
        session,
        user_id=user_id,
        source="admin",
        expires_at=expires_at or NOW + timedelta(days=30),
        now=NOW,
    )


def give_pass(session: Session, user_id: uuid.UUID, *, expired: bool = False) -> None:
    seed_catalog_v2(session)
    product = get_active_product(session, "passe_temporada")
    assert product is not None
    session.add(
        CatalogV2SeasonPass(
            user_id=user_id,
            product_id=product.id,
            amount_cents=4_249,
            payment_method="pix",
            installments=1,
            catalog_version=2,
            status="active",
            starts_at=NOW - timedelta(days=10),
            ends_at=NOW - timedelta(days=1) if expired else NOW + timedelta(days=80),
            tickets_granted=0,
        )
    )
    session.commit()


def give_subscription(session: Session, user_id: uuid.UUID) -> None:
    seed_catalog_v2(session)
    product = get_active_product(session, "assinatura_mensal_20")
    assert product is not None
    session.add(
        CatalogV2Subscription(
            user_id=user_id,
            product_id=product.id,
            plan_code=product.code,
            tickets_per_month=20,
            amount_cents=6_800,
            payment_method="pix",
            installments=1,
            catalog_version=2,
            status="active",
            starts_at=NOW - timedelta(days=1),
            ends_at=NOW + timedelta(days=20),
        )
    )
    session.commit()


def test_grant_balance_and_lazy_expiry(db_session: Session) -> None:
    user_id = make_user(db_session)
    active = give_key(db_session, user_id)
    expired = give_key(
        db_session,
        user_id,
        expires_at=NOW - timedelta(minutes=1),
    )
    assert balance(db_session, user_id, now=NOW) == 1
    db_session.refresh(expired)

    assert active.status == "AVAILABLE"
    assert expired.status == "EXPIRED"
    kinds = set(
        db_session.scalars(
            select(LobbyKeyEvent.kind).where(LobbyKeyEvent.key_id == expired.id)
        ).all()
    )
    assert kinds == {"granted", "expired"}


def test_hold_consume_is_idempotent_and_release_only_held(
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session)
    owner = make_user(db_session)
    key = give_key(db_session, owner)
    lobby = direct_lobby(db_session, sport_format, owner)
    db_session.commit()

    held = hold_for_lobby(db_session, user_id=owner, lobby_id=lobby.id, now=NOW)
    assert held.id == key.id
    assert held.status == "HELD"
    assert held.held_lobby_id == lobby.id

    first = consume_for_lobby(db_session, lobby.id, now=NOW)
    second = consume_for_lobby(db_session, lobby.id, now=NOW)
    assert first is not None and second is not None
    assert first.id == second.id == key.id
    db_session.refresh(key)
    assert key.status == "CONSUMED"
    consumed_events = db_session.scalar(
        select(func.count(LobbyKeyEvent.id)).where(
            LobbyKeyEvent.key_id == key.id,
            LobbyKeyEvent.kind == "consumed",
        )
    )
    assert consumed_events == 1

    assert release_for_lobby(db_session, lobby.id, now=NOW) is None
    db_session.refresh(key)
    assert key.status == "CONSUMED"


def test_release_returns_key_and_lobby_can_use_it_again(db_session: Session) -> None:
    _, sport_format = make_format(db_session)
    owner = make_user(db_session)
    key = give_key(db_session, owner)
    first = direct_lobby(db_session, sport_format, owner)
    second = direct_lobby(
        db_session,
        sport_format,
        owner,
        mode="CLOSED",
    )
    db_session.commit()

    hold_for_lobby(db_session, user_id=owner, lobby_id=first.id, now=NOW)
    released = release_for_lobby(db_session, first.id, now=NOW)
    assert released is not None
    db_session.refresh(key)
    assert key.status == "AVAILABLE"
    assert key.held_lobby_id is None

    reheld = hold_for_lobby(db_session, user_id=owner, lobby_id=second.id, now=NOW)
    assert reheld.id == key.id
    kinds = set(
        db_session.scalars(select(LobbyKeyEvent.kind).where(LobbyKeyEvent.key_id == key.id)).all()
    )
    assert kinds == {"granted", "held", "released"}


def test_create_closed_is_free_and_queue_mode_requires_key(
    api: TestClient,
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session)

    closed_owner, closed_token = make_user(db_session), None
    closed_token = make_token(db_session, closed_owner)
    closed = api.post(
        "/api/v1/closed-lobbies",
        headers=bearer(closed_token),
        json=create_body(sport_format, "CLOSED"),
    )
    assert closed.status_code == 201, closed.text
    assert closed.json()["queue_join_mode"] == "CLOSED"

    queue_owner = make_user(db_session)
    queue_token = make_token(db_session, queue_owner)
    denied = api.post(
        "/api/v1/closed-lobbies",
        headers=bearer(queue_token),
        json=create_body(sport_format, "AUTO"),
    )
    assert denied.status_code == 409
    assert denied.json()["detail"]["code"] == "lobby_key_required"

    key = give_key(db_session, queue_owner)
    created = api.post(
        "/api/v1/closed-lobbies",
        headers=bearer(queue_token),
        json=create_body(sport_format, "AUTO"),
    )
    assert created.status_code == 201, created.text
    db_session.refresh(key)
    assert key.status == "HELD"
    assert key.held_lobby_id == uuid.UUID(created.json()["id"])

    mine = api.get("/api/v1/me/lobby-keys", headers=bearer(queue_token))
    assert mine.status_code == 200, mine.text
    body = mine.json()
    assert body["balance"] == 0
    assert body["keys"][0]["status"] == "HELD"
    assert body["keys"][0]["lobby_id"] == created.json()["id"]
    assert [event["kind"] for event in body["events"]] == ["held", "granted"]
    assert "lobby_key_events" not in mine.text


def test_mode_switch_holds_and_releases_once(
    api: TestClient,
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session)
    owner = make_user(db_session)
    token = make_token(db_session, owner)
    key = give_key(db_session, owner)
    created = api.post(
        "/api/v1/closed-lobbies",
        headers=bearer(token),
        json=create_body(sport_format, "CLOSED"),
    )
    assert created.status_code == 201, created.text
    lobby_id = created.json()["id"]

    opened = api.patch(
        f"/api/v1/closed-lobbies/{lobby_id}",
        headers=bearer(token),
        json={"queue_join_mode": "AUTO"},
    )
    assert opened.status_code == 200, opened.text
    db_session.refresh(key)
    assert key.status == "HELD"

    approval = api.patch(
        f"/api/v1/closed-lobbies/{lobby_id}",
        headers=bearer(token),
        json={"queue_join_mode": "APPROVAL"},
    )
    assert approval.status_code == 200, approval.text
    held_keys = db_session.scalars(
        select(LobbyKey).where(
            LobbyKey.user_id == owner,
            LobbyKey.status == "HELD",
        )
    ).all()
    assert [item.id for item in held_keys] == [key.id]

    closed = api.patch(
        f"/api/v1/closed-lobbies/{lobby_id}",
        headers=bearer(token),
        json={"queue_join_mode": "CLOSED"},
    )
    assert closed.status_code == 200, closed.text
    db_session.refresh(key)
    assert key.status == "AVAILABLE"
    assert key.held_lobby_id is None
    released_events = db_session.scalar(
        select(func.count(LobbyKeyEvent.id)).where(
            LobbyKeyEvent.key_id == key.id,
            LobbyKeyEvent.kind == "released",
        )
    )
    assert released_events == 1

    again = api.patch(
        f"/api/v1/closed-lobbies/{lobby_id}",
        headers=bearer(token),
        json={"queue_join_mode": "CLOSED"},
    )
    assert again.status_code == 200, again.text
    assert (
        db_session.scalar(
            select(func.count(LobbyKeyEvent.id)).where(
                LobbyKeyEvent.key_id == key.id,
                LobbyKeyEvent.kind == "released",
            )
        )
        == 1
    )


def test_second_active_lobby_is_blocked(api: TestClient, db_session: Session) -> None:
    _, sport_format = make_format(db_session)
    owner = make_user(db_session)
    token = make_token(db_session, owner)
    first = api.post(
        "/api/v1/closed-lobbies",
        headers=bearer(token),
        json=create_body(sport_format),
    )
    assert first.status_code == 201, first.text

    second = api.post(
        "/api/v1/closed-lobbies",
        headers=bearer(token),
        json=create_body(sport_format),
    )
    assert second.status_code == 409
    assert second.json()["detail"]["code"] == "active_lobby_exists"

    lobby = db_session.get(ClosedLobby, uuid.UUID(first.json()["id"]))
    assert lobby is not None
    with pytest.raises(ActiveLobbyExists):
        ClosedLobbyService(db_session).create(
            owner,
            format_id=sport_format.id,
            court_type="PUBLIC",
            payment_split="OWNER_100",
            level="intermediate",
            scheduled_start_at=NOW + timedelta(days=2),
        )


@pytest.mark.parametrize("mode", ["AUTO", "APPROVAL"])
def test_pass_owner_creates_queue_lobby_without_key(
    api: TestClient,
    db_session: Session,
    mode: str,
) -> None:
    _, sport_format = make_format(db_session)
    owner_id = make_user(db_session)
    token = make_token(db_session, owner_id)
    give_pass(db_session, owner_id)

    created = api.post(
        "/api/v1/closed-lobbies",
        headers=bearer(token),
        json=create_body(sport_format, mode),
    )
    assert created.status_code == 201, created.text
    assert created.json()["queue_join_mode"] == mode
    assert (
        db_session.scalar(
            select(func.count()).select_from(LobbyKey).where(LobbyKey.user_id == owner_id)
        )
        == 0
    )
    assert balance(db_session, owner_id, now=NOW) == 0

    cancelled = api.post(
        f"/api/v1/closed-lobbies/{created.json()['id']}/cancel",
        headers=bearer(token),
    )
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["status"] == "CANCELLED"
    assert (
        db_session.scalar(
            select(func.count())
            .select_from(LobbyKeyEvent)
            .where(LobbyKeyEvent.actor_user_id == owner_id)
        )
        == 0
    )


def test_pass_owner_opening_closed_lobby_to_queue_does_not_hold_key(
    api: TestClient,
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session)
    owner_id = make_user(db_session)
    token = make_token(db_session, owner_id)
    give_pass(db_session, owner_id)
    created = api.post(
        "/api/v1/closed-lobbies",
        headers=bearer(token),
        json=create_body(sport_format, "CLOSED"),
    )
    assert created.status_code == 201, created.text
    lobby_id = created.json()["id"]

    opened = api.patch(
        f"/api/v1/closed-lobbies/{lobby_id}",
        headers=bearer(token),
        json={"queue_join_mode": "APPROVAL"},
    )
    assert opened.status_code == 200, opened.text
    assert opened.json()["queue_join_mode"] == "APPROVAL"
    closed = api.patch(
        f"/api/v1/closed-lobbies/{lobby_id}",
        headers=bearer(token),
        json={"queue_join_mode": "CLOSED"},
    )
    assert closed.status_code == 200, closed.text
    assert (
        db_session.scalar(
            select(func.count()).select_from(LobbyKey).where(LobbyKey.user_id == owner_id)
        )
        == 0
    )


def test_pass_activated_after_creation_releases_held_key_on_mode_change(
    api: TestClient,
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session)
    owner_id = make_user(db_session)
    token = make_token(db_session, owner_id)
    key = give_key(db_session, owner_id)
    created = api.post(
        "/api/v1/closed-lobbies",
        headers=bearer(token),
        json=create_body(sport_format, "AUTO"),
    )
    assert created.status_code == 201, created.text
    lobby_id = created.json()["id"]
    db_session.refresh(key)
    assert key.status == "HELD"

    give_pass(db_session, owner_id)
    changed = api.patch(
        f"/api/v1/closed-lobbies/{lobby_id}",
        headers=bearer(token),
        json={"queue_join_mode": "APPROVAL"},
    )
    assert changed.status_code == 200, changed.text
    db_session.refresh(key)
    assert key.status == "AVAILABLE"
    assert key.held_lobby_id is None
    assert (
        db_session.scalar(
            select(func.count(LobbyKeyEvent.id)).where(
                LobbyKeyEvent.key_id == key.id,
                LobbyKeyEvent.kind == "released",
            )
        )
        == 1
    )


def test_expired_pass_does_not_waive_queue_key(api: TestClient, db_session: Session) -> None:
    _, sport_format = make_format(db_session)
    owner_id = make_user(db_session)
    token = make_token(db_session, owner_id)
    give_pass(db_session, owner_id, expired=True)

    denied = api.post(
        "/api/v1/closed-lobbies",
        headers=bearer(token),
        json=create_body(sport_format, "AUTO"),
    )
    assert denied.status_code == 409, denied.text
    assert denied.json()["detail"]["code"] == "lobby_key_required"


def test_subscription_does_not_waive_queue_key(api: TestClient, db_session: Session) -> None:
    _, sport_format = make_format(db_session)
    owner_id = make_user(db_session)
    token = make_token(db_session, owner_id)
    give_subscription(db_session, owner_id)

    denied = api.post(
        "/api/v1/closed-lobbies",
        headers=bearer(token),
        json=create_body(sport_format, "APPROVAL"),
    )
    assert denied.status_code == 409, denied.text
    assert denied.json()["detail"]["code"] == "lobby_key_required"


def test_cancel_returns_held_key_for_non_pass_owner(
    api: TestClient,
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session)
    owner_id = make_user(db_session)
    token = make_token(db_session, owner_id)
    key = give_key(db_session, owner_id)
    created = api.post(
        "/api/v1/closed-lobbies",
        headers=bearer(token),
        json=create_body(sport_format, "AUTO"),
    )
    assert created.status_code == 201, created.text
    db_session.refresh(key)
    assert key.status == "HELD"

    cancelled = api.post(
        f"/api/v1/closed-lobbies/{created.json()['id']}/cancel",
        headers=bearer(token),
    )
    assert cancelled.status_code == 200, cancelled.text
    db_session.refresh(key)
    assert key.status == "AVAILABLE"
    assert key.held_lobby_id is None
    assert (
        db_session.scalar(
            select(func.count(LobbyKeyEvent.id)).where(
                LobbyKeyEvent.key_id == key.id,
                LobbyKeyEvent.kind == "released",
            )
        )
        == 1
    )


def test_claim_level_grants_key_only_with_pass(db_session: Session) -> None:
    season = seed_current_season(db_session, NOW)
    seed_season_track(db_session, season)
    with_pass = make_user(db_session)
    without_pass = make_user(db_session)
    progress_for(db_session, with_pass, season).xp_total = 6_000
    progress_for(db_session, without_pass, season).xp_total = 6_000
    db_session.commit()

    claim_level(db_session, user_id=with_pass, season=season, level=12, has_pass=True)
    claim_level(db_session, user_id=without_pass, season=season, level=20, has_pass=False)
    db_session.commit()

    assert balance(db_session, with_pass, now=NOW) == 1
    assert balance(db_session, without_pass, now=NOW) == 0
    key = db_session.scalars(select(LobbyKey).where(LobbyKey.user_id == with_pass)).one()
    assert key.source == "pass"
    assert key.season_id == season.id
    assert key.expires_at == season.ends_at
    assert key.source_ref == "level:12"

    # Reivindicar de novo não duplica a chave.
    claim_level(db_session, user_id=with_pass, season=season, level=12, has_pass=True)
    db_session.commit()
    assert balance(db_session, with_pass, now=NOW) == 1


def test_hold_without_key_raises(db_session: Session) -> None:
    _, sport_format = make_format(db_session)
    owner = make_user(db_session)
    lobby = direct_lobby(db_session, sport_format, owner)
    db_session.commit()
    with pytest.raises(LobbyKeyRequired):
        hold_for_lobby(db_session, user_id=owner, lobby_id=lobby.id, now=NOW)


def test_expire_lazy_is_idempotent(db_session: Session) -> None:
    user_id = make_user(db_session)
    key = give_key(db_session, user_id, expires_at=NOW - timedelta(seconds=1))
    db_session.commit()

    assert expire_lazy(db_session, user_id, now=NOW) == 1
    assert expire_lazy(db_session, user_id, now=NOW) == 0
    db_session.refresh(key)
    assert key.status == "EXPIRED"
    assert (
        db_session.scalar(
            select(func.count(LobbyKeyEvent.id)).where(
                LobbyKeyEvent.key_id == key.id,
                LobbyKeyEvent.kind == "expired",
            )
        )
        == 1
    )


def test_lobby_keys_endpoint_does_not_leak_other_users(
    api: TestClient,
    db_session: Session,
) -> None:
    first = make_user(db_session)
    second = make_user(db_session)
    first_token = make_token(db_session, first)
    second_token = make_token(db_session, second)
    first_key = give_key(db_session, first)
    give_key(db_session, second)
    db_session.commit()

    response = api.get("/api/v1/me/lobby-keys", headers=bearer(first_token))
    assert response.status_code == 200, response.text
    assert [item["id"] for item in response.json()["keys"]] == [str(first_key.id)]
    assert all(event["key_id"] == str(first_key.id) for event in response.json()["events"])
    assert second_token
