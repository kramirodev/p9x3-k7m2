"""Saúde do ciclo automático (Q-159), restrita ao ``platform_admin``.

Somente leitura em ``log_events`` (categoria ``job``): não executa rotina, não
expõe mensagem livre, stack nem detalhes aninhados. Painel web ainda não tem
tela própria; o contrato fica disponível para a área admin consumir.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.v1.admin_guards import require_platform_admin
from app.core.config import Settings, get_settings
from app.infrastructure.database.dependency import get_session
from app.modules.automation.health import build_automation_health
from app.modules.automation.schemas import AutomationHealthResponse
from app.modules.identity.sessions import AuthenticatedSession

router = APIRouter(prefix="/admin/automation", tags=["admin-automation"])

Admin = Annotated[AuthenticatedSession, Depends(require_platform_admin)]
DbSession = Annotated[Session, Depends(get_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]


@router.get("/health", response_model=AutomationHealthResponse)
def read_automation_health(
    _admin: Admin,
    session: DbSession,
    settings: SettingsDep,
) -> AutomationHealthResponse:
    """Último estado de cada rotina do ciclo automático e do worker de avisos."""

    return build_automation_health(session, settings=settings)


__all__ = ["router"]
