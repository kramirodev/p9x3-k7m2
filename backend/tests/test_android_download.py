"""Testes das rotas ocultas de download do APK Android (Q-172)."""

from __future__ import annotations

import logging

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.main import create_app

ARM64_URL = "https://drive.google.com/uc?export=download&id=apk-arm64-teste"
ARMV7_URL = "https://drive.google.com/uc?export=download&id=apk-armv7-teste"


@pytest.fixture(autouse=True)
def _clear_download_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("JOGA_ANDROID_DOWNLOAD_URL_ARM64", raising=False)
    monkeypatch.delenv("JOGA_ANDROID_DOWNLOAD_URL_ARMV7", raising=False)


def _settings(**overrides: object) -> Settings:
    return Settings(_env_file=None, environment="local", **overrides)


@pytest.mark.parametrize("path", ["/baixar", "/baixar/32"])
def test_without_configured_url_returns_204_without_body(path: str) -> None:
    with TestClient(create_app(_settings())) as client:
        response = client.get(path, follow_redirects=False)

    assert response.status_code == 204
    assert response.content == b""
    assert response.text == ""
    assert "location" not in response.headers
    assert response.headers["Cache-Control"] == "no-store"


def test_configured_urls_redirect_directly_per_architecture() -> None:
    settings = _settings(
        android_download_url_arm64=ARM64_URL,
        android_download_url_armv7=ARMV7_URL,
    )
    with TestClient(create_app(settings)) as client:
        arm64 = client.get("/baixar", follow_redirects=False)
        armv7 = client.get("/baixar/32", follow_redirects=False)

    assert arm64.status_code == 302
    assert arm64.headers["Location"] == ARM64_URL
    assert arm64.headers["Cache-Control"] == "no-store"
    assert arm64.content == b""

    assert armv7.status_code == 302
    assert armv7.headers["Location"] == ARMV7_URL
    assert armv7.headers["Cache-Control"] == "no-store"
    assert armv7.content == b""


@pytest.mark.parametrize("path", ["/baixar", "/baixar/32"])
def test_download_works_without_authentication(path: str) -> None:
    settings = _settings(
        android_download_url_arm64=ARM64_URL,
        android_download_url_armv7=ARMV7_URL,
    )
    with TestClient(create_app(settings)) as client:
        response = client.get(path, follow_redirects=False)

    assert response.status_code == 302
    assert "www-authenticate" not in response.headers


def test_settings_read_download_urls_from_joga_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("JOGA_ANDROID_DOWNLOAD_URL_ARM64", f"  {ARM64_URL}  ")
    monkeypatch.setenv("JOGA_ANDROID_DOWNLOAD_URL_ARMV7", ARMV7_URL)

    settings = Settings(_env_file=None, environment="local")

    assert settings.android_download_url_arm64 == ARM64_URL
    assert settings.android_download_url_armv7 == ARMV7_URL


@pytest.mark.parametrize(
    ("env_name", "field"),
    [
        ("JOGA_ANDROID_DOWNLOAD_URL_ARM64", "android_download_url_arm64"),
        ("JOGA_ANDROID_DOWNLOAD_URL_ARMV7", "android_download_url_armv7"),
    ],
)
def test_blank_download_url_disables_route_without_breaking_boot(
    monkeypatch: pytest.MonkeyPatch,
    env_name: str,
    field: str,
) -> None:
    monkeypatch.setenv(env_name, "   ")

    settings = Settings(_env_file=None, environment="local")

    assert getattr(settings, field) is None


@pytest.mark.parametrize(
    "invalid_url",
    [
        "http://drive.google.com/uc?export=download&id=apk",
        "ftp://drive.google.com/apk",
        "javascript:alert(1)",
        "https://",
        "https:///sem-host",
        "https://drive.google.com/uc?export=download&id=com espaco",
    ],
)
@pytest.mark.parametrize("field", ["android_download_url_arm64", "android_download_url_armv7"])
def test_non_https_download_url_is_rejected(field: str, invalid_url: str) -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, environment="local", **{field: invalid_url})


def test_validation_error_does_not_echo_the_configured_url() -> None:
    secret_url = "http://user:token-super-secreto@example.com/arquivo.apk"

    with pytest.raises(ValidationError) as error:
        Settings(_env_file=None, environment="local", android_download_url_arm64=secret_url)

    assert "token-super-secreto" not in str(error.value)


@pytest.mark.parametrize("bypassed_url", ["http://example.com/apk.apk", "javascript:alert(1)"])
def test_handler_never_redirects_to_non_https_url(bypassed_url: str) -> None:
    base = _settings(android_download_url_arm64=ARM64_URL, android_download_url_armv7=ARMV7_URL)
    settings = base.model_copy(update={"android_download_url_arm64": bypassed_url})

    with TestClient(create_app(settings)) as client:
        response = client.get("/baixar", follow_redirects=False)

    assert response.status_code == 204
    assert response.content == b""
    assert "location" not in response.headers


def test_configured_url_is_not_logged_or_exposed_in_app_config(
    caplog: pytest.LogCaptureFixture,
) -> None:
    token = "token-oculto-nao-logar"
    secret_url = f"https://drive.google.com/uc?export=download&id=apk&token={token}"
    settings = _settings(android_download_url_arm64=secret_url)

    with caplog.at_level(logging.INFO, logger="joga.http"):
        with TestClient(create_app(settings)) as client:
            response = client.get("/baixar", follow_redirects=False)
            config = client.get("/api/v1/app-config")

    assert response.status_code == 302
    assert response.headers["Location"] == secret_url
    assert config.status_code == 200
    assert token not in config.text
    assert "android_download" not in config.text
    assert token not in caplog.text
    assert secret_url not in caplog.text
