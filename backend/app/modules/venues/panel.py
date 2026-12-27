"""Resumo operacional de hoje por estabelecimento para o painel (Q-190).

Horário efetivo e status aberto/fechado usam a mesma regra do app e do
matchmaking (ADR 0097): expediente comercial quando existir; senão a agenda
semanal das quadras ativas. Nenhuma regra de negócio é duplicada aqui.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.bookings.models import Booking
from app.modules.identity.clock import ensure_utc, utcnow
from app.modules.organizations.models import OrganizationVenue
from app.modules.venues.business_hours import (
    OpenStatus,
    effective_weekly_hours,
    open_status_for_week,
)
from app.modules.venues.models import (
    VenueAvailability,
    VenueBusinessHour,
    VenueSpace,
)

ScheduleSource = Literal["business_hours", "availability", "none"]


@dataclass(frozen=True)
class EffectiveHour:
    weekday: int
    start_time: time
    end_time: time


@dataclass(frozen=True)
class NextBookingToday:
    id: uuid.UUID
    starts_at: datetime
    ends_at: datetime
    space_id: uuid.UUID
    space_name: str


@dataclass(frozen=True)
class VenueTodaySummary:
    schedule_source: ScheduleSource
    effective_hours: tuple[EffectiveHour, ...]
    open_now: bool
    closes_at: datetime | None
    next_open_at: datetime | None
    next_booking_today: NextBookingToday | None


def venue_today_summary(
    session: Session,
    venue: OrganizationVenue,
    *,
    now: datetime | None = None,
) -> VenueTodaySummary:
    """Calcula horário efetivo, status de agora e próxima reserva de hoje."""

    moment = ensure_utc(now) if now is not None else ensure_utc(utcnow())
    business_rows = list(
        session.scalars(
            select(VenueBusinessHour)
            .where(VenueBusinessHour.organization_venue_id == venue.id)
            .order_by(
                VenueBusinessHour.weekday,
                VenueBusinessHour.opens_at,
                VenueBusinessHour.id,
            )
        )
    )
    availability_rows = list(
        session.scalars(
            select(VenueAvailability)
            .join(VenueSpace, VenueSpace.id == VenueAvailability.venue_space_id)
            .where(
                VenueSpace.organization_venue_id == venue.id,
                VenueSpace.status == "active",
            )
            .order_by(
                VenueAvailability.weekday,
                VenueAvailability.start_time,
                VenueAvailability.id,
            )
        )
    )
    availability_hours = {(row.weekday, row.start_time, row.end_time) for row in availability_rows}
    weekly_hours = effective_weekly_hours(business_rows, availability_hours)
    if business_rows:
        source: ScheduleSource = "business_hours"
    elif weekly_hours:
        source = "availability"
    else:
        source = "none"
    status: OpenStatus = open_status_for_week(
        weekly_hours,
        timezone=venue.timezone,
        now=moment,
    )
    return VenueTodaySummary(
        schedule_source=source,
        effective_hours=tuple(
            EffectiveHour(weekday=weekday, start_time=start_time, end_time=end_time)
            for weekday, start_time, end_time in weekly_hours
        ),
        open_now=status.open_now,
        closes_at=status.closes_at,
        next_open_at=status.next_open_at,
        next_booking_today=_next_booking_today(session, venue, moment),
    )


def _next_booking_today(
    session: Session,
    venue: OrganizationVenue,
    moment: datetime,
) -> NextBookingToday | None:
    try:
        zone = ZoneInfo(venue.timezone)
    except Exception:  # noqa: BLE001 - fuso inválido não derruba o painel
        return None
    local_now = moment.astimezone(zone)
    day_start = datetime.combine(local_now.date(), time.min, tzinfo=zone).astimezone(UTC)
    day_end = datetime.combine(
        local_now.date() + timedelta(days=1), time.min, tzinfo=zone
    ).astimezone(UTC)
    start_floor = max(moment, day_start)
    row = session.execute(
        select(
            Booking.id,
            Booking.starts_at,
            Booking.ends_at,
            Booking.venue_space_id,
            VenueSpace.name,
        )
        .join(VenueSpace, VenueSpace.id == Booking.venue_space_id)
        .where(
            Booking.organization_venue_id == venue.id,
            Booking.status == "CONFIRMED",
            Booking.starts_at >= start_floor,
            Booking.starts_at < day_end,
        )
        .order_by(Booking.starts_at, Booking.id)
        .limit(1)
    ).first()
    if row is None:
        return None
    booking_id, starts_at, ends_at, space_id, space_name = row
    return NextBookingToday(
        id=booking_id,
        starts_at=ensure_utc(starts_at),
        ends_at=ensure_utc(ends_at),
        space_id=space_id,
        space_name=space_name,
    )


__all__ = [
    "EffectiveHour",
    "NextBookingToday",
    "ScheduleSource",
    "VenueTodaySummary",
    "venue_today_summary",
]
