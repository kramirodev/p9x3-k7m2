"""Presença única por localização (ADR 0039, Q-163).

A confirmação no local (GPS/geofence ou recepção da quadra) é o único
registro de presença: vale para a reserva e para a partida vinculada. A
ausência no fechamento em T-30m vira ``NO_SHOW``/``no_show`` nos dois lados,
sem dois check-ins independentes.
"""

from __future__ import annotations

import math
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.modules.bookings.models import Booking, BookingParticipant
from app.modules.bookings.service import BookingService
from app.modules.bookings.substitutions import (
    BookingSubstitutionService,
    ParticipantNotFound,
)
from app.modules.closed_lobbies.models import ClosedLobby
from app.modules.identity.audit import record_audit
from app.modules.identity.clock import ensure_utc, utcnow
from app.modules.matches.models import Match, MatchParticipant
from app.modules.matchmaking.models import Lobby
from app.modules.organizations.models import OrganizationVenue
from app.modules.organizations.permissions import Capability
from app.modules.organizations.service import (
    Forbidden,
    OrganizationNotFound,
    OrganizationService,
)
from app.modules.profile.models import Venue
from app.modules.ratings.models import TrustEvent
from app.modules.ratings.trust import TrustService
from app.modules.season.service import (
    SeasonNotFound,
    active_season,
    record_mission,
    week_start,
)

PRESENCE_METHODS = frozenset({"GPS", "VENUE"})


class PresenceError(Exception):
    """Erro base de presença."""


class PresenceWindowError(PresenceError):
    """Fora da janela de pré-check-in ou presença."""


class PresenceClosed(PresenceError):
    """Presença já foi fechada para a reserva."""


class PresenceForbidden(PresenceError):
    """Ator sem permissão para confirmar a presença."""


class PresenceInvalid(PresenceError):
    """Método ou coordenadas inválidas."""


def _aware(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Distância aproximada em metros entre dois pontos."""

    radius = 6_371_000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * radius * math.asin(math.sqrt(a))


def linked_booking_for_match(session: Session, match: Match) -> Booking | None:
    """Reserva vinculada à partida (lobby fechado ou lobby de matchmaking)."""

    if match.closed_lobby_id is not None:
        closed = session.get(ClosedLobby, match.closed_lobby_id)
        if closed is None or closed.booking_id is None:
            return None
        return session.get(Booking, closed.booking_id)
    if match.lobby_id is not None:
        return session.scalar(select(Booking).where(Booking.lobby_id == match.lobby_id))
    return None


def linked_match_for_booking(session: Session, booking: Booking) -> Match | None:
    """Partida vinculada à reserva, quando existir."""

    if booking.closed_lobby_id is not None:
        return session.scalar(select(Match).where(Match.closed_lobby_id == booking.closed_lobby_id))
    if booking.lobby_id is not None:
        return session.scalar(select(Match).where(Match.lobby_id == booking.lobby_id))
    return None


def booking_participant_for_user(
    session: Session, booking_id: uuid.UUID, user_id: uuid.UUID
) -> BookingParticipant | None:
    """Participante da reserva, preferindo a vaga ativa quando houver histórico."""

    return session.scalar(
        select(BookingParticipant)
        .where(
            BookingParticipant.booking_id == booking_id,
            BookingParticipant.user_id == user_id,
        )
        .order_by(BookingParticipant.active.desc(), BookingParticipant.seat)
        .limit(1)
    )


def organization_venue_coordinates(
    session: Session, organization_venue_id: uuid.UUID | None
) -> tuple[float, float] | None:
    """Coordenadas da quadra comercial ou do local de catálogo vinculado."""

    if organization_venue_id is None:
        return None
    venue = session.get(OrganizationVenue, organization_venue_id)
    if venue is None:
        return None
    if venue.latitude is not None and venue.longitude is not None:
        return venue.latitude, venue.longitude
    if venue.venue_id is None:
        return None
    catalog = session.get(Venue, venue.venue_id)
    if catalog is None or catalog.lat is None or catalog.lng is None:
        return None
    return catalog.lat, catalog.lng


def match_organization_venue_id(session: Session, match: Match) -> uuid.UUID | None:
    """Quadra comercial da partida, pela origem (lobby fechado ou matchmaking)."""

    if match.closed_lobby_id is not None:
        closed = session.get(ClosedLobby, match.closed_lobby_id)
        return closed.venue_id if closed is not None else None
    if match.lobby_id is not None:
        lobby = session.get(Lobby, match.lobby_id)
        return lobby.organization_venue_id if lobby is not None else None
    return None


def match_organization_venue(session: Session, match: Match) -> OrganizationVenue | None:
    venue_id = match_organization_venue_id(session, match)
    if venue_id is None:
        return None
    return session.get(OrganizationVenue, venue_id)


def match_venue_coordinates(session: Session, match: Match) -> tuple[float, float] | None:
    return organization_venue_coordinates(session, match_organization_venue_id(session, match))


def gps_presence_status(
    session: Session,
    venue: tuple[float, float] | None,
    latitude: float,
    longitude: float,
    accuracy_m: int | None,
) -> tuple[str, int | None]:
    """Resultado do GPS no servidor: PRESENT ou UNVERIFIED, com distância."""

    if venue is None:
        return "UNVERIFIED", None
    distance = int(round(haversine_m(latitude, longitude, venue[0], venue[1])))
    settings = get_settings()
    if accuracy_m is None or accuracy_m > settings.presence_max_accuracy_m:
        return "UNVERIFIED", distance
    if distance <= settings.presence_radius_m:
        return "PRESENT", distance
    return "UNVERIFIED", distance


def require_org_manager(
    session: Session, actor_user_id: uuid.UUID, organization_id: uuid.UUID
) -> None:
    """Fallback da recepção: exige gestão de reservas da organização da quadra."""

    try:
        OrganizationService(session).require_capability(
            actor_user_id,
            organization_id,
            Capability.BOOKINGS_MANAGE,
        )
    except (OrganizationNotFound, Forbidden) as exc:
        raise PresenceForbidden from exc


def record_on_time_presence(session: Session, user_id: uuid.UUID, moment: datetime) -> None:
    """Missão semanal de pontualidade (ADR 0043 §4). Silenciosa sem temporada."""

    try:
        season = active_season(session, moment)
    except SeasonNotFound:
        return
    record_mission(
        session,
        user_id=user_id,
        season=season,
        week=week_start(moment),
        code="on_time_checkin",
        now=moment,
    )


def _match_participant(
    session: Session, match_id: uuid.UUID, user_id: uuid.UUID
) -> MatchParticipant | None:
    return session.scalar(
        select(MatchParticipant).where(
            MatchParticipant.match_id == match_id,
            MatchParticipant.user_id == user_id,
        )
    )


def sync_match_present(
    session: Session, match: Match, user_id: uuid.UUID, moment: datetime
) -> MatchParticipant | None:
    """Espelha a presença confirmada no local no participante da partida."""

    participant = _match_participant(session, match.id, user_id)
    if participant is None:
        return None
    if participant.status in ("declined", "no_show"):
        return participant
    if match.state == "READY" and participant.status in ("invited", "confirmed"):
        participant.status = "checked_in"
        participant.checked_in_at = ensure_utc(moment)
        participant.updated_at = utcnow()
        session.flush()
    return participant


def sync_match_no_show(
    session: Session, match: Match, user_id: uuid.UUID, moment: datetime
) -> MatchParticipant | None:
    """Espelha a ausência fechada na reserva no participante da partida."""

    participant = _match_participant(session, match.id, user_id)
    if participant is None:
        return None
    if participant.status == "declined":
        return participant
    if participant.status != "no_show":
        participant.status = "no_show"
        participant.checked_in_at = None
        participant.updated_at = utcnow()
        session.flush()
    return participant


def mark_booking_participant_no_show(
    session: Session,
    booking: Booking,
    user_id: uuid.UUID,
    moment: datetime,
    *,
    reason: str = "auto_no_show",
    auto_call: bool = False,
) -> bool:
    """Fecha a ausência da reserva uma única vez, com Trust e vaga paga."""

    participant = session.scalar(
        select(BookingParticipant).where(
            BookingParticipant.booking_id == booking.id,
            BookingParticipant.user_id == user_id,
            BookingParticipant.active.is_(True),
        )
    )
    if participant is None or participant.presence_status == "PRESENT":
        return False
    current = _aware(moment)
    participant.presence_status = "NO_SHOW"
    participant.presence_confirmed_at = current
    if booking.status == "CONFIRMED":
        BookingSubstitutionService(session).mark_no_show(
            None,
            booking.id,
            user_id,
            reason=reason,
            auto_call=auto_call,
            now=current,
        )
    session.flush()
    return True


def mark_match_participant_absent(
    session: Session,
    match: Match,
    user_id: uuid.UUID,
    moment: datetime,
    *,
    reason: str = "auto_no_show",
    auto_call: bool = False,
) -> bool:
    """Marca ausência na partida seguindo a reserva quando ela existe.

    Com reserva vinculada, o registro canônico é o da reserva: ausência abre a
    vaga paga e aplica Trust uma vez (o mesmo vale para partida sem reserva,
    onde o próprio participante da partida é o registro canônico). Se a reserva
    já diz PRESENT, a presença prevalece e a partida é sincronizada como
    presente.
    """

    participant = _match_participant(session, match.id, user_id)
    if participant is None:
        return False
    if participant.status in ("declined", "no_show"):
        return False
    booking = linked_booking_for_match(session, match)
    if booking is not None:
        presence = booking_participant_for_user(session, booking.id, user_id)
        if presence is not None:
            if presence.presence_status == "PRESENT":
                sync_match_present(session, match, user_id, moment)
                return False
            mark_booking_participant_no_show(
                session,
                booking,
                user_id,
                moment,
                reason=reason,
                auto_call=auto_call,
            )
    else:
        existing = session.scalar(
            select(TrustEvent.id)
            .where(
                TrustEvent.user_id == user_id,
                TrustEvent.event_type == "no_show",
                TrustEvent.match_id == match.id,
            )
            .limit(1)
        )
        if existing is None:
            TrustService(session).apply_event(
                user_id,
                "no_show",
                match_id=match.id,
                details={"match_id": str(match.id)},
                now=moment,
            )
    participant.status = "no_show"
    participant.checked_in_at = None
    participant.updated_at = utcnow()
    session.flush()
    return True


class BookingPresenceService:
    """Pré-check-in, confirmação no local e fechamento automático."""

    def __init__(self, session: Session) -> None:
        self.session = session
        self.bookings = BookingService(session)

    def pre_check_in(
        self,
        actor_user_id: uuid.UUID,
        booking_id: uuid.UUID,
        *,
        now: datetime | None = None,
    ) -> BookingParticipant:
        bundle = self.bookings.get(actor_user_id, booking_id)
        booking = bundle.booking
        if booking.status != "CONFIRMED":
            raise PresenceInvalid("booking_not_confirmed")
        current = _aware(now or utcnow())
        self._ensure_window(booking, current)
        participant = self._active_participant(booking.id, actor_user_id)
        if participant is None:
            raise PresenceForbidden
        participant.pre_checked_in_at = current
        self.session.flush()
        return participant

    def confirm(
        self,
        actor_user_id: uuid.UUID,
        booking_id: uuid.UUID,
        target_user_id: uuid.UUID,
        *,
        method: str,
        latitude: float | None = None,
        longitude: float | None = None,
        accuracy_m: int | None = None,
        now: datetime | None = None,
    ) -> BookingParticipant:
        if method not in PRESENCE_METHODS:
            raise PresenceInvalid("invalid_method")
        bundle = self.bookings.get(actor_user_id, booking_id)
        booking = bundle.booking
        if booking.status != "CONFIRMED":
            raise PresenceInvalid("booking_not_confirmed")
        if booking.presence_closed_at is not None:
            raise PresenceClosed
        current = _aware(now or utcnow())
        self._ensure_window(booking, current)
        participant = self._active_participant(booking.id, target_user_id)
        if participant is None:
            raise ParticipantNotFound

        distance: int | None = None
        accuracy: int | None = accuracy_m
        if method == "GPS":
            if target_user_id != actor_user_id:
                raise PresenceForbidden
            if latitude is None or longitude is None or accuracy_m is None:
                raise PresenceInvalid("coordinates_required")
            status, distance = gps_presence_status(
                self.session,
                self._venue_coordinates(booking),
                latitude,
                longitude,
                accuracy_m,
            )
        else:
            self._require_org_manager(actor_user_id, booking)
            status = "PRESENT"

        if participant.presence_status == "PRESENT":
            self._sync_present(booking, target_user_id, current)
            return participant

        participant.presence_status = status
        participant.presence_method = method
        participant.presence_confirmed_at = current
        participant.presence_distance_m = distance
        participant.presence_accuracy_m = accuracy
        record_audit(
            self.session,
            actor_user_id=actor_user_id,
            action="booking.presence_confirmed",
            resource_type="booking",
            resource_id=booking.id,
            organization_id=booking.organization_id,
            details={
                "user_id": str(target_user_id),
                "method": method,
                "status": status,
                "distance_m": distance,
                "accuracy_m": accuracy,
            },
        )
        self.session.flush()
        if status == "PRESENT":
            self._sync_present(booking, target_user_id, current)
        return participant

    def _sync_present(self, booking: Booking, user_id: uuid.UUID, moment: datetime) -> None:
        match = linked_match_for_booking(self.session, booking)
        if match is not None:
            sync_match_present(self.session, match, user_id, moment)
        record_on_time_presence(self.session, user_id, moment)

    def list_presence(
        self, actor_user_id: uuid.UUID, booking_id: uuid.UUID
    ) -> list[BookingParticipant]:
        self.bookings.get(actor_user_id, booking_id)
        return list(
            self.session.scalars(
                select(BookingParticipant)
                .where(BookingParticipant.booking_id == booking_id)
                .order_by(BookingParticipant.seat)
            ).all()
        )

    def close_due(self, *, now: datetime | None = None) -> int:
        """Fecha a presença de reservas que chegaram ao cutoff de T-30m."""

        current = _aware(now or utcnow())
        settings = get_settings()
        limit = current + timedelta(minutes=settings.presence_close_lead_minutes)
        bookings = list(
            self.session.scalars(
                select(Booking)
                .where(
                    Booking.status == "CONFIRMED",
                    Booking.presence_closed_at.is_(None),
                    Booking.starts_at <= limit,
                )
                .order_by(Booking.starts_at)
                .with_for_update(skip_locked=True)
            ).all()
        )
        substitutions = BookingSubstitutionService(self.session)
        no_shows = 0
        for booking in bookings:
            booking.presence_closed_at = current
            match = linked_match_for_booking(self.session, booking)
            participants = list(
                self.session.scalars(
                    select(BookingParticipant).where(
                        BookingParticipant.booking_id == booking.id,
                        BookingParticipant.active.is_(True),
                    )
                ).all()
            )
            for participant in participants:
                if participant.presence_status == "PRESENT":
                    if match is not None:
                        sync_match_present(self.session, match, participant.user_id, current)
                    continue
                if mark_booking_participant_no_show(
                    self.session,
                    booking,
                    participant.user_id,
                    current,
                    reason="auto_no_show",
                    auto_call=False,
                ):
                    no_shows += 1
                if match is not None:
                    sync_match_no_show(self.session, match, participant.user_id, current)
            substitutions.maybe_call_for_parity(booking, current)
            present = sum(1 for item in participants if item.presence_status == "PRESENT")
            if present >= 2:
                per_team = present // 2
                booking.players_per_team = per_team
                if present % 2 == 0:
                    booking.formation_note = f"{per_team}x{per_team}"
                else:
                    booking.formation_note = f"{per_team}x{per_team} + 1 rodízio (recomendado)"
            else:
                booking.players_per_team = None
                booking.formation_note = "Sem dois times"
        self.session.flush()
        return no_shows

    def _ensure_window(self, booking: Booking, current: datetime) -> None:
        settings = get_settings()
        starts_at = _aware(booking.starts_at)
        opens_at = starts_at - timedelta(minutes=settings.presence_open_lead_minutes)
        closes_at = starts_at - timedelta(minutes=settings.presence_close_lead_minutes)
        if current < opens_at or current > closes_at:
            raise PresenceWindowError

    def _active_participant(
        self, booking_id: uuid.UUID, user_id: uuid.UUID
    ) -> BookingParticipant | None:
        return self.session.scalar(
            select(BookingParticipant).where(
                BookingParticipant.booking_id == booking_id,
                BookingParticipant.user_id == user_id,
                BookingParticipant.active.is_(True),
            )
        )

    def _venue_coordinates(self, booking: Booking) -> tuple[float, float] | None:
        return organization_venue_coordinates(self.session, booking.organization_venue_id)

    def _require_org_manager(self, actor_user_id: uuid.UUID, booking: Booking) -> None:
        require_org_manager(self.session, actor_user_id, booking.organization_id)


__all__ = [
    "BookingPresenceService",
    "PresenceClosed",
    "PresenceError",
    "PresenceForbidden",
    "PresenceInvalid",
    "PresenceWindowError",
    "booking_participant_for_user",
    "gps_presence_status",
    "haversine_m",
    "linked_booking_for_match",
    "linked_match_for_booking",
    "mark_booking_participant_no_show",
    "mark_match_participant_absent",
    "match_organization_venue",
    "match_organization_venue_id",
    "match_venue_coordinates",
    "organization_venue_coordinates",
    "record_on_time_presence",
    "require_org_manager",
    "sync_match_no_show",
    "sync_match_present",
]
