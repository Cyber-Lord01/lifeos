"""Service layer for server-authoritative, single-use AI action confirmations."""

from dataclasses import dataclass
from datetime import datetime, timedelta
import hashlib
import hmac
import json
import re
import time
from typing import Any, Callable, Dict, Final, List, Literal, Optional, Tuple, Union

from pydantic import BaseModel, ConfigDict, Field, ValidationError, ValidationInfo, field_validator
from sqlalchemy import func
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.ai.errors import (
    AIActionConflictError,
    AIActionExpiredError,
    AIActionNotFoundError,
    AIError,
    InvalidAIRequestError,
    PrivacyPolicyBlockedError,
)
from app.ai.types import RuntimePrivacyRestrictions
from app.models.ai_action_confirmation import (
    ACTION_STATUS_CANCELLED,
    ACTION_STATUS_EXECUTED,
    ACTION_STATUS_EXECUTING,
    ACTION_STATUS_EXPIRED,
    ACTION_STATUS_PENDING,
    ACTION_TYPE_COMPLETE_TASK,
    ACTION_TYPE_CREATE_CALENDAR_EVENT,
    ACTION_TYPE_CREATE_FINANCE_BILL,
    ACTION_TYPE_CREATE_FINANCE_SUBSCRIPTION,
    ACTION_TYPE_CREATE_FINANCE_TRANSACTION,
    ACTION_TYPE_CREATE_TASK,
    ACTION_TYPE_DELETE_CALENDAR_EVENT,
    ACTION_TYPE_DRAFT_MESSAGE,
    ACTION_TYPE_UPDATE_CALENDAR_EVENT,
    ACTION_TYPE_UPDATE_TASK,
    ALLOWED_ACTION_TYPES,
    AIActionConfirmation,
    ensure_utc,
    generate_server_action_id,
    utc_now,
)
from app.models.calendar_event import CalendarEvent
from app.models.task import Task
from app.schemas.ai_calendar import (
    CALENDAR_EVENT_CATEGORIES,
    CalendarCategoryLiteral,
    CalendarEventSnapshotState,
    PendingCreateCalendarEventInput,
    PendingDeleteCalendarEventInput,
    PendingUpdateCalendarEventInput,
    parse_and_normalize_calendar_clock_time,
    validate_calendar_date_iso,
)
from app.schemas.ai_task import (
    AITaskComposerProposeRequest,
    PendingChecklistItemInput,
    PendingCompleteTaskInput,
    resolve_default_task_schedule_bucket,
)
from app.schemas.calendar_event import CalendarEventCreate
from app.schemas.task import ChecklistItemSchema, TaskCreate
from app.services import ai_permission_service, calendar_service, task_service
from app.services.exceptions import (
    CalendarEventNotFoundError,
    DomainValidationError,
    TaskNotFoundError,
)
from app.services.time_utils import parse_iso_date, to_local_naive_datetime
from app.services.user_preference_service import get_effective_user_timezone

DEFAULT_ACTION_EXPIRY_MINUTES: Final[int] = 10
_MAX_ACTION_ID_LENGTH: Final[int] = 64
_SQLITE_LOCK_RETRY_ATTEMPTS: Final[int] = 4

_NOT_FOUND_MESSAGE: Final[str] = "Pending AI action confirmation was not found."
_EXPIRED_MESSAGE: Final[str] = "Pending AI action confirmation has expired."
_INTEGRITY_FAILED_MESSAGE: Final[str] = "Pending AI action payload failed integrity verification."
_ISO_DATE_RE: Final[re.Pattern[str]] = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")


def _reject_json_constant(value: str) -> Any:
    raise ValueError(f"Unsupported JSON constant '{value}' in action payload.")


def _strict_object_pairs_hook(pairs: List[Tuple[str, Any]]) -> Dict[str, Any]:
    result: Dict[str, Any] = {}
    for key, val in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON key '{key}' in action payload.")
        result[key] = val
    return result


class PendingCreateTaskInput(BaseModel):
    """
    Strictly validated canonical payload for pending 'create_task' AI confirmations.

    Client/server identity and lifecycle fields (`id`, `user_id`, `client_id`,
    `is_completed`, `completed_at`, `created_at`, `updated_at`) are forbidden.
    """

    model_config = ConfigDict(extra="forbid")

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
    due_date: Optional[datetime] = None
    time_slot: Optional[str] = Field(default=None, max_length=50)
    checklist: List[PendingChecklistItemInput] = Field(default_factory=list)

    @field_validator("title", mode="before")
    @classmethod
    def normalize_title(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("Task title must be a non-empty string.")
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Task title cannot be blank.")
        return cleaned

    @field_validator("description", "time_slot", mode="before")
    @classmethod
    def normalize_optional_trimmed_text(cls, value: Any) -> Optional[str]:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("Optional text fields must be strings when provided.")
        cleaned = value.strip()
        return cleaned or None

    @field_validator("category", "project_tag", mode="before")
    @classmethod
    def normalize_defaulted_tag(cls, value: Any) -> Optional[str]:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("Tag fields must be strings when provided.")
        cleaned = value.strip()
        return cleaned or "General"

    @field_validator("priority", "ritual_time", "schedule_bucket", "domain", mode="before")
    @classmethod
    def normalize_lowercase_enum(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("Task enum/domain attribute must be a string.")
        cleaned = value.strip().lower()
        if not cleaned:
            raise ValueError("Task enum/domain attribute cannot be blank.")
        return cleaned

    @field_validator(
        "show_on_today_view",
        "is_daily_goal",
        "is_routine",
        "is_priority",
        mode="before",
    )
    @classmethod
    def require_strict_boolean(cls, value: Any) -> bool:
        if not isinstance(value, bool):
            raise ValueError("Boolean task attributes must be strict booleans.")
        return value

    @field_validator("due_date", mode="before")
    @classmethod
    def guard_due_date_type(cls, value: Any) -> Any:
        if value is None:
            return None
        if not isinstance(value, (str, datetime)):
            raise ValueError("due_date must be an ISO-8601 string or datetime.")
        if isinstance(value, str):
            cleaned = value.strip()
            if not cleaned:
                return None
            if _ISO_DATE_RE.match(cleaned):
                try:
                    parsed_date = parse_iso_date(cleaned, field="due_date")
                except DomainValidationError as exc:
                    raise ValueError(str(exc)) from exc
                return datetime(parsed_date.year, parsed_date.month, parsed_date.day, 0, 0, 0)
            return cleaned
        return value

    @field_validator("due_date", mode="after")
    @classmethod
    def normalize_due_date_local(
        cls,
        value: Optional[datetime],
        info: ValidationInfo,
    ) -> Optional[datetime]:
        if value is None:
            return None
        tz_name = (
            info.context.get("effective_timezone")
            if info is not None and isinstance(info.context, dict)
            else None
        ) or "UTC"
        try:
            return to_local_naive_datetime(value, tz_name)
        except DomainValidationError as exc:
            raise ValueError(str(exc)) from exc

    @field_validator("checklist", mode="before")
    @classmethod
    def normalize_checklist_items(cls, value: Any) -> Any:
        if value is None:
            return []
        if not isinstance(value, list):
            raise ValueError("checklist must be a list of checklist items.")
        normalized: List[Any] = []
        for item in value:
            if isinstance(item, (PendingChecklistItemInput, ChecklistItemSchema)):
                normalized.append(item.model_dump())
            elif isinstance(item, dict):
                normalized.append(dict(item))
            else:
                raise ValueError("Each checklist item must be an object.")
        return normalized


class PendingUpdateTaskInput(BaseModel):
    """Strictly validated canonical payload for pending 'update_task' AI confirmations."""

    model_config = ConfigDict(extra="forbid")

    task_id: int = Field(..., ge=1)
    client_id: str = Field(..., min_length=1, max_length=100)
    title: str = Field(..., min_length=1, max_length=120)
    before: Dict[str, Any] = Field(default_factory=dict)
    after: Dict[str, Any] = Field(default_factory=dict)
    changed_fields: List[str] = Field(..., min_length=1)


class PendingDraftMessageInput(BaseModel):
    """Strictly validated canonical payload for pending 'draft_message' AI confirmations."""

    model_config = ConfigDict(extra="forbid")

    recipient: str = Field(..., min_length=1, max_length=120)
    channel: Literal["message", "email", "slack", "sms"] = "message"
    subject: Optional[str] = Field(default=None, max_length=160)
    body: str = Field(..., min_length=1, max_length=2000)
    delivery_note: str = Field(
        default=(
            "LifeOS prepares and approves message drafts locally. "
            "External sending requires a connected messaging integration."
        ),
        max_length=300,
    )


class PendingCreateFinanceTransactionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=1, max_length=160)
    amount: float = Field(..., gt=0, le=1_000_000_000)
    transaction_type: Literal["debit", "credit"] = "debit"
    category: str = Field(default="General", min_length=1, max_length=80)
    currency: str = Field(default="USD", min_length=3, max_length=10)
    merchant: Optional[str] = Field(default=None, max_length=160)
    date: str = Field(default="Today", max_length=60)


class PendingCreateFinanceBillInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    merchant: str = Field(..., min_length=1, max_length=160)
    amount: float = Field(..., gt=0, le=1_000_000_000)
    currency: str = Field(default="USD", min_length=3, max_length=10)
    due_date: str = Field(..., min_length=1, max_length=60)
    category: str = Field(default="utilities", min_length=1, max_length=30)
    is_auto_pay: bool = False


class PendingCreateFinanceSubscriptionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=160)
    monthly_cost: float = Field(..., gt=0, le=1_000_000_000)
    currency: str = Field(default="USD", min_length=3, max_length=10)
    cycle_interval: Literal["monthly", "yearly"] = "monthly"


@dataclass(frozen=True)
class ConfirmActionResult:
    """Result returned upon atomic confirmation and execution of a pending AI action."""

    confirmation: AIActionConfirmation
    confirmed_at: datetime
    task: Optional[Task] = None
    calendar_event: Optional[CalendarEvent] = None
    approved_draft: Optional[Dict[str, Any]] = None
    finance_record: Optional[Dict[str, Any]] = None


def normalize_create_task_payload(
    payload: Dict[str, Any] | PendingCreateTaskInput,
    *,
    effective_timezone: Optional[str] = None,
) -> PendingCreateTaskInput:
    """Validate and normalize proposed task creation arguments into a canonical schema."""
    context = {"effective_timezone": effective_timezone or "UTC"}
    if isinstance(payload, PendingCreateTaskInput):
        return PendingCreateTaskInput.model_validate(
            payload.model_dump(mode="python"),
            context=context,
        )
    if not isinstance(payload, dict):
        raise InvalidAIRequestError("Task proposal payload must be a JSON object.")
    try:
        return PendingCreateTaskInput.model_validate(payload, context=context)
    except ValidationError as exc:
        raise InvalidAIRequestError("Task proposal payload failed validation.") from exc


def serialize_canonical_payload(canonical_dict: Dict[str, Any]) -> str:
    """Serialize a canonical payload dict deterministically without whitespace or NaN."""
    return json.dumps(
        canonical_dict,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    )


def compute_payload_hash(canonical_json: str) -> str:
    """Compute the SHA-256 hex digest of a canonical JSON payload string."""
    return hashlib.sha256(canonical_json.encode("utf-8")).hexdigest()


def derive_confirmed_task_client_id(action_id: str) -> str:
    """Build the deterministic server-owned Task client_id for an executed action."""
    return f"ai-{action_id}"


def derive_confirmed_calendar_event_client_id(action_id: str) -> str:
    """Build the deterministic server-owned CalendarEvent client_id for an executed action."""
    return f"calai-{action_id}"


_CALENDAR_CATEGORY_TAG_LABELS: Final[Dict[str, str]] = {
    "work": "Work",
    "product": "Product",
    "finance": "Finance",
    "health": "Health & Motion",
    "deep-work": "Deep Work",
    "ritual": "Ritual",
    "personal": "Personal",
}


def normalize_create_calendar_event_payload(
    payload: Dict[str, Any] | PendingCreateCalendarEventInput,
) -> PendingCreateCalendarEventInput:
    """Validate and normalize proposed Calendar event creation fields into a canonical schema."""
    if isinstance(payload, PendingCreateCalendarEventInput):
        return PendingCreateCalendarEventInput.model_validate(
            payload.model_dump(mode="python")
        )
    if not isinstance(payload, dict):
        raise InvalidAIRequestError("Calendar event proposal payload must be a JSON object.")
    try:
        return PendingCreateCalendarEventInput.model_validate(payload)
    except ValidationError as exc:
        raise InvalidAIRequestError("Calendar event proposal payload failed validation.") from exc


def normalize_calendar_category_for_snapshot(raw_category: Optional[str]) -> CalendarCategoryLiteral:
    """Normalize a stored CalendarEvent category to one of the supported canonical categories."""
    if isinstance(raw_category, str):
        cleaned = raw_category.strip().lower()
        if cleaned in CALENDAR_EVENT_CATEGORIES:
            return cleaned  # type: ignore[return-value]
    return "work"


def build_calendar_event_snapshot_state(event: CalendarEvent) -> CalendarEventSnapshotState:
    """Build a canonical `CalendarEventSnapshotState` from a persisted owned `CalendarEvent`."""
    try:
        canonical_date = validate_calendar_date_iso(event.date, field_name="date")
        start_mins, canonical_start = parse_and_normalize_calendar_clock_time(
            event.start_time,
            field_name="start_time",
        )
        end_mins, canonical_end = parse_and_normalize_calendar_clock_time(
            event.end_time,
            field_name="end_time",
        )
        if end_mins <= start_mins:
            raise ValueError("end_time must be strictly later than start_time.")
        computed_duration = end_mins - start_mins
        if (
            event.duration_minutes is not None
            and (
                isinstance(event.duration_minutes, bool)
                or not isinstance(event.duration_minutes, int)
                or event.duration_minutes != computed_duration
            )
        ):
            raise ValueError(
                "Calendar event duration_minutes does not match start_time and end_time."
            )
        title_trimmed = (event.title or "").strip()
        if not title_trimmed:
            raise ValueError("Calendar event title cannot be blank.")
        description_trimmed = (
            event.description.strip() or None
            if isinstance(event.description, str)
            else None
        )
        location_trimmed = (
            event.location.strip() or None
            if isinstance(event.location, str)
            else None
        )
        return CalendarEventSnapshotState.model_validate(
            {
                "title": title_trimmed,
                "date": canonical_date,
                "start_time": canonical_start,
                "end_time": canonical_end,
                "duration_minutes": computed_duration,
                "category": normalize_calendar_category_for_snapshot(event.category),
                "description": description_trimmed,
                "location": location_trimmed,
                "has_video_call": bool(event.has_video_call),
                "is_deep_work": bool(event.is_deep_work),
                "focus_mode_on": bool(event.focus_mode_on),
            }
        )
    except (ValueError, TypeError, ValidationError) as exc:
        raise InvalidAIRequestError(
            "Target calendar event state is not compatible with AI update proposals."
        ) from exc


def normalize_update_calendar_event_payload(
    payload: Dict[str, Any] | PendingUpdateCalendarEventInput,
) -> PendingUpdateCalendarEventInput:
    """Validate and normalize a pending Calendar event update payload into canonical form."""
    if isinstance(payload, PendingUpdateCalendarEventInput):
        return PendingUpdateCalendarEventInput.model_validate(
            payload.model_dump(mode="python")
        )
    if not isinstance(payload, dict):
        raise InvalidAIRequestError("Calendar event update proposal payload must be a JSON object.")
    try:
        return PendingUpdateCalendarEventInput.model_validate(payload)
    except ValidationError as exc:
        raise InvalidAIRequestError(
            "Calendar event update proposal payload failed validation."
        ) from exc


def normalize_delete_calendar_event_payload(
    payload: Dict[str, Any] | PendingDeleteCalendarEventInput,
) -> PendingDeleteCalendarEventInput:
    """Validate and normalize a pending Calendar event deletion payload into canonical form."""
    if isinstance(payload, PendingDeleteCalendarEventInput):
        return PendingDeleteCalendarEventInput.model_validate(
            payload.model_dump(mode="python")
        )
    if not isinstance(payload, dict):
        raise InvalidAIRequestError("Calendar event deletion proposal payload must be a JSON object.")
    try:
        return PendingDeleteCalendarEventInput.model_validate(payload)
    except ValidationError as exc:
        raise InvalidAIRequestError(
            "Calendar event deletion proposal payload failed validation."
        ) from exc


def build_calendar_event_create_from_pending(
    pending_input: PendingCreateCalendarEventInput,
    *,
    client_id: str,
) -> CalendarEventCreate:
    """Convert a validated canonical calendar proposal into a server-owned CalendarEventCreate input."""
    display_start_time = pending_input.start_time.rsplit(" ", 1)[0]
    tag_label = _CALENDAR_CATEGORY_TAG_LABELS.get(pending_input.category, "Work")
    return CalendarEventCreate(
        client_id=client_id,
        title=pending_input.title,
        calendar_title=pending_input.title,
        description=pending_input.description,
        date=pending_input.date,
        start_time=pending_input.start_time,
        end_time=pending_input.end_time,
        display_start_time=display_start_time,
        display_end_time=pending_input.end_time,
        duration_minutes=pending_input.duration_minutes,
        category=pending_input.category,
        tag_label=tag_label,
        location=pending_input.location,
        room_label=(
            pending_input.location
            if pending_input.category == "product" and pending_input.location
            else None
        ),
        footer_left_label=pending_input.location,
        footer_right_label="Focus Mode On" if pending_input.focus_mode_on else None,
        has_video_call=pending_input.has_video_call,
        video_provider="Zoom" if pending_input.has_video_call else None,
        attendees=[],
        attendee_avatars=[],
        extra_attendees_count=None,
        is_deep_work=pending_input.is_deep_work,
        focus_mode_on=pending_input.focus_mode_on,
        is_tennis_habit=False,
    )


def build_task_create_from_pending(
    pending_input: PendingCreateTaskInput,
    *,
    client_id: str,
) -> TaskCreate:
    """Convert a validated canonical task proposal into a server-owned TaskCreate input."""
    return TaskCreate(
        client_id=client_id,
        title=pending_input.title,
        description=pending_input.description,
        priority=pending_input.priority,
        category=pending_input.category,
        domain=pending_input.domain,
        project_tag=pending_input.project_tag,
        ritual_time=pending_input.ritual_time,
        schedule_bucket=pending_input.schedule_bucket,
        show_on_today_view=pending_input.show_on_today_view,
        is_daily_goal=pending_input.is_daily_goal,
        is_routine=pending_input.is_routine,
        is_priority=pending_input.is_priority,
        due_date=pending_input.due_date,
        time_slot=pending_input.time_slot,
        is_completed=False,
        completed_at=None,
        checklist=[
            ChecklistItemSchema(
                id=item.id,
                title=item.title,
                completed=item.completed,
            )
            for item in pending_input.checklist
        ],
    )


def build_complete_task_snapshot(task: Task) -> PendingCompleteTaskInput:
    """
    Build a canonical, server-authoritative snapshot of an incomplete owned Task.

    Binds the proposal to exact DB row identifiers, incomplete status, title,
    due_date, priority, schedule_bucket, and `updated_at`.
    """
    if task.id is None or not isinstance(task.client_id, str) or not task.client_id.strip():
        raise InvalidAIRequestError("Target Task is missing required identifiers.")
    if task.is_completed:
        raise AIActionConflictError("Task is already completed.")

    due_date_str: Optional[str] = None
    if task.due_date is not None:
        naive_due = task.due_date.replace(tzinfo=None)
        if (
            naive_due.hour == 0
            and naive_due.minute == 0
            and naive_due.second == 0
            and naive_due.microsecond == 0
        ):
            due_date_str = naive_due.date().isoformat()
        else:
            due_date_str = naive_due.isoformat()

    snapshot_ts = task.updated_at or task.created_at
    if snapshot_ts is None:
        raise InvalidAIRequestError("Target Task is missing an updated_at timestamp.")
    expected_updated_at = snapshot_ts.replace(tzinfo=None).isoformat(timespec="microseconds")

    return PendingCompleteTaskInput(
        task_id=task.id,
        client_id=task.client_id,
        title=task.title,
        expected_is_completed=False,
        expected_updated_at=expected_updated_at,
        due_date=due_date_str,
        priority=(task.priority or "medium").lower(),
        schedule_bucket=(task.schedule_bucket or "today").lower(),
    )


def _parse_snapshot_due_date_for_match(due_date_str: Optional[str]) -> Optional[datetime]:
    """Convert canonical snapshot `due_date` string back into naive DB DateTime."""
    if due_date_str is None:
        return None
    if len(due_date_str) == 10:
        return datetime.combine(
            parse_iso_date(due_date_str, field="due_date"),
            datetime.min.time(),
        )
    iso_input = due_date_str[:-1] + "+00:00" if due_date_str.endswith("Z") else due_date_str
    return datetime.fromisoformat(iso_input).replace(tzinfo=None)


def verify_confirmation_payload_integrity(
    record: AIActionConfirmation,
) -> Union[
    PendingCreateTaskInput,
    PendingUpdateTaskInput,
    PendingCompleteTaskInput,
    PendingCreateCalendarEventInput,
    PendingUpdateCalendarEventInput,
    PendingDeleteCalendarEventInput,
    PendingDraftMessageInput,
]:
    """
    Re-verify stored action type, canonical JSON serialization, SHA-256 digest,
    and strict schema validity before executing a confirmation.
    """
    if record.action_type not in ALLOWED_ACTION_TYPES:
        raise AIActionConflictError("Unsupported or tampered AI action type.")

    raw_json = record.payload_json
    stored_hash = record.payload_hash
    if (
        not isinstance(raw_json, str)
        or not raw_json
        or not isinstance(stored_hash, str)
        or len(stored_hash) != 64
    ):
        raise AIActionConflictError(_INTEGRITY_FAILED_MESSAGE)

    actual_raw_hash = compute_payload_hash(raw_json)
    if not hmac.compare_digest(actual_raw_hash, stored_hash.lower()):
        raise AIActionConflictError(_INTEGRITY_FAILED_MESSAGE)

    try:
        parsed = json.loads(
            raw_json,
            object_pairs_hook=_strict_object_pairs_hook,
            parse_constant=_reject_json_constant,
        )
        if not isinstance(parsed, dict):
            raise ValueError("Payload JSON root must be an object.")
        if record.action_type == ACTION_TYPE_CREATE_TASK:
            validated: Union[
                PendingCreateTaskInput,
                PendingUpdateTaskInput,
                PendingCompleteTaskInput,
                PendingCreateCalendarEventInput,
                PendingUpdateCalendarEventInput,
                PendingDeleteCalendarEventInput,
                PendingDraftMessageInput,
            ] = PendingCreateTaskInput.model_validate(parsed)
        elif record.action_type == ACTION_TYPE_UPDATE_TASK:
            validated = PendingUpdateTaskInput.model_validate(parsed)
        elif record.action_type == ACTION_TYPE_COMPLETE_TASK:
            validated = PendingCompleteTaskInput.model_validate(parsed)
        elif record.action_type == ACTION_TYPE_CREATE_CALENDAR_EVENT:
            validated = PendingCreateCalendarEventInput.model_validate(parsed)
        elif record.action_type == ACTION_TYPE_UPDATE_CALENDAR_EVENT:
            validated = PendingUpdateCalendarEventInput.model_validate(parsed)
        elif record.action_type == ACTION_TYPE_DELETE_CALENDAR_EVENT:
            validated = PendingDeleteCalendarEventInput.model_validate(parsed)
        elif record.action_type == ACTION_TYPE_DRAFT_MESSAGE:
            validated = PendingDraftMessageInput.model_validate(parsed)
        elif record.action_type == ACTION_TYPE_CREATE_FINANCE_TRANSACTION:
            validated = PendingCreateFinanceTransactionInput.model_validate(parsed)
        elif record.action_type == ACTION_TYPE_CREATE_FINANCE_BILL:
            validated = PendingCreateFinanceBillInput.model_validate(parsed)
        elif record.action_type == ACTION_TYPE_CREATE_FINANCE_SUBSCRIPTION:
            validated = PendingCreateFinanceSubscriptionInput.model_validate(parsed)
        else:
            raise AIActionConflictError("Unsupported or tampered AI action type.")
        canonical = serialize_canonical_payload(validated.model_dump(mode="json"))
    except AIActionConflictError:
        raise
    except (ValueError, TypeError, ValidationError) as exc:
        raise AIActionConflictError(_INTEGRITY_FAILED_MESSAGE) from exc

    canonical_hash = compute_payload_hash(canonical)
    if canonical != raw_json or not hmac.compare_digest(canonical_hash, stored_hash.lower()):
        raise AIActionConflictError(_INTEGRITY_FAILED_MESSAGE)

    return validated


def create_pending_task_confirmation(
    db: Session,
    user_id: int,
    payload: Dict[str, Any] | PendingCreateTaskInput,
    *,
    action_type: str = ACTION_TYPE_CREATE_TASK,
    expires_in_minutes: int = DEFAULT_ACTION_EXPIRY_MINUTES,
    check_permission: bool = True,
    ephemeral_mode: bool = False,
    commit: bool = True,
) -> AIActionConfirmation:
    """
    Persist a new server-owned pending AI action confirmation for 'create_task'.

    Fails closed when `allow_tasks_write` is disabled (if `check_permission=True`),
    validates payload strictly, and binds canonical JSON + SHA-256 digest to `user_id`.
    """
    if action_type not in ALLOWED_ACTION_TYPES or action_type != ACTION_TYPE_CREATE_TASK:
        raise InvalidAIRequestError("Unsupported AI confirmation action type.")
    if not isinstance(expires_in_minutes, int) or isinstance(expires_in_minutes, bool) or expires_in_minutes <= 0:
        raise InvalidAIRequestError("Action confirmation expiration window must be positive.")

    if check_permission:
        effective_permissions = ai_permission_service.resolve_effective_privacy_permissions(
            db,
            user_id,
            ephemeral_mode=bool(ephemeral_mode),
        )
        if effective_permissions.ephemeral_mode:
            raise PrivacyPolicyBlockedError(
                "Task creation by AI is blocked in ephemeral mode."
            )
        if not effective_permissions.allow_tasks_write:
            raise PrivacyPolicyBlockedError(
                "Task creation by AI is disabled in Privacy Settings."
            )

    effective_timezone = get_effective_user_timezone(db, user_id)
    validated = normalize_create_task_payload(
        payload,
        effective_timezone=effective_timezone,
    )
    canonical_json = serialize_canonical_payload(validated.model_dump(mode="json"))
    payload_hash = compute_payload_hash(canonical_json)

    created_at = utc_now()
    expires_at = created_at + timedelta(minutes=expires_in_minutes)

    record = AIActionConfirmation(
        action_id=generate_server_action_id(),
        user_id=user_id,
        action_type=ACTION_TYPE_CREATE_TASK,
        status=ACTION_STATUS_PENDING,
        payload_json=canonical_json,
        payload_hash=payload_hash,
        created_at=created_at,
        expires_at=expires_at,
        confirmed_at=None,
        executed_entity_client_id=None,
    )
    db.add(record)
    if commit:
        db.commit()
        db.refresh(record)
    else:
        db.flush()
    return record


def _find_active_pending_task_confirmation(
    db: Session,
    *,
    user_id: int,
    payload_hash: str,
    now_utc: datetime,
) -> Optional[AIActionConfirmation]:
    """
    Find an active, unexpired `pending` create_task confirmation owned by `user_id`
    matching exact canonical `payload_hash` for safe network-retry idempotency.
    """
    candidates = (
        db.query(AIActionConfirmation)
        .filter(
            AIActionConfirmation.user_id == user_id,
            AIActionConfirmation.action_type == ACTION_TYPE_CREATE_TASK,
            AIActionConfirmation.status == ACTION_STATUS_PENDING,
            AIActionConfirmation.payload_hash == payload_hash,
        )
        .order_by(AIActionConfirmation.created_at.desc(), AIActionConfirmation.id.desc())
        .all()
    )
    for candidate in candidates:
        if ensure_utc(candidate.expires_at) <= now_utc:
            continue
        try:
            verify_confirmation_payload_integrity(candidate)
            return candidate
        except AIActionConflictError:
            continue
    return None


def create_pending_task_from_composer(
    db: Session,
    user_id: int,
    draft_request: AITaskComposerProposeRequest | Dict[str, Any],
    *,
    ephemeral_mode: bool = False,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    reference_utc: Optional[datetime] = None,
    expires_in_minutes: int = DEFAULT_ACTION_EXPIRY_MINUTES,
    commit: bool = True,
) -> AIActionConfirmation:
    """
    Validate a submitted Task Composer draft against backend rules and create (or idempotently
    return) a server-owned `AIActionConfirmation` in `status='pending'`. Never inserts Task rows.
    """
    effective_permissions = ai_permission_service.resolve_effective_privacy_permissions(
        db,
        user_id,
        runtime_restrictions=runtime_restrictions,
        ephemeral_mode=bool(ephemeral_mode),
    )
    if effective_permissions.ephemeral_mode:
        raise PrivacyPolicyBlockedError(
            "Task creation by AI is blocked in ephemeral mode."
        )
    if not effective_permissions.allow_tasks_write:
        raise PrivacyPolicyBlockedError(
            "Task creation by AI is disabled in Privacy Settings."
        )

    if isinstance(draft_request, AITaskComposerProposeRequest):
        validated_req = draft_request
    else:
        try:
            validated_req = AITaskComposerProposeRequest.model_validate(draft_request)
        except ValidationError as exc:
            raise InvalidAIRequestError("Task composer proposal failed validation.") from exc

    effective_timezone = get_effective_user_timezone(db, user_id)
    resolved_bucket = resolve_default_task_schedule_bucket(
        explicit_bucket=validated_req.schedule_bucket,
        due_date_iso=validated_req.due_date,
        effective_timezone=effective_timezone,
        reference_utc=reference_utc,
    )
    normalized_payload = normalize_create_task_payload(
        {
            "title": validated_req.title,
            "description": validated_req.description,
            "priority": validated_req.priority,
            "category": validated_req.category,
            "domain": validated_req.domain,
            "project_tag": validated_req.project_tag,
            "ritual_time": validated_req.ritual_time,
            "schedule_bucket": resolved_bucket,
            "show_on_today_view": resolved_bucket == "today",
            "is_daily_goal": False,
            "is_routine": False,
            "is_priority": validated_req.priority in ("high", "urgent"),
            "due_date": validated_req.due_date,
            "time_slot": validated_req.time_slot,
            "checklist": [],
        },
        effective_timezone=effective_timezone,
    )
    canonical_json = serialize_canonical_payload(normalized_payload.model_dump(mode="json"))
    payload_hash = compute_payload_hash(canonical_json)
    existing = _find_active_pending_task_confirmation(
        db,
        user_id=user_id,
        payload_hash=payload_hash,
        now_utc=utc_now(),
    )
    if existing is not None:
        return existing

    return create_pending_task_confirmation(
        db,
        user_id,
        normalized_payload,
        action_type=ACTION_TYPE_CREATE_TASK,
        expires_in_minutes=expires_in_minutes,
        check_permission=False,
        ephemeral_mode=bool(effective_permissions.ephemeral_mode),
        commit=commit,
    )


def create_pending_calendar_event_confirmation(
    db: Session,
    user_id: int,
    payload: Dict[str, Any] | PendingCreateCalendarEventInput,
    *,
    expires_in_minutes: int = DEFAULT_ACTION_EXPIRY_MINUTES,
    check_permission: bool = True,
    ephemeral_mode: bool = False,
    commit: bool = True,
) -> AIActionConfirmation:
    """
    Persist a new server-owned pending AI action confirmation for 'create_calendar_event'.

    Fails closed when `allow_calendar_write` is disabled (if `check_permission=True`),
    validates payload strictly, and binds canonical JSON + SHA-256 digest to `user_id`.
    """
    if not isinstance(expires_in_minutes, int) or isinstance(expires_in_minutes, bool) or expires_in_minutes <= 0:
        raise InvalidAIRequestError("Action confirmation expiration window must be positive.")

    if check_permission:
        effective_permissions = ai_permission_service.resolve_effective_privacy_permissions(
            db,
            user_id,
            ephemeral_mode=bool(ephemeral_mode),
        )
        if effective_permissions.ephemeral_mode:
            raise PrivacyPolicyBlockedError(
                "Calendar event creation by AI is blocked in ephemeral mode."
            )
        if not effective_permissions.allow_calendar_write:
            raise PrivacyPolicyBlockedError(
                "Calendar event creation by AI requires 'allow_calendar_write' permission in Privacy Settings."
            )

    validated = normalize_create_calendar_event_payload(payload)
    canonical_json = serialize_canonical_payload(validated.model_dump(mode="json"))
    payload_hash = compute_payload_hash(canonical_json)

    created_at = utc_now()
    expires_at = created_at + timedelta(minutes=expires_in_minutes)

    record = AIActionConfirmation(
        action_id=generate_server_action_id(),
        user_id=user_id,
        action_type=ACTION_TYPE_CREATE_CALENDAR_EVENT,
        status=ACTION_STATUS_PENDING,
        payload_json=canonical_json,
        payload_hash=payload_hash,
        created_at=created_at,
        expires_at=expires_at,
        confirmed_at=None,
        executed_entity_client_id=None,
    )
    db.add(record)
    if commit:
        db.commit()
        db.refresh(record)
    else:
        db.flush()
    return record


def create_pending_update_calendar_event_confirmation(
    db: Session,
    user_id: int,
    payload: Dict[str, Any] | PendingUpdateCalendarEventInput,
    *,
    expires_in_minutes: int = DEFAULT_ACTION_EXPIRY_MINUTES,
    check_permission: bool = True,
    ephemeral_mode: bool = False,
    commit: bool = True,
) -> AIActionConfirmation:
    """
    Persist a new server-owned pending AI action confirmation for 'update_calendar_event'.

    Fails closed unless both `allow_calendar_context` and `allow_calendar_write` are enabled
    when `check_permission=True`, verifies target ownership and unchanged snapshot integrity,
    and binds canonical JSON + SHA-256 digest to `user_id`.
    """
    if not isinstance(expires_in_minutes, int) or isinstance(expires_in_minutes, bool) or expires_in_minutes <= 0:
        raise InvalidAIRequestError("Action confirmation expiration window must be positive.")

    if check_permission:
        effective_permissions = ai_permission_service.resolve_effective_privacy_permissions(
            db,
            user_id,
            ephemeral_mode=bool(ephemeral_mode),
        )
        if effective_permissions.ephemeral_mode:
            raise PrivacyPolicyBlockedError(
                "Calendar event update by AI is blocked in ephemeral mode."
            )
        if not effective_permissions.allow_calendar_context:
            raise PrivacyPolicyBlockedError(
                "Calendar event update by AI requires Calendar context access in Privacy Settings."
            )
        if not effective_permissions.allow_calendar_write:
            raise PrivacyPolicyBlockedError(
                "Calendar event update by AI requires 'allow_calendar_write' permission in Privacy Settings."
            )

    validated = normalize_update_calendar_event_payload(payload)
    target_event = calendar_service.get_calendar_event_by_id(db, user_id, validated.event_id)
    if target_event.client_id != validated.client_id:
        raise AIActionConflictError("event_id and client_id do not match the same Calendar event.")
    snapshot_ts = target_event.updated_at or target_event.created_at
    if (
        snapshot_ts is None
        or snapshot_ts.replace(tzinfo=None).isoformat(timespec="microseconds")
        != validated.expected_updated_at
    ):
        raise AIActionConflictError(
            "Target calendar event timestamp does not match the current event state."
        )
    if build_calendar_event_snapshot_state(target_event) != validated.before:
        raise AIActionConflictError(
            "Target calendar event snapshot does not match the current event state."
        )

    canonical_json = serialize_canonical_payload(validated.model_dump(mode="json"))
    payload_hash = compute_payload_hash(canonical_json)

    created_at = utc_now()
    expires_at = created_at + timedelta(minutes=expires_in_minutes)

    record = AIActionConfirmation(
        action_id=generate_server_action_id(),
        user_id=user_id,
        action_type=ACTION_TYPE_UPDATE_CALENDAR_EVENT,
        status=ACTION_STATUS_PENDING,
        payload_json=canonical_json,
        payload_hash=payload_hash,
        created_at=created_at,
        expires_at=expires_at,
        confirmed_at=None,
        executed_entity_client_id=None,
    )
    db.add(record)
    if commit:
        db.commit()
        db.refresh(record)
    else:
        db.flush()
    return record


def create_pending_delete_calendar_event_confirmation(
    db: Session,
    user_id: int,
    payload: Dict[str, Any] | PendingDeleteCalendarEventInput,
    *,
    expires_in_minutes: int = DEFAULT_ACTION_EXPIRY_MINUTES,
    check_permission: bool = True,
    ephemeral_mode: bool = False,
    commit: bool = True,
) -> AIActionConfirmation:
    """
    Persist a new server-owned pending AI action confirmation for 'delete_calendar_event'.

    Fails closed unless both `allow_calendar_context` and `allow_calendar_write` are enabled
    when `check_permission=True` (and rejects ephemeral mode), verifies target ownership and
    unchanged snapshot integrity, and binds canonical JSON + SHA-256 digest to `user_id`.
    """
    if not isinstance(expires_in_minutes, int) or isinstance(expires_in_minutes, bool) or expires_in_minutes <= 0:
        raise InvalidAIRequestError("Action confirmation expiration window must be positive.")

    if check_permission:
        effective_permissions = ai_permission_service.resolve_effective_privacy_permissions(
            db,
            user_id,
            ephemeral_mode=bool(ephemeral_mode),
        )
        if effective_permissions.ephemeral_mode:
            raise PrivacyPolicyBlockedError(
                "Calendar event deletion by AI is blocked in ephemeral mode."
            )
        if not effective_permissions.allow_calendar_context:
            raise PrivacyPolicyBlockedError(
                "Calendar event deletion by AI requires Calendar context access in Privacy Settings."
            )
        if not effective_permissions.allow_calendar_write:
            raise PrivacyPolicyBlockedError(
                "Calendar event deletion by AI requires 'allow_calendar_write' permission in Privacy Settings."
            )

    validated = normalize_delete_calendar_event_payload(payload)
    target_event = calendar_service.get_calendar_event_by_id(db, user_id, validated.event_id)
    if target_event.client_id != validated.client_id:
        raise AIActionConflictError("event_id and client_id do not match the same Calendar event.")
    snapshot_ts = target_event.updated_at or target_event.created_at
    if (
        snapshot_ts is None
        or snapshot_ts.replace(tzinfo=None).isoformat(timespec="microseconds")
        != validated.expected_updated_at
    ):
        raise AIActionConflictError(
            "Target calendar event timestamp does not match the current event state."
        )
    if build_calendar_event_snapshot_state(target_event) != validated.event:
        raise AIActionConflictError(
            "Target calendar event snapshot does not match the current event state."
        )

    canonical_json = serialize_canonical_payload(validated.model_dump(mode="json"))
    payload_hash = compute_payload_hash(canonical_json)

    created_at = utc_now()
    expires_at = created_at + timedelta(minutes=expires_in_minutes)

    record = AIActionConfirmation(
        action_id=generate_server_action_id(),
        user_id=user_id,
        action_type=ACTION_TYPE_DELETE_CALENDAR_EVENT,
        status=ACTION_STATUS_PENDING,
        payload_json=canonical_json,
        payload_hash=payload_hash,
        created_at=created_at,
        expires_at=expires_at,
        confirmed_at=None,
        executed_entity_client_id=None,
    )
    db.add(record)
    if commit:
        db.commit()
        db.refresh(record)
    else:
        db.flush()
    return record


def create_pending_complete_task_confirmation(
    db: Session,
    user_id: int,
    *,
    task_id: Optional[int] = None,
    client_id: Optional[str] = None,
    expires_in_minutes: int = DEFAULT_ACTION_EXPIRY_MINUTES,
    check_permission: bool = True,
    ephemeral_mode: bool = False,
    commit: bool = True,
) -> AIActionConfirmation:
    """
    Persist a new server-owned pending AI action confirmation for 'complete_task'.

    Fails closed unless both `allow_tasks_context` and `allow_tasks_write` are enabled
    (and ephemeral mode is disabled) when `check_permission=True`, re-verifies ownership
    and incomplete status from SQLite, and seals an identifying-state snapshot.
    """
    if not isinstance(expires_in_minutes, int) or isinstance(expires_in_minutes, bool) or expires_in_minutes <= 0:
        raise InvalidAIRequestError("Action confirmation expiration window must be positive.")

    if task_id is None and client_id is None:
        raise InvalidAIRequestError("Either task_id or client_id is required to propose completing a task.")

    if check_permission:
        effective_permissions = ai_permission_service.resolve_effective_privacy_permissions(
            db,
            user_id,
            ephemeral_mode=bool(ephemeral_mode),
        )
        if effective_permissions.ephemeral_mode:
            raise PrivacyPolicyBlockedError(
                "Task completion by AI is blocked in ephemeral mode."
            )
        if not effective_permissions.allow_tasks_context:
            raise PrivacyPolicyBlockedError(
                "Task completion by AI requires Tasks context access in Privacy Settings."
            )
        if not effective_permissions.allow_tasks_write:
            raise PrivacyPolicyBlockedError(
                "Task completion by AI requires AI task write permission in Privacy Settings."
            )

    task_by_id: Optional[Task] = None
    task_by_client: Optional[Task] = None
    if task_id is not None:
        if isinstance(task_id, bool) or not isinstance(task_id, int) or task_id <= 0:
            raise InvalidAIRequestError("task_id must be a positive integer.")
        task_by_id = task_service.get_task_by_id(db, user_id, task_id)
    if client_id is not None:
        task_by_client = task_service.get_task_by_client_id(db, user_id, client_id)

    if task_by_id is not None and task_by_client is not None:
        if task_by_id.id != task_by_client.id:
            raise AIActionConflictError("task_id and client_id do not match the same Task.")
        task = task_by_id
    else:
        task = task_by_id or task_by_client
        if task is None:
            raise TaskNotFoundError("Task not found")

    validated = build_complete_task_snapshot(task)
    canonical_json = serialize_canonical_payload(validated.model_dump(mode="json"))
    payload_hash = compute_payload_hash(canonical_json)

    created_at = utc_now()
    expires_at = created_at + timedelta(minutes=expires_in_minutes)

    record = AIActionConfirmation(
        action_id=generate_server_action_id(),
        user_id=user_id,
        action_type=ACTION_TYPE_COMPLETE_TASK,
        status=ACTION_STATUS_PENDING,
        payload_json=canonical_json,
        payload_hash=payload_hash,
        created_at=created_at,
        expires_at=expires_at,
        confirmed_at=None,
        executed_entity_client_id=None,
    )
    db.add(record)
    if commit:
        db.commit()
        db.refresh(record)
    else:
        db.flush()
    return record


def get_owned_action_confirmation(
    db: Session,
    user_id: int,
    action_id: str,
) -> AIActionConfirmation:
    """
    Fetch an AI action confirmation strictly owned by `user_id`.

    Raises non-disclosing 404 AIActionNotFoundError when missing, malformed,
    or owned by another user.
    """
    if (
        not isinstance(action_id, str)
        or not action_id
        or len(action_id) > _MAX_ACTION_ID_LENGTH
        or any(ch.isspace() for ch in action_id)
    ):
        raise AIActionNotFoundError(_NOT_FOUND_MESSAGE)

    record = (
        db.query(AIActionConfirmation)
        .filter(
            AIActionConfirmation.action_id == action_id,
            AIActionConfirmation.user_id == user_id,
        )
        .first()
    )
    if record is None:
        raise AIActionNotFoundError(_NOT_FOUND_MESSAGE)
    return record


def _is_sqlite_lock_error(exc: OperationalError) -> bool:
    message = str(exc).lower()
    return "locked" in message or "busy" in message


def _mark_pending_expired_if_due(
    db: Session,
    *,
    record_id: int,
    user_id: int,
    now_utc: datetime,
) -> bool:
    """Atomically mark a due pending confirmation as expired. Returns True if marked."""
    updated = (
        db.query(AIActionConfirmation)
        .filter(
            AIActionConfirmation.id == record_id,
            AIActionConfirmation.user_id == user_id,
            AIActionConfirmation.status == ACTION_STATUS_PENDING,
            AIActionConfirmation.expires_at <= now_utc,
        )
        .update(
            {AIActionConfirmation.status: ACTION_STATUS_EXPIRED},
            synchronize_session=False,
        )
    )
    db.commit()
    return updated == 1


def _ensure_pending_and_unexpired(
    db: Session,
    record: AIActionConfirmation,
    *,
    user_id: int,
    action_id: str,
    now_utc: datetime,
    conflict_message: str,
) -> None:
    """Validate that `record` is currently pending and unexpired, marking due expirations."""
    if record.status == ACTION_STATUS_EXPIRED:
        raise AIActionExpiredError(_EXPIRED_MESSAGE)
    if record.status != ACTION_STATUS_PENDING:
        raise AIActionConflictError(conflict_message)

    if ensure_utc(record.expires_at) <= now_utc:
        marked = _mark_pending_expired_if_due(
            db,
            record_id=record.id,
            user_id=user_id,
            now_utc=now_utc,
        )
        if marked:
            raise AIActionExpiredError(_EXPIRED_MESSAGE)
        db.expire_all()
        refreshed = get_owned_action_confirmation(db, user_id, action_id)
        if refreshed.status == ACTION_STATUS_EXPIRED:
            raise AIActionExpiredError(_EXPIRED_MESSAGE)
        raise AIActionConflictError(conflict_message)


def _raise_for_conditional_update_miss(
    db: Session,
    *,
    user_id: int,
    action_id: str,
    now_utc: datetime,
    conflict_message: str,
) -> None:
    """Resolve why a conditional pending update matched zero rows (expired vs conflict)."""
    db.rollback()
    db.expire_all()
    raced = get_owned_action_confirmation(db, user_id, action_id)
    if raced.status == ACTION_STATUS_EXPIRED or (
        raced.status == ACTION_STATUS_PENDING and ensure_utc(raced.expires_at) <= now_utc
    ):
        if raced.status == ACTION_STATUS_PENDING:
            _mark_pending_expired_if_due(
                db,
                record_id=raced.id,
                user_id=user_id,
                now_utc=now_utc,
            )
        raise AIActionExpiredError(_EXPIRED_MESSAGE)
    raise AIActionConflictError(conflict_message)


def confirm_pending_action(
    db: Session,
    user_id: int,
    action_id: str,
    *,
    ephemeral_mode: bool = False,
    _after_claim_hook: Optional[Callable[[], None]] = None,
) -> ConfirmActionResult:
    """
    Confirm and atomically execute a pending AI confirmation owned by `user_id`.

    Supports `create_task` and `complete_task`. Enforces ownership, expiration,
    current DB privacy permissions (`allow_tasks_write`, plus `allow_tasks_context`
    for `complete_task`), payload SHA-256 + canonical schema integrity, and single-use
    atomic transition `pending -> executing -> executed` in one transaction.
    """
    for attempt in range(_SQLITE_LOCK_RETRY_ATTEMPTS):
        try:
            record = get_owned_action_confirmation(db, user_id, action_id)
            _ensure_pending_and_unexpired(
                db,
                record,
                user_id=user_id,
                action_id=action_id,
                now_utc=utc_now(),
                conflict_message="AI action confirmation can no longer be executed.",
            )

            effective_permissions = ai_permission_service.resolve_effective_privacy_permissions(
                db,
                user_id,
                ephemeral_mode=bool(ephemeral_mode),
            )
            if effective_permissions.ephemeral_mode:
                raise PrivacyPolicyBlockedError(
                    "AI action confirmation is blocked in ephemeral mode."
                )
            if record.action_type == ACTION_TYPE_COMPLETE_TASK:
                if not effective_permissions.allow_tasks_context:
                    raise PrivacyPolicyBlockedError(
                        "Task completion by AI requires Tasks context access in Privacy Settings."
                    )
                if not effective_permissions.allow_tasks_write:
                    raise PrivacyPolicyBlockedError(
                        "Task completion by AI requires AI task write permission in Privacy Settings."
                    )
            elif record.action_type == ACTION_TYPE_CREATE_CALENDAR_EVENT:
                if not effective_permissions.allow_calendar_write:
                    raise PrivacyPolicyBlockedError(
                        "Calendar event creation by AI requires 'allow_calendar_write' permission in Privacy Settings."
                    )
            elif record.action_type == ACTION_TYPE_UPDATE_CALENDAR_EVENT:
                if not effective_permissions.allow_calendar_context:
                    raise PrivacyPolicyBlockedError(
                        "Calendar event update by AI requires Calendar context access in Privacy Settings."
                    )
                if not effective_permissions.allow_calendar_write:
                    raise PrivacyPolicyBlockedError(
                        "Calendar event update by AI requires 'allow_calendar_write' permission in Privacy Settings."
                    )
            elif record.action_type == ACTION_TYPE_DELETE_CALENDAR_EVENT:
                if not effective_permissions.allow_calendar_context:
                    raise PrivacyPolicyBlockedError(
                        "Calendar event deletion by AI requires Calendar context access in Privacy Settings."
                    )
                if not effective_permissions.allow_calendar_write:
                    raise PrivacyPolicyBlockedError(
                        "Calendar event deletion by AI requires 'allow_calendar_write' permission in Privacy Settings."
                    )
            elif record.action_type == ACTION_TYPE_CREATE_TASK:
                if not effective_permissions.allow_tasks_write:
                    raise PrivacyPolicyBlockedError(
                        "Task creation by AI is disabled in Privacy Settings."
                    )
            elif record.action_type == ACTION_TYPE_UPDATE_TASK:
                if not effective_permissions.allow_tasks_context:
                    raise PrivacyPolicyBlockedError(
                        "Task update by AI requires Tasks context access in Privacy Settings."
                    )
                if not effective_permissions.allow_tasks_write:
                    raise PrivacyPolicyBlockedError(
                        "Task update by AI requires AI task write permission in Privacy Settings."
                    )
            elif record.action_type == ACTION_TYPE_DRAFT_MESSAGE:
                if not effective_permissions.allow_personal_context:
                    raise PrivacyPolicyBlockedError(
                        "Message drafting by AI requires Personal Context access in Privacy Settings."
                    )
            elif record.action_type in (
                ACTION_TYPE_CREATE_FINANCE_TRANSACTION,
                ACTION_TYPE_CREATE_FINANCE_BILL,
                ACTION_TYPE_CREATE_FINANCE_SUBSCRIPTION,
            ):
                if not effective_permissions.allow_finance_context:
                    raise PrivacyPolicyBlockedError(
                        "Finance operations by AI require Finance-Context Access in Privacy Settings."
                    )
            else:
                raise AIActionConflictError("Unsupported or tampered AI action type.")

            validated_payload = verify_confirmation_payload_integrity(record)

            claim_time = utc_now()
            claimed = (
                db.query(AIActionConfirmation)
                .filter(
                    AIActionConfirmation.id == record.id,
                    AIActionConfirmation.user_id == user_id,
                    AIActionConfirmation.action_type == record.action_type,
                    AIActionConfirmation.status == ACTION_STATUS_PENDING,
                    AIActionConfirmation.expires_at > claim_time,
                )
                .update(
                    {AIActionConfirmation.status: ACTION_STATUS_EXECUTING},
                    synchronize_session=False,
                )
            )
            if claimed != 1:
                _raise_for_conditional_update_miss(
                    db,
                    user_id=user_id,
                    action_id=action_id,
                    now_utc=claim_time,
                    conflict_message="AI action confirmation has already been processed.",
                )

            confirmed_at = utc_now()
            db_task: Optional[Task] = None
            db_event: Optional[CalendarEvent] = None
            approved_draft: Optional[Dict[str, Any]] = None
            finance_record: Optional[Dict[str, Any]] = None
            executed_client_id: str
            if record.action_type == ACTION_TYPE_CREATE_TASK:
                assert isinstance(validated_payload, PendingCreateTaskInput)
                client_id = derive_confirmed_task_client_id(record.action_id)
                task_in = build_task_create_from_pending(validated_payload, client_id=client_id)
                db_task = task_service.upsert_task(db, user_id, task_in, commit=False)
                executed_client_id = db_task.client_id
            elif record.action_type == ACTION_TYPE_UPDATE_TASK:
                assert isinstance(validated_payload, PendingUpdateTaskInput)
                target_task = (
                    db.query(Task)
                    .filter(
                        Task.id == validated_payload.task_id,
                        Task.user_id == user_id,
                    )
                    .first()
                )
                if target_task is None or target_task.client_id != validated_payload.client_id:
                    raise AIActionConflictError(
                        "Task can no longer be updated because it was deleted or modified."
                    )
                after = validated_payload.after
                changed = set(validated_payload.changed_fields)
                if "title" in changed and after.get("title"):
                    target_task.title = str(after["title"])
                if "description" in changed:
                    target_task.description = after.get("description")
                if "priority" in changed and after.get("priority"):
                    target_task.priority = str(after["priority"])
                if "due_date" in changed:
                    raw_due = after.get("due_date")
                    target_task.due_date = (
                        _parse_snapshot_due_date_for_match(str(raw_due))
                        if raw_due is not None
                        else None
                    )
                if "time_slot" in changed:
                    target_task.time_slot = after.get("time_slot")
                if "schedule_bucket" in changed and after.get("schedule_bucket"):
                    target_task.schedule_bucket = str(after["schedule_bucket"])
                target_task.updated_at = datetime.now()
                db.flush()
                db_task = target_task
                executed_client_id = target_task.client_id
            elif record.action_type == ACTION_TYPE_DRAFT_MESSAGE:
                assert isinstance(validated_payload, PendingDraftMessageInput)
                approved_draft = validated_payload.model_dump(mode="json")
                executed_client_id = f"draft-{record.action_id}"
            elif record.action_type == ACTION_TYPE_CREATE_FINANCE_TRANSACTION:
                from app.models.finance import FinanceTransaction

                assert isinstance(validated_payload, PendingCreateFinanceTransactionInput)
                cid = f"finai-{record.action_id}"
                amount_cents = int(round(validated_payload.amount * 100))
                tx = FinanceTransaction(
                    user_id=user_id,
                    client_id=cid,
                    title=validated_payload.title,
                    merchant=validated_payload.merchant,
                    amount_cents=amount_cents,
                    currency=validated_payload.currency,
                    category=validated_payload.category,
                    transaction_type=validated_payload.transaction_type,
                    date=validated_payload.date,
                    month_key=datetime.now().strftime("%Y-%m"),
                    is_today=True,
                )
                db.add(tx)
                db.flush()
                executed_client_id = cid
                finance_record = {
                    "kind": "transaction",
                    "id": tx.id,
                    "client_id": cid,
                    "title": tx.title,
                    "amount": validated_payload.amount,
                    "currency": tx.currency,
                    "category": tx.category,
                    "transaction_type": tx.transaction_type,
                }
            elif record.action_type == ACTION_TYPE_CREATE_FINANCE_BILL:
                from app.models.finance import FinanceBill

                assert isinstance(validated_payload, PendingCreateFinanceBillInput)
                cid = f"billai-{record.action_id}"
                amount_cents = int(round(validated_payload.amount * 100))
                bill = FinanceBill(
                    user_id=user_id,
                    client_id=cid,
                    merchant=validated_payload.merchant,
                    amount_cents=amount_cents,
                    currency=validated_payload.currency,
                    due_date=validated_payload.due_date,
                    category=validated_payload.category,
                    is_auto_pay=validated_payload.is_auto_pay,
                    is_paid=False,
                )
                db.add(bill)
                db.flush()
                executed_client_id = cid
                finance_record = {
                    "kind": "bill",
                    "id": bill.id,
                    "client_id": cid,
                    "merchant": bill.merchant,
                    "amount": validated_payload.amount,
                    "currency": bill.currency,
                    "due_date": bill.due_date,
                }
            elif record.action_type == ACTION_TYPE_CREATE_FINANCE_SUBSCRIPTION:
                from app.models.finance import FinanceSubscription

                assert isinstance(validated_payload, PendingCreateFinanceSubscriptionInput)
                cid = f"subai-{record.action_id}"
                cost_cents = int(round(validated_payload.monthly_cost * 100))
                sub = FinanceSubscription(
                    user_id=user_id,
                    client_id=cid,
                    name=validated_payload.name,
                    price_label=f"{validated_payload.currency} {validated_payload.monthly_cost:.2f}/mo",
                    monthly_cost_cents=cost_cents,
                    currency=validated_payload.currency,
                    cycle_interval=validated_payload.cycle_interval,
                    is_active=True,
                )
                db.add(sub)
                db.flush()
                executed_client_id = cid
                finance_record = {
                    "kind": "subscription",
                    "id": sub.id,
                    "client_id": cid,
                    "name": sub.name,
                    "monthly_cost": validated_payload.monthly_cost,
                    "currency": sub.currency,
                    "cycle_interval": sub.cycle_interval,
                }
            elif record.action_type == ACTION_TYPE_COMPLETE_TASK:
                assert isinstance(validated_payload, PendingCompleteTaskInput)
                expected_updated_dt = datetime.fromisoformat(validated_payload.expected_updated_at)
                expected_due_dt = _parse_snapshot_due_date_for_match(validated_payload.due_date)
                due_condition = (
                    Task.due_date.is_(None)
                    if expected_due_dt is None
                    else (Task.due_date == expected_due_dt)
                )
                completed_at_db = confirmed_at.replace(tzinfo=None)
                task_updated_at_db = datetime.now()
                completed_rows = (
                    db.query(Task)
                    .filter(
                        Task.id == validated_payload.task_id,
                        Task.user_id == user_id,
                        Task.client_id == validated_payload.client_id,
                        Task.is_completed.is_(False),
                        Task.title == validated_payload.title,
                        func.lower(Task.priority) == validated_payload.priority,
                        func.lower(Task.schedule_bucket) == validated_payload.schedule_bucket,
                        Task.updated_at == expected_updated_dt,
                        due_condition,
                    )
                    .update(
                        {
                            Task.is_completed: True,
                            Task.completed_at: completed_at_db,
                            Task.updated_at: task_updated_at_db,
                        },
                        synchronize_session=False,
                    )
                )
                if completed_rows != 1:
                    raise AIActionConflictError(
                        "Task can no longer be completed because it was already completed, modified, or deleted."
                    )
                db.expire_all()
                db_task = task_service.get_task_by_id(db, user_id, validated_payload.task_id)
                executed_client_id = db_task.client_id
            elif record.action_type == ACTION_TYPE_CREATE_CALENDAR_EVENT:
                assert isinstance(validated_payload, PendingCreateCalendarEventInput)
                client_id = derive_confirmed_calendar_event_client_id(record.action_id)
                event_in = build_calendar_event_create_from_pending(
                    validated_payload,
                    client_id=client_id,
                )
                db_event = calendar_service.upsert_calendar_event(
                    db,
                    user_id,
                    event_in,
                    commit=False,
                )
                executed_client_id = db_event.client_id
            elif record.action_type == ACTION_TYPE_UPDATE_CALENDAR_EVENT:
                assert isinstance(validated_payload, PendingUpdateCalendarEventInput)
                expected_updated_dt = datetime.fromisoformat(validated_payload.expected_updated_at)
                current_event = (
                    db.query(CalendarEvent)
                    .filter(
                        CalendarEvent.id == validated_payload.event_id,
                        CalendarEvent.user_id == user_id,
                    )
                    .first()
                )
                if current_event is None or current_event.client_id != validated_payload.client_id:
                    raise AIActionConflictError(
                        "Calendar event can no longer be updated because it was modified or deleted."
                    )
                current_ts = current_event.updated_at or current_event.created_at
                if current_ts is None or current_ts.replace(tzinfo=None) != expected_updated_dt:
                    raise AIActionConflictError(
                        "Calendar event can no longer be updated because it was modified since this proposal was created."
                    )
                try:
                    current_snapshot = build_calendar_event_snapshot_state(current_event)
                except InvalidAIRequestError as exc:
                    raise AIActionConflictError(
                        "Calendar event can no longer be updated because its state changed since this proposal was created."
                    ) from exc
                if current_snapshot != validated_payload.before:
                    raise AIActionConflictError(
                        "Calendar event can no longer be updated because its state changed since this proposal was created."
                    )

                changed = set(validated_payload.changed_fields)
                before = validated_payload.before
                after = validated_payload.after
                event_updated_at_db = datetime.now()
                update_values: Dict[Any, Any] = {
                    CalendarEvent.updated_at: event_updated_at_db,
                }
                if "title" in changed:
                    update_values[CalendarEvent.title] = after.title
                    if current_event.calendar_title is None or current_event.calendar_title == before.title:
                        update_values[CalendarEvent.calendar_title] = after.title
                if "date" in changed:
                    update_values[CalendarEvent.date] = after.date
                if "start_time" in changed:
                    update_values[CalendarEvent.start_time] = after.start_time
                    update_values[CalendarEvent.display_start_time] = after.start_time.rsplit(" ", 1)[0]
                if "end_time" in changed:
                    update_values[CalendarEvent.end_time] = after.end_time
                    update_values[CalendarEvent.display_end_time] = after.end_time
                if "start_time" in changed or "end_time" in changed:
                    update_values[CalendarEvent.duration_minutes] = after.duration_minutes
                if "category" in changed:
                    update_values[CalendarEvent.category] = after.category
                    update_values[CalendarEvent.tag_label] = _CALENDAR_CATEGORY_TAG_LABELS.get(
                        after.category, "Work"
                    )
                if "description" in changed:
                    update_values[CalendarEvent.description] = after.description
                if "location" in changed:
                    update_values[CalendarEvent.location] = after.location
                    update_values[CalendarEvent.footer_left_label] = after.location
                if "location" in changed or "category" in changed:
                    update_values[CalendarEvent.room_label] = (
                        after.location
                        if (after.category == "product" and after.location)
                        else (
                            None
                            if after.category != "product" or "location" in changed
                            else current_event.room_label
                        )
                    )
                if "has_video_call" in changed:
                    update_values[CalendarEvent.has_video_call] = after.has_video_call
                    update_values[CalendarEvent.video_provider] = (
                        "Zoom" if after.has_video_call else None
                    )
                if "is_deep_work" in changed:
                    update_values[CalendarEvent.is_deep_work] = after.is_deep_work
                if "focus_mode_on" in changed:
                    update_values[CalendarEvent.focus_mode_on] = after.focus_mode_on
                    update_values[CalendarEvent.footer_right_label] = (
                        "Focus Mode On" if after.focus_mode_on else None
                    )

                updated_condition = (
                    (CalendarEvent.updated_at == expected_updated_dt)
                    if current_event.updated_at is not None
                    else (
                        CalendarEvent.updated_at.is_(None)
                        & (CalendarEvent.created_at == expected_updated_dt)
                    )
                )
                duration_condition = (
                    CalendarEvent.duration_minutes.is_(None)
                    if current_event.duration_minutes is None
                    else (CalendarEvent.duration_minutes == current_event.duration_minutes)
                )
                description_condition = (
                    CalendarEvent.description.is_(None)
                    if current_event.description is None
                    else (CalendarEvent.description == current_event.description)
                )
                location_condition = (
                    CalendarEvent.location.is_(None)
                    if current_event.location is None
                    else (CalendarEvent.location == current_event.location)
                )
                video_call_condition = (
                    CalendarEvent.has_video_call.is_(None)
                    if current_event.has_video_call is None
                    else CalendarEvent.has_video_call.is_(bool(current_event.has_video_call))
                )
                deep_work_condition = (
                    CalendarEvent.is_deep_work.is_(None)
                    if current_event.is_deep_work is None
                    else CalendarEvent.is_deep_work.is_(bool(current_event.is_deep_work))
                )
                focus_mode_condition = (
                    CalendarEvent.focus_mode_on.is_(None)
                    if current_event.focus_mode_on is None
                    else CalendarEvent.focus_mode_on.is_(bool(current_event.focus_mode_on))
                )

                updated_rows = (
                    db.query(CalendarEvent)
                    .filter(
                        CalendarEvent.id == validated_payload.event_id,
                        CalendarEvent.user_id == user_id,
                        CalendarEvent.client_id == validated_payload.client_id,
                        updated_condition,
                        CalendarEvent.title == current_event.title,
                        CalendarEvent.date == current_event.date,
                        CalendarEvent.start_time == current_event.start_time,
                        CalendarEvent.end_time == current_event.end_time,
                        duration_condition,
                        CalendarEvent.category == current_event.category,
                        description_condition,
                        location_condition,
                        video_call_condition,
                        deep_work_condition,
                        focus_mode_condition,
                    )
                    .update(update_values, synchronize_session=False)
                )
                if updated_rows != 1:
                    raise AIActionConflictError(
                        "Calendar event can no longer be updated because it was modified or deleted."
                    )
                db.expire_all()
                db_event = calendar_service.get_calendar_event_by_id(
                    db,
                    user_id,
                    validated_payload.event_id,
                )
                executed_client_id = db_event.client_id
            elif record.action_type == ACTION_TYPE_DELETE_CALENDAR_EVENT:
                assert isinstance(validated_payload, PendingDeleteCalendarEventInput)
                expected_updated_dt = datetime.fromisoformat(validated_payload.expected_updated_at)
                current_event = (
                    db.query(CalendarEvent)
                    .filter(
                        CalendarEvent.id == validated_payload.event_id,
                        CalendarEvent.user_id == user_id,
                    )
                    .first()
                )
                if current_event is None or current_event.client_id != validated_payload.client_id:
                    raise AIActionConflictError(
                        "Calendar event can no longer be deleted because it was already deleted or modified."
                    )
                current_ts = current_event.updated_at or current_event.created_at
                if current_ts is None or current_ts.replace(tzinfo=None) != expected_updated_dt:
                    raise AIActionConflictError(
                        "Calendar event can no longer be deleted because it was modified since this proposal was created."
                    )
                snap = validated_payload.event
                if (
                    current_event.duration_minutes is not None
                    and current_event.duration_minutes != snap.duration_minutes
                ):
                    raise AIActionConflictError(
                        "Calendar event can no longer be deleted because its state changed since this proposal was created."
                    )
                try:
                    current_snapshot = build_calendar_event_snapshot_state(current_event)
                except InvalidAIRequestError as exc:
                    raise AIActionConflictError(
                        "Calendar event can no longer be deleted because its state changed since this proposal was created."
                    ) from exc
                if current_snapshot != snap:
                    raise AIActionConflictError(
                        "Calendar event can no longer be deleted because its state changed since this proposal was created."
                    )

                updated_condition = (
                    (CalendarEvent.updated_at == expected_updated_dt)
                    if current_event.updated_at is not None
                    else (
                        CalendarEvent.updated_at.is_(None)
                        & (CalendarEvent.created_at == expected_updated_dt)
                    )
                )
                created_condition = (
                    CalendarEvent.created_at.is_(None)
                    if current_event.created_at is None
                    else (CalendarEvent.created_at == current_event.created_at)
                )
                duration_condition = (
                    CalendarEvent.duration_minutes.is_(None)
                    if current_event.duration_minutes is None
                    else (CalendarEvent.duration_minutes == current_event.duration_minutes)
                )
                description_condition = (
                    CalendarEvent.description.is_(None)
                    if current_event.description is None
                    else (CalendarEvent.description == current_event.description)
                )
                location_condition = (
                    CalendarEvent.location.is_(None)
                    if current_event.location is None
                    else (CalendarEvent.location == current_event.location)
                )
                video_call_condition = (
                    CalendarEvent.has_video_call.is_(None)
                    if current_event.has_video_call is None
                    else CalendarEvent.has_video_call.is_(bool(current_event.has_video_call))
                )
                deep_work_condition = (
                    CalendarEvent.is_deep_work.is_(None)
                    if current_event.is_deep_work is None
                    else CalendarEvent.is_deep_work.is_(bool(current_event.is_deep_work))
                )
                focus_mode_condition = (
                    CalendarEvent.focus_mode_on.is_(None)
                    if current_event.focus_mode_on is None
                    else CalendarEvent.focus_mode_on.is_(bool(current_event.focus_mode_on))
                )

                deleted_rows = (
                    db.query(CalendarEvent)
                    .filter(
                        CalendarEvent.id == validated_payload.event_id,
                        CalendarEvent.user_id == user_id,
                        CalendarEvent.client_id == validated_payload.client_id,
                        updated_condition,
                        created_condition,
                        CalendarEvent.title == current_event.title,
                        CalendarEvent.date == current_event.date,
                        CalendarEvent.start_time == current_event.start_time,
                        CalendarEvent.end_time == current_event.end_time,
                        duration_condition,
                        CalendarEvent.category == current_event.category,
                        description_condition,
                        location_condition,
                        video_call_condition,
                        deep_work_condition,
                        focus_mode_condition,
                    )
                    .delete(synchronize_session=False)
                )
                if deleted_rows != 1:
                    raise AIActionConflictError(
                        "Calendar event can no longer be deleted because it was modified or deleted."
                    )
                db.expire_all()
                db_event = None
                executed_client_id = validated_payload.client_id
            else:
                raise AIActionConflictError("Unsupported or tampered AI action type.")

            if _after_claim_hook is not None:
                _after_claim_hook()

            db.flush()

            completed = (
                db.query(AIActionConfirmation)
                .filter(
                    AIActionConfirmation.id == record.id,
                    AIActionConfirmation.user_id == user_id,
                    AIActionConfirmation.status == ACTION_STATUS_EXECUTING,
                )
                .update(
                    {
                        AIActionConfirmation.status: ACTION_STATUS_EXECUTED,
                        AIActionConfirmation.confirmed_at: confirmed_at,
                        AIActionConfirmation.executed_entity_client_id: executed_client_id,
                    },
                    synchronize_session=False,
                )
            )
            if completed != 1:
                raise AIActionConflictError(
                    "AI action confirmation state changed during execution."
                )

            db.commit()
            if db_task is not None:
                db.refresh(db_task)
            if db_event is not None:
                db.refresh(db_event)
            db.expire(record)
            refreshed_record = get_owned_action_confirmation(db, user_id, action_id)
            return ConfirmActionResult(
                confirmation=refreshed_record,
                confirmed_at=confirmed_at,
                task=db_task,
                calendar_event=db_event,
                approved_draft=approved_draft,
                finance_record=finance_record,
            )
        except OperationalError as exc:
            db.rollback()
            db.expire_all()
            if _is_sqlite_lock_error(exc) and attempt + 1 < _SQLITE_LOCK_RETRY_ATTEMPTS:
                time.sleep(0.01 * (attempt + 1))
                continue
            raise
        except AIError:
            db.rollback()
            raise
        except Exception:
            db.rollback()
            raise

    raise AIActionConflictError(
        "AI action confirmation could not be claimed due to concurrent updates."
    )


def cancel_pending_action(
    db: Session,
    user_id: int,
    action_id: str,
) -> AIActionConfirmation:
    """
    Cancel a pending AI action confirmation owned by `user_id` without mutating domain data.
    """
    for attempt in range(_SQLITE_LOCK_RETRY_ATTEMPTS):
        try:
            record = get_owned_action_confirmation(db, user_id, action_id)
            now_utc = utc_now()
            _ensure_pending_and_unexpired(
                db,
                record,
                user_id=user_id,
                action_id=action_id,
                now_utc=now_utc,
                conflict_message="AI action confirmation can no longer be cancelled.",
            )

            cancelled = (
                db.query(AIActionConfirmation)
                .filter(
                    AIActionConfirmation.id == record.id,
                    AIActionConfirmation.user_id == user_id,
                    AIActionConfirmation.status == ACTION_STATUS_PENDING,
                    AIActionConfirmation.expires_at > now_utc,
                )
                .update(
                    {AIActionConfirmation.status: ACTION_STATUS_CANCELLED},
                    synchronize_session=False,
                )
            )
            if cancelled != 1:
                _raise_for_conditional_update_miss(
                    db,
                    user_id=user_id,
                    action_id=action_id,
                    now_utc=now_utc,
                    conflict_message="AI action confirmation has already been processed.",
                )

            db.commit()
            db.expire(record)
            return get_owned_action_confirmation(db, user_id, action_id)
        except OperationalError as exc:
            db.rollback()
            db.expire_all()
            if _is_sqlite_lock_error(exc) and attempt + 1 < _SQLITE_LOCK_RETRY_ATTEMPTS:
                time.sleep(0.01 * (attempt + 1))
                continue
            raise
        except AIError:
            db.rollback()
            raise
        except Exception:
            db.rollback()
            raise

    raise AIActionConflictError(
        "AI action confirmation could not be cancelled due to concurrent updates."
    )


def create_pending_update_task_confirmation(
    db: Session,
    user_id: int,
    payload: PendingUpdateTaskInput,
    *,
    expires_in_minutes: int = DEFAULT_ACTION_EXPIRY_MINUTES,
    check_permission: bool = True,
    ephemeral_mode: bool = False,
    commit: bool = True,
) -> AIActionConfirmation:
    """Persist a server-owned pending AI action confirmation for 'update_task'."""
    if check_permission:
        effective_permissions = ai_permission_service.resolve_effective_privacy_permissions(
            db,
            user_id,
            ephemeral_mode=bool(ephemeral_mode),
        )
        if effective_permissions.ephemeral_mode:
            raise PrivacyPolicyBlockedError("Task updates by AI are blocked in ephemeral mode.")
        if not effective_permissions.allow_tasks_context or not effective_permissions.allow_tasks_write:
            raise PrivacyPolicyBlockedError(
                "Task updates by AI require Tasks context and write permissions in Privacy Settings."
            )

    validated = PendingUpdateTaskInput.model_validate(payload.model_dump(mode="python"))
    canonical_json = serialize_canonical_payload(validated.model_dump(mode="json"))
    payload_hash = compute_payload_hash(canonical_json)
    created_at = utc_now()
    expires_at = created_at + timedelta(minutes=expires_in_minutes)

    record = AIActionConfirmation(
        action_id=generate_server_action_id(),
        user_id=user_id,
        action_type=ACTION_TYPE_UPDATE_TASK,
        status=ACTION_STATUS_PENDING,
        payload_json=canonical_json,
        payload_hash=payload_hash,
        created_at=created_at,
        expires_at=expires_at,
        confirmed_at=None,
        executed_entity_client_id=None,
    )
    db.add(record)
    if commit:
        db.commit()
        db.refresh(record)
    else:
        db.flush()
    return record


def create_pending_draft_message_confirmation(
    db: Session,
    user_id: int,
    payload: PendingDraftMessageInput,
    *,
    expires_in_minutes: int = DEFAULT_ACTION_EXPIRY_MINUTES,
    runtime_permissions: Optional[Any] = None,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    ephemeral_mode: bool = False,
    commit: bool = True,
) -> AIActionConfirmation:
    """Persist a server-owned pending AI action confirmation for 'draft_message'."""
    effective_permissions = ai_permission_service.resolve_effective_privacy_permissions(
        db,
        user_id,
        runtime_restrictions=runtime_restrictions,
        ephemeral_mode=bool(ephemeral_mode),
    )
    if runtime_permissions is not None:
        allow_personal = bool(
            effective_permissions.allow_personal_context
            and getattr(runtime_permissions, "allow_personal_context", True)
        )
        is_ephemeral = bool(
            effective_permissions.ephemeral_mode
            or getattr(runtime_permissions, "ephemeral_mode", False)
        )
    else:
        allow_personal = bool(effective_permissions.allow_personal_context)
        is_ephemeral = bool(effective_permissions.ephemeral_mode)
    if ephemeral_mode or is_ephemeral:
        raise PrivacyPolicyBlockedError("Message draft proposals are blocked in ephemeral mode.")
    if not allow_personal:
        raise PrivacyPolicyBlockedError(
            "Message drafting by AI requires Personal Context access in Privacy Settings."
        )

    validated = PendingDraftMessageInput.model_validate(payload.model_dump(mode="python"))
    canonical_json = serialize_canonical_payload(validated.model_dump(mode="json"))
    payload_hash = compute_payload_hash(canonical_json)
    created_at = utc_now()
    expires_at = created_at + timedelta(minutes=expires_in_minutes)

    record = AIActionConfirmation(
        action_id=generate_server_action_id(),
        user_id=user_id,
        action_type=ACTION_TYPE_DRAFT_MESSAGE,
        status=ACTION_STATUS_PENDING,
        payload_json=canonical_json,
        payload_hash=payload_hash,
        created_at=created_at,
        expires_at=expires_at,
        confirmed_at=None,
        executed_entity_client_id=None,
    )
    db.add(record)
    if commit:
        db.commit()
        db.refresh(record)
    else:
        db.flush()
    return record


def update_pending_action_payload(
    db: Session,
    user_id: int,
    action_id: str,
    updates: Dict[str, Any],
) -> Tuple[AIActionConfirmation, Dict[str, Any]]:
    """
    Update editable fields of a still-pending AI action in place (PATCH).
    Enforces ownership, pending+unexpired status, strict schema re-validation,
    and SHA-256 payload hash recomputation without creating duplicate actions.
    """
    if not isinstance(updates, dict) or not updates:
        raise InvalidAIRequestError("At least one field update is required.")

    record = get_owned_action_confirmation(db, user_id, action_id)
    now_utc = utc_now()
    _ensure_pending_and_unexpired(
        db,
        record,
        user_id=user_id,
        action_id=action_id,
        now_utc=now_utc,
        conflict_message="AI action confirmation can no longer be edited.",
    )

    validated = verify_confirmation_payload_integrity(record)
    current_dict = validated.model_dump(mode="json")

    if record.action_type == ACTION_TYPE_CREATE_TASK:
        allowed_fields = {
            "title",
            "description",
            "priority",
            "due_date",
            "time_slot",
            "schedule_bucket",
            "category",
            "domain",
            "ritual_time",
        }
        merged = dict(current_dict)
        for key, val in updates.items():
            if key in allowed_fields:
                merged[key] = val
        effective_tz = get_effective_user_timezone(db, user_id)
        revalidated = normalize_create_task_payload(merged, effective_timezone=effective_tz)
    elif record.action_type == ACTION_TYPE_UPDATE_TASK:
        allowed_fields = {"title", "description", "priority", "due_date", "time_slot", "schedule_bucket"}
        after_dict = dict(current_dict.get("after") or {})
        changed = set(current_dict.get("changed_fields") or [])
        for key, val in updates.items():
            if key in allowed_fields:
                after_dict[key] = val
                changed.add(key)
        merged = dict(current_dict)
        merged["after"] = after_dict
        merged["changed_fields"] = sorted(changed)
        if "title" in after_dict and after_dict["title"]:
            merged["title"] = str(after_dict["title"])
        revalidated = PendingUpdateTaskInput.model_validate(merged)
    elif record.action_type == ACTION_TYPE_CREATE_CALENDAR_EVENT:
        allowed_fields = {"title", "date", "start_time", "end_time", "category", "description", "location"}
        merged = dict(current_dict)
        for key, val in updates.items():
            if key in allowed_fields:
                merged[key] = val
        if "start_time" in updates or "end_time" in updates:
            start_m, norm_start = parse_and_normalize_calendar_clock_time(
                merged["start_time"], field_name="start_time"
            )
            end_m, norm_end = parse_and_normalize_calendar_clock_time(
                merged["end_time"], field_name="end_time"
            )
            if end_m <= start_m:
                raise InvalidAIRequestError("end_time must be after start_time.")
            merged["start_time"] = norm_start
            merged["end_time"] = norm_end
            merged["duration_minutes"] = end_m - start_m
        revalidated = normalize_create_calendar_event_payload(merged)
    elif record.action_type == ACTION_TYPE_UPDATE_CALENDAR_EVENT:
        allowed_fields = {"title", "date", "start_time", "end_time", "category", "description", "location"}
        after_dict = dict(current_dict.get("after") or {})
        changed = set(current_dict.get("changed_fields") or [])
        for key, val in updates.items():
            if key in allowed_fields:
                after_dict[key] = val
                changed.add(key)
        if "start_time" in updates or "end_time" in updates:
            start_m, norm_start = parse_and_normalize_calendar_clock_time(
                after_dict["start_time"], field_name="start_time"
            )
            end_m, norm_end = parse_and_normalize_calendar_clock_time(
                after_dict["end_time"], field_name="end_time"
            )
            if end_m <= start_m:
                raise InvalidAIRequestError("end_time must be after start_time.")
            after_dict["start_time"] = norm_start
            after_dict["end_time"] = norm_end
            after_dict["duration_minutes"] = end_m - start_m
            changed.update({"start_time", "end_time"})
        merged = dict(current_dict)
        merged["after"] = after_dict
        merged["changed_fields"] = sorted(changed)
        revalidated = normalize_update_calendar_event_payload(merged)
    elif record.action_type == ACTION_TYPE_DRAFT_MESSAGE:
        allowed_fields = {"recipient", "channel", "subject", "body"}
        merged = dict(current_dict)
        for key, val in updates.items():
            if key in allowed_fields:
                merged[key] = val
        revalidated = PendingDraftMessageInput.model_validate(merged)
    elif record.action_type == ACTION_TYPE_CREATE_FINANCE_TRANSACTION:
        allowed_fields = {"title", "amount", "transaction_type", "category", "currency", "merchant", "date"}
        merged = dict(current_dict)
        for key, val in updates.items():
            if key in allowed_fields:
                merged[key] = val
        revalidated = PendingCreateFinanceTransactionInput.model_validate(merged)
    elif record.action_type == ACTION_TYPE_CREATE_FINANCE_BILL:
        allowed_fields = {"merchant", "amount", "currency", "due_date", "category", "is_auto_pay"}
        merged = dict(current_dict)
        for key, val in updates.items():
            if key in allowed_fields:
                merged[key] = val
        revalidated = PendingCreateFinanceBillInput.model_validate(merged)
    elif record.action_type == ACTION_TYPE_CREATE_FINANCE_SUBSCRIPTION:
        allowed_fields = {"name", "monthly_cost", "currency", "cycle_interval"}
        merged = dict(current_dict)
        for key, val in updates.items():
            if key in allowed_fields:
                merged[key] = val
        revalidated = PendingCreateFinanceSubscriptionInput.model_validate(merged)
    else:
        raise InvalidAIRequestError(f"Pending action type '{record.action_type}' does not support inline editing.")

    new_payload_dict = revalidated.model_dump(mode="json")
    new_canonical_json = serialize_canonical_payload(new_payload_dict)
    new_hash = compute_payload_hash(new_canonical_json)

    updated_rows = (
        db.query(AIActionConfirmation)
        .filter(
            AIActionConfirmation.id == record.id,
            AIActionConfirmation.user_id == user_id,
            AIActionConfirmation.status == ACTION_STATUS_PENDING,
            AIActionConfirmation.expires_at > now_utc,
        )
        .update(
            {
                AIActionConfirmation.payload_json: new_canonical_json,
                AIActionConfirmation.payload_hash: new_hash,
            },
            synchronize_session=False,
        )
    )
    if updated_rows != 1:
        raise AIActionConflictError("AI action confirmation can no longer be edited.")
    db.commit()
    db.expire(record)
    refreshed = get_owned_action_confirmation(db, user_id, action_id)
    return refreshed, new_payload_dict


def create_pending_finance_confirmation(
    db: Session,
    user_id: int,
    action_type: str,
    payload: Union[
        PendingCreateFinanceTransactionInput,
        PendingCreateFinanceBillInput,
        PendingCreateFinanceSubscriptionInput,
    ],
    *,
    expires_in_minutes: int = DEFAULT_ACTION_EXPIRY_MINUTES,
    check_permission: bool = True,
    ephemeral_mode: bool = False,
    commit: bool = True,
) -> AIActionConfirmation:
    """Persist a pending finance transaction, bill, or subscription proposal strictly gated by allow_finance_context."""
    if check_permission:
        effective_permissions = ai_permission_service.resolve_effective_privacy_permissions(
            db,
            user_id,
            ephemeral_mode=bool(ephemeral_mode),
        )
        if effective_permissions.ephemeral_mode:
            raise PrivacyPolicyBlockedError("Finance proposals are blocked in ephemeral mode.")
        if not effective_permissions.allow_finance_context:
            raise PrivacyPolicyBlockedError(
                "Finance proposals by AI require Finance-Context Access in Privacy Settings."
            )

    canonical_json = serialize_canonical_payload(payload.model_dump(mode="json"))
    payload_hash = compute_payload_hash(canonical_json)
    created_at = utc_now()
    expires_at = created_at + timedelta(minutes=expires_in_minutes)

    record = AIActionConfirmation(
        action_id=generate_server_action_id(),
        user_id=user_id,
        action_type=action_type,
        status=ACTION_STATUS_PENDING,
        payload_json=canonical_json,
        payload_hash=payload_hash,
        created_at=created_at,
        expires_at=expires_at,
        confirmed_at=None,
        executed_entity_client_id=None,
    )
    db.add(record)
    if commit:
        db.commit()
        db.refresh(record)
    else:
        db.flush()
    return record


