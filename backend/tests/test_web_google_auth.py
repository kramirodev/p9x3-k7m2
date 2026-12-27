"""Login com Google no painel web (Q-192): token, vínculo e sessão do painel."""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1.google_auth import get_google_token_verifier
from app.api.v1.web_auth import CSRF_COOKIE_NAME, REFRESH_COOKIE_NAME
from app.core.config import Settings, get_settings
from app.modules.email.models import UserEmail
from app.modules.identity.google_tokens import GoogleKeysUnavailable, GoogleTokenVerifier
from app.modules.identity.models import SecurityEvent, User, UserPassword
from app.modules.profile.models import UserProfile
from tests.email_helpers import (
    active_sessions,
    email_settings,
    login_flow,
    seed_user_with_email,
)
from tests.test_google_auth import (
    ANDROID_CLIENT_ID,
    BASE_TIME,
    WEB_CLIENT_ID,
    _claims,
    _rsa_key,
    _token,
    _verifier,
)

NONCE = "nonce-painel-web-1234567890"


def _web_settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "google_auth_enabled": True,
        "google_client_ids": f"{WEB_CLIENT_ID},{ANDROID_CLIENT_ID}",
        "google_web_client_id": WEB_CLIENT_ID,
        "google_login_max_per_ip": 100,
    }
    values.update(overrides)
    return email_settings(**values)


def _use_web_verifier(
    api: TestClient,
    verifier: GoogleTokenVerifier,
    **settings_overrides: object,
) -> None:
    api.app.dependency_overrides[get_settings] = lambda: _web_settings(**settings_overrides)
    api.app.dependency_overrides[get_google_token_verifier] = lambda: verifier


def _web_token(
    key: Any,
    *,
    claims: dict[str, Any] | None = None,
    nonce: str | None = NONCE,
) -> str:
    values: dict[str, Any] = {"nonce": nonce} if nonce is not None else {}
    if claims:
        values.update(claims)
    return _token(key, claims=_claims(**values))


def _post_google(
    api: TestClient,
    token: str,
    *,
    nonce: str = NONCE,
    device_name: str | None = "Painel",
) -> Any:
    body: dict[str, Any] = {"id_token": token, "nonce": nonce}
    if device_name is not None:
        body["device_name"] = device_name
    return api.post("/api/v1/auth/web/google", json=body)


def test_web_google_config_reflects_env_and_disabled_endpoint(
    email_api: TestClient,
) -> None:
    email_api.app.dependency_overrides[get_settings] = lambda: email_settings()
    config = email_api.get("/api/v1/auth/web/google/config")
    assert config.status_code == 200
    assert config.json() == {"enabled": False, "client_id": None}

    disabled = _post_google(email_api, "x" * 40)
    assert disabled.status_code == 503
    assert disabled.json() == {"detail": {"code": "google_auth_disabled"}}

    # Só o ID do app habilitado não liga o botão do painel.
    email_api.app.dependency_overrides[get_settings] = lambda: _web_settings(
        google_web_client_id=""
    )
    assert email_api.get("/api/v1/auth/web/google/config").json() == {
        "enabled": False,
        "client_id": None,
    }

    email_api.app.dependency_overrides[get_settings] = lambda: _web_settings()
    enabled = email_api.get("/api/v1/auth/web/google/config")
    assert enabled.status_code == 200
    assert enabled.json() == {"enabled": True, "client_id": WEB_CLIENT_ID}


def test_web_google_registration_creates_verified_account_and_panel_session(
    email_api: TestClient,
    db_session: Session,
) -> None:
    key = _rsa_key()
    _use_web_verifier(email_api, _verifier(key))
    token = _web_token(key)

    response = _post_google(email_api, token)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["access_token"]
    assert body["csrf_token"]
    assert body["capabilities"] == []
    assert body["user"]["status"] == "active"
    assert "refresh_token" not in body
    assert token not in response.text

    set_cookie = response.headers.get("set-cookie", "")
    assert REFRESH_COOKIE_NAME in set_cookie
    assert "HttpOnly" in set_cookie
    assert "Path=/api/v1/auth/web" in set_cookie
    assert "SameSite=strict" in set_cookie
    assert CSRF_COOKIE_NAME in set_cookie
    assert email_api.cookies.get(CSRF_COOKIE_NAME) == body["csrf_token"]

    user_id = uuid.UUID(body["user"]["id"])
    user = db_session.get(User, user_id)
    assert user is not None and user.status == "active"
    credential = db_session.scalar(select(UserEmail).where(UserEmail.user_id == user.id))
    assert credential is not None
    assert credential.email_normalized == "jogador.google@example.com"
    assert credential.verified_at is not None
    profile = db_session.get(UserProfile, user.id)
    assert profile is not None and profile.display_name == "JOGADOR GOOGLE"
    assert db_session.get(UserPassword, user.id) is None
    assert len(active_sessions(db_session, user.id)) == 1

    me = email_api.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {body['access_token']}"},
    )
    assert me.status_code == 200
    assert me.json()["id"] == str(user_id)

    refreshed = email_api.post(
        "/api/v1/auth/web/refresh",
        headers={"X-CSRF-Token": body["csrf_token"]},
    )
    assert refreshed.status_code == 200, refreshed.text
    assert refreshed.json()["access_token"] != body["access_token"]
    assert refreshed.json()["user"]["id"] == str(user_id)

    events = list(db_session.scalars(select(SecurityEvent)))
    registered = [e for e in events if e.event_type == "auth.google_registration_completed"]
    assert registered
    assert registered[-1].details.get("surface") == "web"
    for event in events:
        assert token not in str(event.details)


def test_web_google_existing_email_links_same_account_and_keeps_password_login(
    email_api: TestClient,
    db_session: Session,
) -> None:
    user_id, _ = seed_user_with_email(db_session, "existente@gmail.com")
    db_session.commit()
    key = _rsa_key()
    _use_web_verifier(email_api, _verifier(key))
    token = _web_token(
        key,
        claims={"email": "Existente@Gmail.com", "sub": "google-sub-2"},
    )

    response = _post_google(email_api, token)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["user"]["id"] == str(user_id)
    assert db_session.scalar(select(func.count()).select_from(User)) == 1
    assert db_session.scalar(select(func.count()).select_from(UserEmail)) == 1
    assert db_session.get(UserPassword, user_id) is not None

    events = list(db_session.scalars(select(SecurityEvent)))
    logged = [e for e in events if e.event_type == "auth.google_login_completed"]
    assert logged
    assert logged[-1].details.get("surface") == "web"

    password_login = login_flow(email_api, "existente@gmail.com")
    assert password_login["user"]["id"] == str(user_id)


@pytest.mark.parametrize(
    "claims",
    [
        {"aud": "cliente-errado.apps.googleusercontent.com"},
        {"email_verified": False},
        {"email": ""},
        {"iss": "https://evil.example"},
    ],
)
def test_web_google_rejects_invalid_token_claims_without_creating_account(
    email_api: TestClient,
    db_session: Session,
    claims: dict[str, Any],
) -> None:
    key = _rsa_key()
    _use_web_verifier(email_api, _verifier(key))
    token = _web_token(key, claims=claims)

    response = _post_google(email_api, token)

    assert response.status_code == 401
    assert response.json() == {"detail": {"code": "invalid_google_token"}}
    assert token not in response.text
    assert db_session.scalar(select(func.count()).select_from(User)) == 0
    assert db_session.scalar(select(func.count()).select_from(UserEmail)) == 0
    events = list(db_session.scalars(select(SecurityEvent)))
    failed = [e for e in events if e.event_type == "auth.google_login_failed"]
    assert failed
    assert all(e.details.get("surface") == "web" for e in failed)
    for event in events:
        assert token not in str(event.details)


def test_web_google_rejects_invalid_signature(email_api: TestClient, db_session: Session) -> None:
    key = _rsa_key()
    _use_web_verifier(email_api, _verifier(key))
    token = _web_token(_rsa_key())

    response = _post_google(email_api, token)

    assert response.status_code == 401
    assert response.json() == {"detail": {"code": "invalid_google_token"}}
    assert db_session.scalar(select(func.count()).select_from(User)) == 0


def test_web_google_restricts_audience_to_web_client_id(
    email_api: TestClient,
    db_session: Session,
) -> None:
    key = _rsa_key()
    _use_web_verifier(email_api, _verifier(key))
    token = _web_token(key, claims={"aud": ANDROID_CLIENT_ID})

    response = _post_google(email_api, token)

    assert response.status_code == 401
    assert response.json() == {"detail": {"code": "invalid_google_token"}}
    assert db_session.scalar(select(func.count()).select_from(User)) == 0
    events = list(db_session.scalars(select(SecurityEvent)))
    failed = [e for e in events if e.event_type == "auth.google_login_failed"]
    assert any(e.details.get("reason") == "invalid_audience" for e in failed)


def test_web_google_requires_matching_nonce(email_api: TestClient, db_session: Session) -> None:
    key = _rsa_key()
    _use_web_verifier(email_api, _verifier(key))

    missing = _post_google(email_api, _web_token(key, nonce=None))
    assert missing.status_code == 401
    assert missing.json() == {"detail": {"code": "invalid_google_token"}}

    wrong = _post_google(email_api, _web_token(key, nonce="outro-nonce-123456"))
    assert wrong.status_code == 401
    assert wrong.json() == {"detail": {"code": "invalid_google_token"}}

    mismatched_request = _post_google(email_api, _web_token(key), nonce="nonce-diferente-123")
    assert mismatched_request.status_code == 401
    assert mismatched_request.json() == {"detail": {"code": "invalid_google_token"}}

    assert db_session.scalar(select(func.count()).select_from(User)) == 0


def test_web_google_signup_closed_and_disabled_do_not_create_account(
    email_api: TestClient,
    db_session: Session,
) -> None:
    key = _rsa_key()
    token = _web_token(key)

    _use_web_verifier(email_api, _verifier(key), signup_mode="closed")
    closed = _post_google(email_api, token)
    assert closed.status_code == 403
    assert closed.json() == {"detail": {"code": "signup_closed"}}
    assert db_session.scalar(select(func.count()).select_from(User)) == 0

    _use_web_verifier(email_api, _verifier(key), allow_email_registration=False)
    disabled = _post_google(email_api, token)
    assert disabled.status_code == 403
    assert disabled.json() == {"detail": {"code": "email_registration_disabled"}}
    assert db_session.scalar(select(func.count()).select_from(User)) == 0


def test_web_google_existing_account_logs_in_even_when_signup_is_closed(
    email_api: TestClient,
    db_session: Session,
) -> None:
    user_id, _ = seed_user_with_email(db_session, "fechado@gmail.com")
    db_session.commit()
    key = _rsa_key()
    _use_web_verifier(email_api, _verifier(key), signup_mode="closed")
    token = _web_token(key, claims={"email": "fechado@gmail.com"})

    response = _post_google(email_api, token)

    assert response.status_code == 200, response.text
    assert response.json()["user"]["id"] == str(user_id)


def test_web_google_restricted_account_returns_403(
    email_api: TestClient,
    db_session: Session,
) -> None:
    user_id, _ = seed_user_with_email(db_session, "suspenso@gmail.com", status="suspended")
    db_session.commit()
    key = _rsa_key()
    _use_web_verifier(email_api, _verifier(key))
    token = _web_token(key, claims={"email": "suspenso@gmail.com"})

    response = _post_google(email_api, token)

    assert response.status_code == 403
    assert response.json() == {"detail": {"code": "account_restricted"}}
    assert len(active_sessions(db_session, user_id)) == 0
    events = list(db_session.scalars(select(SecurityEvent)))
    failed = [e for e in events if e.event_type == "auth.google_login_failed"]
    assert any(
        e.details.get("reason") == "account_restricted" and e.details.get("surface") == "web"
        for e in failed
    )


def test_web_google_rate_limits_by_ip(email_api: TestClient, db_session: Session) -> None:
    key = _rsa_key()
    _use_web_verifier(email_api, _verifier(key), google_login_max_per_ip=1)
    token = _web_token(_rsa_key())

    first = _post_google(email_api, token)
    assert first.status_code == 401

    second = _post_google(email_api, token)
    assert second.status_code == 429
    assert second.json() == {"detail": {"code": "rate_limited"}}
    assert second.headers.get("Retry-After")
    events = list(db_session.scalars(select(SecurityEvent)))
    failed = [e for e in events if e.event_type == "auth.google_login_failed"]
    assert any(e.details.get("reason") == "rate_limit" for e in failed)


def test_web_google_keys_unavailable_returns_503(
    email_api: TestClient,
    db_session: Session,
) -> None:
    def unavailable() -> dict[str, Any]:
        raise GoogleKeysUnavailable("offline")

    key = _rsa_key()
    verifier = GoogleTokenVerifier(
        [WEB_CLIENT_ID],
        fetch_jwks=unavailable,
        clock=lambda: BASE_TIME,
        monotonic=lambda: 10.0,
    )
    _use_web_verifier(email_api, verifier)
    token = _web_token(key)

    response = _post_google(email_api, token)

    assert response.status_code == 503
    assert response.json() == {"detail": {"code": "google_auth_unavailable"}}
    assert db_session.scalar(select(func.count()).select_from(User)) == 0
