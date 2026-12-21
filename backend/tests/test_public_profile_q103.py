"""Perfil público de terceiros (Q-103): bio, formato principal, elo e posição global."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.modules.identity.clock import utcnow
from app.modules.op.models import PlayerSeasonOp
from app.modules.profile.models import UserProfile, UserSportProfile
from app.modules.ratings.models import RatingAccount, SeasonPlacement
from app.modules.season.service import active_season
from app.modules.social.models import UserBlock
from tests.helpers_results import make_format, make_token, make_user
from tests.test_public_card import add_player, api_client, bearer

PLACED_AT = datetime(2026, 11, 6, tzinfo=UTC)


def add_placed(
    session: Session,
    user_id: uuid.UUID,
    format_id: uuid.UUID,
    *,
    elo: str,
    subdivision: int | None,
    op: int,
    lenda: bool = False,
) -> None:
    session.add(
        PlayerSeasonOp(
            user_id=user_id,
            format_id=format_id,
            season_id=active_season(session, utcnow()).id,
            elo=elo,
            subdivision=subdivision,
            op=op,
            lenda=lenda,
            placement_matches=5,
            placed_at=PLACED_AT,
        )
    )


def add_rating(
    session: Session,
    user_id: uuid.UUID,
    format_id: uuid.UUID,
    *,
    rating: float,
    matches_played: int = 5,
) -> None:
    session.add(
        RatingAccount(
            user_id=user_id,
            format_id=format_id,
            rating=rating,
            rating_deviation=80.0,
            volatility=0.06,
            matches_played=matches_played,
        )
    )
    season = active_season(session, utcnow())
    placement = session.get(SeasonPlacement, (user_id, season.id))
    if placement is None:
        session.add(
            SeasonPlacement(
                user_id=user_id,
                season_id=season.id,
                matches_played=matches_played,
            )
        )
    else:
        placement.matches_played = matches_played


def test_public_profile_exposes_bio_format_elo_and_global_position(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    viewer = add_player(db_session, "VISITANTE Q103")
    viewer_token = make_token(db_session, viewer)
    target = add_player(
        db_session,
        "PERFIL Q103",
        tag="#Q103",
        email="privado-q103@example.com",
    )
    target_token = make_token(db_session, target)
    _, sport_format = make_format(db_session, sport_slug="futevolei", team_size=3)
    db_session.add(
        UserSportProfile(
            user_id=target,
            format_id=sport_format.id,
            level="intermediate",
            court_preference="ANY",
        )
    )
    profile = db_session.get(UserProfile, target)
    assert profile is not None
    profile.bio = "  Jogo futevôlei às terças.  "
    add_rating(db_session, target, sport_format.id, rating=1250.0)
    add_placed(
        db_session,
        target,
        sport_format.id,
        elo="COMPETIDOR",
        subdivision=3,
        op=120,
    )
    # Dois outros colocados para a posição global não ser 1.
    leader = add_player(db_session, "LIDER Q103")
    add_placed(
        db_session,
        leader,
        sport_format.id,
        elo="LENDA",
        subdivision=None,
        op=400,
        lenda=True,
    )
    behind = add_player(db_session, "QUARTO Q103")
    add_placed(
        db_session,
        behind,
        sport_format.id,
        elo="COMPETIDOR",
        subdivision=4,
        op=10,
    )
    db_session.commit()

    own_profile = api.get("/api/v1/me/profile", headers=bearer(target_token))
    own_rating = api.get("/api/v1/ratings/me", headers=bearer(target_token))
    own_ranking = api.get("/api/v1/rankings", headers=bearer(target_token))
    assert own_profile.status_code == 200, own_profile.text
    assert own_rating.status_code == 200, own_rating.text
    assert own_ranking.status_code == 200, own_ranking.text
    rating = own_rating.json()
    ranking_position = own_ranking.json()["me"]["position"]
    assert ranking_position == 2

    response = api.get(f"/api/v1/users/{target}", headers=bearer(viewer_token))
    assert response.status_code == 200, response.text
    body = response.json()

    # Bio preenchida: pública no topo, nunca dentro do card compartilhável.
    assert body["bio"] == "Jogo futevôlei às terças."
    assert "bio" not in body["card"]
    assert "privado-q103@example.com" not in response.text

    # Esporte + formato efetivos, com os mesmos nomes de /me/profile.
    assert body["primary_format"] == {
        "format_id": str(sport_format.id),
        "sport_slug": "futevolei",
        "sport_name": own_profile.json()["main_sport_name"],
        "format_name": own_profile.json()["main_format_name"],
    }
    assert own_profile.json()["main_format_id"] == str(sport_format.id)

    # Elo copia o contrato de GET /ratings/me (sem MMR/RD/volatilidade).
    assert body["elo"] == {
        "format_id": str(sport_format.id),
        "division": rating["division"],
        "provisional": rating["provisional"],
        "progress": rating["progress"],
        "op": rating["op"],
        "elo": rating["elo"],
        "subdivision": rating["subdivision"],
        "in_placement": rating["in_placement"],
        "placement_matches_played": rating["placement_matches_played"],
        "in_legend": rating["in_legend"],
    }
    assert body["elo"]["elo"] == "COMPETIDOR"
    assert body["elo"]["subdivision"] == 3
    assert body["elo"]["op"] == 120
    assert body["elo"]["in_placement"] is False

    # Posição global idêntica a me.position de GET /rankings sem filtros.
    assert body["position"] == ranking_position == 2

    # O card recebe o mesmo bloco para o ProfileCard do perfil observado.
    card = body["card"]
    assert card["qualifier"] == "COMPETIDOR"
    assert card["op"] == rating["op"] == 120
    assert card["elo"] == rating["elo"] == "COMPETIDOR"
    assert card["subdivision"] == rating["subdivision"] == 3
    assert card["in_placement"] is False
    assert card["placement_matches_played"] == rating["placement_matches_played"] == 5
    assert card["in_legend"] is False
    assert card["progress"] == rating["progress"]
    assert card["position"] == 2
    assert card["sport_name"] == own_profile.json()["main_sport_name"]
    assert card["format_name"] == own_profile.json()["main_format_name"]

    for forbidden_key in (
        "email",
        "phone",
        "cpf",
        "status",
        "lat",
        "lng",
        "coordinates",
        "mmr",
        "rating",
        "rating_deviation",
        "volatility",
        "region",
        "availability",
        "organization",
    ):
        assert forbidden_key not in body
        assert forbidden_key not in body["card"]
        assert forbidden_key not in body["elo"]


def test_public_profile_bio_empty_is_null(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    viewer = add_player(db_session, "VISITANTE BIO VAZIA")
    viewer_token = make_token(db_session, viewer)
    target = add_player(db_session, "PERFIL BIO VAZIA")

    def bio_value() -> str | None:
        response = api.get(f"/api/v1/users/{target}", headers=bearer(viewer_token))
        assert response.status_code == 200, response.text
        return response.json()["bio"]

    assert bio_value() is None

    profile = db_session.get(UserProfile, target)
    assert profile is not None
    profile.bio = "   "
    db_session.flush()
    assert bio_value() is None

    profile.bio = ""
    db_session.flush()
    assert bio_value() is None

    profile.bio = "Bio pública"
    db_session.flush()
    assert bio_value() == "Bio pública"


def test_public_profile_without_profile_data_returns_nulls(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    viewer = add_player(db_session, "VISITANTE SEM PERFIL")
    viewer_token = make_token(db_session, viewer)
    # Conta sem UserProfile e sem esporte principal.
    bare = make_user(db_session, available=False)
    db_session.commit()

    response = api.get(f"/api/v1/users/{bare}", headers=bearer(viewer_token))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["bio"] is None
    assert body["primary_format"] is None
    assert body["elo"] is None
    assert body["position"] is None
    card = body["card"]
    # Sem formato/elo resolvido o card sai em colocação (como no perfil próprio),
    # sem inventar elo, OP ou partidas de colocação.
    assert card["qualifier"] == "PROVISÓRIO"
    assert card["op"] is None
    assert card["elo"] is None
    assert card["subdivision"] is None
    assert card["in_placement"] is True
    assert card["placement_matches_played"] is None
    assert card["in_legend"] is None
    assert card["progress"] is None
    assert card["position"] is None
    assert card["sport_name"] is None
    assert card["format_name"] is None


def test_public_profile_new_user_without_format_or_rating_is_in_placement(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    viewer = add_player(db_session, "VISITANTE NOVO Q129")
    viewer_token = make_token(db_session, viewer)
    # Conta recém-criada: UserProfile sem main_format_id, sem esporte,
    # sem RatingAccount e sem PlayerSeasonOp.
    target = add_player(db_session, "NOVO Q129")
    profile = db_session.get(UserProfile, target)
    assert profile is not None
    assert profile.main_format_id is None
    db_session.commit()

    response = api.get(f"/api/v1/users/{target}", headers=bearer(viewer_token))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["primary_format"] is None
    assert body["elo"] is None
    card = body["card"]
    assert card["qualifier"] == "PROVISÓRIO"
    assert card["in_placement"] is True
    assert card["placement_matches_played"] is None
    assert card["elo"] is None
    assert card["op"] is None
    assert card["subdivision"] is None
    assert card["sport_name"] is None
    assert card["format_name"] is None


def test_public_profile_format_without_rating_is_in_placement(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    viewer = add_player(db_session, "VISITANTE FORMATO SEM RATING")
    viewer_token = make_token(db_session, viewer)
    target = add_player(db_session, "FORMATO SEM RATING")
    _, sport_format = make_format(db_session, sport_slug="volei", team_size=2)
    db_session.add(
        UserSportProfile(
            user_id=target,
            format_id=sport_format.id,
            level="beginner",
            court_preference="ANY",
        )
    )
    db_session.commit()

    response = api.get(f"/api/v1/users/{target}", headers=bearer(viewer_token))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["primary_format"]["format_id"] == str(sport_format.id)
    assert body["elo"]["division"] == "PROVISIONAL"
    assert body["elo"]["provisional"] is True
    assert body["elo"]["in_placement"] is True
    assert body["elo"]["elo"] is None
    assert body["elo"]["op"] == 0
    assert body["elo"]["placement_matches_played"] == 0
    card = body["card"]
    assert card["qualifier"] == "PROVISÓRIO"
    assert card["in_placement"] is True
    assert card["placement_matches_played"] == 0
    assert card["elo"] is None
    assert card["op"] == 0
    assert card["sport_name"] is not None
    assert card["format_name"] is not None


def test_public_profile_confirmed_legend_keeps_elo_derived_fields(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    viewer = add_player(db_session, "VISITANTE LENDA Q129")
    viewer_token = make_token(db_session, viewer)
    target = add_player(db_session, "LENDA Q129")
    _, sport_format = make_format(db_session, sport_slug="volei", team_size=2)
    db_session.add(
        UserSportProfile(
            user_id=target,
            format_id=sport_format.id,
            level="intermediate",
            court_preference="ANY",
        )
    )
    add_rating(db_session, target, sport_format.id, rating=1850.0)
    add_placed(
        db_session,
        target,
        sport_format.id,
        elo="LENDA",
        subdivision=None,
        op=400,
        lenda=True,
    )
    db_session.commit()

    response = api.get(f"/api/v1/users/{target}", headers=bearer(viewer_token))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["elo"]["division"] == "LENDA"
    assert body["elo"]["elo"] == "LENDA"
    assert body["elo"]["provisional"] is False
    assert body["elo"]["in_placement"] is False
    assert body["elo"]["in_legend"] is True
    card = body["card"]
    assert card["qualifier"] == "LENDA"
    assert card["in_placement"] is False
    assert card["placement_matches_played"] == 5
    assert card["in_legend"] is True
    assert card["elo"] == "LENDA"
    assert card["op"] == 400
    assert card["subdivision"] is None


def test_public_profile_in_placement_exposes_canonical_placement_state(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    viewer = add_player(db_session, "VISITANTE COLOCACAO")
    viewer_token = make_token(db_session, viewer)
    target = add_player(db_session, "PERFIL COLOCACAO")
    target_token = make_token(db_session, target)
    _, sport_format = make_format(db_session, sport_slug="volei", team_size=2)
    db_session.add(
        UserSportProfile(
            user_id=target,
            format_id=sport_format.id,
            level="beginner",
            court_preference="ANY",
        )
    )
    season = active_season(db_session, utcnow())
    db_session.add(
        PlayerSeasonOp(
            user_id=target,
            format_id=sport_format.id,
            season_id=season.id,
            elo=None,
            subdivision=None,
            op=0,
            lenda=False,
            placement_matches=2,
            placed_at=None,
        )
    )
    db_session.commit()

    own_rating = api.get("/api/v1/ratings/me", headers=bearer(target_token))
    assert own_rating.status_code == 200, own_rating.text
    rating = own_rating.json()

    response = api.get(f"/api/v1/users/{target}", headers=bearer(viewer_token))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["position"] is None
    assert body["elo"]["in_placement"] is True
    assert body["elo"]["placement_matches_played"] == rating["placement_matches_played"] == 2
    assert body["elo"]["op"] == rating["op"] == 0
    assert body["elo"]["elo"] is None
    assert body["elo"]["subdivision"] is None
    assert body["elo"]["division"] == rating["division"] == "PROVISIONAL"
    assert body["elo"]["provisional"] is True
    assert body["elo"]["progress"] is None
    assert body["elo"]["in_legend"] is False
    assert body["card"]["qualifier"] == "PROVISÓRIO"
    assert body["card"]["in_placement"] is True
    assert body["card"]["placement_matches_played"] == 2
    assert body["card"]["op"] == 0
    assert body["card"]["elo"] is None
    assert body["card"]["position"] is None


def test_public_profile_switches_primary_format_and_elo_with_choice(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    viewer = add_player(db_session, "VISITANTE TROCA")
    viewer_token = make_token(db_session, viewer)
    target = add_player(db_session, "PERFIL TROCA")
    target_token = make_token(db_session, target)
    _, futebol = make_format(db_session, sport_slug="futebol", team_size=5)
    _, volei = make_format(db_session, sport_slug="volei", team_size=2)
    db_session.add_all(
        [
            UserSportProfile(
                user_id=target,
                format_id=futebol.id,
                level="intermediate",
                court_preference="ANY",
                created_at=datetime(2026, 1, 1, 12, 0, tzinfo=UTC),
            ),
            UserSportProfile(
                user_id=target,
                format_id=volei.id,
                level="intermediate",
                court_preference="ANY",
                created_at=datetime(2026, 1, 2, 12, 0, tzinfo=UTC),
            ),
        ]
    )
    add_rating(db_session, target, futebol.id, rating=1250.0)
    add_rating(db_session, target, volei.id, rating=1650.0)
    add_placed(db_session, target, futebol.id, elo="COMPETIDOR", subdivision=3, op=30)
    add_placed(
        db_session,
        target,
        volei.id,
        elo="COROADO",
        subdivision=2,
        op=200,
    )
    db_session.commit()

    def public() -> dict:
        response = api.get(f"/api/v1/users/{target}", headers=bearer(viewer_token))
        assert response.status_code == 200, response.text
        payload: dict = response.json()
        return payload

    # Fallback: primeiro formato ativo do jogador (futebol).
    first = public()
    assert first["primary_format"]["format_id"] == str(futebol.id)
    assert first["elo"]["format_id"] == str(futebol.id)
    assert first["elo"]["elo"] == "COMPETIDOR"

    chosen = api.put(
        "/api/v1/me/profile/main-format",
        headers=bearer(target_token),
        json={"format_id": str(volei.id)},
    )
    assert chosen.status_code == 200, chosen.text
    switched = public()
    assert switched["primary_format"]["format_id"] == str(volei.id)
    assert switched["primary_format"]["sport_slug"] == "volei"
    assert switched["elo"]["format_id"] == str(volei.id)
    assert switched["elo"]["elo"] == "COROADO"
    assert switched["elo"]["subdivision"] == 2
    assert switched["elo"]["op"] == 200
    assert switched["card"]["qualifier"] == "COROADO"
    # Posição global usa o melhor estado entre formatos (Vôlei, Coroado II).
    assert switched["position"] == 1


def test_public_profile_keeps_404_for_blocked_inactive_and_missing(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    viewer = add_player(db_session, "VISITANTE BLOQUEIO Q103")
    viewer_token = make_token(db_session, viewer)
    target = add_player(db_session, "ALVO BLOQUEIO Q103")
    _, sport_format = make_format(db_session, sport_slug="futevolei", team_size=3)
    db_session.add(
        UserSportProfile(
            user_id=target,
            format_id=sport_format.id,
            level="intermediate",
            court_preference="ANY",
        )
    )
    profile = db_session.get(UserProfile, target)
    assert profile is not None
    profile.bio = "Bio que não deve vazar"
    db_session.add(UserBlock(blocker_id=viewer, blocked_id=target))
    db_session.commit()

    blocked = api.get(f"/api/v1/users/{target}", headers=bearer(viewer_token))
    assert blocked.status_code == 404
    assert blocked.json() == {"detail": {"code": "user_not_found"}}
    assert "Bio que não deve vazar" not in blocked.text

    other_viewer = add_player(db_session, "OUTRO VISITANTE Q103")
    other_token = make_token(db_session, other_viewer)
    visible = api.get(f"/api/v1/users/{target}", headers=bearer(other_token))
    assert visible.status_code == 200, visible.text
    assert visible.json()["bio"] == "Bio que não deve vazar"


def test_public_profile_full_data_stays_bounded_in_queries(
    client: TestClient,
    db_session: Session,
) -> None:
    api = api_client(client, db_session)
    viewer = add_player(db_session, "VISITANTE QUERIES Q103")
    viewer_token = make_token(db_session, viewer)
    target = add_player(db_session, "PERFIL QUERIES Q103")
    _, sport_format = make_format(db_session, sport_slug="futevolei", team_size=3)
    db_session.add(
        UserSportProfile(
            user_id=target,
            format_id=sport_format.id,
            level="intermediate",
            court_preference="ANY",
        )
    )
    add_rating(db_session, target, sport_format.id, rating=1250.0)
    add_placed(db_session, target, sport_format.id, elo="COMPETIDOR", subdivision=3, op=120)
    db_session.commit()

    statements: list[str] = []

    def before_cursor_execute(
        conn: object,
        cursor: object,
        statement: str,
        parameters: object,
        context: object,
        executemany: bool,
    ) -> None:
        statements.append(statement)

    bind = db_session.get_bind()
    event.listen(bind, "before_cursor_execute", before_cursor_execute)
    try:
        response = api.get(f"/api/v1/users/{target}", headers=bearer(viewer_token))
    finally:
        event.remove(bind, "before_cursor_execute", before_cursor_execute)

    assert response.status_code == 200, response.text
    selects = [item for item in statements if item.lstrip().upper().startswith("SELECT")]
    assert len(selects) <= 22, "\n---\n".join(selects)
