from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, pool

from app.core.config import get_settings
from app.infrastructure.database.base import Base
from app.infrastructure.database.models import load_models

load_models()

# this is the Alembic Config object, which provides
# access to the values within the .ini file in use.
config = context.config

# Interpret the config file for Python logging.
# This line sets up loggers basically.
if config.config_file_name is not None:
    # Não desabilitar loggers da aplicação (ex.: ``joga.http``) ao rodar
    # migrações dentro do mesmo processo de testes/CLI.
    fileConfig(config.config_file_name, disable_existing_loggers=False)

settings = get_settings()
# Migrações que precisam de segredo (ex.: backfill de CPF) leem daqui em vez
# de importar a aplicação ou duplicar a leitura de ambiente.
config.attributes.setdefault("settings", settings)

# add your model's MetaData object here
# for 'autogenerate' support
target_metadata = Base.metadata

# Objetos de infraestrutura criados por extensões (PostGIS, etc.) não pertencem
# ao modelo da aplicação e não devem aparecer no autogenerate.
IGNORED_TABLES = frozenset({"spatial_ref_sys", "alembic_version"})


def include_object(object, name, type_, reflected, compare_to) -> bool:  # noqa: ANN001
    """Filtra objetos externos ao schema da aplicação."""
    return not (type_ == "table" and name in IGNORED_TABLES)


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode."""
    context.configure(
        url=settings.database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        include_object=include_object,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode.

    ``config.attributes["connection"]`` permite que testes executem a migração
    em um schema isolado sem alterar a URL global do processo.
    """
    injected = config.attributes.get("connection")
    if injected is not None:
        context.configure(
            connection=injected,
            target_metadata=target_metadata,
            include_object=include_object,
            version_table_schema=config.attributes.get("version_table_schema"),
        )
        with context.begin_transaction():
            context.run_migrations()
        return

    connectable = create_engine(settings.database_url, poolclass=pool.NullPool)

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            include_object=include_object,
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
