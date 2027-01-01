"""Validação de publicação de quadras públicas da plataforma (ADR 0098 / Q-203).

Regras vigentes:
- `venues` é o único dono de endereço/coordenadas/nome de exibição;
- esporte inativo pode ser cadastrado no local sem formato ativo, mas só
  esporte **e** formato ativos podem ser publicados como oferta;
- preço de verdade é `venue_availability.price_cents`; público é sempre `0`,
  nunca `NULL` nem ausente (sem teste falsy);
- o preço da janela é o mesmo para todos os esportes do local.
"""

from __future__ import annotations

import uuid

from sqlalchemy import or_, select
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
from app.modules.venues.models import VenueAvailability, VenueLocalSport, VenueSpace, VenueSport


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
    """Recusa cobrança em quadra pública: toda janela precisa ter preço zero."""

    spaces = list(
        session.scalars(
            select(VenueSpace).where(
                VenueSpace.organization_venue_id == venue.id,
                VenueSpace.status == "active",
            )
        )
    )
    for space in spaces:
        window_prices = session.scalars(
            select(VenueAvailability.price_cents).where(
                VenueAvailability.venue_space_id == space.id
            )
        )
        # `0` é válido e não é "ausente": nunca usar `if price_cents:`.
        if any(price != 0 for price in window_prices):
            raise PublicVenueMustBeFree


def validate_space_pricing(
    session: Session,
    *,
    sport_id: uuid.UUID,
    format_id: uuid.UUID | None = None,
    price_cents: int,
    is_public: bool = False,
) -> tuple[SportFormat | None, PricingBand | None]:
    """Valida modalidade, formato e preço antes de gravar o espaço.

    Esporte inativo é aceito no cadastro (sem formato ativo obrigatório), mas
    só esporte e formato ativos podem sustentar uma oferta publicada.
    Quadra pública exige preço zero e não precisa de faixa; quadra privada
    continua exigindo preço positivo coberto por uma faixa configurada.
    """

    if price_cents < 0:
        raise InvalidPlatformSpace
    sport = session.get(Sport, sport_id)
    if sport is None:
        raise InvalidPlatformSpace
    format_: SportFormat | None = None
    if format_id is not None:
        candidate = session.get(SportFormat, format_id)
        if candidate is None or candidate.sport_id != sport.id:
            raise InvalidPlatformSpace
        format_ = candidate if candidate.active else None
    if not sport.active:
        # Cadastro de esporte inativo não exige formato ativo; a publicação
        # ignora esta modalidade até o dono habilitá-la.
        return format_, None
    if is_public:
        if price_cents != 0:
            raise PublicVenueMustBeFree
        if format_ is None:
            raise InvalidPlatformSpace
        return format_, None
    if format_ is None or price_cents == 0:
        raise InvalidPlatformSpace
    if not pricing_configured(session, format_.team_size):
        raise PricingNotConfigured
    try:
        band = resolve_band(session, price_cents)
        tickets_for(session, band.id, format_.team_size)
    except (PricingBandError, PriceAboveCeiling, BandTicketsNotConfigured) as exc:
        raise PricingNotConfigured from exc
    return format_, band


def _active_sports_for_space(
    session: Session, space: VenueSpace, physical_venue_id: uuid.UUID
) -> list[Sport]:
    """Esportes ativos do local ou do espaço, com formato ativo para publicação."""

    space_sports = select(VenueSport.sport_id).where(VenueSport.venue_space_id == space.id)
    venue_sports = select(VenueLocalSport.sport_id).where(
        VenueLocalSport.venue_id == physical_venue_id
    )
    return list(
        session.scalars(
            select(Sport)
            .where(
                Sport.active.is_(True),
                or_(Sport.id.in_(space_sports), Sport.id.in_(venue_sports)),
            )
            .order_by(Sport.name, Sport.id)
        )
    )


def validate_publication(session: Session, venue: OrganizationVenue) -> None:
    """Regras mínimas para aparecer na descoberta."""

    location = venue.venue
    if location.lat is None or location.lng is None:
        raise GeocodingRequired
    if not (location.display_name or "").strip() or not location.city or not location.state:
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
        windows = list(
            session.scalars(
                select(VenueAvailability).where(VenueAvailability.venue_space_id == space.id)
            )
        )
        if not windows:
            continue
        if is_public:
            if any(window.price_cents != 0 for window in windows):
                raise PublicVenueMustBeFree
            space_price: int | None = 0
        else:
            prices = {window.price_cents for window in windows}
            if len(prices) > 1:
                price_mismatch = True
                continue
            space_price = windows[0].price_cents
        if space_price is None:
            missing_price = True
            continue

        active_sports = _active_sports_for_space(session, space, location.id)
        candidate_formats: list[SportFormat] = []
        if space.format_id is not None:
            explicit = session.get(SportFormat, space.format_id)
            if explicit is not None and explicit.active:
                candidate_formats.append(explicit)
        candidate_formats.extend(
            session.scalars(
                select(SportFormat)
                .where(
                    SportFormat.sport_id.in_([sport.id for sport in active_sports]),
                    SportFormat.active.is_(True),
                )
                .order_by(SportFormat.team_size, SportFormat.id)
            )
        )
        for format_ in candidate_formats:
            try:
                validate_space_pricing(
                    session,
                    sport_id=format_.sport_id,
                    format_id=format_.id,
                    price_cents=space_price,
                    is_public=is_public,
                )
            except (InvalidPlatformSpace, PricingNotConfigured, PublicVenueMustBeFree):
                continue
            publishable = True
            break
        if publishable:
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
