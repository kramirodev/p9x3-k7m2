"""Testes HTTP de chat por lobby."""

from __future__ import annotations

import uuid
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1 import chat as chat_api
from app.infrastructure.database.dependency import get_session
from app.modules.avatar.models import UserAvatar
from app.modules.outbox.models import OutboxEvent
from app.modules.profile.models import UserProfile
from tests.helpers_results import build_match, make_token, make_user


def api_client(client: TestClient, db_session: Session) -> TestClient:
    def override_session() -> Iterator[Session]:
        yield db_session

    client.app.dependency_overrides[get_session] = override_session
    return client


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def post_message(
    api: TestClient,
    token: str,
    lobby_id: uuid.UUID,
    *,
    body: str = "olá",
    key: str = "chat-key-1",
):
    return api.post(
        f"/api/v1/lobbies/{lobby_id}/messages",
        headers={**bearer(token), "Idempotency-Key": key},
        json={"body": body},
    )


def test_chat_requires_authentication(client: TestClient) -> None:
    response = client.get(f"/api/v1/lobbies/{uuid.uuid4()}/messages")
    assert response.status_code == 401


def test_send_list_and_replay_message(client: TestClient, db_session: Session) -> None:
    api = api_client(client, db_session)
    match, users, _, _ = build_match(db_session, checked_in=10)
    token = make_token(db_session, users[0])

    first = post_message(api, token, match.lobby_id, body="bom jogo")
    assert first.status_code == 201
    body = first.json()
    assert body["body"] == "bom jogo"

    replay = post_message(api, token, match.lobby_id, body="bom jogo")
    assert replay.status_code == 201
    assert replay.json()["id"] == body["id"]

    listed = api.get(
        f"/api/v1/lobbies/{match.lobby_id}/messages",
        headers=bearer(token),
    )
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()["messages"]] == [body["id"]]

    assert (
        db_session.scalar(
            select(func.count())
            .select_from(OutboxEvent)
            .where(OutboxEvent.event_type == "lobby.message.created")
        )
        == 1
    )


def test_non_participant_cannot_read_or_send(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    match, _, _, _ = build_match(db_session, checked_in=10)
    outsider = make_user(db_session)
    token = make_token(db_session, outsider)

    assert (
        api.get(
            f"/api/v1/lobbies/{match.lobby_id}/messages",
            headers=bearer(token),
        ).status_code
        == 404
    )
    assert post_message(api, token, match.lobby_id).status_code == 404


def test_missing_idempotency_and_invalid_body(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    match, users, _, _ = build_match(db_session, checked_in=10)
    token = make_token(db_session, users[0])

    missing = api.post(
        f"/api/v1/lobbies/{match.lobby_id}/messages",
        headers=bearer(token),
        json={"body": "oi"},
    )
    assert missing.status_code == 422
    assert missing.json() == {"detail": {"code": "missing_idempotency_key"}}

    empty = post_message(api, token, match.lobby_id, body="   ", key="empty")
    assert empty.status_code == 422
    assert empty.json() == {"detail": {"code": "invalid_message"}}

    long = post_message(api, token, match.lobby_id, body="x" * 2001, key="long")
    assert long.status_code == 422
    assert long.json() == {"detail": {"code": "invalid_message"}}


def test_chat_messages_expose_public_sender_fields(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    api = api_client(client, db_session)
    match, users, _, _ = build_match(db_session, checked_in=10)
    sender_id, anonymous_id = users[0], users[1]
    db_session.add(UserProfile(user_id=sender_id, display_name="JOGADOR CHAT"))
    db_session.add(
        UserAvatar(
            user_id=sender_id,
            source="upload",
            storage_key="avatars/chat.jpg",
            content_type="image/jpeg",
            size_bytes=10,
            width=10,
            height=10,
        )
    )
    db_session.flush()
    sender_token = make_token(db_session, sender_id)
    anonymous_token = make_token(db_session, anonymous_id)

    published: list[tuple[uuid.UUID, dict[str, object]]] = []

    async def capture_publish(lobby_id: uuid.UUID, payload: dict[str, object]) -> int:
        published.append((lobby_id, payload))
        return 1

    monkeypatch.setattr(chat_api.manager, "publish_lobby", capture_publish)

    first = post_message(api, sender_token, match.lobby_id, body="bom jogo", key="sender-1")
    assert first.status_code == 201
    first_body = first.json()
    assert first_body["display_name"] == "JOGADOR CHAT"
    assert first_body["sender_avatar_url"] == f"/api/v1/users/{sender_id}/avatar/content"
    assert first_body["body"] == "bom jogo"
    assert first_body["sender_id"] == str(sender_id)

    # O replay idempotente devolve o mesmo payload aditivo.
    replay = post_message(api, sender_token, match.lobby_id, body="bom jogo", key="sender-1")
    assert replay.status_code == 201
    assert replay.json() == first_body

    # O evento em tempo real publicado no envio já carrega os campos públicos.
    assert len(published) == 1
    lobby_id, payload = published[0]
    assert lobby_id == match.lobby_id
    assert payload["type"] == "lobby.message.created"
    event_data = payload["data"]
    assert isinstance(event_data, dict)
    assert event_data["display_name"] == "JOGADOR CHAT"
    assert event_data["sender_avatar_url"] == f"/api/v1/users/{sender_id}/avatar/content"

    second = post_message(api, anonymous_token, match.lobby_id, body="oi", key="anon-1")
    assert second.status_code == 201
    second_body = second.json()
    assert second_body["display_name"] is None
    assert second_body["sender_avatar_url"] is None
    assert second_body["sender_id"] == str(anonymous_id)

    listed = api.get(
        f"/api/v1/lobbies/{match.lobby_id}/messages",
        headers=bearer(sender_token),
    )
    assert listed.status_code == 200
    by_id = {item["id"]: item for item in listed.json()["messages"]}
    assert by_id[first_body["id"]]["display_name"] == "JOGADOR CHAT"
    assert (
        by_id[first_body["id"]]["sender_avatar_url"] == f"/api/v1/users/{sender_id}/avatar/content"
    )
    assert by_id[second_body["id"]]["display_name"] is None
    assert by_id[second_body["id"]]["sender_avatar_url"] is None
