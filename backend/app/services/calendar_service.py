"""Domain service for authenticated CalendarEvent persistence, querying, and sync."""

from datetime import datetime
from typing import Any, Dict, List, Optional, Set
import uuid

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Query, Session

from app.models.ai_action_confirmation import (
    ACTION_STATUS_EXECUTED,
    ACTION_TYPE_DELETE_CALENDAR_EVENT,
    AIActionConfirmation,
)
from app.models.calendar_event import CalendarEvent
from app.schemas.calendar_event import (
    CalendarEventCreate,
    CalendarEventSyncRequest,
    CalendarEventSyncResponse,
    CalendarEventUpdate,
)
from app.services.exceptions import CalendarEventNotFoundError, DomainValidationError
from app.services.query_utils import (
    BoundedQueryResult,
    build_ilike_search_filter,
    escape_like_pattern,
    normalize_bounded_limit,
)
from app.services.time_utils import parse_clock_time_sort_key, parse_iso_date

_IMMUTABLE_EVENT_FIELDS = frozenset({"id", "user_id", "client_id", "created_at"})
_LIST_EVENT_FIELDS = frozenset({"attendees", "attendee_avatars"})


def _extract_event_update_data(schema_obj: Any) -> Dict[str, Any]:
    return schema_obj.model_dump(exclude=set(_IMMUTABLE_EVENT_FIELDS), exclude_unset=True)


def apply_event_updates(event: CalendarEvent, update_data: Dict[str, Any]) -> None:
    """Apply validated field updates onto an ORM CalendarEvent while preserving immutable columns."""
    for field, value in update_data.items():
        if field in _IMMUTABLE_EVENT_FIELDS:
            continue
        if field in _LIST_EVENT_FIELDS:
            setattr(event, field, list(value) if value is not None else [])
        else:
            setattr(event, field, value)
    event.updated_at = datetime.now()


def _commit_and_refresh(db: Session, event: CalendarEvent, *, commit: bool) -> CalendarEvent:
    if commit:
        db.commit()
        db.refresh(event)
    return event


def _get_permanently_deleted_calendar_client_ids(
    db: Session,
    user_id: int,
    candidate_client_ids: Set[str],
) -> Set[str]:
    """Return client IDs permanently deleted by confirmed AI actions for `user_id`."""
    normalized_ids = {cid.strip() for cid in candidate_client_ids if isinstance(cid, str) and cid.strip()}
    if not normalized_ids:
        return set()
    rows = (
        db.query(AIActionConfirmation.executed_entity_client_id)
        .filter(
            AIActionConfirmation.user_id == user_id,
            AIActionConfirmation.action_type == ACTION_TYPE_DELETE_CALENDAR_EVENT,
            AIActionConfirmation.status == ACTION_STATUS_EXECUTED,
            AIActionConfirmation.executed_entity_client_id.in_(normalized_ids),
        )
        .all()
    )
    return {row[0] for row in rows if isinstance(row[0], str) and row[0].strip()}


def _build_calendar_event_query(
    db: Session,
    user_id: int,
    *,
    date: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    category: Optional[str] = None,
    is_deep_work: Optional[bool] = None,
    has_video_call: Optional[bool] = None,
    search_query: Optional[str] = None,
    strict_dates: bool = False,
) -> Query[CalendarEvent]:
    norm_date = (
        parse_iso_date(date, field="date").isoformat()
        if (strict_dates and date is not None)
        else date
    )
    norm_start = (
        parse_iso_date(start_date, field="start_date").isoformat()
        if (strict_dates and start_date is not None)
        else start_date
    )
    norm_end = (
        parse_iso_date(end_date, field="end_date").isoformat()
        if (strict_dates and end_date is not None)
        else end_date
    )
    if strict_dates and norm_start and norm_end and norm_start > norm_end:
        raise DomainValidationError(
            "start_date cannot be after end_date",
            field="start_date",
        )

    query = db.query(CalendarEvent).filter(CalendarEvent.user_id == user_id)
    if norm_date:
        query = query.filter(CalendarEvent.date == norm_date)
    if norm_start:
        query = query.filter(CalendarEvent.date >= norm_start)
    if norm_end:
        query = query.filter(CalendarEvent.date <= norm_end)
    if category:
        query = query.filter(CalendarEvent.category == category)
    if is_deep_work is not None:
        query = query.filter(CalendarEvent.is_deep_work == is_deep_work)
    if has_video_call is not None:
        query = query.filter(CalendarEvent.has_video_call == has_video_call)

    like_pattern = escape_like_pattern(search_query)
    if like_pattern is not None:
        query = query.filter(
            build_ilike_search_filter(
                like_pattern,
                CalendarEvent.title,
                CalendarEvent.calendar_title,
                CalendarEvent.description,
                CalendarEvent.category,
                CalendarEvent.tag_label,
                CalendarEvent.location,
            )
        )

    return query


def _execute_bounded_calendar_query(
    db: Session,
    user_id: int,
    query: Query[CalendarEvent],
    *,
    limit: Optional[int] = None,
) -> BoundedQueryResult[CalendarEvent]:
    effective_limit = normalize_bounded_limit(limit)

    # Push date selection + LIMIT into SQL first: because `CalendarEvent.date` is
    # indexed ISO `YYYY-MM-DD` and is the primary sort key, no row dated after the
    # `effective_limit`-th chronological date can belong in the top `effective_limit`.
    cutoff_rows = (
        query.with_entities(CalendarEvent.date)
        .order_by(CalendarEvent.date.asc())
        .limit(effective_limit)
        .all()
    )
    if not cutoff_rows:
        return BoundedQueryResult(
            items=[],
            total_matched=0,
            truncated=False,
            limit_applied=effective_limit,
        )

    cutoff_date = cutoff_rows[-1].date
    if len(cutoff_rows) < effective_limit:
        total_matched = len(cutoff_rows)
        ordered_items = sorted(
            query.all(),
            key=lambda ev: (ev.date, parse_clock_time_sort_key(ev.start_time), ev.id),
        )
        return BoundedQueryResult(
            items=ordered_items,
            total_matched=total_matched,
            truncated=False,
            limit_applied=effective_limit,
        )

    total_matched = query.count()
    # Prune events strictly after `cutoff_date` in SQL. Same-day `start_time` values
    # remain sorted via Python `parse_clock_time_sort_key` because free-form clock
    # strings ('9:00 AM', '14:00', 'All day') cannot be validated safely in portable SQL
    # without an indexed numeric minute-of-day column.
    matched_meta = (
        query.filter(CalendarEvent.date <= cutoff_date)
        .with_entities(
            CalendarEvent.id,
            CalendarEvent.date,
            CalendarEvent.start_time,
        )
        .all()
    )
    sorted_meta = sorted(
        matched_meta,
        key=lambda row: (row.date, parse_clock_time_sort_key(row.start_time), row.id),
    )
    selected_ids = [row.id for row in sorted_meta[:effective_limit]]
    events_by_id = {
        ev.id: ev
        for ev in (
            db.query(CalendarEvent)
            .filter(
                CalendarEvent.user_id == user_id,
                CalendarEvent.id.in_(selected_ids),
            )
            .all()
        )
    }
    ordered_items = [events_by_id[eid] for eid in selected_ids if eid in events_by_id]
    return BoundedQueryResult(
        items=ordered_items,
        total_matched=total_matched,
        truncated=total_matched > effective_limit,
        limit_applied=effective_limit,
    )


def list_calendar_events(
    db: Session,
    user_id: int,
    *,
    date: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    category: Optional[str] = None,
    is_deep_work: Optional[bool] = None,
    has_video_call: Optional[bool] = None,
    search_query: Optional[str] = None,
    limit: Optional[int] = None,
) -> List[CalendarEvent]:
    """Retrieve calendar events owned by `user_id` with optional filters and limit."""
    query = _build_calendar_event_query(
        db,
        user_id,
        date=date,
        start_date=start_date,
        end_date=end_date,
        category=category,
        is_deep_work=is_deep_work,
        has_video_call=has_video_call,
        search_query=search_query,
        strict_dates=False,
    )
    if limit is not None:
        return _execute_bounded_calendar_query(db, user_id, query, limit=limit).items
    return query.order_by(CalendarEvent.date.asc(), CalendarEvent.id.asc()).all()


def query_calendar_events_bounded(
    db: Session,
    user_id: int,
    *,
    date: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    category: Optional[str] = None,
    is_deep_work: Optional[bool] = None,
    has_video_call: Optional[bool] = None,
    search_query: Optional[str] = None,
    limit: Optional[int] = None,
) -> BoundedQueryResult[CalendarEvent]:
    """Execute a strictly validated, bounded (<= 25 rows), chronologically sorted read query."""
    query = _build_calendar_event_query(
        db,
        user_id,
        date=date,
        start_date=start_date,
        end_date=end_date,
        category=category,
        is_deep_work=is_deep_work,
        has_video_call=has_video_call,
        search_query=search_query,
        strict_dates=True,
    )
    return _execute_bounded_calendar_query(db, user_id, query, limit=limit)


def get_calendar_event_by_id(db: Session, user_id: int, event_id: int) -> CalendarEvent:
    """Fetch an owned CalendarEvent by numeric ID or raise `CalendarEventNotFoundError`."""
    event = (
        db.query(CalendarEvent)
        .filter(CalendarEvent.user_id == user_id, CalendarEvent.id == event_id)
        .first()
    )
    if not event:
        raise CalendarEventNotFoundError(
            f"Calendar event with ID {event_id} not found",
            lookup_key=f"id:{event_id}",
        )
    return event


def get_calendar_event_by_client_id(
    db: Session, user_id: int, client_id: str
) -> CalendarEvent:
    """Fetch an owned CalendarEvent by client ID or raise `CalendarEventNotFoundError`."""
    event = (
        db.query(CalendarEvent)
        .filter(CalendarEvent.user_id == user_id, CalendarEvent.client_id == client_id)
        .first()
    )
    if not event:
        raise CalendarEventNotFoundError(
            f"Calendar event with client_id '{client_id}' not found",
            lookup_key=f"client_id:{client_id}",
        )
    return event


def upsert_calendar_event(
    db: Session,
    user_id: int,
    event_in: CalendarEventCreate,
    *,
    commit: bool = True,
) -> CalendarEvent:
    """Create or idempotently update a user's calendar event keyed by `(user_id, client_id)`."""
    resolved_client_id = event_in.client_id or f"srv-{uuid.uuid4().hex}"

    existing = (
        db.query(CalendarEvent)
        .filter(
            CalendarEvent.user_id == user_id,
            CalendarEvent.client_id == resolved_client_id,
        )
        .first()
    )
    if existing:
        apply_event_updates(existing, _extract_event_update_data(event_in))
        return _commit_and_refresh(db, existing, commit=commit)

    if resolved_client_id in _get_permanently_deleted_calendar_client_ids(
        db,
        user_id,
        {resolved_client_id},
    ):
        raise DomainValidationError(
            f"Calendar event with client_id '{resolved_client_id}' was permanently deleted and cannot be recreated.",
            field="client_id",
        )

    now = datetime.now()
    db_event = CalendarEvent(
        user_id=user_id,
        client_id=resolved_client_id,
        title=event_in.title,
        calendar_title=event_in.calendar_title or event_in.title,
        description=event_in.description,
        date=event_in.date,
        start_time=event_in.start_time,
        end_time=event_in.end_time,
        display_start_time=event_in.display_start_time,
        display_end_time=event_in.display_end_time,
        duration_minutes=event_in.duration_minutes,
        category=event_in.category,
        tag_label=event_in.tag_label,
        location=event_in.location,
        room_label=event_in.room_label,
        header_right_label=event_in.header_right_label,
        footer_left_label=event_in.footer_left_label,
        footer_right_label=event_in.footer_right_label,
        has_video_call=event_in.has_video_call,
        video_provider=event_in.video_provider,
        attendees=list(event_in.attendees or []),
        attendee_avatars=list(event_in.attendee_avatars or []),
        extra_attendees_count=event_in.extra_attendees_count,
        is_deep_work=event_in.is_deep_work,
        focus_mode_on=event_in.focus_mode_on,
        is_tennis_habit=event_in.is_tennis_habit,
        created_at=now,
        updated_at=now,
    )
    db.add(db_event)
    if not commit:
        return db_event

    try:
        db.commit()
        db.refresh(db_event)
        return db_event
    except IntegrityError:
        db.rollback()
        raced = (
            db.query(CalendarEvent)
            .filter(
                CalendarEvent.user_id == user_id,
                CalendarEvent.client_id == resolved_client_id,
            )
            .first()
        )
        if not raced:
            raise
        apply_event_updates(raced, _extract_event_update_data(event_in))
        db.commit()
        db.refresh(raced)
        return raced


def _apply_event_patch(
    db: Session,
    event: CalendarEvent,
    event_in: CalendarEventUpdate,
    *,
    commit: bool,
) -> CalendarEvent:
    apply_event_updates(event, _extract_event_update_data(event_in))
    return _commit_and_refresh(db, event, commit=commit)


def update_calendar_event_by_id(
    db: Session,
    user_id: int,
    event_id: int,
    event_in: CalendarEventUpdate,
    *,
    commit: bool = True,
) -> CalendarEvent:
    """Partially update an owned calendar event by numeric ID."""
    event = get_calendar_event_by_id(db, user_id, event_id)
    return _apply_event_patch(db, event, event_in, commit=commit)


def update_calendar_event_by_client_id(
    db: Session,
    user_id: int,
    client_id: str,
    event_in: CalendarEventUpdate,
    *,
    commit: bool = True,
) -> CalendarEvent:
    """Partially update an owned calendar event by stable `client_id`."""
    event = get_calendar_event_by_client_id(db, user_id, client_id)
    return _apply_event_patch(db, event, event_in, commit=commit)


def _delete_event_row(db: Session, event: CalendarEvent, *, commit: bool) -> int:
    event_id = event.id
    db.delete(event)
    if commit:
        db.commit()
    return event_id


def delete_calendar_event_by_id(
    db: Session,
    user_id: int,
    event_id: int,
    *,
    commit: bool = True,
) -> int:
    """Delete an owned calendar event by numeric ID and return its primary key."""
    event = get_calendar_event_by_id(db, user_id, event_id)
    return _delete_event_row(db, event, commit=commit)


def delete_calendar_event_by_client_id(
    db: Session,
    user_id: int,
    client_id: str,
    *,
    commit: bool = True,
) -> int:
    """Delete an owned calendar event by stable `client_id` and return its primary key."""
    event = get_calendar_event_by_client_id(db, user_id, client_id)
    return _delete_event_row(db, event, commit=commit)


def sync_calendar_events(
    db: Session,
    user_id: int,
    sync_in: CalendarEventSyncRequest,
    *,
    commit: bool = True,
) -> CalendarEventSyncResponse:
    """
    Atomically synchronize pending calendar event creations/updates and deletion tombstones
    for `user_id`. Sequential flushing preserves duplicate `client_id` resolution
    within the same batch; failures roll back the entire batch when transaction-owned.
    """
    deleted_ids = {cid for cid in sync_in.deleted_client_ids if cid}
    candidate_event_ids = {
        event_in.client_id.strip()
        for event_in in sync_in.events
        if isinstance(event_in.client_id, str) and event_in.client_id.strip()
    }
    permanently_deleted_ids = _get_permanently_deleted_calendar_client_ids(
        db,
        user_id,
        deleted_ids | candidate_event_ids,
    )
    effective_deleted_ids = deleted_ids | permanently_deleted_ids
    try:
        if effective_deleted_ids:
            (
                db.query(CalendarEvent)
                .filter(
                    CalendarEvent.user_id == user_id,
                    CalendarEvent.client_id.in_(effective_deleted_ids),
                )
                .delete(synchronize_session=False)
            )

        for event_in in sync_in.events:
            normalized_cid = (
                event_in.client_id.strip()
                if isinstance(event_in.client_id, str)
                else ""
            )
            if (event_in.client_id and event_in.client_id in effective_deleted_ids) or (
                normalized_cid and normalized_cid in effective_deleted_ids
            ):
                continue
            upsert_calendar_event(db=db, user_id=user_id, event_in=event_in, commit=False)
            db.flush()

        if commit:
            db.commit()
    except Exception:
        if commit:
            db.rollback()
        raise

    server_events = list_calendar_events(db, user_id)
    return CalendarEventSyncResponse(
        events=server_events,
        deleted_client_ids=sorted(effective_deleted_ids),
    )
