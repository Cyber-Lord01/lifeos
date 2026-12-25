#!/usr/bin/env python3
"""
Controlled pre-start Alembic migration command for LifeOS backend.

Executes `alembic upgrade head` exactly once before application workers start,
using the same DATABASE_URL configuration as the FastAPI application.
Exits non-zero on invalid configuration or migration failure and never silently
skips an uninitialized database.
"""

import logging
import sys
from pathlib import Path
from urllib.parse import urlsplit

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import settings
from app.core.database import run_alembic_upgrade

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("lifeos.migrate")


def _safe_db_summary(database_url: str) -> str:
    parsed = urlsplit(database_url)
    host = parsed.hostname or ""
    db_name = parsed.path.lstrip("/") if parsed.path else ""
    if parsed.scheme.startswith("sqlite"):
        return f"sqlite:///{db_name or '<file>'}"
    port_part = f":{parsed.port}" if parsed.port else ""
    return f"{parsed.scheme}://{host}{port_part}/{db_name}"


def main() -> int:
    try:
        settings.validate_database_maintenance_config()
    except Exception as exc:
        logger.error("Refusing migration (%s): %s", type(exc).__name__, exc)
        return 1

    target_desc = _safe_db_summary(settings.DATABASE_URL)
    logger.info("Running controlled Alembic upgrade to head (target=%s)...", target_desc)
    try:
        run_alembic_upgrade(settings.DATABASE_URL, revision="head")
    except Exception as exc:
        logger.error("Alembic migration failed (%s): %s", type(exc).__name__, exc)
        return 1

    logger.info("Alembic upgrade to head completed cleanly.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
