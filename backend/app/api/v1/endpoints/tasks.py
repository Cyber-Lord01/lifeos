from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_active_user
from app.core.database import get_db
from app.models.user import User
from app.schemas.task import (
    TaskCreate,
    TaskResponse,
    TaskSyncRequest,
    TaskSyncResponse,
    TaskUpdate,
)
from app.services import task_service
from app.services.exceptions import TaskNotFoundError

router = APIRouter()

# Retained for backwards compatibility with any legacy imports
mock_task_db: List[dict] = []
id_counter = 1


def _raise_task_not_found(exc: TaskNotFoundError) -> None:
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=str(exc),
    ) from exc


@router.get("/", response_model=List[TaskResponse])
def get_tasks(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    Retrieve all tasks owned by the authenticated user.
    """
    return task_service.list_tasks(db=db, user_id=current_user.id)


@router.post("/", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
def create_task(
    task_in: TaskCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    Create a new task owned by the authenticated user, or idempotently update
    an existing task matching (user_id, client_id).
    """
    return task_service.upsert_task(
        db=db,
        user_id=current_user.id,
        task_in=task_in,
        commit=True,
    )


@router.post("/sync", response_model=TaskSyncResponse, status_code=status.HTTP_200_OK)
def sync_tasks(
    sync_in: TaskSyncRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    Atomically synchronize pending task creations/updates and deletion tombstones
    for the authenticated user. Returns the authoritative list of server tasks
    and the confirmed deleted client IDs.
    """
    return task_service.sync_tasks(db=db, user_id=current_user.id, sync_in=sync_in)


@router.get("/by-client-id/{client_id}", response_model=TaskResponse)
def get_task_by_client_id(
    client_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    Retrieve a specific task owned by the authenticated user using its stable client_id.
    """
    try:
        return task_service.get_task_by_client_id(
            db=db, user_id=current_user.id, client_id=client_id
        )
    except TaskNotFoundError as exc:
        _raise_task_not_found(exc)


@router.patch("/by-client-id/{client_id}", response_model=TaskResponse)
def update_task_by_client_id(
    client_id: str,
    task_in: TaskUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    Partially update an existing task owned by the authenticated user using its stable client_id.
    """
    try:
        return task_service.update_task_by_client_id(
            db=db,
            user_id=current_user.id,
            client_id=client_id,
            task_in=task_in,
            commit=True,
        )
    except TaskNotFoundError as exc:
        _raise_task_not_found(exc)


@router.delete("/by-client-id/{client_id}", status_code=status.HTTP_200_OK)
def delete_task_by_client_id(
    client_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    Delete a specific task owned by the authenticated user using its stable client_id.
    """
    try:
        task_id = task_service.delete_task_by_client_id(
            db=db,
            user_id=current_user.id,
            client_id=client_id,
            commit=True,
        )
    except TaskNotFoundError as exc:
        _raise_task_not_found(exc)
    return {
        "message": f"Task with client_id '{client_id}' deleted successfully",
        "id": task_id,
        "client_id": client_id,
    }


@router.get("/{task_id}", response_model=TaskResponse)
def get_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    Retrieve a specific task owned by the authenticated user.
    Returns 404 if not found or if owned by another user.
    """
    try:
        return task_service.get_task_by_id(
            db=db, user_id=current_user.id, task_id=task_id
        )
    except TaskNotFoundError as exc:
        _raise_task_not_found(exc)


@router.patch("/{task_id}", response_model=TaskResponse)
def update_task(
    task_id: int,
    task_in: TaskUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    Partially update an existing task owned by the authenticated user.
    Returns 404 if not found or if owned by another user.
    """
    try:
        return task_service.update_task_by_id(
            db=db,
            user_id=current_user.id,
            task_id=task_id,
            task_in=task_in,
            commit=True,
        )
    except TaskNotFoundError as exc:
        _raise_task_not_found(exc)


@router.delete("/{task_id}", status_code=status.HTTP_200_OK)
def delete_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    Delete a specific task owned by the authenticated user.
    Returns 404 if not found or if owned by another user.
    """
    try:
        deleted_id = task_service.delete_task_by_id(
            db=db,
            user_id=current_user.id,
            task_id=task_id,
            commit=True,
        )
    except TaskNotFoundError as exc:
        _raise_task_not_found(exc)
    return {
        "message": f"Task with ID {deleted_id} deleted successfully",
        "id": deleted_id,
    }
