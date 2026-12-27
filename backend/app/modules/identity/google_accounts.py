"""Vínculo de identidade Google validada a uma conta JOGA (ADR 0096).

Serviço compartilhado entre o app (`POST /api/v1/auth/google` e
`POST /api/v1/auth/google/register`) e o painel web
(`POST /api/v1/auth/web/google`): o e-mail verificado já existente resolve para
a mesma conta; se não existir e o cadastro permitir, cria conta ativa com
e-mail verificado e perfil inicial, sem senha. O login do app chama com
`allow_registration=False` (não cria conta); o cadastro do app e o painel web
permitem a criação. O token Google nunca passa por aqui: os endpoints o validam
antes e entregam somente e-mail/nome verificados.
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.email.addresses import normalize_email
from app.modules.identity.email_accounts import EmailAccountService


@dataclass(frozen=True)
class GoogleAccountLink:
    """Resultado do vínculo de uma identidade Google a uma conta JOGA."""

    user_id: UUID
    status: str
    created: bool
    normalized_email: str


def resolve_google_account(
    session: Session,
    accounts: EmailAccountService,
    *,
    email: str,
    display_name: str | None,
    installation_hash: str | None,
    allow_registration: bool,
) -> GoogleAccountLink:
    """Entra na conta do e-mail verificado ou cria conta verificada sem senha."""
    normalized = normalize_email(email)
    try:
        account, created = accounts.login_or_register_verified_email(
            normalized,
            display_name=display_name,
            installation_hash=installation_hash,
            allow_registration=allow_registration,
        )
    except IntegrityError:
        # Corrida entre duas primeiras entradas do mesmo e-mail: a outra
        # transação venceu; relê a credencial já existente sem recriar conta.
        session.rollback()
        account, created = accounts.login_or_register_verified_email(
            normalized,
            display_name=display_name,
            installation_hash=installation_hash,
            allow_registration=False,
        )
    return GoogleAccountLink(
        user_id=account.id,
        status=account.status,
        created=created,
        normalized_email=normalized,
    )


__all__ = ["GoogleAccountLink", "resolve_google_account"]
