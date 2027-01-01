"""Q-203 / ADR 0098: validações, descoberta, preço zero e endereço aproximado."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.modules.catalog.platform_venues import (
    InvalidPlatformSpace,
    PublicVenueMustBeFree,
    VenueNotPublishable,
    validate_public_venue_free,
    validate_publication,
    validate_space_pricing,
)
from app.modules.organizations.models import Organization, OrganizationVenue
from app.modules.profile.models import Sport, Venue
from app.modules.venues.business_hours import open_status_for_week
from app.modules.venues.discovery import VenueDiscoveryService
from app.modules.venues.models import VenueAvailability, VenueLocalSport, VenueSpace
from tests.test_public_venues import (
    add_availability,
    add_space,
    admin_setup,
    api_client,
    create_catalog,
    create_venue,
    publish_venue,
)


def _seed_sports(db_session: Session) -> tuple[Sport, Sport]:
    active = Sport(slug="futebol-q203", name="Futebol Q203", active=True)
    inactive = Sport(slug="basquete-q203", name="Basquete Q203", active=False)
    db_session.add_all([active, inactive])
    db_session.flush()
    return active, inactive


def test_validate_space_pricing_accepts_inactive_sport_without_format(db_session: Session) -> None:
    active, inactive = _seed_sports(db_session)
    format_ = app_format_for(db_session, active)
    assert format_ is not None

    # Esporte inativo pode ser cadastrado sem formato e sem preço (público).
    assert validate_space_pricing(
        db_session, sport_id=inactive.id, format_id=None, price_cents=0, is_public=True
    ) == (None, None)
    # Mesmo em cadastro privado, esporte inativo não exige formato ativo.
    assert validate_space_pricing(
        db_session, sport_id=inactive.id, format_id=None, price_cents=12_000, is_public=False
    ) == (None, None)
    # Publicar oferta de esporte ativo exige formato ativo e preço zero na pública.
    result_format, band = validate_space_pricing(
        db_session,
        sport_id=active.id,
        format_id=format_.id,
        price_cents=0,
        is_public=True,
    )
    assert result_format is not None and result_format.id == format_.id
    assert band is None
    with pytest.raises(InvalidPlatformSpace):
        validate_space_pricing(
            db_session, sport_id=active.id, format_id=None, price_cents=0, is_public=True
        )


def app_format_for(db_session: Session, sport: Sport):
    from app.modules.profile.models import SportFormat

    format_: SportFormat = SportFormat(
        sport_id=sport.id,
        slug=f"{sport.slug}-5x5",
        name="Formato 5x5",
        team_size=5,
        players_per_team=5,
        total_participants=10,
        play_minutes=50,
        break_minutes=10,
        duration_minutes=60,
        version=1,
        active=True,
    )
    db_session.add(format_)
    db_session.flush()
    return format_


def test_validate_public_venue_free_uses_explicit_zero(db_session: Session) -> None:
    organization = Organization(name="Plataforma", is_platform=True)
    db_session.add(organization)
    db_session.flush()
    location = Venue(
        kind="public", active=True, city="Rio de Janeiro", state="RJ", display_name="Praça"
    )
    org_venue = OrganizationVenue(organization_id=organization.id, venue=location, is_public=True)
    db_session.add_all([location, org_venue])
    db_session.flush()
    space = VenueSpace(organization_venue_id=org_venue.id, name="Quadra 1")
    db_session.add(space)
    db_session.flush()
    window = VenueAvailability(
        venue_space_id=space.id,
        weekday=1,
        start_time=time(0, 0),
        end_time=time(23, 59),
        price_cents=0,
        slot_minutes=60,
    )
    db_session.add(window)
    db_session.flush()

    # `0` não é tratado como ausente (sem teste falsy).
    validate_public_venue_free(db_session, org_venue)
    assert space.price_cents == 0

    window.price_cents = 12_000
    db_session.flush()
    with pytest.raises(PublicVenueMustBeFree):
        validate_public_venue_free(db_session, org_venue)


def test_publication_ignores_inactive_sports_but_requires_active_offer(db_session: Session) -> None:
    active, inactive = _seed_sports(db_session)
    app_format_for(db_session, active)
    organization = Organization(name="Plataforma", is_platform=True)
    db_session.add(organization)
    db_session.flush()
    location = Venue(
        kind="public",
        active=True,
        lat=-22.9,
        lng=-43.2,
        city="Rio de Janeiro",
        state="RJ",
        display_name="Quadra Pública — Copacabana",
    )
    org_venue = OrganizationVenue(organization_id=organization.id, venue=location, is_public=True)
    db_session.add_all([location, org_venue])
    db_session.flush()
    db_session.add(
        VenueLocalSport(venue_id=location.id, sport_id=inactive.id, source_sport_raw="basketball")
    )
    space = VenueSpace(organization_venue_id=org_venue.id, name="Quadra 1")
    db_session.add(space)
    db_session.flush()
    db_session.add(
        VenueAvailability(
            venue_space_id=space.id,
            weekday=1,
            start_time=time(0, 0),
            end_time=time(23, 59),
            price_cents=0,
            slot_minutes=60,
            schedule_source="presumido_sem_horario_osm",
            horario_status="presumido_dia_inteiro",
            is_presumed=True,
        )
    )
    db_session.flush()

    with pytest.raises(VenueNotPublishable):
        validate_publication(db_session, org_venue)

    db_session.add(
        VenueLocalSport(venue_id=location.id, sport_id=active.id, source_sport_raw="soccer")
    )
    db_session.flush()
    validate_publication(db_session, org_venue)


def test_discovery_exposes_approximate_address_and_excludes_inactive_only_venues(
    client: TestClient, db_session: Session
) -> None:
    admin_id, headers = admin_setup(db_session)
    api = api_client(client, db_session, admin_id=admin_id)
    sport = create_catalog(api, headers)
    public_venue = create_venue(api, headers)
    platform_org = db_session.scalar(select(Organization).where(Organization.is_platform.is_(True)))
    assert platform_org is not None
    org_venue = db_session.get(OrganizationVenue, uuid.UUID(public_venue["id"]))
    assert org_venue is not None
    location = org_venue.venue
    location.bairro = "Copacabana"
    location.geocoding_source = "nominatim"
    location.geocoding_precision = "approximate"
    space = add_space(api, headers, public_venue["id"], sport=sport)
    add_availability(api, headers, public_venue["id"], space["id"])
    publish_venue(api, headers, public_venue["id"])

    # Esporte inativo cadastrado no local não aparece nem publica sozinho.
    inactive = Sport(slug="basquete-inativo", name="Basquete", active=False)
    db_session.add(inactive)
    db_session.flush()
    db_session.add(
        VenueLocalSport(venue_id=location.id, sport_id=inactive.id, source_sport_raw="basketball")
    )
    db_session.commit()

    response = api.get("/api/v1/discovery/bookable-venues", headers=headers)
    assert response.status_code == 200
    cards = response.json()["venues"]
    assert len(cards) == 1
    card = cards[0]
    assert card["neighborhood"] == "Copacabana"
    assert card["address_approximate"] is True
    assert card["min_price_cents"] == 0
    assert card["min_tickets"] == 0
    assert all(item["sport_name"] != "Basquete" for item in card["sports"])

    detail = api.get(f"/api/v1/discovery/bookable-venues/{public_venue['id']}", headers=headers)
    assert detail.status_code == 200
    assert detail.json()["address_approximate"] is True
    assert detail.json()["neighborhood"] == "Copacabana"

    # Local só com esporte inativo não entra na descoberta.
    db_session.execute(delete(VenueLocalSport).where(VenueLocalSport.venue_id == location.id))
    from app.modules.venues.models import VenueSport

    db_session.execute(
        delete(VenueSport).where(VenueSport.venue_space_id == uuid.UUID(space["id"]))
    )
    space_row = db_session.get(VenueSpace, uuid.UUID(space["id"]))
    assert space_row is not None
    space_row.format_id = None
    db_session.add(VenueLocalSport(venue_id=location.id, sport_id=inactive.id))
    db_session.commit()
    assert api.get("/api/v1/discovery/bookable-venues", headers=headers).json()["venues"] == []

    # Esporte ativo no nível do local (sem vínculo por espaço) habilita a oferta.
    active = db_session.scalar(select(Sport).where(Sport.slug == "futebol"))
    assert active is not None
    db_session.add(
        VenueLocalSport(venue_id=location.id, sport_id=active.id, source_sport_raw="soccer")
    )
    space_row.format_id = active.id
    db_session.commit()
    service = VenueDiscoveryService(db_session)
    listed = service.list_venues(uuid.uuid4())
    assert len(listed.venues) == 1
    assert listed.venues[0].address_approximate is True


def test_presumed_2359_windows_close_without_slot_error(db_session: Session) -> None:
    week = [(day, time(0, 0), time(23, 59)) for day in range(1, 8)]
    now = datetime(2026, 12, 28, 23, 30, tzinfo=UTC)
    status = open_status_for_week(week, timezone="UTC", now=now)
    assert status.open_now is True
    assert status.closes_at == datetime(2026, 12, 28, 23, 59, tzinfo=UTC)
    after = open_status_for_week(
        week, timezone="UTC", now=datetime(2026, 12, 28, 23, 59, 30, tzinfo=UTC)
    )
    assert after.open_now is False
    assert after.next_open_at == datetime(2026, 12, 29, 0, 0, tzinfo=UTC)
