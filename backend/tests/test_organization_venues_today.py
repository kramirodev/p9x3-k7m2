"""Resumo de hoje por estabelecimento no painel da organização (Q-190)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, time
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.modules.bookings.models import Booking
from app.modules.organizations.models import OrganizationVenue
from app.modules.venues import panel as panel_module
from app.modules.venues.models import (
    VenueAvailability,
    VenueBusinessHour,
    VenueSpace,
)
from tests.test_venues_api import api_client, bearer, setup_tenant


def freeze(monkeypatch, moment: datetime) -> None:
    monkeypatch.setattr(panel_module, "utcnow", lambda: moment)


def add_space(db_session: Session, venue_id: uuid.UUID, name: str = "Quadra 1") -> VenueSpace:
    space = VenueSpace(organization_venue_id=venue_id, name=name, status="active")
    db_session.add(space)
    db_session.flush()
    return space


def add_agenda(
    db_session: Session,
    space: VenueSpace,
    *,
    weekday: int,
    start: time = time(17, 0),
    end: time = time(23, 0),
) -> None:
    db_session.add(
        VenueAvailability(
            venue_space_id=space.id,
            weekday=weekday,
            start_time=start,
            end_time=end,
            price_cents=0,
            slot_minutes=60,
        )
    )


def add_business_hours(
    db_session: Session,
    venue_id: uuid.UUID,
    *,
    weekday: int,
    opens_at: time,
    closes_at: time,
) -> None:
    db_session.add(
        VenueBusinessHour(
            organization_venue_id=venue_id,
            weekday=weekday,
            opens_at=opens_at,
            closes_at=closes_at,
        )
    )


def add_confirmed_booking(
    db_session: Session,
    venue: OrganizationVenue,
    space: VenueSpace,
    *,
    starts_at: datetime,
    status: str = "CONFIRMED",
) -> Booking:
    booking = Booking(
        lobby_id=uuid.uuid4(),
        organization_id=venue.organization_id,
        organization_venue_id=venue.id,
        venue_space_id=space.id,
        status=status,
        starts_at=starts_at,
        ends_at=starts_at.replace(minute=59),
        price_cents=0,
        venue_price_cents=0,
        fee_cents=0,
        total_cents=0,
        seats=2,
        policy_version="v1",
        cancellation_policy="standard",
    )
    db_session.add(booking)
    db_session.flush()
    return booking


def get_venue(api: TestClient, token: str, organization_id: str, venue_id: str) -> dict:
    response = api.get(
        f"/api/v1/organizations/{organization_id}/venues/{venue_id}",
        headers=bearer(token),
    )
    assert response.status_code == 200, response.text
    return response.json()


def get_venues(api: TestClient, token: str, organization_id: str) -> list[dict]:
    response = api.get(
        f"/api/v1/organizations/{organization_id}/venues",
        headers=bearer(token),
    )
    assert response.status_code == 200, response.text
    return response.json()["venues"]


def test_venue_without_schedule_reports_none(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
) -> None:
    api = api_client(client, db_session, tmp_path)
    _, token, organization, venue = setup_tenant(api, db_session)
    panel = get_venue(api, token, organization["id"], venue["id"])
    assert panel["schedule_source"] == "none"
    assert panel["effective_hours"] == []
    assert panel["open_now"] is False
    assert panel["closes_at"] is None
    assert panel["next_open_at"] is None
    assert panel["next_booking_today"] is None
    # O resumo também acompanha a listagem usada pela visão geral.
    listed = get_venues(api, token, organization["id"])
    assert len(listed) == 1
    assert listed[0]["schedule_source"] == "none"
    assert listed[0]["effective_hours"] == []


def test_venue_today_prefers_business_hours_over_court_agenda(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch,
) -> None:
    api = api_client(client, db_session, tmp_path)
    _, token, organization, venue_body = setup_tenant(api, db_session)
    venue = db_session.get(OrganizationVenue, uuid.UUID(venue_body["id"]))
    assert venue is not None
    venue.timezone = "America/Sao_Paulo"
    space = add_space(db_session, venue.id)
    for weekday in range(1, 8):
        add_agenda(db_session, space, weekday=weekday)
    add_business_hours(
        db_session,
        venue.id,
        weekday=1,
        opens_at=time(8, 0),
        closes_at=time(12, 0),
    )
    add_business_hours(
        db_session,
        venue.id,
        weekday=2,
        opens_at=time(8, 0),
        closes_at=time(12, 0),
    )
    db_session.commit()

    # Segunda 10:00 em São Paulo (13:00 UTC): expediente manda e está aberto.
    freeze(monkeypatch, datetime(2026, 12, 28, 13, 0, tzinfo=UTC))
    panel = get_venue(api, token, organization["id"], venue_body["id"])
    assert panel["schedule_source"] == "business_hours"
    assert panel["effective_hours"] == [
        {"weekday": 1, "start_time": "08:00:00", "end_time": "12:00:00"},
        {"weekday": 2, "start_time": "08:00:00", "end_time": "12:00:00"},
    ]
    assert panel["open_now"] is True
    assert panel["closes_at"] == "2026-12-28T15:00:00Z"
    assert panel["next_open_at"] is None

    # Segunda 17:00 locais (20:00 UTC): a agenda abriria, mas o expediente já fechou.
    freeze(monkeypatch, datetime(2026, 12, 28, 20, 0, tzinfo=UTC))
    listed = get_venues(api, token, organization["id"])
    assert listed[0]["open_now"] is False
    assert listed[0]["closes_at"] is None
    assert listed[0]["next_open_at"] == "2026-12-29T11:00:00Z"


def test_venue_today_falls_back_to_court_agenda_in_venue_timezone(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch,
) -> None:
    api = api_client(client, db_session, tmp_path)
    _, token, organization, venue_body = setup_tenant(api, db_session)
    venue = db_session.get(OrganizationVenue, uuid.UUID(venue_body["id"]))
    assert venue is not None
    venue.timezone = "America/Sao_Paulo"
    space = add_space(db_session, venue.id)
    for weekday in range(1, 8):
        add_agenda(db_session, space, weekday=weekday)
    db_session.commit()

    # Segunda 17:30 locais (20:30 UTC): aberto até 23:00 locais (02:00 UTC).
    freeze(monkeypatch, datetime(2026, 12, 28, 20, 30, tzinfo=UTC))
    panel = get_venue(api, token, organization["id"], venue_body["id"])
    assert panel["schedule_source"] == "availability"
    assert panel["effective_hours"] == [
        {"weekday": weekday, "start_time": "17:00:00", "end_time": "23:00:00"}
        for weekday in range(1, 8)
    ]
    assert panel["open_now"] is True
    assert panel["closes_at"] == "2026-12-29T02:00:00Z"
    assert panel["next_open_at"] is None

    # Terça 02:30 UTC ainda é segunda 23:30 locais: fechado; abre às 17:00 locais.
    freeze(monkeypatch, datetime(2026, 12, 29, 2, 30, tzinfo=UTC))
    panel = get_venue(api, token, organization["id"], venue_body["id"])
    assert panel["open_now"] is False
    assert panel["next_open_at"] == "2026-12-29T20:00:00Z"


def test_next_booking_today_uses_confirmed_booking_in_venue_timezone(
    client: TestClient,
    db_session: Session,
    tmp_path: Path,
    monkeypatch,
) -> None:
    api = api_client(client, db_session, tmp_path)
    _, token, organization, venue_body = setup_tenant(api, db_session)
    venue = db_session.get(OrganizationVenue, uuid.UUID(venue_body["id"]))
    assert venue is not None
    venue.timezone = "America/Sao_Paulo"
    space = add_space(db_session, venue.id, "Quadra 1")
    db_session.commit()

    # 22:00 UTC = 19:00 locais de segunda; 23:30 UTC = 20:30 locais.
    later = add_confirmed_booking(
        db_session,
        venue,
        space,
        starts_at=datetime(2026, 12, 28, 23, 30, tzinfo=UTC),
    )
    earlier = add_confirmed_booking(
        db_session,
        venue,
        space,
        starts_at=datetime(2026, 12, 28, 22, 0, tzinfo=UTC),
    )
    # Cancelada e pendente não entram como próxima reserva confirmada.
    add_confirmed_booking(
        db_session,
        venue,
        space,
        starts_at=datetime(2026, 12, 28, 21, 0, tzinfo=UTC),
        status="CANCELLED",
    )
    add_confirmed_booking(
        db_session,
        venue,
        space,
        starts_at=datetime(2026, 12, 28, 21, 30, tzinfo=UTC),
        status="REQUESTED",
    )
    db_session.commit()

    freeze(monkeypatch, datetime(2026, 12, 28, 20, 0, tzinfo=UTC))
    panel = get_venue(api, token, organization["id"], venue_body["id"])
    next_booking = panel["next_booking_today"]
    assert next_booking is not None
    assert next_booking["id"] == str(earlier.id)
    assert next_booking["space_id"] == str(space.id)
    assert next_booking["space_name"] == "Quadra 1"
    assert next_booking["starts_at"] == "2026-12-28T22:00:00Z"

    # Depois da primeira reserva, a próxima do dia é a seguinte.
    freeze(monkeypatch, datetime(2026, 12, 28, 22, 5, tzinfo=UTC))
    panel = get_venue(api, token, organization["id"], venue_body["id"])
    assert panel["next_booking_today"]["id"] == str(later.id)

    # Já é terça 01:00 locais (04:00 UTC): não há reserva confirmada para hoje.
    freeze(monkeypatch, datetime(2026, 12, 29, 4, 0, tzinfo=UTC))
    panel = get_venue(api, token, organization["id"], venue_body["id"])
    assert panel["next_booking_today"] is None
