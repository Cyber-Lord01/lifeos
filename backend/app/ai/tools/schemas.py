"""Strict argument schemas and execution safety bounds for approved AI tools."""

from dataclasses import dataclass
from datetime import date
import re
from typing import Any, Dict, Final, List, Literal, Optional, Type
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.ai.types import _assert_no_forbidden_identity_keys, _normalize_identity_key
from app.schemas.ai_calendar import (
    CALENDAR_EVENT_CATEGORIES,
    CalendarCategoryLiteral,
    EDITABLE_CALENDAR_UPDATE_FIELDS,
    MAX_CALENDAR_DESCRIPTION_LENGTH,
    MAX_CALENDAR_LOCATION_LENGTH,
    MAX_CALENDAR_TITLE_LENGTH,
    parse_and_normalize_calendar_clock_time,
    validate_calendar_date_iso,
)
from app.schemas.ai_task import (
    PendingChecklistItemInput,
    TASK_DOMAINS,
    TASK_PRIORITIES,
    TASK_RITUAL_TIMES,
    TASK_SCHEDULE_BUCKETS,
    TaskComposerFieldsBase,
    validate_propose_due_date_iso,
)
from app.services.exceptions import DomainValidationError
from app.services.query_utils import MAX_LIST_LIMIT, MAX_SEARCH_QUERY_LENGTH
from app.services.time_utils import (
    parse_iso_date,
    parse_task_due_bound,
    resolve_date_expression,
)

# Architectural execution and output limits (Section 8)
MAX_TOOL_LIST_LIMIT: Final[int] = MAX_LIST_LIMIT
MAX_TOOL_OUTPUT_BYTES: Final[int] = 8192
MAX_TOOL_CALLS_PER_REQUEST: Final[int] = 6
MAX_TOOL_CALLS_PER_RESPONSE: Final[int] = 1
MAX_PROVIDER_ROUND_TRIPS: Final[int] = 7
MAX_ORCHESTRATION_BUDGET_SECONDS: Final[float] = 28.0

_CONTROL_CHAR_RE: Final[re.Pattern[str]] = re.compile(r"[\x00-\x1f\x7f]")
_RECORD_ID_RE: Final[re.Pattern[str]] = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$")
_UUID_LIKE_RE: Final[re.Pattern[str]] = re.compile(
    r"^[A-Za-z0-9]{8}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{12}$"
)

_FORBIDDEN_OVERRIDE_KEYS: Final[frozenset[str]] = frozenset(
    {
        "user_id",
        "owner_id",
        "current_user_id",
        "actor_user_id",
        "acting_user_id",
        "authenticated_user_id",
        "timezone",
        "tz_name",
        "user_timezone",
        "permissions",
        "allow_tasks_context",
        "allow_tasks_write",
        "allow_calendar_context",
        "allow_finance_context",
        "allow_private_notes",
        "allow_personal_context",
        "ephemeral_mode",
    }
)


def _check_no_forbidden_override_keys(data: Any) -> Any:
    """Reject identity, permission, or timezone override keys in raw tool arguments."""
    if isinstance(data, dict):
        _assert_no_forbidden_identity_keys(data, context="tool arguments")
        for raw_key in data:
            if not isinstance(raw_key, str):
                raise ValueError("tool arguments must use string keys.")
            if _normalize_identity_key(raw_key) in _FORBIDDEN_OVERRIDE_KEYS:
                raise ValueError(
                    f"Tool arguments cannot override server-controlled field '{raw_key}'."
                )
    return data


def _clean_optional_text(
    value: Any,
    *,
    field_name: str,
    max_length: int,
    lowercase: bool = False,
) -> Optional[str]:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a string.")
    if _CONTROL_CHAR_RE.search(value):
        raise ValueError(f"{field_name} contains disallowed control characters.")
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > max_length:
        raise ValueError(
            f"{field_name} exceeds maximum length of {max_length} characters."
        )
    return cleaned.lower() if lowercase else cleaned


def _validate_strict_positive_int(
    value: Any,
    *,
    field_name: str,
    max_value: int = 2_147_483_647,
) -> Optional[int]:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{field_name} must be an integer.")
    if value < 1 or value > max_value:
        raise ValueError(f"{field_name} must be between 1 and {max_value}.")
    return value


def _validate_client_identifier(value: Any) -> Optional[str]:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("client_id must be a string.")
    if _CONTROL_CHAR_RE.search(value):
        raise ValueError("client_id contains disallowed control characters.")
    cleaned = value.strip()
    if not cleaned or len(cleaned) > 100:
        raise ValueError("client_id must be between 1 and 100 characters.")
    if ".." in cleaned or not _RECORD_ID_RE.match(cleaned):
        raise ValueError("client_id contains invalid identifier characters.")
    if _UUID_LIKE_RE.match(cleaned):
        try:
            uuid.UUID(cleaned)
        except ValueError as exc:
            raise ValueError("client_id looks like a UUID but is malformed.") from exc
    return cleaned


class _StrictToolArgsBase(BaseModel):
    """Base Pydantic model rejecting extra keys, identity overrides, and control characters."""

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="before")
    @classmethod
    def reject_forbidden_server_overrides(cls, data: Any) -> Any:
        return _check_no_forbidden_override_keys(data)


class ListTasksArgs(_StrictToolArgsBase):
    """Validated filter arguments for the read-only `list_tasks` tool."""

    search_query: Optional[str] = Field(default=None, max_length=MAX_SEARCH_QUERY_LENGTH)
    status: Optional[Literal["pending", "completed", "all"]] = Field(default=None)
    priority: Optional[Literal["low", "medium", "high", "urgent"]] = Field(default=None)
    category: Optional[str] = Field(default=None, max_length=50)
    domain: Optional[str] = Field(default=None, max_length=50)
    schedule_bucket: Optional[Literal["today", "upcoming", "someday"]] = Field(
        default=None
    )
    date_expression: Optional[str] = Field(default=None, max_length=80)
    due_from: Optional[str] = Field(default=None, max_length=40)
    due_to: Optional[str] = Field(default=None, max_length=40)
    limit: int = Field(default=MAX_TOOL_LIST_LIMIT, ge=1, le=MAX_TOOL_LIST_LIMIT)

    @field_validator("search_query", mode="before")
    @classmethod
    def validate_search_query(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(
            value, field_name="search_query", max_length=MAX_SEARCH_QUERY_LENGTH
        )

    @field_validator("status", mode="before")
    @classmethod
    def normalize_status(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(
            value, field_name="status", max_length=20, lowercase=True
        )

    @field_validator("priority", mode="before")
    @classmethod
    def normalize_priority(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(
            value, field_name="priority", max_length=20, lowercase=True
        )

    @field_validator("category", mode="before")
    @classmethod
    def validate_category(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(value, field_name="category", max_length=50)

    @field_validator("domain", mode="before")
    @classmethod
    def validate_domain(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(value, field_name="domain", max_length=50)

    @field_validator("schedule_bucket", mode="before")
    @classmethod
    def normalize_schedule_bucket(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(
            value, field_name="schedule_bucket", max_length=20, lowercase=True
        )

    @field_validator("date_expression", mode="before")
    @classmethod
    def validate_date_expression(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(
            value, field_name="date_expression", max_length=80
        )

    @field_validator("due_from", mode="before")
    @classmethod
    def validate_due_from(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(value, field_name="due_from", max_length=40)

    @field_validator("due_to", mode="before")
    @classmethod
    def validate_due_to(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(value, field_name="due_to", max_length=40)

    @field_validator("limit", mode="before")
    @classmethod
    def validate_limit(cls, value: Any) -> int:
        if value is None:
            return MAX_TOOL_LIST_LIMIT
        parsed = _validate_strict_positive_int(
            value, field_name="limit", max_value=MAX_TOOL_LIST_LIMIT
        )
        assert parsed is not None
        return parsed

    @model_validator(mode="after")
    def validate_date_filters(self) -> "ListTasksArgs":
        if self.date_expression is not None and (
            self.due_from is not None or self.due_to is not None
        ):
            raise ValueError(
                "Provide either date_expression or due_from/due_to, not both."
            )

        if self.date_expression is not None:
            try:
                resolve_date_expression(self.date_expression, tz_name="UTC")
            except DomainValidationError as exc:
                raise ValueError(str(exc)) from exc

        from_bound = None
        to_bound = None
        if self.due_from is not None:
            try:
                from_bound = parse_task_due_bound(
                    self.due_from,
                    is_upper_bound=False,
                    tz_name="UTC",
                    field="due_from",
                )
            except DomainValidationError as exc:
                raise ValueError(str(exc)) from exc
        if self.due_to is not None:
            try:
                to_bound = parse_task_due_bound(
                    self.due_to,
                    is_upper_bound=True,
                    tz_name="UTC",
                    field="due_to",
                )
            except DomainValidationError as exc:
                raise ValueError(str(exc)) from exc

        if from_bound is not None and to_bound is not None:
            if from_bound.dt > to_bound.inclusive_max:
                raise ValueError("due_from cannot be after due_to.")

        return self


class GetTaskArgs(_StrictToolArgsBase):
    """Validated identifier arguments for retrieving a single owned Task."""

    task_id: Optional[int] = Field(default=None, ge=1, le=2_147_483_647)
    client_id: Optional[str] = Field(default=None, min_length=1, max_length=100)

    @field_validator("task_id", mode="before")
    @classmethod
    def validate_task_id(cls, value: Any) -> Optional[int]:
        return _validate_strict_positive_int(value, field_name="task_id")

    @field_validator("client_id", mode="before")
    @classmethod
    def validate_client_id(cls, value: Any) -> Optional[str]:
        return _validate_client_identifier(value)

    @model_validator(mode="after")
    def require_single_identifier(self) -> "GetTaskArgs":
        if self.task_id is None and self.client_id is None:
            raise ValueError("Provide either task_id or client_id.")
        if self.task_id is not None and self.client_id is not None:
            raise ValueError("Provide only one of task_id or client_id, not both.")
        return self


class ListCalendarEventsArgs(_StrictToolArgsBase):
    """Validated filter arguments for the read-only `list_calendar_events` tool."""

    search_query: Optional[str] = Field(default=None, max_length=MAX_SEARCH_QUERY_LENGTH)
    date_expression: Optional[str] = Field(default=None, max_length=80)
    date: Optional[str] = Field(default=None, min_length=10, max_length=10)
    start_date: Optional[str] = Field(default=None, min_length=10, max_length=10)
    end_date: Optional[str] = Field(default=None, min_length=10, max_length=10)
    category: Optional[str] = Field(default=None, max_length=30)
    limit: int = Field(default=MAX_TOOL_LIST_LIMIT, ge=1, le=MAX_TOOL_LIST_LIMIT)

    @field_validator("search_query", mode="before")
    @classmethod
    def validate_search_query(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(
            value, field_name="search_query", max_length=MAX_SEARCH_QUERY_LENGTH
        )

    @field_validator("date_expression", mode="before")
    @classmethod
    def validate_date_expression(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(
            value, field_name="date_expression", max_length=80
        )

    @field_validator("date", "start_date", "end_date", mode="before")
    @classmethod
    def clean_iso_date(cls, value: Any, info) -> Optional[str]:
        cleaned = _clean_optional_text(
            value, field_name=info.field_name, max_length=10
        )
        if cleaned is None:
            return None
        try:
            parsed = parse_iso_date(cleaned, field=info.field_name)
        except DomainValidationError as exc:
            raise ValueError(str(exc)) from exc
        return parsed.isoformat()

    @field_validator("category", mode="before")
    @classmethod
    def validate_category(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(value, field_name="category", max_length=30)

    @field_validator("limit", mode="before")
    @classmethod
    def validate_limit(cls, value: Any) -> int:
        if value is None:
            return MAX_TOOL_LIST_LIMIT
        parsed = _validate_strict_positive_int(
            value, field_name="limit", max_value=MAX_TOOL_LIST_LIMIT
        )
        assert parsed is not None
        return parsed

    @model_validator(mode="after")
    def validate_date_filters(self) -> "ListCalendarEventsArgs":
        if self.date_expression is not None and (
            self.date is not None
            or self.start_date is not None
            or self.end_date is not None
        ):
            raise ValueError(
                "Provide either date_expression or explicit date filters, not both."
            )
        if self.date is not None and (
            self.start_date is not None or self.end_date is not None
        ):
            raise ValueError(
                "Provide either exact date or start_date/end_date range, not both."
            )
        if self.start_date is not None and self.end_date is not None:
            if self.start_date > self.end_date:
                raise ValueError("start_date cannot be after end_date.")
        if self.date_expression is not None:
            try:
                resolve_date_expression(self.date_expression, tz_name="UTC")
            except DomainValidationError as exc:
                raise ValueError(str(exc)) from exc
        return self


class GetCalendarEventArgs(_StrictToolArgsBase):
    """Validated identifier arguments for retrieving a single owned CalendarEvent."""

    event_id: Optional[int] = Field(default=None, ge=1, le=2_147_483_647)
    client_id: Optional[str] = Field(default=None, min_length=1, max_length=100)

    @field_validator("event_id", mode="before")
    @classmethod
    def validate_event_id(cls, value: Any) -> Optional[int]:
        return _validate_strict_positive_int(value, field_name="event_id")

    @field_validator("client_id", mode="before")
    @classmethod
    def validate_client_id(cls, value: Any) -> Optional[str]:
        return _validate_client_identifier(value)

    @model_validator(mode="after")
    def require_single_identifier(self) -> "GetCalendarEventArgs":
        if self.event_id is None and self.client_id is None:
            raise ValueError("Provide either event_id or client_id.")
        if self.event_id is not None and self.client_id is not None:
            raise ValueError("Provide only one of event_id or client_id, not both.")
        return self


_PROPOSAL_FORBIDDEN_TASK_KEYS: Final[frozenset[str]] = frozenset(
    {
        "id",
        "client_id",
        "is_completed",
        "completed_at",
        "created_at",
        "updated_at",
    }
)


def _reject_control_chars(value: str, *, field_name: str) -> str:
    if _CONTROL_CHAR_RE.search(value):
        raise ValueError(f"{field_name} contains unsupported control characters.")
    return value


_COMPOSER_FORBIDDEN_TASK_KEYS: Final[frozenset[str]] = frozenset(
    {
        *_PROPOSAL_FORBIDDEN_TASK_KEYS,
        "draft_id",
        "action_id",
        "status",
    }
)


class PrepareTaskComposerArgs(_StrictToolArgsBase, TaskComposerFieldsBase):
    """Strict model-supplied arguments for preparing an editable Copilot Task Composer draft."""

    schedule_bucket: Optional[Literal["today", "upcoming", "someday"]] = None

    @model_validator(mode="before")
    @classmethod
    def reject_composer_server_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for raw_key in data:
                if (
                    isinstance(raw_key, str)
                    and _normalize_identity_key(raw_key) in _COMPOSER_FORBIDDEN_TASK_KEYS
                ):
                    raise ValueError(
                        f"Task composer cannot supply server-controlled field '{raw_key}'."
                    )
        return data


class ProposeCreateTaskArgs(_StrictToolArgsBase):
    """Strict model-supplied arguments for proposing a new Task awaiting user confirmation."""

    title: str = Field(..., min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    category: Optional[str] = Field(default="General", max_length=50)
    domain: str = Field(default="work", min_length=1, max_length=50)
    project_tag: Optional[str] = Field(default="General", max_length=100)
    ritual_time: Literal["morning", "afternoon", "evening", "anytime"] = "anytime"
    schedule_bucket: Literal["today", "upcoming", "someday"] = "today"
    show_on_today_view: bool = True
    is_daily_goal: bool = False
    is_routine: bool = False
    is_priority: bool = False
    due_date: Optional[str] = Field(default=None, max_length=64)
    time_slot: Optional[str] = Field(default=None, max_length=50)
    checklist: List[PendingChecklistItemInput] = Field(default_factory=list, max_length=50)

    @model_validator(mode="before")
    @classmethod
    def reject_server_owned_top_level_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for raw_key in data:
                if isinstance(raw_key, str) and _normalize_identity_key(raw_key) in _PROPOSAL_FORBIDDEN_TASK_KEYS:
                    raise ValueError(
                        f"Task proposal cannot supply server-controlled field '{raw_key}'."
                    )
        return data

    @field_validator("title", mode="before")
    @classmethod
    def validate_title(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("title must be a non-empty string.")
        cleaned = _reject_control_chars(value.strip(), field_name="title")
        if not cleaned:
            raise ValueError("title cannot be blank.")
        return cleaned

    @field_validator("description", "time_slot", mode="before")
    @classmethod
    def validate_optional_trimmed_text(cls, value: Any, info) -> Optional[str]:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError(f"{info.field_name} must be a string.")
        cleaned = _reject_control_chars(value.strip(), field_name=info.field_name)
        return cleaned or None

    @field_validator("category", "project_tag", mode="before")
    @classmethod
    def validate_defaulted_tag(cls, value: Any, info) -> Optional[str]:
        if value is None:
            return "General"
        if not isinstance(value, str):
            raise ValueError(f"{info.field_name} must be a string.")
        cleaned = _reject_control_chars(value.strip(), field_name=info.field_name)
        return cleaned or "General"

    @field_validator("priority", "ritual_time", "schedule_bucket", "domain", mode="before")
    @classmethod
    def validate_lowercase_enum(cls, value: Any, info) -> str:
        if not isinstance(value, str):
            raise ValueError(f"{info.field_name} must be a string.")
        cleaned = _reject_control_chars(value.strip(), field_name=info.field_name).lower()
        if not cleaned:
            raise ValueError(f"{info.field_name} cannot be blank.")
        return cleaned

    @field_validator(
        "show_on_today_view",
        "is_daily_goal",
        "is_routine",
        "is_priority",
        mode="before",
    )
    @classmethod
    def require_strict_boolean(cls, value: Any, info) -> bool:
        if not isinstance(value, bool):
            raise ValueError(f"{info.field_name} must be a strict boolean.")
        return value

    @field_validator("due_date", mode="before")
    @classmethod
    def validate_due_date_iso(cls, value: Any) -> Optional[str]:
        return validate_propose_due_date_iso(value)

    @field_validator("checklist", mode="after")
    @classmethod
    def validate_checklist_control_chars(
        cls, items: List[PendingChecklistItemInput]
    ) -> List[PendingChecklistItemInput]:
        for item in items:
            _reject_control_chars(item.id, field_name="checklist.id")
            _reject_control_chars(item.title, field_name="checklist.title")
        return items


class ProposeCompleteTaskArgs(_StrictToolArgsBase):
    """Strict model-supplied arguments for proposing completion of an existing owned Task."""

    task_id: Optional[int] = Field(default=None, ge=1, le=2_147_483_647)
    client_id: Optional[str] = Field(default=None, min_length=1, max_length=100)

    @field_validator("task_id", mode="before")
    @classmethod
    def validate_task_id(cls, value: Any) -> Optional[int]:
        return _validate_strict_positive_int(value, field_name="task_id")

    @field_validator("client_id", mode="before")
    @classmethod
    def validate_client_id(cls, value: Any) -> Optional[str]:
        return _validate_client_identifier(value)

    @model_validator(mode="after")
    def require_at_least_one_identifier(self) -> "ProposeCompleteTaskArgs":
        if self.task_id is None and self.client_id is None:
            raise ValueError("Provide at least one of task_id or client_id.")
        return self


_PROPOSAL_FORBIDDEN_CALENDAR_KEYS: Final[frozenset[str]] = frozenset(
    {
        "id",
        "user_id",
        "client_id",
        "attendees",
        "attendee_avatars",
        "extra_attendees_count",
        "duration_minutes",
        "conflicting_events",
        "created_at",
        "updated_at",
    }
)


class ProposeCreateCalendarEventArgs(_StrictToolArgsBase):
    """Strict model-supplied arguments for proposing a new Calendar Event awaiting confirmation."""

    title: str = Field(..., min_length=1, max_length=MAX_CALENDAR_TITLE_LENGTH)
    date: str = Field(..., min_length=10, max_length=10)
    start_time: str = Field(..., min_length=1, max_length=20)
    end_time: str = Field(..., min_length=1, max_length=20)
    category: CalendarCategoryLiteral = Field(default="work")
    description: Optional[str] = Field(default=None, max_length=MAX_CALENDAR_DESCRIPTION_LENGTH)
    location: Optional[str] = Field(default=None, max_length=MAX_CALENDAR_LOCATION_LENGTH)
    has_video_call: bool = Field(default=False)
    is_deep_work: bool = Field(default=False)
    focus_mode_on: bool = Field(default=False)

    @model_validator(mode="before")
    @classmethod
    def reject_forbidden_calendar_proposal_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for raw_key in data:
                if (
                    isinstance(raw_key, str)
                    and _normalize_identity_key(raw_key) in _PROPOSAL_FORBIDDEN_CALENDAR_KEYS
                ):
                    raise ValueError(
                        f"Calendar proposal cannot supply server-controlled or unsupported field '{raw_key}'."
                    )
        return data

    @field_validator("title", mode="before")
    @classmethod
    def validate_title(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("title must be a non-empty string.")
        cleaned = _reject_control_chars(value.strip(), field_name="title")
        if not cleaned:
            raise ValueError("title cannot be blank.")
        return cleaned

    @field_validator("description", "location", mode="before")
    @classmethod
    def validate_optional_trimmed_text(cls, value: Any, info) -> Optional[str]:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError(f"{info.field_name} must be a string.")
        cleaned = _reject_control_chars(value.strip(), field_name=info.field_name)
        return cleaned or None

    @field_validator("category", mode="before")
    @classmethod
    def validate_category(cls, value: Any) -> str:
        if value is None:
            return "work"
        if not isinstance(value, str):
            raise ValueError("category must be a string.")
        cleaned = _reject_control_chars(value.strip(), field_name="category").lower()
        if cleaned not in CALENDAR_EVENT_CATEGORIES:
            raise ValueError(
                f"category must be one of: {', '.join(CALENDAR_EVENT_CATEGORIES)}."
            )
        return cleaned

    @field_validator("date", mode="before")
    @classmethod
    def validate_date_iso(cls, value: Any) -> str:
        return validate_calendar_date_iso(value, field_name="date")

    @field_validator("start_time", "end_time", mode="before")
    @classmethod
    def normalize_clock_time(cls, value: Any, info) -> str:
        _, canonical = parse_and_normalize_calendar_clock_time(
            value,
            field_name=info.field_name or "time",
        )
        return canonical

    @field_validator("has_video_call", "is_deep_work", "focus_mode_on", mode="before")
    @classmethod
    def require_strict_boolean(cls, value: Any, info) -> bool:
        if not isinstance(value, bool):
            raise ValueError(f"{info.field_name} must be a strict boolean.")
        return value

    @model_validator(mode="after")
    def validate_time_order(self) -> "ProposeCreateCalendarEventArgs":
        start_minutes, _ = parse_and_normalize_calendar_clock_time(
            self.start_time,
            field_name="start_time",
        )
        end_minutes, _ = parse_and_normalize_calendar_clock_time(
            self.end_time,
            field_name="end_time",
        )
        if end_minutes <= start_minutes:
            raise ValueError("end_time must be strictly after start_time on the same date.")
        return self


_UPDATE_PROPOSAL_FORBIDDEN_CALENDAR_KEYS: Final[frozenset[str]] = frozenset(
    {
        "id",
        "user_id",
        "attendees",
        "attendee_avatars",
        "extra_attendees_count",
        "duration_minutes",
        "conflicting_events",
        "created_at",
        "updated_at",
        "before",
        "after",
        "changed_fields",
        "expected_updated_at",
    }
)


class ProposeUpdateCalendarEventArgs(_StrictToolArgsBase):
    """Strict model-supplied arguments for proposing an update/reschedule of an existing Calendar Event."""

    event_id: Optional[int] = Field(default=None, ge=1, le=2_147_483_647)
    client_id: Optional[str] = Field(default=None, min_length=1, max_length=100)
    title: Optional[str] = Field(default=None, min_length=1, max_length=MAX_CALENDAR_TITLE_LENGTH)
    date: Optional[str] = Field(default=None, min_length=10, max_length=10)
    start_time: Optional[str] = Field(default=None, min_length=1, max_length=20)
    end_time: Optional[str] = Field(default=None, min_length=1, max_length=20)
    category: Optional[CalendarCategoryLiteral] = Field(default=None)
    description: Optional[str] = Field(default=None, max_length=MAX_CALENDAR_DESCRIPTION_LENGTH)
    location: Optional[str] = Field(default=None, max_length=MAX_CALENDAR_LOCATION_LENGTH)
    has_video_call: Optional[bool] = Field(default=None)
    is_deep_work: Optional[bool] = Field(default=None)
    focus_mode_on: Optional[bool] = Field(default=None)

    @model_validator(mode="before")
    @classmethod
    def reject_forbidden_update_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for raw_key in data:
                if (
                    isinstance(raw_key, str)
                    and _normalize_identity_key(raw_key) in _UPDATE_PROPOSAL_FORBIDDEN_CALENDAR_KEYS
                ):
                    raise ValueError(
                        f"Calendar update proposal cannot supply server-controlled or unsupported field '{raw_key}'."
                    )
        return data

    @field_validator("event_id", mode="before")
    @classmethod
    def validate_event_id(cls, value: Any) -> Optional[int]:
        return _validate_strict_positive_int(value, field_name="event_id")

    @field_validator("client_id", mode="before")
    @classmethod
    def validate_client_id(cls, value: Any) -> Optional[str]:
        return _validate_client_identifier(value)

    @field_validator("title", mode="before")
    @classmethod
    def validate_title(cls, value: Any) -> Optional[str]:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("title must be a non-empty string.")
        cleaned = _reject_control_chars(value.strip(), field_name="title")
        if not cleaned:
            raise ValueError("title cannot be blank.")
        return cleaned

    @field_validator("description", "location", mode="before")
    @classmethod
    def validate_optional_trimmed_text(cls, value: Any, info) -> Optional[str]:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError(f"{info.field_name} must be a string.")
        cleaned = _reject_control_chars(value.strip(), field_name=info.field_name)
        return cleaned or None

    @field_validator("category", mode="before")
    @classmethod
    def validate_category(cls, value: Any) -> Optional[str]:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("category must be a string.")
        cleaned = _reject_control_chars(value.strip(), field_name="category").lower()
        if cleaned not in CALENDAR_EVENT_CATEGORIES:
            raise ValueError(
                f"category must be one of: {', '.join(CALENDAR_EVENT_CATEGORIES)}."
            )
        return cleaned

    @field_validator("date", mode="before")
    @classmethod
    def validate_date_iso(cls, value: Any) -> Optional[str]:
        if value is None:
            return None
        return validate_calendar_date_iso(value, field_name="date")

    @field_validator("start_time", "end_time", mode="before")
    @classmethod
    def normalize_clock_time(cls, value: Any, info) -> Optional[str]:
        if value is None:
            return None
        _, canonical = parse_and_normalize_calendar_clock_time(
            value,
            field_name=info.field_name or "time",
        )
        return canonical

    @field_validator("has_video_call", "is_deep_work", "focus_mode_on", mode="before")
    @classmethod
    def require_strict_boolean_when_provided(cls, value: Any, info) -> Optional[bool]:
        if value is None:
            return None
        if not isinstance(value, bool):
            raise ValueError(f"{info.field_name} must be a strict boolean.")
        return value

    @model_validator(mode="after")
    def validate_update_shape(self) -> "ProposeUpdateCalendarEventArgs":
        if self.event_id is None and self.client_id is None:
            raise ValueError("Provide at least one of event_id or client_id.")

        for non_nullable_field in (
            "title",
            "date",
            "start_time",
            "end_time",
            "category",
            "has_video_call",
            "is_deep_work",
            "focus_mode_on",
        ):
            if non_nullable_field in self.model_fields_set and getattr(self, non_nullable_field) is None:
                raise ValueError(f"{non_nullable_field} cannot be null.")

        if not any(field in self.model_fields_set for field in EDITABLE_CALENDAR_UPDATE_FIELDS):
            raise ValueError("Provide at least one calendar event field to update.")

        if self.start_time is not None and self.end_time is not None:
            start_minutes, _ = parse_and_normalize_calendar_clock_time(
                self.start_time,
                field_name="start_time",
            )
            end_minutes, _ = parse_and_normalize_calendar_clock_time(
                self.end_time,
                field_name="end_time",
            )
            if end_minutes <= start_minutes:
                raise ValueError("end_time must be strictly after start_time on the same date.")
        return self


_DELETE_PROPOSAL_FORBIDDEN_CALENDAR_KEYS: Final[frozenset[str]] = frozenset(
    {
        "id",
        "user_id",
        "title",
        "calendar_title",
        "date",
        "start_time",
        "end_time",
        "display_start_time",
        "display_end_time",
        "duration_minutes",
        "category",
        "tag_label",
        "description",
        "location",
        "room_label",
        "header_right_label",
        "footer_left_label",
        "footer_right_label",
        "has_video_call",
        "video_provider",
        "attendees",
        "attendee_avatars",
        "extra_attendees_count",
        "is_deep_work",
        "focus_mode_on",
        "is_tennis_habit",
        "conflicting_events",
        "created_at",
        "updated_at",
        "before",
        "after",
        "event",
        "changed_fields",
        "expected_updated_at",
    }
)


class ProposeDeleteCalendarEventArgs(_StrictToolArgsBase):
    """Strict model-supplied arguments for proposing deletion of an existing Calendar Event."""

    event_id: Optional[int] = Field(default=None, ge=1, le=2_147_483_647)
    client_id: Optional[str] = Field(default=None, min_length=1, max_length=100)

    @model_validator(mode="before")
    @classmethod
    def reject_unsupported_calendar_delete_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for raw_key in data:
                if (
                    isinstance(raw_key, str)
                    and _normalize_identity_key(raw_key) in _DELETE_PROPOSAL_FORBIDDEN_CALENDAR_KEYS
                ):
                    raise ValueError(
                        f"Calendar deletion proposal cannot supply unsupported or server-controlled field '{raw_key}'."
                    )
        return data

    @field_validator("event_id", mode="before")
    @classmethod
    def validate_event_id(cls, value: Any) -> Optional[int]:
        return _validate_strict_positive_int(value, field_name="event_id")

    @field_validator("client_id", mode="before")
    @classmethod
    def validate_client_id(cls, value: Any) -> Optional[str]:
        return _validate_client_identifier(value)

    @model_validator(mode="after")
    def require_identifier(self) -> "ProposeDeleteCalendarEventArgs":
        if self.event_id is None and self.client_id is None:
            raise ValueError("Provide at least one of event_id or client_id.")
        return self


@dataclass(frozen=True, slots=True)
class ToolSchemaSpec:
    """Pairs an argument validator model with its Groq/OpenAI-compatible JSON Schema."""

    args_model: Type[_StrictToolArgsBase]
    parameters_schema: Dict[str, Any]


TOOL_ARGUMENT_SPECS: Final[Dict[str, ToolSchemaSpec]] = {
    "list_tasks": ToolSchemaSpec(
        args_model=ListTasksArgs,
        parameters_schema={
            "type": "object",
            "properties": {
                "search_query": {
                    "type": "string",
                    "maxLength": MAX_SEARCH_QUERY_LENGTH,
                    "description": "Optional case-insensitive substring search in task title, description, category, or project tag.",
                },
                "status": {
                    "type": "string",
                    "enum": ["pending", "completed", "all"],
                    "description": "Optional completion status filter: 'pending', 'completed', or 'all'.",
                },
                "priority": {
                    "type": "string",
                    "enum": ["low", "medium", "high", "urgent"],
                    "description": "Optional task priority filter.",
                },
                "category": {
                    "type": "string",
                    "maxLength": 50,
                    "description": "Optional exact task category filter (e.g. 'Deep Work', 'Personal').",
                },
                "domain": {
                    "type": "string",
                    "maxLength": 50,
                    "description": "Optional exact task domain filter (e.g. 'work', 'personal', 'health').",
                },
                "schedule_bucket": {
                    "type": "string",
                    "enum": ["today", "upcoming", "someday"],
                    "description": "Optional schedule bucket filter.",
                },
                "date_expression": {
                    "type": "string",
                    "maxLength": 80,
                    "description": "Optional ISO date (YYYY-MM-DD) or relative phrase ('today', 'tomorrow', 'yesterday', 'this week', 'next week', 'last week', 'this month', 'next 7 days', 'past 7 days', weekday) resolved in user timezone. Cannot be combined with due_from/due_to.",
                },
                "due_from": {
                    "type": "string",
                    "maxLength": 40,
                    "description": "Optional inclusive due-date/datetime lower bound (YYYY-MM-DD or ISO-8601 datetime).",
                },
                "due_to": {
                    "type": "string",
                    "maxLength": 40,
                    "description": "Optional inclusive due-date/datetime upper bound (YYYY-MM-DD or ISO-8601 datetime).",
                },
                "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": MAX_TOOL_LIST_LIMIT,
                    "description": "Maximum number of tasks to return (1-25, defaults to 25).",
                },
            },
            "additionalProperties": False,
        },
    ),
    "get_task": ToolSchemaSpec(
        args_model=GetTaskArgs,
        parameters_schema={
            "type": "object",
            "properties": {
                "task_id": {
                    "type": "integer",
                    "minimum": 1,
                    "description": "Numeric server ID of the task (provide either task_id or client_id).",
                },
                "client_id": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 100,
                    "description": "Stable client identifier or UUID of the task (provide either client_id or task_id).",
                },
            },
            "additionalProperties": False,
        },
    ),
    "list_calendar_events": ToolSchemaSpec(
        args_model=ListCalendarEventsArgs,
        parameters_schema={
            "type": "object",
            "properties": {
                "search_query": {
                    "type": "string",
                    "maxLength": MAX_SEARCH_QUERY_LENGTH,
                    "description": "Optional case-insensitive substring search in event title, description, category, tag, or location.",
                },
                "date_expression": {
                    "type": "string",
                    "maxLength": 80,
                    "description": "Optional ISO date (YYYY-MM-DD) or relative phrase ('today', 'tomorrow', 'yesterday', 'this week', 'next week', 'last week', 'this month', 'next 7 days', weekday) resolved in user timezone.",
                },
                "date": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}$",
                    "description": "Optional exact calendar date in YYYY-MM-DD format.",
                },
                "start_date": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}$",
                    "description": "Optional inclusive lower date bound in YYYY-MM-DD format.",
                },
                "end_date": {
                    "type": "string",
                    "pattern": "^\\d{4}-\\d{2}-\\d{2}$",
                    "description": "Optional inclusive upper date bound in YYYY-MM-DD format.",
                },
                "category": {
                    "type": "string",
                    "maxLength": 30,
                    "description": "Optional exact event category filter (e.g. 'work', 'health', 'deep-work', 'personal').",
                },
                "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": MAX_TOOL_LIST_LIMIT,
                    "description": "Maximum number of calendar events to return (1-25, defaults to 25).",
                },
            },
            "additionalProperties": False,
        },
    ),
    "get_calendar_event": ToolSchemaSpec(
        args_model=GetCalendarEventArgs,
        parameters_schema={
            "type": "object",
            "properties": {
                "event_id": {
                    "type": "integer",
                    "minimum": 1,
                    "description": "Numeric server ID of the calendar event (provide either event_id or client_id).",
                },
                "client_id": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 100,
                    "description": "Stable client identifier or UUID of the calendar event (provide either client_id or event_id).",
                },
            },
            "additionalProperties": False,
        },
    ),
    "prepare_task_composer": ToolSchemaSpec(
        args_model=PrepareTaskComposerArgs,
        parameters_schema={
            "type": "object",
            "properties": {
                "title": {
                    "type": ["string", "null"],
                    "maxLength": 120,
                    "description": "Concise task title extracted from the user request, or null/omitted when the user has not specified a task title yet.",
                },
                "description": {
                    "type": ["string", "null"],
                    "maxLength": 500,
                    "description": "Optional notes or details for the task.",
                },
                "due_date": {
                    "type": ["string", "null"],
                    "maxLength": 10,
                    "description": "Optional date-only calendar date in strict YYYY-MM-DD format.",
                },
                "time_slot": {
                    "type": ["string", "null"],
                    "maxLength": 20,
                    "description": "Optional clock time normalized to 24-hour HH:MM (accepts '10:00 AM' or '14:30'). Independent of due_date.",
                },
                "priority": {
                    "type": "string",
                    "enum": list(TASK_PRIORITIES),
                    "description": "Task priority level: 'low', 'medium', 'high', or 'urgent' (defaults to 'medium').",
                },
                "category": {
                    "type": ["string", "null"],
                    "maxLength": 50,
                    "description": "Optional category tag (defaults to 'General').",
                },
                "domain": {
                    "type": "string",
                    "enum": list(TASK_DOMAINS),
                    "description": "LifeOS domain: 'work', 'personal', 'health', 'finance', or 'growth' (defaults to 'work').",
                },
                "project_tag": {
                    "type": ["string", "null"],
                    "maxLength": 100,
                    "description": "Optional project tag (defaults to 'General').",
                },
                "ritual_time": {
                    "type": "string",
                    "enum": list(TASK_RITUAL_TIMES),
                    "description": "Daily ritual window (defaults to 'anytime').",
                },
                "schedule_bucket": {
                    "type": ["string", "null"],
                    "enum": list(TASK_SCHEDULE_BUCKETS),
                    "description": "Planning bucket: 'today', 'upcoming', or 'someday'.",
                },
            },
            "additionalProperties": False,
        },
    ),
    "propose_create_task": ToolSchemaSpec(
        args_model=ProposeCreateTaskArgs,
        parameters_schema={
            "type": "object",
            "required": ["title"],
            "properties": {
                "title": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 120,
                    "description": "Concise non-empty title of the proposed task.",
                },
                "description": {
                    "type": "string",
                    "maxLength": 500,
                    "description": "Optional detailed notes or steps for the proposed task.",
                },
                "priority": {
                    "type": "string",
                    "enum": ["low", "medium", "high", "urgent"],
                    "description": "Task priority level (defaults to 'medium').",
                },
                "category": {
                    "type": "string",
                    "maxLength": 50,
                    "description": "Optional category label (defaults to 'General').",
                },
                "domain": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 50,
                    "description": "LifeOS domain tag such as 'work', 'study', 'health', or 'personal' (defaults to 'work').",
                },
                "project_tag": {
                    "type": "string",
                    "maxLength": 100,
                    "description": "Optional project tag (defaults to 'General').",
                },
                "ritual_time": {
                    "type": "string",
                    "enum": ["morning", "afternoon", "evening", "anytime"],
                    "description": "Preferred daily ritual window (defaults to 'anytime').",
                },
                "schedule_bucket": {
                    "type": "string",
                    "enum": ["today", "upcoming", "someday"],
                    "description": "Planning bucket for the task (defaults to 'today').",
                },
                "show_on_today_view": {
                    "type": "boolean",
                    "description": "Whether the task appears on Today View (defaults to true).",
                },
                "is_daily_goal": {
                    "type": "boolean",
                    "description": "Whether the task is marked as a daily goal (defaults to false).",
                },
                "is_routine": {
                    "type": "boolean",
                    "description": "Whether the task represents a routine (defaults to false).",
                },
                "is_priority": {
                    "type": "boolean",
                    "description": "Whether the task is starred as priority (defaults to false).",
                },
                "due_date": {
                    "type": "string",
                    "maxLength": 64,
                    "description": "Optional ISO-8601 date (YYYY-MM-DD) or datetime (e.g. '2026-11-15T09:00:00' or '2026-11-15T09:00:00+01:00'). Naive timestamps are interpreted in the user's persisted timezone.",
                },
                "time_slot": {
                    "type": "string",
                    "maxLength": 50,
                    "description": "Optional display time slot (e.g. '09:00 AM').",
                },
                "checklist": {
                    "type": "array",
                    "maxItems": 50,
                    "description": "Optional checklist items for the task.",
                    "items": {
                        "type": "object",
                        "required": ["id", "title", "completed"],
                        "properties": {
                            "id": {
                                "type": "string",
                                "minLength": 1,
                                "maxLength": 100,
                                "description": "Non-empty checklist item identifier.",
                            },
                            "title": {
                                "type": "string",
                                "minLength": 1,
                                "maxLength": 200,
                                "description": "Non-empty checklist step title.",
                            },
                            "completed": {
                                "type": "boolean",
                                "description": "Initial completion state (usually false).",
                            },
                        },
                        "additionalProperties": False,
                    },
                },
            },
            "additionalProperties": False,
        },
    ),
    "propose_complete_task": ToolSchemaSpec(
        args_model=ProposeCompleteTaskArgs,
        parameters_schema={
            "type": "object",
            "properties": {
                "task_id": {
                    "type": "integer",
                    "minimum": 1,
                    "description": "Numeric server ID of the existing incomplete Task to propose completing.",
                },
                "client_id": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 100,
                    "description": "Client identifier string of the existing incomplete Task to propose completing.",
                },
            },
            "additionalProperties": False,
        },
    ),
    "propose_create_calendar_event": ToolSchemaSpec(
        args_model=ProposeCreateCalendarEventArgs,
        parameters_schema={
            "type": "object",
            "properties": {
                "title": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": MAX_CALENDAR_TITLE_LENGTH,
                    "description": "Clear, concise title for the calendar event.",
                },
                "date": {
                    "type": "string",
                    "minLength": 10,
                    "maxLength": 10,
                    "description": "Required event calendar date in strict YYYY-MM-DD format.",
                },
                "start_time": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 20,
                    "description": "Required event start clock time in 12-hour ('09:00 AM') or 24-hour ('09:00', '14:30') format.",
                },
                "end_time": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 20,
                    "description": "Required event end clock time strictly after start_time on the same date.",
                },
                "category": {
                    "type": "string",
                    "enum": list(CALENDAR_EVENT_CATEGORIES),
                    "description": "Event category tag.",
                },
                "description": {
                    "type": ["string", "null"],
                    "maxLength": MAX_CALENDAR_DESCRIPTION_LENGTH,
                    "description": "Optional event notes or agenda.",
                },
                "location": {
                    "type": ["string", "null"],
                    "maxLength": MAX_CALENDAR_LOCATION_LENGTH,
                    "description": "Optional meeting room or address.",
                },
                "has_video_call": {
                    "type": "boolean",
                    "description": "Whether the event has a video call.",
                },
                "is_deep_work": {
                    "type": "boolean",
                    "description": "Whether the event is a deep work block.",
                },
                "focus_mode_on": {
                    "type": "boolean",
                    "description": "Whether focus mode is enabled for the event.",
                },
            },
            "required": ["title", "date", "start_time", "end_time"],
            "additionalProperties": False,
        },
    ),
    "propose_update_calendar_event": ToolSchemaSpec(
        args_model=ProposeUpdateCalendarEventArgs,
        parameters_schema={
            "type": "object",
            "properties": {
                "event_id": {
                    "type": "integer",
                    "minimum": 1,
                    "description": "Numeric server ID of the existing Calendar event to propose updating.",
                },
                "client_id": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 100,
                    "description": "Client identifier string of the existing Calendar event to propose updating.",
                },
                "title": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": MAX_CALENDAR_TITLE_LENGTH,
                    "description": "Updated title for the calendar event.",
                },
                "date": {
                    "type": "string",
                    "minLength": 10,
                    "maxLength": 10,
                    "description": "Updated calendar date in strict YYYY-MM-DD format.",
                },
                "start_time": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 20,
                    "description": "Updated start clock time in 12-hour ('09:00 AM') or 24-hour ('09:00', '14:30') format.",
                },
                "end_time": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 20,
                    "description": "Updated end clock time strictly after start_time on the same date.",
                },
                "category": {
                    "type": "string",
                    "enum": list(CALENDAR_EVENT_CATEGORIES),
                    "description": "Updated event category tag.",
                },
                "description": {
                    "type": ["string", "null"],
                    "maxLength": MAX_CALENDAR_DESCRIPTION_LENGTH,
                    "description": "Updated event notes or null to clear.",
                },
                "location": {
                    "type": ["string", "null"],
                    "maxLength": MAX_CALENDAR_LOCATION_LENGTH,
                    "description": "Updated meeting room or address or null to clear.",
                },
                "has_video_call": {
                    "type": "boolean",
                    "description": "Whether the event has a video call.",
                },
                "is_deep_work": {
                    "type": "boolean",
                    "description": "Whether the event is a deep work block.",
                },
                "focus_mode_on": {
                    "type": "boolean",
                    "description": "Whether focus mode is enabled for the event.",
                },
            },
            "additionalProperties": False,
        },
    ),
    "propose_delete_calendar_event": ToolSchemaSpec(
        args_model=ProposeDeleteCalendarEventArgs,
        parameters_schema={
            "type": "object",
            "properties": {
                "event_id": {
                    "type": "integer",
                    "minimum": 1,
                    "description": "Numeric server ID of the existing Calendar event to propose deleting.",
                },
                "client_id": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 100,
                    "description": "Client identifier string of the existing Calendar event to propose deleting.",
                },
            },
            "additionalProperties": False,
        },
    ),
}


class ProposeUpdateTaskArgs(_StrictToolArgsBase):
    """Strict model-supplied arguments for proposing an update/reschedule to an existing Task."""

    task_id: Optional[int] = Field(default=None, ge=1, le=2_147_483_647)
    client_id: Optional[str] = Field(default=None, min_length=1, max_length=100)
    title: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    priority: Optional[Literal["low", "medium", "high", "urgent"]] = None
    due_date: Optional[str] = Field(default=None, max_length=40)
    time_slot: Optional[str] = Field(default=None, max_length=50)
    schedule_bucket: Optional[Literal["today", "upcoming", "someday"]] = None

    @field_validator("task_id", mode="before")
    @classmethod
    def validate_task_id(cls, value: Any) -> Optional[int]:
        return _validate_strict_positive_int(value, field_name="task_id")

    @field_validator("client_id", mode="before")
    @classmethod
    def validate_client_id(cls, value: Any) -> Optional[str]:
        return _validate_client_identifier(value)

    @field_validator("title", mode="before")
    @classmethod
    def validate_title(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(value, field_name="title", max_length=120)

    @field_validator("description", mode="before")
    @classmethod
    def validate_description(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(value, field_name="description", max_length=500)

    @field_validator("time_slot", mode="before")
    @classmethod
    def validate_time_slot(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(value, field_name="time_slot", max_length=50)

    @field_validator("due_date", mode="before")
    @classmethod
    def validate_due_date(cls, value: Any) -> Optional[str]:
        cleaned = _clean_optional_text(value, field_name="due_date", max_length=40)
        if cleaned is None:
            return None
        return validate_propose_due_date_iso(cleaned)

    @model_validator(mode="after")
    def require_identifier_and_change(self) -> "ProposeUpdateTaskArgs":
        if self.task_id is None and self.client_id is None:
            raise ValueError("Provide task_id or client_id of the existing task to update.")
        editable = (
            self.title,
            self.description,
            self.priority,
            self.due_date,
            self.time_slot,
            self.schedule_bucket,
        )
        if all(v is None for v in editable):
            raise ValueError("Provide at least one updated field for the task.")
        return self


class ProposeDraftMessageArgs(_StrictToolArgsBase):
    """Strict model-supplied arguments for proposing an editable message draft."""

    recipient: str = Field(..., min_length=1, max_length=120)
    channel: Literal["message", "email", "slack", "sms"] = "message"
    subject: Optional[str] = Field(default=None, max_length=160)
    body: str = Field(..., min_length=1, max_length=2000)

    @field_validator("recipient", mode="before")
    @classmethod
    def validate_recipient(cls, value: Any) -> str:
        cleaned = _clean_optional_text(value, field_name="recipient", max_length=120)
        if not cleaned:
            raise ValueError("recipient is required.")
        return cleaned

    @field_validator("subject", mode="before")
    @classmethod
    def validate_subject(cls, value: Any) -> Optional[str]:
        return _clean_optional_text(value, field_name="subject", max_length=160)

    @field_validator("body", mode="before")
    @classmethod
    def validate_body(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("body must be a string.")
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("body cannot be empty.")
        if len(cleaned) > 2000:
            raise ValueError("body exceeds maximum length of 2000 characters.")
        return cleaned


class GetFinanceSummaryArgs(_StrictToolArgsBase):
    """Read-only minimized finance summary arguments (strictly gated by allow_finance_context)."""

    include_bills: bool = Field(default=True)
    include_recent_categories: bool = Field(default=True)


TOOL_ARGUMENT_SPECS["propose_update_task"] = ToolSchemaSpec(
    args_model=ProposeUpdateTaskArgs,
    parameters_schema={
        "type": "object",
        "properties": {
            "task_id": {
                "type": "integer",
                "minimum": 1,
                "description": "Numeric server ID of the existing Task to update.",
            },
            "client_id": {
                "type": "string",
                "minLength": 1,
                "maxLength": 100,
                "description": "Client identifier string of the existing Task to update.",
            },
            "title": {"type": "string", "minLength": 1, "maxLength": 120},
            "description": {"type": ["string", "null"], "maxLength": 500},
            "priority": {"type": "string", "enum": list(TASK_PRIORITIES)},
            "due_date": {
                "type": ["string", "null"],
                "description": "Updated due date in YYYY-MM-DD or ISO-8601 datetime format.",
            },
            "time_slot": {
                "type": ["string", "null"],
                "maxLength": 50,
                "description": "Updated clock time such as '10:00' or '09:00 AM'.",
            },
            "schedule_bucket": {"type": "string", "enum": list(TASK_SCHEDULE_BUCKETS)},
        },
        "additionalProperties": False,
    },
)

TOOL_ARGUMENT_SPECS["propose_draft_message"] = ToolSchemaSpec(
    args_model=ProposeDraftMessageArgs,
    parameters_schema={
        "type": "object",
        "properties": {
            "recipient": {
                "type": "string",
                "minLength": 1,
                "maxLength": 120,
                "description": "Name, team, or email of the intended recipient.",
            },
            "channel": {
                "type": "string",
                "enum": ["message", "email", "slack", "sms"],
                "description": "Delivery channel label for the draft.",
            },
            "subject": {
                "type": ["string", "null"],
                "maxLength": 160,
                "description": "Optional subject line for emails or team updates.",
            },
            "body": {
                "type": "string",
                "minLength": 1,
                "maxLength": 2000,
                "description": "Concise, ready-to-review message body.",
            },
        },
        "required": ["recipient", "body"],
        "additionalProperties": False,
    },
)

TOOL_ARGUMENT_SPECS["get_finance_summary"] = ToolSchemaSpec(
    args_model=GetFinanceSummaryArgs,
    parameters_schema={
        "type": "object",
        "properties": {
            "include_bills": {
                "type": "boolean",
                "description": "Include upcoming unpaid bills summary.",
            },
            "include_recent_categories": {
                "type": "boolean",
                "description": "Include top spending categories for the current month.",
            },
        },
        "additionalProperties": False,
    },
)


class ProposeCreateTransactionArgs(_StrictToolArgsBase):
    """Strict model-supplied arguments for proposing an expense or income transaction."""

    title: str = Field(..., min_length=1, max_length=160)
    amount: float = Field(..., gt=0, le=1_000_000_000)
    transaction_type: Literal["debit", "credit"] = "debit"
    category: str = Field(default="General", min_length=1, max_length=80)
    currency: str = Field(default="USD", min_length=3, max_length=10)
    merchant: Optional[str] = Field(default=None, max_length=160)
    date: Optional[str] = Field(default=None, max_length=60)


class ProposeCreateBillArgs(_StrictToolArgsBase):
    """Strict model-supplied arguments for proposing a new bill obligation."""

    merchant: str = Field(..., min_length=1, max_length=160)
    amount: float = Field(..., gt=0, le=1_000_000_000)
    currency: str = Field(default="USD", min_length=3, max_length=10)
    due_date: str = Field(..., min_length=1, max_length=60)
    category: str = Field(default="utilities", min_length=1, max_length=30)
    is_auto_pay: bool = False


class ProposeCreateSubscriptionArgs(_StrictToolArgsBase):
    """Strict model-supplied arguments for proposing a new recurring subscription."""

    name: str = Field(..., min_length=1, max_length=160)
    monthly_cost: float = Field(..., gt=0, le=1_000_000_000)
    currency: str = Field(default="USD", min_length=3, max_length=10)
    cycle_interval: Literal["monthly", "yearly"] = "monthly"


TOOL_ARGUMENT_SPECS["propose_create_transaction"] = ToolSchemaSpec(
    args_model=ProposeCreateTransactionArgs,
    parameters_schema={
        "type": "object",
        "properties": {
            "title": {"type": "string", "minLength": 1, "maxLength": 160},
            "amount": {"type": "number", "exclusiveMinimum": 0},
            "transaction_type": {"type": "string", "enum": ["debit", "credit"]},
            "category": {"type": "string", "minLength": 1, "maxLength": 80},
            "currency": {"type": "string", "minLength": 3, "maxLength": 10},
            "merchant": {"type": ["string", "null"], "maxLength": 160},
            "date": {"type": ["string", "null"], "maxLength": 60},
        },
        "required": ["title", "amount"],
        "additionalProperties": False,
    },
)

TOOL_ARGUMENT_SPECS["propose_create_bill"] = ToolSchemaSpec(
    args_model=ProposeCreateBillArgs,
    parameters_schema={
        "type": "object",
        "properties": {
            "merchant": {"type": "string", "minLength": 1, "maxLength": 160},
            "amount": {"type": "number", "exclusiveMinimum": 0},
            "currency": {"type": "string", "minLength": 3, "maxLength": 10},
            "due_date": {"type": "string", "minLength": 1, "maxLength": 60},
            "category": {"type": "string", "minLength": 1, "maxLength": 30},
            "is_auto_pay": {"type": "boolean"},
        },
        "required": ["merchant", "amount", "due_date"],
        "additionalProperties": False,
    },
)

TOOL_ARGUMENT_SPECS["propose_create_subscription"] = ToolSchemaSpec(
    args_model=ProposeCreateSubscriptionArgs,
    parameters_schema={
        "type": "object",
        "properties": {
            "name": {"type": "string", "minLength": 1, "maxLength": 160},
            "monthly_cost": {"type": "number", "exclusiveMinimum": 0},
            "currency": {"type": "string", "minLength": 3, "maxLength": 10},
            "cycle_interval": {"type": "string", "enum": ["monthly", "yearly"]},
        },
        "required": ["name", "monthly_cost"],
        "additionalProperties": False,
    },
)


