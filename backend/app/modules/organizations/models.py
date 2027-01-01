"""Modelos de organizações, membros e estabelecimentos."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    event,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, Session, mapped_column, object_session, relationship

from app.infrastructure.database.base import Base
from app.modules.identity.clock import utcnow
from app.modules.profile.models import Venue

JsonType = JSON().with_variant(JSONB(astext_type=Text()), "postgresql")


class Organization(Base):
    """Entidade comercial proprietária de estabelecimentos e recursos."""

    __tablename__ = "organizations"
    __table_args__ = (
        CheckConstraint(
            "status IN ('active', 'suspended', 'closed')",
            name="status_valid",
        ),
        CheckConstraint(
            "payout_status IN ('pending', 'active', 'blocked')",
            name="payout_status_valid",
        ),
        CheckConstraint(
            "(pix_key IS NULL AND pix_key_type IS NULL) "
            "OR (pix_key IS NOT NULL AND pix_key_type IS NOT NULL)",
            name="pix_key_pair_valid",
        ),
        CheckConstraint(
            "verification_status IN ('pending', 'verified', 'invalid')",
            name="verification_status_valid",
        ),
        Index("uq_organizations_cnpj", "cnpj", unique=True),
        Index("ix_organizations_cnpj_next_check_at", "cnpj_next_check_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    slug: Mapped[str | None] = mapped_column(String(60), nullable=True, unique=True)
    is_platform: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="active", server_default=text("'active'")
    )
    # Verificação automática de CNPJ (ADR 0062). O snapshot guarda apenas a
    # resposta mascarada necessária à auditoria e à conferência de endereço.
    cnpj: Mapped[str | None] = mapped_column(String(14), nullable=True)
    cnpj_status: Mapped[str | None] = mapped_column(String(40), nullable=True)
    cnpj_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    cnpj_next_check_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    cnpj_snapshot: Mapped[dict[str, Any] | None] = mapped_column(JsonType, nullable=True)
    verification_status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending", server_default=text("'pending'")
    )
    legal_document: Mapped[str | None] = mapped_column(String(14), nullable=True)
    pix_key_type: Mapped[str | None] = mapped_column(String(10), nullable=True)
    pix_key: Mapped[str | None] = mapped_column(String(77), nullable=True)
    payout_status: Mapped[str] = mapped_column(
        String(12), nullable=False, default="pending", server_default=text("'pending'")
    )
    payout_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
        onupdate=utcnow,
        server_default=func.now(),
    )


class OrganizationMembership(Base):
    """Vínculo entre usuário e organização, com papel explícito."""

    __tablename__ = "organization_memberships"
    __table_args__ = (
        UniqueConstraint(
            "organization_id",
            "user_id",
            name="uq_organization_memberships_organization_user",
        ),
        CheckConstraint(
            "role IN ('OWNER', 'ADMIN', 'OPERATOR', 'FINANCE')",
            name="role_valid",
        ),
        Index("ix_organization_memberships_user_id", "user_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
        onupdate=utcnow,
        server_default=func.now(),
    )


# Colunas que passaram a pertencer exclusivamente a `venues` (ADR 0098).
# O mapeamento abaixo mantém os atributos de `OrganizationVenue` como
# propriedades derivadas, preservando os contratos existentes da API e do painel.
_VENUE_FIELD_MAP: dict[str, str] = {
    "name": "display_name",
    "city": "city",
    "state": "state",
    "address_line": "address",
    "latitude": "lat",
    "longitude": "lng",
    "postal_code": "cep",
    "geocoding_source": "geocoding_source",
    "geocoding_precision": "geocoding_precision",
    "geocoded_at": "geocoded_at",
    "timezone": "timezone",
}


class OrganizationVenue(Base):
    """Anúncio/unidade publicada por uma organização, apontando para `venues`.

    `venues` é o único dono do endereço, bairro, município/UF, IBGE, região,
    CEP, coordenadas, fuso, origem/precisão e nome de exibição. Os atributos
    herdados são expostos como propriedades derivadas para não duplicar regras
    nem quebrar consumidores existentes.
    """

    __tablename__ = "organization_venues"
    __table_args__ = (
        CheckConstraint(
            "status IN ('active', 'inactive')",
            name="status_valid",
        ),
        Index("ix_organization_venues_organization_id", "organization_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    organization_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    venue_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("venues.id", ondelete="RESTRICT"), nullable=False, unique=True
    )
    venue: Mapped[Venue] = relationship("Venue", foreign_keys=[venue_id])
    is_public: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="active", server_default=text("'active'")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
        onupdate=utcnow,
        server_default=func.now(),
    )

    def __init__(self, **kwargs: Any) -> None:
        venue_kwargs: dict[str, Any] = {}
        for key in _VENUE_FIELD_MAP:
            if key in kwargs:
                venue_kwargs[_VENUE_FIELD_MAP[key]] = kwargs.pop(key)
        venue: Venue | None = kwargs.pop("venue", None)
        if venue is None and kwargs.get("venue_id") is None:
            venue = Venue(kind="private", active=True, name_source="official")
        if venue is not None:
            for field, value in venue_kwargs.items():
                setattr(venue, field, value)
            kwargs["venue"] = venue
        super().__init__(**kwargs)
        # Quando o chamador informa `venue_id` sem carregar o objeto Venue,
        # os campos de local são aplicados ao local canônico no before_flush.
        if venue_kwargs and venue is None:
            self._pending_venue_kwargs: dict[str, Any] = venue_kwargs

    def _target_venue(self) -> Venue:
        if self.venue is None and self.venue_id is not None:
            session = object_session(self)
            if session is not None:
                self.venue = session.get(Venue, self.venue_id)
        if self.venue is None:
            raise RuntimeError("OrganizationVenue sem Venue associado")
        return self.venue

    @property
    def name(self) -> str:
        return self._target_venue().display_name or ""

    @name.setter
    def name(self, value: str | None) -> None:
        self._target_venue().display_name = value

    @property
    def city(self) -> str | None:
        return self._target_venue().city

    @city.setter
    def city(self, value: str | None) -> None:
        self._target_venue().city = value

    @property
    def state(self) -> str | None:
        return self._target_venue().state

    @state.setter
    def state(self, value: str | None) -> None:
        self._target_venue().state = value

    @property
    def address_line(self) -> str | None:
        return self._target_venue().address

    @address_line.setter
    def address_line(self, value: str | None) -> None:
        self._target_venue().address = value

    @property
    def postal_code(self) -> str | None:
        return self._target_venue().cep

    @postal_code.setter
    def postal_code(self, value: str | None) -> None:
        self._target_venue().cep = value

    @property
    def latitude(self) -> float | None:
        return self._target_venue().lat

    @latitude.setter
    def latitude(self, value: float | None) -> None:
        self._target_venue().lat = value

    @property
    def longitude(self) -> float | None:
        return self._target_venue().lng

    @longitude.setter
    def longitude(self, value: float | None) -> None:
        self._target_venue().lng = value

    @property
    def geocoding_source(self) -> str | None:
        return self._target_venue().geocoding_source

    @geocoding_source.setter
    def geocoding_source(self, value: str | None) -> None:
        self._target_venue().geocoding_source = value

    @property
    def geocoding_precision(self) -> str | None:
        return self._target_venue().geocoding_precision

    @geocoding_precision.setter
    def geocoding_precision(self, value: str | None) -> None:
        self._target_venue().geocoding_precision = value

    @property
    def geocoded_at(self) -> datetime | None:
        return self._target_venue().geocoded_at

    @geocoded_at.setter
    def geocoded_at(self, value: datetime | None) -> None:
        self._target_venue().geocoded_at = value

    @property
    def timezone(self) -> str:
        return self._target_venue().timezone

    @timezone.setter
    def timezone(self, value: str) -> None:
        self._target_venue().timezone = value


@event.listens_for(Session, "before_flush")
def _apply_pending_venue_fields(session: Session, flush_context: Any, instances: Any) -> None:
    """Aplica campos de local informados com `venue_id` ao `venues` canônico."""

    for obj in list(session.new) + list(session.dirty):
        if isinstance(obj, OrganizationVenue) and getattr(obj, "_pending_venue_kwargs", None):
            target = obj._target_venue()
            for field, value in obj._pending_venue_kwargs.items():
                setattr(target, field, value)
            obj._pending_venue_kwargs = {}
