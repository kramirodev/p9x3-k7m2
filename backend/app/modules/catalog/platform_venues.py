"""Validação de publicação de quadras públicas da plataforma."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.organizations.models import Organization, OrganizationVenue
from app.modules.pricing.models import PricingBand
from app.modules.pricing.service import (
    BandTicketsNotConfigured,
    PriceAboveCeiling,
    PricingBandError,
    resolve_band,
    tickets_for,
)
from app.modules.pricing.suggest import pricing_configured
from app.modules.profile.models import Sport, SportFormat
from app.modules.venues.models import VenueAvailability, VenueSpace, VenueSport


class PlatformVenueError(Exception):
    """Erro base de quadra pública."""


class VenueNotPublishable(PlatformVenueError):
    """Faltam dados operacionais para publicar a quadra."""


class GeocodingRequired(PlatformVenueError):
    """A quadra não tem coordenada publicável."""


class PricingNotConfigured(PlatformVenueError):
    """Falta preço em faixa válida para o formato do espaço."""


class InvalidPlatformSpace(PlatformVenueError):
    """Modalidade/formato/preço inválidos para o espaço."""


class PublicVenueMustBeFree(PlatformVenueError):
    """Quadra pública é gratuita por definição; preço precisa ser zero."""


def is_public_venue(session: Session, venue: OrganizationVenue) -> bool:
    """Quadra pública é a da organização da plataforma marcada como pública."""

    organization = session.get(Organization, venue.organization_id)
    return bool(venue.is_public and organization is not None and organization.is_platform)


def validate_public_venue_free(session: Session, venue: OrganizationVenue) -> None:
    """Recusa cobrança em quadra pública: espaços e janelas precisam ser zero."""

    spaces = list(
        session.scalars(
            select(VenueSpace).where(
                VenueSpace.organization_venue_id == venue.id,
                VenueSpace.status == "active",
            )
        )
    )
    for space in spaces:
        if space.price_cents not in (None, 0):
            raise PublicVenueMustBeFree
        window_prices = session.scalars(
            select(VenueAvailability.price_cents).where(
                VenueAvailability.venue_space_id == space.id
            )
        )
        if any(price != 0 for price in window_prices):
            raise PublicVenueMustBeFree


def validate_space_pricing(
    session: Session,
    *,
    sport_id: uuid.UUID,
    format_id: uuid.UUID,
    price_cents: int,
    is_public: bool = False,
) -> tuple[SportFormat, PricingBand | None]:
    """Valida modalidade, formato e preço antes de gravar o espaço.

    Quadra pública exige preço zero e não precisa de faixa; quadra privada
    continua exigindo preço positivo coberto por uma faixa configurada.
    """

    sport = session.get(Sport, sport_id)
    if sport is None or not sport.active:
        raise InvalidPlatformSpace
    format_ = session.get(SportFormat, format_id)
    if format_ is None or not format_.active or format_.sport_id != sport.id or price_cents < 0:
        raise InvalidPlatformSpace
    if is_public:
        if price_cents != 0:
            raise PublicVenueMustBeFree
        return format_, None
    if price_cents == 0:
        raise InvalidPlatformSpace
    if not pricing_configured(session, format_.team_size):
        raise PricingNotConfigured
    try:
        band = resolve_band(session, price_cents)
        tickets_for(session, band.id, format_.team_size)
    except (PricingBandError, PriceAboveCeiling, BandTicketsNotConfigured) as exc:
        raise PricingNotConfigured from exc
    return format_, band


def validate_publication(session: Session, venue: OrganizationVenue) -> None:
    """Regras mínimas para aparecer na descoberta."""

    if venue.latitude is None or venue.longitude is None:
        raise GeocodingRequired
    if not (venue.name or "").strip() or not venue.city or not venue.state:
        raise VenueNotPublishable
    is_public = is_public_venue(session, venue)
    spaces = list(
        session.scalars(
            select(VenueSpace).where(
                VenueSpace.organization_venue_id == venue.id,
                VenueSpace.status == "active",
            )
        )
    )
    if not spaces:
        raise VenueNotPublishable

    missing_price = False
    price_mismatch = False
    publishable = False
    for space in spaces:
        if is_public and space.price_cents not in (None, 0):
            raise PublicVenueMustBeFree
        if space.format_id is None or space.price_cents is None:
            missing_price = True
            continue
        sports = list(
            session.scalars(
                select(Sport)
                .join(VenueSport, VenueSport.sport_id == Sport.id)
                .where(
                    VenueSport.venue_space_id == space.id,
                    Sport.active.is_(True),
                )
            )
        )
        if not sports:
            continue
        try:
            validate_space_pricing(
                session,
                sport_id=sports[0].id,
                format_id=space.format_id,
                price_cents=space.price_cents,
                is_public=is_public,
            )
        except (InvalidPlatformSpace, PublicVenueMustBeFree):
            continue
        windows = list(
            session.scalars(
                select(VenueAvailability).where(VenueAvailability.venue_space_id == space.id)
            )
        )
        if not windows:
            continue
        if any(window.price_cents != space.price_cents for window in windows):
            if is_public:
                raise PublicVenueMustBeFree
            price_mismatch = True
            continue
        publishable = True
        break

    if publishable:
        return
    if missing_price or price_mismatch:
        raise PricingNotConfigured
    raise VenueNotPublishable


__all__ = [
    "GeocodingRequired",
    "InvalidPlatformSpace",
    "PlatformVenueError",
    "PricingNotConfigured",
    "PublicVenueMustBeFree",
    "VenueNotPublishable",
    "is_public_venue",
    "validate_publication",
    "validate_public_venue_free",
    "validate_space_pricing",
]
