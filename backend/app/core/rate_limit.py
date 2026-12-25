"""Configurable endpoint rate limiting with shared SQL storage and fail-closed strict mode."""

from dataclasses import dataclass
import inspect
import ipaddress
import logging
import math
import threading
import time
from typing import Any, Dict, Optional, Tuple

from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy import BigInteger, Integer, case, delete, literal, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.config import STRICT_ENVIRONMENTS, settings
from app.core.database import engine as default_db_engine, get_db
from app.models.rate_limit import RateLimitBucket

logger = logging.getLogger("lifeos.rate_limit")

_UNIT_SECONDS: Dict[str, int] = {
    "second": 1,
    "minute": 60,
    "hour": 3600,
    "day": 86400,
}

_MEMORY_LOCK = threading.Lock()
_MEMORY_BUCKETS: Dict[str, Tuple[int, int]] = {}
_SQLITE_MEM_LOCK = threading.Lock()


@dataclass(frozen=True, slots=True)
class RateLimitRule:
    limit: int
    window_seconds: int


def parse_rate_limit_rule(rule_str: str) -> RateLimitRule:
    """Parse `<count>/<unit>` (e.g., `10/minute`) into bounded integer parameters."""
    parts = [p.strip() for p in (rule_str or "").split("/", 1)]
    if len(parts) != 2 or not parts[0].isdigit():
        raise ValueError(f"Invalid rate-limit rule '{rule_str}'")
    limit = int(parts[0])
    if limit <= 0:
        raise ValueError(f"Rate-limit count must be positive in '{rule_str}'")
    unit = parts[1].lower().rstrip("s")
    if unit not in _UNIT_SECONDS:
        raise ValueError(f"Unsupported rate-limit window unit in '{rule_str}'")
    return RateLimitRule(limit=limit, window_seconds=_UNIT_SECONDS[unit])


def reset_memory_rate_limiter() -> None:
    """Clear in-memory rate-limit counters (intended for isolated test cleanup)."""
    with _MEMORY_LOCK:
        _MEMORY_BUCKETS.clear()


def is_trusted_proxy_peer(peer_ip: str, app_settings=settings) -> bool:
    """Return True only when the direct TCP socket peer belongs to configured TRUSTED_PROXY_IPS."""
    networks = getattr(app_settings, "TRUSTED_PROXY_NETWORKS", ())
    if not networks:
        return False
    try:
        addr = ipaddress.ip_address(peer_ip)
    except ValueError:
        return False
    return any(addr in net for net in networks)


def _is_trusted_proxy(peer_ip: str, app_settings=settings) -> bool:
    if not app_settings.RATE_LIMIT_TRUST_PROXY_HEADERS:
        return False
    return is_trusted_proxy_peer(peer_ip, app_settings=app_settings)


def resolve_client_ip(request: Request, app_settings=settings) -> str:
    """
    Resolve the client IP safely without trusting arbitrary forwarding headers.
    Only honors `X-Forwarded-For` from right to left when `RATE_LIMIT_TRUST_PROXY_HEADERS`
    is enabled and the direct socket peer belongs to `TRUSTED_PROXY_IPS`.
    """
    peer_ip = request.client.host if request.client and request.client.host else "unknown"
    if not _is_trusted_proxy(peer_ip, app_settings=app_settings):
        return peer_ip

    xff = request.headers.get("x-forwarded-for")
    if not xff:
        return peer_ip

    hops = [part.strip() for part in xff.split(",") if part.strip()]
    for hop in reversed(hops):
        try:
            addr = ipaddress.ip_address(hop)
        except ValueError:
            continue
        if not any(addr in net for net in app_settings.TRUSTED_PROXY_NETWORKS):
            return str(addr)
    return peer_ip


def _consume_memory_bucket(
    bucket_key: str,
    *,
    window_ms: int,
    now_ms: int,
) -> Tuple[int, int]:
    next_reset_ms = now_ms + window_ms
    with _MEMORY_LOCK:
        existing = _MEMORY_BUCKETS.get(bucket_key)
        if existing is None or existing[1] <= now_ms:
            count = 1
            reset_ms = next_reset_ms
        else:
            count = existing[0] + 1
            reset_ms = existing[1]
        _MEMORY_BUCKETS[bucket_key] = (count, reset_ms)
        return count, reset_ms


def build_rate_limit_upsert_statement(
    dialect_name: str,
    bucket_key: str,
    *,
    now_ms: int,
    window_ms: int,
) -> Any:
    """
    Build an atomic dialect-specific upsert incrementing or resetting `rate_limit_buckets`.
    Uses explicit BigInteger literals so epoch-millisecond timestamps never bind as 32-bit INT
    on PostgreSQL.
    """
    if dialect_name == "postgresql":
        insert_fn = pg_insert
    elif dialect_name == "sqlite":
        insert_fn = sqlite_insert
    else:
        raise RuntimeError(
            f"Unsupported SQL dialect '{dialect_name}' for database rate limiting."
        )

    next_reset_ms = int(now_ms) + int(window_ms)
    now_ms_val = literal(int(now_ms), type_=BigInteger())
    next_reset_val = literal(next_reset_ms, type_=BigInteger())
    one_val = literal(1, type_=Integer())

    table = RateLimitBucket.__table__
    base_stmt = insert_fn(RateLimitBucket).values(
        bucket_key=bucket_key,
        request_count=1,
        window_reset_ms=next_reset_ms,
    )
    return (
        base_stmt.on_conflict_do_update(
            index_elements=[table.c.bucket_key],
            set_={
                "request_count": case(
                    (table.c.window_reset_ms <= now_ms_val, one_val),
                    else_=table.c.request_count + one_val,
                ),
                "window_reset_ms": case(
                    (table.c.window_reset_ms <= now_ms_val, next_reset_val),
                    else_=table.c.window_reset_ms,
                ),
            },
        )
        .returning(table.c.request_count, table.c.window_reset_ms)
    )


def build_rate_limit_cleanup_statement(
    cutoff_ms: int,
    *,
    batch_size: int,
) -> Any:
    """
    Build a dialect-portable bounded batch DELETE statement for expired rate-limit buckets.
    Re-checks `window_reset_ms <= cutoff_ms` in the outer predicate so concurrently reactivated
    buckets are never deleted.
    """
    if batch_size <= 0:
        raise ValueError("batch_size must be a positive integer.")
    table = RateLimitBucket.__table__
    cutoff_val = literal(int(cutoff_ms), type_=BigInteger())
    expired_batch_keys = (
        select(table.c.bucket_key)
        .where(table.c.window_reset_ms <= cutoff_val)
        .order_by(table.c.window_reset_ms.asc())
        .limit(int(batch_size))
    )
    return delete(table).where(
        table.c.bucket_key.in_(expired_batch_keys),
        table.c.window_reset_ms <= cutoff_val,
    )


def cleanup_expired_rate_limit_buckets(
    bind_engine: Engine,
    *,
    now_ms: Optional[int] = None,
    batch_size: int = 1000,
    max_batches: Optional[int] = None,
) -> int:
    """
    Delete expired rows from `rate_limit_buckets` in bounded transactions until empty or `max_batches`.
    Safe to run repeatedly and concurrently with active upserts.
    """
    if batch_size <= 0:
        raise ValueError("batch_size must be a positive integer.")
    if max_batches is not None and max_batches <= 0:
        raise ValueError("max_batches must be a positive integer when provided.")

    cutoff_ms = int(time.time() * 1000) if now_ms is None else int(now_ms)
    stmt = build_rate_limit_cleanup_statement(cutoff_ms, batch_size=batch_size)

    total_deleted = 0
    batches_run = 0
    while max_batches is None or batches_run < max_batches:
        if isinstance(bind_engine.pool, StaticPool):
            with _SQLITE_MEM_LOCK:
                with bind_engine.begin() as conn:
                    deleted = int(conn.execute(stmt).rowcount or 0)
        else:
            with bind_engine.begin() as conn:
                deleted = int(conn.execute(stmt).rowcount or 0)
        batches_run += 1
        total_deleted += deleted
        if deleted < batch_size:
            break
    return total_deleted


def _unwrap_engine(bind_or_engine: Any) -> Engine:
    return bind_or_engine.engine if hasattr(bind_or_engine, "engine") else bind_or_engine


def _consume_database_bucket_on_engine(
    bind_engine: Engine,
    bucket_key: str,
    *,
    window_ms: int,
    now_ms: int,
) -> Tuple[int, int]:
    upsert_stmt = build_rate_limit_upsert_statement(
        bind_engine.dialect.name,
        bucket_key,
        now_ms=now_ms,
        window_ms=window_ms,
    )
    if isinstance(bind_engine.pool, StaticPool):
        with _SQLITE_MEM_LOCK:
            with bind_engine.begin() as conn:
                row = conn.execute(upsert_stmt).one()
                return int(row[0]), int(row[1])

    with bind_engine.begin() as conn:
        row = conn.execute(upsert_stmt).one()
        return int(row[0]), int(row[1])


def _consume_database_bucket_on_session(
    db: Session,
    bucket_key: str,
    *,
    window_ms: int,
    now_ms: int,
) -> Tuple[int, int]:
    bind_engine = _unwrap_engine(db.get_bind())
    upsert_stmt = build_rate_limit_upsert_statement(
        bind_engine.dialect.name,
        bucket_key,
        now_ms=now_ms,
        window_ms=window_ms,
    )

    def _run() -> Tuple[int, int]:
        try:
            row = db.execute(upsert_stmt).one()
            db.commit()
            return int(row[0]), int(row[1])
        except Exception:
            try:
                db.rollback()
            except Exception:
                pass
            raise

    if isinstance(bind_engine.pool, StaticPool):
        with _SQLITE_MEM_LOCK:
            return _run()
    return _run()


def _consume_database_for_request(
    *,
    request: Request,
    db: Optional[Session],
    bucket_key: str,
    window_ms: int,
    now_ms: int,
) -> Tuple[int, int]:
    if db is not None:
        return _consume_database_bucket_on_session(
            db,
            bucket_key,
            window_ms=window_ms,
            now_ms=now_ms,
        )

    override = request.app.dependency_overrides.get(get_db)
    if override is None:
        return _consume_database_bucket_on_engine(
            default_db_engine,
            bucket_key,
            window_ms=window_ms,
            now_ms=now_ms,
        )

    # Support test harnesses overriding `get_db` without holding a concurrent second pool slot
    override_result = override()
    if inspect.isgenerator(override_result):
        try:
            override_db = next(override_result)
            return _consume_database_bucket_on_session(
                override_db,
                bucket_key,
                window_ms=window_ms,
                now_ms=now_ms,
            )
        finally:
            override_result.close()

    return _consume_database_bucket_on_session(
        override_result,
        bucket_key,
        window_ms=window_ms,
        now_ms=now_ms,
    )


def _enforce_rate_limit(
    *,
    request: Request,
    response: Response,
    db: Optional[Session],
    scope: str,
    rule_attr: str,
    subject_key: Optional[str] = None,
) -> None:
    if not settings.RATE_LIMIT_ENABLED:
        if settings.ENVIRONMENT in STRICT_ENVIRONMENTS:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Rate limiting configuration unavailable.",
            )
        return

    try:
        rule = parse_rate_limit_rule(getattr(settings, rule_attr))
    except ValueError:
        logger.error("Invalid rate-limit rule configuration for scope=%s", scope)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Rate limiting configuration unavailable.",
        ) from None

    storage = (settings.RATE_LIMIT_STORAGE_URL or "").strip().lower()
    if settings.ENVIRONMENT in STRICT_ENVIRONMENTS:
        single_worker_staging_ok = (
            settings.ENVIRONMENT in ("staging", "stage")
            and storage == "memory://"
            and settings.ALLOW_SINGLE_WORKER_MEMORY_RATE_LIMIT
            and settings.WEB_CONCURRENCY == 1
        )
        if storage != "database" and not single_worker_staging_ok:
            logger.error(
                "Fail-closed strict rate limiter: invalid storage configuration for env=%s scope=%s",
                settings.ENVIRONMENT,
                scope,
            )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Rate limiting backend is not configured.",
            )

    client_key = subject_key or f"ip:{resolve_client_ip(request, app_settings=settings)}"
    bucket_key = f"{scope}:{client_key}"[:255]
    now_ms = int(time.time() * 1000)
    window_ms = rule.window_seconds * 1000

    try:
        if storage == "database":
            count, reset_ms = _consume_database_for_request(
                request=request,
                db=db,
                bucket_key=bucket_key,
                window_ms=window_ms,
                now_ms=now_ms,
            )
        elif storage in ("memory://", "memory", ""):
            if settings.ENVIRONMENT in ("production", "prod"):
                raise RuntimeError("Process-local memory rate limiter cannot be used in production.")
            count, reset_ms = _consume_memory_bucket(
                bucket_key,
                window_ms=window_ms,
                now_ms=now_ms,
            )
        else:
            raise RuntimeError(f"Unsupported rate-limit storage backend '{storage}'.")
    except Exception:
        # Fail closed on storage failure — never log credentials, passwords, or prompts
        logger.warning(
            "Rate-limit storage unavailable (fail-closed): scope=%s env=%s",
            scope,
            settings.ENVIRONMENT,
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Rate limiting service temporarily unavailable.",
        ) from None

    remaining = max(0, rule.limit - count)
    retry_after = max(1, math.ceil((reset_ms - now_ms) / 1000))
    reset_epoch_s = max(1, math.ceil(reset_ms / 1000))

    rate_headers = {
        "X-RateLimit-Limit": str(rule.limit),
        "X-RateLimit-Remaining": str(remaining),
        "X-RateLimit-Reset": str(reset_epoch_s),
    }

    if count > rule.limit:
        rate_headers["Retry-After"] = str(retry_after)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Please try again later.",
            headers=rate_headers,
        )

    for key, val in rate_headers.items():
        response.headers[key] = val


def rate_limit_dependency(scope: str, rule_attr: str):
    """
    Build a FastAPI dependency that enforces IP-keyed rate limits on an endpoint.
    Executes and releases its own short DB transaction before endpoint `Depends(get_db)`
    so requests never hold two simultaneous pool connections.
    """

    def _dependency(
        request: Request,
        response: Response,
    ) -> None:
        _enforce_rate_limit(
            request=request,
            response=response,
            db=None,
            scope=scope,
            rule_attr=rule_attr,
        )

    return _dependency


def enforce_user_or_ip_rate_limit(
    *,
    request: Request,
    response: Response,
    db: Session,
    scope: str,
    rule_attr: str,
    user_id: Optional[int] = None,
) -> None:
    """
    Enforce rate limit keyed by authenticated user ID (when available) or client IP,
    reusing the caller's existing DB session so no duplicate connection is checked out.
    """
    subject_key = f"user:{user_id}" if user_id is not None else None
    _enforce_rate_limit(
        request=request,
        response=response,
        db=db,
        scope=scope,
        rule_attr=rule_attr,
        subject_key=subject_key,
    )
