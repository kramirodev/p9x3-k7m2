"""Lock do ciclo automático entre processos (Q-159).

O worker do container e uma execução manual ``--once`` não podem rodar o mesmo
ciclo ao mesmo tempo. O advisory lock do PostgreSQL serializa os ciclos sem
tabela de coordenação nem transação longa. Em SQLite (suíte de testes) o lock
não existe e o ciclo é sempre concedido.

A chave é exclusiva do ciclo automático e não colide com e-mail
(``EMAIL_DRAIN_LOCK_KEY``) nem analytics (``ANALYTICS_DRAIN_LOCK_KEY``).
"""

from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

logger = logging.getLogger("joga.automation")

# Chave estável (int8) exclusiva do ciclo automático. Não reutilizar.
AUTOMATION_CYCLE_LOCK_KEY = 4_426_433_103


def _lock_engine(bind: Engine | Connection) -> Engine:
    return bind.engine if isinstance(bind, Connection) else bind


@contextmanager
def automation_cycle_lock(bind: Engine | Connection) -> Iterator[bool]:
    """Tenta o lock; devolve ``False`` quando outro ciclo já está rodando."""

    engine = _lock_engine(bind)
    if engine.dialect.name != "postgresql":
        yield True
        return

    with engine.connect() as connection:
        acquired = bool(
            connection.execute(
                text("SELECT pg_try_advisory_lock(:key)"),
                {"key": AUTOMATION_CYCLE_LOCK_KEY},
            ).scalar()
        )
        if not acquired:
            connection.rollback()
            yield False
            return
        try:
            yield True
        finally:
            try:
                connection.execute(
                    text("SELECT pg_advisory_unlock(:key)"),
                    {"key": AUTOMATION_CYCLE_LOCK_KEY},
                )
                connection.commit()
            except Exception:
                # A conexão caiu: o servidor libera o lock ao encerrar a sessão.
                logger.warning("ciclo: falha ao liberar o lock de execução")


__all__ = ["AUTOMATION_CYCLE_LOCK_KEY", "automation_cycle_lock"]
