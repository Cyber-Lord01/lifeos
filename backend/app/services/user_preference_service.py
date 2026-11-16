"""Domain service for persistent user-scoped preferences (IANA timezone)."""

from datetime import datetime
from typing import Optional

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.user_preference import UserPreference
from app.services.exceptions import DomainValidationError
from app.services.time_utils import (
    DEFAULT_TIMEZONE,
    DateRangeResolution,
    is_valid_timezone,
    normalize_timezone_name,
    resolve_date_expression,
)


def get_user_preference(
    db: Session,
    user_id: int,
) -> Optional[UserPreference]:
    """Fetch the user's persisted preference record, or `None` if absent."""
    return (
        db.query(UserPreference)
        .filter(UserPreference.user_id == user_id)
        .first()
    )


def get_effective_user_timezone(
    db: Session,
    user_id: int,
) -> str:
    """Resolve the user's persisted IANA timezone, falling back explicitly to `'UTC'`."""
    record = get_user_preference(db, user_id)
    if record is None or not record.timezone or not record.timezone.strip():
        return DEFAULT_TIMEZONE
    try:
        return normalize_timezone_name(record.timezone)
    except DomainValidationError:
        return DEFAULT_TIMEZONE


def resolve_user_date_range(
    db: Session,
    user_id: int,
    expression: str,
    *,
    reference_utc: Optional[datetime] = None,
) -> DateRangeResolution:
    """Resolve a date or relative phrase strictly using the user's persisted timezone."""
    effective_tz = get_effective_user_timezone(db, user_id)
    return resolve_date_expression(
        expression,
        tz_name=effective_tz,
        reference_utc=reference_utc,
    )


def _validate_explicit_timezone(timezone_name: str) -> str:
    if not isinstance(timezone_name, str) or not timezone_name.strip():
        raise DomainValidationError(
            "timezone must be a valid non-empty IANA timezone name",
            field="timezone",
        )
    cleaned = timezone_name.strip()
    if not is_valid_timezone(cleaned):
        raise DomainValidationError(
            f"Unsupported or invalid IANA timezone '{cleaned}'",
            field="timezone",
        )
    return normalize_timezone_name(cleaned)


def get_or_create_user_preference(
    db: Session,
    user_id: int,
    *,
    commit: bool = True,
) -> UserPreference:
    """Retrieve or safely create a default (`UTC`) preference record for `user_id`."""
    existing = get_user_preference(db, user_id)
    if existing is not None:
        return existing

    record = UserPreference(user_id=user_id, timezone=DEFAULT_TIMEZONE)
    db.add(record)
    if not commit:
        db.flush()
        return record

    try:
        db.commit()
        db.refresh(record)
        return record
    except IntegrityError:
        db.rollback()
        raced = get_user_preference(db, user_id)
        if raced is not None:
            return raced
        raise


def update_user_timezone(
    db: Session,
    user_id: int,
    timezone_name: str,
    *,
    commit: bool = True,
) -> UserPreference:
    """Safely create or update the authenticated user's persisted IANA timezone."""
    canonical_tz = _validate_explicit_timezone(timezone_name)

    existing = get_user_preference(db, user_id)
    if existing is None:
        record = UserPreference(user_id=user_id, timezone=canonical_tz)
        db.add(record)
        if not commit:
            db.flush()
            return record
        try:
            db.commit()
            db.refresh(record)
            return record
        except IntegrityError:
            db.rollback()
            existing = get_user_preference(db, user_id)
            if existing is None:
                raise

    existing.timezone = canonical_tz
    existing.updated_at = datetime.now()
    if commit:
        db.commit()
        db.refresh(existing)
    else:
        db.flush()
    return existing
