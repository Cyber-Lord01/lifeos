import sqlite3
from typing import Generator
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker, Session
from app.core.config import BACKEND_DIR, settings

# Configure SQLite-specific args if using SQLite
connect_args = {}
if settings.DATABASE_URL.startswith("sqlite"):
    connect_args = {"check_same_thread": False}

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=connect_args,
    echo=False,
)


@event.listens_for(Engine, "connect")
def set_sqlite_pragma(dbapi_connection, connection_record):
    """
    Ensure SQLite enforces foreign key constraints and cascading deletes.
    By default, SQLite has foreign key enforcement disabled.
    """
    if isinstance(dbapi_connection, sqlite3.Connection):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)


class Base(DeclarativeBase):
    """
    Base class for all SQLAlchemy ORM models.
    """
    pass


def get_db() -> Generator[Session, None, None]:
    """
    FastAPI dependency that yields a database session per request
    and ensures the session is closed cleanly afterwards.
    """
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def ensure_database_migrated(target_engine: Engine = engine) -> None:
    """
    Upgrade an Alembic-managed database to head when its revision lags behind the codebase.
    """
    inspector = inspect(target_engine)
    if "alembic_version" not in inspector.get_table_names():
        return

    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.attributes["configure_logger"] = False
    alembic_cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    alembic_cfg.set_main_option(
        "sqlalchemy.url",
        target_engine.url.render_as_string(hide_password=False),
    )

    head_rev = ScriptDirectory.from_config(alembic_cfg).get_current_head()
    with target_engine.connect() as conn:
        row = conn.execute(
            text("SELECT version_num FROM alembic_version LIMIT 1")
        ).fetchone()
        current_rev = row[0] if row else None

    if current_rev != head_rev:
        command.upgrade(alembic_cfg, "head")


def init_db() -> None:
    """
    Create all database tables defined in models if they do not exist.
    """
    # Import all models so metadata is populated
    import app.models  # noqa: F401

    Base.metadata.create_all(bind=engine)
    ensure_database_migrated(engine)
