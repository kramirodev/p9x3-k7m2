"""Q-154: compatibilidade de quadra, escolha pela média e fila que continua."""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, time, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.infrastructure.database.dependency import get_session
from app.modules.identity.models import User
from app.modules.matches.models import Match
from app.modules.matchmaking.models import Lobby, LobbyParticipant, QueueEntry
from app.modules.matchmaking.service import MatchmakingService
from app.modules.profile.models import (
    Availability,
    UserRegion,
    UserSportProfile,
)
from app.modules.venues.models import (
    VenueAvailability,
    VenueBlackout,
    VenueBusinessHour,
    VenueSpace,
)
from tests.helpers_results import make_format, make_token
from tests.matchmaking_court_helpers import add_court

NOW = datetime(2026, 11, 3, 10, 0, tzinfo=UTC)  # terça, 07:00 em São Paulo
SLOT = datetime(2026, 11, 3, 21, 0, tzinfo=UTC)  # terça, 18:00 em São Paulo


@pytest.fixture
def api(client: TestClient, db_session: Session) -> TestClient:
    def override_session() -> Iterator[Session]:
        yield db_session

    client.app.dependency_overrides[get_session] = override_session
    return client


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def add_player(
    session: Session,
    format_id: uuid.UUID,
    *,
    court: str = "ANY",
    lat: float = -23.55,
    lng: float = -46.63,
    radius_km: int = 10,
    weekday: int = 2,
    start_time: time = time(18, 0),
    end_time: time = time(22, 0),
) -> uuid.UUID:
    user = User(status="active")
    session.add(user)
    session.flush()
    session.add(
        UserSportProfile(
            user_id=user.id,
            format_id=format_id,
            level="intermediate",
            court_preference=court,
        )
    )
    session.add(
        UserRegion(
            user_id=user.id,
            source="cep",
            cep="01001000",
            city="São Paulo",
            state="SP",
            radius_km=radius_km,
            center_lat=lat,
            center_lng=lng,
        )
    )
    session.add(
        Availability(
            user_id=user.id,
            weekday=weekday,
            start_time=start_time,
            end_time=end_time,
            timezone="America/Sao_Paulo",
        )
    )
    session.flush()
    return user.id


def enqueue(
    session: Session,
    format_id: uuid.UUID,
    user_ids: list[uuid.UUID],
    *,
    mode: str = "casual",
) -> list[QueueEntry]:
    service = MatchmakingService(session)
    entries = [service.enqueue(user_id, format_id, mode=mode, now=NOW) for user_id in user_ids]
    session.flush()
    return entries


def reload_statuses(session: Session, entries: list[QueueEntry]) -> list[str]:
    for entry in entries:
        session.refresh(entry)
    return [entry.status for entry in entries]


def test_mixed_public_and_private_preferences_do_not_form(
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    add_court(db_session, sport_format, is_public=True)
    add_court(db_session, sport_format, is_public=False, price_cents=10_000)
    public_user = add_player(db_session, sport_format.id, court="PUBLIC_ONLY")
    private_user = add_player(db_session, sport_format.id, court="PRIVATE_ONLY")
    entries = enqueue(db_session, sport_format.id, [public_user, private_user])

    result = MatchmakingService(db_session).run_once(NOW)

    assert result.lobbies_formed == 0
    assert reload_statuses(db_session, entries) == ["waiting", "waiting"]
    assert db_session.scalar(select(func.count()).select_from(Lobby)) == 0
    assert db_session.scalar(select(func.count()).select_from(Match)) == 0


@pytest.mark.parametrize("near_kind", ["public", "private"])
def test_any_group_accepts_both_and_picks_the_closest(
    db_session: Session,
    near_kind: str,
) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    public_venue, public_space = add_court(
        db_session,
        sport_format,
        name="Pública",
        is_public=True,
        lat=-23.55 if near_kind == "public" else -23.57,
    )
    private_venue, private_space = add_court(
        db_session,
        sport_format,
        name="Privada",
        is_public=False,
        price_cents=10_000,
        lat=-23.55 if near_kind == "private" else -23.57,
    )
    users = [add_player(db_session, sport_format.id, court="ANY") for _ in range(2)]
    enqueue(db_session, sport_format.id, users)

    result = MatchmakingService(db_session).run_once(NOW)

    assert result.lobbies_formed == 1
    lobby = db_session.scalar(select(Lobby))
    assert lobby is not None
    assert lobby.court_preference == "ANY"
    expected_venue, expected_space = (
        (public_venue, public_space) if near_kind == "public" else (private_venue, private_space)
    )
    assert lobby.organization_venue_id == expected_venue.id
    assert lobby.venue_space_id == expected_space.id


@pytest.mark.parametrize(
    ("preference", "near_public"),
    [("PUBLIC_ONLY", False), ("PRIVATE_ONLY", True)],
)
def test_group_never_uses_incompatible_court_even_if_closer(
    db_session: Session,
    preference: str,
    near_public: bool,
) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    near_venue, _near_space = add_court(
        db_session,
        sport_format,
        is_public=near_public,
        price_cents=0 if near_public else 10_000,
        lat=-23.55,
    )
    far_venue, far_space = add_court(
        db_session,
        sport_format,
        is_public=not near_public,
        price_cents=0 if not near_public else 10_000,
        lat=-23.58,
    )
    other_court = "ANY"
    users = [
        add_player(db_session, sport_format.id, court=preference),
        add_player(db_session, sport_format.id, court=other_court),
    ]
    enqueue(db_session, sport_format.id, users)

    result = MatchmakingService(db_session).run_once(NOW)

    assert result.lobbies_formed == 1
    lobby = db_session.scalar(select(Lobby))
    assert lobby is not None
    assert lobby.organization_venue_id == far_venue.id
    assert lobby.venue_space_id == far_space.id
    assert lobby.organization_venue_id != near_venue.id


def test_court_is_ordered_by_distance_to_players_mean(db_session: Session) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    # Média = -23.560. A está perto do primeiro jogador; B está na média.
    near_first, _ = add_court(db_session, sport_format, name="Perto do primeiro", lat=-23.550)
    near_mean, near_mean_space = add_court(db_session, sport_format, name="Na média", lat=-23.560)
    users = [
        add_player(db_session, sport_format.id, lat=-23.550, lng=-46.63, radius_km=10),
        add_player(db_session, sport_format.id, lat=-23.570, lng=-46.63, radius_km=10),
    ]
    enqueue(db_session, sport_format.id, users)

    result = MatchmakingService(db_session).run_once(NOW)

    assert result.lobbies_formed == 1
    lobby = db_session.scalar(select(Lobby))
    assert lobby is not None
    assert lobby.organization_venue_id == near_mean.id
    assert lobby.venue_space_id == near_mean_space.id
    assert lobby.organization_venue_id != near_first.id


def test_falls_back_to_next_court_when_nearest_is_blocked(db_session: Session) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    blocked_venue, blocked_space = add_court(
        db_session, sport_format, name="Bloqueada", lat=-23.550
    )
    free_venue, free_space = add_court(db_session, sport_format, name="Livre", lat=-23.560)
    db_session.add(
        VenueBlackout(
            venue_space_id=blocked_space.id,
            starts_at=SLOT,
            ends_at=SLOT + timedelta(minutes=60),
            reason="manutenção",
        )
    )
    db_session.flush()
    users = [add_player(db_session, sport_format.id) for _ in range(2)]
    enqueue(db_session, sport_format.id, users)

    result = MatchmakingService(db_session).run_once(NOW)

    assert result.lobbies_formed == 1
    lobby = db_session.scalar(select(Lobby))
    assert lobby is not None
    assert lobby.organization_venue_id == free_venue.id
    assert lobby.venue_space_id == free_space.id
    assert lobby.organization_venue_id != blocked_venue.id
    assert lobby.scheduled_start_at.replace(tzinfo=UTC) == SLOT


def test_without_business_hours_falls_back_to_court_agenda(db_session: Session) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    # Sem expediente, vale a agenda da quadra: ela só abre às 19h locais; o
    # primeiro horário comum (18h) não serve, mas 19h locais (22h UTC) forma.
    add_court(
        db_session,
        sport_format,
        start_time=time(19, 0),
        end_time=time(22, 0),
    )
    users = [add_player(db_session, sport_format.id) for _ in range(2)]
    enqueue(db_session, sport_format.id, users)

    result = MatchmakingService(db_session).run_once(NOW)

    assert result.lobbies_formed == 1
    lobby = db_session.scalar(select(Lobby))
    assert lobby is not None
    assert lobby.scheduled_start_at.replace(tzinfo=UTC) == datetime(2026, 11, 3, 22, 0, tzinfo=UTC)


def test_court_closed_on_the_only_possible_day_keeps_queue_waiting(
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    add_court(db_session, sport_format, weekdays=[3])  # quarta; jogadores só terça
    users = [add_player(db_session, sport_format.id) for _ in range(2)]
    entries = enqueue(db_session, sport_format.id, users)

    result = MatchmakingService(db_session).run_once(NOW)

    assert result.lobbies_formed == 0
    assert reload_statuses(db_session, entries) == ["waiting", "waiting"]
    assert db_session.scalar(select(func.count()).select_from(Lobby)) == 0


def add_business_hours(
    session: Session,
    venue_id: uuid.UUID,
    *,
    weekday: int = 2,
    opens_at: time = time(9, 0),
    closes_at: time = time(18, 0),
) -> None:
    session.add(
        VenueBusinessHour(
            organization_venue_id=venue_id,
            weekday=weekday,
            opens_at=opens_at,
            closes_at=closes_at,
        )
    )
    session.flush()


def test_business_hours_closing_early_blocks_court_after_that_limit(
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    # A quadra tem agenda até 23h e os jogadores até 22h, mas o local fecha 17h30.
    venue, _ = add_court(db_session, sport_format, start_time=time(17, 0), end_time=time(23, 0))
    add_business_hours(db_session, venue.id, opens_at=time(9, 0), closes_at=time(17, 30))
    users = [add_player(db_session, sport_format.id) for _ in range(2)]
    entries = enqueue(db_session, sport_format.id, users)

    result = MatchmakingService(db_session).run_once(NOW)

    assert result.lobbies_formed == 0
    assert reload_statuses(db_session, entries) == ["waiting", "waiting"]
    assert db_session.scalar(select(func.count()).select_from(Lobby)) == 0


def test_business_hours_skips_slots_before_venue_opens(db_session: Session) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    venue, _ = add_court(
        db_session,
        sport_format,
        start_time=time(17, 0),
        end_time=time(23, 0),
    )
    # Jogadores podem às 18h, mas o local só abre às 19h (horário de São Paulo).
    add_business_hours(db_session, venue.id, opens_at=time(19, 0), closes_at=time(22, 0))
    users = [add_player(db_session, sport_format.id) for _ in range(2)]
    enqueue(db_session, sport_format.id, users)

    result = MatchmakingService(db_session).run_once(NOW)

    assert result.lobbies_formed == 1
    lobby = db_session.scalar(select(Lobby))
    assert lobby is not None
    assert lobby.scheduled_start_at.replace(tzinfo=UTC) == datetime(2026, 11, 3, 22, 0, tzinfo=UTC)


def test_business_hours_override_court_agenda_window(db_session: Session) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    venue, _ = add_court(
        db_session,
        sport_format,
        start_time=time(20, 0),
        end_time=time(22, 0),
    )
    # Expediente (19h–22h) manda na disponibilidade: aceita 19h locais mesmo
    # a agenda da quadra só começando às 20h (horário do local, não interseção).
    add_business_hours(db_session, venue.id, opens_at=time(19, 0), closes_at=time(22, 0))
    users = [add_player(db_session, sport_format.id) for _ in range(2)]
    enqueue(db_session, sport_format.id, users)

    result = MatchmakingService(db_session).run_once(NOW)

    assert result.lobbies_formed == 1
    lobby = db_session.scalar(select(Lobby))
    assert lobby is not None
    assert lobby.scheduled_start_at.replace(tzinfo=UTC) == datetime(2026, 11, 3, 22, 0, tzinfo=UTC)


def test_business_hours_override_keeps_private_court_price(
    api: TestClient,
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    venue, space = add_court(
        db_session,
        sport_format,
        is_public=False,
        price_cents=12_000,
        start_time=time(9, 0),
        end_time=time(18, 0),
    )
    # Expediente 08h–22h aceita 18h locais (fora da agenda 09h–18h), mas o
    # preço/faixa da quadra particular continua vindo da agenda do espaço.
    add_business_hours(db_session, venue.id, opens_at=time(8, 0), closes_at=time(22, 0))
    users = [add_player(db_session, sport_format.id, court="PRIVATE_ONLY") for _ in range(2)]
    enqueue(db_session, sport_format.id, users)

    assert MatchmakingService(db_session).run_once(NOW).lobbies_formed == 1
    lobby = db_session.scalar(select(Lobby))
    assert lobby is not None
    assert lobby.organization_venue_id == venue.id
    assert lobby.venue_space_id == space.id
    assert lobby.scheduled_start_at.replace(tzinfo=UTC) == datetime(2026, 11, 3, 21, 0, tzinfo=UTC)

    response = api.get(
        "/api/v1/matchmaking/queue",
        headers=bearer(make_token(db_session, users[0])),
    )
    assert response.status_code == 200, response.text
    court = response.json()["matched"][0]["lobby"]["court"]
    assert court["is_public"] is False
    assert court["price_cents"] == 12_000
    assert court["venue_id"] == str(venue.id)
    assert court["space_id"] == str(space.id)


def test_without_compatible_court_queue_continues_and_user_can_leave(
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    # Existe apenas privada; o grupo só aceita pública.
    add_court(db_session, sport_format, is_public=False, price_cents=10_000)
    users = [add_player(db_session, sport_format.id, court="PUBLIC_ONLY") for _ in range(2)]
    entries = enqueue(db_session, sport_format.id, users)

    service = MatchmakingService(db_session)
    result = service.run_once(NOW)

    assert result.lobbies_formed == 0
    assert reload_statuses(db_session, entries) == ["waiting", "waiting"]
    assert service.leave(users[0]) is True
    db_session.refresh(entries[0])
    assert entries[0].status == "cancelled"
    assert entries[0].close_reason == "user_leave"


def test_each_player_radius_limits_the_chosen_court(db_session: Session) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    far_venue, _ = add_court(db_session, sport_format, name="Longe", lat=-23.62)
    users = [add_player(db_session, sport_format.id, radius_km=5) for _ in range(2)]
    entries = enqueue(db_session, sport_format.id, users)

    service = MatchmakingService(db_session)
    assert service.run_once(NOW).lobbies_formed == 0
    assert reload_statuses(db_session, entries) == ["waiting", "waiting"]

    close_venue, close_space = add_court(db_session, sport_format, name="Perto", lat=-23.56)
    assert service.run_once(NOW).lobbies_formed == 1
    lobby = db_session.scalar(select(Lobby))
    assert lobby is not None
    assert lobby.organization_venue_id == close_venue.id
    assert lobby.venue_space_id == close_space.id
    assert lobby.organization_venue_id != far_venue.id


def test_server_max_radius_caps_player_radius_for_court_distance(
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    # Jogadores com raio 20, mas o teto já existente do matchmaking é 5 km.
    add_court(db_session, sport_format, lat=-23.63)
    users = [add_player(db_session, sport_format.id, radius_km=20) for _ in range(2)]
    entries = enqueue(db_session, sport_format.id, users)

    result = MatchmakingService(db_session, max_radius_km=5).run_once(NOW)

    assert result.lobbies_formed == 0
    assert reload_statuses(db_session, entries) == ["waiting", "waiting"]


def test_new_lobby_marks_court_busy_for_the_same_cycle(db_session: Session) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    first_venue, first_space = add_court(db_session, sport_format, name="Primeira")
    users = [
        add_player(
            db_session,
            sport_format.id,
            start_time=time(18, 0),
            end_time=time(19, 0),
        )
        for _ in range(4)
    ]
    entries = enqueue(db_session, sport_format.id, users)
    # Sem janela de dias seguintes: só existe o slot 18h–19h desta terça.
    service = MatchmakingService(db_session, search_days=0)

    first_run = service.run_once(NOW)

    assert first_run.lobbies_formed == 1
    assert reload_statuses(db_session, entries).count("matched") == 2
    assert reload_statuses(db_session, entries).count("waiting") == 2
    lobby = db_session.scalar(select(Lobby))
    assert lobby is not None
    assert lobby.venue_space_id == first_space.id

    second_venue, second_space = add_court(db_session, sport_format, name="Segunda")
    second_run = service.run_once(NOW)

    assert second_run.lobbies_formed == 1
    lobbies = list(db_session.scalars(select(Lobby).order_by(Lobby.created_at)))
    assert len(lobbies) == 2
    assert {item.venue_space_id for item in lobbies} == {first_space.id, second_space.id}
    assert {item.organization_venue_id for item in lobbies} == {first_venue.id, second_venue.id}
    assert (
        db_session.scalar(
            select(func.count())
            .select_from(LobbyParticipant)
            .where(LobbyParticipant.lobby_id == lobby.id)
        )
        == 2
    )


def test_queue_and_match_views_expose_chosen_court(
    api: TestClient,
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    venue, space = add_court(
        db_session,
        sport_format,
        name="Arena Centro",
        space_name="Quadra Azul",
        lat=-23.55,
        lng=-46.63,
        with_photo=True,
    )
    users = [add_player(db_session, sport_format.id) for _ in range(2)]
    enqueue(db_session, sport_format.id, users)
    result = MatchmakingService(db_session).run_once(NOW)
    assert result.lobbies_formed == 1
    match = db_session.scalar(select(Match))
    assert match is not None
    token = make_token(db_session, users[0])

    queue_response = api.get("/api/v1/matchmaking/queue", headers=bearer(token))
    assert queue_response.status_code == 200, queue_response.text
    matched = queue_response.json()["matched"]
    assert len(matched) == 1
    lobby_view = matched[0]["lobby"]
    assert lobby_view["venue_id"] == str(venue.id)
    assert lobby_view["space_id"] == str(space.id)
    court = lobby_view["court"]
    assert court["venue_id"] == str(venue.id)
    assert court["space_id"] == str(space.id)
    assert court["venue_name"] == venue.name
    assert court["space_name"] == "Quadra Azul"
    assert court["is_public"] is True
    assert court["address_line"] == "Rua Teste 100"
    assert (court["city"], court["state"], court["postal_code"]) == (
        "São Paulo",
        "SP",
        "01001000",
    )
    assert court["latitude"] == pytest.approx(-23.55, abs=1e-4)
    assert court["longitude"] == pytest.approx(-46.63, abs=1e-4)
    assert court["timezone"] == "America/Sao_Paulo"
    assert court["price_cents"] == 0
    assert len(court["photos"]) == 1
    assert court["photos"][0]["content_url"] == (
        f"/api/v1/discovery/bookable-venues/{venue.id}/photos/{court['photos'][0]['id']}/content"
    )

    listing = api.get("/api/v1/matches", headers=bearer(token))
    assert listing.status_code == 200, listing.text
    summary = listing.json()["matches"][0]
    assert summary["court"]["venue_id"] == str(venue.id)
    assert summary["court"]["space_id"] == str(space.id)
    detail = api.get(f"/api/v1/matches/{match.id}", headers=bearer(token))
    assert detail.status_code == 200, detail.text
    assert detail.json()["court"] == court


def test_private_court_exposes_window_price_in_api(
    api: TestClient,
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    venue, space = add_court(
        db_session,
        sport_format,
        name="Arena Privada",
        is_public=False,
        price_cents=12_000,
    )
    users = [add_player(db_session, sport_format.id, court="PRIVATE_ONLY") for _ in range(2)]
    enqueue(db_session, sport_format.id, users)
    assert MatchmakingService(db_session).run_once(NOW).lobbies_formed == 1
    token = make_token(db_session, users[0])

    response = api.get("/api/v1/matchmaking/queue", headers=bearer(token))

    assert response.status_code == 200, response.text
    court = response.json()["matched"][0]["lobby"]["court"]
    assert court["is_public"] is False
    assert court["price_cents"] == 12_000
    assert court["venue_id"] == str(venue.id)
    assert court["space_id"] == str(space.id)


def test_public_court_always_exposes_zero_cost(
    api: TestClient,
    db_session: Session,
) -> None:
    _, sport_format = make_format(db_session, team_size=1)
    venue, _space = add_court(db_session, sport_format, name="Praça Pública", is_public=True)
    # Legado/dado inconsistente: pública continua grátis por definição.
    space = db_session.scalar(
        select(VenueSpace).where(VenueSpace.organization_venue_id == venue.id)
    )
    assert space is not None
    space.price_cents = 5_000
    for row in db_session.scalars(
        select(VenueAvailability).where(VenueAvailability.venue_space_id == space.id)
    ):
        row.price_cents = 5_000
    db_session.flush()
    users = [add_player(db_session, sport_format.id, court="PUBLIC_ONLY") for _ in range(2)]
    enqueue(db_session, sport_format.id, users)
    assert MatchmakingService(db_session).run_once(NOW).lobbies_formed == 1
    token = make_token(db_session, users[0])

    response = api.get("/api/v1/matchmaking/queue", headers=bearer(token))

    assert response.status_code == 200, response.text
    court = response.json()["matched"][0]["lobby"]["court"]
    assert court["is_public"] is True
    assert court["price_cents"] == 0
