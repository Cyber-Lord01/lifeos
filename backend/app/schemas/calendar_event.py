from datetime import datetime
import re
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator

_ISO_DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _validate_iso_date(value: Optional[str]) -> Optional[str]:
    """Validate that an optional date string is a valid calendar YYYY-MM-DD value."""
    if value is None:
        return None
    trimmed = value.strip()
    if not _ISO_DATE_PATTERN.match(trimmed):
        raise ValueError("date must be formatted as YYYY-MM-DD")
    try:
        datetime.strptime(trimmed, "%Y-%m-%d")
    except ValueError as exc:
        raise ValueError("date must be a valid calendar date in YYYY-MM-DD format") from exc
    return trimmed


def _coerce_string_list(value) -> List[str]:
    """Ensure list fields default to an empty list when null and strip entries."""
    if value is None:
        return []
    if isinstance(value, list):
        return [str(item) for item in value if item is not None]
    raise ValueError("must be a list of strings")


class CalendarEventBase(BaseModel):
    client_id: Optional[str] = Field(
        None,
        min_length=1,
        max_length=100,
        description="Stable client-assigned event identifier for idempotent sync",
    )
    title: str = Field(..., min_length=1, max_length=160, description="Event title")
    calendar_title: Optional[str] = Field(
        None, max_length=160, description="Display title inside calendar timeline cards"
    )
    description: Optional[str] = Field(None, max_length=1000, description="Optional event notes")

    date: str = Field(..., description="ISO date YYYY-MM-DD")
    start_time: str = Field(..., min_length=1, max_length=20, description="Start clock time e.g. '9:00 AM'")
    end_time: str = Field(..., min_length=1, max_length=20, description="End clock time e.g. '10:00 AM'")
    display_start_time: Optional[str] = Field(None, max_length=20)
    display_end_time: Optional[str] = Field(None, max_length=20)
    duration_minutes: Optional[int] = Field(None, ge=1, le=1440)

    category: str = Field(
        default="work",
        max_length=30,
        description="Event category: work, product, finance, health, deep-work, ritual, personal",
    )
    tag_label: Optional[str] = Field(None, max_length=50)

    location: Optional[str] = Field(None, max_length=200)
    room_label: Optional[str] = Field(None, max_length=120)
    header_right_label: Optional[str] = Field(None, max_length=80)
    footer_left_label: Optional[str] = Field(None, max_length=120)
    footer_right_label: Optional[str] = Field(None, max_length=120)

    has_video_call: bool = Field(default=False)
    video_provider: Optional[str] = Field(None, max_length=50)

    attendees: Optional[List[str]] = Field(default_factory=list)
    attendee_avatars: Optional[List[str]] = Field(default_factory=list)
    extra_attendees_count: Optional[int] = Field(None, ge=0)

    is_deep_work: bool = Field(default=False)
    focus_mode_on: bool = Field(default=False)
    is_tennis_habit: bool = Field(default=False)

    @field_validator("date")
    @classmethod
    def check_date(cls, value: str) -> str:
        validated = _validate_iso_date(value)
        if not validated:
            raise ValueError("date is required")
        return validated

    @field_validator("attendees", "attendee_avatars", mode="before")
    @classmethod
    def default_lists(cls, value):
        return _coerce_string_list(value)


class CalendarEventCreate(CalendarEventBase):
    pass


class CalendarEventUpdate(BaseModel):
    client_id: Optional[str] = Field(None, min_length=1, max_length=100)
    title: Optional[str] = Field(None, min_length=1, max_length=160)
    calendar_title: Optional[str] = Field(None, max_length=160)
    description: Optional[str] = Field(None, max_length=1000)

    date: Optional[str] = None
    start_time: Optional[str] = Field(None, min_length=1, max_length=20)
    end_time: Optional[str] = Field(None, min_length=1, max_length=20)
    display_start_time: Optional[str] = Field(None, max_length=20)
    display_end_time: Optional[str] = Field(None, max_length=20)
    duration_minutes: Optional[int] = Field(None, ge=1, le=1440)

    category: Optional[str] = Field(None, max_length=30)
    tag_label: Optional[str] = Field(None, max_length=50)

    location: Optional[str] = Field(None, max_length=200)
    room_label: Optional[str] = Field(None, max_length=120)
    header_right_label: Optional[str] = Field(None, max_length=80)
    footer_left_label: Optional[str] = Field(None, max_length=120)
    footer_right_label: Optional[str] = Field(None, max_length=120)

    has_video_call: Optional[bool] = None
    video_provider: Optional[str] = Field(None, max_length=50)

    attendees: Optional[List[str]] = None
    attendee_avatars: Optional[List[str]] = None
    extra_attendees_count: Optional[int] = Field(None, ge=0)

    is_deep_work: Optional[bool] = None
    focus_mode_on: Optional[bool] = None
    is_tennis_habit: Optional[bool] = None

    @field_validator("date")
    @classmethod
    def check_optional_date(cls, value: Optional[str]) -> Optional[str]:
        return _validate_iso_date(value)

    @field_validator("attendees", "attendee_avatars", mode="before")
    @classmethod
    def sanitize_optional_lists(cls, value):
        if value is None:
            return None
        return _coerce_string_list(value)


class CalendarEventResponse(CalendarEventBase):
    id: int
    user_id: int
    client_id: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class CalendarEventSyncRequest(BaseModel):
    events: List[CalendarEventCreate] = Field(
        default_factory=list, description="Pending local calendar events to upsert"
    )
    deleted_client_ids: List[str] = Field(
        default_factory=list, description="Client IDs deleted locally (tombstones)"
    )


class CalendarEventSyncResponse(BaseModel):
    events: List[CalendarEventResponse]
    deleted_client_ids: List[str] = Field(default_factory=list)
