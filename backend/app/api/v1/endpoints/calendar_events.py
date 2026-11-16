from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_active_user
from app.core.database import get_db
from app.models.user import User
from app.schemas.calendar_event import (
    CalendarEventCreate,
    CalendarEventResponse,
    CalendarEventSyncRequest,
    CalendarEventSyncResponse,
    CalendarEventUpdate,
)
from app.services import calendar_service
from app.services.exceptions import CalendarEventNotFoundError, DomainValidationError

router = APIRouter()


def _raise_event_not_found(exc: CalendarEventNotFoundError) -> None:
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=str(exc),
    ) from exc


@router.get("/", response_model=List[CalendarEventResponse])
def get_calendar_events(
    date: Optional[str] = Query(None, description="Filter by exact YYYY-MM-DD date"),
    start_date: Optional[str] = Query(None, description="Inclusive start YYYY-MM-DD filter"),
    end_date: Optional[str] = Query(None, description="Inclusive end YYYY-MM-DD filter"),
    category: Optional[str] = Query(None, description="Filter by event category"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Retrieve calendar events owned by the authenticated user."""
    return calendar_service.list_calendar_events(
        db=db,
        user_id=current_user.id,
        date=date,
        start_date=start_date,
        end_date=end_date,
        category=category,
    )


@router.post("/", response_model=CalendarEventResponse, status_code=status.HTTP_201_CREATED)
def create_calendar_event(
    event_in: CalendarEventCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    Create a new calendar event owned by the authenticated user, or idempotently update
    an existing event matching (user_id, client_id).
    """
    try:
        return calendar_service.upsert_calendar_event(
            db=db,
            user_id=current_user.id,
            event_in=event_in,
            commit=True,
        )
    except DomainValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc


@router.post("/sync", response_model=CalendarEventSyncResponse, status_code=status.HTTP_200_OK)
def sync_calendar_events(
    sync_in: CalendarEventSyncRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    Atomically synchronize pending calendar event creations/updates and deletion tombstones
    for the authenticated user.
    """
    return calendar_service.sync_calendar_events(
        db=db,
        user_id=current_user.id,
        sync_in=sync_in,
    )


@router.get("/by-client-id/{client_id}", response_model=CalendarEventResponse)
def get_calendar_event_by_client_id(
    client_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Retrieve a calendar event owned by the authenticated user by stable client_id."""
    try:
        return calendar_service.get_calendar_event_by_client_id(
            db=db, user_id=current_user.id, client_id=client_id
        )
    except CalendarEventNotFoundError as exc:
        _raise_event_not_found(exc)


@router.patch("/by-client-id/{client_id}", response_model=CalendarEventResponse)
def update_calendar_event_by_client_id(
    client_id: str,
    event_in: CalendarEventUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Partially update an owned calendar event by stable client_id."""
    try:
        return calendar_service.update_calendar_event_by_client_id(
            db=db,
            user_id=current_user.id,
            client_id=client_id,
            event_in=event_in,
            commit=True,
        )
    except CalendarEventNotFoundError as exc:
        _raise_event_not_found(exc)


@router.delete("/by-client-id/{client_id}", status_code=status.HTTP_200_OK)
def delete_calendar_event_by_client_id(
    client_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Delete an owned calendar event by stable client_id."""
    try:
        event_id = calendar_service.delete_calendar_event_by_client_id(
            db=db,
            user_id=current_user.id,
            client_id=client_id,
            commit=True,
        )
    except CalendarEventNotFoundError as exc:
        _raise_event_not_found(exc)
    return {
        "message": f"Calendar event with client_id '{client_id}' deleted successfully",
        "id": event_id,
        "client_id": client_id,
    }


@router.get("/{event_id}", response_model=CalendarEventResponse)
def get_calendar_event(
    event_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Retrieve a calendar event owned by the authenticated user by numeric ID."""
    try:
        return calendar_service.get_calendar_event_by_id(
            db=db, user_id=current_user.id, event_id=event_id
        )
    except CalendarEventNotFoundError as exc:
        _raise_event_not_found(exc)


@router.patch("/{event_id}", response_model=CalendarEventResponse)
def update_calendar_event(
    event_id: int,
    event_in: CalendarEventUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Partially update an owned calendar event by numeric ID."""
    try:
        return calendar_service.update_calendar_event_by_id(
            db=db,
            user_id=current_user.id,
            event_id=event_id,
            event_in=event_in,
            commit=True,
        )
    except CalendarEventNotFoundError as exc:
        _raise_event_not_found(exc)


@router.delete("/{event_id}", status_code=status.HTTP_200_OK)
def delete_calendar_event(
    event_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Delete an owned calendar event by numeric ID."""
    try:
        deleted_id = calendar_service.delete_calendar_event_by_id(
            db=db,
            user_id=current_user.id,
            event_id=event_id,
            commit=True,
        )
    except CalendarEventNotFoundError as exc:
        _raise_event_not_found(exc)
    return {
        "message": f"Calendar event with ID {deleted_id} deleted successfully",
        "id": deleted_id,
    }
