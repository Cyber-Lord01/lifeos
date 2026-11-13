"""Shared bounded query, pagination-cap, and LIKE-escaping helpers for domain services."""

from dataclasses import dataclass
from typing import Any, Final, Generic, Optional, TypeVar

from sqlalchemy import or_
from sqlalchemy.sql.elements import ColumnElement

from app.services.exceptions import DomainValidationError

T = TypeVar("T")

MAX_LIST_LIMIT: Final[int] = 25
DEFAULT_LIST_LIMIT: Final[int] = 25
MAX_SEARCH_QUERY_LENGTH: Final[int] = 200


@dataclass(frozen=True, slots=True)
class BoundedQueryResult(Generic[T]):
    """Result envelope for bounded read queries returning up to `MAX_LIST_LIMIT` rows."""

    items: list[T]
    total_matched: int
    truncated: bool
    limit_applied: int


def normalize_bounded_limit(
    limit: Optional[int],
    *,
    default: int = DEFAULT_LIST_LIMIT,
) -> int:
    """Validate `limit` (>= 1) and cap it at `MAX_LIST_LIMIT` (25)."""
    candidate = default if limit is None else limit
    if isinstance(candidate, bool) or not isinstance(candidate, int):
        raise DomainValidationError(
            "limit must be an integer between 1 and 25",
            field="limit",
        )
    if candidate < 1:
        raise DomainValidationError("limit must be at least 1", field="limit")
    return min(candidate, MAX_LIST_LIMIT)


def escape_like_pattern(
    search_query: Optional[str],
    *,
    max_length: int = MAX_SEARCH_QUERY_LENGTH,
) -> Optional[str]:
    """Normalize `search_query` and escape SQL LIKE wildcards (`\\`, `%`, `_`)."""
    if search_query is None:
        return None
    if not isinstance(search_query, str):
        raise DomainValidationError("search_query must be a string", field="search_query")

    cleaned = search_query.strip()
    if not cleaned:
        return None
    if len(cleaned) > max_length:
        raise DomainValidationError(
            f"search_query exceeds maximum length of {max_length} characters",
            field="search_query",
        )

    escaped = (
        cleaned.replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
    )
    return f"%{escaped}%"


def build_ilike_search_filter(pattern: str, *columns: Any) -> ColumnElement[bool]:
    """Build a case-insensitive escaped SQL LIKE OR predicate across `columns`."""
    return or_(*(column.ilike(pattern, escape="\\") for column in columns))
