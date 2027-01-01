"""Status aberto/fechado, busca e disponibilidade por dia na vitrine (Q-181)."""

from __future__ import annotations

from datetime import UTC, datetime, time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.organizations.models import OrganizationVenue
from app.modules.pricing.service import resolve_band
from app.modules.profile.models import SportFormat
from app.modules.venues import discovery as discovery_module
from app.modules.venues.models import (
    VenueAvailability,
    VenueBlackout,
    VenueBusinessHour,
    VenueSpace,
    VenueSport,
)
from tests.test_ticket_settlement import api_client, bearer, setup_context

MONDAY = datetime(2026, 12, 28, 10, 0, tzinfo=UTC)  # segunda, 07:00 em São Paulo


def parse_dt(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def freeze(monkeypatch: pytest.MonkeyPatch, moment: datetime) -> None:
    monkeypatch.setattr(discovery_module, "utcnow", lambda: moment)


def reset_venue(
    db_session: Session,
    context: dict,
    *,
    name: str = "Arena Centro",
    timezone: str = "America/Sao_Paulo",
    city: str | None = "São Paulo",
    state: str | None = "SP",
    address_line: str | None = "Av. Paulista, 1000 - Bela Vista",
    latitude: float | None = -23.5505,
    longitude: float | None = -46.6335,
    space_price_cents: int | None = None,
) -> tuple[OrganizationVenue, VenueSpace]:
    venue = context["venue"]
    space = context["space"]
    venue.name = name
    venue.timezone = timezone
    venue.city = city
    venue.state = state
    venue.address_line = address_line
    venue.latitude = latitude
    venue.longitude = longitude
    space.price_cents = space_price_cents
    for availability_row in list(
        db_session.scalars(
            select(VenueAvailability).where(VenueAvailability.venue_space_id == space.id)
        )
    ):
        db_session.delete(availability_row)
    for business_hour_row in list(
        db_session.scalars(
            select(VenueBusinessHour).where(VenueBusinessHour.organization_venue_id == venue.id)
        )
    ):
        db_session.delete(business_hour_row)
    for blackout_row in list(
        db_session.scalars(select(VenueBlackout).where(VenueBlackout.venue_space_id == space.id))
    ):
        db_session.delete(blackout_row)
    sport_format = db_session.get(SportFormat, context["lobby"].format_id)
    assert sport_format is not None
    linked = db_session.scalar(
        select(VenueSport).where(
            VenueSport.venue_space_id == space.id,
            VenueSport.sport_id == sport_format.sport_id,
        )
    )
    if linked is None:
        db_session.add(VenueSport(venue_space_id=space.id, sport_id=sport_format.sport_id))
    db_session.flush()
    return venue, space


def add_availability(
    db_session: Session,
    space: VenueSpace,
    *,
    weekday: int,
    start: time = time(17, 0),
    end: time = time(23, 0),
    price_cents: int = 12_000,
    slot_minutes: int = 60,
    band_price_cents: int | None = 12_000,
) -> None:
    band_id = (
        resolve_band(db_session, band_price_cents).id if band_price_cents is not None else None
    )
    db_session.add(
        VenueAvailability(
            venue_space_id=space.id,
            weekday=weekday,
            start_time=start,
            end_time=end,
            price_cents=price_cents,
            slot_minutes=slot_minutes,
            band_id=band_id,
        )
    )


def add_business_hours(
    db_session: Session,
    venue: OrganizationVenue,
    weekday: int,
    opens_at: time,
    closes_at: time,
) -> None:
    db_session.add(
        VenueBusinessHour(
            organization_venue_id=venue.id,
            weekday=weekday,
            opens_at=opens_at,
            closes_at=closes_at,
        )
    )


def add_other_venue(
    db_session: Session,
    context: dict,
    *,
    name: str,
    city: str | None,
    address_line: str | None,
    weekday: int,
    price_cents: int = 12_000,
) -> OrganizationVenue:
    sport_format = db_session.get(SportFormat, context["lobby"].format_id)
    assert sport_format is not None
    venue = OrganizationVenue(
        organization_id=context["organization"].id,
        name=name,
        city=city,
        state="SP",
        address_line=address_line,
        latitude=-23.9,
        longitude=-46.3,
        timezone="UTC",
    )
    db_session.add(venue)
    db_session.flush()
    space = VenueSpace(organization_venue_id=venue.id, name=f"{name} Quadra")
    db_session.add(space)
    db_session.flush()
    db_session.add(VenueSport(venue_space_id=space.id, sport_id=sport_format.sport_id))
    add_availability(
        db_session,
        space,
        weekday=weekday,
        price_cents=price_cents,
        band_price_cents=price_cents,
    )
    db_session.flush()
    return venue


def list_cards(
    api: TestClient,
    token: str,
    **params: object,
) -> dict:
    response = api.get(
        "/api/v1/discovery/bookable-venues",
        headers=bearer(token),
        params=params,
    )
    assert response.status_code == 200, response.text
    return response.json()


def get_detail(api: TestClient, token: str, venue_id: object) -> dict:
    response = api.get(
        f"/api/v1/discovery/bookable-venues/{venue_id}",
        headers=bearer(token),
    )
    assert response.status_code == 200, response.text
    return response.json()


def get_availability(
    api: TestClient,
    token: str,
    venue_id: object,
    **params: object,
) -> dict:
    response = api.get(
        f"/api/v1/discovery/bookable-venues/{venue_id}/availability",
        headers=bearer(token),
        params=params,
    )
    assert response.status_code == 200, response.text
    return response.json()


def status_bodies(api: TestClient, token: str, venue_id: object) -> list[dict]:
    cards = list_cards(api, token)["venues"]
    card = next(item for item in cards if item["id"] == str(venue_id))
    detail = get_detail(api, token, venue_id)
    return [card, detail]


def test_search_q_filters_by_name_address_and_exposes_neighborhood_optional(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    context = setup_context(db_session)
    venue, space = reset_venue(db_session, context, latitude=-23.5505, longitude=-46.6335)
    add_availability(db_session, space, weekday=1)
    add_other_venue(
        db_session,
        context,
        name="Arena Praia",
        city="Santos",
        address_line="Rua da Praia, 50 - Gonzaga",
        weekday=1,
    )
    db_session.commit()
    token = context["tokens"][0]

    def names(**params: object) -> tuple[list[str], dict]:
        body = list_cards(api, token, **params)
        return [item["name"] for item in body["venues"]], body

    assert names(q="centro")[0] == ["Arena Centro"]
    assert names(q="paulista")[0] == ["Arena Centro"]
    assert names(q="bela vista")[0] == ["Arena Centro"]
    assert names(q="gonzaga")[0] == ["Arena Praia"]
    assert names(q="santos")[0] == ["Arena Praia"]
    assert names(q="  arena  ")[0] == ["Arena Centro", "Arena Praia"]
    assert names(q="%")[0] == []

    first, first_body = names(q="arena", page=1, page_size=1)
    second, second_body = names(q="arena", page=2, page_size=1)
    assert first_body["total"] == 2
    assert second_body["total"] == 2
    assert first == ["Arena Centro"]
    assert second == ["Arena Praia"]

    card = list_cards(api, token, q="centro")["venues"][0]
    assert card["neighborhood"] is None
    assert card["latitude"] == -23.55
    assert card["longitude"] == -46.63
    detail = get_detail(api, token, venue.id)
    assert detail["neighborhood"] is None
    assert detail["city"] == "São Paulo"
    assert detail["state"] == "SP"
    assert detail["address_line"] == "Av. Paulista, 1000 - Bela Vista"
    assert detail["latitude"] == -23.55
    assert detail["longitude"] == -46.63


def test_open_status_prefers_business_hours_over_court_agenda(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    api = api_client(client, db_session)
    context = setup_context(db_session)
    venue, space = reset_venue(db_session, context, timezone="America/Sao_Paulo")
    for weekday in range(1, 8):
        add_availability(db_session, space, weekday=weekday)
    add_business_hours(db_session, venue, 1, time(8, 0), time(12, 0))
    add_business_hours(db_session, venue, 2, time(8, 0), time(12, 0))
    db_session.commit()
    token = context["tokens"][0]

    # Segunda 10:00 locais: o expediente está aberto, embora a agenda só abra às 17h.
    freeze(monkeypatch, datetime(2026, 12, 28, 13, 0, tzinfo=UTC))
    card, detail = status_bodies(api, token, venue.id)
    expected_hours = [
        {"weekday": 1, "start_time": "08:00:00", "end_time": "12:00:00"},
        {"weekday": 2, "start_time": "08:00:00", "end_time": "12:00:00"},
    ]
    for body in (card, detail):
        assert body["open_now"] is True
        assert parse_dt(body["closes_at"]) == datetime(2026, 12, 28, 15, 0, tzinfo=UTC)
        assert body["next_open_at"] is None
        assert body["hours"] == expected_hours

    # Segunda 17:00 locais: a agenda estaria aberta, mas o expediente já fechou.
    freeze(monkeypatch, datetime(2026, 12, 28, 20, 0, tzinfo=UTC))
    card, detail = status_bodies(api, token, venue.id)
    for body in (card, detail):
        assert body["open_now"] is False
        assert body["closes_at"] is None
        assert parse_dt(body["next_open_at"]) == datetime(2026, 12, 29, 11, 0, tzinfo=UTC)


def test_open_status_without_business_hours_uses_court_agenda_in_venue_timezone(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    api = api_client(client, db_session)
    context = setup_context(db_session)
    venue, space = reset_venue(db_session, context, timezone="America/Sao_Paulo")
    for weekday in range(1, 8):
        add_availability(db_session, space, weekday=weekday)
    db_session.commit()
    token = context["tokens"][0]

    # Segunda 17:30 locais (20:30 UTC): aberto até segunda 23:00 locais (02:00 UTC).
    freeze(monkeypatch, datetime(2026, 12, 28, 20, 30, tzinfo=UTC))
    card, detail = status_bodies(api, token, venue.id)
    for body in (card, detail):
        assert body["open_now"] is True
        assert parse_dt(body["closes_at"]) == datetime(2026, 12, 29, 2, 0, tzinfo=UTC)
        assert body["next_open_at"] is None

    # Terça 02:30 UTC ainda é segunda 23:30 locais: fechado; abre terça 17:00 locais.
    freeze(monkeypatch, datetime(2026, 12, 29, 2, 30, tzinfo=UTC))
    card, detail = status_bodies(api, token, venue.id)
    for body in (card, detail):
        assert body["open_now"] is False
        assert body["closes_at"] is None
        assert parse_dt(body["next_open_at"]) == datetime(2026, 12, 29, 20, 0, tzinfo=UTC)


def test_detail_without_schedule_is_closed_without_times(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    context = setup_context(db_session)
    venue, _space = reset_venue(db_session, context)
    db_session.commit()

    detail = get_detail(api, context["tokens"][0], venue.id)
    assert detail["hours"] == []
    assert detail["open_now"] is False
    assert detail["closes_at"] is None
    assert detail["next_open_at"] is None


def test_availability_endpoint_lists_days_windows_and_slots_in_venue_timezone(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    api = api_client(client, db_session)
    context = setup_context(db_session)
    venue, space = reset_venue(db_session, context, timezone="America/Sao_Paulo")
    add_availability(
        db_session,
        space,
        weekday=1,
        start=time(17, 0),
        end=time(19, 0),
    )
    db_session.commit()
    token = context["tokens"][0]

    freeze(monkeypatch, MONDAY)
    body = get_availability(api, token, venue.id, **{"from": "2026-12-28", "to": "2026-12-29"})
    assert body["venue_id"] == str(venue.id)
    assert body["timezone"] == "America/Sao_Paulo"
    assert body["from"] == "2026-12-28"
    assert body["to"] == "2026-12-29"
    assert len(body["spaces"]) == 1
    space_body = body["spaces"][0]
    assert space_body["space_id"] == str(space.id)
    assert space_body["name"] == "Quadra 1"
    assert [day["date"] for day in space_body["days"]] == ["2026-12-28", "2026-12-29"]

    monday, tuesday = space_body["days"]
    assert monday["windows"] == [{"start": "17:00:00", "end": "19:00:00"}]
    assert len(monday["slots"]) == 2
    first, second = monday["slots"]
    assert parse_dt(first["starts_at"]) == datetime(2026, 12, 28, 20, 0, tzinfo=UTC)
    assert parse_dt(first["ends_at"]) == datetime(2026, 12, 28, 21, 0, tzinfo=UTC)
    assert first["price_cents"] == 12_000
    assert first["band_code"] == "economica_dia"
    assert first["available"] is True
    assert parse_dt(second["starts_at"]) == datetime(2026, 12, 28, 21, 0, tzinfo=UTC)
    assert second["available"] is True
    assert tuesday["windows"] == []
    assert tuesday["slots"] == []

    # Sem from/to, usa o dia local da quadra (terça 02:00 UTC = segunda 23:00 em SP).
    freeze(monkeypatch, datetime(2026, 12, 29, 2, 0, tzinfo=UTC))
    default_range = get_availability(api, token, venue.id)
    assert default_range["from"] == "2026-12-28"
    assert default_range["to"] == "2027-01-03"
    days = default_range["spaces"][0]["days"]
    assert [day["date"] for day in days] == [
        "2026-12-28",
        "2026-12-29",
        "2026-12-30",
        "2026-12-31",
        "2027-01-01",
        "2027-01-02",
        "2027-01-03",
    ]
    # Horários que já passaram (ou dentro da antecedência mínima) ficam indisponíveis.
    assert all(slot["available"] is False for slot in days[0]["slots"])


def test_availability_endpoint_uses_business_hours_price_rule_and_blackouts(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    api = api_client(client, db_session)
    context = setup_context(db_session)
    venue, space = reset_venue(
        db_session,
        context,
        timezone="America/Sao_Paulo",
        space_price_cents=9_000,
    )
    add_availability(
        db_session,
        space,
        weekday=1,
        start=time(17, 0),
        end=time(23, 0),
        price_cents=12_000,
        band_price_cents=12_000,
    )
    add_business_hours(db_session, venue, 1, time(10, 0), time(14, 0))
    add_business_hours(db_session, venue, 2, time(10, 0), time(14, 0))
    # Segunda 11:00–12:00 locais (14:00–15:00 UTC) bloqueadas.
    db_session.add(
        VenueBlackout(
            venue_space_id=space.id,
            starts_at=datetime(2026, 12, 28, 14, 0, tzinfo=UTC),
            ends_at=datetime(2026, 12, 28, 15, 0, tzinfo=UTC),
            reason="manutenção",
        )
    )
    db_session.commit()
    token = context["tokens"][0]

    freeze(monkeypatch, datetime(2026, 12, 28, 6, 0, tzinfo=UTC))  # 03:00 locais
    body = get_availability(api, token, venue.id, **{"from": "2026-12-28", "to": "2026-12-29"})
    days = body["spaces"][0]["days"]
    monday, tuesday = days
    expected_window = [{"start": "10:00:00", "end": "14:00:00"}]
    assert monday["windows"] == expected_window
    assert tuesday["windows"] == expected_window

    monday_slots = monday["slots"]
    assert [parse_dt(slot["starts_at"]).hour for slot in monday_slots] == [13, 14, 15, 16]
    assert [slot["available"] for slot in monday_slots] == [True, False, True, True]
    # Sem linha de agenda na faixa, usa a linha do dia (regra existente).
    assert all(slot["price_cents"] == 12_000 for slot in monday_slots)
    assert all(slot["band_code"] == "economica_dia" for slot in monday_slots)

    tuesday_slots = tuesday["slots"]
    assert [parse_dt(slot["starts_at"]).hour for slot in tuesday_slots] == [13, 14, 15, 16]
    assert all(slot["available"] is True for slot in tuesday_slots)
    # Q-203: `venue_availability.price_cents` é a única fonte de preço; sem
    # janela própria no dia, cai para a janela cadastrada do espaço.
    assert all(slot["price_cents"] == 12_000 for slot in tuesday_slots)
    assert all(slot["band_code"] == "economica_dia" for slot in tuesday_slots)

    # `next_slots` do detalhe espelha os primeiros horários disponíveis e o preço.
    detail = get_detail(api, token, venue.id)
    next_slots = detail["spaces"][0]["next_slots"]
    available = [slot for day in days for slot in day["slots"] if slot["available"]]
    assert [parse_dt(slot["starts_at"]) for slot in next_slots] == [
        parse_dt(slot["starts_at"]) for slot in available[:5]
    ]
    assert [slot["price_cents"] for slot in next_slots] == [
        slot["price_cents"] for slot in available[:5]
    ]
    assert detail["open_now"] is False
    assert parse_dt(detail["next_open_at"]) == datetime(2026, 12, 28, 13, 0, tzinfo=UTC)


def test_availability_endpoint_validates_range_and_venue(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    context = setup_context(db_session)
    venue, space = reset_venue(db_session, context)
    add_availability(db_session, space, weekday=1)
    db_session.commit()
    token = context["tokens"][0]

    reversed_range = api.get(
        f"/api/v1/discovery/bookable-venues/{venue.id}/availability",
        headers=bearer(token),
        params={"from": "2026-12-29", "to": "2026-12-28"},
    )
    assert reversed_range.status_code == 422
    assert reversed_range.json() == {"detail": {"code": "invalid_date_range"}}

    too_large = api.get(
        f"/api/v1/discovery/bookable-venues/{venue.id}/availability",
        headers=bearer(token),
        params={"from": "2026-12-01", "to": "2027-01-01"},
    )
    assert too_large.status_code == 422
    assert too_large.json() == {"detail": {"code": "date_range_too_large"}}

    boundary = api.get(
        f"/api/v1/discovery/bookable-venues/{venue.id}/availability",
        headers=bearer(token),
        params={"from": "2026-12-01", "to": "2026-12-31"},
    )
    assert boundary.status_code == 200, boundary.text
    assert len(boundary.json()["spaces"][0]["days"]) == 31

    missing = api.get(
        "/api/v1/discovery/bookable-venues/00000000-0000-0000-0000-000000000000/availability",
        headers=bearer(token),
    )
    assert missing.status_code == 404
    assert missing.json() == {"detail": {"code": "venue_not_found"}}


def test_availability_endpoint_lists_multiple_spaces_and_zero_price(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    api = api_client(client, db_session)
    context = setup_context(db_session)
    venue, space = reset_venue(db_session, context, timezone="America/Sao_Paulo")
    add_availability(
        db_session,
        space,
        weekday=1,
        start=time(17, 0),
        end=time(19, 0),
        price_cents=0,
        band_price_cents=None,
    )
    second = VenueSpace(organization_venue_id=venue.id, name="Quadra 2")
    db_session.add(second)
    db_session.flush()
    sport_format = db_session.get(SportFormat, context["lobby"].format_id)
    assert sport_format is not None
    db_session.add(VenueSport(venue_space_id=second.id, sport_id=sport_format.sport_id))
    for weekday in range(1, 8):
        add_availability(
            db_session,
            second,
            weekday=weekday,
            start=time(8, 0),
            end=time(10, 0),
            slot_minutes=60,
        )
    db_session.commit()
    token = context["tokens"][0]

    freeze(monkeypatch, MONDAY)
    body = get_availability(api, token, venue.id, **{"from": "2026-12-28", "to": "2026-12-28"})
    assert [item["name"] for item in body["spaces"]] == ["Quadra 1", "Quadra 2"]
    first, second_body = body["spaces"]
    assert first["days"][0]["windows"] == [{"start": "17:00:00", "end": "19:00:00"}]
    assert all(slot["price_cents"] == 0 for slot in first["days"][0]["slots"])
    assert all(slot["band_code"] is None for slot in first["days"][0]["slots"])
    assert second_body["days"][0]["windows"] == [{"start": "08:00:00", "end": "10:00:00"}]
    assert len(second_body["days"][0]["slots"]) == 2


def test_q_validation_and_combined_filters(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    context = setup_context(db_session)
    venue, space = reset_venue(db_session, context, city="Rio de Janeiro")
    add_availability(db_session, space, weekday=1)
    db_session.commit()
    token = context["tokens"][0]

    too_long = api.get(
        "/api/v1/discovery/bookable-venues",
        headers=bearer(token),
        params={"q": "x" * 121},
    )
    assert too_long.status_code == 422

    combined = list_cards(api, token, q="bela vista", city="rio")
    assert [item["name"] for item in combined["venues"]] == ["Arena Centro"]
    none = list_cards(api, token, q="bela vista", city="santos")
    assert none["total"] == 0
    assert none["venues"] == []
