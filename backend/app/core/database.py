import sqlite3
from typing import Any, Dict, Generator, Optional
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from app.core.config import BACKEND_DIR, normalize_database_url, settings


def build_engine_kwargs(database_url: str, app_settings=settings) -> Dict[str, Any]:
    """Build SQLAlchemy create_engine options appropriate for SQLite or PostgreSQL."""
    normalized = normalize_database_url(database_url)
    if normalized.startswith("sqlite"):
        return {
            "connect_args": {"check_same_thread": False},
            "echo": False,
        }

    kwargs: Dict[str, Any] = {
        "pool_pre_ping": app_settings.DB_POOL_PRE_PING,
        "pool_size": app_settings.DB_POOL_SIZE,
        "max_overflow": app_settings.DB_MAX_OVERFLOW,
        "pool_timeout": app_settings.DB_POOL_TIMEOUT,
        "pool_recycle": app_settings.DB_POOL_RECYCLE,
        "echo": False,
    }
    if normalized.startswith("postgresql"):
        kwargs["connect_args"] = {"connect_timeout": app_settings.DB_CONNECT_TIMEOUT}
    return kwargs


def create_db_engine(
    database_url: Optional[str] = None,
    *,
    app_settings=settings,
    **extra_kwargs: Any,
) -> Engine:
    """Create a configured SQLAlchemy Engine for SQLite or PostgreSQL."""
    resolved_url = normalize_database_url(database_url or app_settings.DATABASE_URL)
    kwargs = build_engine_kwargs(resolved_url, app_settings=app_settings)
    kwargs.update(extra_kwargs)
    return create_engine(resolved_url, **kwargs)


engine = create_db_engine(settings.DATABASE_URL, app_settings=settings)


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


def dispose_engine(target_engine: Engine = engine) -> None:
    """Dispose SQLAlchemy connection pool cleanly during application shutdown."""
    target_engine.dispose()


def check_database_readiness(db: Session) -> None:
    """Execute a lightweight database probe (SELECT 1) to verify connectivity."""
    db.execute(text("SELECT 1")).scalar()


def run_alembic_upgrade(
    database_url: Optional[str] = None,
    *,
    revision: str = "head",
) -> None:
    """
    Execute Alembic schema migrations against the configured database URL.
    Never skips an uninitialized database and raises on any migration error.
    """
    resolved_url = normalize_database_url(database_url or settings.DATABASE_URL)
    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.attributes["configure_logger"] = False
    alembic_cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    alembic_cfg.set_main_option("sqlalchemy.url", resolved_url)
    command.upgrade(alembic_cfg, revision)


def init_db() -> None:
    """
    Create all database tables defined in models if they do not exist.
    Intended for local development/testing only (use Alembic for deployed schemas).
    """
    import app.models  # noqa: F401

    Base.metadata.create_all(bind=engine)
