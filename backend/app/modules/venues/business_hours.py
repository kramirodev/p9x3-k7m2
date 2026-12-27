"""Cálculo de prazo T2 em horário comercial (Fase 13E)."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.modules.identity.clock import ensure_utc
from app.modules.venues.models import (
    VenueAvailability,
    VenueBusinessHour,
    VenueClosure,
)

WeeklyHour = tuple[int, time, time]


@dataclass(frozen=True)
class OpenStatus:
    """Estado aberto/fechado calculado no fuso do estabelecimento."""

    open_now: bool
    closes_at: datetime | None
    next_open_at: datetime | None


def open_status_for_week(
    weekly_hours: Iterable[WeeklyHour],
    *,
    timezone: str,
    now: datetime,
) -> OpenStatus:
    """Calcula aberto agora, fechamento atual ou próxima abertura.

    Usa o horário efetivo semanal (expediente comercial quando existir, senão
    a agenda) no fuso do estabelecimento. Quando aberto, ``closes_at`` é o fim
    da janela atual; quando fechado, ``next_open_at`` é o início da próxima
    janela (até 7 dias à frente). Sem horário válido ou fuso inválido, fica
    fechado sem instantes derivados.
    """

    windows = tuple(sorted(set(weekly_hours)))
    if not windows:
        return OpenStatus(False, None, None)
    try:
        zone = ZoneInfo(timezone)
    except Exception:  # noqa: BLE001 - fuso inválido não deve derrubar a vitrine
        return OpenStatus(False, None, None)
    current = ensure_utc(now).astimezone(zone)
    by_weekday: dict[int, list[tuple[time, time]]] = {}
    for weekday, start, end in windows:
        by_weekday.setdefault(weekday, []).append((start, end))
    today = current.date()
    for start, end in by_weekday.get(today.isoweekday(), []):
        window_start = datetime.combine(today, start, tzinfo=zone)
        window_end = datetime.combine(today, end, tzinfo=zone)
        if window_start <= current < window_end:
            return OpenStatus(True, window_end.astimezone(UTC), None)
    for offset in range(8):
        day = today + timedelta(days=offset)
        for start, _end in by_weekday.get(day.isoweekday(), []):
            window_start = datetime.combine(day, start, tzinfo=zone)
            if window_start > current:
                return OpenStatus(False, None, window_start.astimezone(UTC))
    return OpenStatus(False, None, None)


def effective_weekly_hours(
    business_hours: Sequence[VenueBusinessHour],
    availability_hours: Iterable[WeeklyHour],
) -> tuple[WeeklyHour, ...]:
    """Horário efetivo do estabelecimento (Q-169/Q-177).

    O expediente comercial substitui a agenda semanal das quadras para
    disponibilidade quando cadastrado; sem expediente, cai para a agenda das
    quadras. Devolve pares ordenados e sem duplicatas para a exposição única
    como "Horário de funcionamento".
    """

    if business_hours:
        windows = {(item.weekday, item.opens_at, item.closes_at) for item in business_hours}
    else:
        windows = set(availability_hours)
    return tuple(sorted(windows))


def business_hours_cover(
    business_hours: Sequence[VenueBusinessHour],
    weekday: int,
    start_time: time,
    end_time: time,
) -> bool:
    """Se há expediente cadastrado, a janela precisa caber em um turno dele."""

    if not business_hours:
        return True
    return any(
        item.weekday == weekday and item.opens_at <= start_time and item.closes_at >= end_time
        for item in business_hours
    )


def select_availability_price_row(
    availability: Sequence[VenueAvailability],
    weekday: int,
    start_time: time,
    end_time: time,
    *,
    require_time_cover: bool = True,
) -> VenueAvailability | None:
    """Seleciona a linha da agenda que fornece preço/faixa para a janela.

    - ``require_time_cover=True`` (sem expediente): a linha da agenda precisa
      cobrir a janela inteira; é a regra de disponibilidade e preço.
    - ``require_time_cover=False`` (com expediente): o expediente do local já
      define a disponibilidade; a agenda é consultada apenas para preço/faixa.
      Prefere uma linha que cubra a janela e, se não houver, usa a faixa
      vigente no início ou a primeira faixa do dia.
    """

    rows = sorted(
        (item for item in availability if item.weekday == weekday),
        key=lambda item: item.start_time,
    )
    if not rows:
        return None
    for row in rows:
        if row.start_time <= start_time and row.end_time >= end_time:
            return row
    if require_time_cover:
        return None
    containing = [row for row in rows if row.start_time <= start_time < row.end_time]
    if containing:
        return containing[-1]
    preceding = [row for row in rows if row.start_time <= start_time]
    if preceding:
        return preceding[-1]
    return rows[0]


class BusinessMinuteError(Exception):
    """Não foi possível encontrar expediente dentro da janela de busca."""


def add_business_minutes(
    start: datetime,
    minutes: int,
    hours: Sequence[VenueBusinessHour],
    closures: Sequence[VenueClosure],
    *,
    timezone: str,
    max_days: int = 14,
) -> datetime:
    """Soma minutos úteis pulando dias sem expediente e fechamentos.

    Sem expediente cadastrado, o cálculo cai para tempo corrido — o
    comportamento anterior — para não quebrar estabelecimentos legados.
    """

    if minutes <= 0:
        return ensure_utc(start)
    if not hours:
        return ensure_utc(start) + timedelta(minutes=minutes)

    try:
        zone = ZoneInfo(timezone)
    except Exception as exc:  # noqa: BLE001
        raise BusinessMinuteError("invalid_timezone") from exc

    cursor = ensure_utc(start).astimezone(zone)
    remaining = minutes
    closure_intervals = [
        (ensure_utc(item.starts_at).astimezone(zone), ensure_utc(item.ends_at).astimezone(zone))
        for item in closures
    ]
    by_weekday: dict[int, list[VenueBusinessHour]] = {}
    for item in hours:
        by_weekday.setdefault(item.weekday, []).append(item)

    day = cursor.date()
    for _offset in range(max_days + 1):
        day_cursor = max(cursor, datetime.combine(day, time.min, tzinfo=zone))
        intervals = sorted(by_weekday.get(day.isoweekday(), []), key=lambda item: item.opens_at)
        for item in intervals:
            interval_start = max(
                day_cursor,
                datetime.combine(day, item.opens_at, tzinfo=zone),
            )
            interval_end = datetime.combine(day, item.closes_at, tzinfo=zone)
            if interval_start >= interval_end:
                continue
            if any(
                closure_start < interval_end and closure_end > interval_start
                for closure_start, closure_end in closure_intervals
            ):
                continue
            available = interval_end - interval_start
            needed = timedelta(minutes=remaining)
            if needed <= available:
                return (interval_start + needed).astimezone(UTC)
            remaining -= int(available.total_seconds() // 60)
        day = day + timedelta(days=1)
        cursor = datetime.combine(day, time.min, tzinfo=zone)

    raise BusinessMinuteError("business_window_not_found")


def business_deadline(
    start: datetime,
    business_minutes: int,
    max_minutes: int,
    hours: Sequence[VenueBusinessHour],
    closures: Sequence[VenueClosure],
    *,
    timezone: str,
) -> datetime:
    """Prazo T2: minutos úteis, limitado pelo teto em tempo corrido."""

    maximum = ensure_utc(start) + timedelta(minutes=max_minutes)
    try:
        computed = add_business_minutes(
            start,
            business_minutes,
            hours,
            closures,
            timezone=timezone,
        )
    except BusinessMinuteError:
        return maximum
    return min(computed, maximum)


__all__ = [
    "BusinessMinuteError",
    "OpenStatus",
    "WeeklyHour",
    "add_business_minutes",
    "business_deadline",
    "business_hours_cover",
    "effective_weekly_hours",
    "open_status_for_week",
    "select_availability_price_row",
]
