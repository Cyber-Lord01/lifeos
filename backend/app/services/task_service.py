"""Domain service for authenticated Task persistence, querying, and sync."""

from datetime import date, datetime
from typing import Any, Dict, List, Optional, Union
import uuid

from sqlalchemy import case, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Query, Session

from app.models.task import Task
from app.schemas.task import (
    TaskCreate,
    TaskSyncRequest,
    TaskSyncResponse,
    TaskUpdate,
)
from app.services.exceptions import DomainValidationError, TaskNotFoundError
from app.services.query_utils import (
    BoundedQueryResult,
    build_ilike_search_filter,
    escape_like_pattern,
    normalize_bounded_limit,
)
from app.services.time_utils import DueDateBound, parse_task_due_bound, resolve_timezone

_IMMUTABLE_TASK_FIELDS = frozenset({"id", "user_id", "client_id", "created_at"})


def serialize_checklist(checklist_items: Any) -> List[Dict[str, Any]]:
    """Convert Pydantic ChecklistItemSchema objects or dicts into plain JSON-serializable dicts."""
    if not checklist_items:
        return []
    serialized: List[Dict[str, Any]] = []
    for item in checklist_items:
        if hasattr(item, "model_dump"):
            serialized.append(item.model_dump())
        elif isinstance(item, dict):
            serialized.append(dict(item))
    return serialized


def _extract_task_update_data(schema_obj: Any) -> Dict[str, Any]:
    return schema_obj.model_dump(exclude=set(_IMMUTABLE_TASK_FIELDS), exclude_unset=True)


def apply_task_updates(task: Task, update_data: Dict[str, Any]) -> None:
    """Apply validated field updates onto an ORM Task instance while preserving immutable columns."""
    for field, value in update_data.items():
        if field in _IMMUTABLE_TASK_FIELDS:
            continue
        if field == "checklist":
            setattr(task, "checklist", serialize_checklist(value))
        else:
            setattr(task, field, value)
    task.updated_at = datetime.now()


def _commit_and_refresh(db: Session, task: Task, *, commit: bool) -> Task:
    if commit:
        db.commit()
        db.refresh(task)
    return task


def _task_deterministic_order() -> tuple[Any, ...]:
    priority_rank = case(
        (func.lower(Task.priority) == "urgent", 0),
        (func.lower(Task.priority) == "high", 1),
        (func.lower(Task.priority) == "medium", 2),
        (func.lower(Task.priority) == "low", 3),
        else_=4,
    )
    return (
        Task.is_completed.asc(),
        Task.due_date.is_(None).asc(),
        Task.due_date.asc(),
        priority_rank.asc(),
        Task.id.asc(),
    )


def _build_task_query(
    db: Session,
    user_id: int,
    *,
    is_completed: Optional[bool] = None,
    schedule_bucket: Optional[str] = None,
    domain: Optional[str] = None,
    priority: Optional[str] = None,
    category: Optional[str] = None,
    ritual_time: Optional[str] = None,
    is_daily_goal: Optional[bool] = None,
    show_on_today_view: Optional[bool] = None,
    is_priority: Optional[bool] = None,
    is_routine: Optional[bool] = None,
    due_from: Optional[Union[str, date, datetime, DueDateBound]] = None,
    due_to: Optional[Union[str, date, datetime, DueDateBound]] = None,
    search_query: Optional[str] = None,
    timezone_name: Optional[str] = None,
) -> Query[Task]:
    if timezone_name is not None:
        resolve_timezone(timezone_name)

    query = db.query(Task).filter(Task.user_id == user_id)

    optional_filters = (
        (Task.is_completed, is_completed),
        (Task.schedule_bucket, schedule_bucket),
        (Task.domain, domain),
        (Task.priority, priority),
        (Task.category, category),
        (Task.ritual_time, ritual_time),
        (Task.is_daily_goal, is_daily_goal),
        (Task.show_on_today_view, show_on_today_view),
        (Task.is_priority, is_priority),
        (Task.is_routine, is_routine),
    )
    for column, value in optional_filters:
        if value is not None:
            query = query.filter(column == value)

    lower_bound = (
        parse_task_due_bound(
            due_from,
            is_upper_bound=False,
            tz_name=timezone_name,
            field="due_from",
        )
        if due_from is not None
        else None
    )
    upper_bound = (
        parse_task_due_bound(
            due_to,
            is_upper_bound=True,
            tz_name=timezone_name,
            field="due_to",
        )
        if due_to is not None
        else None
    )
    if lower_bound and upper_bound and lower_bound.dt > upper_bound.inclusive_max:
        raise DomainValidationError(
            "due_from cannot be after due_to",
            field="due_from",
        )

    if lower_bound is not None:
        if lower_bound.exclusive:
            query = query.filter(Task.due_date > lower_bound.dt)
        else:
            query = query.filter(Task.due_date >= lower_bound.dt)
    if upper_bound is not None:
        if upper_bound.exclusive:
            query = query.filter(Task.due_date < upper_bound.dt)
        else:
            query = query.filter(Task.due_date <= upper_bound.dt)

    like_pattern = escape_like_pattern(search_query)
    if like_pattern is not None:
        query = query.filter(
            build_ilike_search_filter(
                like_pattern,
                Task.title,
                Task.description,
                Task.category,
                Task.project_tag,
            )
        )

    return query


def list_tasks(
    db: Session,
    user_id: int,
    *,
    is_completed: Optional[bool] = None,
    schedule_bucket: Optional[str] = None,
    domain: Optional[str] = None,
    priority: Optional[str] = None,
    category: Optional[str] = None,
    ritual_time: Optional[str] = None,
    is_daily_goal: Optional[bool] = None,
    show_on_today_view: Optional[bool] = None,
    is_priority: Optional[bool] = None,
    is_routine: Optional[bool] = None,
    due_from: Optional[Union[str, date, datetime, DueDateBound]] = None,
    due_to: Optional[Union[str, date, datetime, DueDateBound]] = None,
    search_query: Optional[str] = None,
    limit: Optional[int] = None,
    timezone_name: Optional[str] = None,
) -> List[Task]:
    """Retrieve tasks owned by `user_id` with optional domain, due-date, search, and limit filters."""
    query = _build_task_query(
        db,
        user_id,
        is_completed=is_completed,
        schedule_bucket=schedule_bucket,
        domain=domain,
        priority=priority,
        category=category,
        ritual_time=ritual_time,
        is_daily_goal=is_daily_goal,
        show_on_today_view=show_on_today_view,
        is_priority=is_priority,
        is_routine=is_routine,
        due_from=due_from,
        due_to=due_to,
        search_query=search_query,
        timezone_name=timezone_name,
    )
    if limit is not None:
        effective_limit = normalize_bounded_limit(limit)
        return (
            query.order_by(*_task_deterministic_order())
            .limit(effective_limit)
            .all()
        )
    return query.order_by(Task.id.asc()).all()


def query_tasks_bounded(
    db: Session,
    user_id: int,
    *,
    is_completed: Optional[bool] = None,
    schedule_bucket: Optional[str] = None,
    domain: Optional[str] = None,
    priority: Optional[str] = None,
    category: Optional[str] = None,
    ritual_time: Optional[str] = None,
    is_daily_goal: Optional[bool] = None,
    show_on_today_view: Optional[bool] = None,
    is_priority: Optional[bool] = None,
    is_routine: Optional[bool] = None,
    due_from: Optional[Union[str, date, datetime, DueDateBound]] = None,
    due_to: Optional[Union[str, date, datetime, DueDateBound]] = None,
    search_query: Optional[str] = None,
    limit: Optional[int] = None,
    timezone_name: Optional[str] = None,
) -> BoundedQueryResult[Task]:
    """Execute a bounded (<= 25 rows), deterministically ordered task read query."""
    effective_limit = normalize_bounded_limit(limit)
    query = _build_task_query(
        db,
        user_id,
        is_completed=is_completed,
        schedule_bucket=schedule_bucket,
        domain=domain,
        priority=priority,
        category=category,
        ritual_time=ritual_time,
        is_daily_goal=is_daily_goal,
        show_on_today_view=show_on_today_view,
        is_priority=is_priority,
        is_routine=is_routine,
        due_from=due_from,
        due_to=due_to,
        search_query=search_query,
        timezone_name=timezone_name,
    )
    total_matched = query.count()
    items = (
        query.order_by(*_task_deterministic_order())
        .limit(effective_limit)
        .all()
    )
    return BoundedQueryResult(
        items=items,
        total_matched=total_matched,
        truncated=total_matched > effective_limit,
        limit_applied=effective_limit,
    )


def get_task_by_id(db: Session, user_id: int, task_id: int) -> Task:
    """Fetch a task owned by `user_id` by primary key or raise `TaskNotFoundError`."""
    task = db.query(Task).filter(Task.id == task_id, Task.user_id == user_id).first()
    if not task:
        raise TaskNotFoundError(
            f"Task with ID {task_id} not found",
            lookup_key=f"id:{task_id}",
        )
    return task


def get_task_by_client_id(db: Session, user_id: int, client_id: str) -> Task:
    """Fetch a task owned by `user_id` by client ID or raise `TaskNotFoundError`."""
    task = (
        db.query(Task)
        .filter(Task.client_id == client_id, Task.user_id == user_id)
        .first()
    )
    if not task:
        raise TaskNotFoundError(
            f"Task with client_id '{client_id}' not found",
            lookup_key=f"client_id:{client_id}",
        )
    return task


def upsert_task(
    db: Session,
    user_id: int,
    task_in: TaskCreate,
    *,
    commit: bool = True,
) -> Task:
    """Create or idempotently update a user's task keyed by `(user_id, client_id)`."""
    resolved_client_id = task_in.client_id or f"srv-{uuid.uuid4().hex}"

    existing_task = (
        db.query(Task)
        .filter(Task.user_id == user_id, Task.client_id == resolved_client_id)
        .first()
    )
    if existing_task:
        apply_task_updates(existing_task, _extract_task_update_data(task_in))
        return _commit_and_refresh(db, existing_task, commit=commit)

    now = datetime.now()
    db_task = Task(
        user_id=user_id,
        client_id=resolved_client_id,
        title=task_in.title,
        description=task_in.description,
        priority=task_in.priority,
        category=task_in.category,
        domain=task_in.domain,
        project_tag=task_in.project_tag,
        ritual_time=task_in.ritual_time,
        schedule_bucket=task_in.schedule_bucket,
        show_on_today_view=task_in.show_on_today_view,
        is_daily_goal=task_in.is_daily_goal,
        is_routine=task_in.is_routine,
        is_priority=task_in.is_priority,
        due_date=task_in.due_date,
        time_slot=task_in.time_slot,
        is_completed=task_in.is_completed,
        completed_at=task_in.completed_at,
        checklist=serialize_checklist(task_in.checklist),
        created_at=now,
        updated_at=now,
    )
    db.add(db_task)
    if not commit:
        return db_task

    try:
        db.commit()
        db.refresh(db_task)
        return db_task
    except IntegrityError:
        # Handle concurrent identical client_id insert safely in standalone mode
        db.rollback()
        raced_task = (
            db.query(Task)
            .filter(Task.user_id == user_id, Task.client_id == resolved_client_id)
            .first()
        )
        if not raced_task:
            raise
        apply_task_updates(raced_task, _extract_task_update_data(task_in))
        db.commit()
        db.refresh(raced_task)
        return raced_task


def _apply_task_patch(
    db: Session,
    task: Task,
    task_in: TaskUpdate,
    *,
    commit: bool,
) -> Task:
    apply_task_updates(task, _extract_task_update_data(task_in))
    return _commit_and_refresh(db, task, commit=commit)


def update_task_by_id(
    db: Session,
    user_id: int,
    task_id: int,
    task_in: TaskUpdate,
    *,
    commit: bool = True,
) -> Task:
    """Partially update an owned task by numeric ID."""
    task = get_task_by_id(db, user_id, task_id)
    return _apply_task_patch(db, task, task_in, commit=commit)


def update_task_by_client_id(
    db: Session,
    user_id: int,
    client_id: str,
    task_in: TaskUpdate,
    *,
    commit: bool = True,
) -> Task:
    """Partially update an owned task by stable `client_id`."""
    task = get_task_by_client_id(db, user_id, client_id)
    return _apply_task_patch(db, task, task_in, commit=commit)


def _delete_task_row(db: Session, task: Task, *, commit: bool) -> int:
    task_id = task.id
    db.delete(task)
    if commit:
        db.commit()
    return task_id


def delete_task_by_id(
    db: Session,
    user_id: int,
    task_id: int,
    *,
    commit: bool = True,
) -> int:
    """Delete an owned task by numeric ID and return its primary key."""
    task = get_task_by_id(db, user_id, task_id)
    return _delete_task_row(db, task, commit=commit)


def delete_task_by_client_id(
    db: Session,
    user_id: int,
    client_id: str,
    *,
    commit: bool = True,
) -> int:
    """Delete an owned task by stable `client_id` and return its primary key."""
    task = get_task_by_client_id(db, user_id, client_id)
    return _delete_task_row(db, task, commit=commit)


def sync_tasks(
    db: Session,
    user_id: int,
    sync_in: TaskSyncRequest,
    *,
    commit: bool = True,
) -> TaskSyncResponse:
    """
    Atomically synchronize pending task creations/updates and deletion tombstones
    for `user_id`. Sequential flushing preserves duplicate `client_id` resolution
    within the same batch; failures roll back the entire batch when transaction-owned.
    """
    deleted_ids = {cid for cid in sync_in.deleted_client_ids if cid}
    try:
        if deleted_ids:
            (
                db.query(Task)
                .filter(Task.user_id == user_id, Task.client_id.in_(deleted_ids))
                .delete(synchronize_session=False)
            )

        for task_in in sync_in.tasks:
            if task_in.client_id and task_in.client_id in deleted_ids:
                continue
            upsert_task(db=db, user_id=user_id, task_in=task_in, commit=False)
            db.flush()

        if commit:
            db.commit()
    except Exception:
        if commit:
            db.rollback()
        raise

    server_tasks = list_tasks(db, user_id)
    return TaskSyncResponse(
        tasks=server_tasks,
        deleted_client_ids=list(deleted_ids),
    )
