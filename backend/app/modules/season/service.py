"""XP, nível, tier e streak (ADR 0043).

Regras:
- XP é igual para todos e nunca comprado;
- o nível é derivado do XP total da temporada;
- o nível de temporada reseta na virada;
- a streak é de vitórias e zera com derrota, empate ou semana sem jogar.
"""

from __future__ import annotations

import uuid
from bisect import bisect_right
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import and_, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.finance.events import record_event
from app.modules.identity.clock import ensure_utc, utcnow
from app.modules.lobby_keys.service import grant as grant_lobby_key
from app.modules.season.models import (
    Badge,
    MissionProgress,
    PlayerBadge,
    PlayerItem,
    Season,
    SeasonClaim,
    SeasonItem,
    SeasonProgress,
    SeasonRules,
    SeasonTrackLevel,
    WinStreak,
    XpEvent,
)
from app.modules.tickets.service import grant

XP_PER_LEVEL = 150
MAX_LEVEL = 30
TIERS: tuple[tuple[int, str], ...] = ((20, "ouro"), (10, "prata"), (0, "bronze"))
# Cortes da trilha curta de 11 níveis: 1–3 bronze, 4–7 prata, 8–11 ouro.
SHORT_TRACK_TIERS: tuple[tuple[int, str], ...] = ((8, "ouro"), (4, "prata"), (0, "bronze"))
# Formato intermediário de 8 níveis (histórico): 1–2 bronze, 3–5 prata, 6–8 ouro.
SHORT_TRACK_TIERS_V1: tuple[tuple[int, str], ...] = ((6, "ouro"), (3, "prata"), (0, "bronze"))

# Teto diário padrão das temporadas sem ``season_rules`` (especificação de
# dados financeiros §2.4/§2.5). Admin fica fora: é ajuste operacional, não
# progressão. O dia é o de America/Sao_Paulo, como a exibição do produto.
DAILY_XP_CAP = 1_000
XP_CAP_EXEMPT_SOURCES = frozenset({"admin"})
XP_DAY_ZONE = ZoneInfo("America/Sao_Paulo")

# Trilha curta (temporadas T1, T2, ...): 11 níveis, 2.400 XP no total,
# limiares proporcionais fechando em 2.400 exatos (218, 436, 655, ..., 2400)
# e teto de 500 XP por dia. O código Tn identifica a era nova; a legada
# 2026-Q4 (e qualquer temporada YYYY-QN anterior a 2027) segue com a trilha
# de 30 níveis, 150 XP por nível e o teto de 1.000.
SEASON_RULES_V2_FROM = datetime(2027, 1, 1, tzinfo=UTC)
SHORT_TRACK_LEVELS = 11
SHORT_TRACK_TOTAL_XP = 2_400
SHORT_TRACK_DAILY_XP_CAP = 500
SHORT_TRACK_V1_LEVELS = 8
# T1 é a primeira temporada da era Tn e termina no fim do trimestre (fronteira
# 03:00 UTC, a mesma da temporada legada 2026-Q4). T2, T3, ... avançam três
# meses a partir desse marco, sempre emendando no ends_at anterior.
FIRST_SHORT_SEASON_ENDS_AT = datetime(2027, 4, 1, 3, 0, tzinfo=UTC)
SHORT_SEASON_TRACK_VERSION = 2


class SeasonError(Exception):
    """Erro de temporada."""


class SeasonNotFound(SeasonError):
    """Nenhuma temporada ativa."""


class XpConflict(SeasonError):
    """Chave de idempotência reutilizada com efeito diferente."""


def level_for(
    xp_total: int,
    *,
    xp_per_level: int = XP_PER_LEVEL,
    max_level: int = MAX_LEVEL,
    thresholds: Sequence[int] | None = None,
) -> int:
    """Nível do XP total. Sem regra explícita, usa o formato legado.

    Com ``thresholds`` (limiares proporcionais da temporada), o nível é a
    quantidade de degraus cujo XP exigido já foi atingido.
    """

    total = max(0, xp_total)
    if thresholds is not None:
        return bisect_right(thresholds, total)
    return min(max_level, total // max(1, xp_per_level))


def xp_for_level(
    level: int,
    *,
    xp_per_level: int = XP_PER_LEVEL,
    max_level: int = MAX_LEVEL,
    thresholds: Sequence[int] | None = None,
) -> int:
    if thresholds is not None:
        if level <= 0:
            return 0
        if level >= len(thresholds):
            return thresholds[-1]
        return thresholds[level - 1]
    return min(level, max_level) * xp_per_level


def level_thresholds(rules: SeasonRules | None) -> tuple[int, ...]:
    """XP exigido de cada nível, do 1 ao último.

    A trilha legada (``rules`` ausente) mantém 150 XP por nível até 4.500. Com
    ``season_rules`` os degraus são proporcionais ao total e fecham exatamente
    no último nível: ``round_half_up(k * total_xp / levels_count)``, forçando o
    último degrau a ``total_xp``. Para 11 níveis e 2.400 XP a lista é
    ``(218, 436, 655, 873, 1091, 1309, 1527, 1745, 1964, 2182, 2400)``.
    """

    if rules is None:
        return tuple(XP_PER_LEVEL * level for level in range(1, MAX_LEVEL + 1))
    total = max(1, rules.total_xp)
    count = max(1, rules.levels_count)
    return tuple(
        total if level == count else (level * total + count // 2) // count
        for level in range(1, count + 1)
    )


def rules_for(session: Session, season: Season) -> SeasonRules | None:
    """Regra de progressão da temporada; ``None`` na trilha legada."""

    return session.get(SeasonRules, season.id)


def progress_rules(rules: SeasonRules | None) -> tuple[int, int]:
    """(XP por nível, total de níveis) efetivos da temporada."""

    if rules is None:
        return XP_PER_LEVEL, MAX_LEVEL
    return max(1, rules.total_xp // rules.levels_count), rules.levels_count


def daily_cap_for(rules: SeasonRules | None) -> int:
    """Teto diário de XP da temporada, com o legado como fallback."""

    return rules.daily_xp_cap if rules is not None else DAILY_XP_CAP


def short_season_number(code: str) -> int | None:
    """Número de uma temporada ``T{n}`` (T1, T2, ...); ``None`` se não for."""

    if len(code) < 2 or code[0] != "T":
        return None
    digits = code[1:]
    if not (digits.isascii() and digits.isdigit()) or digits.startswith("0"):
        return None
    return int(digits)


def ensure_season_rules(session: Session, season: Season) -> SeasonRules | None:
    """Garante a regra da trilha curta nas temporadas do novo formato.

    Idempotente. Toda temporada ``T{n}`` recebe a regra curta (11 níveis,
    2.400 XP, teto de 500), mesmo quando começa antes de 2027 (T1 antecipada).
    Temporadas legadas que começam antes de 2027 continuam sem linha de
    ``season_rules`` e preservam a trilha de 30 níveis e o teto de 1.000.
    """

    rules = rules_for(session, season)
    if rules is not None:
        return rules
    if (
        short_season_number(season.code) is None
        and ensure_utc(season.starts_at) < SEASON_RULES_V2_FROM
    ):
        return None
    try:
        with session.begin_nested():
            rules = SeasonRules(
                season_id=season.id,
                daily_xp_cap=SHORT_TRACK_DAILY_XP_CAP,
                total_xp=SHORT_TRACK_TOTAL_XP,
                levels_count=SHORT_TRACK_LEVELS,
            )
            session.add(rules)
    except IntegrityError:
        return rules_for(session, season)
    return rules


def tier_for(level: int, *, rules: SeasonRules | None = None) -> str:
    """Divisão de exibição do nível, com cortes proporcionais na trilha curta.

    A trilha legada mantém 10/20 (prata/ouro); a de 11 níveis usa 4/8, para que
    os níveis 1–3 sejam bronze, 4–7 prata e 8–11 ouro. O formato histórico de
    8 níveis preserva os cortes 3/6.
    """

    if rules is not None and rules.levels_count == SHORT_TRACK_LEVELS:
        tiers = SHORT_TRACK_TIERS
    elif rules is not None and rules.levels_count == SHORT_TRACK_V1_LEVELS:
        tiers = SHORT_TRACK_TIERS_V1
    else:
        tiers = TIERS
    for floor, name in tiers:
        if level >= floor:
            return name
    return tiers[-1][1]


def week_start(moment: datetime) -> date:
    return moment.date() - timedelta(days=moment.isoweekday() - 1)


def quarter_bounds(now: datetime) -> tuple[int, datetime, datetime]:
    quarter = (now.month - 1) // 3 + 1
    start_month = 3 * (quarter - 1) + 1
    starts = datetime(now.year, start_month, 1, tzinfo=UTC)
    if start_month == 10:
        ends = datetime(now.year + 1, 1, 1, tzinfo=UTC)
    else:
        ends = datetime(now.year, start_month + 3, 1, tzinfo=UTC)
    return quarter, starts, ends


def _add_months(moment: datetime, months: int) -> datetime:
    month_index = moment.month - 1 + months
    year = moment.year + month_index // 12
    month = month_index % 12 + 1
    return moment.replace(year=year, month=month)


def _short_season_ends_at(number: int) -> datetime:
    return _add_months(FIRST_SHORT_SEASON_ENDS_AT, 3 * (number - 1))


def _short_seasons(session: Session) -> list[tuple[int, Season]]:
    pairs: list[tuple[int, Season]] = []
    for season in session.scalars(select(Season)).all():
        number = short_season_number(season.code)
        if number is not None:
            pairs.append((number, season))
    pairs.sort(key=lambda item: item[0])
    return pairs


def _ensure_short_season(
    session: Session,
    number: int,
    *,
    starts_at: datetime,
    ends_at: datetime,
) -> Season:
    code = f"T{number}"
    season = session.scalars(select(Season).where(Season.code == code)).first()
    if season is not None:
        ensure_season_rules(session, season)
        return season
    season = Season(
        code=code,
        starts_at=starts_at,
        ends_at=ends_at,
        status="active",
        track_version=SHORT_SEASON_TRACK_VERSION,
    )
    session.add(season)
    session.flush()
    ensure_season_rules(session, season)
    return season


def _legacy_season_for(session: Session, moment: datetime) -> Season:
    quarter, starts, ends = quarter_bounds(moment)
    code = f"{moment.year}-Q{quarter}"
    season = session.scalars(select(Season).where(Season.code == code)).first()
    if season is not None:
        ensure_season_rules(session, season)
        return season
    season = Season(code=code, starts_at=starts, ends_at=ends, status="active")
    session.add(season)
    session.flush()
    ensure_season_rules(session, season)
    return season


def seed_current_season(session: Session, now: datetime | None = None) -> Season:
    """Garante a temporada corrente e suas regras. Idempotente.

    A era legada (YYYY-QN até 2026-Q4) é preservada enquanto o momento cai
    nela. A partir de 2027, ou quando uma temporada ``T{n}`` já cobre o
    momento (inclusive T1 antecipada), a temporada corrente é a ``T{n}``;
    depois que a última ``T{n}`` vence, a próxima é ``T{n+1}``, começando em
    ``ends_at`` da anterior e terminando três meses depois.
    """

    moment = ensure_utc(now or utcnow())

    # 1. Temporada ativa que já cobre o momento: Tn tem prioridade sobre a
    # legada, pois T1 pode começar antes de 2027 por virada antecipada.
    covering = list(
        session.scalars(
            select(Season)
            .where(
                Season.status == "active",
                Season.starts_at <= moment,
                Season.ends_at > moment,
            )
            .order_by(Season.starts_at.desc())
        ).all()
    )
    for season in covering:
        if short_season_number(season.code) is not None:
            ensure_season_rules(session, season)
            return season
    for season in covering:
        ensure_season_rules(session, season)
        return season

    # 2. Antes da era nova, nenhuma T cobre o momento: mantém YYYY-QN legado.
    if moment < SEASON_RULES_V2_FROM:
        return _legacy_season_for(session, moment)

    # 3. Era Tn: avança sequencialmente a partir da última T existente.
    short = _short_seasons(session)
    if short:
        number, latest = short[-1]
        if moment < ensure_utc(latest.starts_at):
            ensure_season_rules(session, latest)
            return latest
        while ensure_utc(latest.ends_at) <= moment:
            starts_at = ensure_utc(latest.ends_at)
            number += 1
            latest = _ensure_short_season(
                session,
                number,
                starts_at=starts_at,
                ends_at=_add_months(starts_at, 3),
            )
        ensure_season_rules(session, latest)
        return latest

    # 4. Primeira Tn: T1 começa no fim da última legada (ou no marco nominal)
    # e termina em FIRST_SHORT_SEASON_ENDS_AT.
    legacy = next(
        (
            season
            for season in session.scalars(select(Season).order_by(Season.ends_at.desc())).all()
            if short_season_number(season.code) is None
        ),
        None,
    )
    legacy_ends = ensure_utc(legacy.ends_at) if legacy is not None else None
    if legacy_ends is not None and legacy_ends < FIRST_SHORT_SEASON_ENDS_AT:
        starts_at = legacy_ends
    else:
        starts_at = _add_months(FIRST_SHORT_SEASON_ENDS_AT, -3)
    number = 1
    latest = _ensure_short_season(
        session,
        number,
        starts_at=starts_at,
        ends_at=FIRST_SHORT_SEASON_ENDS_AT,
    )
    while ensure_utc(latest.ends_at) <= moment:
        starts_at = ensure_utc(latest.ends_at)
        number += 1
        latest = _ensure_short_season(
            session,
            number,
            starts_at=starts_at,
            ends_at=_add_months(starts_at, 3),
        )
    ensure_season_rules(session, latest)
    return latest


def active_season(session: Session, now: datetime) -> Season:
    season = session.scalars(
        select(Season)
        .where(
            Season.status == "active",
            Season.starts_at <= now,
            Season.ends_at > now,
        )
        .order_by(Season.starts_at.desc())
        .limit(1)
    ).first()
    if season is None:
        raise SeasonNotFound
    return season


def close_expired_season(session: Session, now: datetime | None = None) -> Season | None:
    """Fecha a temporada vencida e abre a do trimestre seguinte.

    O reset da divisão é suave: o rating interno persiste e a nova temporada
    começa com contagem de colocação zerada (ADR 0045 §1.6). Desde a fase D do
    OP (ADR 0092 §2.7), o mesmo fechamento aplica a regressão de 25% do MMR e
    zera o OP da nova temporada, sem apagar o histórico.
    """

    moment = now or utcnow()
    # A trava serializa dois workers de fechamento e conversa com a trava de
    # temporada usada pela finalização de partida (OpService.apply_match).
    active = list(
        session.scalars(select(Season).where(Season.status == "active").with_for_update())
    )
    expired = [item for item in active if ensure_utc(item.ends_at) <= moment]
    if not expired:
        return None
    closed = expired[0]
    closed.status = "closed"
    following = seed_current_season(session, moment)
    seed_season_track(session, following)
    session.flush()
    _record_season_closed(session, closed, following, moment)
    # Import local: o serviço de OP lê a temporada ativa deste módulo.
    from app.modules.op.service import OpService

    OpService(session).reset_season(
        previous_season_id=closed.id,
        season_id=following.id,
        now=moment,
    )
    session.flush()
    return following


@dataclass(frozen=True)
class SeasonStartResult:
    """Resultado de uma virada forçada/antecipada de temporada."""

    season: Season
    created: bool
    closed_codes: tuple[str, ...]


def start_short_season(
    session: Session,
    code: str,
    *,
    now: datetime | None = None,
) -> SeasonStartResult:
    """Inicia uma temporada ``T{n}`` de forma forçada (virada antecipada).

    Fecha as temporadas ativas (mesmo antes de ``ends_at``) com o mesmo
    fechamento de ``close_expired_season`` (evento ``season.closed``, snapshot
    de troféus de clã e reset de OP/MMR via ``OpService.reset_season``), cria
    a ``T{n}`` com ``starts_at=now``, ``ends_at`` no fim do trimestre,
    ``track_version=2`` e semeia regras/trilha. Idempotente: se a temporada já
    existe, apenas garante status ativo, regras, trilha e versão.
    """

    number = short_season_number(code)
    if number is None:
        raise SeasonError("invalid_season_code")
    normalized = f"T{number}"
    moment = ensure_utc(now or utcnow())

    existing = session.scalars(
        select(Season).where(Season.code == normalized).with_for_update()
    ).first()
    if existing is not None:
        if existing.status != "active":
            other_active = session.scalars(
                select(Season.id).where(
                    Season.status == "active",
                    Season.id != existing.id,
                )
            ).first()
            if other_active is not None:
                raise SeasonError("season_conflict")
            existing.status = "active"
        existing.track_version = SHORT_SEASON_TRACK_VERSION
        ensure_season_rules(session, existing)
        seed_season_track(session, existing)
        session.flush()
        return SeasonStartResult(season=existing, created=False, closed_codes=())

    active = list(
        session.scalars(
            select(Season)
            .where(Season.status == "active")
            .order_by(Season.starts_at.asc())
            .with_for_update()
        )
    )
    for item in active:
        active_number = short_season_number(item.code)
        if active_number is not None and active_number >= number:
            raise SeasonError("season_conflict")

    ends_at = _short_season_ends_at(number)
    if moment >= ends_at:
        raise SeasonError("season_window_elapsed")

    season = Season(
        code=normalized,
        starts_at=moment,
        ends_at=ends_at,
        status="active",
        track_version=SHORT_SEASON_TRACK_VERSION,
    )
    session.add(season)
    for item in active:
        item.status = "closed"
    session.flush()
    ensure_season_rules(session, season)
    seed_season_track(session, season)
    session.flush()

    # Imports locais para evitar ciclo entre temporada, OP e clãs.
    from app.modules.clans.service import snapshot_season
    from app.modules.op.service import OpService

    closed_codes: list[str] = []
    for item in active:
        closed_codes.append(item.code)
        _record_season_closed(session, item, season, moment)
        snapshot_season(session, item.id)
        OpService(session).reset_season(
            previous_season_id=item.id,
            season_id=season.id,
            now=moment,
        )
    session.flush()
    return SeasonStartResult(
        season=season,
        created=True,
        closed_codes=tuple(closed_codes),
    )


def _season_close_metadata(
    session: Session, closed: Season, following: Season, moment: datetime
) -> dict[str, object]:
    """Agregados do fechamento, sem PII: só contagens e somas por temporada."""

    participants = session.scalar(
        select(func.count())
        .select_from(SeasonProgress)
        .where(SeasonProgress.season_id == closed.id)
    )
    xp_total = session.scalar(
        select(func.coalesce(func.sum(SeasonProgress.xp_total), 0)).where(
            SeasonProgress.season_id == closed.id
        )
    )
    claims = session.scalar(
        select(func.count()).select_from(SeasonClaim).where(SeasonClaim.season_id == closed.id)
    )
    free_tickets = session.scalar(
        select(func.coalesce(func.sum(SeasonTrackLevel.free_tickets), 0))
        .select_from(SeasonClaim)
        .join(
            SeasonTrackLevel,
            and_(
                SeasonTrackLevel.season_id == SeasonClaim.season_id,
                SeasonTrackLevel.level == SeasonClaim.level,
            ),
        )
        .where(SeasonClaim.season_id == closed.id)
    )
    return {
        "season": closed.code,
        "starts_at": ensure_utc(closed.starts_at).isoformat(),
        "ends_at": ensure_utc(closed.ends_at).isoformat(),
        "closed_at": ensure_utc(moment).isoformat(),
        "participants": int(participants or 0),
        "xp_total": int(xp_total or 0),
        "claims": int(claims or 0),
        "free_tickets": int(free_tickets or 0),
        "following_season": following.code,
    }


def _record_season_closed(
    session: Session, closed: Season, following: Season, moment: datetime
) -> None:
    record_event(
        session,
        "season.closed",
        ref_type="season",
        ref_id=closed.id,
        occurred_at=moment,
        metadata=_season_close_metadata(session, closed, following, moment),
        source="worker",
        dedupe_key=f"season.closed:{closed.id}",
    )


def progress_for(session: Session, user_id: uuid.UUID, season: Season) -> SeasonProgress:
    record = session.get(SeasonProgress, (user_id, season.id))
    if record is None:
        record = SeasonProgress(user_id=user_id, season_id=season.id, xp_total=0, level=0)
        session.add(record)
        session.flush()
    return record


def get_progress(session: Session, user_id: uuid.UUID, season: Season) -> SeasonProgress | None:
    """Leitura sem criar linha: a projeção nasce no primeiro XP."""

    return session.get(SeasonProgress, (user_id, season.id))


def xp_day(moment: datetime) -> date:
    """Dia de calendário do produto (America/Sao_Paulo) para o teto diário."""

    return ensure_utc(moment).astimezone(XP_DAY_ZONE).date()


def _xp_day_bounds(day: date) -> tuple[datetime, datetime]:
    starts = datetime.combine(day, time.min, tzinfo=XP_DAY_ZONE).astimezone(UTC)
    ends = datetime.combine(day + timedelta(days=1), time.min, tzinfo=XP_DAY_ZONE).astimezone(UTC)
    return starts, ends


def daily_xp_earned(
    session: Session,
    *,
    user_id: uuid.UUID,
    season: Season,
    day: date,
) -> int:
    """XP já creditado no dia, somado do ledger append-only."""

    starts, ends = _xp_day_bounds(day)
    total = session.scalar(
        select(func.coalesce(func.sum(XpEvent.amount), 0)).where(
            XpEvent.user_id == user_id,
            XpEvent.season_id == season.id,
            XpEvent.created_at >= starts,
            XpEvent.created_at < ends,
        )
    )
    return int(total or 0)


def _record_xp_capped(
    session: Session,
    *,
    user_id: uuid.UUID,
    season: Season,
    day: date,
    xp_gross: int,
    xp_credited: int,
    cap: int,
    source: str,
    occurred_at: datetime,
) -> None:
    """Registra uma única vez por jogador/temporada/dia que o teto foi batido."""

    record_event(
        session,
        "xp.capped",
        user_id=user_id,
        ref_type="season",
        ref_id=season.id,
        occurred_at=occurred_at,
        metadata={
            "day": day.isoformat(),
            "season": season.code,
            "xp_gross": xp_gross,
            "xp_credited": xp_credited,
            "cap": cap,
            "source": source,
        },
        dedupe_key=f"xp.capped:{season.id}:{user_id}:{day.isoformat()}",
    )


def award_xp(
    session: Session,
    *,
    user_id: uuid.UUID,
    season: Season,
    amount: int,
    source: str,
    idempotency_key: str,
    ref_type: str | None = None,
    ref_id: uuid.UUID | None = None,
    now: datetime | None = None,
) -> SeasonProgress:
    """Credita XP uma única vez por chave e atualiza a projeção.

    O teto diário da temporada (``season_rules.daily_xp_cap``, ou o legado
    ``DAILY_XP_CAP``) limita o XP creditado; o excedente não vira linha em
    ``xp_events`` e a primeira tentativa acima do teto emite ``xp.capped`` com o
    bruto e o creditado do dia. ``admin`` fica fora do teto.
    """

    if amount <= 0:
        raise SeasonError("amount_invalid")
    rules = rules_for(session, season)
    cap = daily_cap_for(rules)
    thresholds = level_thresholds(rules)
    moment = ensure_utc(now or utcnow())
    existing = session.scalars(
        select(XpEvent).where(XpEvent.idempotency_key == idempotency_key)
    ).first()
    if existing is not None:
        if existing.user_id != user_id:
            raise XpConflict("idempotency_key_reused")
        if existing.amount == amount:
            return progress_for(session, user_id, season)
        # Retry de um crédito que foi parcialmente barrado pelo teto: não é
        # conflito, porque o valor persistido é o creditado, não o solicitado.
        if (
            existing.amount < amount
            and source not in XP_CAP_EXEMPT_SOURCES
            and daily_xp_earned(
                session,
                user_id=user_id,
                season=season,
                day=xp_day(moment),
            )
            >= cap
        ):
            return progress_for(session, user_id, season)
        raise XpConflict("idempotency_key_reused")

    record = progress_for(session, user_id, season)
    day = xp_day(moment)
    credited = amount
    if source not in XP_CAP_EXEMPT_SOURCES:
        earned = daily_xp_earned(session, user_id=user_id, season=season, day=day)
        remaining = max(0, cap - earned)
        credited = min(amount, remaining)
        if credited < amount:
            _record_xp_capped(
                session,
                user_id=user_id,
                season=season,
                day=day,
                xp_gross=earned + amount,
                xp_credited=earned + credited,
                cap=cap,
                source=source,
                occurred_at=moment,
            )

    if credited > 0:
        session.add(
            XpEvent(
                user_id=user_id,
                season_id=season.id,
                source=source,
                amount=credited,
                ref_type=ref_type,
                ref_id=ref_id,
                idempotency_key=idempotency_key,
                created_at=moment,
            )
        )
        record.xp_total += credited
        record.level = level_for(record.xp_total, thresholds=thresholds)
    try:
        session.flush()
    except IntegrityError as exc:
        raise XpConflict("idempotency_key_reused") from exc
    return record


def streak_for(session: Session, user_id: uuid.UUID) -> WinStreak:
    record = session.get(WinStreak, user_id)
    if record is None:
        record = WinStreak(user_id=user_id, current_wins=0, best_wins=0)
        session.add(record)
        session.flush()
    return record


def effective_streak(record: WinStreak, today: datetime) -> int:
    """A semana corrente ainda aberta não zera; uma semana inteira sem jogar, sim."""

    if record.last_match_week is None:
        return 0
    current_week = week_start(today)
    if record.last_match_week < current_week - timedelta(days=7):
        return 0
    return record.current_wins


def record_match_result(
    session: Session,
    user_id: uuid.UUID,
    *,
    match_id: uuid.UUID,
    won: bool,
    played_at: datetime,
) -> WinStreak:
    """Atualiza a streak: vitória soma, empate/derrota zeram, semana vazia zera."""

    record = streak_for(session, user_id)
    if record.last_match_id == match_id:
        return record
    week = week_start(played_at)
    if record.last_match_week is not None and record.last_match_week < week - timedelta(days=7):
        record.current_wins = 0
    if won:
        record.current_wins += 1
        record.best_wins = max(record.best_wins, record.current_wins)
    else:
        record.current_wins = 0
    record.last_match_week = week
    record.last_match_id = match_id
    session.flush()
    return record


# -- trilha, itens e insígnias (14D.8) -----------------------------------

# Sete itens por temporada, distribuídos pela trilha (ADR 0043 §5).
TRACK_ITEMS: tuple[tuple[int, str, str, str, str], ...] = (
    (4, "q4_emote_joinha", "Emote Joinha", "emote", "free"),
    (8, "q4_headband", "Faixa de Cabeça", "accessory", "free"),
    (12, "q4_entry_bolt", "Ícone Relâmpago", "entry_icon", "pass"),
    (17, "q4_emote_clap", "Emote Palmas", "emote", "free"),
    (21, "q4_lobby_smoke", "Entrada Fumaça", "lobby_animation", "pass"),
    (26, "q4_glasses", "Óculos Escuros", "accessory", "pass"),
    (30, "q4_badge_season", "Insígnia da Temporada", "badge", "free"),
)

FREE_TICKET_LEVELS = (5, 10, 15, 20, 25, 30)
LOBBY_KEY_LEVELS = (12, 20, 28)

# Itens da trilha nova (11 níveis, temporadas T1 em diante): cards reais de perfil
# (categoria ``card``) e a insígnia de fundador. A arte é resolvida pelo mobile
# a partir de ``item_code``/``artwork_ref``. Ordem canônica dos cards = ordem
# de exibição no seletor de perfil.
SHORT_TRACK_ITEMS: tuple[tuple[str, str, str, str], ...] = (
    ("card_basquete", "Card Basquete", "card", "cards/basquete"),
    ("card_praia_sunset", "Card Praia Sunset", "card", "cards/praia-sunset"),
    ("card_futebol", "Card Futebol", "card", "cards/futebol"),
    ("card_ceu_branco", "Card Céu Branco", "card", "cards/ceu-branco"),
    ("card_volei", "Card Vôlei", "card", "cards/volei"),
    ("card_ceu_preto", "Card Céu Preto", "card", "cards/ceu-preto"),
    ("badge_fundador", "Insígnia Fundador", "badge", "insignias/fundador"),
)

# Ordem fechada pelo dono (2026-12-15): cada linha é
# (item_code, track, ingressos grátis, chaves de lobby) do nível 1 ao 11.
# Cards pagos: níveis 3, 7, 9 e 10; sem ingressos grátis nesta trilha.
SHORT_TRACK_REWARDS: tuple[tuple[str | None, str, int, int], ...] = (
    (None, "free", 0, 1),  # N1: 1 chave
    ("card_basquete", "free", 0, 0),  # N2: Card Basquete
    ("card_praia_sunset", "pass", 0, 0),  # N3: Card Praia Sunset (passe)
    (None, "free", 0, 1),  # N4: 1 chave
    ("card_futebol", "free", 0, 0),  # N5: Card Futebol
    (None, "free", 0, 1),  # N6: 1 chave
    ("card_ceu_branco", "pass", 0, 0),  # N7: Card Céu Branco (passe)
    ("card_volei", "free", 0, 0),  # N8: Card Vôlei
    (None, "pass", 0, 2),  # N9: 2 chaves (passe)
    ("card_ceu_preto", "pass", 0, 0),  # N10: Card Céu Preto (passe)
    ("badge_fundador", "free", 0, 0),  # N11: Insígnia Fundador
)
FOUNDER_BADGE_CODE = "fundador"
FOUNDER_BADGE_NAME = "Fundador"
FOUNDER_ITEM_CODE = "badge_fundador"
MAX_EQUIPPED_BADGES = 3


class ClaimError(SeasonError):
    """Recompensa indisponível ou já reivindicada."""


def ensure_badge(
    session: Session,
    *,
    code: str,
    name: str,
    kind: str,
    season_id: uuid.UUID | None = None,
    artwork_ref: str | None = None,
) -> Badge:
    """Cria a insígnia sob demanda e devolve a existente pelo código. Idempotente.

    O INSERT roda em savepoint: se outra transação criar o mesmo ``code`` entre
    o select e o insert, o erro de unicidade desfaz só o savepoint e a leitura
    seguinte devolve a insígnia vencedora.
    """

    badge = session.scalars(select(Badge).where(Badge.code == code)).first()
    if badge is not None:
        return badge
    try:
        with session.begin_nested():
            badge = Badge(
                code=code,
                name=name,
                kind=kind,
                season_id=season_id,
                artwork_ref=artwork_ref,
            )
            session.add(badge)
    except IntegrityError:
        current = session.scalars(select(Badge).where(Badge.code == code)).first()
        if current is None:
            raise
        return current
    return badge


def season_badge_code(season: Season) -> str:
    return f"season_{season.code.lower().replace('-', '_')}"


def honored_badge_code(season: Season) -> str:
    return f"honored_{season.code.lower().replace('-', '_')}"


def season_badge(session: Session, season: Season) -> Badge:
    code = season_badge_code(season)
    return ensure_badge(
        session,
        code=code,
        name=f"Temporada {season.code}",
        kind="season",
        season_id=season.id,
        artwork_ref=f"placeholder/{code}",
    )


def honored_badge(session: Session, season: Season) -> Badge:
    """Insígnia O Honrado da temporada: criada só quando alguém é elegível."""

    return ensure_badge(
        session,
        code=honored_badge_code(season),
        name="O Honrado",
        kind="season",
        season_id=season.id,
        artwork_ref="insignias/o-honrado",
    )


def seed_season_track(session: Session, season: Season) -> None:
    """Cria itens, insígnia e os degraus da temporada. Idempotente.

    Temporadas com ``season_rules.levels_count = 11`` recebem a trilha nova
    (limiares proporcionais fechando em 2.400, cards reais e insígnia de
    fundador); as demais preservam a trilha legada de 30 níveis e 150 XP por
    nível com os itens ``q4_*``.
    """

    rules = ensure_season_rules(session, season)
    new_track = rules is not None and rules.levels_count == SHORT_TRACK_LEVELS

    existing_items = set(session.scalars(select(SeasonItem.code)).all())
    for _level, code, name, category, _track in TRACK_ITEMS:
        if code in existing_items:
            continue
        session.add(
            SeasonItem(
                season_id=season.id,
                code=code,
                name=name,
                category=category,
                artwork_ref=f"placeholder/{code}",
            )
        )
    if new_track:
        for code, name, category, artwork_ref in SHORT_TRACK_ITEMS:
            if code in existing_items:
                continue
            session.add(
                SeasonItem(
                    season_id=season.id,
                    code=code,
                    name=name,
                    category=category,
                    artwork_ref=artwork_ref,
                )
            )
    session.flush()

    season_badge(session, season)

    if new_track:
        assert rules is not None
        rewards = list(SHORT_TRACK_REWARDS)
        levels_count = SHORT_TRACK_LEVELS
        thresholds = level_thresholds(rules)
    else:
        items_by_level = {level: (code, track) for level, code, _n, _c, track in TRACK_ITEMS}
        rewards = []
        for level in range(1, MAX_LEVEL + 1):
            entry = items_by_level.get(level)
            rewards.append(
                (
                    entry[0] if entry else None,
                    entry[1] if entry else "free",
                    1 if level in FREE_TICKET_LEVELS else 0,
                    1 if level in LOBBY_KEY_LEVELS else 0,
                )
            )
        levels_count = MAX_LEVEL
        thresholds = level_thresholds(None)

    existing_levels = set(
        session.execute(
            select(SeasonTrackLevel.level).where(SeasonTrackLevel.season_id == season.id)
        ).all()
    )
    for level in range(1, levels_count + 1):
        if (level,) in existing_levels:
            continue
        item_code, track_value, free_tickets, lobby_keys = rewards[level - 1]
        session.add(
            SeasonTrackLevel(
                season_id=season.id,
                level=level,
                xp_required=thresholds[level - 1],
                item_code=item_code,
                free_tickets=free_tickets,
                lobby_keys=lobby_keys,
                track=track_value,
            )
        )
    session.flush()


def track_for(session: Session, season: Season) -> list[SeasonTrackLevel]:
    return list(
        session.scalars(
            select(SeasonTrackLevel)
            .where(SeasonTrackLevel.season_id == season.id)
            .order_by(SeasonTrackLevel.level.asc())
        ).all()
    )


def claimed_levels(session: Session, user_id: uuid.UUID, season: Season) -> set[int]:
    return {
        row[0]
        for row in session.execute(
            select(SeasonClaim.level).where(
                SeasonClaim.user_id == user_id,
                SeasonClaim.season_id == season.id,
            )
        ).all()
    }


def claim_level(
    session: Session,
    *,
    user_id: uuid.UUID,
    season: Season,
    level: int,
    has_pass: bool = False,
) -> tuple[SeasonClaim, str | None, int]:
    """Reivindica a recompensa do nível. Idempotente por (usuário, temporada, nível)."""

    row = session.get(SeasonTrackLevel, (season.id, level))
    if row is None:
        raise ClaimError("level_not_found")

    existing = session.get(SeasonClaim, (user_id, season.id, level))
    if existing is not None:
        return existing, row.item_code, row.free_tickets

    progress = get_progress(session, user_id, season)
    xp_total = progress.xp_total if progress else 0
    if xp_total < row.xp_required:
        raise ClaimError("level_locked")
    if row.track == "pass" and not has_pass:
        raise ClaimError("pass_required")

    claim = SeasonClaim(user_id=user_id, season_id=season.id, level=level)
    session.add(claim)
    rules = rules_for(session, season)
    new_track = rules is not None and rules.levels_count == SHORT_TRACK_LEVELS

    if row.item_code:
        item = session.scalars(select(SeasonItem).where(SeasonItem.code == row.item_code)).first()
        if item is not None and item.category == "badge":
            badge: Badge | None
            if item.code == FOUNDER_ITEM_CODE:
                badge = ensure_badge(
                    session,
                    code=FOUNDER_BADGE_CODE,
                    name=FOUNDER_BADGE_NAME,
                    kind="founder",
                    artwork_ref="insignias/fundador",
                )
            else:
                badge = session.scalars(
                    select(Badge).where(Badge.code == season_badge_code(season))
                ).first()
            if badge is not None:
                award_badge(session, user_id=user_id, badge=badge)
        elif item is not None:
            already = session.scalars(
                select(PlayerItem).where(
                    PlayerItem.user_id == user_id,
                    PlayerItem.item_code == item.code,
                )
            ).first()
            if already is None:
                session.add(PlayerItem(user_id=user_id, item_code=item.code, season_id=season.id))

    if row.free_tickets:
        grant(
            session,
            user_id,
            row.free_tickets,
            source="free_level",
            idempotency_key=f"free_level:{season.id}:{level}:{user_id}",
            ref_type="season_level",
            ref_id=season.id,
            expires_at=ensure_utc(season.ends_at),
        )

    # Na trilha nova, os níveis ``free`` concedem suas chaves sem exigir passe;
    # os níveis ``pass`` já passaram pela validação de passe acima. A trilha
    # legada (2026-Q4 e anteriores) mantém a regra antiga: chave só com passe.
    keys_granted = 0
    if row.lobby_keys and (has_pass or (new_track and row.track == "free")):
        keys_granted = row.lobby_keys
        for _ in range(keys_granted):
            grant_lobby_key(
                session,
                user_id=user_id,
                source="pass",
                season_id=season.id,
                source_ref=f"level:{level}",
                expires_at=ensure_utc(season.ends_at),
            )

    record_event(
        session,
        "claim.granted",
        user_id=user_id,
        ref_type="season",
        ref_id=season.id,
        metadata={
            "season": season.code,
            "track": row.track,
            "level": level,
            "item_code": row.item_code,
            "free_tickets": row.free_tickets,
            "lobby_keys": keys_granted,
        },
        dedupe_key=f"claim.granted:{user_id}:{season.id}:{level}",
    )
    session.flush()
    return claim, row.item_code, row.free_tickets


def award_badge(session: Session, *, user_id: uuid.UUID, badge: Badge) -> PlayerBadge:
    existing = session.scalars(
        select(PlayerBadge).where(
            PlayerBadge.user_id == user_id,
            PlayerBadge.badge_id == badge.id,
        )
    ).first()
    if existing is not None:
        return existing
    try:
        with session.begin_nested():
            record = PlayerBadge(user_id=user_id, badge_id=badge.id)
            session.add(record)
    except IntegrityError:
        current = session.scalars(
            select(PlayerBadge).where(
                PlayerBadge.user_id == user_id,
                PlayerBadge.badge_id == badge.id,
            )
        ).first()
        if current is None:
            raise
        return current
    return record


def equip_badge(
    session: Session,
    *,
    user_id: uuid.UUID,
    badge_id: uuid.UUID,
    slot: int,
) -> PlayerBadge:
    """Equipa a insígnia em um dos três espaços do perfil."""

    if not 1 <= slot <= MAX_EQUIPPED_BADGES:
        raise ClaimError("slot_invalid")
    record = session.scalars(
        select(PlayerBadge).where(
            PlayerBadge.user_id == user_id,
            PlayerBadge.badge_id == badge_id,
        )
    ).first()
    if record is None:
        raise ClaimError("badge_not_owned")

    occupied = session.scalars(
        select(PlayerBadge).where(
            PlayerBadge.user_id == user_id,
            PlayerBadge.equipped_slot == slot,
            PlayerBadge.badge_id != badge_id,
        )
    ).first()
    if occupied is not None:
        occupied.equipped_slot = None
    record.equipped_slot = slot
    session.flush()
    return record


def unequip_badge(session: Session, *, user_id: uuid.UUID, slot: int) -> PlayerBadge | None:
    """Libera um dos três espaços do perfil.

    Idempotente: espaço vazio (ou que nunca foi ocupado) não é erro. Um slot
    fora de 1..3 não é um espaço do perfil e responde como recurso inexistente.
    """

    if not 1 <= slot <= MAX_EQUIPPED_BADGES:
        raise ClaimError("slot_not_found")
    record = session.scalars(
        select(PlayerBadge).where(
            PlayerBadge.user_id == user_id,
            PlayerBadge.equipped_slot == slot,
        )
    ).first()
    if record is None:
        return None
    record.equipped_slot = None
    session.flush()
    return record


def list_badges(session: Session, user_id: uuid.UUID) -> list[tuple[PlayerBadge, Badge]]:
    rows = session.execute(
        select(PlayerBadge, Badge)
        .join(Badge, Badge.id == PlayerBadge.badge_id)
        .where(PlayerBadge.user_id == user_id)
        .order_by(PlayerBadge.awarded_at.desc())
    ).all()
    return [(row[0], row[1]) for row in rows]


# -- missões e gancho de partida (14D.9) ---------------------------------

# Missões semanais: alvo e XP, na ordem exibida pela API/Home.
# - ``play_two``: 2 partidas concluídas na semana (40 XP);
# - ``on_time_checkin``: check-in no horário em 1 partida (40 XP);
# - ``explore``: 1 ação de exploração — quadra nova OU 1 partida casual em
#   esporte diferente do principal (40 XP; qualquer uma das duas conclui).
# Códigos legados (``play_one``/``new_venue``) não estão mais na definição:
# linhas antigas em ``mission_progress`` são ignoradas e o reset semanal já
# cria linhas novas por ``week_start``. O XP já creditado permanece no ledger.
MISSION_DEFINITIONS: dict[str, tuple[int, int]] = {
    "play_two": (2, 40),
    "on_time_checkin": (1, 40),
    "explore": (1, 40),
}

MATCH_XP = 100
NEW_VENUE_XP = 50


def record_mission(
    session: Session,
    *,
    user_id: uuid.UUID,
    season: Season,
    week: date,
    code: str,
    now: datetime | None = None,
) -> MissionProgress | None:
    """Avança uma missão semanal e credita o XP na conclusão."""

    definition = MISSION_DEFINITIONS.get(code)
    if definition is None:
        return None
    target, xp_reward = definition
    moment = now or utcnow()

    row = session.scalar(
        select(MissionProgress)
        .where(
            MissionProgress.user_id == user_id,
            MissionProgress.season_id == season.id,
            MissionProgress.week_start == week,
            MissionProgress.mission_code == code,
        )
        .with_for_update()
    )
    if row is None:
        row = MissionProgress(
            user_id=user_id,
            season_id=season.id,
            week_start=week,
            mission_code=code,
            progress=0,
        )
        try:
            with session.begin_nested():
                session.add(row)
                session.flush()
        except IntegrityError:
            # Outra transação criou a linha no mesmo instante: relê com lock.
            row = session.scalar(
                select(MissionProgress)
                .where(
                    MissionProgress.user_id == user_id,
                    MissionProgress.season_id == season.id,
                    MissionProgress.week_start == week,
                    MissionProgress.mission_code == code,
                )
                .with_for_update()
            )
            if row is None:
                raise
    if row.completed_at is not None:
        return row

    row.progress = min(row.progress + 1, target)
    if row.progress >= target:
        row.completed_at = moment
        award_xp(
            session,
            user_id=user_id,
            season=season,
            amount=xp_reward,
            source="mission",
            idempotency_key=f"mission:{season.id}:{week.isoformat()}:{code}:{user_id}",
            ref_type="mission",
            ref_id=season.id,
        )
    session.flush()
    return row


def award_match_xp(
    session: Session,
    *,
    user_id: uuid.UUID,
    season: Season,
    booking_id: uuid.UUID,
) -> SeasonProgress:
    """100 XP por partida concluída. Idempotente por reserva e jogador."""

    return award_xp(
        session,
        user_id=user_id,
        season=season,
        amount=MATCH_XP,
        source="match",
        idempotency_key=f"match:{booking_id}:{user_id}",
        ref_type="booking",
        ref_id=booking_id,
    )


def award_new_venue_xp(
    session: Session,
    *,
    user_id: uuid.UUID,
    season: Season,
    space_id: uuid.UUID,
) -> SeasonProgress:
    """50 XP pela primeira partida em uma quadra. Idempotente por quadra."""

    return award_xp(
        session,
        user_id=user_id,
        season=season,
        amount=NEW_VENUE_XP,
        source="new_venue",
        idempotency_key=f"venue:{space_id}:{user_id}",
        ref_type="venue",
        ref_id=space_id,
    )


def missions_for(
    session: Session, *, user_id: uuid.UUID, season: Season, week: date
) -> list[MissionProgress]:
    return list(
        session.scalars(
            select(MissionProgress)
            .where(
                MissionProgress.user_id == user_id,
                MissionProgress.season_id == season.id,
                MissionProgress.week_start == week,
            )
            .order_by(MissionProgress.mission_code.asc())
        ).all()
    )
