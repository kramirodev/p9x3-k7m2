"""Verificação de ID tokens do Google no servidor (Q-170).

O cliente envia somente o ID token recebido do Google. O backend valida
assinatura RS256 com as chaves públicas do Google (JWKS), emissor, audiência,
validade e e-mail verificado; nenhum dado do payload é aceito sem essa
verificação. O token nunca é registrado em log nem persistido.
"""

from __future__ import annotations

import base64
import binascii
import hmac
import json
import math
import threading
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

GOOGLE_ISSUERS = frozenset({"accounts.google.com", "https://accounts.google.com"})
GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
MAX_ID_TOKEN_LENGTH = 8192
MAX_NONCE_LENGTH = 256


class GoogleTokenError(Exception):
    """ID token ausente, malformado ou inválido."""


class GoogleKeysUnavailable(GoogleTokenError):
    """Não foi possível obter as chaves públicas do Google."""


@dataclass(frozen=True)
class GoogleIdentity:
    subject: str
    email: str
    email_verified: bool
    name: str | None
    issuer: str
    audience: str
    expires_at: datetime
    issued_at: datetime
    nonce: str | None = None


def _b64url_decode(segment: str) -> bytes:
    if not segment or not isinstance(segment, str):
        raise GoogleTokenError("segmento inválido")
    padded = segment + "=" * ((4 - len(segment) % 4) % 4)
    try:
        return base64.b64decode(padded.encode("ascii"), altchars=b"-_", validate=True)
    except (binascii.Error, ValueError, UnicodeEncodeError) as error:
        raise GoogleTokenError("base64url inválido") from error


def _json_object(raw: bytes) -> dict[str, Any]:
    try:
        value = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise GoogleTokenError("json inválido") from error
    if not isinstance(value, dict):
        raise GoogleTokenError("objeto json esperado")
    return value


class GoogleTokenVerifier:
    """Valida ID tokens do Google e mantém cache em memória do JWKS."""

    def __init__(
        self,
        client_ids: Sequence[str],
        *,
        jwks_url: str = GOOGLE_JWKS_URL,
        timeout_seconds: float = 5.0,
        cache_ttl_seconds: float = 300.0,
        leeway_seconds: float = 60.0,
        fetch_jwks: Callable[[], Mapping[str, Any]] | None = None,
        clock: Callable[[], datetime] | None = None,
        monotonic: Callable[[], float] | None = None,
    ) -> None:
        cleaned_ids = tuple(dict.fromkeys(item.strip() for item in client_ids if item.strip()))
        if not cleaned_ids:
            raise ValueError("pelo menos um client ID do Google é obrigatório")
        if timeout_seconds <= 0 or cache_ttl_seconds <= 0:
            raise ValueError("timeouts e cache devem ser positivos")
        if leeway_seconds < 0:
            raise ValueError("leeway não pode ser negativo")

        self._client_ids = frozenset(cleaned_ids)
        self._jwks_url = jwks_url
        self._timeout_seconds = timeout_seconds
        self._cache_ttl_seconds = cache_ttl_seconds
        self._leeway_seconds = leeway_seconds
        self._fetch_jwks = fetch_jwks or self._download_jwks
        self._clock = clock or (lambda: datetime.now(UTC))
        self._monotonic = monotonic or time.monotonic
        self._min_refresh_interval = min(30.0, cache_ttl_seconds)
        self._keys: dict[str, rsa.RSAPublicKey] = {}
        self._expires_at = 0.0
        self._last_fetch_at = float("-inf")
        self._lock = threading.Lock()

    def verify(self, token: str, *, expected_nonce: str | None = None) -> GoogleIdentity:
        if not isinstance(token, str):
            raise GoogleTokenError("token inválido")
        token = token.strip()
        if not token or len(token) > MAX_ID_TOKEN_LENGTH:
            raise GoogleTokenError("token inválido")
        parts = token.split(".")
        if len(parts) != 3 or any(not part for part in parts):
            raise GoogleTokenError("formato JWS inválido")
        header_segment, payload_segment, signature_segment = parts

        header = _json_object(_b64url_decode(header_segment))
        if header.get("alg") != "RS256":
            raise GoogleTokenError("algoritmo não aceito")
        kid = header.get("kid")
        if not isinstance(kid, str) or not kid.strip():
            raise GoogleTokenError("kid ausente")
        if "crit" in header:
            raise GoogleTokenError("extensão crítica não suportada")

        key = self._get_key(kid)
        signature = _b64url_decode(signature_segment)
        signing_input = f"{header_segment}.{payload_segment}".encode("ascii")
        try:
            key.verify(signature, signing_input, padding.PKCS1v15(), hashes.SHA256())
        except (InvalidSignature, ValueError) as error:
            raise GoogleTokenError("assinatura inválida") from error

        payload = _json_object(_b64url_decode(payload_segment))
        identity = self._validate_claims(payload)
        if expected_nonce is not None and (
            identity.nonce is None or not hmac.compare_digest(identity.nonce, expected_nonce)
        ):
            raise GoogleTokenError("nonce inválido")
        return identity

    def _validate_claims(self, payload: Mapping[str, Any]) -> GoogleIdentity:
        now = self._clock()
        if now.tzinfo is None:
            now = now.replace(tzinfo=UTC)
        now_ts = now.timestamp()
        leeway = self._leeway_seconds

        issuer = payload.get("iss")
        if not isinstance(issuer, str) or issuer not in GOOGLE_ISSUERS:
            raise GoogleTokenError("emissor inválido")

        audience = self._validate_audience(payload)

        expires = self._numeric_claim(payload, "exp")
        issued_at_ts = self._numeric_claim(payload, "iat")
        if now_ts >= expires + leeway:
            raise GoogleTokenError("token expirado")
        if issued_at_ts > now_ts + leeway:
            raise GoogleTokenError("token emitido no futuro")
        if "nbf" in payload:
            not_before = self._numeric_claim(payload, "nbf")
            if not_before > now_ts + leeway:
                raise GoogleTokenError("token ainda não válido")

        subject = payload.get("sub")
        if not isinstance(subject, str) or not subject.strip() or len(subject) > 255:
            raise GoogleTokenError("subject inválido")
        email = payload.get("email")
        if not isinstance(email, str) or not email.strip() or len(email) > 254:
            raise GoogleTokenError("e-mail ausente")
        if payload.get("email_verified") is not True:
            raise GoogleTokenError("e-mail não verificado")
        name = payload.get("name")
        if name is not None and (not isinstance(name, str) or len(name) > 300):
            raise GoogleTokenError("nome inválido")
        nonce = payload.get("nonce")
        if nonce is not None and (
            not isinstance(nonce, str) or not nonce or len(nonce) > MAX_NONCE_LENGTH
        ):
            raise GoogleTokenError("nonce inválido")

        try:
            expires_at = datetime.fromtimestamp(expires, tz=UTC)
            issued_at = datetime.fromtimestamp(issued_at_ts, tz=UTC)
        except (OverflowError, OSError, ValueError) as error:
            raise GoogleTokenError("datas inválidas") from error

        return GoogleIdentity(
            subject=subject.strip(),
            email=email,
            email_verified=True,
            name=name,
            issuer=issuer,
            audience=audience,
            expires_at=expires_at,
            issued_at=issued_at,
            nonce=nonce,
        )

    def _validate_audience(self, payload: Mapping[str, Any]) -> str:
        audience = payload.get("aud")
        if isinstance(audience, str):
            if audience not in self._client_ids:
                raise GoogleTokenError("audiência inválida")
            return audience
        if (
            isinstance(audience, list)
            and audience
            and all(isinstance(item, str) for item in audience)
        ):
            authorized_party = payload.get("azp")
            if not isinstance(authorized_party, str) or authorized_party not in self._client_ids:
                raise GoogleTokenError("audiência inválida")
            if not any(item in self._client_ids for item in audience):
                raise GoogleTokenError("audiência inválida")
            return authorized_party
        raise GoogleTokenError("audiência inválida")

    @staticmethod
    def _numeric_claim(payload: Mapping[str, Any], name: str) -> float:
        value = payload.get(name)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise GoogleTokenError(f"{name} inválido")
        numeric = float(value)
        if not math.isfinite(numeric) or abs(numeric) > 253_402_300_800:
            raise GoogleTokenError(f"{name} inválido")
        return numeric

    def _get_key(self, kid: str) -> rsa.RSAPublicKey:
        keys = self._get_keys(force_refresh=False)
        key = keys.get(kid)
        if key is None:
            keys = self._get_keys(force_refresh=True)
            key = keys.get(kid)
        if key is None:
            raise GoogleTokenError("chave de assinatura desconhecida")
        return key

    def _get_keys(self, *, force_refresh: bool) -> dict[str, rsa.RSAPublicKey]:
        with self._lock:
            now = self._monotonic()
            fresh = bool(self._keys) and now < self._expires_at
            if fresh and not force_refresh:
                return self._keys
            if (
                force_refresh
                and self._keys
                and now - self._last_fetch_at < self._min_refresh_interval
            ):
                return self._keys
            keys = self._load_keys()
            self._keys = keys
            self._last_fetch_at = now
            self._expires_at = now + self._cache_ttl_seconds
            return keys

    def _load_keys(self) -> dict[str, rsa.RSAPublicKey]:
        try:
            document = self._fetch_jwks()
        except GoogleKeysUnavailable:
            raise
        except Exception as error:  # rede/HTTP/JSON: falha fechada, sem logar token
            raise GoogleKeysUnavailable("chaves públicas indisponíveis") from error
        if not isinstance(document, Mapping):
            raise GoogleKeysUnavailable("resposta JWKS inválida")
        raw_keys = document.get("keys")
        if not isinstance(raw_keys, list):
            raise GoogleKeysUnavailable("resposta JWKS inválida")

        keys: dict[str, rsa.RSAPublicKey] = {}
        for raw in raw_keys:
            if not isinstance(raw, Mapping):
                continue
            if raw.get("kty") != "RSA":
                continue
            if raw.get("use") not in (None, "sig") or raw.get("alg") not in (None, "RS256"):
                continue
            kid = raw.get("kid")
            n = raw.get("n")
            e = raw.get("e")
            if not (
                isinstance(kid, str)
                and kid
                and isinstance(n, str)
                and n
                and isinstance(e, str)
                and e
            ):
                continue
            try:
                modulus = int.from_bytes(_b64url_decode(n), "big")
                exponent = int.from_bytes(_b64url_decode(e), "big")
                public_key = rsa.RSAPublicNumbers(exponent, modulus).public_key()
            except (GoogleTokenError, ValueError):
                continue
            if public_key.key_size < 2048:
                continue
            keys[kid] = public_key
        if not keys:
            raise GoogleKeysUnavailable("nenhuma chave RSA válida no JWKS")
        return keys

    def _download_jwks(self) -> Mapping[str, Any]:
        try:
            with httpx.Client(
                timeout=self._timeout_seconds,
                follow_redirects=False,
            ) as client:
                response = client.get(self._jwks_url)
                response.raise_for_status()
                document = response.json()
        except (httpx.HTTPError, ValueError) as error:
            raise GoogleKeysUnavailable("chaves públicas indisponíveis") from error
        if not isinstance(document, Mapping):
            raise GoogleKeysUnavailable("resposta JWKS inválida")
        return document


__all__ = [
    "GOOGLE_ISSUERS",
    "GOOGLE_JWKS_URL",
    "GoogleIdentity",
    "GoogleKeysUnavailable",
    "GoogleTokenError",
    "GoogleTokenVerifier",
    "MAX_ID_TOKEN_LENGTH",
    "MAX_NONCE_LENGTH",
]
