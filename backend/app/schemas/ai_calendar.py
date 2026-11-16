"""Shared dependency-neutral Pydantic and validation contracts for AI calendar actions."""

import re
from typing import Any, Final, List, Literal, Optional, Tuple

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator, model_validator

from app.schemas.ai_task import validate_snapshot_updated_at_iso, validate_task_client_id_strict
from app.services.exceptions import DomainValidationError
from app.services.time_utils import parse_clock_time_sort_key, parse_iso_date

EDITABLE_CALENDAR_UPDATE_FIELDS: Final[tuple[str, ...]] = (
    "title",
    "date",
    "start_time",
    "end_time",
    "category",
    "description",
    "location",
    "has_video_call",
    "is_deep_work",
    "focus_mode_on",
)

CALENDAR_EVENT_CATEGORIES: Final[tuple[str, ...]] = (
    "work",
    "product",
    "finance",
    "health",
    "deep-work",
    "ritual",
    "personal",
)
CalendarCategoryLiteral = Literal[
    "work",
    "product",
    "finance",
    "health",
    "deep-work",
    "ritual",
    "personal",
]

MAX_CALENDAR_TITLE_LENGTH: Final[int] = 160
MAX_CALENDAR_DESCRIPTION_LENGTH: Final[int] = 500
MAX_CALENDAR_LOCATION_LENGTH: Final[int] = 200
MAX_CALENDAR_CONFLICT_ITEMS: Final[int] = 10

_CONTROL_CHAR_RE: Final[re.Pattern[str]] = re.compile(r"[\x00-\x1f\x7f]")
_ISO_DATE_ASCII_RE: Final[re.Pattern[str]] = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
_STRICT_CLOCK_12H_RE: Final[re.Pattern[str]] = re.compile(
    r"^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])\.?m\.?$",
    re.IGNORECASE,
)
_STRICT_CLOCK_24H_RE: Final[re.Pattern[str]] = re.compile(
    r"^(\d{1,2}):(\d{2})(?::(\d{2}))?$"
)


def _reject_control_chars(value: str, *, field_name: str) -> str:
    if _CONTROL_CHAR_RE.search(value):
        raise ValueError(f"{field_name} contains disallowed control characters.")
    return value


def validate_calendar_date_iso(value: Any, *, field_name: str = "date") -> str:
    """Strictly validate an ASCII YYYY-MM-DD calendar date and reject impossible dates."""
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a YYYY-MM-DD date string.")
    _reject_control_chars(value, field_name=field_name)
    cleaned = value.strip()
    if not _ISO_DATE_ASCII_RE.match(cleaned):
        raise ValueError(f"{field_name} must use strict YYYY-MM-DD format.")
    try:
        parsed = parse_iso_date(cleaned, field=field_name)
    except DomainValidationError as exc:
        raise ValueError(str(exc)) from exc
    return parsed.isoformat()


def format_canonical_clock_time(hour24: int, minute: int) -> str:
    """Format 24-hour time components into LifeOS canonical frontend clock display ('09:00 AM')."""
    if hour24 < 0 or hour24 > 23 or minute < 0 or minute > 59:
        raise ValueError("Invalid hour or minute for canonical clock formatting.")
    meridiem = "AM" if hour24 < 12 else "PM"
    hour12 = hour24 % 12 or 12
    return f"{hour12:02d}:{minute:02d} {meridiem}"


def parse_and_normalize_calendar_clock_time(
    value: Any,
    *,
    field_name: str,
) -> Tuple[int, str]:
    """
    Strictly parse supported 12-hour or 24-hour clock inputs and return
    `(minutes_since_midnight, canonical_clock_string)`.
    """
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a non-empty time string.")
    _reject_control_chars(value, field_name=field_name)
    cleaned = value.strip()
    if not cleaned or len(cleaned) > 20:
        raise ValueError(f"{field_name} must be a valid clock time (e.g. '09:00 AM' or '14:30').")

    m12 = _STRICT_CLOCK_12H_RE.match(cleaned)
    if m12:
        hour = int(m12.group(1))
        minute = int(m12.group(2))
        sec_str = m12.group(3)
        meridiem = m12.group(4).lower()
        if hour < 1 or hour > 12 or minute < 0 or minute > 59:
            raise ValueError(f"{field_name} contains an invalid 12-hour hour or minute: '{cleaned}'.")
        if sec_str is not None and int(sec_str) != 0:
            raise ValueError(f"{field_name} must use minute precision without non-zero seconds.")
        hour24 = 0 if hour == 12 else hour
        if meridiem == "p":
            hour24 += 12
        return hour24 * 60 + minute, format_canonical_clock_time(hour24, minute)

    m24 = _STRICT_CLOCK_24H_RE.match(cleaned)
    if m24:
        hour = int(m24.group(1))
        minute = int(m24.group(2))
        sec_str = m24.group(3)
        if hour < 0 or hour > 23 or minute < 0 or minute > 59:
            raise ValueError(f"{field_name} contains an invalid 24-hour hour or minute: '{cleaned}'.")
        if sec_str is not None and int(sec_str) != 0:
            raise ValueError(f"{field_name} must use minute precision without non-zero seconds.")
        return hour * 60 + minute, format_canonical_clock_time(hour, minute)

    raise ValueError(
        f"{field_name} must use supported 12-hour ('9:00 AM') or 24-hour ('09:00', '14:30') clock format."
    )


def parse_calendar_event_clock_minutes(time_str: Optional[str]) -> Optional[int]:
    """Parse an existing persisted calendar event's clock string into minutes since midnight."""
    sort_key = parse_clock_time_sort_key(time_str)
    if sort_key[0] != 0:
        return None
    return sort_key[1] // 60


class PendingCalendarConflictItem(BaseModel):
    """Bounded, minimized conflict entry stored inside a pending calendar event proposal."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=1, max_length=MAX_CALENDAR_TITLE_LENGTH)
    start_time: str = Field(..., min_length=1, max_length=20)
    end_time: str = Field(..., min_length=1, max_length=20)

    @field_validator("title", "start_time", "end_time", mode="before")
    @classmethod
    def validate_required_trimmed_text(cls, value: Any, info: ValidationInfo) -> str:
        field_name = info.field_name or "field"
        if not isinstance(value, str):
            raise ValueError(f"{field_name} must be a non-empty string.")
        _reject_control_chars(value, field_name=field_name)
        cleaned = value.strip()
        if not cleaned:
            raise ValueError(f"{field_name} cannot be blank.")
        return cleaned


class PendingCreateCalendarEventInput(BaseModel):
    """
    Strictly validated canonical payload for pending 'create_calendar_event' AI confirmations.

    Client/server identity, attendee/invitation fields, and lifecycle fields
    (`id`, `user_id`, `client_id`, `attendees`, `attendee_avatars`,
    `extra_attendees_count`, `created_at`, `updated_at`) are forbidden.
    """

    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=1, max_length=MAX_CALENDAR_TITLE_LENGTH)
    date: str = Field(..., min_length=10, max_length=10)
    start_time: str = Field(..., min_length=1, max_length=20)
    end_time: str = Field(..., min_length=1, max_length=20)
    duration_minutes: int = Field(..., ge=1, le=1440)
    category: CalendarCategoryLiteral = "work"
    description: Optional[str] = Field(default=None, max_length=MAX_CALENDAR_DESCRIPTION_LENGTH)
    location: Optional[str] = Field(default=None, max_length=MAX_CALENDAR_LOCATION_LENGTH)
    has_video_call: bool = False
    is_deep_work: bool = False
    focus_mode_on: bool = False
    conflicting_events: List[PendingCalendarConflictItem] = Field(
        default_factory=list,
        max_length=MAX_CALENDAR_CONFLICT_ITEMS,
    )

    @field_validator("title", mode="before")
    @classmethod
    def normalize_title(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("Calendar event title must be a non-empty string.")
        _reject_control_chars(value, field_name="title")
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Calendar event title cannot be blank.")
        return cleaned

    @field_validator("date", mode="before")
    @classmethod
    def normalize_date(cls, value: Any) -> str:
        return validate_calendar_date_iso(value, field_name="date")

    @field_validator("start_time", "end_time", mode="before")
    @classmethod
    def normalize_clock_time(cls, value: Any, info: ValidationInfo) -> str:
        field_name = info.field_name or "time"
        _, canonical = parse_and_normalize_calendar_clock_time(value, field_name=field_name)
        return canonical

    @field_validator("category", mode="before")
    @classmethod
    def normalize_category(cls, value: Any) -> str:
        if value is None:
            return "work"
        if not isinstance(value, str):
            raise ValueError("category must be a string.")
        _reject_control_chars(value, field_name="category")
        cleaned = value.strip().lower()
        if cleaned not in CALENDAR_EVENT_CATEGORIES:
            raise ValueError(
                "category must be one of: work, product, finance, health, deep-work, ritual, personal."
            )
        return cleaned

    @field_validator("description", "location", mode="before")
    @classmethod
    def normalize_optional_trimmed_text(cls, value: Any, info: ValidationInfo) -> Optional[str]:
        if value is None:
            return None
        field_name = info.field_name or "field"
        if not isinstance(value, str):
            raise ValueError(f"{field_name} must be a string when provided.")
        _reject_control_chars(value, field_name=field_name)
        cleaned = value.strip()
        return cleaned or None

    @field_validator("has_video_call", "is_deep_work", "focus_mode_on", mode="before")
    @classmethod
    def require_strict_boolean(cls, value: Any, info: ValidationInfo) -> bool:
        field_name = info.field_name or "field"
        if not isinstance(value, bool):
            raise ValueError(f"{field_name} must be a strict boolean.")
        return value

    @field_validator("duration_minutes", mode="before")
    @classmethod
    def require_strict_duration(cls, value: Any) -> int:
        if isinstance(value, bool) or not isinstance(value, int):
            raise ValueError("duration_minutes must be a positive integer.")
        return value

    @model_validator(mode="after")
    def validate_time_window_and_duration(self) -> "PendingCreateCalendarEventInput":
        start_mins, canonical_start = parse_and_normalize_calendar_clock_time(
            self.start_time, field_name="start_time"
        )
        end_mins, canonical_end = parse_and_normalize_calendar_clock_time(
            self.end_time, field_name="end_time"
        )
        if end_mins <= start_mins:
            raise ValueError("end_time must be strictly later than start_time.")
        computed_duration = end_mins - start_mins
        if self.duration_minutes != computed_duration:
            raise ValueError("duration_minutes must match the elapsed minutes between start_time and end_time.")
        self.start_time = canonical_start
        self.end_time = canonical_end
        return self


class CalendarEventSnapshotState(BaseModel):
    """Canonical editable state snapshot for a CalendarEvent before or after update."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=1, max_length=MAX_CALENDAR_TITLE_LENGTH)
    date: str = Field(..., min_length=10, max_length=10)
    start_time: str = Field(..., min_length=1, max_length=20)
    end_time: str = Field(..., min_length=1, max_length=20)
    duration_minutes: int = Field(..., ge=1, le=1440)
    category: CalendarCategoryLiteral = "work"
    description: Optional[str] = Field(default=None, max_length=1000)
    location: Optional[str] = Field(default=None, max_length=MAX_CALENDAR_LOCATION_LENGTH)
    has_video_call: bool = False
    is_deep_work: bool = False
    focus_mode_on: bool = False

    @field_validator("title", mode="before")
    @classmethod
    def normalize_title(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("Calendar event title must be a non-empty string.")
        _reject_control_chars(value, field_name="title")
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Calendar event title cannot be blank.")
        return cleaned

    @field_validator("date", mode="before")
    @classmethod
    def normalize_date(cls, value: Any) -> str:
        return validate_calendar_date_iso(value, field_name="date")

    @field_validator("start_time", "end_time", mode="before")
    @classmethod
    def normalize_clock_time(cls, value: Any, info: ValidationInfo) -> str:
        field_name = info.field_name or "time"
        _, canonical = parse_and_normalize_calendar_clock_time(value, field_name=field_name)
        return canonical

    @field_validator("category", mode="before")
    @classmethod
    def normalize_category(cls, value: Any) -> str:
        if value is None:
            return "work"
        if not isinstance(value, str):
            raise ValueError("category must be a string.")
        _reject_control_chars(value, field_name="category")
        cleaned = value.strip().lower()
        if cleaned not in CALENDAR_EVENT_CATEGORIES:
            raise ValueError(
                "category must be one of: work, product, finance, health, deep-work, ritual, personal."
            )
        return cleaned

    @field_validator("description", "location", mode="before")
    @classmethod
    def normalize_optional_trimmed_text(cls, value: Any, info: ValidationInfo) -> Optional[str]:
        if value is None:
            return None
        field_name = info.field_name or "field"
        if not isinstance(value, str):
            raise ValueError(f"{field_name} must be a string when provided.")
        _reject_control_chars(value, field_name=field_name)
        cleaned = value.strip()
        return cleaned or None

    @field_validator("has_video_call", "is_deep_work", "focus_mode_on", mode="before")
    @classmethod
    def require_strict_boolean(cls, value: Any, info: ValidationInfo) -> bool:
        field_name = info.field_name or "field"
        if not isinstance(value, bool):
            raise ValueError(f"{field_name} must be a strict boolean.")
        return value

    @field_validator("duration_minutes", mode="before")
    @classmethod
    def require_strict_duration(cls, value: Any) -> int:
        if isinstance(value, bool) or not isinstance(value, int):
            raise ValueError("duration_minutes must be a positive integer.")
        return value

    @model_validator(mode="after")
    def validate_time_window_and_duration(self) -> "CalendarEventSnapshotState":
        start_mins, canonical_start = parse_and_normalize_calendar_clock_time(
            self.start_time, field_name="start_time"
        )
        end_mins, canonical_end = parse_and_normalize_calendar_clock_time(
            self.end_time, field_name="end_time"
        )
        if end_mins <= start_mins:
            raise ValueError("end_time must be strictly later than start_time.")
        computed_duration = end_mins - start_mins
        if self.duration_minutes != computed_duration:
            raise ValueError(
                "duration_minutes must match the elapsed minutes between start_time and end_time."
            )
        self.start_time = canonical_start
        self.end_time = canonical_end
        return self


class PendingUpdateCalendarEventInput(BaseModel):
    """
    Strictly validated canonical payload for pending 'update_calendar_event' AI confirmations.

    Requires exact target identity (`event_id`, `client_id`), optimistic concurrency
    anchor (`expected_updated_at`), canonical `before` and `after` snapshots,
    and deterministic `changed_fields`.
    """

    model_config = ConfigDict(extra="forbid")

    event_id: int = Field(..., gt=0)
    client_id: str = Field(..., min_length=1, max_length=100)
    expected_updated_at: str = Field(..., min_length=19, max_length=32)
    before: CalendarEventSnapshotState
    after: CalendarEventSnapshotState
    changed_fields: List[str] = Field(..., min_length=1, max_length=len(EDITABLE_CALENDAR_UPDATE_FIELDS))
    conflicting_events: List[PendingCalendarConflictItem] = Field(
        default_factory=list,
        max_length=MAX_CALENDAR_CONFLICT_ITEMS,
    )

    @field_validator("event_id", mode="before")
    @classmethod
    def require_strict_event_id(cls, value: Any) -> int:
        if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
            raise ValueError("event_id must be a positive integer.")
        return value

    @field_validator("client_id", mode="before")
    @classmethod
    def validate_client_id(cls, value: Any) -> str:
        return validate_task_client_id_strict(value)

    @field_validator("expected_updated_at", mode="before")
    @classmethod
    def validate_expected_updated_at(cls, value: Any) -> str:
        return validate_snapshot_updated_at_iso(value)

    @field_validator("changed_fields", mode="before")
    @classmethod
    def validate_changed_fields(cls, value: Any) -> List[str]:
        if not isinstance(value, list) or not value:
            raise ValueError("changed_fields must be a non-empty list of editable calendar fields.")
        seen: set[str] = set()
        normalized: List[str] = []
        for item in value:
            if not isinstance(item, str):
                raise ValueError("changed_fields items must be strings.")
            _reject_control_chars(item, field_name="changed_fields")
            cleaned = item.strip()
            if cleaned not in EDITABLE_CALENDAR_UPDATE_FIELDS:
                raise ValueError(f"Unsupported changed_fields entry '{cleaned}'.")
            if cleaned in seen:
                raise ValueError(f"Duplicate changed_fields entry '{cleaned}'.")
            seen.add(cleaned)
            normalized.append(cleaned)
        return normalized

    @model_validator(mode="after")
    def validate_diff_consistency(self) -> "PendingUpdateCalendarEventInput":
        computed_changed = [
            field_name
            for field_name in EDITABLE_CALENDAR_UPDATE_FIELDS
            if getattr(self.before, field_name) != getattr(self.after, field_name)
        ]
        if not computed_changed:
            raise ValueError("Proposed calendar update must modify at least one field.")
        if self.changed_fields != computed_changed:
            raise ValueError(
                "changed_fields must exactly match the modified fields in canonical order."
            )
        return self


class PendingDeleteCalendarEventInput(BaseModel):
    """
    Strictly validated canonical payload for pending 'delete_calendar_event' AI confirmations.

    Requires exact target identity (`event_id`, `client_id`), optimistic concurrency
    anchor (`expected_updated_at`), and canonical pre-deletion `event` snapshot.
    """

    model_config = ConfigDict(extra="forbid")

    event_id: int = Field(..., gt=0)
    client_id: str = Field(..., min_length=1, max_length=100)
    expected_updated_at: str = Field(..., min_length=19, max_length=32)
    event: CalendarEventSnapshotState

    @field_validator("event_id", mode="before")
    @classmethod
    def require_strict_event_id(cls, value: Any) -> int:
        if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
            raise ValueError("event_id must be a positive integer.")
        return value

    @field_validator("client_id", mode="before")
    @classmethod
    def validate_client_id(cls, value: Any) -> str:
        return validate_task_client_id_strict(value)

    @field_validator("expected_updated_at", mode="before")
    @classmethod
    def validate_expected_updated_at(cls, value: Any) -> str:
        return validate_snapshot_updated_at_iso(value)
