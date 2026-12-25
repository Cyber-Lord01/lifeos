#!/usr/bin/env python3
"""
Maintenance CLI to delete expired rows from `rate_limit_buckets` in bounded batches.

Safe to run repeatedly and concurrently with live traffic across SQLite and PostgreSQL.
"""

import argparse
import logging
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import settings
from app.core.database import create_db_engine
from app.core.rate_limit import cleanup_expired_rate_limit_buckets

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("lifeos.rate_limit.cleanup")


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Delete expired LifeOS SQL rate-limit bucket rows in bounded batches."
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=1000,
        help="Maximum rows deleted per transaction batch (1..10000, default: 1000).",
    )
    parser.add_argument(
        "--max-batches",
        type=int,
        default=None,
        help="Optional cap on batches per invocation (default: run until no expired rows remain).",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)
    if args.batch_size < 1 or args.batch_size > 10000:
        logger.error("Invalid --batch-size=%s: expected integer between 1 and 10000.", args.batch_size)
        return 1
    if args.max_batches is not None and args.max_batches < 1:
        logger.error("Invalid --max-batches=%s: expected positive integer.", args.max_batches)
        return 1

    try:
        settings.validate_database_maintenance_config()
    except Exception as exc:
        logger.error("Refusing rate-limit cleanup (%s): %s", type(exc).__name__, exc)
        return 1

    cleanup_engine = None
    try:
        cleanup_engine = create_db_engine(settings.DATABASE_URL, app_settings=settings)
        deleted = cleanup_expired_rate_limit_buckets(
            cleanup_engine,
            batch_size=args.batch_size,
            max_batches=args.max_batches,
        )
    except Exception as exc:
        # Never log raw exception text that might include DSNs or credentials
        logger.error("Rate-limit bucket cleanup failed (%s).", type(exc).__name__)
        return 1
    finally:
        if cleanup_engine is not None:
            cleanup_engine.dispose()

    logger.info("Expired rate-limit bucket cleanup complete: deleted=%d rows.", deleted)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
