"""Visão pública da quadra escolhida pelo matchmaking (Q-154/Q-155)."""

from __future__ import annotations

import uuid
from datetime import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.modules.identity.clock import ensure_utc
from app.modules.organizations.models import Organization, OrganizationVenue
from app.modules.venues.models import VenueAvailability, VenuePhoto, VenueSpace


class CourtPhotoView(BaseModel):
    id: uuid.UUID
    caption: str | None
    content_type: str
    content_url: str


class ChosenCourtView(BaseModel):
    """Dados suficientes para o app apresentar a quadra escolhida.

    Inclui nome/endereço/fotos/coordenadas/fuso e o custo da janela da partida.
    ``price_cents`` é zero para quadra pública (grátis por definição).
    """

    venue_id: uuid.UUID
    space_id: uuid.UUID
    venue_name: str
    space_name: str
    is_public: bool
    address_line: str | None
    city: str | None
    state: str | None
    postal_code: str | None
    latitude: float | None
    longitude: float | None
    timezone: str
    price_cents: int
    photos: list[CourtPhotoView]


def _photo_url(venue_id: uuid.UUID, photo_id: uuid.UUID) -> str:
    return f"/api/v1/discovery/bookable-venues/{venue_id}/photos/{photo_id}/content"


def _window_price(
    session: Session,
    venue: OrganizationVenue,
    space: VenueSpace,
    starts_at: datetime,
    ends_at: datetime,
    *,
    is_public: bool,
) -> int:
    if is_public:
        return 0
    try:
        zone = ZoneInfo(venue.timezone)
    except (ZoneInfoNotFoundError, ValueError):
        return space.price_cents or 0
    local_start = starts_at.astimezone(zone)
    local_end = ends_at.astimezone(zone)
    if local_start.date() != local_end.date():
        return space.price_cents or 0
    row = session.scalar(
        select(VenueAvailability)
        .where(
            VenueAvailability.venue_space_id == space.id,
            VenueAvailability.weekday == local_start.isoweekday(),
            VenueAvailability.start_time <= local_start.time(),
            VenueAvailability.end_time >= local_end.time(),
        )
        .order_by(VenueAvailability.start_time)
        .limit(1)
    )
    return row.price_cents if row is not None else (space.price_cents or 0)


def build_chosen_court_view(
    session: Session,
    *,
    venue_id: uuid.UUID | None,
    space_id: uuid.UUID | None,
    starts_at: datetime,
    ends_at: datetime,
) -> ChosenCourtView | None:
    """Monta a quadra escolhida; ``None`` em lobby antigo/manual sem quadra."""

    if venue_id is None or space_id is None:
        return None
    venue = session.get(OrganizationVenue, venue_id)
    space = session.get(VenueSpace, space_id)
    if venue is None or space is None:
        return None
    organization = session.get(Organization, venue.organization_id)
    is_public = bool(organization is not None and organization.is_platform and venue.is_public)
    start = ensure_utc(starts_at)
    end = ensure_utc(ends_at)
    price_cents = _window_price(session, venue, space, start, end, is_public=is_public)
    photos = list(
        session.scalars(
            select(VenuePhoto)
            .where(
                VenuePhoto.organization_venue_id == venue.id,
                VenuePhoto.status == "APPROVED",
            )
            .order_by(VenuePhoto.created_at, VenuePhoto.id)
        ).all()
    )
    round_decimals = get_settings().location_round_decimals

    def rounded(value: float | None) -> float | None:
        return None if value is None else round(value, round_decimals)

    return ChosenCourtView(
        venue_id=venue.id,
        space_id=space.id,
        venue_name=venue.name,
        space_name=space.name,
        is_public=is_public,
        address_line=venue.address_line,
        city=venue.city,
        state=venue.state,
        postal_code=venue.postal_code,
        latitude=rounded(venue.latitude),
        longitude=rounded(venue.longitude),
        timezone=venue.timezone,
        price_cents=price_cents,
        photos=[
            CourtPhotoView(
                id=photo.id,
                caption=photo.caption,
                content_type=photo.content_type,
                content_url=_photo_url(venue.id, photo.id),
            )
            for photo in photos
        ],
    )


__all__ = ["ChosenCourtView", "CourtPhotoView", "build_chosen_court_view"]
