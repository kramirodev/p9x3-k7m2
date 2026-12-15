"""Missões semanais Q-97: jogo (2 partidas), presença e exploração."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, time, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.bookings.models import Booking, BookingParticipant
from app.modules.bookings.service import BookingService
from app.modules.closed_lobbies.models import ClosedLobby
from app.modules.identity.clock import utcnow
from app.modules.matchmaking.models import Lobby
from app.modules.organizations.models import (
    Organization,
    OrganizationMembership,
    OrganizationVenue,
)
from app.modules.organizations.permissions import Role
from app.modules.profile.models import SportFormat, UserProfile, UserSportProfile
from app.modules.season.models import MissionProgress, XpEvent
from app.modules.season.service import (
    active_season,
    get_progress,
    missions_for,
    record_mission,
    seed_current_season,
    week_start,
)
from app.modules.venues.models import VenueAvailability, VenueSpace
from tests.helpers_results import make_format, make_token, make_user

START = (datetime.now(UTC) + timedelta(days=3)).replace(hour=19, minute=0, second=0, microsecond=0)
END = START + timedelta(minutes=60)


class MissionEnv:
    """Arena/quadra/reservas mínimas para exercitar o gancho de conclusão."""

    def __init__(self, session: Session) -> None:
        self.session = session
        self.owner_id = make_user(session)
        self.org = Organization(name="Arena Missoes")
        session.add(self.org)
        session.flush()
        session.add(
            OrganizationMembership(
                organization_id=self.org.id,
                user_id=self.owner_id,
                role=Role.OWNER.value,
            )
        )
        self.venue = OrganizationVenue(
            organization_id=self.org.id, name="Arena Missoes Centro", timezone="UTC"
        )
        session.add(self.venue)
        session.flush()
        self._spaces = 0

    def space(self) -> VenueSpace:
        self._spaces += 1
        space = VenueSpace(organization_venue_id=self.venue.id, name=f"Quadra {self._spaces}")
        self.session.add(space)
        self.session.flush()
        self.session.add(
            VenueAvailability(
                venue_space_id=space.id,
                weekday=START.isoweekday(),
                start_time=time(17, 0),
                end_time=time(23, 0),
                price_cents=12_000,
                slot_minutes=60,
            )
        )
        self.session.flush()
        return space

    def booking(
        self,
        player_id: uuid.UUID,
        *,
        space: VenueSpace | None = None,
        sport_slug: str = "futebol",
        mode: str = "casual",
        closed_lobby: bool = False,
        status: str = "CONFIRMED",
    ) -> Booking:
        space = space or self.space()
        _, format_ = make_format(self.session, sport_slug=sport_slug, team_size=3)
        lobby_id: uuid.UUID | None = None
        closed_lobby_id: uuid.UUID | None = None
        if closed_lobby:
            closed = ClosedLobby(
                owner_id=self.owner_id,
                format_id=format_.id,
                format_version=1,
                court_type="PRIVATE",
                level="intermediate",
                scheduled_start_at=START,
                scheduled_end_at=END,
                duration_minutes=60,
                min_players=2,
                max_players=10,
            )
            self.session.add(closed)
            self.session.flush()
            closed_lobby_id = closed.id
        else:
            lobby = Lobby(
                format_id=format_.id,
                format_version=1,
                origin="manual",
                mode=mode,
                status="scheduled",
                court_preference="PRIVATE_ONLY",
                scheduled_start_at=START,
                scheduled_end_at=END,
                duration_minutes=60,
                center_lat=-22.9,
                center_lng=-43.2,
                radius_km=10,
                algorithm_version="manual_v1",
            )
            self.session.add(lobby)
            self.session.flush()
            lobby_id = lobby.id
        booking = Booking(
            lobby_id=lobby_id,
            closed_lobby_id=closed_lobby_id,
            organization_id=self.org.id,
            organization_venue_id=self.venue.id,
            venue_space_id=space.id,
            created_by=self.owner_id,
            status=status,
            starts_at=START,
            ends_at=END,
            price_cents=12_000,
            seats=1,
            policy_version="v1",
            cancellation_policy="full_refund_until_confirmed",
            payment_version=1,
        )
        self.session.add(booking)
        self.session.flush()
        self.session.add(
            BookingParticipant(
                booking_id=booking.id,
                user_id=player_id,
                seat=1,
                contribution_cents=12_000,
                space_charge_cents=12_000,
                fee_charge_cents=0,
                funding_source="pix",
                payment_status="PAID",
                confirmed_at=START,
                presence_status="PRESENT",
            )
        )
        self.session.flush()
        return booking

    def add_profile(
        self,
        user_id: uuid.UUID,
        *formats: SportFormat,
        main: SportFormat | None = None,
    ) -> None:
        for format_ in formats:
            self.session.add(
                UserSportProfile(
                    user_id=user_id,
                    format_id=format_.id,
                    level="intermediate",
                    court_preference="ANY",
                )
            )
        row = self.session.get(UserProfile, user_id)
        if row is None:
            row = UserProfile(user_id=user_id)
            self.session.add(row)
        row.main_format_id = main.id if main is not None else None
        self.session.flush()


def complete(env: MissionEnv, booking: Booking) -> None:
    BookingService(env.session).complete(env.owner_id, booking.id)
    env.session.flush()


def missions_map(
    session: Session, player_id: uuid.UUID, season_id: uuid.UUID
) -> dict[str, MissionProgress]:
    return {
        row.mission_code: row
        for row in session.scalars(
            select(MissionProgress).where(
                MissionProgress.user_id == player_id,
                MissionProgress.season_id == season_id,
            )
        ).all()
    }


def mission_events(session: Session, player_id: uuid.UUID, code: str) -> list[XpEvent]:
    rows = session.scalars(
        select(XpEvent).where(
            XpEvent.user_id == player_id,
            XpEvent.source == "mission",
        )
    ).all()
    return [row for row in rows if f":{code}:{player_id}" in row.idempotency_key]


def test_two_matches_complete_play_two_once(db_session: Session) -> None:
    env = MissionEnv(db_session)
    player = make_user(db_session)
    season = active_season(db_session, utcnow())
    space = env.space()

    first = env.booking(player, space=space)
    complete(env, first)
    progress = get_progress(db_session, player, season)
    assert progress is not None
    # 1ª partida: XP de partida + exploração (quadra nova) + quadra nova.
    assert progress.xp_total == 100 + 40 + 50
    missions = missions_map(db_session, player, season.id)
    assert missions["play_two"].progress == 1
    assert missions["play_two"].completed_at is None
    assert missions["explore"].completed_at is not None

    second = env.booking(player, space=space)
    complete(env, second)
    progress = get_progress(db_session, player, season)
    assert progress is not None
    assert progress.xp_total == 100 + 40 + 50 + 100 + 40
    missions = missions_map(db_session, player, season.id)
    assert missions["play_two"].progress == 2
    assert missions["play_two"].completed_at is not None
    assert len(mission_events(db_session, player, "play_two")) == 1

    # Retry da conclusão e chamada extra da missão não duplicam XP.
    complete(env, second)
    record_mission(
        db_session,
        user_id=player,
        season=season,
        week=week_start(utcnow()),
        code="play_two",
        now=utcnow(),
    )
    again = get_progress(db_session, player, season)
    assert again is not None and again.xp_total == progress.xp_total
    assert missions_map(db_session, player, season.id)["play_two"].progress == 2
    assert len(mission_events(db_session, player, "play_two")) == 1


def test_explore_completes_with_casual_other_sport_using_fallback_main(
    db_session: Session,
) -> None:
    env = MissionEnv(db_session)
    player = make_user(db_session)
    season = active_season(db_session, utcnow())
    space = env.space()
    # Visita anterior (sem passar pelo gancho) para isolar a quadra nova.
    env.booking(player, space=space, status="COMPLETED")
    _, futebol = make_format(db_session, sport_slug="futebol", team_size=3)
    # Sem main_format_id explícito: resolve_main_format_id usa o primeiro
    # formato ativo do perfil (futebol).
    env.add_profile(player, futebol)

    booking = env.booking(player, space=space, sport_slug="basquete")
    complete(env, booking)

    progress = get_progress(db_session, player, season)
    assert progress is not None
    assert progress.xp_total == 100 + 40
    missions = missions_map(db_session, player, season.id)
    assert missions["explore"].progress == 1
    assert missions["explore"].completed_at is not None
    assert "new_venue" not in missions


def test_explore_does_not_complete_same_sport_casual(db_session: Session) -> None:
    env = MissionEnv(db_session)
    player = make_user(db_session)
    season = active_season(db_session, utcnow())
    space = env.space()
    env.booking(player, space=space, status="COMPLETED")
    _, futebol = make_format(db_session, sport_slug="futebol", team_size=3)
    env.add_profile(player, futebol, main=futebol)

    booking = env.booking(player, space=space, sport_slug="futebol")
    complete(env, booking)

    progress = get_progress(db_session, player, season)
    assert progress is not None and progress.xp_total == 100
    missions = missions_map(db_session, player, season.id)
    assert "explore" not in missions


def test_explore_does_not_complete_ranked_other_sport(db_session: Session) -> None:
    env = MissionEnv(db_session)
    player = make_user(db_session)
    season = active_season(db_session, utcnow())
    space = env.space()
    env.booking(player, space=space, status="COMPLETED")
    _, futebol = make_format(db_session, sport_slug="futebol", team_size=3)
    env.add_profile(player, futebol, main=futebol)

    booking = env.booking(player, space=space, sport_slug="basquete", mode="ranked")
    complete(env, booking)

    progress = get_progress(db_session, player, season)
    assert progress is not None and progress.xp_total == 100
    assert "explore" not in missions_map(db_session, player, season.id)


def test_explore_does_not_complete_without_main_sport(db_session: Session) -> None:
    env = MissionEnv(db_session)
    player = make_user(db_session)
    season = active_season(db_session, utcnow())
    space = env.space()
    env.booking(player, space=space, status="COMPLETED")

    booking = env.booking(player, space=space, sport_slug="basquete")
    complete(env, booking)

    progress = get_progress(db_session, player, season)
    assert progress is not None and progress.xp_total == 100
    assert "explore" not in missions_map(db_session, player, season.id)


def test_explore_completes_for_closed_lobby_other_sport(db_session: Session) -> None:
    env = MissionEnv(db_session)
    player = make_user(db_session)
    season = active_season(db_session, utcnow())
    space = env.space()
    env.booking(player, space=space, status="COMPLETED")
    _, futebol = make_format(db_session, sport_slug="futebol", team_size=3)
    env.add_profile(player, futebol, main=futebol)

    booking = env.booking(player, space=space, sport_slug="basquete", closed_lobby=True)
    complete(env, booking)

    progress = get_progress(db_session, player, season)
    assert progress is not None and progress.xp_total == 100 + 40
    missions = missions_map(db_session, player, season.id)
    assert missions["explore"].completed_at is not None


def test_explore_counts_once_when_both_conditions_match(db_session: Session) -> None:
    env = MissionEnv(db_session)
    player = make_user(db_session)
    season = active_season(db_session, utcnow())
    _, futebol = make_format(db_session, sport_slug="futebol", team_size=3)
    env.add_profile(player, futebol, main=futebol)

    # Quadra nova E esporte diferente do principal na mesma partida.
    booking = env.booking(player, sport_slug="basquete")
    complete(env, booking)

    progress = get_progress(db_session, player, season)
    assert progress is not None
    # XP de partida (100) + quadra nova (50) + UMA missão explore (40).
    assert progress.xp_total == 100 + 50 + 40
    missions = missions_map(db_session, player, season.id)
    assert missions["explore"].progress == 1
    assert len(mission_events(db_session, player, "explore")) == 1
    venue_events = db_session.scalars(
        select(XpEvent).where(
            XpEvent.user_id == player,
            XpEvent.source == "new_venue",
        )
    ).all()
    assert [row.amount for row in venue_events] == [50]


def test_new_venue_xp_and_two_spaces_stay_intact(db_session: Session) -> None:
    env = MissionEnv(db_session)
    player = make_user(db_session)
    season = active_season(db_session, utcnow())
    _, futebol = make_format(db_session, sport_slug="futebol", team_size=3)
    env.add_profile(player, futebol, main=futebol)

    first_space = env.space()
    second_space = env.space()
    complete(env, env.booking(player, space=first_space, sport_slug="futebol"))
    complete(env, env.booking(player, space=second_space, sport_slug="futebol"))

    progress = get_progress(db_session, player, season)
    assert progress is not None
    # 2 partidas (200) + 2 quadras novas (100) + explore (40) + play_two (40).
    assert progress.xp_total == 200 + 100 + 40 + 40
    venue_events = db_session.scalars(
        select(XpEvent).where(XpEvent.user_id == player, XpEvent.source == "new_venue")
    ).all()
    assert sorted(row.amount for row in venue_events) == [50, 50]
    assert len(mission_events(db_session, player, "explore")) == 1
    assert len(mission_events(db_session, player, "play_two")) == 1


def test_weekly_reset_starts_new_rows_and_recredits(db_session: Session) -> None:
    env = MissionEnv(db_session)
    player = make_user(db_session)
    season = active_season(db_session, utcnow())
    space = env.space()
    complete(env, env.booking(player, space=space))
    complete(env, env.booking(player, space=space))

    current_week = week_start(utcnow())
    assert missions_for(db_session, user_id=player, season=season, week=current_week)
    next_week = current_week + timedelta(days=7)
    assert missions_for(db_session, user_id=player, season=season, week=next_week) == []

    # Mesma missão em semana nova nasce com progresso próprio e credita de novo.
    record_mission(
        db_session,
        user_id=player,
        season=season,
        week=next_week,
        code="play_two",
        now=utcnow(),
    )
    next_rows = {
        row.mission_code: row
        for row in missions_for(db_session, user_id=player, season=season, week=next_week)
    }
    assert next_rows["play_two"].progress == 1
    assert next_rows["play_two"].completed_at is None

    record_mission(
        db_session,
        user_id=player,
        season=season,
        week=next_week,
        code="play_two",
        now=utcnow(),
    )
    next_rows = {
        row.mission_code: row
        for row in missions_for(db_session, user_id=player, season=season, week=next_week)
    }
    assert next_rows["play_two"].progress == 2
    assert next_rows["play_two"].completed_at is not None
    progress = get_progress(db_session, player, season)
    assert progress is not None
    assert progress.xp_total == 100 + 40 + 50 + 100 + 40 + 40
    # A semana anterior permanece concluída e intacta.
    old_rows = {
        row.mission_code: row
        for row in missions_for(db_session, user_id=player, season=season, week=current_week)
    }
    assert old_rows["play_two"].progress == 2
    assert old_rows["play_two"].completed_at is not None


def test_legacy_mission_codes_are_ignored(client: TestClient, db_session: Session) -> None:
    from app.infrastructure.database.dependency import get_session

    def override_session():
        yield db_session

    client.app.dependency_overrides[get_session] = override_session
    player = make_user(db_session)
    season = seed_current_season(db_session)
    week = week_start(utcnow())
    db_session.add_all(
        [
            MissionProgress(
                user_id=player,
                season_id=season.id,
                week_start=week,
                mission_code="play_one",
                progress=1,
                completed_at=utcnow(),
            ),
            MissionProgress(
                user_id=player,
                season_id=season.id,
                week_start=week,
                mission_code="new_venue",
                progress=1,
                completed_at=utcnow(),
            ),
        ]
    )
    db_session.flush()
    assert (
        record_mission(
            db_session,
            user_id=player,
            season=season,
            week=week,
            code="play_one",
            now=utcnow(),
        )
        is None
    )
    assert (
        record_mission(
            db_session,
            user_id=player,
            season=season,
            week=week,
            code="new_venue",
            now=utcnow(),
        )
        is None
    )
    token = make_token(db_session, player)

    response = client.get(
        "/api/v1/me/progress/missions",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200, response.text
    missions = response.json()["missions"]
    assert [item["code"] for item in missions] == [
        "play_two",
        "on_time_checkin",
        "explore",
    ]
    assert all(item["progress"] == 0 for item in missions)
    assert all(item["completed"] is False for item in missions)
    assert all(item["xp_reward"] == 40 for item in missions)
    assert [item["target"] for item in missions] == [2, 1, 1]
