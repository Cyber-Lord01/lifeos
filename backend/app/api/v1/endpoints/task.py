"""
Compatibility shim for task.py -> tasks.py
Canonical router is defined in app.api.v1.endpoints.tasks.
"""
from app.api.v1.endpoints.tasks import (
    router,
    mock_task_db,
    id_counter,
    get_tasks,
    create_task,
    get_task,
    update_task,
    delete_task,
)

__all__ = [
    "router",
    "mock_task_db",
    "id_counter",
    "get_tasks",
    "create_task",
    "get_task",
    "update_task",
    "delete_task",
]
