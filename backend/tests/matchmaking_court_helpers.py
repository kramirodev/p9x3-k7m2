"""Fábricas de quadras para os testes de matchmaking (Q-154)."""

from __future__ import annotations

import uuid
from collections.abc import Iterable
from datetime import time

from sqlalchemy.orm import Session

from app.modules.organizations.models import Organization, OrganizationVenue
from app.modules.profile.models import SportFormat
from app.modules.venues.models import (
    VenueAvailability,
    VenuePhoto,
    VenueSpace,
    VenueSport,
)


def add_court(
    session: Session,
    sport_format: SportFormat,
    *,
    name: str = "Arena Teste",
    space_name: str = "Quadra 1",
    lat: float = -23.55,
    lng: float = -46.63,
    is_public: bool = True,
    price_cents: int = 0,
    timezone: str = "America/Sao_Paulo",
    weekdays: Iterable[int] = range(1, 8),
    start_time: time = time(0, 0),
    end_time: time = time(23, 59),
    slot_minutes: int = 30,
    with_photo: bool = False,
) -> tuple[OrganizationVenue, VenueSpace]:
    """Cria organização/estabelecimento/quadra+agenda compatíveis com o formato."""

    suffix = uuid.uuid4().hex[:6]
    if is_public:
        organization = Organization(name=f"Plataforma {name} {suffix}", is_platform=True)
    else:
        organization = Organization(
            name=f"Arena {name} {suffix}",
            verification_status="verified",
            payout_status="active",
            pix_key="12345678000199",
            pix_key_type="cnpj",
            legal_document="12345678000199",
        )
    session.add(organization)
    session.flush()
    venue = OrganizationVenue(
        organization_id=organization.id,
        name=f"{name} {suffix}",
        city="São Paulo",
        state="SP",
        address_line="Rua Teste 100",
        postal_code="01001000",
        latitude=lat,
        longitude=lng,
        timezone=timezone,
        is_public=is_public,
    )
    session.add(venue)
    session.flush()
    space = VenueSpace(
        organization_venue_id=venue.id,
        name=space_name,
        price_cents=price_cents if not is_public else 0,
    )
    session.add(space)
    session.flush()
    session.add(VenueSport(venue_space_id=space.id, sport_id=sport_format.sport_id))
    for weekday in weekdays:
        session.add(
            VenueAvailability(
                venue_space_id=space.id,
                weekday=weekday,
                start_time=start_time,
                end_time=end_time,
                price_cents=price_cents if not is_public else 0,
                slot_minutes=slot_minutes,
            )
        )
    if with_photo:
        session.add(
            VenuePhoto(
                organization_venue_id=venue.id,
                venue_space_id=space.id,
                status="APPROVED",
                storage_key=f"tests/{venue.id}.jpg",
                content_type="image/jpeg",
                size_bytes=100,
                width=10,
                height=10,
                caption="Quadra",
            )
        )
    session.flush()
    return venue, space
