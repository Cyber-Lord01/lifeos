"""Approved domain tool handlers backed strictly by authenticated LifeOS services."""

from datetime import datetime, timezone
import json
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.ai.errors import InvalidAIRequestError, PrivacyPolicyBlockedError
from app.ai.tools.schemas import (
    GetCalendarEventArgs,
    GetFinanceSummaryArgs,
    GetTaskArgs,
    ListCalendarEventsArgs,
    ListTasksArgs,
    MAX_TOOL_OUTPUT_BYTES,
    PrepareTaskComposerArgs,
    ProposeCompleteTaskArgs,
    ProposeCreateBillArgs,
    ProposeCreateCalendarEventArgs,
    ProposeCreateSubscriptionArgs,
    ProposeCreateTaskArgs,
    ProposeCreateTransactionArgs,
    ProposeDeleteCalendarEventArgs,
    ProposeDraftMessageArgs,
    ProposeUpdateCalendarEventArgs,
    ProposeUpdateTaskArgs,
)
from app.ai.types import AITaskComposerDraft, RuntimePrivacyRestrictions, UserPrivacyPermissions
from app.schemas.ai_task import (
    MAX_TASK_COMPOSER_PAYLOAD_BYTES,
    generate_server_draft_id,
    resolve_default_task_schedule_bucket,
)
from app.models.calendar_event import CalendarEvent
from app.models.task import Task
from app.schemas.ai_calendar import (
    CalendarEventSnapshotState,
    EDITABLE_CALENDAR_UPDATE_FIELDS,
    MAX_CALENDAR_CONFLICT_ITEMS,
    MAX_CALENDAR_TITLE_LENGTH,
    format_canonical_clock_time,
    parse_and_normalize_calendar_clock_time,
    parse_calendar_event_clock_minutes,
)
from app.services import calendar_service, task_service
from app.services.time_utils import resolve_timezone, to_local_naive_datetime
from app.services.user_preference_service import resolve_user_date_range

_CONTENT_TRUST_MARKER = "untrusted_user_records"
_MAX_DETAIL_CHECKLIST_ITEMS = 25
_MAX_DETAIL_ATTENDEES = 15


def _json_byte_size(payload: Dict[str, Any]) -> int:
    return len(
        json.dumps(
            payload,
            separators=(",", ":"),
            sort_keys=True,
            allow_nan=False,
        ).encode("utf-8")
    )


def _bound_text(
    value: Optional[str],
    max_chars: int,
) -> tuple[Optional[str], bool]:
    if value is None:
        return None, False
    cleaned = value.strip()
    if not cleaned:
        return None, False
    if len(cleaned) <= max_chars:
        return cleaned, False
    if max_chars <= 3:
        return cleaned[:max_chars], True
    return cleaned[: max_chars - 3].rstrip() + "...", True


def serialize_minimized_task(
    task: Task,
    *,
    include_details: bool = False,
) -> Dict[str, Any]:
    """Serialize an owned `Task` ORM model into a minimized AI-safe dictionary."""
    title_val, _ = _bound_text(task.title, 160)
    desc_limit = 500 if include_details else 240
    desc_val, desc_truncated = _bound_text(task.description, desc_limit)
    checklist_all = task_service.serialize_checklist(task.checklist)

    item: Dict[str, Any] = {
        "id": task.id,
        "client_id": task.client_id,
        "title": title_val or "",
        "priority": task.priority,
        "status": "completed" if task.is_completed else "pending",
        "is_completed": bool(task.is_completed),
        "due_date": task.due_date.isoformat(timespec="seconds") if task.due_date else None,
        "checklist_count": len(checklist_all),
    }

    if include_details:
        item["description"] = desc_val
        item["category"] = task.category
        item["domain"] = task.domain
        item["project_tag"] = task.project_tag
        item["schedule_bucket"] = task.schedule_bucket
        item["ritual_time"] = task.ritual_time
        item["time_slot"] = task.time_slot
        item["is_priority"] = bool(task.is_priority)
        item["is_daily_goal"] = bool(task.is_daily_goal)
        item["is_routine"] = bool(task.is_routine)
        if desc_truncated:
            item["description_truncated"] = True
        item["completed_at"] = (
            task.completed_at.isoformat(timespec="seconds") if task.completed_at else None
        )
        bounded_checklist = [
            {
                "id": str(entry.get("id", ""))[:100],
                "title": str(entry.get("title", ""))[:200],
                "completed": bool(entry.get("completed", False)),
            }
            for entry in checklist_all[:_MAX_DETAIL_CHECKLIST_ITEMS]
        ]
        item["checklist"] = bounded_checklist
        if len(checklist_all) > _MAX_DETAIL_CHECKLIST_ITEMS:
            item["checklist_truncated"] = True
    else:
        # Omit unset optional fields in list mode so up to 25 records fit inside the 8 KB budget.
        for opt_key, opt_val in (
            ("description", desc_val),
            ("category", task.category),
            ("domain", task.domain),
            ("project_tag", task.project_tag),
            ("schedule_bucket", task.schedule_bucket),
            ("ritual_time", task.ritual_time),
            ("time_slot", task.time_slot),
        ):
            if opt_val is not None:
                item[opt_key] = opt_val
        for bool_key, bool_val in (
            ("is_priority", task.is_priority),
            ("is_daily_goal", task.is_daily_goal),
            ("is_routine", task.is_routine),
        ):
            if bool_val:
                item[bool_key] = True
        if desc_truncated:
            item["description_truncated"] = True

    return item


def serialize_minimized_calendar_event(
    event: CalendarEvent,
    *,
    include_details: bool = False,
) -> Dict[str, Any]:
    """Serialize an owned `CalendarEvent` ORM model into a minimized AI-safe dictionary."""
    title_val, _ = _bound_text(event.title, 160)
    desc_limit = 800 if include_details else 240
    desc_val, desc_truncated = _bound_text(event.description, desc_limit)
    location_val, _ = _bound_text(event.location, 200)
    raw_attendees: List[str] = [
        str(att)[:120] for att in (event.attendees or []) if att is not None
    ]

    item: Dict[str, Any] = {
        "id": event.id,
        "client_id": event.client_id,
        "title": title_val or "",
        "date": event.date,
        "start_time": event.start_time,
        "end_time": event.end_time,
    }

    if include_details:
        item["description"] = desc_val
        item["duration_minutes"] = event.duration_minutes
        item["category"] = event.category
        item["tag_label"] = event.tag_label
        item["location"] = location_val
        item["has_video_call"] = bool(event.has_video_call)
        item["is_deep_work"] = bool(event.is_deep_work)
        item["focus_mode_on"] = bool(event.focus_mode_on)
        if desc_truncated:
            item["description_truncated"] = True
        if event.calendar_title and event.calendar_title != event.title:
            cal_title, _ = _bound_text(event.calendar_title, 160)
            item["calendar_title"] = cal_title
        item["room_label"] = event.room_label
        item["video_provider"] = event.video_provider
        item["attendees"] = raw_attendees[:_MAX_DETAIL_ATTENDEES]
        if len(raw_attendees) > _MAX_DETAIL_ATTENDEES:
            item["attendees_truncated"] = True
        item["extra_attendees_count"] = event.extra_attendees_count
    else:
        item["attendee_count"] = len(raw_attendees) + (event.extra_attendees_count or 0)
        for opt_key, opt_val in (
            ("description", desc_val),
            ("duration_minutes", event.duration_minutes),
            ("category", event.category),
            ("tag_label", event.tag_label),
            ("location", location_val),
        ):
            if opt_val is not None:
                item[opt_key] = opt_val
        for bool_key, bool_val in (
            ("has_video_call", event.has_video_call),
            ("is_deep_work", event.is_deep_work),
            ("focus_mode_on", event.focus_mode_on),
        ):
            if bool_val:
                item[bool_key] = True
        if desc_truncated:
            item["description_truncated"] = True

    return item


def _enforce_list_output_limit(
    envelope: Dict[str, Any],
    *,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Ensure serialized list tool output fits within `max_output_bytes` with explicit metadata."""
    items = envelope["items"]
    while _json_byte_size(envelope) > max_output_bytes and len(items) > 1:
        items.pop()
        envelope["returned_count"] = len(items)
        envelope["truncated"] = True
        envelope["output_truncated"] = True
        envelope["truncation_reason"] = "output_size_limit_exceeded"

    if _json_byte_size(envelope) > max_output_bytes and len(items) == 1:
        single = items[0]
        if single.get("description"):
            desc = str(single["description"])
            low, high = 0, len(desc)
            best = ""
            while low <= high:
                mid = (low + high) // 2
                single["description"] = (desc[:mid].rstrip() + "...") if mid > 0 else None
                single["description_truncated"] = True
                envelope["truncated"] = True
                envelope["output_truncated"] = True
                envelope["truncation_reason"] = "output_size_limit_exceeded"
                if _json_byte_size(envelope) <= max_output_bytes:
                    best = single["description"]
                    low = mid + 1
                else:
                    high = mid - 1
            single["description"] = best

        if _json_byte_size(envelope) > max_output_bytes:
            items.pop()
            envelope["returned_count"] = 0
            envelope["truncated"] = True
            envelope["output_truncated"] = True
            envelope["truncation_reason"] = "output_size_limit_exceeded"

    return envelope


def _enforce_detail_output_limit(
    envelope: Dict[str, Any],
    *,
    record_key: str,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Ensure a single-item tool result fits within `max_output_bytes` without silent loss."""
    if _json_byte_size(envelope) <= max_output_bytes:
        return envelope

    record = envelope[record_key]
    for list_key, flag_key in (
        ("checklist", "checklist_truncated"),
        ("attendees", "attendees_truncated"),
    ):
        nested_list = record.get(list_key)
        if isinstance(nested_list, list):
            while nested_list and _json_byte_size(envelope) > max_output_bytes:
                nested_list.pop()
                record[flag_key] = True
                envelope["output_truncated"] = True
                envelope["truncation_reason"] = "output_size_limit_exceeded"

    if _json_byte_size(envelope) > max_output_bytes and record.get("description"):
        desc = str(record["description"])
        low, high = 0, len(desc)
        best = None
        while low <= high:
            mid = (low + high) // 2
            record["description"] = (desc[:mid].rstrip() + "...") if mid > 0 else None
            record["description_truncated"] = True
            envelope["output_truncated"] = True
            envelope["truncation_reason"] = "output_size_limit_exceeded"
            if _json_byte_size(envelope) <= max_output_bytes:
                best = record["description"]
                low = mid + 1
            else:
                high = mid - 1
        record["description"] = best

    return envelope


def handle_list_tasks(
    db: Session,
    user_id: int,
    args: ListTasksArgs,
    *,
    effective_timezone: str,
    reference_utc: Optional[datetime] = None,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Execute read-only bounded Task query through `task_service` for `user_id`."""
    is_completed: Optional[bool]
    if args.status == "pending":
        is_completed = False
    elif args.status == "completed":
        is_completed = True
    else:
        is_completed = None

    resolved_date_meta: Optional[Dict[str, str]] = None
    due_from_arg: Any = args.due_from
    due_to_arg: Any = args.due_to
    query_timezone = effective_timezone

    if args.date_expression is not None:
        resolved = resolve_user_date_range(
            db,
            user_id,
            args.date_expression,
            reference_utc=reference_utc,
        )
        due_from_arg = resolved.due_from_bound
        due_to_arg = resolved.due_to_bound
        query_timezone = resolved.timezone
        resolved_date_meta = {
            "expression": resolved.expression,
            "start_date": resolved.start_date,
            "end_date": resolved.end_date,
            "local_today": resolved.local_today,
        }
    elif args.due_from is not None or args.due_to is not None:
        resolved_date_meta = {
            k: v
            for k, v in (("from", args.due_from), ("to", args.due_to))
            if v is not None
        }

    query_result = task_service.query_tasks_bounded(
        db,
        user_id,
        is_completed=is_completed,
        schedule_bucket=args.schedule_bucket,
        domain=args.domain,
        priority=args.priority,
        category=args.category,
        due_from=due_from_arg,
        due_to=due_to_arg,
        search_query=args.search_query,
        limit=args.limit,
        timezone_name=query_timezone,
    )

    items = [
        serialize_minimized_task(task, include_details=False)
        for task in query_result.items
    ]
    filters_applied: Dict[str, Any] = {}
    if args.search_query is not None:
        filters_applied["search_query"] = args.search_query
    if args.status is not None:
        filters_applied["status"] = args.status
    if args.priority is not None:
        filters_applied["priority"] = args.priority
    if args.category is not None:
        filters_applied["category"] = args.category
    if args.domain is not None:
        filters_applied["domain"] = args.domain
    if args.schedule_bucket is not None:
        filters_applied["schedule_bucket"] = args.schedule_bucket
    if resolved_date_meta is not None:
        filters_applied["date_range"] = resolved_date_meta

    envelope: Dict[str, Any] = {
        "content_trust": _CONTENT_TRUST_MARKER,
        "timezone": query_timezone,
        "filters_applied": filters_applied,
        "total_matched": query_result.total_matched,
        "returned_count": len(items),
        "limit_applied": query_result.limit_applied,
        "truncated": query_result.truncated,
        "output_truncated": False,
        "truncation_reason": "list_limit_reached" if query_result.truncated else None,
        "items": items,
    }
    return _enforce_list_output_limit(envelope, max_output_bytes=max_output_bytes)


def handle_get_task(
    db: Session,
    user_id: int,
    args: GetTaskArgs,
    *,
    effective_timezone: str,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Fetch a single Task owned by `user_id` via `task_service`."""
    if args.task_id is not None:
        task = task_service.get_task_by_id(db, user_id, args.task_id)
    else:
        assert args.client_id is not None
        task = task_service.get_task_by_client_id(db, user_id, args.client_id)

    envelope: Dict[str, Any] = {
        "content_trust": _CONTENT_TRUST_MARKER,
        "timezone": effective_timezone,
        "output_truncated": False,
        "truncation_reason": None,
        "task": serialize_minimized_task(task, include_details=True),
    }
    return _enforce_detail_output_limit(
        envelope,
        record_key="task",
        max_output_bytes=max_output_bytes,
    )


def handle_list_calendar_events(
    db: Session,
    user_id: int,
    args: ListCalendarEventsArgs,
    *,
    effective_timezone: str,
    reference_utc: Optional[datetime] = None,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Execute read-only bounded CalendarEvent query through `calendar_service`."""
    date_arg = args.date
    start_date_arg = args.start_date
    end_date_arg = args.end_date
    resolved_timezone = effective_timezone
    resolved_date_meta: Optional[Dict[str, str]] = None

    if args.date_expression is not None:
        resolved = resolve_user_date_range(
            db,
            user_id,
            args.date_expression,
            reference_utc=reference_utc,
        )
        start_date_arg = resolved.start_date
        end_date_arg = resolved.end_date
        resolved_timezone = resolved.timezone
        resolved_date_meta = {
            "expression": resolved.expression,
            "start_date": resolved.start_date,
            "end_date": resolved.end_date,
            "local_today": resolved.local_today,
        }
    elif date_arg is not None:
        resolved_date_meta = {"date": date_arg}
    elif start_date_arg is not None or end_date_arg is not None:
        resolved_date_meta = {
            k: v
            for k, v in (("start_date", start_date_arg), ("end_date", end_date_arg))
            if v is not None
        }

    query_result = calendar_service.query_calendar_events_bounded(
        db,
        user_id,
        date=date_arg,
        start_date=start_date_arg,
        end_date=end_date_arg,
        category=args.category,
        search_query=args.search_query,
        limit=args.limit,
    )

    items = [
        serialize_minimized_calendar_event(event, include_details=False)
        for event in query_result.items
    ]
    filters_applied: Dict[str, Any] = {}
    if args.search_query is not None:
        filters_applied["search_query"] = args.search_query
    if args.category is not None:
        filters_applied["category"] = args.category
    if resolved_date_meta is not None:
        filters_applied["date_range"] = resolved_date_meta

    envelope: Dict[str, Any] = {
        "content_trust": _CONTENT_TRUST_MARKER,
        "timezone": resolved_timezone,
        "filters_applied": filters_applied,
        "total_matched": query_result.total_matched,
        "returned_count": len(items),
        "limit_applied": query_result.limit_applied,
        "truncated": query_result.truncated,
        "output_truncated": False,
        "truncation_reason": "list_limit_reached" if query_result.truncated else None,
        "items": items,
    }
    return _enforce_list_output_limit(envelope, max_output_bytes=max_output_bytes)


def handle_get_calendar_event(
    db: Session,
    user_id: int,
    args: GetCalendarEventArgs,
    *,
    effective_timezone: str,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Fetch a single CalendarEvent owned by `user_id` via `calendar_service`."""
    if args.event_id is not None:
        event = calendar_service.get_calendar_event_by_id(db, user_id, args.event_id)
    else:
        assert args.client_id is not None
        event = calendar_service.get_calendar_event_by_client_id(
            db, user_id, args.client_id
        )

    envelope: Dict[str, Any] = {
        "content_trust": _CONTENT_TRUST_MARKER,
        "timezone": effective_timezone,
        "output_truncated": False,
        "truncation_reason": None,
        "event": serialize_minimized_calendar_event(event, include_details=True),
    }
    return _enforce_detail_output_limit(
        envelope,
        record_key="event",
        max_output_bytes=max_output_bytes,
    )


def _resolve_proposal_due_date_local(
    raw_due_date: Optional[str],
    *,
    effective_timezone: str,
) -> Optional[datetime]:
    """Normalize validated ISO-8601 proposal due_date into naive local wall-clock datetime."""
    if raw_due_date is None:
        return None
    tz_name = effective_timezone or "UTC"
    resolve_timezone(tz_name)
    cleaned = raw_due_date.strip()
    if len(cleaned) == 10 and cleaned[4] == "-" and cleaned[7] == "-":
        year, month, day = (int(part) for part in cleaned.split("-"))
        return datetime(year, month, day, 0, 0, 0)
    iso_candidate = cleaned[:-1] + "+00:00" if cleaned.endswith("Z") else cleaned
    parsed = datetime.fromisoformat(iso_candidate)
    return to_local_naive_datetime(parsed, tz_name)


def handle_prepare_task_composer(
    db: Session,
    user_id: int,
    args: PrepareTaskComposerArgs,
    *,
    effective_timezone: str = "UTC",
    reference_utc: Optional[datetime] = None,
    runtime_permissions: Optional[UserPrivacyPermissions] = None,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    ephemeral_mode: bool = False,
    commit: bool = True,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """
    Validate and normalize extracted Task Composer draft fields without persisting
    any Task row or AIActionConfirmation row.
    """
    del commit  # Composer preparation never writes database records
    from app.services.ai_permission_service import resolve_effective_privacy_permissions

    effective_perms = resolve_effective_privacy_permissions(
        db,
        user_id,
        runtime_restrictions=runtime_restrictions,
        runtime_permissions=runtime_permissions,
        ephemeral_mode=ephemeral_mode,
    )
    if effective_perms.ephemeral_mode or not effective_perms.allow_tasks_write:
        raise PrivacyPolicyBlockedError(
            "Explicit user consent for 'tasks_write' is required to prepare a Task Composer draft."
        )

    tz_name = effective_timezone or "UTC"
    resolve_timezone(tz_name)
    resolved_bucket = resolve_default_task_schedule_bucket(
        explicit_bucket=args.schedule_bucket,
        due_date_iso=args.due_date,
        effective_timezone=tz_name,
        reference_utc=reference_utc,
    )
    composer_draft = AITaskComposerDraft(
        draft_id=generate_server_draft_id(),
        title=args.title,
        description=args.description,
        due_date=args.due_date,
        time_slot=args.time_slot,
        priority=args.priority,
        category=args.category,
        domain=args.domain,
        project_tag=args.project_tag,
        ritual_time=args.ritual_time,
        schedule_bucket=resolved_bucket,
    )
    composer_payload = composer_draft.model_dump(mode="json")
    if _json_byte_size(composer_payload) > min(max_output_bytes, MAX_TASK_COMPOSER_PAYLOAD_BYTES):
        raise InvalidAIRequestError("Prepared Task Composer payload exceeds maximum allowed size.")

    tool_preview = {k: v for k, v in composer_payload.items() if k != "draft_id"}
    tool_envelope: Dict[str, Any] = {
        "status": "draft_ready",
        "confirmation_required": False,
        "persisted_to_database": False,
        "timezone": tz_name,
        "task_composer": tool_preview,
        "notice": (
            "Task Composer draft prepared for user review and editing. "
            "No Task or pending confirmation was saved yet."
        ),
    }
    if _json_byte_size(tool_envelope) > max_output_bytes:
        raise InvalidAIRequestError("Prepared Task Composer output exceeds maximum allowed size.")

    return {
        "task_composer": composer_payload,
        "tool_content": tool_envelope,
    }


def handle_propose_create_task(
    db: Session,
    user_id: int,
    args: ProposeCreateTaskArgs,
    *,
    effective_timezone: str = "UTC",
    reference_utc: Optional[datetime] = None,
    runtime_permissions: Optional[UserPrivacyPermissions] = None,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    ephemeral_mode: bool = False,
    commit: bool = True,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Validate and persist a single pending Task creation confirmation (never executes Task creation)."""
    del reference_utc  # Reserved for consistent handler interface and future temporal audits
    from app.services.ai_action_service import (
        create_pending_task_confirmation,
        normalize_create_task_payload,
    )
    from app.services.ai_permission_service import resolve_effective_privacy_permissions

    effective_perms = resolve_effective_privacy_permissions(
        db,
        user_id,
        runtime_restrictions=runtime_restrictions,
        runtime_permissions=runtime_permissions,
        ephemeral_mode=ephemeral_mode,
    )
    if effective_perms.ephemeral_mode or not effective_perms.allow_tasks_write:
        raise PrivacyPolicyBlockedError(
            "Explicit user consent for 'tasks_write' is required to propose Task creation."
        )

    due_date_local = _resolve_proposal_due_date_local(
        args.due_date,
        effective_timezone=effective_timezone,
    )
    normalized_payload = normalize_create_task_payload(
        {
            "title": args.title,
            "description": args.description,
            "priority": args.priority,
            "category": args.category,
            "domain": args.domain,
            "project_tag": args.project_tag,
            "ritual_time": args.ritual_time,
            "schedule_bucket": args.schedule_bucket,
            "show_on_today_view": args.show_on_today_view,
            "is_daily_goal": args.is_daily_goal,
            "is_routine": args.is_routine,
            "is_priority": args.is_priority,
            "due_date": due_date_local,
            "time_slot": args.time_slot,
            "checklist": [item.model_dump(mode="python") for item in args.checklist],
        },
        effective_timezone=effective_timezone,
    )
    preview_task = normalized_payload.model_dump(mode="json")
    preview_envelope: Dict[str, Any] = {
        "status": "pending",
        "action_type": "create_task",
        "confirmation_required": True,
        "expires_at": "2099-12-31T23:59:59Z",
        "timezone": effective_timezone,
        "proposed_task": preview_task,
        "notice": "Pending user confirmation. Task has NOT been created yet.",
    }
    if _json_byte_size(preview_envelope) > max_output_bytes:
        raise InvalidAIRequestError(
            "Proposed Task payload exceeds maximum allowed size."
        )

    confirmation = create_pending_task_confirmation(
        db,
        user_id,
        normalized_payload,
        action_type="create_task",
        check_permission=True,
        ephemeral_mode=ephemeral_mode,
        commit=commit,
    )
    return {
        "status": confirmation.status,
        "action_id": confirmation.action_id,
        "action_type": confirmation.action_type,
        "expires_at": confirmation.expires_at.astimezone(timezone.utc)
        .isoformat()
        .replace("+00:00", "Z"),
        "timezone": effective_timezone,
        "proposed_task": json.loads(confirmation.payload_json),
    }


class TaskAlreadyCompletedError(Exception):
    """Raised when `propose_complete_task` targets an already completed Task."""


class TaskIdentifierMismatchError(Exception):
    """Raised when `task_id` and `client_id` resolve to different owned Tasks."""


class CalendarEventIdentifierMismatchError(Exception):
    """Raised when `event_id` and `client_id` resolve to different owned Calendar events."""


def handle_propose_complete_task(
    db: Session,
    user_id: int,
    args: ProposeCompleteTaskArgs,
    *,
    effective_timezone: str = "UTC",
    reference_utc: Optional[datetime] = None,
    runtime_permissions: Optional[UserPrivacyPermissions] = None,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    ephemeral_mode: bool = False,
    commit: bool = True,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Validate and persist a single pending Task completion confirmation (never completes directly)."""
    del reference_utc
    from app.services.ai_action_service import (
        build_complete_task_snapshot,
        create_pending_complete_task_confirmation,
    )
    from app.services.ai_permission_service import resolve_effective_privacy_permissions

    effective_perms = resolve_effective_privacy_permissions(
        db,
        user_id,
        runtime_restrictions=runtime_restrictions,
        runtime_permissions=runtime_permissions,
        ephemeral_mode=ephemeral_mode,
    )
    if effective_perms.ephemeral_mode:
        raise PrivacyPolicyBlockedError(
            "Task completion proposals are blocked in ephemeral mode."
        )
    if not effective_perms.allow_tasks_context:
        raise PrivacyPolicyBlockedError(
            "Explicit user consent for 'tasks' context is required to propose Task completion."
        )
    if not effective_perms.allow_tasks_write:
        raise PrivacyPolicyBlockedError(
            "Explicit user consent for 'tasks_write' is required to propose Task completion."
        )

    task_by_id: Optional[Task] = None
    task_by_client: Optional[Task] = None
    if args.task_id is not None:
        task_by_id = task_service.get_task_by_id(db, user_id, args.task_id)
    if args.client_id is not None:
        task_by_client = task_service.get_task_by_client_id(db, user_id, args.client_id)

    if task_by_id is not None and task_by_client is not None:
        if task_by_id.id != task_by_client.id:
            raise TaskIdentifierMismatchError(
                "Provided task_id and client_id reference different tasks."
            )
        target_task = task_by_id
    else:
        target_task = task_by_id or task_by_client
        assert target_task is not None

    if target_task.is_completed:
        raise TaskAlreadyCompletedError("This task is already completed.")

    snapshot = build_complete_task_snapshot(target_task)
    preview_completion: Dict[str, Any] = {
        "task_id": snapshot.task_id,
        "client_id": snapshot.client_id,
        "title": snapshot.title,
        "due_date": snapshot.due_date,
        "priority": snapshot.priority,
        "schedule_bucket": snapshot.schedule_bucket,
        "is_completed": False,
    }
    preview_envelope: Dict[str, Any] = {
        "status": "pending",
        "action_type": "complete_task",
        "confirmation_required": True,
        "expires_at": "2099-12-31T23:59:59Z",
        "timezone": effective_timezone,
        "proposed_completion": preview_completion,
        "notice": "Pending user confirmation. Task has NOT been completed yet.",
    }
    if _json_byte_size(preview_envelope) > max_output_bytes:
        raise InvalidAIRequestError(
            "Proposed Task completion payload exceeds maximum allowed size."
        )

    confirmation = create_pending_complete_task_confirmation(
        db,
        user_id,
        task_id=target_task.id,
        client_id=target_task.client_id,
        check_permission=True,
        ephemeral_mode=ephemeral_mode,
        commit=commit,
    )
    return {
        "status": confirmation.status,
        "action_id": confirmation.action_id,
        "action_type": confirmation.action_type,
        "expires_at": confirmation.expires_at.astimezone(timezone.utc)
        .isoformat()
        .replace("+00:00", "Z"),
        "timezone": effective_timezone,
        "proposed_completion": preview_completion,
    }


def _detect_overlapping_calendar_events(
    db: Session,
    user_id: int,
    *,
    event_date: str,
    start_minutes: int,
    end_minutes: int,
    exclude_event_id: Optional[int] = None,
) -> List[Dict[str, str]]:
    """Collect bounded same-date overlapping events owned strictly by `user_id`."""
    same_date_events = calendar_service.list_calendar_events(
        db,
        user_id,
        date=event_date,
    )
    conflicts: List[Dict[str, str]] = []
    for existing in same_date_events:
        if exclude_event_id is not None and existing.id == exclude_event_id:
            continue
        ev_start = parse_calendar_event_clock_minutes(existing.start_time)
        ev_end = parse_calendar_event_clock_minutes(existing.end_time)
        if ev_start is None or ev_end is None or ev_end <= ev_start:
            continue
        if start_minutes < ev_end and end_minutes > ev_start:
            bounded_title, _ = _bound_text(existing.title, MAX_CALENDAR_TITLE_LENGTH)
            conflicts.append(
                {
                    "title": bounded_title or "Scheduled event",
                    "start_time": format_canonical_clock_time(ev_start // 60, ev_start % 60),
                    "end_time": format_canonical_clock_time(ev_end // 60, ev_end % 60),
                }
            )
            if len(conflicts) >= MAX_CALENDAR_CONFLICT_ITEMS:
                break
    return conflicts


def handle_propose_create_calendar_event(
    db: Session,
    user_id: int,
    args: ProposeCreateCalendarEventArgs,
    *,
    effective_timezone: str = "UTC",
    reference_utc: Optional[datetime] = None,
    runtime_permissions: Optional[UserPrivacyPermissions] = None,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    ephemeral_mode: bool = False,
    commit: bool = True,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Validate and persist a single pending Calendar event creation confirmation."""
    del reference_utc
    from app.services.ai_action_service import (
        create_pending_calendar_event_confirmation,
        normalize_create_calendar_event_payload,
    )
    from app.services.ai_permission_service import resolve_effective_privacy_permissions

    effective_perms = resolve_effective_privacy_permissions(
        db,
        user_id,
        runtime_restrictions=runtime_restrictions,
        runtime_permissions=runtime_permissions,
        ephemeral_mode=ephemeral_mode,
    )
    if effective_perms.ephemeral_mode or not effective_perms.allow_calendar_write:
        raise PrivacyPolicyBlockedError(
            "Explicit user consent for 'calendar_write' is required to propose Calendar event creation."
        )

    start_minutes, canonical_start = parse_and_normalize_calendar_clock_time(
        args.start_time,
        field_name="start_time",
    )
    end_minutes, canonical_end = parse_and_normalize_calendar_clock_time(
        args.end_time,
        field_name="end_time",
    )
    duration_minutes = end_minutes - start_minutes
    conflicting_events = _detect_overlapping_calendar_events(
        db,
        user_id,
        event_date=args.date,
        start_minutes=start_minutes,
        end_minutes=end_minutes,
    )

    normalized_payload = normalize_create_calendar_event_payload(
        {
            "title": args.title,
            "date": args.date,
            "start_time": canonical_start,
            "end_time": canonical_end,
            "duration_minutes": duration_minutes,
            "category": args.category,
            "description": args.description,
            "location": args.location,
            "has_video_call": args.has_video_call,
            "is_deep_work": args.is_deep_work,
            "focus_mode_on": args.focus_mode_on,
            "conflicting_events": conflicting_events,
        }
    )
    preview_calendar_event = normalized_payload.model_dump(mode="json")
    preview_envelope: Dict[str, Any] = {
        "status": "pending",
        "action_type": "create_calendar_event",
        "confirmation_required": True,
        "expires_at": "2099-12-31T23:59:59Z",
        "timezone": effective_timezone,
        "proposed_calendar_event": preview_calendar_event,
        "notice": "Pending user confirmation. Calendar event has NOT been created yet.",
    }
    if _json_byte_size(preview_envelope) > max_output_bytes:
        raise InvalidAIRequestError(
            "Proposed Calendar event payload exceeds maximum allowed size."
        )

    confirmation = create_pending_calendar_event_confirmation(
        db,
        user_id,
        normalized_payload,
        check_permission=True,
        ephemeral_mode=ephemeral_mode,
        commit=commit,
    )
    return {
        "status": confirmation.status,
        "action_id": confirmation.action_id,
        "action_type": confirmation.action_type,
        "expires_at": confirmation.expires_at.astimezone(timezone.utc)
        .isoformat()
        .replace("+00:00", "Z"),
        "timezone": effective_timezone,
        "proposed_calendar_event": json.loads(confirmation.payload_json),
    }


def handle_propose_update_calendar_event(
    db: Session,
    user_id: int,
    args: ProposeUpdateCalendarEventArgs,
    *,
    effective_timezone: str = "UTC",
    reference_utc: Optional[datetime] = None,
    runtime_permissions: Optional[UserPrivacyPermissions] = None,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    ephemeral_mode: bool = False,
    commit: bool = True,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Validate and persist a single pending Calendar event update confirmation."""
    del reference_utc
    from app.services.ai_action_service import (
        build_calendar_event_snapshot_state,
        create_pending_update_calendar_event_confirmation,
        normalize_update_calendar_event_payload,
    )
    from app.services.ai_permission_service import resolve_effective_privacy_permissions

    effective_perms = resolve_effective_privacy_permissions(
        db,
        user_id,
        runtime_restrictions=runtime_restrictions,
        runtime_permissions=runtime_permissions,
        ephemeral_mode=ephemeral_mode,
    )
    if effective_perms.ephemeral_mode:
        raise PrivacyPolicyBlockedError(
            "Calendar event update proposals are blocked in ephemeral mode."
        )
    if not effective_perms.allow_calendar_context:
        raise PrivacyPolicyBlockedError(
            "Explicit user consent for 'calendar' context is required to propose Calendar event updates."
        )
    if not effective_perms.allow_calendar_write:
        raise PrivacyPolicyBlockedError(
            "Explicit user consent for 'calendar_write' is required to propose Calendar event updates."
        )

    event_by_id: Optional[CalendarEvent] = None
    event_by_client: Optional[CalendarEvent] = None
    if args.event_id is not None:
        event_by_id = calendar_service.get_calendar_event_by_id(db, user_id, args.event_id)
    if args.client_id is not None:
        event_by_client = calendar_service.get_calendar_event_by_client_id(
            db, user_id, args.client_id
        )

    if event_by_id is not None and event_by_client is not None:
        if event_by_id.id != event_by_client.id:
            raise CalendarEventIdentifierMismatchError(
                "Provided event_id and client_id reference different calendar events."
            )
        target_event = event_by_id
    else:
        target_event = event_by_id or event_by_client
        assert target_event is not None

    if (
        target_event.id is None
        or not isinstance(target_event.client_id, str)
        or not target_event.client_id.strip()
    ):
        raise InvalidAIRequestError("Target calendar event is missing required identifiers.")
    snapshot_ts = target_event.updated_at or target_event.created_at
    if snapshot_ts is None:
        raise InvalidAIRequestError("Target calendar event is missing an updated_at timestamp.")
    expected_updated_at = snapshot_ts.replace(tzinfo=None).isoformat(timespec="microseconds")

    before = build_calendar_event_snapshot_state(target_event)
    after_dict = before.model_dump(mode="python")
    for field_name in EDITABLE_CALENDAR_UPDATE_FIELDS:
        if field_name in args.model_fields_set:
            if field_name in ("description", "location"):
                after_dict[field_name] = getattr(args, field_name)
            else:
                updated_value = getattr(args, field_name)
                if updated_value is not None:
                    after_dict[field_name] = updated_value

    start_minutes, canonical_start = parse_and_normalize_calendar_clock_time(
        after_dict["start_time"],
        field_name="start_time",
    )
    end_minutes, canonical_end = parse_and_normalize_calendar_clock_time(
        after_dict["end_time"],
        field_name="end_time",
    )
    if end_minutes <= start_minutes:
        raise InvalidAIRequestError(
            "Updated calendar event end_time must be strictly after start_time on the same date."
        )
    after_dict["start_time"] = canonical_start
    after_dict["end_time"] = canonical_end
    after_dict["duration_minutes"] = end_minutes - start_minutes

    after = CalendarEventSnapshotState.model_validate(after_dict)
    changed_fields = [
        field_name
        for field_name in EDITABLE_CALENDAR_UPDATE_FIELDS
        if getattr(before, field_name) != getattr(after, field_name)
    ]
    if not changed_fields:
        raise InvalidAIRequestError(
            "Proposed calendar event update does not modify any event fields."
        )

    conflicting_events = _detect_overlapping_calendar_events(
        db,
        user_id,
        event_date=after.date,
        start_minutes=start_minutes,
        end_minutes=end_minutes,
        exclude_event_id=target_event.id,
    )

    normalized_payload = normalize_update_calendar_event_payload(
        {
            "event_id": target_event.id,
            "client_id": target_event.client_id,
            "expected_updated_at": expected_updated_at,
            "before": before.model_dump(mode="python"),
            "after": after.model_dump(mode="python"),
            "changed_fields": changed_fields,
            "conflicting_events": conflicting_events,
        }
    )
    preview_proposal: Dict[str, Any] = {
        "event_id": normalized_payload.event_id,
        "client_id": normalized_payload.client_id,
        "before": normalized_payload.before.model_dump(mode="json"),
        "after": normalized_payload.after.model_dump(mode="json"),
        "changed_fields": list(normalized_payload.changed_fields),
        "conflicting_events": [
            item.model_dump(mode="json") for item in normalized_payload.conflicting_events
        ],
    }
    preview_envelope: Dict[str, Any] = {
        "status": "pending",
        "action_type": "update_calendar_event",
        "confirmation_required": True,
        "expires_at": "2099-12-31T23:59:59Z",
        "timezone": effective_timezone,
        "proposed_calendar_event_update": preview_proposal,
        "notice": "Pending user confirmation. Calendar event has NOT been updated yet.",
    }
    if _json_byte_size(preview_envelope) > max_output_bytes:
        raise InvalidAIRequestError(
            "Proposed Calendar event update payload exceeds maximum allowed size."
        )

    confirmation = create_pending_update_calendar_event_confirmation(
        db,
        user_id,
        normalized_payload,
        check_permission=True,
        ephemeral_mode=ephemeral_mode,
        commit=commit,
    )
    stored_payload = json.loads(confirmation.payload_json)
    return {
        "status": confirmation.status,
        "action_id": confirmation.action_id,
        "action_type": confirmation.action_type,
        "expires_at": confirmation.expires_at.astimezone(timezone.utc)
        .isoformat()
        .replace("+00:00", "Z"),
        "timezone": effective_timezone,
        "proposed_calendar_event_update": {
            "event_id": stored_payload["event_id"],
            "client_id": stored_payload["client_id"],
            "before": stored_payload["before"],
            "after": stored_payload["after"],
            "changed_fields": stored_payload["changed_fields"],
            "conflicting_events": stored_payload.get("conflicting_events", []),
        },
    }


def handle_propose_delete_calendar_event(
    db: Session,
    user_id: int,
    args: ProposeDeleteCalendarEventArgs,
    *,
    effective_timezone: str = "UTC",
    reference_utc: Optional[datetime] = None,
    runtime_permissions: Optional[UserPrivacyPermissions] = None,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    ephemeral_mode: bool = False,
    commit: bool = True,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Validate and persist a single pending Calendar event deletion confirmation."""
    del reference_utc
    from app.schemas.ai_calendar import PendingDeleteCalendarEventInput
    from app.services.ai_action_service import (
        build_calendar_event_snapshot_state,
        create_pending_delete_calendar_event_confirmation,
    )
    from app.services.ai_permission_service import resolve_effective_privacy_permissions

    effective_perms = resolve_effective_privacy_permissions(
        db,
        user_id,
        runtime_restrictions=runtime_restrictions,
        runtime_permissions=runtime_permissions,
        ephemeral_mode=ephemeral_mode,
    )
    if effective_perms.ephemeral_mode:
        raise PrivacyPolicyBlockedError(
            "Calendar event deletion proposals are blocked in ephemeral mode."
        )
    if not effective_perms.allow_calendar_context:
        raise PrivacyPolicyBlockedError(
            "Calendar event deletion by AI requires Calendar-Context Access in Privacy Settings."
        )
    if not effective_perms.allow_calendar_write:
        raise PrivacyPolicyBlockedError(
            "Calendar event deletion by AI requires AI Calendar Proposals permission in Privacy Settings."
        )

    event_by_id: Optional[CalendarEvent] = None
    event_by_client: Optional[CalendarEvent] = None
    if args.event_id is not None:
        event_by_id = calendar_service.get_calendar_event_by_id(db, user_id, args.event_id)
    if args.client_id is not None:
        event_by_client = calendar_service.get_calendar_event_by_client_id(
            db, user_id, args.client_id
        )

    if event_by_id is not None and event_by_client is not None:
        if event_by_id.id != event_by_client.id:
            raise CalendarEventIdentifierMismatchError(
                "Provided event_id and client_id refer to different calendar events."
            )
        target_event = event_by_id
    else:
        target_event = event_by_id or event_by_client
        assert target_event is not None

    if (
        target_event.id is None
        or not isinstance(target_event.client_id, str)
        or not target_event.client_id.strip()
    ):
        raise InvalidAIRequestError("Target calendar event is missing required identifiers.")
    snapshot_ts = target_event.updated_at or target_event.created_at
    if snapshot_ts is None:
        raise InvalidAIRequestError("Target calendar event is missing an updated_at timestamp.")
    expected_updated_at = snapshot_ts.replace(tzinfo=None).isoformat(timespec="microseconds")

    snapshot = build_calendar_event_snapshot_state(target_event)
    confirmation_input = PendingDeleteCalendarEventInput(
        event_id=target_event.id,
        client_id=target_event.client_id,
        expected_updated_at=expected_updated_at,
        event=snapshot,
    )
    preview_proposal: Dict[str, Any] = {
        "event_id": confirmation_input.event_id,
        "client_id": confirmation_input.client_id,
        "event": confirmation_input.event.model_dump(mode="json"),
    }
    preview_envelope: Dict[str, Any] = {
        "status": "pending",
        "action_type": "delete_calendar_event",
        "confirmation_required": True,
        "expires_at": "2099-12-31T23:59:59Z",
        "timezone": effective_timezone,
        "proposed_calendar_event_delete": preview_proposal,
        "notice": "Pending user confirmation. Calendar event has NOT been deleted yet.",
    }
    if _json_byte_size(preview_envelope) > max_output_bytes:
        raise InvalidAIRequestError(
            "Proposed Calendar event deletion payload exceeds maximum allowed size."
        )

    confirmation = create_pending_delete_calendar_event_confirmation(
        db,
        user_id,
        confirmation_input,
        check_permission=True,
        ephemeral_mode=ephemeral_mode,
        commit=commit,
    )
    stored_payload = json.loads(confirmation.payload_json)
    return {
        "status": confirmation.status,
        "action_id": confirmation.action_id,
        "action_type": confirmation.action_type,
        "expires_at": confirmation.expires_at.astimezone(timezone.utc)
        .isoformat()
        .replace("+00:00", "Z"),
        "timezone": effective_timezone,
        "proposed_calendar_event_delete": {
            "event_id": stored_payload["event_id"],
            "client_id": stored_payload["client_id"],
            "event": stored_payload["event"],
        },
    }


def handle_propose_update_task(
    db: Session,
    user_id: int,
    args: ProposeUpdateTaskArgs,
    *,
    effective_timezone: str,
    reference_utc: Optional[datetime] = None,
    runtime_permissions: Optional[UserPrivacyPermissions] = None,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    ephemeral_mode: bool = False,
    commit: bool = True,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Validate and persist a pending Task update/reschedule confirmation."""
    del reference_utc, max_output_bytes
    from app.services.ai_action_service import (
        PendingUpdateTaskInput,
        create_pending_update_task_confirmation,
    )
    from app.services.ai_permission_service import resolve_effective_privacy_permissions

    effective_perms = resolve_effective_privacy_permissions(
        db,
        user_id,
        runtime_restrictions=runtime_restrictions,
        runtime_permissions=runtime_permissions,
        ephemeral_mode=ephemeral_mode,
    )
    if effective_perms.ephemeral_mode:
        raise PrivacyPolicyBlockedError("Task update proposals are blocked in ephemeral mode.")
    if not effective_perms.allow_tasks_context or not effective_perms.allow_tasks_write:
        raise PrivacyPolicyBlockedError(
            "Task updates by AI require both Tasks context and write permissions in Privacy Settings."
        )

    task_by_id = task_service.get_task_by_id(db, user_id, args.task_id) if args.task_id is not None else None
    task_by_client = (
        task_service.get_task_by_client_id(db, user_id, args.client_id)
        if args.client_id is not None
        else None
    )
    if task_by_id is not None and task_by_client is not None:
        if task_by_id.id != task_by_client.id:
            raise TaskIdentifierMismatchError("Provided task_id and client_id refer to different tasks.")
        target_task = task_by_id
    else:
        target_task = task_by_id or task_by_client
        assert target_task is not None

    before_due = (
        target_task.due_date.replace(tzinfo=None).isoformat(timespec="seconds")
        if target_task.due_date is not None
        else None
    )
    before: Dict[str, Any] = {
        "title": target_task.title,
        "description": target_task.description,
        "priority": (target_task.priority or "medium").lower(),
        "due_date": before_due,
        "time_slot": target_task.time_slot,
        "schedule_bucket": (target_task.schedule_bucket or "today").lower(),
    }
    after = dict(before)
    changed_fields: List[str] = []
    for field_name in ("title", "description", "priority", "due_date", "time_slot", "schedule_bucket"):
        new_val = getattr(args, field_name)
        if new_val is not None and new_val != before.get(field_name):
            after[field_name] = new_val
            changed_fields.append(field_name)

    if not changed_fields:
        raise InvalidAIRequestError("No changes were detected compared to the existing task.")

    payload_model = PendingUpdateTaskInput(
        task_id=target_task.id,
        client_id=target_task.client_id,
        title=str(after["title"]),
        before=before,
        after=after,
        changed_fields=changed_fields,
    )
    confirmation = create_pending_update_task_confirmation(
        db,
        user_id,
        payload_model,
        check_permission=True,
        ephemeral_mode=ephemeral_mode,
        commit=commit,
    )
    stored_payload = json.loads(confirmation.payload_json)
    return {
        "status": confirmation.status,
        "action_id": confirmation.action_id,
        "action_type": confirmation.action_type,
        "expires_at": confirmation.expires_at.astimezone(timezone.utc)
        .isoformat()
        .replace("+00:00", "Z"),
        "timezone": effective_timezone,
        "proposed_task_update": stored_payload,
    }


def handle_propose_draft_message(
    db: Session,
    user_id: int,
    args: ProposeDraftMessageArgs,
    *,
    effective_timezone: str,
    reference_utc: Optional[datetime] = None,
    runtime_permissions: Optional[UserPrivacyPermissions] = None,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    ephemeral_mode: bool = False,
    commit: bool = True,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Validate and persist a pending editable message draft confirmation."""
    del reference_utc, max_output_bytes
    from app.services.ai_action_service import (
        PendingDraftMessageInput,
        create_pending_draft_message_confirmation,
    )

    payload_model = PendingDraftMessageInput(
        recipient=args.recipient,
        channel=args.channel,
        subject=args.subject,
        body=args.body,
    )
    confirmation = create_pending_draft_message_confirmation(
        db,
        user_id,
        payload_model,
        ephemeral_mode=ephemeral_mode,
        runtime_permissions=runtime_permissions,
        runtime_restrictions=runtime_restrictions,
        commit=commit,
    )
    stored_payload = json.loads(confirmation.payload_json)
    return {
        "status": confirmation.status,
        "action_id": confirmation.action_id,
        "action_type": confirmation.action_type,
        "expires_at": confirmation.expires_at.astimezone(timezone.utc)
        .isoformat()
        .replace("+00:00", "Z"),
        "timezone": effective_timezone,
        "proposed_draft_message": stored_payload,
    }


def handle_get_finance_summary(
    db: Session,
    user_id: int,
    args: GetFinanceSummaryArgs,
    *,
    effective_timezone: str,
    reference_utc: Optional[datetime] = None,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Return a minimized read-only financial summary strictly for `user_id`."""
    del reference_utc, max_output_bytes
    from app.services import finance_service

    summary = finance_service.get_ai_finance_summary(
        db,
        user_id,
        include_recent_categories=args.include_recent_categories,
        include_bills=args.include_bills,
    )
    return {
        "content_trust": _CONTENT_TRUST_MARKER,
        "timezone": effective_timezone,
        **summary,
    }


def handle_propose_create_transaction(
    db: Session,
    user_id: int,
    args: ProposeCreateTransactionArgs,
    *,
    effective_timezone: str,
    reference_utc: Optional[datetime] = None,
    runtime_permissions: Optional[UserPrivacyPermissions] = None,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    ephemeral_mode: bool = False,
    commit: bool = True,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Validate and persist a pending finance transaction (expense/income) proposal."""
    del reference_utc, runtime_permissions, runtime_restrictions, max_output_bytes
    from app.models.ai_action_confirmation import ACTION_TYPE_CREATE_FINANCE_TRANSACTION
    from app.services.ai_action_service import (
        PendingCreateFinanceTransactionInput,
        create_pending_finance_confirmation,
    )

    payload_model = PendingCreateFinanceTransactionInput(
        title=args.title,
        amount=args.amount,
        transaction_type=args.transaction_type,
        category=args.category,
        currency=args.currency,
        merchant=args.merchant,
        date=args.date or "Today",
    )
    confirmation = create_pending_finance_confirmation(
        db,
        user_id,
        ACTION_TYPE_CREATE_FINANCE_TRANSACTION,
        payload_model,
        check_permission=True,
        ephemeral_mode=ephemeral_mode,
        commit=commit,
    )
    return {
        "status": confirmation.status,
        "action_id": confirmation.action_id,
        "action_type": confirmation.action_type,
        "expires_at": confirmation.expires_at.astimezone(timezone.utc)
        .isoformat()
        .replace("+00:00", "Z"),
        "timezone": effective_timezone,
        "proposed_finance_transaction": json.loads(confirmation.payload_json),
    }


def handle_propose_create_bill(
    db: Session,
    user_id: int,
    args: ProposeCreateBillArgs,
    *,
    effective_timezone: str,
    reference_utc: Optional[datetime] = None,
    runtime_permissions: Optional[UserPrivacyPermissions] = None,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    ephemeral_mode: bool = False,
    commit: bool = True,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Validate and persist a pending finance bill proposal."""
    del reference_utc, runtime_permissions, runtime_restrictions, max_output_bytes
    from app.models.ai_action_confirmation import ACTION_TYPE_CREATE_FINANCE_BILL
    from app.services.ai_action_service import (
        PendingCreateFinanceBillInput,
        create_pending_finance_confirmation,
    )

    payload_model = PendingCreateFinanceBillInput(
        merchant=args.merchant,
        amount=args.amount,
        currency=args.currency,
        due_date=args.due_date,
        category=args.category,
        is_auto_pay=args.is_auto_pay,
    )
    confirmation = create_pending_finance_confirmation(
        db,
        user_id,
        ACTION_TYPE_CREATE_FINANCE_BILL,
        payload_model,
        check_permission=True,
        ephemeral_mode=ephemeral_mode,
        commit=commit,
    )
    return {
        "status": confirmation.status,
        "action_id": confirmation.action_id,
        "action_type": confirmation.action_type,
        "expires_at": confirmation.expires_at.astimezone(timezone.utc)
        .isoformat()
        .replace("+00:00", "Z"),
        "timezone": effective_timezone,
        "proposed_finance_bill": json.loads(confirmation.payload_json),
    }


def handle_propose_create_subscription(
    db: Session,
    user_id: int,
    args: ProposeCreateSubscriptionArgs,
    *,
    effective_timezone: str,
    reference_utc: Optional[datetime] = None,
    runtime_permissions: Optional[UserPrivacyPermissions] = None,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    ephemeral_mode: bool = False,
    commit: bool = True,
    max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
) -> Dict[str, Any]:
    """Validate and persist a pending recurring subscription proposal."""
    del reference_utc, runtime_permissions, runtime_restrictions, max_output_bytes
    from app.models.ai_action_confirmation import ACTION_TYPE_CREATE_FINANCE_SUBSCRIPTION
    from app.services.ai_action_service import (
        PendingCreateFinanceSubscriptionInput,
        create_pending_finance_confirmation,
    )

    payload_model = PendingCreateFinanceSubscriptionInput(
        name=args.name,
        monthly_cost=args.monthly_cost,
        currency=args.currency,
        cycle_interval=args.cycle_interval,
    )
    confirmation = create_pending_finance_confirmation(
        db,
        user_id,
        ACTION_TYPE_CREATE_FINANCE_SUBSCRIPTION,
        payload_model,
        check_permission=True,
        ephemeral_mode=ephemeral_mode,
        commit=commit,
    )
    return {
        "status": confirmation.status,
        "action_id": confirmation.action_id,
        "action_type": confirmation.action_type,
        "expires_at": confirmation.expires_at.astimezone(timezone.utc)
        .isoformat()
        .replace("+00:00", "Z"),
        "timezone": effective_timezone,
        "proposed_finance_subscription": json.loads(confirmation.payload_json),
    }


