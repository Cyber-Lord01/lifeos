"""Domain service for persistent user-specific AI context and domain permissions."""

from datetime import datetime
from typing import Dict, Final, Optional

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.ai.types import (
    RuntimePrivacyRestrictions,
    UserPrivacyPermissions,
    intersect_privacy_permissions,
)
from app.models.ai_permission import UserAIPermission
from app.services.exceptions import DomainValidationError

AI_PERMISSION_FIELDS: Final[tuple[str, ...]] = (
    "allow_tasks_context",
    "allow_tasks_write",
    "allow_calendar_context",
    "allow_calendar_write",
    "allow_finance_context",
    "allow_private_notes",
    "allow_personal_context",
)
_UPDATABLE_AI_PERMISSION_SET: Final[frozenset[str]] = frozenset(AI_PERMISSION_FIELDS)


def permission_record_to_privacy_permissions(
    record: Optional[UserAIPermission],
) -> UserPrivacyPermissions:
    """Convert a persisted `UserAIPermission` row into strict runtime permissions.

    - Missing permission records always fail closed (`False` across all personal/domain scopes).
    - Every permission remains independent: `allow_personal_context=True` NEVER
      implicitly enables Tasks, Calendar, Habits, Preferences, Finance, or Private Notes.
    """
    if record is None:
        return UserPrivacyPermissions(
            allow_general_context=True,
            allow_tasks_context=False,
            allow_tasks_write=False,
            allow_calendar_context=False,
            allow_calendar_write=False,
            allow_habits_context=False,
            allow_preferences_context=False,
            allow_personal_context=False,
            allow_finance_context=False,
            allow_private_notes=False,
            ephemeral_mode=False,
        )

    return UserPrivacyPermissions(
        allow_general_context=True,
        allow_tasks_context=bool(record.allow_tasks_context),
        allow_tasks_write=bool(record.allow_tasks_write),
        allow_calendar_context=bool(record.allow_calendar_context),
        allow_calendar_write=bool(record.allow_calendar_write),
        allow_habits_context=False,
        allow_preferences_context=False,
        allow_personal_context=bool(record.allow_personal_context),
        allow_finance_context=bool(record.allow_finance_context),
        allow_private_notes=bool(record.allow_private_notes),
        ephemeral_mode=False,
    )


def get_user_ai_permission(
    db: Session,
    user_id: int,
) -> Optional[UserAIPermission]:
    """Fetch the user's persisted AI permission record, or `None` if absent."""
    return (
        db.query(UserAIPermission)
        .filter(UserAIPermission.user_id == user_id)
        .first()
    )


def resolve_user_privacy_permissions(
    db: Session,
    user_id: int,
) -> UserPrivacyPermissions:
    """Resolve runtime `UserPrivacyPermissions` for `user_id` (fail-closed when missing)."""
    record = get_user_ai_permission(db, user_id)
    return permission_record_to_privacy_permissions(record)


def resolve_effective_privacy_permissions(
    db: Session,
    user_id: int,
    *,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    runtime_permissions: Optional[UserPrivacyPermissions] = None,
    ephemeral_mode: bool = False,
) -> UserPrivacyPermissions:
    """
    Resolve persisted DB consent for `user_id` narrowed by optional runtime restrictions.
    Persisted DB consent remains the strict upper authorization boundary; missing DB
    records remain fail-closed (`False` across all personal/sensitive categories).
    """
    db_permissions = resolve_user_privacy_permissions(db, user_id)
    return intersect_privacy_permissions(
        db_permissions,
        runtime_restrictions=runtime_restrictions,
        runtime_permissions=runtime_permissions,
        ephemeral_mode=ephemeral_mode,
    )


def get_or_create_user_ai_permission(
    db: Session,
    user_id: int,
    *,
    commit: bool = True,
) -> UserAIPermission:
    """Retrieve or safely create a default (all-False) permission record for `user_id`."""
    existing = get_user_ai_permission(db, user_id)
    if existing is not None:
        return existing

    record = UserAIPermission(
        user_id=user_id,
        allow_tasks_context=False,
        allow_tasks_write=False,
        allow_calendar_context=False,
        allow_calendar_write=False,
        allow_finance_context=False,
        allow_private_notes=False,
        allow_personal_context=False,
    )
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
        raced = get_user_ai_permission(db, user_id)
        if raced is not None:
            return raced
        raise


def _validate_permission_updates(updates: Dict[str, bool]) -> Dict[str, bool]:
    if not isinstance(updates, dict) or not updates:
        raise DomainValidationError(
            "At least one AI permission setting must be provided.",
            field="permissions",
        )

    validated: Dict[str, bool] = {}
    for key, value in updates.items():
        if key not in _UPDATABLE_AI_PERMISSION_SET:
            raise DomainValidationError(
                f"Unsupported AI permission field '{key}'.",
                field=str(key),
            )
        if not isinstance(value, bool):
            raise DomainValidationError(
                f"AI permission '{key}' must be a boolean.",
                field=key,
            )
        validated[key] = value
    return validated


def update_user_ai_permissions(
    db: Session,
    user_id: int,
    updates: Dict[str, bool],
    *,
    commit: bool = True,
) -> UserAIPermission:
    """Safely create or update persisted AI permission flags for `user_id`."""
    validated_updates = _validate_permission_updates(updates)

    existing = get_user_ai_permission(db, user_id)
    if existing is None:
        record = UserAIPermission(
            user_id=user_id,
            allow_tasks_context=validated_updates.get("allow_tasks_context", False),
            allow_tasks_write=validated_updates.get("allow_tasks_write", False),
            allow_calendar_context=validated_updates.get("allow_calendar_context", False),
            allow_calendar_write=validated_updates.get("allow_calendar_write", False),
            allow_finance_context=validated_updates.get("allow_finance_context", False),
            allow_private_notes=validated_updates.get("allow_private_notes", False),
            allow_personal_context=validated_updates.get("allow_personal_context", False),
        )
        db.add(record)
        if not commit:
            db.flush()
            return record
        try:
            db.commit()
            db.refresh(record)
            return record
        except IntegrityError:
            # Concurrent insert for the same user_id won the race; reload and apply updates.
            db.rollback()
            existing = get_user_ai_permission(db, user_id)
            if existing is None:
                raise

    for field_name, field_value in validated_updates.items():
        setattr(existing, field_name, field_value)
    existing.updated_at = datetime.now()

    if commit:
        db.commit()
        db.refresh(existing)
    else:
        db.flush()
    return existing
