"""Modelos de quadras, modalidades, agenda, bloqueios e fotos (Fase 12A)."""

from __future__ import annotations

import uuid
from datetime import datetime, time
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Time,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.infrastructure.database.base import Base
from app.modules.identity.clock import utcnow

PHOTO_STATUSES = ("PENDING", "APPROVED", "REJECTED", "REMOVED")


class VenueSpace(Base):
    """Quadra ou espaço reservável de um estabelecimento."""

    __tablename__ = "venue_spaces"
    __table_args__ = (
        CheckConstraint("status IN ('active', 'inactive')", name="status_valid"),
        UniqueConstraint(
            "organization_venue_id",
            "name",
            name="uq_venue_spaces_venue_name",
        ),
        Index("ix_venue_spaces_organization_venue_id", "organization_venue_id"),
        Index("ix_venue_spaces_format_id", "format_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    organization_venue_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organization_venues.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(280), nullable=True)
    # Formato anulável: esporte inativo pode ficar sem formato ativo (ADR 0098).
    format_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("sport_formats.id", ondelete="RESTRICT"), nullable=True
    )
    is_covered: Mapped[bool] = mapped_column(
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
    availability: Mapped[list[VenueAvailability]] = relationship(
        "VenueAvailability", viewonly=True, order_by="VenueAvailability.start_time"
    )

    def __init__(self, **kwargs: Any) -> None:
        # `price_cents` não é mais coluna: a fonte de verdade é
        # `venue_availability.price_cents`. Mantido como propriedade derivada
        # para preservar leituras/escritas de serviços e views existentes.
        hint: Any = kwargs.pop("price_cents", None)
        super().__init__(**kwargs)
        self.price_cents = hint

    @property
    def price_cents(self) -> int | None:
        windows = list(self.availability)
        if windows:
            return min(window.price_cents for window in windows)
        return getattr(self, "_price_hint", None)

    @price_cents.setter
    def price_cents(self, value: int | None) -> None:
        self._price_hint: int | None = value
        if value is not None:
            for window in self.availability:
                window.price_cents = value


class VenueSpaceSport(Base):
    """Subconjunto de esportes praticados em um espaço da quadra privada."""

    __tablename__ = "venue_space_sports"
    __table_args__ = (
        UniqueConstraint("venue_space_id", "sport_id", name="uq_venue_space_sports_space_sport"),
        Index("ix_venue_space_sports_sport_id", "sport_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    venue_space_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("venue_spaces.id", ondelete="CASCADE"), nullable=False
    )
    sport_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sports.id", ondelete="RESTRICT"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )


# Alias de compatibilidade: o nome `VenueSport` continua apontando para a
# associação por espaço; a associação N:N no nível do local é `VenueLocalSport`.
VenueSport = VenueSpaceSport


class VenueLocalSport(Base):
    """N:N entre local físico e esporte do catálogo (ADR 0098 §5)."""

    __tablename__ = "venue_sports"
    __table_args__ = (Index("ix_venue_sports_sport_id", "sport_id"),)

    venue_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("venues.id", ondelete="CASCADE"), primary_key=True
    )
    sport_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("sports.id", ondelete="RESTRICT"), primary_key=True
    )
    source_sport_raw: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )


class VenueAvailability(Base):
    """Janela semanal recorrente de funcionamento e preço de uma quadra."""

    __tablename__ = "venue_availability"
    __table_args__ = (
        CheckConstraint("weekday BETWEEN 1 AND 7", name="weekday_valid"),
        CheckConstraint("start_time < end_time", name="time_order_valid"),
        CheckConstraint("price_cents >= 0", name="price_non_negative"),
        CheckConstraint("slot_minutes = 60", name="slot_minutes_valid"),
        CheckConstraint(
            "schedule_source IN ('osm_explicito', 'presumido_sem_horario_osm', 'oficial', "
            "'manual')",
            name="schedule_source_valid",
        ),
        CheckConstraint(
            "horario_status IN ('ok', 'presumido_dia_inteiro', 'nao_convertivel')",
            name="horario_status_valid",
        ),
        UniqueConstraint(
            "venue_space_id",
            "weekday",
            "start_time",
            name="uq_venue_availability_space_weekday_start",
        ),
        Index("ix_venue_availability_space_weekday", "venue_space_id", "weekday"),
        Index("ix_venue_availability_band_id", "band_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    venue_space_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("venue_spaces.id", ondelete="CASCADE"), nullable=False
    )
    weekday: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    end_time: Mapped[time] = mapped_column(Time, nullable=False)
    # Fonte de verdade do preço: vende-se o horário (ADR 0098 §7).
    # Público é sempre 0, nunca NULL nem ausente.
    price_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    slot_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=60)
    band_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("pricing_bands.id", ondelete="RESTRICT"), nullable=True
    )
    schedule_source: Mapped[str] = mapped_column(
        String(40), nullable=False, default="manual", server_default=text("'manual'")
    )
    raw_opening_hours: Mapped[str | None] = mapped_column(String(500), nullable=True)
    horario_status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="ok", server_default=text("'ok'")
    )
    is_presumed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    horario_obs: Mapped[str | None] = mapped_column(String(500), nullable=True)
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


class VenueBlackout(Base):
    """Bloqueio manual ou reserva externa que retira um horário da agenda."""

    __tablename__ = "venue_blackouts"
    __table_args__ = (
        CheckConstraint("ends_at > starts_at", name="time_order_valid"),
        Index("ix_venue_blackouts_space_start", "venue_space_id", "starts_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    venue_space_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("venue_spaces.id", ondelete="CASCADE"), nullable=False
    )
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reason: Mapped[str] = mapped_column(String(200), nullable=False)
    external_reference: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )


class VenueBusinessHour(Base):
    """Expediente semanal do estabelecimento, usado pelo prazo T2."""

    __tablename__ = "venue_business_hours"
    __table_args__ = (
        CheckConstraint("weekday BETWEEN 1 AND 7", name="weekday_valid"),
        CheckConstraint("opens_at < closes_at", name="time_order_valid"),
        UniqueConstraint(
            "organization_venue_id",
            "weekday",
            "opens_at",
            name="uq_venue_business_hours_venue_weekday_open",
        ),
        Index("ix_venue_business_hours_venue_weekday", "organization_venue_id", "weekday"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    organization_venue_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organization_venues.id", ondelete="CASCADE"), nullable=False
    )
    weekday: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    opens_at: Mapped[time] = mapped_column(Time, nullable=False)
    closes_at: Mapped[time] = mapped_column(Time, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )


class VenueClosure(Base):
    """Feriado, recesso ou fechamento excepcional do estabelecimento."""

    __tablename__ = "venue_closures"
    __table_args__ = (
        CheckConstraint("ends_at > starts_at", name="time_order_valid"),
        Index("ix_venue_closures_venue_start", "organization_venue_id", "starts_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    organization_venue_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organization_venues.id", ondelete="CASCADE"), nullable=False
    )
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reason: Mapped[str] = mapped_column(String(200), nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )


class VenuePhoto(Base):
    """Foto de quadra/estabelecimento, com revisão e remoção auditáveis."""

    __tablename__ = "venue_photos"
    __table_args__ = (
        CheckConstraint(
            "status IN ('PENDING', 'APPROVED', 'REJECTED', 'REMOVED')",
            name="status_valid",
        ),
        CheckConstraint("size_bytes > 0", name="size_positive"),
        CheckConstraint("width > 0 AND height > 0", name="dimensions_positive"),
        CheckConstraint(
            "(status <> 'REJECTED') OR (rejection_reason IS NOT NULL)",
            name="rejection_reason_required",
        ),
        Index("ix_venue_photos_venue_status", "organization_venue_id", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    organization_venue_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("organization_venues.id", ondelete="CASCADE"), nullable=False
    )
    venue_space_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("venue_spaces.id", ondelete="SET NULL"), nullable=True
    )
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="PENDING", server_default=text("'PENDING'")
    )
    storage_key: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    content_type: Mapped[str] = mapped_column(String(40), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    width: Mapped[int] = mapped_column(Integer, nullable=False)
    height: Mapped[int] = mapped_column(Integer, nullable=False)
    caption: Mapped[str | None] = mapped_column(String(160), nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(String(200), nullable=True)
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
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
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
