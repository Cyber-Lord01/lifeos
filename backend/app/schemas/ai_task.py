"""Shared dependency-neutral Pydantic and validation contracts for AI task actions."""

from datetime import datetime
import re
from typing import Any, Final, Literal, Optional
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.services.exceptions import DomainValidationError
from app.services.time_utils import parse_iso_date

_CONTROL_CHAR_RE: Final[re.Pattern[str]] = re.compile(r"[\x00-\x1f\x7f]")
_RECORD_ID_RE: Final[re.Pattern[str]] = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$")
_UUID_LIKE_RE: Final[re.Pattern[str]] = re.compile(
    r"^[A-Za-z0-9]{8}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{12}$"
)
_ISO_DATE_ASCII_RE: Final[re.Pattern[str]] = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
_ISO_DATETIME_STRICT_RE: Final[re.Pattern[str]] = re.compile(
    r"^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]{1,6})?)?(?:Z|[+-][0-9]{2}:?[0-9]{2})?$"
)
_SNAPSHOT_NAIVE_ISO_RE: Final[re.Pattern[str]] = re.compile(
    r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{6})?$"
)
MAX_PROPOSE_DUE_DATE_LENGTH: Final[int] = 64


class PendingChecklistItemInput(BaseModel):
    """
    Strictly validated canonical subtask item for pending 'create_task' AI confirmations.

    Isolated from the shared Task API ChecklistItemSchema so AI action proposals
    fail closed on unknown nested keys, blank/whitespace-only identifiers or titles,
    or non-boolean completion flags without altering existing Task API compatibility.
    """

    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1, max_length=100)
    title: str = Field(..., min_length=1, max_length=200)
    completed: bool = Field(default=False)

    @field_validator("id", mode="before")
    @classmethod
    def normalize_item_id(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("Checklist item id must be a non-empty string.")
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Checklist item id cannot be blank.")
        return cleaned

    @field_validator("title", mode="before")
    @classmethod
    def normalize_item_title(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("Checklist item title must be a non-empty string.")
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Checklist item title cannot be blank.")
        return cleaned

    @field_validator("completed", mode="before")
    @classmethod
    def require_strict_completed_bool(cls, value: Any) -> bool:
        if not isinstance(value, bool):
            raise ValueError("Checklist item 'completed' must be a strict boolean.")
        return value


def validate_propose_due_date_iso(value: Any) -> Optional[str]:
    """
    Validate and normalize an ISO-8601 date or datetime string per the
    `propose_create_task` top-level `due_date` schema contract.
    """
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("due_date must be an ISO-8601 date or datetime string.")
    if _CONTROL_CHAR_RE.search(value):
        raise ValueError("due_date contains unsupported control characters.")
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > MAX_PROPOSE_DUE_DATE_LENGTH:
        raise ValueError(
            f"due_date exceeds maximum length of {MAX_PROPOSE_DUE_DATE_LENGTH} characters."
        )
    if _ISO_DATE_ASCII_RE.match(cleaned):
        try:
            parse_iso_date(cleaned, field="due_date")
        except DomainValidationError as exc:
            raise ValueError(str(exc)) from exc
        return cleaned
    if _ISO_DATETIME_STRICT_RE.match(cleaned):
        try:
            parsed_input = (
                cleaned[:-1] + "+00:00" if cleaned.endswith("Z") else cleaned
            )
            datetime.fromisoformat(parsed_input)
        except ValueError as exc:
            raise ValueError(f"due_date is not a valid ISO-8601 datetime: '{cleaned}'") from exc
        return cleaned
    raise ValueError(
        "due_date must use strict YYYY-MM-DD or ISO-8601 datetime format (YYYY-MM-DDTHH:MM[:SS][Z|+-HH:MM])."
    )


def is_valid_propose_due_date_value(value: Any) -> bool:
    """Return True iff `value` strictly conforms to `ProposeCreateTaskArgs.due_date`."""
    try:
        validate_propose_due_date_iso(value)
        return True
    except ValueError:
        return False


def validate_task_client_id_strict(value: Any) -> str:
    """Validate a required non-blank, control-char-free Task `client_id`."""
    if not isinstance(value, str):
        raise ValueError("Task client_id must be a non-empty string.")
    if _CONTROL_CHAR_RE.search(value):
        raise ValueError("Task client_id contains disallowed control characters.")
    cleaned = value.strip()
    if not cleaned or len(cleaned) > 100:
        raise ValueError("Task client_id must be between 1 and 100 characters.")
    if ".." in cleaned or not _RECORD_ID_RE.match(cleaned):
        raise ValueError("Task client_id contains invalid identifier characters.")
    if _UUID_LIKE_RE.match(cleaned):
        try:
            uuid.UUID(cleaned)
        except ValueError as exc:
            raise ValueError("Task client_id looks like a UUID but is malformed.") from exc
    return cleaned


def validate_snapshot_updated_at_iso(value: Any) -> str:
    """Validate a server-recorded naive ISO-8601 `updated_at` timestamp string."""
    if not isinstance(value, str):
        raise ValueError("expected_updated_at must be an ISO-8601 datetime string.")
    if _CONTROL_CHAR_RE.search(value):
        raise ValueError("expected_updated_at contains disallowed control characters.")
    cleaned = value.strip()
    if not _SNAPSHOT_NAIVE_ISO_RE.match(cleaned):
        raise ValueError(
            "expected_updated_at must use canonical ISO-8601 format (YYYY-MM-DDTHH:MM:SS.ffffff)."
        )
    try:
        parsed = datetime.fromisoformat(cleaned)
    except ValueError as exc:
        raise ValueError("expected_updated_at is not a valid calendar datetime.") from exc
    return parsed.isoformat(timespec="microseconds")


class PendingCompleteTaskInput(BaseModel):
    """
    Strictly validated canonical payload for pending 'complete_task' AI confirmations.

    Binds the proposal to exact target Task identifiers (`task_id`, `client_id`),
    expected incomplete status (`expected_is_completed=False`), and an identifying-state
    snapshot (`title`, `due_date`, `priority`, `schedule_bucket`, `expected_updated_at`)
    constructed solely by the backend from the owned database record.
    """

    model_config = ConfigDict(extra="forbid")

    task_id: int = Field(..., ge=1, le=2_147_483_647)
    client_id: str = Field(..., min_length=1, max_length=100)
    title: str = Field(..., min_length=1, max_length=120)
    expected_is_completed: Literal[False] = False
    expected_updated_at: str = Field(..., min_length=19, max_length=40)
    due_date: Optional[str] = Field(default=None, max_length=64)
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    schedule_bucket: Literal["today", "upcoming", "someday"] = "today"

    @field_validator("task_id", mode="before")
    @classmethod
    def require_strict_task_id(cls, value: Any) -> int:
        if isinstance(value, bool) or not isinstance(value, int):
            raise ValueError("task_id must be a positive integer.")
        if value < 1 or value > 2_147_483_647:
            raise ValueError("task_id must be between 1 and 2147483647.")
        return value

    @field_validator("client_id", mode="before")
    @classmethod
    def validate_client_id(cls, value: Any) -> str:
        return validate_task_client_id_strict(value)

    @field_validator("title", mode="before")
    @classmethod
    def validate_title(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("Task title must be a non-empty string.")
        if _CONTROL_CHAR_RE.search(value):
            raise ValueError("Task title contains disallowed control characters.")
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Task title cannot be blank.")
        if len(cleaned) > 120:
            raise ValueError("Task title exceeds maximum length of 120 characters.")
        return cleaned

    @field_validator("expected_is_completed", mode="before")
    @classmethod
    def require_strict_false_completion(cls, value: Any) -> bool:
        if value is not False:
            raise ValueError("expected_is_completed must be strict boolean false.")
        return False

    @field_validator("expected_updated_at", mode="before")
    @classmethod
    def validate_updated_at(cls, value: Any) -> str:
        return validate_snapshot_updated_at_iso(value)

    @field_validator("due_date", mode="before")
    @classmethod
    def validate_due_date(cls, value: Any) -> Optional[str]:
        return validate_propose_due_date_iso(value)

    @field_validator("priority", "schedule_bucket", mode="before")
    @classmethod
    def normalize_enum_str(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("Task enum snapshot attribute must be a string.")
        if _CONTROL_CHAR_RE.search(value):
            raise ValueError("Task enum snapshot attribute contains control characters.")
        cleaned = value.strip().lower()
        if not cleaned:
            raise ValueError("Task enum snapshot attribute cannot be blank.")
        return cleaned

    @model_validator(mode="after")
    def verify_consistent_snapshot(self) -> "PendingCompleteTaskInput":
        return self


__all__ = [
    "MAX_PROPOSE_DUE_DATE_LENGTH",
    "PendingChecklistItemInput",
    "PendingCompleteTaskInput",
    "is_valid_propose_due_date_value",
    "validate_propose_due_date_iso",
    "validate_snapshot_updated_at_iso",
    "validate_task_client_id_strict",
]
