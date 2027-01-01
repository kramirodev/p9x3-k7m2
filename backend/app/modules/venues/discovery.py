"""Vitrine de quadras comerciais reserváveis (Fase 13C).

A leitura é deliberadamente separada do painel de gestão: expõe apenas dados
operacionais públicos para o aplicativo, nunca payout, financeiro ou auditoria.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.modules.bookings.models import (
    Booking,
    BookingHold,
)
from app.modules.bookings.service import SPACE_BLOCKING_STATUSES
from app.modules.identity.clock import ensure_utc, utcnow
from app.modules.organizations.models import Organization, OrganizationVenue
from app.modules.pricing.models import PricingBand, PricingBandTicket
from app.modules.pricing.service import PricingBandError, tickets_for
from app.modules.profile.models import Sport, SportFormat, UserRegion, Venue
from app.modules.venue_trust.aggregation import is_discoverable
from app.modules.venue_trust.service import VenueTrustService
from app.modules.venues.business_hours import (
    OpenStatus,
    effective_weekly_hours,
    open_status_for_week,
    select_availability_price_row,
)
from app.modules.venues.models import (
    VenueAvailability,
    VenueBlackout,
    VenueBusinessHour,
    VenueLocalSport,
    VenuePhoto,
    VenueSpace,
    VenueSport,
)
from app.modules.venues.storage import PhotoNotFound as StoredPhotoNotFound
from app.modules.venues.storage import PhotoStorage, PhotoStorageError

MAX_PAGE_SIZE = 50
LOOKAHEAD_DAYS = 7
MAX_SLOTS_PER_SPACE = 5
DEFAULT_AVAILABILITY_DAYS = 7
MAX_AVAILABILITY_DAYS = 31


class DiscoveryError(Exception):
    """Erro base da vitrine reservável."""


class DiscoveryNotFound(DiscoveryError):
    """Estabelecimento, quadra ou foto não encontrados."""


class DiscoveryInvalid(DiscoveryError):
    """Parâmetros inválidos de paginação, cidade ou filtros da vitrine."""


@dataclass(frozen=True)
class BandOption:
    id: uuid.UUID
    code: str
    label: str
    max_price_cents: int


@dataclass(frozen=True)
class FormatOption:
    id: uuid.UUID
    slug: str
    name: str
    team_size: int
    total_participants: int
    tickets_by_band: dict[str, int] = field(default_factory=dict)


@dataclass(frozen=True)
class SportOption:
    id: uuid.UUID
    slug: str
    name: str
    formats: tuple[FormatOption, ...]


@dataclass(frozen=True)
class AvailabilityOption:
    weekday: int
    start_time: time
    end_time: time
    price_cents: int
    slot_minutes: int
    band: BandOption | None


@dataclass(frozen=True)
class SlotOption:
    starts_at: datetime
    ends_at: datetime
    price_cents: int
    band_code: str | None


@dataclass(frozen=True)
class HourOption:
    weekday: int
    start_time: time
    end_time: time


@dataclass(frozen=True)
class DayWindowOption:
    start: time
    end: time


@dataclass(frozen=True)
class DaySlotOption:
    starts_at: datetime
    ends_at: datetime
    price_cents: int
    band_code: str | None
    available: bool


@dataclass(frozen=True)
class AvailabilityDayOption:
    date: date
    windows: tuple[DayWindowOption, ...]
    slots: tuple[DaySlotOption, ...]


@dataclass(frozen=True)
class SpaceAvailabilityOption:
    space_id: uuid.UUID
    name: str
    days: tuple[AvailabilityDayOption, ...]


@dataclass(frozen=True)
class VenueAvailabilityCalendar:
    venue_id: uuid.UUID
    timezone: str
    date_from: date
    date_to: date
    spaces: tuple[SpaceAvailabilityOption, ...]


@dataclass(frozen=True)
class _SlotCandidate:
    starts_at: datetime
    ends_at: datetime
    price_cents: int
    band_code: str | None
    available: bool


@dataclass(frozen=True)
class PhotoOption:
    id: uuid.UUID
    caption: str | None
    content_type: str


@dataclass(frozen=True)
class SpaceOption:
    id: uuid.UUID
    name: str
    description: str | None
    is_covered: bool
    sports: tuple[SportOption, ...]
    availability: tuple[AvailabilityOption, ...]
    next_slots: tuple[SlotOption, ...]


@dataclass(frozen=True)
class VenueFormatOption:
    """Formato que o estabelecimento aceita, para o filtro honesto do app.

    ``format_id`` é o mesmo valor aceito em ``GET /discovery/bookable-venues``;
    ``sport_id`` permite filtrar pela modalidade sem inferir pelo nome.
    """

    sport_id: uuid.UUID
    sport_name: str
    format_id: uuid.UUID
    name: str


@dataclass(frozen=True)
class VenueCard:
    id: uuid.UUID
    organization_id: uuid.UUID
    name: str
    city: str | None
    state: str | None
    address_line: str | None
    latitude: float | None
    longitude: float | None
    timezone: str
    is_public: bool
    covered: bool
    sports: tuple[VenueFormatOption, ...]
    spaces_count: int
    min_price_cents: int
    min_tickets: int | None
    distance_km: float | None
    photo_id: uuid.UUID | None
    hours: tuple[HourOption, ...] = ()
    neighborhood: str | None = None
    address_approximate: bool = False
    open_now: bool = False
    closes_at: datetime | None = None
    next_open_at: datetime | None = None


@dataclass(frozen=True)
class VenueCardPage:
    venues: tuple[VenueCard, ...]
    total: int
    page: int
    page_size: int


@dataclass
class _CardDetails:
    """Dados carregados em lote apenas para a página já cortada."""

    spaces_by_venue: dict[uuid.UUID, list[VenueSpace]]
    availability_by_space: dict[uuid.UUID, list[VenueAvailability]]
    business_hours_by_venue: dict[uuid.UUID, list[VenueBusinessHour]]
    formats_by_space: dict[uuid.UUID, list[tuple[SportFormat, Sport]]]
    venue_sports_by_venue: dict[uuid.UUID, set[uuid.UUID]]
    tickets: dict[tuple[uuid.UUID, int], int]
    first_photo: dict[uuid.UUID, uuid.UUID]


@dataclass(frozen=True)
class VenueDetail:
    id: uuid.UUID
    organization_id: uuid.UUID
    name: str
    city: str | None
    state: str | None
    address_line: str | None
    latitude: float | None
    longitude: float | None
    timezone: str
    is_public: bool
    photos: tuple[PhotoOption, ...]
    spaces: tuple[SpaceOption, ...]
    hours: tuple[HourOption, ...] = ()
    neighborhood: str | None = None
    address_approximate: bool = False
    open_now: bool = False
    closes_at: datetime | None = None
    next_open_at: datetime | None = None


class VenueDiscoveryService:
    """Consultas de vitrine com isolamento de dados internos."""

    def __init__(self, session: Session, storage: PhotoStorage | None = None) -> None:
        self.session = session
        self.storage = storage

    def list_venues(
        self,
        user_id: uuid.UUID,
        *,
        page: int = 1,
        page_size: int = 20,
        city: str | None = None,
        q: str | None = None,
        format_id: uuid.UUID | None = None,
        sport_id: uuid.UUID | None = None,
        covered: bool | None = None,
        max_distance_km: int | None = None,
        include_below_cut: bool = False,
        enforce_trust: bool = False,
    ) -> VenueCardPage:
        """Vitrine filtrada **no servidor**, antes da paginação.

        ``q`` busca, sem diferenciar maiúsculas/minúsculas, por nome, cidade ou
        endereço do estabelecimento; como o modelo não guarda bairro separado,
        o bairro só entra quando aparece no endereço. ``format_id``,
        ``sport_id``, ``covered`` e ``max_distance_km`` entram na consulta de
        candidatos (ou no cálculo de distância sobre os candidatos), nunca sobre
        a página já cortada. Assim ``total`` e as páginas seguintes refletem o
        filtro inteiro.

        ``max_distance_km`` exige região gravada do usuário: sem ela, responder
        ``422 region_required`` é mais honesto do que devolver uma lista sem
        saber a origem. Estabelecimentos sem coordenada não entram quando o
        filtro de distância está ativo.

        O corte de confiabilidade só vale com ``enforce_trust=True`` (flag
        ``JOGA_VENUE_TRUST_ENFORCEMENT_ENABLED``, ADR 0090 §5.4, desligada por
        padrão). Quando ativo, estabelecimento com score derivado próprio abaixo
        de 30 fica fora da lista; ``include_below_cut`` é a alternativa aditiva
        e explícita para incluí-lo. O link direto do detalhe e a reserva
        continuam independentes deste corte. Nenhum campo do payload expõe o
        score.
        """
        if page < 1:
            raise DiscoveryInvalid("page_invalid")
        if not 1 <= page_size <= MAX_PAGE_SIZE:
            raise DiscoveryInvalid("page_size_invalid")
        if max_distance_km is not None and not 1 <= max_distance_km <= 100:
            raise DiscoveryInvalid("max_distance_invalid")
        clean_city = city.strip() if city else None
        clean_q = q.strip() if q else None

        sport_format = self._filter_format(format_id, sport_id)
        region = self.session.get(UserRegion, user_id)
        if max_distance_km is not None and region is None:
            raise DiscoveryInvalid("region_required")

        availability_exists = (
            select(VenueAvailability.id)
            .where(VenueAvailability.venue_space_id == VenueSpace.id)
            .exists()
        )
        space_conditions = [
            VenueSpace.organization_venue_id == OrganizationVenue.id,
            VenueSpace.status == "active",
            availability_exists,
        ]
        if covered is not None:
            covered_space = (
                select(VenueSpace.id)
                .where(
                    VenueSpace.organization_venue_id == OrganizationVenue.id,
                    VenueSpace.status == "active",
                    VenueSpace.is_covered.is_(True),
                )
                .exists()
            )
            space_conditions.append(covered_space if covered else ~covered_space)
        # ADR 0098 §12: só aparece quem tem esporte ativo (no local ou no espaço)
        # e janelas; quadras só com esporte inativo ou sem modalidade ficam fora.
        active_sport_exists = (
            select(Sport.id)
            .where(
                Sport.active.is_(True),
                or_(
                    Sport.id.in_(
                        select(VenueSport.sport_id).where(
                            VenueSport.venue_space_id == VenueSpace.id
                        )
                    ),
                    Sport.id.in_(
                        select(VenueLocalSport.sport_id).where(
                            VenueLocalSport.venue_id == OrganizationVenue.venue_id
                        )
                    ),
                    Sport.id.in_(
                        select(SportFormat.sport_id).where(
                            SportFormat.id == VenueSpace.format_id,
                            SportFormat.active.is_(True),
                        )
                    ),
                ),
            )
            .exists()
        )
        space_conditions.append(active_sport_exists)
        if sport_format is not None:
            linked_space_sport = (
                select(VenueSport.id)
                .where(
                    VenueSport.venue_space_id == VenueSpace.id,
                    VenueSport.sport_id == sport_format.sport_id,
                )
                .exists()
            )
            linked_venue_sport = (
                select(VenueLocalSport.venue_id)
                .join(OrganizationVenue, OrganizationVenue.venue_id == VenueLocalSport.venue_id)
                .where(
                    OrganizationVenue.id == VenueSpace.organization_venue_id,
                    VenueLocalSport.sport_id == sport_format.sport_id,
                )
                .exists()
            )
            # O formato explícito de publicação e as modalidades ativas vinculadas
            # (no local ou no espaço) formam o conjunto aceito pela quadra.
            space_conditions.append(
                or_(VenueSpace.format_id == sport_format.id, linked_space_sport, linked_venue_sport)
            )
        elif sport_id is not None:
            linked_space_sport = (
                select(VenueSport.id)
                .where(
                    VenueSport.venue_space_id == VenueSpace.id,
                    VenueSport.sport_id == sport_id,
                )
                .exists()
            )
            linked_venue_sport = (
                select(VenueLocalSport.venue_id)
                .join(OrganizationVenue, OrganizationVenue.venue_id == VenueLocalSport.venue_id)
                .where(
                    OrganizationVenue.id == VenueSpace.organization_venue_id,
                    VenueLocalSport.sport_id == sport_id,
                )
                .exists()
            )
            explicit_sport = (
                select(SportFormat.id)
                .where(
                    SportFormat.id == VenueSpace.format_id,
                    SportFormat.sport_id == sport_id,
                    SportFormat.active.is_(True),
                )
                .exists()
            )
            space_conditions.append(or_(linked_space_sport, linked_venue_sport, explicit_sport))
        active_space = select(VenueSpace.id).where(*space_conditions).exists()

        statement = (
            select(OrganizationVenue, Venue, Organization.is_platform)
            .join(Venue, Venue.id == OrganizationVenue.venue_id)
            .join(Organization, Organization.id == OrganizationVenue.organization_id)
            .where(
                Venue.deleted_at.is_(None),
                OrganizationVenue.status == "active",
                Organization.status == "active",
                or_(
                    Organization.is_platform.is_(True),
                    Organization.verification_status == "verified",
                ),
                active_space,
            )
            .order_by(func.coalesce(Venue.display_name, Venue.name, ""), OrganizationVenue.id)
        )
        if clean_city:
            statement = statement.where(
                func.lower(Venue.city).contains(clean_city.lower(), autoescape=True)
            )
        if clean_q:
            needle = clean_q.lower()
            statement = statement.where(
                or_(
                    func.lower(func.coalesce(Venue.display_name, Venue.name, "")).contains(
                        needle, autoescape=True
                    ),
                    func.lower(Venue.city).contains(needle, autoescape=True),
                    func.lower(Venue.address).contains(needle, autoescape=True),
                    func.lower(Venue.bairro).contains(needle, autoescape=True),
                )
            )

        candidates: list[tuple[OrganizationVenue, Venue, bool, float | None]] = []
        for venue, location, is_platform in self.session.execute(statement).all():
            raw_distance = self._raw_distance(region, location)
            if max_distance_km is not None and (
                raw_distance is None or raw_distance > max_distance_km
            ):
                continue
            candidates.append((venue, location, is_platform, raw_distance))
        candidates.sort(
            key=lambda item: (
                item[3] is None,
                item[3] if item[3] is not None else 0.0,
                item[1].display_name or item[1].name or "",
                str(item[0].id),
            )
        )
        if enforce_trust and not include_below_cut and candidates:
            trust_scores = VenueTrustService(self.session).venue_scores(
                [venue.id for venue, _, _, _ in candidates]
            )
            candidates = [
                candidate
                for candidate in candidates
                if is_discoverable(trust_scores.get(candidate[0].id))
            ]

        total = len(candidates)
        start = (page - 1) * page_size
        page_rows = candidates[start : start + page_size]
        if not page_rows:
            return VenueCardPage(venues=(), total=total, page=page, page_size=page_size)

        details = self._card_details([venue.id for venue, _, _, _ in page_rows])
        cards: list[VenueCard] = []
        for venue, location, is_platform, raw_distance in page_rows:
            card = self._build_card(venue, location, is_platform, raw_distance, details)
            if card is not None:
                cards.append(card)
        return VenueCardPage(
            venues=tuple(cards),
            total=total,
            page=page,
            page_size=page_size,
        )

    def _filter_format(
        self,
        format_id: uuid.UUID | None,
        sport_id: uuid.UUID | None,
    ) -> SportFormat | None:
        """Valida os filtros de catálogo e devolve o formato, quando houver."""
        sport_format: SportFormat | None = None
        if format_id is not None:
            sport_format = self.session.get(SportFormat, format_id)
            if sport_format is None or not sport_format.active:
                raise DiscoveryInvalid("invalid_format")
            sport = self.session.get(Sport, sport_format.sport_id)
            if sport is None or not sport.active:
                raise DiscoveryInvalid("invalid_format")
            if sport_id is not None and sport_format.sport_id != sport_id:
                raise DiscoveryInvalid("format_sport_mismatch")
        if sport_id is not None:
            sport = self.session.get(Sport, sport_id)
            if sport is None or not sport.active:
                raise DiscoveryInvalid("invalid_sport")
        return sport_format

    def _card_details(self, venue_ids: list[uuid.UUID]) -> _CardDetails:
        """Carrega quadras, agenda, formatos, faixas e foto em lote.

        A quantidade de consultas depende do número de *páginas*, não do número
        de quadras ou formatos: evita o N+1 que a vitrine tinha ao consultar
        cada espaço individualmente.
        """
        spaces = list(
            self.session.scalars(
                select(VenueSpace)
                .where(
                    VenueSpace.organization_venue_id.in_(venue_ids),
                    VenueSpace.status == "active",
                )
                .order_by(VenueSpace.name, VenueSpace.id)
            ).all()
        )
        spaces_by_venue: dict[uuid.UUID, list[VenueSpace]] = {}
        for space in spaces:
            spaces_by_venue.setdefault(space.organization_venue_id, []).append(space)
        space_ids = [space.id for space in spaces]

        availability_by_space: dict[uuid.UUID, list[VenueAvailability]] = {}
        if space_ids:
            for row in self.session.scalars(
                select(VenueAvailability)
                .where(VenueAvailability.venue_space_id.in_(space_ids))
                .order_by(
                    VenueAvailability.weekday,
                    VenueAvailability.start_time,
                    VenueAvailability.id,
                )
            ):
                availability_by_space.setdefault(row.venue_space_id, []).append(row)

        links_by_space: dict[uuid.UUID, list[uuid.UUID]] = {}
        sport_ids: set[uuid.UUID] = set()
        if space_ids:
            for space_id, sport_id in self.session.execute(
                select(VenueSport.venue_space_id, VenueSport.sport_id).where(
                    VenueSport.venue_space_id.in_(space_ids)
                )
            ):
                links_by_space.setdefault(space_id, []).append(sport_id)
                sport_ids.add(sport_id)

        venue_sports_by_venue: dict[uuid.UUID, set[uuid.UUID]] = {}
        if venue_ids:
            for org_venue_id, sport_id in self.session.execute(
                select(OrganizationVenue.id, VenueLocalSport.sport_id)
                .join(VenueLocalSport, VenueLocalSport.venue_id == OrganizationVenue.venue_id)
                .where(OrganizationVenue.id.in_(venue_ids))
            ):
                venue_sports_by_venue.setdefault(org_venue_id, set()).add(sport_id)
                sport_ids.add(sport_id)

        explicit_format_ids = {space.format_id for space in spaces if space.format_id is not None}
        explicit_formats = (
            list(
                self.session.scalars(
                    select(SportFormat).where(SportFormat.id.in_(explicit_format_ids))
                ).all()
            )
            if explicit_format_ids
            else []
        )
        sport_ids.update(sport_format.sport_id for sport_format in explicit_formats)

        # Esporte inativo nunca entra na descoberta: a base pode cadastrar
        # 64 esportes, mas só os ativos viram oferta no app (ADR 0098 §5/12).
        sports = (
            {
                sport.id: sport
                for sport in self.session.scalars(
                    select(Sport).where(Sport.id.in_(sport_ids), Sport.active.is_(True))
                ).all()
            }
            if sport_ids
            else {}
        )
        active_formats = (
            list(
                self.session.scalars(
                    select(SportFormat).where(
                        SportFormat.sport_id.in_(sports),
                        SportFormat.active.is_(True),
                    )
                ).all()
            )
            if sports
            else []
        )
        active_format_by_id = {sport_format.id: sport_format for sport_format in active_formats}
        formats_by_sport: dict[uuid.UUID, list[SportFormat]] = {}
        for sport_format in active_formats:
            formats_by_sport.setdefault(sport_format.sport_id, []).append(sport_format)

        formats_by_space: dict[uuid.UUID, list[tuple[SportFormat, Sport]]] = {}
        for space in spaces:
            chosen: list[SportFormat] = []
            if space.format_id is not None:
                explicit = active_format_by_id.get(space.format_id)
                if explicit is not None and explicit.sport_id in sports:
                    chosen.append(explicit)
            for linked_id in links_by_space.get(space.id, []) or venue_sports_by_venue.get(
                space.organization_venue_id, set()
            ):
                chosen.extend(formats_by_sport.get(linked_id, []))
            deduped: dict[uuid.UUID, SportFormat] = {}
            for sport_format in chosen:
                deduped.setdefault(sport_format.id, sport_format)
            formats_by_space[space.id] = [
                (sport_format, sports[sport_format.sport_id]) for sport_format in deduped.values()
            ]

        band_ids = {
            row.band_id
            for rows in availability_by_space.values()
            for row in rows
            if row.band_id is not None
        }
        tickets: dict[tuple[uuid.UUID, int], int] = {}
        if band_ids:
            for band_id, team_size, count in self.session.execute(
                select(
                    PricingBandTicket.band_id,
                    PricingBandTicket.team_size,
                    PricingBandTicket.tickets,
                ).where(PricingBandTicket.band_id.in_(band_ids))
            ):
                tickets[(band_id, team_size)] = count

        first_photo: dict[uuid.UUID, uuid.UUID] = {}
        for photo in self.session.scalars(
            select(VenuePhoto)
            .where(
                VenuePhoto.organization_venue_id.in_(venue_ids),
                VenuePhoto.status == "APPROVED",
            )
            .order_by(VenuePhoto.created_at, VenuePhoto.id)
        ):
            first_photo.setdefault(photo.organization_venue_id, photo.id)

        business_hours_by_venue: dict[uuid.UUID, list[VenueBusinessHour]] = {}
        if venue_ids:
            for business_hour in self.session.scalars(
                select(VenueBusinessHour)
                .where(VenueBusinessHour.organization_venue_id.in_(venue_ids))
                .order_by(
                    VenueBusinessHour.organization_venue_id,
                    VenueBusinessHour.weekday,
                    VenueBusinessHour.opens_at,
                    VenueBusinessHour.id,
                )
            ):
                business_hours_by_venue.setdefault(business_hour.organization_venue_id, []).append(
                    business_hour
                )

        return _CardDetails(
            spaces_by_venue=spaces_by_venue,
            availability_by_space=availability_by_space,
            business_hours_by_venue=business_hours_by_venue,
            formats_by_space=formats_by_space,
            venue_sports_by_venue=venue_sports_by_venue,
            tickets=tickets,
            first_photo=first_photo,
        )

    def _build_card(
        self,
        venue: OrganizationVenue,
        location: Venue,
        is_platform: bool,
        raw_distance: float | None,
        details: _CardDetails,
    ) -> VenueCard | None:
        spaces = details.spaces_by_venue.get(venue.id, [])
        if not spaces:
            return None
        prices = [
            row.price_cents
            for space in spaces
            for row in details.availability_by_space.get(space.id, [])
        ]
        if not prices:
            return None
        # Quadra pública é gratuita (ADR 0055 §2.2: organização da plataforma
        # + `is_public`), então o app exibe "Grátis" a partir de zero ingressos,
        # mesmo que exista tabela de faixas configurada.
        public_venue = bool(venue.is_public and is_platform)
        min_tickets = 0 if public_venue else self._min_tickets_from(spaces, details)
        formats: dict[uuid.UUID, VenueFormatOption] = {}
        for space in spaces:
            for sport_format, sport in details.formats_by_space.get(space.id, []):
                formats.setdefault(
                    sport_format.id,
                    VenueFormatOption(
                        sport_id=sport.id,
                        sport_name=sport.name,
                        format_id=sport_format.id,
                        name=sport_format.name,
                    ),
                )
        hours = self._hours_for(venue.id, spaces, details)
        status = self._open_status(hours, location.timezone)
        return VenueCard(
            id=venue.id,
            organization_id=venue.organization_id,
            name=location.display_name or location.name or "",
            city=location.city,
            state=location.state,
            address_line=location.address,
            latitude=self._round_coordinate(location.lat),
            longitude=self._round_coordinate(location.lng),
            timezone=location.timezone,
            is_public=public_venue,
            covered=any(space.is_covered for space in spaces),
            sports=tuple(
                sorted(
                    formats.values(),
                    key=lambda item: (item.sport_name, item.name, str(item.format_id)),
                )
            ),
            spaces_count=len(spaces),
            min_price_cents=min(prices),
            min_tickets=min_tickets,
            distance_km=round(raw_distance, 2) if raw_distance is not None else None,
            photo_id=details.first_photo.get(venue.id),
            neighborhood=location.bairro,
            address_approximate=location.geocoding_precision == "approximate",
            open_now=status.open_now,
            closes_at=status.closes_at,
            next_open_at=status.next_open_at,
            hours=hours,
        )

    @staticmethod
    def _open_status(hours: Sequence[HourOption], timezone: str) -> OpenStatus:
        return open_status_for_week(
            ((item.weekday, item.start_time, item.end_time) for item in hours),
            timezone=timezone,
            now=utcnow(),
        )

    @staticmethod
    def _hours_for(
        venue_id: uuid.UUID,
        spaces: list[VenueSpace],
        details: _CardDetails,
    ) -> tuple[HourOption, ...]:
        """Horário efetivo: expediente comercial quando existe; senão, agenda das quadras."""

        availability_hours = {
            (row.weekday, row.start_time, row.end_time)
            for space in spaces
            for row in details.availability_by_space.get(space.id, [])
        }
        effective = effective_weekly_hours(
            details.business_hours_by_venue.get(venue_id, []),
            availability_hours,
        )
        return tuple(
            HourOption(weekday=weekday, start_time=start_time, end_time=end_time)
            for weekday, start_time, end_time in effective
        )

    @staticmethod
    def _min_tickets_from(spaces: list[VenueSpace], details: _CardDetails) -> int | None:
        """Menor quantidade de ingressos usando as faixas já carregadas em lote."""
        tickets: list[int] = []
        for space in spaces:
            formats = details.formats_by_space.get(space.id, [])
            for row in details.availability_by_space.get(space.id, []):
                if row.band_id is None:
                    continue
                for sport_format, _ in formats:
                    count = details.tickets.get((row.band_id, sport_format.team_size))
                    if count is not None:
                        tickets.append(count)
        return min(tickets) if tickets else None

    def get_venue(self, venue_id: uuid.UUID) -> VenueDetail:
        venue = self._active_venue(venue_id)
        location = venue.venue
        organization = self.session.get(Organization, venue.organization_id)
        is_public = bool(venue.is_public and organization is not None and organization.is_platform)
        spaces = self._active_spaces(venue.id)
        if not spaces:
            raise DiscoveryNotFound
        business_hours = list(
            self.session.scalars(
                select(VenueBusinessHour)
                .where(VenueBusinessHour.organization_venue_id == venue.id)
                .order_by(
                    VenueBusinessHour.weekday,
                    VenueBusinessHour.opens_at,
                    VenueBusinessHour.id,
                )
            )
        )

        space_options: list[SpaceOption] = []
        hour_keys: set[tuple[int, time, time]] = set()
        for space in spaces:
            availability_rows = self._availability(space.id)
            hour_keys.update(
                (row.weekday, row.start_time, row.end_time) for row in availability_rows
            )
            bands = {
                row.band_id: self.session.get(PricingBand, row.band_id)
                for row in availability_rows
                if row.band_id is not None
            }
            sports: list[SportOption] = []
            for sport in self._sports(space.id, venue.venue_id):
                formats = self._formats(sport.id, bands)
                sports.append(
                    SportOption(
                        id=sport.id,
                        slug=sport.slug,
                        name=sport.name,
                        formats=tuple(formats),
                    )
                )
            space_options.append(
                SpaceOption(
                    id=space.id,
                    name=space.name,
                    description=space.description,
                    is_covered=space.is_covered,
                    sports=tuple(sports),
                    availability=tuple(
                        self._availability_option(
                            row,
                            bands.get(row.band_id) if row.band_id is not None else None,
                        )
                        for row in availability_rows
                    ),
                    next_slots=tuple(
                        self._next_slots(space, venue, availability_rows, business_hours)
                    ),
                )
            )

        effective_hours = effective_weekly_hours(business_hours, hour_keys)
        hours = tuple(
            HourOption(weekday=weekday, start_time=start_time, end_time=end_time)
            for weekday, start_time, end_time in effective_hours
        )
        status = self._open_status(hours, location.timezone)
        return VenueDetail(
            id=venue.id,
            organization_id=venue.organization_id,
            name=location.display_name or location.name or "",
            city=location.city,
            state=location.state,
            address_line=location.address,
            latitude=self._round_coordinate(location.lat),
            longitude=self._round_coordinate(location.lng),
            timezone=location.timezone,
            is_public=is_public,
            photos=tuple(self._photos(venue.id)),
            spaces=tuple(space_options),
            hours=hours,
            neighborhood=location.bairro,
            address_approximate=location.geocoding_precision == "approximate",
            open_now=status.open_now,
            closes_at=status.closes_at,
            next_open_at=status.next_open_at,
        )

    def photo_content(self, venue_id: uuid.UUID, photo_id: uuid.UUID) -> tuple[bytes, str]:
        if self.storage is None:
            raise DiscoveryNotFound
        photo = self.session.scalar(
            select(VenuePhoto)
            .join(OrganizationVenue, OrganizationVenue.id == VenuePhoto.organization_venue_id)
            .join(Organization, Organization.id == OrganizationVenue.organization_id)
            .where(
                VenuePhoto.id == photo_id,
                VenuePhoto.organization_venue_id == venue_id,
                VenuePhoto.status == "APPROVED",
                OrganizationVenue.status == "active",
                Organization.status == "active",
                or_(
                    Organization.is_platform.is_(True),
                    Organization.verification_status == "verified",
                ),
            )
        )
        if photo is None:
            raise DiscoveryNotFound
        try:
            return self.storage.read(photo.storage_key), photo.content_type
        except (StoredPhotoNotFound, PhotoStorageError) as exc:
            raise DiscoveryNotFound from exc

    def _active_venue(self, venue_id: uuid.UUID) -> OrganizationVenue:
        venue = self.session.scalar(
            select(OrganizationVenue)
            .join(Organization, Organization.id == OrganizationVenue.organization_id)
            .where(
                OrganizationVenue.id == venue_id,
                OrganizationVenue.status == "active",
                Organization.status == "active",
                or_(
                    Organization.is_platform.is_(True),
                    Organization.verification_status == "verified",
                ),
            )
        )
        if venue is None:
            raise DiscoveryNotFound
        return venue

    def _active_spaces(self, venue_id: uuid.UUID) -> list[VenueSpace]:
        return list(
            self.session.scalars(
                select(VenueSpace)
                .where(
                    VenueSpace.organization_venue_id == venue_id,
                    VenueSpace.status == "active",
                )
                .order_by(VenueSpace.name, VenueSpace.id)
            ).all()
        )

    def _availability(self, space_id: uuid.UUID) -> list[VenueAvailability]:
        return list(
            self.session.scalars(
                select(VenueAvailability)
                .where(VenueAvailability.venue_space_id == space_id)
                .order_by(
                    VenueAvailability.weekday,
                    VenueAvailability.start_time,
                    VenueAvailability.id,
                )
            ).all()
        )

    def _sports(self, space_id: uuid.UUID, physical_venue_id: uuid.UUID) -> list[Sport]:
        """União de esportes ativos do espaço e do local, sem duplicatas."""

        space_sports = select(VenueSport.sport_id).where(VenueSport.venue_space_id == space_id)
        venue_sports = select(VenueLocalSport.sport_id).where(
            VenueLocalSport.venue_id == physical_venue_id
        )
        return list(
            self.session.scalars(
                select(Sport)
                .where(
                    Sport.active.is_(True),
                    or_(Sport.id.in_(space_sports), Sport.id.in_(venue_sports)),
                )
                .order_by(Sport.name, Sport.id)
            ).all()
        )

    def _formats(
        self,
        sport_id: uuid.UUID,
        bands: dict[uuid.UUID, PricingBand | None],
    ) -> list[FormatOption]:
        formats = list(
            self.session.scalars(
                select(SportFormat)
                .where(
                    SportFormat.sport_id == sport_id,
                    SportFormat.active.is_(True),
                )
                .order_by(SportFormat.team_size, SportFormat.name, SportFormat.id)
            ).all()
        )
        options: list[FormatOption] = []
        for format_ in formats:
            tickets: dict[str, int] = {}
            for band in bands.values():
                if band is None:
                    continue
                try:
                    tickets[band.code] = tickets_for(self.session, band.id, format_.team_size)
                except PricingBandError:
                    continue
            options.append(
                FormatOption(
                    id=format_.id,
                    slug=format_.slug,
                    name=format_.name,
                    team_size=format_.team_size,
                    total_participants=format_.total_participants,
                    tickets_by_band=tickets,
                )
            )
        return options

    def _availability_option(
        self,
        row: VenueAvailability,
        band: PricingBand | None,
    ) -> AvailabilityOption:
        return AvailabilityOption(
            weekday=row.weekday,
            start_time=row.start_time,
            end_time=row.end_time,
            price_cents=row.price_cents,
            slot_minutes=row.slot_minutes,
            band=(
                BandOption(
                    id=band.id,
                    code=band.code,
                    label=band.label,
                    max_price_cents=band.max_price_cents,
                )
                if band is not None
                else None
            ),
        )

    def _photos(self, venue_id: uuid.UUID) -> list[PhotoOption]:
        rows = self.session.scalars(
            select(VenuePhoto)
            .where(
                VenuePhoto.organization_venue_id == venue_id,
                VenuePhoto.status == "APPROVED",
            )
            .order_by(VenuePhoto.created_at, VenuePhoto.id)
        ).all()
        return [
            PhotoOption(id=row.id, caption=row.caption, content_type=row.content_type)
            for row in rows
        ]

    def get_availability(
        self,
        venue_id: uuid.UUID,
        *,
        date_from: date | None = None,
        date_to: date | None = None,
    ) -> VenueAvailabilityCalendar:
        """Disponibilidade por dia e espaço, derivada do horário efetivo.

        As janelas seguem a mesma regra da vitrine/matchmaking: expediente
        comercial do local quando existir; senão a agenda semanal do espaço.
        Cada horário recebe preço/faixa pela regra existente e ``available``
        reflete a antecedência mínima e a ausência de bloqueio, hold ou reserva.
        """

        venue = self._active_venue(venue_id)
        spaces = self._active_spaces(venue.id)
        if not spaces:
            raise DiscoveryNotFound
        now = utcnow()
        business_hours = list(
            self.session.scalars(
                select(VenueBusinessHour)
                .where(VenueBusinessHour.organization_venue_id == venue.id)
                .order_by(
                    VenueBusinessHour.weekday,
                    VenueBusinessHour.opens_at,
                    VenueBusinessHour.id,
                )
            )
        )
        try:
            zone: ZoneInfo | None = ZoneInfo(venue.timezone)
        except Exception:  # noqa: BLE001 - fuso inválido não derruba a disponibilidade
            zone = None
        local_today = now.astimezone(zone).date() if zone is not None else now.date()
        start_date = date_from or local_today
        end_date = date_to or (start_date + timedelta(days=DEFAULT_AVAILABILITY_DAYS - 1))
        if end_date < start_date:
            raise DiscoveryInvalid("invalid_date_range")
        if (end_date - start_date).days >= MAX_AVAILABILITY_DAYS:
            raise DiscoveryInvalid("date_range_too_large")
        earliest = self._earliest_slot(now)
        range_start: datetime | None = None
        range_end: datetime | None = None
        if zone is not None:
            range_start = datetime.combine(start_date, time.min, tzinfo=zone).astimezone(UTC)
            range_end = datetime.combine(
                end_date + timedelta(days=1), time.min, tzinfo=zone
            ).astimezone(UTC)

        space_options: list[SpaceAvailabilityOption] = []
        for space in spaces:
            availability = self._availability(space.id)
            bands = self._bands_for(availability)
            occupied: tuple[list[VenueBlackout], list[BookingHold], list[Booking]] = (
                [],
                [],
                [],
            )
            if availability and range_start is not None and range_end is not None:
                occupied = self._occupied(space.id, range_start, range_end)
            days: list[AvailabilityDayOption] = []
            local_day = start_date
            while local_day <= end_date:
                weekday = local_day.isoweekday()
                windows = (
                    self._effective_windows(availability, business_hours, weekday)
                    if zone is not None
                    else ()
                )
                candidates = (
                    self._day_slot_candidates(
                        space=space,
                        availability=availability,
                        business_hours=business_hours,
                        local_day=local_day,
                        zone=zone,
                        earliest=earliest,
                        occupied=occupied,
                        bands=bands,
                    )
                    if zone is not None
                    else []
                )
                days.append(
                    AvailabilityDayOption(
                        date=local_day,
                        windows=tuple(
                            DayWindowOption(start=start, end=end) for start, end in windows
                        ),
                        slots=tuple(
                            DaySlotOption(
                                starts_at=item.starts_at,
                                ends_at=item.ends_at,
                                price_cents=item.price_cents,
                                band_code=item.band_code,
                                available=item.available,
                            )
                            for item in candidates
                        ),
                    )
                )
                local_day += timedelta(days=1)
            space_options.append(
                SpaceAvailabilityOption(
                    space_id=space.id,
                    name=space.name,
                    days=tuple(days),
                )
            )
        return VenueAvailabilityCalendar(
            venue_id=venue.id,
            timezone=venue.timezone,
            date_from=start_date,
            date_to=end_date,
            spaces=tuple(space_options),
        )

    @staticmethod
    def _earliest_slot(now: datetime) -> datetime:
        settings = get_settings()
        lead_minutes = max(
            settings.matchmaking_min_lead_minutes,
            settings.booking_t1_minutes
            + settings.booking_t2_minutes
            + settings.booking_t3_minutes
            + settings.booking_payment_buffer_minutes,
        )
        return now + timedelta(minutes=lead_minutes)

    def _occupied(
        self,
        space_id: uuid.UUID,
        range_start: datetime,
        range_end: datetime,
    ) -> tuple[list[VenueBlackout], list[BookingHold], list[Booking]]:
        blackouts = list(
            self.session.scalars(
                select(VenueBlackout).where(
                    VenueBlackout.venue_space_id == space_id,
                    VenueBlackout.ends_at > range_start,
                    VenueBlackout.starts_at < range_end,
                )
            ).all()
        )
        holds = list(
            self.session.scalars(
                select(BookingHold).where(
                    BookingHold.venue_space_id == space_id,
                    BookingHold.status == "ACTIVE",
                    BookingHold.ends_at > range_start,
                    BookingHold.starts_at < range_end,
                )
            ).all()
        )
        bookings = list(
            self.session.scalars(
                select(Booking).where(
                    Booking.venue_space_id == space_id,
                    Booking.status.in_(SPACE_BLOCKING_STATUSES),
                    Booking.ends_at > range_start,
                    Booking.starts_at < range_end,
                )
            ).all()
        )
        return blackouts, holds, bookings

    def _bands_for(
        self, availability: list[VenueAvailability]
    ) -> dict[uuid.UUID, PricingBand | None]:
        return {
            band_id: self.session.get(PricingBand, band_id)
            for band_id in {row.band_id for row in availability if row.band_id is not None}
        }

    @staticmethod
    def _rows_for_weekday(
        availability: list[VenueAvailability], weekday: int
    ) -> list[VenueAvailability]:
        return sorted(
            (row for row in availability if row.weekday == weekday),
            key=lambda row: (row.start_time, str(row.id)),
        )

    @staticmethod
    def _effective_windows(
        availability: list[VenueAvailability],
        business_hours: list[VenueBusinessHour],
        weekday: int,
    ) -> tuple[tuple[time, time], ...]:
        if business_hours:
            return tuple(
                sorted(
                    {
                        (item.opens_at, item.closes_at)
                        for item in business_hours
                        if item.weekday == weekday
                    }
                )
            )
        return tuple(
            sorted(
                {(row.start_time, row.end_time) for row in availability if row.weekday == weekday}
            )
        )

    def _day_slot_candidates(
        self,
        *,
        space: VenueSpace,
        availability: list[VenueAvailability],
        business_hours: list[VenueBusinessHour],
        local_day: date,
        zone: ZoneInfo,
        earliest: datetime,
        occupied: tuple[list[VenueBlackout], list[BookingHold], list[Booking]],
        bands: dict[uuid.UUID, PricingBand | None],
    ) -> list[_SlotCandidate]:
        weekday = local_day.isoweekday()
        windows = self._effective_windows(availability, business_hours, weekday)
        if not availability or not windows:
            return []
        blackouts, holds, bookings = occupied
        candidates: list[_SlotCandidate] = []

        def add_slot(
            cursor: datetime,
            duration_minutes: int,
            price_cents: int | None,
            band_code: str | None,
        ) -> None:
            if price_cents is None:
                return
            start = cursor.astimezone(UTC)
            end = start + timedelta(minutes=duration_minutes)
            candidates.append(
                _SlotCandidate(
                    starts_at=start,
                    ends_at=end,
                    price_cents=price_cents,
                    band_code=band_code,
                    available=(
                        start >= earliest
                        and not self._overlaps(start, end, blackouts, holds, bookings)
                    ),
                )
            )

        if business_hours:
            # Expediente comercial substitui a agenda da quadra para
            # disponibilidade; a agenda/preço do espaço ainda define o preço
            # e a faixa de cada horário quando existir.
            day_rows = self._rows_for_weekday(availability, weekday)
            duration = day_rows[0].slot_minutes if day_rows else availability[0].slot_minutes
            for start_time, end_time in windows:
                cursor = datetime.combine(local_day, start_time, tzinfo=zone)
                window_end = datetime.combine(local_day, end_time, tzinfo=zone)
                while cursor + timedelta(minutes=duration) <= window_end:
                    slot_end = cursor + timedelta(minutes=duration)
                    price_row = select_availability_price_row(
                        availability,
                        weekday,
                        cursor.time(),
                        slot_end.time(),
                        require_time_cover=False,
                    )
                    price_cents: int | None
                    band_code: str | None
                    if price_row is not None:
                        price_cents = price_row.price_cents
                        band = (
                            bands.get(price_row.band_id) if price_row.band_id is not None else None
                        )
                        band_code = band.code if band is not None else None
                    else:
                        row = availability[0] if availability else None
                        price_cents = row.price_cents if row is not None else None
                        fallback_band = (
                            bands.get(row.band_id)
                            if row is not None and row.band_id is not None
                            else None
                        )
                        band_code = fallback_band.code if fallback_band is not None else None
                    add_slot(cursor, duration, price_cents, band_code)
                    cursor = slot_end
            return candidates

        for row in self._rows_for_weekday(availability, weekday):
            band = bands.get(row.band_id) if row.band_id is not None else None
            band_code = band.code if band is not None else None
            cursor = datetime.combine(local_day, row.start_time, tzinfo=zone)
            window_end = datetime.combine(local_day, row.end_time, tzinfo=zone)
            while cursor + timedelta(minutes=row.slot_minutes) <= window_end:
                slot_end = cursor + timedelta(minutes=row.slot_minutes)
                add_slot(cursor, row.slot_minutes, row.price_cents, band_code)
                cursor = slot_end
        return candidates

    def _next_slots(
        self,
        space: VenueSpace,
        venue: OrganizationVenue,
        availability: list[VenueAvailability],
        business_hours: list[VenueBusinessHour] | None = None,
    ) -> list[SlotOption]:
        if not availability:
            return []
        business_hours = business_hours or []
        try:
            zone = ZoneInfo(venue.timezone)
        except Exception:  # noqa: BLE001 - fuso inválido não deve derrubar a vitrine
            return []

        now = utcnow()
        earliest = self._earliest_slot(now)
        horizon = now + timedelta(days=LOOKAHEAD_DAYS + 1)
        occupied = self._occupied(space.id, now, horizon)
        bands = self._bands_for(availability)
        slots: list[SlotOption] = []
        today = now.astimezone(zone).date()
        for offset in range(LOOKAHEAD_DAYS + 1):
            local_day = today + timedelta(days=offset)
            for candidate in self._day_slot_candidates(
                space=space,
                availability=availability,
                business_hours=business_hours,
                local_day=local_day,
                zone=zone,
                earliest=earliest,
                occupied=occupied,
                bands=bands,
            ):
                if not candidate.available:
                    continue
                slots.append(
                    SlotOption(
                        starts_at=candidate.starts_at,
                        ends_at=candidate.ends_at,
                        price_cents=candidate.price_cents,
                        band_code=candidate.band_code,
                    )
                )
                if len(slots) >= MAX_SLOTS_PER_SPACE:
                    return slots
        return slots

    @staticmethod
    def _overlaps(
        start: datetime,
        end: datetime,
        blackouts: list[VenueBlackout],
        holds: list[BookingHold],
        bookings: list[Booking],
    ) -> bool:
        return (
            any(_interval_overlaps(start, end, item.starts_at, item.ends_at) for item in blackouts)
            or any(_interval_overlaps(start, end, item.starts_at, item.ends_at) for item in holds)
            or any(
                _interval_overlaps(start, end, item.starts_at, item.ends_at) for item in bookings
            )
        )

    @staticmethod
    def _raw_distance(region: UserRegion | None, location: Venue) -> float | None:
        """Distância sem arredondar, para o corte de ``max_distance_km``."""
        if region is None or location.lat is None or location.lng is None:
            return None
        return _haversine_km(
            region.center_lat,
            region.center_lng,
            location.lat,
            location.lng,
        )

    @staticmethod
    def _round_coordinate(value: float | None) -> float | None:
        if value is None:
            return None
        return round(value, get_settings().location_round_decimals)


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    import math

    radius = 6371.0088
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * radius * math.asin(math.sqrt(a))


def _interval_overlaps(
    start: datetime,
    end: datetime,
    item_start: datetime,
    item_end: datetime,
) -> bool:
    return ensure_utc(item_start) < end and ensure_utc(item_end) > start


__all__ = [
    "AvailabilityDayOption",
    "BandOption",
    "DaySlotOption",
    "DayWindowOption",
    "DiscoveryError",
    "DiscoveryInvalid",
    "DiscoveryNotFound",
    "FormatOption",
    "HourOption",
    "PhotoOption",
    "SlotOption",
    "SpaceAvailabilityOption",
    "SpaceOption",
    "SportOption",
    "VenueAvailabilityCalendar",
    "VenueCard",
    "VenueCardPage",
    "VenueDetail",
    "VenueFormatOption",
    "VenueDiscoveryService",
]
