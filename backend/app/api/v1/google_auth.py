"""Login e cadastro com Google via ID token validado no servidor (Q-170/Q-197).

`POST /auth/google` autentica somente conta existente (não cria conta).
`POST /auth/google/register` cria a conta verificada com o nome informado pelo
app ou, em duplo submit/corrida, faz login idempotente na conta existente.
O painel web continua usando o mesmo serviço de vínculo em `/auth/web/google`.
"""

from __future__ import annotations

import threading
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app.api.v1.auth import (
    TokenResponse,
    UserSummary,
    get_device_service,
    get_session_service,
)
from app.api.v1.email_auth import (
    LOGIN_WINDOW_SECONDS,
    REFERRAL_REDEEM_SCOPE,
    SIGNUP_SCOPE,
    _issue_session,
    _token_response,
    get_email_account_service,
    get_email_delivery_service,
)
from app.core.config import Settings, get_settings
from app.core.text import (
    DISPLAY_NAME_MAX_LENGTH,
    InvalidDisplayNameLength,
    OptionalFreeText,
    canonicalize_display_name,
    reject_display_name,
)
from app.infrastructure.database.dependency import get_session
from app.modules.email.addresses import InvalidEmail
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
from app.modules.identity.google_accounts import GoogleAccountLink, resolve_google_account
from app.modules.identity.google_tokens import (
    GoogleIdentity,
    GoogleKeysUnavailable,
    GoogleTokenError,
    GoogleTokenVerifier,
)
from app.modules.identity.phone import hash_ip
from app.modules.identity.sessions import SessionService
from app.modules.privacy.service import AccountRestricted
from app.modules.ratelimit.service import RateLimitExceeded, enforce
from app.modules.referrals import service as referral_service
from app.modules.referrals.service import (
    InvalidReferralCode,
    ReferralAlreadyUsed,
    ReferralExpired,
    hash_installation,
)

router = APIRouter(tags=["google-auth"])

_verifier_lock = threading.Lock()
_verifier: GoogleTokenVerifier | None = None
_verifier_signature: tuple[object, ...] | None = None

GOOGLE_SIGNUP_REQUIRED_MESSAGE = (
    "Não encontramos uma conta JOGA para este e-mail. Crie sua conta para continuar."
)


class GoogleLoginRequest(BaseModel):
    # Sem validações que ecoem o token em resposta 422; o tamanho é conferido
    # pelo verificador e o campo não aparece em repr.
    id_token: str = Field(repr=False)
    device_name: OptionalFreeText = Field(default=None, max_length=80)
    platform: Literal["android", "ios", "web", "unknown"] = "unknown"


class GoogleRegisterRequest(BaseModel):
    id_token: str = Field(repr=False)
    display_name: str = Field(min_length=1, max_length=DISPLAY_NAME_MAX_LENGTH)
    device_name: OptionalFreeText = Field(default=None, max_length=80)
    platform: Literal["android", "ios", "web", "unknown"] = "unknown"
    referral_code: str | None = Field(default=None, max_length=20)
    installation_id: str | None = Field(default=None, max_length=128)

    @field_validator("display_name")
    @classmethod
    def _validate_display_name(cls, value: str) -> str:
        cleaned = reject_display_name(value)
        canonical = canonicalize_display_name(cleaned)
        if canonical is None:
            raise InvalidDisplayNameLength
        return canonical


def _error(
    status_code: int,
    code: str,
    *,
    retry_after_seconds: int | None = None,
    message: str | None = None,
) -> HTTPException:
    headers = {"Retry-After": str(retry_after_seconds)} if retry_after_seconds is not None else None
    detail: dict[str, str] = {"code": code}
    if message is not None:
        detail["message"] = message
    return HTTPException(
        status_code=status_code,
        detail=detail,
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


def registration_denied_code(settings: Settings) -> str:
    if settings.signup_mode == "closed":
        return "signup_closed"
    return "email_registration_disabled"


def _registration_allowed(settings: Settings) -> bool:
    return settings.signup_mode == "open" and settings.allow_email_registration


def _installation_hash(installation_id: str | None, settings: Settings) -> str | None:
    return (
        hash_installation(
            installation_id,
            settings.phone_hash_secret.get_secret_value(),
        )
        if installation_id
        else None
    )


def _fail_google(
    session: Session,
    *,
    ip_hash: str | None,
    reason: str,
) -> None:
    """Registra falha de login/cadastro Google sem token nem e-mail."""
    record_security_event(
        session,
        GOOGLE_LOGIN_FAILED,
        ip_hash=ip_hash,
        details={"reason": reason, "surface": "android"},
    )
    session.commit()


def _enforce_limit(
    session: Session,
    *,
    scope: str,
    ip_hash: str | None,
    limit: int,
    window_seconds: int,
    reason: str = "rate_limit",
) -> None:
    try:
        enforce(
            session,
            scope=scope,
            key=ip_hash or "unknown",
            limit=limit,
            window_seconds=window_seconds,
        )
    except RateLimitExceeded as error:
        _fail_google(session, ip_hash=ip_hash, reason=reason)
        raise _error(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "rate_limited",
            retry_after_seconds=error.retry_after_seconds,
        ) from None


def _verify_identity(
    session: Session,
    verifier: GoogleTokenVerifier,
    id_token: str,
    *,
    ip_hash: str | None,
) -> GoogleIdentity:
    try:
        return verifier.verify(id_token)
    except GoogleKeysUnavailable:
        _fail_google(session, ip_hash=ip_hash, reason="keys_unavailable")
        raise _error(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "google_auth_unavailable",
        ) from None
    except GoogleTokenError:
        _fail_google(session, ip_hash=ip_hash, reason="invalid_token")
        raise _error(status.HTTP_401_UNAUTHORIZED, "invalid_google_token") from None


def _resolve_or_fail(
    session: Session,
    accounts: EmailAccountService,
    *,
    identity: GoogleIdentity,
    display_name: str | None,
    installation_hash: str | None,
    allow_registration: bool,
    ip_hash: str | None,
) -> GoogleAccountLink:
    try:
        return resolve_google_account(
            session,
            accounts,
            email=identity.email,
            display_name=display_name,
            installation_hash=installation_hash,
            allow_registration=allow_registration,
        )
    except AccountRestricted:
        _fail_google(session, ip_hash=ip_hash, reason="account_restricted")
        raise _error(status.HTTP_403_FORBIDDEN, "account_restricted") from None
    except InvalidEmail:
        _fail_google(session, ip_hash=ip_hash, reason="invalid_email")
        raise _error(status.HTTP_401_UNAUTHORIZED, "invalid_google_token") from None
    except InvalidCredentials:
        _fail_google(session, ip_hash=ip_hash, reason="account_inconsistent")
        raise _error(status.HTTP_401_UNAUTHORIZED, "invalid_google_token") from None


def _finish_session(
    session: Session,
    *,
    link: GoogleAccountLink,
    display_name: str | None,
    device_name: str | None,
    platform: str,
    deliveries: EmailDeliveryService,
    sessions: SessionService,
    devices: DeviceService,
) -> TokenResponse:
    user = UserSummary(id=link.user_id, status=link.status)
    new_device = bool(device_name) and not devices.has_named_device(link.user_id, device_name or "")
    tokens = _issue_session(
        sessions,
        devices,
        link.user_id,
        device_name=device_name,
        platform=platform,
    )
    if new_device:
        queue_security_alert(
            session,
            deliveries,
            user_id=link.user_id,
            reference=f"google-login:{uuid.uuid4()}",
            device_label=device_name,
        )
    if link.created:
        try:
            deliveries.enqueue(
                "welcome",
                to=link.normalized_email,
                user_id=link.user_id,
                reference=str(link.user_id),
                context={"display_name": display_name},
            )
        except EmailBudgetExhausted:
            pass
        record_security_event(
            session,
            GOOGLE_REGISTRATION_COMPLETED,
            user_id=link.user_id,
            details={"surface": "android"},
        )
    else:
        record_security_event(
            session,
            GOOGLE_LOGIN_COMPLETED,
            user_id=link.user_id,
            details={"surface": "android"},
        )
    session.commit()
    return _token_response(tokens, user)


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
    """Entra com Google somente em conta JOGA existente (não cria conta)."""
    ip_hash = _request_ip_hash(request, settings)
    _enforce_limit(
        session,
        scope="google_login_ip",
        ip_hash=ip_hash,
        limit=settings.google_login_max_per_ip,
        window_seconds=LOGIN_WINDOW_SECONDS,
    )
    identity = _verify_identity(session, verifier, payload.id_token, ip_hash=ip_hash)
    installation_hash = _installation_hash(installation_id, settings)
    allow_registration = _registration_allowed(settings)
    link = _resolve_existing_or_fail(
        session,
        accounts,
        identity=identity,
        display_name=None,
        installation_hash=installation_hash,
        ip_hash=ip_hash,
    )
    if link is None:
        if allow_registration:
            _fail_google(session, ip_hash=ip_hash, reason="signup_required")
            raise _error(
                status.HTTP_409_CONFLICT,
                "google_signup_required",
                message=GOOGLE_SIGNUP_REQUIRED_MESSAGE,
            )
        code = registration_denied_code(settings)
        _fail_google(session, ip_hash=ip_hash, reason=code)
        raise _error(status.HTTP_403_FORBIDDEN, code)
    return _finish_session(
        session,
        link=link,
        display_name=None,
        device_name=payload.device_name,
        platform=payload.platform,
        deliveries=deliveries,
        sessions=sessions,
        devices=devices,
    )


def _resolve_existing_or_fail(
    session: Session,
    accounts: EmailAccountService,
    *,
    identity: GoogleIdentity,
    display_name: str | None,
    installation_hash: str | None,
    ip_hash: str | None,
) -> GoogleAccountLink | None:
    try:
        return resolve_google_account(
            session,
            accounts,
            email=identity.email,
            display_name=display_name,
            installation_hash=installation_hash,
            allow_registration=False,
        )
    except VerifiedEmailRegistrationNotAllowed:
        return None
    except AccountRestricted:
        _fail_google(session, ip_hash=ip_hash, reason="account_restricted")
        raise _error(status.HTTP_403_FORBIDDEN, "account_restricted") from None
    except InvalidEmail:
        _fail_google(session, ip_hash=ip_hash, reason="invalid_email")
        raise _error(status.HTTP_401_UNAUTHORIZED, "invalid_google_token") from None
    except InvalidCredentials:
        _fail_google(session, ip_hash=ip_hash, reason="account_inconsistent")
        raise _error(status.HTTP_401_UNAUTHORIZED, "invalid_google_token") from None


@router.post(
    "/auth/google/register",
    response_model=TokenResponse,
    dependencies=[Depends(require_google_auth_enabled)],
)
def register_with_google(
    payload: GoogleRegisterRequest,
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
    """Cria conta verificada sem senha com o nome informado pelo app.

    Se a conta já existir (duplo toque/corrida), faz login idempotente na mesma
    conta. Não usa o nome do perfil Google como nome de exibição.
    """
    ip_hash = _request_ip_hash(request, settings)
    _enforce_limit(
        session,
        scope="google_login_ip",
        ip_hash=ip_hash,
        limit=settings.google_login_max_per_ip,
        window_seconds=LOGIN_WINDOW_SECONDS,
    )
    _enforce_limit(
        session,
        scope=SIGNUP_SCOPE,
        ip_hash=ip_hash,
        limit=settings.signup_max_per_ip_per_day,
        window_seconds=86_400,
    )
    identity = _verify_identity(session, verifier, payload.id_token, ip_hash=ip_hash)
    installation_source = installation_id or payload.installation_id
    installation_hash = _installation_hash(installation_source, settings)
    allow_registration = _registration_allowed(settings)

    existing = _resolve_existing_or_fail(
        session,
        accounts,
        identity=identity,
        display_name=payload.display_name,
        installation_hash=installation_hash,
        ip_hash=ip_hash,
    )
    if existing is not None:
        return _finish_session(
            session,
            link=existing,
            display_name=None,
            device_name=payload.device_name,
            platform=payload.platform,
            deliveries=deliveries,
            sessions=sessions,
            devices=devices,
        )

    if not allow_registration:
        code = registration_denied_code(settings)
        _fail_google(session, ip_hash=ip_hash, reason=code)
        raise _error(status.HTTP_403_FORBIDDEN, code) from None

    raw_referral_code = (payload.referral_code or "").strip()
    referral_installation_hash: str | None = None
    if raw_referral_code:
        referral_installation_hash = installation_hash
        _enforce_limit(
            session,
            scope=REFERRAL_REDEEM_SCOPE,
            ip_hash=ip_hash,
            limit=settings.referral_redeem_max_per_ip_per_hour,
            window_seconds=3_600,
        )
        try:
            # Persiste o contador antes de validar o código: tentativas inválidas
            # também precisam consumir o limite contra força bruta.
            session.commit()
            referral_service.resolve_code(session, raw_referral_code)
        except InvalidReferralCode:
            raise _error(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "invalid_referral_code",
            ) from None
        except ReferralExpired:
            raise _error(status.HTTP_409_CONFLICT, "referral_expired") from None

    link = _resolve_or_fail(
        session,
        accounts,
        identity=identity,
        display_name=payload.display_name,
        installation_hash=installation_hash,
        allow_registration=True,
        ip_hash=ip_hash,
    )
    if raw_referral_code and link.created:
        try:
            referral_service.create_invite(
                session,
                invitee_user_id=link.user_id,
                raw_code=raw_referral_code,
                invitee_installation_hash=referral_installation_hash,
            )
        except ReferralAlreadyUsed:
            session.rollback()
            raise _error(status.HTTP_409_CONFLICT, "referral_already_used") from None
        except ReferralExpired:
            session.rollback()
            raise _error(status.HTTP_409_CONFLICT, "referral_expired") from None
        except InvalidReferralCode:
            session.rollback()
            raise _error(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "invalid_referral_code",
            ) from None
    return _finish_session(
        session,
        link=link,
        display_name=payload.display_name if link.created else None,
        device_name=payload.device_name,
        platform=payload.platform,
        deliveries=deliveries,
        sessions=sessions,
        devices=devices,
    )


__all__ = [
    "GOOGLE_SIGNUP_REQUIRED_MESSAGE",
    "GoogleLoginRequest",
    "GoogleRegisterRequest",
    "get_google_token_verifier",
    "login_with_google",
    "register_with_google",
    "registration_denied_code",
    "require_google_auth_enabled",
    "reset_google_token_verifier_cache",
    "router",
]
