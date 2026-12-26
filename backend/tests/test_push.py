"""Testes de tokens de push e adaptador de envio."""

from __future__ import annotations

from datetime import timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.push.service import (
    PushError,
    PushService,
    RecordingPushSender,
    is_expo_push_token,
)
from app.modules.social.models import DevicePushToken
from tests.helpers_results import END, make_user

AT = END + timedelta(minutes=2)
ANDROID_TOKEN = "ExponentPushToken[token-1]"
IOS_TOKEN = "ExpoPushToken[token-ios-01]"


def test_register_reassign_and_revoke_token(db_session: Session) -> None:
    first = make_user(db_session)
    second = make_user(db_session)
    service = PushService(db_session)

    token = service.register_token(first, ANDROID_TOKEN, "android", now=AT)
    assert token.user_id == first
    assert db_session.scalar(select(func.count()).select_from(DevicePushToken)) == 1

    reassigned = service.register_token(second, ANDROID_TOKEN, "ios", now=AT)
    assert reassigned.user_id == second
    assert reassigned.platform == "ios"

    service.revoke_token(second, ANDROID_TOKEN, now=AT)
    assert reassigned.revoked_at is not None

    with pytest.raises(PushError):
        service.revoke_token(first, ANDROID_TOKEN, now=AT)
    with pytest.raises(PushError):
        service.register_token(first, "ExpoPushToken[token-2]", "desktop", now=AT)


def test_register_accepts_only_expo_tokens(db_session: Session) -> None:
    user = make_user(db_session)
    service = PushService(db_session)

    assert is_expo_push_token(ANDROID_TOKEN) is True
    assert is_expo_push_token(IOS_TOKEN) is True
    assert is_expo_push_token("fcm-raw-device-token") is False
    assert is_expo_push_token("ExponentPushToken[]") is False
    assert is_expo_push_token(f"ExpoPushToken[{'a' * 250}]") is False

    trimmed = service.register_token(user, f"  {IOS_TOKEN}  ", "ios", now=AT)
    assert trimmed.token == IOS_TOKEN
    with pytest.raises(PushError):
        service.register_token(user, "fcm-raw-device-token", "android", now=AT)


def test_sender_receives_active_tokens_only(db_session: Session) -> None:
    user = make_user(db_session)
    sender = RecordingPushSender()
    service = PushService(db_session, sender=sender)
    service.register_token(user, "ExponentPushToken[active]", "android", now=AT)
    service.register_token(user, "ExponentPushToken[revoked]", "android", now=AT)
    service.revoke_token(user, "ExponentPushToken[revoked]", now=AT)

    sent = service.send_to_user(
        user,
        title="Convite",
        body="Você recebeu um convite",
        data={"lobby_id": "x"},
    )

    assert len(sent) == 1
    assert sent[0].ok is True
    assert sender.sent[0]["token"] == "ExponentPushToken[active]"
