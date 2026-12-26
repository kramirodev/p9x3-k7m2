"""Login com Google via ID token validado no servidor (Q-170)."""

from __future__ import annotations

import threading
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.v1.auth import (
    TokenResponse,
    UserSummary,
    get_device_service,
    get_session_service,
)
from app.api.v1.email_auth import (
    LOGIN_WINDOW_SECONDS,
    _issue_session,
    _token_response,
    get_email_account_service,
    get_email_delivery_service,
)
from app.core.config import Settings, get_settings
from app.core.text import OptionalFreeText
from app.infrastructure.database.dependency import get_session
from app.modules.email.addresses import InvalidEmail, normalize_email
from app.modules.email.alerts import queue_security_alert
from app.modules.email.deliveries import EmailBudgetExhausted, EmailDeliveryService
from app.modules.identity.devices import DeviceService
from app.modules.identity.email_accounts import (
    EmailAccountService,
    InvalidCredentials,
    VerifiedEmailRegistrationNotAllowed,
)
from app.modules.identity.events import (
    GOOGLE_LOGIN_COMPLETED,
    GOOGLE_LOGIN_FAILED,
    GOOGLE_REGISTRATION_COMPLETED,
    record_security_event,
)
from app.modules.identity.google_tokens import (
    GoogleKeysUnavailable,
    GoogleTokenError,
    GoogleTokenVerifier,
)
from app.modules.identity.phone import hash_ip
from app.modules.identity.sessions import SessionService
from app.modules.privacy.service import AccountRestricted
from app.modules.ratelimit.service import RateLimitExceeded, enforce
from app.modules.referrals.service import hash_installation

router = APIRouter(tags=["google-auth"])

_verifier_lock = threading.Lock()
_verifier: GoogleTokenVerifier | None = None
_verifier_signature: tuple[object, ...] | None = None


class GoogleLoginRequest(BaseModel):
    # Sem validações que ecoem o token em resposta 422; o tamanho é conferido
    # pelo verificador e o campo não aparece em repr.
    id_token: str = Field(repr=False)
    device_name: OptionalFreeText = Field(default=None, max_length=80)
    platform: Literal["android", "ios", "web", "unknown"] = "unknown"


def _error(
    status_code: int,
    code: str,
    *,
    retry_after_seconds: int | None = None,
) -> HTTPException:
    headers = {"Retry-After": str(retry_after_seconds)} if retry_after_seconds is not None else None
    return HTTPException(
        status_code=status_code,
        detail={"code": code},
        headers=headers,
    )


def _google_configured(settings: Settings) -> bool:
    return bool(settings.google_auth_enabled and settings.google_client_id_list)


def require_google_auth_enabled(
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    if not _google_configured(settings):
        raise _error(status.HTTP_503_SERVICE_UNAVAILABLE, "google_auth_disabled")


def get_google_token_verifier(
    settings: Annotated[Settings, Depends(get_settings)],
) -> GoogleTokenVerifier:
    """Devolve o verificador compartilhado, preservando o cache do JWKS."""
    if not _google_configured(settings):
        raise _error(status.HTTP_503_SERVICE_UNAVAILABLE, "google_auth_disabled")
    signature: tuple[object, ...] = (
        settings.google_jwks_url,
        settings.google_client_id_list,
        settings.google_jwks_timeout_seconds,
        settings.google_jwks_cache_ttl_seconds,
        settings.google_token_leeway_seconds,
    )
    global _verifier, _verifier_signature
    with _verifier_lock:
        if _verifier is None or _verifier_signature != signature:
            _verifier = GoogleTokenVerifier(
                settings.google_client_id_list,
                jwks_url=settings.google_jwks_url,
                timeout_seconds=settings.google_jwks_timeout_seconds,
                cache_ttl_seconds=settings.google_jwks_cache_ttl_seconds,
                leeway_seconds=settings.google_token_leeway_seconds,
            )
            _verifier_signature = signature
        return _verifier


def reset_google_token_verifier_cache() -> None:
    """Limpa o verificador compartilhado (testes/recarregamento de config)."""
    global _verifier, _verifier_signature
    with _verifier_lock:
        _verifier = None
        _verifier_signature = None


def _request_ip_hash(request: Request, settings: Settings) -> str | None:
    ip = request.client.host if request.client else None
    return hash_ip(ip, settings.phone_hash_secret.get_secret_value()) if ip else None


def _registration_denied_code(settings: Settings) -> str:
    if settings.signup_mode == "closed":
        return "signup_closed"
    return "email_registration_disabled"


def _login_or_register(
    session: Session,
    accounts: EmailAccountService,
    *,
    email: str,
    display_name: str | None,
    installation_hash: str | None,
    allow_registration: bool,
) -> tuple[UserSummary, bool]:
    try:
        account, created = accounts.login_or_register_verified_email(
            email,
            display_name=display_name,
            installation_hash=installation_hash,
            allow_registration=allow_registration,
        )
    except IntegrityError:
        # Corrida entre duas primeiras entradas do mesmo e-mail: a outra
        # transação venceu; relê a credencial já existente sem recriar conta.
        session.rollback()
        account, created = accounts.login_or_register_verified_email(
            email,
            display_name=display_name,
            installation_hash=installation_hash,
            allow_registration=False,
        )
    return UserSummary(id=account.id, status=account.status), created


@router.post(
    "/auth/google",
    response_model=TokenResponse,
    dependencies=[Depends(require_google_auth_enabled)],
)
def login_with_google(
    payload: GoogleLoginRequest,
    request: Request,
    session: Annotated[Session, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
    accounts: Annotated[EmailAccountService, Depends(get_email_account_service)],
    deliveries: Annotated[EmailDeliveryService, Depends(get_email_delivery_service)],
    sessions: Annotated[SessionService, Depends(get_session_service)],
    devices: Annotated[DeviceService, Depends(get_device_service)],
    verifier: Annotated[GoogleTokenVerifier, Depends(get_google_token_verifier)],
    installation_id: Annotated[
        str | None,
        Header(alias="X-Installation-Id", max_length=128),
    ] = None,
) -> TokenResponse:
    """Valida o ID token do Google e emite sessão igual ao login por e-mail."""
    ip_hash = _request_ip_hash(request, settings)
    try:
        enforce(
            session,
            scope="google_login_ip",
            key=ip_hash or "unknown",
            limit=settings.google_login_max_per_ip,
            window_seconds=LOGIN_WINDOW_SECONDS,
        )
    except RateLimitExceeded as error:
        record_security_event(
            session,
            GOOGLE_LOGIN_FAILED,
            ip_hash=ip_hash,
            details={"reason": "rate_limit"},
        )
        session.commit()
        raise _error(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "rate_limited",
            retry_after_seconds=error.retry_after_seconds,
        ) from None

    try:
        identity = verifier.verify(payload.id_token)
    except GoogleKeysUnavailable:
        record_security_event(
            session,
            GOOGLE_LOGIN_FAILED,
            ip_hash=ip_hash,
            details={"reason": "keys_unavailable"},
        )
        session.commit()
        raise _error(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "google_auth_unavailable",
        ) from None
    except GoogleTokenError:
        record_security_event(
            session,
            GOOGLE_LOGIN_FAILED,
            ip_hash=ip_hash,
            details={"reason": "invalid_token"},
        )
        session.commit()
        raise _error(status.HTTP_401_UNAUTHORIZED, "invalid_google_token") from None

    installation_hash = (
        hash_installation(
            installation_id,
            settings.phone_hash_secret.get_secret_value(),
        )
        if installation_id
        else None
    )
    allow_registration = settings.signup_mode == "open" and settings.allow_email_registration
    try:
        user, created = _login_or_register(
            session,
            accounts,
            email=identity.email,
            display_name=identity.name,
            installation_hash=installation_hash,
            allow_registration=allow_registration,
        )
    except VerifiedEmailRegistrationNotAllowed:
        session.rollback()
        raise _error(
            status.HTTP_403_FORBIDDEN,
            _registration_denied_code(settings),
        ) from None
    except AccountRestricted:
        record_security_event(
            session,
            GOOGLE_LOGIN_FAILED,
            ip_hash=ip_hash,
            details={"reason": "account_restricted"},
        )
        session.commit()
        raise _error(status.HTTP_403_FORBIDDEN, "account_restricted") from None
    except InvalidEmail:
        record_security_event(
            session,
            GOOGLE_LOGIN_FAILED,
            ip_hash=ip_hash,
            details={"reason": "invalid_email"},
        )
        session.commit()
        raise _error(status.HTTP_401_UNAUTHORIZED, "invalid_google_token") from None
    except InvalidCredentials:
        record_security_event(
            session,
            GOOGLE_LOGIN_FAILED,
            ip_hash=ip_hash,
            details={"reason": "account_inconsistent"},
        )
        session.commit()
        raise _error(status.HTTP_401_UNAUTHORIZED, "invalid_google_token") from None

    try:
        normalized_email = normalize_email(identity.email)
    except InvalidEmail:  # pragma: no cover - já normalizado no serviço
        session.rollback()
        raise _error(status.HTTP_401_UNAUTHORIZED, "invalid_google_token") from None

    new_device = bool(payload.device_name) and not devices.has_named_device(
        user.id, payload.device_name or ""
    )
    tokens = _issue_session(
        sessions,
        devices,
        user.id,
        device_name=payload.device_name,
        platform=payload.platform,
    )
    if new_device:
        queue_security_alert(
            session,
            deliveries,
            user_id=user.id,
            reference=f"google-login:{uuid.uuid4()}",
            device_label=payload.device_name,
        )
    if created:
        try:
            deliveries.enqueue(
                "welcome",
                to=normalized_email,
                user_id=user.id,
                reference=str(user.id),
                context={"display_name": identity.name},
            )
        except EmailBudgetExhausted:
            pass
        record_security_event(session, GOOGLE_REGISTRATION_COMPLETED, user_id=user.id)
    else:
        record_security_event(session, GOOGLE_LOGIN_COMPLETED, user_id=user.id)
    session.commit()
    return _token_response(tokens, user)


__all__ = [
    "GoogleLoginRequest",
    "get_google_token_verifier",
    "login_with_google",
    "require_google_auth_enabled",
    "reset_google_token_verifier_cache",
    "router",
]
