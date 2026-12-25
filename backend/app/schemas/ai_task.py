"""Shared dependency-neutral Pydantic and validation contracts for AI task actions."""

from datetime import datetime
import json
import re
import secrets
from typing import Any, Final, List, Literal, Optional
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.services.exceptions import DomainValidationError
from app.services.time_utils import get_local_today, parse_iso_date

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
_TASK_CLOCK_12H_RE: Final[re.Pattern[str]] = re.compile(
    r"^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])\.?m\.?$",
    re.IGNORECASE,
)
_TASK_CLOCK_24H_RE: Final[re.Pattern[str]] = re.compile(
    r"^(\d{1,2}):(\d{2})(?::(\d{2}))?$"
)
MAX_PROPOSE_DUE_DATE_LENGTH: Final[int] = 64
MAX_TASK_COMPOSER_PAYLOAD_BYTES: Final[int] = 4096

TASK_PRIORITIES: Final[tuple[str, ...]] = ("low", "medium", "high", "urgent")
TASK_DOMAINS: Final[tuple[str, ...]] = ("work", "personal", "health", "finance", "growth")
TASK_RITUAL_TIMES: Final[tuple[str, ...]] = ("morning", "afternoon", "evening", "anytime")
TASK_SCHEDULE_BUCKETS: Final[tuple[str, ...]] = ("today", "upcoming", "someday")

TaskPriorityLiteral = Literal["low", "medium", "high", "urgent"]
TaskDomainLiteral = Literal["work", "personal", "health", "finance", "growth"]
TaskRitualTimeLiteral = Literal["morning", "afternoon", "evening", "anytime"]
TaskScheduleBucketLiteral = Literal["today", "upcoming", "someday"]


def generate_server_draft_id() -> str:
    """Generate a server-owned opaque Task Composer draft identifier."""
    return f"cmp_{secrets.token_urlsafe(18)}"


def validate_task_text_field(
    value: Any,
    *,
    field_name: str,
    max_length: int,
    required: bool = False,
) -> Optional[str]:
    """Validate, trim, and bound a task text field, rejecting control characters."""
    if value is None:
        if required:
            raise ValueError(f"{field_name} is required.")
        return None
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a string.")
    if _CONTROL_CHAR_RE.search(value):
        raise ValueError(f"{field_name} contains disallowed control characters.")
    cleaned = value.strip()
    if not cleaned:
        if required:
            raise ValueError(f"{field_name} cannot be blank.")
        return None
    if len(cleaned) > max_length:
        raise ValueError(f"{field_name} exceeds maximum length of {max_length} characters.")
    return cleaned


def validate_task_tag_defaulted(
    value: Any,
    *,
    field_name: str,
    max_length: int,
    default: str = "General",
) -> str:
    """Validate optional tag text and fall back cleanly to `default` when blank or None."""
    if value is None:
        return default
    cleaned = validate_task_text_field(
        value,
        field_name=field_name,
        max_length=max_length,
        required=False,
    )
    return cleaned or default


def normalize_task_enum_value(
    value: Any,
    *,
    field_name: str,
    allowed: tuple[str, ...],
    default: Optional[str] = None,
) -> str:
    """Validate and normalize a lowercase enumerated task attribute against `allowed`."""
    if value is None and default is not None:
        return default
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a string.")
    if _CONTROL_CHAR_RE.search(value):
        raise ValueError(f"{field_name} contains disallowed control characters.")
    cleaned = value.strip().lower()
    if not cleaned:
        raise ValueError(f"{field_name} cannot be blank.")
    if cleaned not in allowed:
        raise ValueError(
            f"Unsupported {field_name} '{cleaned}'. Allowed values: {', '.join(allowed)}."
        )
    return cleaned


def validate_task_date_only_iso(
    value: Any,
    *,
    field_name: str = "due_date",
) -> Optional[str]:
    """Strictly validate a date-only ASCII YYYY-MM-DD calendar date without time/timezone drift."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a YYYY-MM-DD date string.")
    if _CONTROL_CHAR_RE.search(value):
        raise ValueError(f"{field_name} contains unsupported control characters.")
    cleaned = value.strip()
    if not cleaned:
        return None
    if not _ISO_DATE_ASCII_RE.match(cleaned):
        raise ValueError(f"{field_name} must use strict YYYY-MM-DD date format.")
    try:
        parsed = parse_iso_date(cleaned, field=field_name)
    except DomainValidationError as exc:
        raise ValueError(str(exc)) from exc
    return parsed.isoformat()


def validate_task_time_slot_24h(
    value: Any,
    *,
    field_name: str = "time_slot",
) -> Optional[str]:
    """Strictly parse a 12h or 24h clock time string into canonical 24-hour 'HH:MM' format."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a time string.")
    if _CONTROL_CHAR_RE.search(value):
        raise ValueError(f"{field_name} contains unsupported control characters.")
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > 20:
        raise ValueError(f"{field_name} must use HH:MM (24-hour) or HH:MM AM/PM format.")

    m12 = _TASK_CLOCK_12H_RE.match(cleaned)
    if m12:
        hour = int(m12.group(1))
        minute = int(m12.group(2))
        sec_str = m12.group(3)
        meridiem = m12.group(4).lower()
        if hour < 1 or hour > 12 or minute < 0 or minute > 59:
            raise ValueError(f"{field_name} contains an invalid clock time: '{cleaned}'.")
        if sec_str is not None and int(sec_str) != 0:
            raise ValueError(f"{field_name} must use minute precision (HH:MM).")
        hour24 = 0 if hour == 12 else hour
        if meridiem == "p":
            hour24 += 12
        return f"{hour24:02d}:{minute:02d}"

    m24 = _TASK_CLOCK_24H_RE.match(cleaned)
    if m24:
        hour24 = int(m24.group(1))
        minute = int(m24.group(2))
        sec_str = m24.group(3)
        if hour24 < 0 or hour24 > 23 or minute < 0 or minute > 59:
            raise ValueError(f"{field_name} contains an invalid 24-hour clock time: '{cleaned}'.")
        if sec_str is not None and int(sec_str) != 0:
            raise ValueError(f"{field_name} must use minute precision (HH:MM).")
        return f"{hour24:02d}:{minute:02d}"

    raise ValueError(f"{field_name} must use strict HH:MM (24-hour) or HH:MM AM/PM format.")


def check_task_composer_payload_size(payload: dict[str, Any], *, max_bytes: int = MAX_TASK_COMPOSER_PAYLOAD_BYTES) -> None:
    """Enforce bounded UTF-8 JSON size for Task Composer payloads."""
    encoded_size = len(
        json.dumps(payload, separators=(",", ":"), sort_keys=True, allow_nan=False).encode("utf-8")
    )
    if encoded_size > max_bytes:
        raise ValueError(
            f"Task composer payload exceeds maximum allowed size of {max_bytes} bytes."
        )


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


def resolve_default_task_schedule_bucket(
    *,
    explicit_bucket: Optional[str],
    due_date_iso: Optional[str],
    effective_timezone: str,
    reference_utc: Optional[datetime] = None,
) -> TaskScheduleBucketLiteral:
    """Resolve explicit or timezone-aware default schedule_bucket for a task draft."""
    if explicit_bucket is not None:
        return explicit_bucket  # type: ignore[return-value]
    if due_date_iso is not None:
        parsed_due = parse_iso_date(due_date_iso, field="due_date")
        local_today = get_local_today(effective_timezone, reference_utc=reference_utc)
        if parsed_due > local_today:
            return "upcoming"
    return "today"


class TaskComposerFieldsBase(BaseModel):
    """Shared strictly validated editable fields for Copilot Task Composer workflows."""

    model_config = ConfigDict(extra="forbid")

    title: Optional[str] = Field(default=None, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    due_date: Optional[str] = Field(default=None, max_length=10)
    time_slot: Optional[str] = Field(default=None, max_length=20)
    priority: TaskPriorityLiteral = "medium"
    category: Optional[str] = Field(default="General", max_length=50)
    domain: TaskDomainLiteral = "work"
    project_tag: Optional[str] = Field(default="General", max_length=100)
    ritual_time: TaskRitualTimeLiteral = "anytime"
    schedule_bucket: Optional[TaskScheduleBucketLiteral] = "today"

    @field_validator("title", mode="before")
    @classmethod
    def normalize_composer_title(cls, value: Any) -> Optional[str]:
        return validate_task_text_field(
            value,
            field_name="title",
            max_length=120,
            required=False,
        )

    @field_validator("description", mode="before")
    @classmethod
    def normalize_composer_description(cls, value: Any) -> Optional[str]:
        return validate_task_text_field(
            value,
            field_name="description",
            max_length=500,
            required=False,
        )

    @field_validator("due_date", mode="before")
    @classmethod
    def normalize_composer_due_date(cls, value: Any) -> Optional[str]:
        return validate_task_date_only_iso(value, field_name="due_date")

    @field_validator("time_slot", mode="before")
    @classmethod
    def normalize_composer_time_slot(cls, value: Any) -> Optional[str]:
        return validate_task_time_slot_24h(value, field_name="time_slot")

    @field_validator("priority", mode="before")
    @classmethod
    def normalize_composer_priority(cls, value: Any) -> str:
        return normalize_task_enum_value(
            value,
            field_name="priority",
            allowed=TASK_PRIORITIES,
            default="medium",
        )

    @field_validator("category", mode="before")
    @classmethod
    def normalize_composer_category(cls, value: Any) -> str:
        return validate_task_tag_defaulted(
            value,
            field_name="category",
            max_length=50,
            default="General",
        )

    @field_validator("domain", mode="before")
    @classmethod
    def normalize_composer_domain(cls, value: Any) -> str:
        return normalize_task_enum_value(
            value,
            field_name="domain",
            allowed=TASK_DOMAINS,
            default="work",
        )

    @field_validator("project_tag", mode="before")
    @classmethod
    def normalize_composer_project_tag(cls, value: Any) -> str:
        return validate_task_tag_defaulted(
            value,
            field_name="project_tag",
            max_length=100,
            default="General",
        )

    @field_validator("ritual_time", mode="before")
    @classmethod
    def normalize_composer_ritual_time(cls, value: Any) -> str:
        return normalize_task_enum_value(
            value,
            field_name="ritual_time",
            allowed=TASK_RITUAL_TIMES,
            default="anytime",
        )

    @field_validator("schedule_bucket", mode="before")
    @classmethod
    def normalize_composer_schedule_bucket(cls, value: Any) -> Optional[str]:
        if value is None:
            return None
        return normalize_task_enum_value(
            value,
            field_name="schedule_bucket",
            allowed=TASK_SCHEDULE_BUCKETS,
            default=None,
        )

    @model_validator(mode="after")
    def verify_bounded_composer_size(self) -> "TaskComposerFieldsBase":
        check_task_composer_payload_size(self.model_dump(mode="json"))
        return self


class AITaskComposerDraft(TaskComposerFieldsBase):
    """
    Strictly validated structured Task Composer draft emitted by the backend AI layer.
    Carries zero database IDs, ownership metadata, action tokens, or execution flags.
    """

    draft_id: str = Field(..., min_length=1, max_length=64)
    schedule_bucket: TaskScheduleBucketLiteral = "today"
    missing_required_fields: List[Literal["title"]] = Field(default_factory=list)

    @field_validator("draft_id", mode="before")
    @classmethod
    def validate_draft_id(cls, value: Any) -> str:
        cleaned = validate_task_text_field(
            value,
            field_name="draft_id",
            max_length=64,
            required=True,
        )
        assert cleaned is not None
        return cleaned

    @field_validator("schedule_bucket", mode="before")
    @classmethod
    def require_resolved_schedule_bucket(cls, value: Any) -> str:
        return normalize_task_enum_value(
            value,
            field_name="schedule_bucket",
            allowed=TASK_SCHEDULE_BUCKETS,
            default="today",
        )

    @model_validator(mode="after")
    def sync_missing_required_fields(self) -> "AITaskComposerDraft":
        expected: List[Literal["title"]] = ["title"] if self.title is None else []
        if self.missing_required_fields != expected:
            object.__setattr__(self, "missing_required_fields", expected)
        check_task_composer_payload_size(self.model_dump(mode="json"))
        return self


class AIActiveTaskDraftInput(TaskComposerFieldsBase):
    """
    Untrusted, client-supplied active Task Composer draft forwarded during conversational
    refinement. Strictly forbids server IDs, action IDs, execution state, or extra keys.
    """

    schedule_bucket: Optional[TaskScheduleBucketLiteral] = None


class AITaskComposerProposeRequest(TaskComposerFieldsBase):
    """
    Validated payload submitted from the Copilot Task Composer to create a pending
    Task creation confirmation (`status='pending'`) without executing task creation.
    """

    title: str = Field(..., min_length=1, max_length=120)
    schedule_bucket: Optional[TaskScheduleBucketLiteral] = None

    @field_validator("title", mode="before")
    @classmethod
    def require_non_blank_title(cls, value: Any) -> str:
        cleaned = validate_task_text_field(
            value,
            field_name="title",
            max_length=120,
            required=True,
        )
        assert cleaned is not None
        return cleaned


__all__ = [
    "AIActiveTaskDraftInput",
    "AITaskComposerDraft",
    "AITaskComposerProposeRequest",
    "MAX_PROPOSE_DUE_DATE_LENGTH",
    "MAX_TASK_COMPOSER_PAYLOAD_BYTES",
    "PendingChecklistItemInput",
    "PendingCompleteTaskInput",
    "TASK_DOMAINS",
    "TASK_PRIORITIES",
    "TASK_RITUAL_TIMES",
    "TASK_SCHEDULE_BUCKETS",
    "TaskComposerFieldsBase",
    "TaskDomainLiteral",
    "TaskPriorityLiteral",
    "TaskRitualTimeLiteral",
    "TaskScheduleBucketLiteral",
    "check_task_composer_payload_size",
    "generate_server_draft_id",
    "is_valid_propose_due_date_value",
    "normalize_task_enum_value",
    "validate_propose_due_date_iso",
    "validate_snapshot_updated_at_iso",
    "validate_task_client_id_strict",
    "validate_task_date_only_iso",
    "validate_task_tag_defaulted",
    "validate_task_text_field",
    "validate_task_time_slot_24h",
]
