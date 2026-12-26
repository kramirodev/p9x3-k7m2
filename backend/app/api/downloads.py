"""Rotas ocultas de download direto do APK Android (Q-172).

Ficam fora de ``/api/v1`` para a URL pública ser curta: ``/baixar`` (arm64,
64 bits) e ``/baixar/32`` (armv7, 32 bits). Sem URL configurada respondem 204
sem corpo; com URL HTTPS configurada respondem 302 direto para o APK, sem
página intermediária e sem autenticação.
"""

from __future__ import annotations

from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Request, Response, status
from fastapi.responses import RedirectResponse

from app.core.config import Settings, get_settings

router = APIRouter(tags=["downloads"])

NO_STORE = {"Cache-Control": "no-store"}


def get_download_settings(request: Request) -> Settings:
    """Usa as configurações resolvidas no boot, inclusive em testes."""
    resolved = getattr(request.app.state, "settings", None)
    if isinstance(resolved, Settings):
        return resolved
    return get_settings()


def _https_target(url: str | None) -> str | None:
    """Aceita somente URL HTTPS absoluta; qualquer outro valor equivale a desligado."""
    target = (url or "").strip()
    if not target or any(char.isspace() for char in target):
        return None
    parsed = urlsplit(target)
    if parsed.scheme != "https" or not parsed.netloc:
        return None
    return target


def _download_response(url: str | None) -> Response:
    target = _https_target(url)
    if target is None:
        return Response(status_code=status.HTTP_204_NO_CONTENT, headers=NO_STORE)
    return RedirectResponse(url=target, status_code=status.HTTP_302_FOUND, headers=NO_STORE)


@router.get("/baixar", include_in_schema=False)
def download_arm64(
    settings: Annotated[Settings, Depends(get_download_settings)],
) -> Response:
    """Redireciona para o APK de 64 bits (arm64) ou responde 204 se desligado."""
    return _download_response(settings.android_download_url_arm64)


@router.get("/baixar/32", include_in_schema=False)
def download_armv7(
    settings: Annotated[Settings, Depends(get_download_settings)],
) -> Response:
    """Redireciona para o APK de 32 bits (armv7) ou responde 204 se desligado."""
    return _download_response(settings.android_download_url_armv7)


__all__ = ["router"]
