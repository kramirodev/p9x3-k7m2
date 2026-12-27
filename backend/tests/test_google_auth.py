"""Login e cadastro com Google: ID token validado e vínculo por e-mail (Q-170/Q-197)."""

from __future__ import annotations

import base64
import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1.google_auth import get_google_token_verifier
from app.core.config import Settings, get_settings
from app.modules.email.models import UserEmail
from app.modules.identity.google_tokens import (
    GoogleKeysUnavailable,
    GoogleTokenError,
    GoogleTokenVerifier,
)
from app.modules.identity.models import SecurityEvent, User, UserPassword
from app.modules.profile.models import UserProfile
from tests.email_helpers import (
    active_sessions,
    email_settings,
    login_flow,
    seed_user_with_email,
)

BASE_TIME = datetime(2026, 12, 26, 15, 0, tzinfo=UTC)
WEB_CLIENT_ID = "web-client.apps.googleusercontent.com"
ANDROID_CLIENT_ID = "android-client.apps.googleusercontent.com"


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _rsa_key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _jwk(private_key: rsa.RSAPrivateKey, kid: str = "kid-1") -> dict[str, str]:
    numbers = private_key.public_key().public_numbers()
    modulus = numbers.n.to_bytes((numbers.n.bit_length() + 7) // 8, "big")
    exponent = numbers.e.to_bytes((numbers.e.bit_length() + 7) // 8, "big")
    return {
        "kty": "RSA",
        "kid": kid,
        "use": "sig",
        "alg": "RS256",
        "n": _b64url(modulus),
        "e": _b64url(exponent),
    }


def _claims(**overrides: Any) -> dict[str, Any]:
    claims: dict[str, Any] = {
        "iss": "https://accounts.google.com",
        "aud": WEB_CLIENT_ID,
        "sub": "google-subject-1",
        "email": "jogador.google@example.com",
        "email_verified": True,
        "name": "Jogador Google",
        "iat": int(BASE_TIME.timestamp()),
        "exp": int((BASE_TIME + timedelta(hours=1)).timestamp()),
    }
    claims.update(overrides)
    return claims


def _token(
    private_key: rsa.RSAPrivateKey,
    *,
    kid: str = "kid-1",
    claims: dict[str, Any] | None = None,
) -> str:
    header = {"alg": "RS256", "typ": "JWT", "kid": kid}
    header_part = _b64url(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    payload_part = _b64url(json.dumps(claims or _claims(), separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header_part}.{payload_part}".encode("ascii")
    signature = private_key.sign(signing_input, padding.PKCS1v15(), hashes.SHA256())
    return f"{header_part}.{payload_part}.{_b64url(signature)}"


def _verifier(
    private_key: rsa.RSAPrivateKey,
    *,
    kid: str = "kid-1",
    fetch_calls: list[int] | None = None,
) -> GoogleTokenVerifier:
    def fetch() -> dict[str, Any]:
        if fetch_calls is not None:
            fetch_calls.append(1)
        return {"keys": [_jwk(private_key, kid)]}

    return GoogleTokenVerifier(
        [WEB_CLIENT_ID, ANDROID_CLIENT_ID],
        fetch_jwks=fetch,
        clock=lambda: BASE_TIME,
        monotonic=lambda: 10.0,
    )


def _google_settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "google_auth_enabled": True,
        "google_client_ids": f"{WEB_CLIENT_ID},{ANDROID_CLIENT_ID}",
        "google_login_max_per_ip": 100,
    }
    values.update(overrides)
    return email_settings(**values)


def _use_verifier(
    api: TestClient,
    verifier: GoogleTokenVerifier,
    **settings_overrides: object,
) -> None:
    api.app.dependency_overrides[get_settings] = lambda: _google_settings(**settings_overrides)
    api.app.dependency_overrides[get_google_token_verifier] = lambda: verifier


def _post_login(
    api: TestClient,
    token: str,
    *,
    device_name: str | None = "Aparelho",
    platform: str = "android",
    headers: dict[str, str] | None = None,
):
    body: dict[str, Any] = {"id_token": token, "platform": platform}
    if device_name is not None:
        body["device_name"] = device_name
    return api.post(
        "/api/v1/auth/google",
        json=body,
        headers=headers or {},
    )


def _post_register(
    api: TestClient,
    token: str,
    *,
    display_name: str | None = "Nome Informado",
    device_name: str | None = "Aparelho",
    platform: str = "android",
    referral_code: str | None = None,
    headers: dict[str, str] | None = None,
):
    body: dict[str, Any] = {"id_token": token, "platform": platform}
    if display_name is not None:
        body["display_name"] = display_name
    if device_name is not None:
        body["device_name"] = device_name
    if referral_code is not None:
        body["referral_code"] = referral_code
    return api.post(
        "/api/v1/auth/google/register",
        json=body,
        headers=headers or {},
    )


def test_verifier_accepts_valid_rs256_token_and_caches_jwks() -> None:
    key = _rsa_key()
    calls: list[int] = []
    verifier = _verifier(key, fetch_calls=calls)
    token = _token(key)
    identity = verifier.verify(token)
    assert identity.email == "jogador.google@example.com"
    assert identity.name == "Jogador Google"
    assert identity.audience == WEB_CLIENT_ID
    again = verifier.verify(token)
    assert again.email == identity.email
    assert len(calls) == 1


@pytest.mark.parametrize(
    "overrides",
    [
        {"aud": "outro-client.apps.googleusercontent.com"},
        {"iss": "https://evil.example"},
        {"exp": int(BASE_TIME.timestamp()) - 120},
        {"email_verified": False},
        {"email": ""},
        {"sub": ""},
    ],
)
def test_verifier_rejects_invalid_claims(overrides: dict[str, Any]) -> None:
    key = _rsa_key()
    verifier = _verifier(key)
    token = _token(key, claims=_claims(**overrides))
    with pytest.raises(GoogleTokenError):
        verifier.verify(token)


def test_verifier_enforces_expected_nonce_when_requested() -> None:
    key = _rsa_key()
    verifier = _verifier(key)
    token_with_nonce = _token(key, claims=_claims(nonce="nonce-esperado-123"))
    assert verifier.verify(token_with_nonce, expected_nonce="nonce-esperado-123").nonce == (
        "nonce-esperado-123"
    )
    with pytest.raises(GoogleTokenError):
        verifier.verify(token_with_nonce, expected_nonce="outro-nonce-123")
    token_without_nonce = _token(key, claims=_claims())
    with pytest.raises(GoogleTokenError):
        verifier.verify(token_without_nonce, expected_nonce="nonce-esperado-123")


def test_verifier_rejects_tampered_signature_alg_none_and_unknown_key() -> None:
    key = _rsa_key()
    verifier = _verifier(key)
    token = _token(key)
    header, payload, signature = token.split(".")
    replacement = "A" if signature[-2] != "A" else "B"
    tampered = f"{header}.{payload}.{signature[:-2]}{replacement}{signature[-1]}"
    with pytest.raises(GoogleTokenError):
        verifier.verify(tampered)

    header_none = _b64url(b'{"alg":"none","kid":"kid-1"}')
    none_token = f"{header_none}.{payload}."
    with pytest.raises(GoogleTokenError):
        verifier.verify(none_token)

    unknown_kid = _token(key, kid="kid-unknown")
    with pytest.raises(GoogleTokenError):
        verifier.verify(unknown_kid)


def test_verifier_fails_closed_when_jwks_is_unavailable() -> None:
    def unavailable() -> dict[str, Any]:
        raise GoogleKeysUnavailable("offline")

    verifier = GoogleTokenVerifier(
        [WEB_CLIENT_ID],
        fetch_jwks=unavailable,
        clock=lambda: BASE_TIME,
        monotonic=lambda: 10.0,
    )
    with pytest.raises(GoogleKeysUnavailable):
        verifier.verify(_token(_rsa_key()))


def test_google_login_new_email_requires_signup_and_does_not_create_account(
    email_api: TestClient,
    db_session: Session,
) -> None:
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key))
    token = _token(key)

    response = _post_login(email_api, token)

    assert response.status_code == 409, response.text
    detail = response.json()["detail"]
    assert detail["code"] == "google_signup_required"
    assert detail["message"]
    assert token not in response.text
    assert db_session.scalar(select(func.count()).select_from(User)) == 0
    assert db_session.scalar(select(func.count()).select_from(UserEmail)) == 0
    assert db_session.scalar(select(func.count()).select_from(UserProfile)) == 0
    assert db_session.scalar(select(func.count()).select_from(UserPassword)) == 0
    events = list(db_session.scalars(select(SecurityEvent)))
    failed = [event for event in events if event.event_type == "auth.google_login_failed"]
    assert any(
        event.details.get("reason") == "signup_required"
        and event.details.get("surface") == "android"
        for event in failed
    )
    for event in events:
        assert token not in str(event.details)


@pytest.mark.parametrize(
    ("overrides", "code"),
    [
        ({"signup_mode": "closed"}, "signup_closed"),
        ({"allow_email_registration": False}, "email_registration_disabled"),
    ],
)
def test_google_login_new_email_respects_signup_closed_and_disabled(
    email_api: TestClient,
    db_session: Session,
    overrides: dict[str, object],
    code: str,
) -> None:
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key), **overrides)
    token = _token(key)

    response = _post_login(email_api, token)

    assert response.status_code == 403, response.text
    assert response.json() == {"detail": {"code": code}}
    assert db_session.scalar(select(func.count()).select_from(User)) == 0


def test_google_login_existing_account_still_logs_in_when_signup_is_closed(
    email_api: TestClient,
    db_session: Session,
) -> None:
    user_id, _ = seed_user_with_email(db_session, "fechado@gmail.com")
    db_session.commit()
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key), signup_mode="closed")
    token = _token(key, claims=_claims(email="fechado@gmail.com"))

    response = _post_login(email_api, token)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["user"]["id"] == str(user_id)
    assert len(active_sessions(db_session, user_id)) == 1


def test_google_login_restricted_account_returns_403(
    email_api: TestClient,
    db_session: Session,
) -> None:
    user_id, _ = seed_user_with_email(db_session, "suspenso@gmail.com", status="suspended")
    db_session.commit()
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key))
    token = _token(key, claims=_claims(email="suspenso@gmail.com"))

    response = _post_login(email_api, token)

    assert response.status_code == 403
    assert response.json() == {"detail": {"code": "account_restricted"}}
    assert len(active_sessions(db_session, user_id)) == 0


def test_google_register_creates_verified_account_with_informed_name(
    email_api: TestClient,
    db_session: Session,
) -> None:
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key))
    token = _token(key, claims=_claims(aud=ANDROID_CLIENT_ID, name="Nome do Google"))

    response = _post_register(
        email_api,
        token,
        display_name="  Nome   Informado ",
        device_name="Aparelho",
        platform="android",
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["user"]["status"] == "active"
    assert body["access_token"] and body["refresh_token"]
    assert token not in response.text

    user_id = uuid.UUID(body["user"]["id"])
    user = db_session.get(User, user_id)
    assert user is not None and user.status == "active"
    credential = db_session.scalar(select(UserEmail).where(UserEmail.user_id == user.id))
    assert credential is not None
    assert credential.email_normalized == "jogador.google@example.com"
    assert credential.verified_at is not None
    profile = db_session.get(UserProfile, user.id)
    assert profile is not None and profile.display_name == "NOME INFORMADO"
    assert db_session.get(UserPassword, user.id) is None
    assert len(active_sessions(db_session, user.id)) == 1

    me = email_api.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {body['access_token']}"},
    )
    assert me.status_code == 200
    assert me.json()["id"] == str(user_id)

    events = list(db_session.scalars(select(SecurityEvent)))
    registered = [e for e in events if e.event_type == "auth.google_registration_completed"]
    assert registered
    assert registered[-1].details.get("surface") == "android"
    for event in events:
        assert token not in str(event.details)
        assert "jogador.google@example.com" not in str(event.details)


def test_google_register_duplicate_submit_is_idempotent_login(
    email_api: TestClient,
    db_session: Session,
) -> None:
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key))
    token = _token(key)

    first = _post_register(email_api, token, display_name="Nome Informado")
    assert first.status_code == 200, first.text
    second = _post_register(email_api, token, display_name="Outro Nome")

    assert second.status_code == 200, second.text
    assert second.json()["user"]["id"] == first.json()["user"]["id"]
    assert db_session.scalar(select(func.count()).select_from(User)) == 1
    assert db_session.scalar(select(func.count()).select_from(UserEmail)) == 1
    user_id = uuid.UUID(first.json()["user"]["id"])
    profile = db_session.get(UserProfile, user_id)
    assert profile is not None and profile.display_name == "NOME INFORMADO"
    assert len(active_sessions(db_session, user_id)) == 2
    event_types = list(db_session.scalars(select(SecurityEvent.event_type)))
    assert event_types.count("auth.google_registration_completed") == 1
    assert "auth.google_login_completed" in event_types


def test_google_register_existing_account_from_email_login_is_idempotent(
    email_api: TestClient,
    db_session: Session,
) -> None:
    user_id, _ = seed_user_with_email(db_session, "existente@gmail.com")
    db_session.commit()
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key))
    token = _token(key, claims=_claims(email="Existente@Gmail.com", sub="google-sub-2"))

    response = _post_register(email_api, token, display_name="Nome Novo")

    assert response.status_code == 200, response.text
    assert response.json()["user"]["id"] == str(user_id)
    assert db_session.scalar(select(func.count()).select_from(User)) == 1
    assert db_session.scalar(select(func.count()).select_from(UserEmail)) == 1
    assert db_session.get(UserPassword, user_id) is not None
    assert db_session.scalar(select(func.count()).select_from(UserProfile)) == 0


@pytest.mark.parametrize(
    "claims",
    [
        {"aud": "cliente-errado.apps.googleusercontent.com"},
        {"email_verified": False},
        {"email": ""},
    ],
)
def test_google_register_rejects_invalid_token_claims_without_creating_account(
    email_api: TestClient,
    db_session: Session,
    claims: dict[str, Any],
) -> None:
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key))
    token = _token(key, claims=_claims(**claims))

    response = _post_register(email_api, token)

    assert response.status_code == 401
    assert response.json() == {"detail": {"code": "invalid_google_token"}}
    assert token not in response.text
    assert db_session.scalar(select(func.count()).select_from(User)) == 0
    events = list(db_session.scalars(select(SecurityEvent)))
    assert any(
        event.event_type == "auth.google_login_failed"
        and event.details.get("reason") == "invalid_token"
        for event in events
    )
    for event in events:
        assert token not in str(event.details)


def test_google_register_rejects_invalid_signature(
    email_api: TestClient,
    db_session: Session,
) -> None:
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key))
    token = _token(_rsa_key())

    response = _post_register(email_api, token)

    assert response.status_code == 401
    assert response.json() == {"detail": {"code": "invalid_google_token"}}
    assert db_session.scalar(select(func.count()).select_from(User)) == 0


@pytest.mark.parametrize("display_name", ["", "   ", "Ab", "A" * 61])
def test_google_register_rejects_empty_or_invalid_display_name(
    email_api: TestClient,
    db_session: Session,
    display_name: str,
) -> None:
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key))
    token = _token(key)

    response = _post_register(email_api, token, display_name=display_name)

    assert response.status_code == 422, response.text
    assert db_session.scalar(select(func.count()).select_from(User)) == 0


def test_google_register_requires_display_name_field(
    email_api: TestClient,
    db_session: Session,
) -> None:
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key))
    token = _token(key)

    response = _post_register(email_api, token, display_name=None)

    assert response.status_code == 422
    assert db_session.scalar(select(func.count()).select_from(User)) == 0


@pytest.mark.parametrize(
    ("overrides", "code"),
    [
        ({"signup_mode": "closed"}, "signup_closed"),
        ({"allow_email_registration": False}, "email_registration_disabled"),
    ],
)
def test_google_register_respects_signup_closed_and_disabled(
    email_api: TestClient,
    db_session: Session,
    overrides: dict[str, object],
    code: str,
) -> None:
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key), **overrides)
    token = _token(key)

    response = _post_register(email_api, token)

    assert response.status_code == 403, response.text
    assert response.json() == {"detail": {"code": code}}
    assert db_session.scalar(select(func.count()).select_from(User)) == 0


def test_google_register_success_does_not_reuse_google_name(
    email_api: TestClient,
    db_session: Session,
) -> None:
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key))
    token = _token(key, claims=_claims(name="Nome Que Nao Deve Ser Usado"))

    response = _post_register(email_api, token, display_name="Nome Escolhido")

    assert response.status_code == 200, response.text
    user_id = uuid.UUID(response.json()["user"]["id"])
    profile = db_session.get(UserProfile, user_id)
    assert profile is not None and profile.display_name == "NOME ESCOLHIDO"


def test_google_register_restricted_account_returns_403(
    email_api: TestClient,
    db_session: Session,
) -> None:
    user_id, _ = seed_user_with_email(db_session, "suspenso@gmail.com", status="suspended")
    db_session.commit()
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key))
    token = _token(key, claims=_claims(email="suspenso@gmail.com"))

    response = _post_register(email_api, token)

    assert response.status_code == 403
    assert response.json() == {"detail": {"code": "account_restricted"}}
    assert len(active_sessions(db_session, user_id)) == 0
    events = list(db_session.scalars(select(SecurityEvent)))
    assert any(
        event.event_type == "auth.google_login_failed"
        and event.details.get("reason") == "account_restricted"
        for event in events
    )


def test_google_register_rate_limited_by_login_ip_limit(
    email_api: TestClient,
    db_session: Session,
) -> None:
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key), google_login_max_per_ip=1)
    token = _token(key)

    first = _post_register(email_api, token)
    assert first.status_code == 200, first.text

    second = _post_register(email_api, token)
    assert second.status_code == 429
    assert second.json() == {"detail": {"code": "rate_limited"}}
    assert second.headers.get("Retry-After")
    assert db_session.scalar(select(func.count()).select_from(User)) == 1


def test_google_register_rate_limited_by_signup_ip_limit(
    email_api: TestClient,
    db_session: Session,
) -> None:
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key), signup_max_per_ip_per_day=1)
    token = _token(key)

    first = _post_register(email_api, token)
    assert first.status_code == 200, first.text

    second = _post_register(email_api, token)
    assert second.status_code == 429
    assert second.json() == {"detail": {"code": "rate_limited"}}
    assert second.headers.get("Retry-After")


def test_google_register_accepts_referral_code_and_rejects_invalid_code(
    email_api: TestClient,
    db_session: Session,
) -> None:
    from app.modules.referrals.models import ReferralInvite
    from app.modules.referrals.service import ensure_code

    referrer_id, _ = seed_user_with_email(db_session, "indicador@example.com")
    code, _ = ensure_code(db_session, referrer_id)
    db_session.commit()
    key = _rsa_key()
    _use_verifier(email_api, _verifier(key))

    ok_token = _token(key)
    response = _post_register(email_api, ok_token, referral_code=code.code)
    assert response.status_code == 200, response.text
    invitee_id = uuid.UUID(response.json()["user"]["id"])
    invite = db_session.scalar(
        select(ReferralInvite).where(ReferralInvite.invitee_user_id == invitee_id)
    )
    assert invite is not None
    assert invite.referrer_user_id == referrer_id
    assert invite.status == "PENDING"

    bad_token = _token(key, claims=_claims(email="invalido@gmail.com", sub="google-sub-9"))
    bad = _post_register(email_api, bad_token, referral_code="AAAAAAA2")
    assert bad.status_code == 422
    assert bad.json() == {"detail": {"code": "invalid_referral_code"}}
    assert (
        db_session.scalar(
            select(func.count())
            .select_from(UserEmail)
            .where(UserEmail.email_normalized == "invalido@gmail.com")
        )
        == 0
    )


def test_google_login_existing_email_links_same_account_and_keeps_password_login(
    email_api: TestClient,
    db_session: Session,
) -> None:
    user_id, _credential_id = seed_user_with_email(
        db_session,
        "existente@gmail.com",
    )
    db_session.commit()
    key = _rsa_key()
    verifier = _verifier(key)
    _use_verifier(email_api, verifier)
    token = _token(key, claims=_claims(email="Existente@Gmail.com", sub="google-sub-2"))
    response = email_api.post("/api/v1/auth/google", json={"id_token": token})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["user"]["id"] == str(user_id)
    assert db_session.scalar(select(func.count()).select_from(User)) == 1
    assert db_session.scalar(select(func.count()).select_from(UserEmail)) == 1
    assert db_session.get(UserPassword, user_id) is not None

    password_login = login_flow(email_api, "existente@gmail.com")
    assert password_login["user"]["id"] == str(user_id)


def test_google_login_wrong_audience_is_rejected_without_creating_account(
    email_api: TestClient,
    db_session: Session,
) -> None:
    key = _rsa_key()
    verifier = _verifier(key)
    _use_verifier(email_api, verifier)
    token = _token(
        key,
        claims=_claims(aud="cliente-errado.apps.googleusercontent.com"),
    )
    response = email_api.post("/api/v1/auth/google", json={"id_token": token})
    assert response.status_code == 401
    assert response.json() == {"detail": {"code": "invalid_google_token"}}
    assert token not in response.text
    assert db_session.scalar(select(func.count()).select_from(User)) == 0
    assert db_session.scalar(select(func.count()).select_from(UserEmail)) == 0
    events = list(db_session.scalars(select(SecurityEvent)))
    failed = [event for event in events if event.event_type == "auth.google_login_failed"]
    assert failed
    assert all(token not in str(event.details) for event in failed)
    for event in events:
        assert token not in str(event.details)


def test_google_login_invalid_signature_returns_401(
    email_api: TestClient,
    db_session: Session,
) -> None:
    key = _rsa_key()
    other_key = _rsa_key()
    verifier = _verifier(key)
    _use_verifier(email_api, verifier)
    token = _token(other_key)
    response = email_api.post("/api/v1/auth/google", json={"id_token": token})
    assert response.status_code == 401
    assert response.json() == {"detail": {"code": "invalid_google_token"}}
    assert db_session.scalar(select(func.count()).select_from(User)) == 0


def test_google_login_disabled_returns_503(email_api: TestClient) -> None:
    email_api.app.dependency_overrides[get_settings] = lambda: _google_settings(
        google_auth_enabled=False
    )
    response = email_api.post(
        "/api/v1/auth/google",
        json={"id_token": "x" * 40},
    )
    assert response.status_code == 503
    assert response.json() == {"detail": {"code": "google_auth_disabled"}}


def test_google_login_keys_unavailable_returns_503(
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
    _use_verifier(email_api, verifier)
    response = email_api.post("/api/v1/auth/google", json={"id_token": _token(key)})
    assert response.status_code == 503
    assert response.json() == {"detail": {"code": "google_auth_unavailable"}}
    assert db_session.scalar(select(func.count()).select_from(User)) == 0
