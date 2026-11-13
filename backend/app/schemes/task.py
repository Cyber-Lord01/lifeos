"""
Compatibility shim for directory name typo ('schemes' -> 'schemas').
Canonical models are defined in app.schemas.task.
"""
from app.schemas.task import TaskBase, TaskCreate, TaskUpdate, TaskResponse

__all__ = ["TaskBase", "TaskCreate", "TaskUpdate", "TaskResponse"]
