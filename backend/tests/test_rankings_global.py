"""Ranking global por elo/OP, filtros e winrate (Q-86)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.op.models import PlayerSeasonOp
from app.modules.ratings.models import RatingAccount
from app.modules.season.models import Season
from tests.helpers_results import make_format, make_user
from tests.test_op_progression import add_ranked_match
from tests.test_ratings_api import add_account, api_client, bearer, make_user_with_token

PLACED_AT = datetime(2026, 11, 6, tzinfo=UTC)
FORBIDDEN_KEYS = {"mmr", "rating", "rating_deviation", "volatility", "trust", "rd"}


def active_season(session: Session) -> Season:
    season = session.scalars(select(Season).where(Season.status == "active")).first()
    assert season is not None
    return season


def add_placed(
    session: Session,
    user_id: uuid.UUID,
    format_id: uuid.UUID,
    *,
    elo: str = "INICIADO",
    subdivision: int | None = 4,
    op: int = 0,
    lenda: bool = False,
) -> PlayerSeasonOp:
    state = PlayerSeasonOp(
        user_id=user_id,
        format_id=format_id,
        season_id=active_season(session).id,
        elo=elo,
        subdivision=subdivision,
        op=op,
        lenda=lenda,
        placement_matches=5,
        placed_at=PLACED_AT,
    )
    session.add(state)
    session.flush()
    return state


def add_named_account(
    session: Session,
    user_id: uuid.UUID,
    format_id: uuid.UUID,
    name: str,
    *,
    rating: float = 1500.0,
) -> RatingAccount:
    return add_account(session, user_id, format_id, rating=rating, display_name=name)


def ranking(
    api: TestClient,
    token: str,
    query: str = "",
) -> dict:
    suffix = f"?{query}" if query else ""
    response = api.get(f"/api/v1/rankings{suffix}", headers=bearer(token))
    assert response.status_code == 200, response.text
    return response.json()


def test_global_ranking_has_one_entry_per_player_and_exposes_sport(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    _, token = make_user_with_token(db_session)
    _, futebol = make_format(db_session, sport_slug="futebol", team_size=5)
    _, volei = make_format(db_session, sport_slug="volei", team_size=5)

    ana = make_user(db_session)
    bia = make_user(db_session)
    caio = make_user(db_session)
    add_named_account(db_session, ana, futebol.id, "Ana")
    add_named_account(db_session, bia, futebol.id, "Bia")
    add_named_account(db_session, caio, volei.id, "Caio")
    # Ana tem dois estados; o melhor é o de maior degrau (Competidor IV),
    # mesmo com OP menor que o estado de Iniciado no vôlei.
    add_placed(db_session, ana, futebol.id, elo="COMPETIDOR", subdivision=4, op=10)
    add_placed(db_session, ana, volei.id, elo="INICIADO", subdivision=4, op=90)
    add_placed(db_session, bia, futebol.id, elo="COMPETIDOR", subdivision=4, op=50)
    add_placed(
        db_session,
        caio,
        volei.id,
        elo="LENDA",
        subdivision=None,
        op=150,
        lenda=True,
    )
    db_session.commit()

    body = ranking(api, token)
    assert body["total"] == 3
    assert body["format_id"] is None
    assert body["scope"]["global_ranking"] is True
    assert body["scope"]["season_code"] == active_season(db_session).code
    user_ids = [entry["user_id"] for entry in body["entries"]]
    assert len(user_ids) == len(set(user_ids))
    assert user_ids == [str(caio), str(bia), str(ana)]
    assert [entry["position"] for entry in body["entries"]] == [1, 2, 3]

    ana_entry = next(entry for entry in body["entries"] if entry["user_id"] == str(ana))
    assert ana_entry["format_id"] == str(futebol.id)
    assert ana_entry["sport_slug"] == "futebol"
    assert ana_entry["sport_name"] == "Futebol"
    assert ana_entry["format_name"] == "Futebol 5x5"
    assert ana_entry["elo"] == "COMPETIDOR"
    assert ana_entry["subdivision"] == 4
    assert ana_entry["op"] == 10
    assert ana_entry["winrate"] == 0.0
    assert ana_entry["matches_played"] == 0
    assert FORBIDDEN_KEYS.isdisjoint(ana_entry)
    assert "me" in body


def test_winrate_breaks_equal_elo_and_op_and_matches_my_position(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    token_user, token = make_user_with_token(db_session)
    _, sport_format = make_format(db_session, team_size=2)
    other = make_user(db_session)
    add_named_account(db_session, token_user, sport_format.id, "Eu")
    add_named_account(db_session, other, sport_format.id, "Outro")
    add_placed(db_session, token_user, sport_format.id, elo="COMPETIDOR", subdivision=4, op=50)
    add_placed(db_session, other, sport_format.id, elo="COMPETIDOR", subdivision=4, op=50)

    # "Eu" vence 2 partidas; "Outro" perde 1. Mesmo elo/OP: winrate desempata.
    for _ in range(2):
        dummy = make_user(db_session)
        add_ranked_match(db_session, [token_user, dummy], sport_format, result="TEAM_1")
    dummy = make_user(db_session)
    add_ranked_match(db_session, [other, dummy], sport_format, result="TEAM_2")
    db_session.commit()

    body = ranking(api, token, f"format_id={sport_format.id}")
    entries = body["entries"]
    assert [entry["display_name"] for entry in entries] == ["Eu", "Outro"]
    assert entries[0]["winrate"] == 1.0
    assert entries[0]["matches_played"] == 2
    assert entries[1]["winrate"] == 0.0
    assert entries[1]["matches_played"] == 1
    assert body["me"] is not None
    assert body["me"]["position"] == 1
    assert body["format_id"] == str(sport_format.id)

    my_rating = api.get(
        f"/api/v1/ratings/me?format_id={sport_format.id}",
        headers=bearer(token),
    )
    assert my_rating.status_code == 200, my_rating.text
    assert my_rating.json()["position"] == 1


def test_filters_by_elo_sport_and_format(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    _, token = make_user_with_token(db_session)
    _, futebol = make_format(db_session, sport_slug="futebol", team_size=5)
    _, volei = make_format(db_session, sport_slug="volei", team_size=5)
    ana = make_user(db_session)
    bia = make_user(db_session)
    add_named_account(db_session, ana, futebol.id, "Ana")
    add_named_account(db_session, bia, volei.id, "Bia")
    add_placed(db_session, ana, futebol.id, elo="INICIADO", subdivision=4, op=20)
    add_placed(db_session, bia, volei.id, elo="COROADO", subdivision=2, op=70)
    db_session.commit()

    both = ranking(api, token, "elo=INICIADO&elo=COROADO")
    assert both["total"] == 2
    assert both["filters"]["elo"] == ["INICIADO", "COROADO"]

    only_start = ranking(api, token, "elo=iniciado")
    assert only_start["total"] == 1
    assert only_start["entries"][0]["user_id"] == str(ana)
    assert only_start["entries"][0]["position"] == 1

    sports = ranking(api, token, "sport=futebol&sport=volei")
    assert sports["total"] == 2
    assert sports["filters"]["sport"] == ["futebol", "volei"]
    only_volley = ranking(api, token, "sport=volei")
    assert only_volley["total"] == 1
    assert only_volley["entries"][0]["sport_slug"] == "volei"

    only_format = ranking(api, token, f"format_id={futebol.id}")
    assert only_format["total"] == 1
    assert only_format["format_id"] == str(futebol.id)
    assert only_format["entries"][0]["format_name"] == "Futebol 5x5"

    two_formats = ranking(api, token, f"format_id={futebol.id}&format_id={volei.id}")
    assert two_formats["total"] == 2
    assert two_formats["format_id"] is None
    assert two_formats["filters"]["format_ids"] == [str(futebol.id), str(volei.id)]

    empty_intersection = ranking(api, token, f"sport=volei&format_id={futebol.id}")
    assert empty_intersection["total"] == 0
    assert empty_intersection["entries"] == []


def test_position_range_pagination_and_me_outside_range(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    _, sport_format = make_format(db_session, team_size=5)
    user_id, token = make_user_with_token(db_session)
    add_named_account(db_session, user_id, sport_format.id, "Quarto")
    for index, op in enumerate((50, 40, 30)):
        other = make_user(db_session)
        add_named_account(db_session, other, sport_format.id, f"Jogador {index}")
        add_placed(db_session, other, sport_format.id, elo="COMPETIDOR", subdivision=4, op=op)
    add_placed(db_session, user_id, sport_format.id, elo="COMPETIDOR", subdivision=4, op=10)
    db_session.commit()

    page = ranking(
        api,
        token,
        f"format_id={sport_format.id}&position_min=2&position_max=3&limit=1&offset=0",
    )
    assert page["total"] == 2
    assert len(page["entries"]) == 1
    assert page["entries"][0]["position"] == 2
    assert page["filters"]["position_min"] == 2
    assert page["filters"]["position_max"] == 3
    # ``me`` ignora a faixa e a página: o usuário está na posição 4 do conjunto.
    assert page["me"] is not None
    assert page["me"]["position"] == 4
    assert page["me"]["user_id"] == str(user_id)

    second = ranking(api, token, f"format_id={sport_format.id}&limit=1&offset=1")
    assert second["entries"][0]["position"] == 2
    assert second["me"]["position"] == 4

    outside = ranking(api, token, "elo=COROADO")
    assert outside["me"] is None

    no_range = ranking(api, token, f"format_id={sport_format.id}&position_min=9&position_max=10")
    assert no_range["total"] == 0
    assert no_range["entries"] == []


def test_ranking_validation_limits_and_no_season(client: TestClient, db_session: Session) -> None:
    api = api_client(client, db_session)
    _, token = make_user_with_token(db_session)
    _, sport_format = make_format(db_session)
    db_session.commit()

    for query in (
        "elo=PRATA",
        "elo=",
        "limit=0",
        "limit=101",
        "offset=-1",
        "position_min=0",
        "position_max=0",
        "format_id=not-a-uuid",
    ):
        response = api.get(f"/api/v1/rankings?{query}", headers=bearer(token))
        assert response.status_code == 422, (query, response.text)

    unknown = api.get(
        f"/api/v1/rankings?format_id={uuid.uuid4()}",
        headers=bearer(token),
    )
    assert unknown.status_code == 404

    season = active_season(db_session)
    season.status = "closed"
    legacy_user = make_user(db_session)
    add_named_account(db_session, legacy_user, sport_format.id, "Legado")
    db_session.commit()

    global_body = ranking(api, token)
    assert global_body["total"] == 0
    assert global_body["entries"] == []
    assert global_body["format_id"] is None
    assert global_body["scope"]["legacy_fallback"] is False
    assert global_body["me"] is None

    legacy = ranking(api, token, f"format_id={sport_format.id}")
    assert legacy["total"] == 1
    entry = legacy["entries"][0]
    assert entry["user_id"] == str(legacy_user)
    assert entry["op"] == 0
    assert entry["elo"] is None
    assert entry["winrate"] == 0.0
    assert entry["format_id"] == str(sport_format.id)
    assert entry["sport_slug"] == "futebol"
    assert legacy["scope"]["legacy_fallback"] is True
    assert legacy["format_id"] == str(sport_format.id)


def test_provisional_and_unplaced_states_are_excluded(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    _, token = make_user_with_token(db_session)
    sport, sport_format = make_format(db_session, team_size=5)
    season = active_season(db_session)
    placed = make_user(db_session)
    provisional = make_user(db_session)
    add_named_account(db_session, placed, sport_format.id, "Colocado")
    add_named_account(db_session, provisional, sport_format.id, "Colocando")
    add_placed(db_session, placed, sport_format.id, elo="INICIADO", subdivision=4, op=5)
    db_session.add(
        PlayerSeasonOp(
            user_id=provisional,
            format_id=sport_format.id,
            season_id=season.id,
            elo=None,
            subdivision=None,
            op=0,
            placement_matches=2,
            placed_at=None,
        )
    )
    db_session.commit()

    body = ranking(api, token)
    assert body["total"] == 1
    assert body["entries"][0]["user_id"] == str(placed)
    assert body["entries"][0]["sport_slug"] == sport.slug
    assert isinstance(body["entries"][0]["format_name"], str)
    assert isinstance(body["entries"][0]["sport_name"], str)
    assert isinstance(body["entries"][0]["winrate"], float)
