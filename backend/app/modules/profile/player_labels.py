"""Nome de exibição, tag e avatar públicos de jogadores em lote.

Usado pelos payloads de chat (clã e lobby) para resolver os remetentes sem
N+1: uma consulta para perfil/tag e outra para os avatares públicos.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.avatar.public import avatar_urls_for
from app.modules.identity.models import User
from app.modules.profile.models import UserProfile


@dataclass(frozen=True)
class PlayerLabel:
    display_name: str | None
    tag: str
    avatar_url: str | None


def player_labels(session: Session, user_ids: Iterable[UUID]) -> dict[UUID, PlayerLabel]:
    """Nome, tag e avatar públicos de vários jogadores, em poucas consultas."""

    unique_ids = list(dict.fromkeys(user_ids))
    if not unique_ids:
        return {}
    rows = session.execute(
        select(User.id, User.tag, UserProfile.display_name)
        .outerjoin(UserProfile, UserProfile.user_id == User.id)
        .where(User.id.in_(unique_ids))
    ).all()
    avatars = avatar_urls_for(session, unique_ids)
    return {
        row.id: PlayerLabel(
            display_name=row.display_name,
            tag=row.tag,
            avatar_url=avatars.get(row.id),
        )
        for row in rows
    }


def player_label(session: Session, user_id: UUID) -> PlayerLabel:
    return player_labels(session, [user_id]).get(user_id, PlayerLabel(None, "", None))
