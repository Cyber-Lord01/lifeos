from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator


class ChecklistItemSchema(BaseModel):
    """Structured subtask item persisted as JSON within a Task."""
    id: str = Field(..., min_length=1, max_length=100)
    title: str = Field(..., min_length=1, max_length=200)
    completed: bool = Field(default=False)


# 1. Shared attributes: Fields common to both creating and viewing tasks
class TaskBase(BaseModel):
    client_id: Optional[str] = Field(
        None,
        min_length=1,
        max_length=100,
        description="Stable client-assigned task identifier for idempotent sync",
    )
    title: str = Field(..., min_length=1, max_length=120, description="Title of the task")
    description: Optional[str] = Field(None, max_length=500, description="Optional task notes")
    priority: str = Field(default="medium", max_length=20, description="Priority: low, medium, or high")
    category: Optional[str] = Field(default="General", max_length=50, description="Grouping tag e.g. Deep Work, Personal")

    # Extended LifeOS Domain & Scheduling Attributes
    domain: str = Field(default="work", max_length=50, description="Life domain: work, personal, health, finance, growth")
    project_tag: Optional[str] = Field(default="General", max_length=100, description="Project label")
    ritual_time: str = Field(default="anytime", max_length=20, description="Ritual bucket: morning, afternoon, evening, anytime")
    schedule_bucket: str = Field(default="today", max_length=20, description="Schedule bucket: today, upcoming, someday")
    show_on_today_view: bool = Field(default=True, description="Whether task surfaces on Today focus view")
    is_daily_goal: bool = Field(default=False, description="Whether task counts toward daily momentum")
    is_routine: bool = Field(default=False, description="Whether task represents a recurring routine")
    is_priority: bool = Field(default=False, description="Whether task is highlighted as priority")

    due_date: Optional[datetime] = Field(None, description="ISO format due timestamp")
    time_slot: Optional[str] = Field(None, max_length=50, description="Display time slot e.g. 09:00 AM")
    is_completed: bool = Field(default=False, description="Task completion status")
    completed_at: Optional[datetime] = Field(None, description="ISO format completion timestamp")
    checklist: Optional[List[ChecklistItemSchema]] = Field(
        default_factory=list, description="Structured list of subtasks"
    )

    @field_validator("checklist", mode="before")
    @classmethod
    def default_checklist_if_none(cls, value):
        return [] if value is None else value


# 2. Creation schema: The payload sent when adding a task
class TaskCreate(TaskBase):
    pass


# 3. Update schema: All fields optional so clients can patch single attributes
class TaskUpdate(BaseModel):
    client_id: Optional[str] = Field(None, min_length=1, max_length=100)
    title: Optional[str] = Field(None, min_length=1, max_length=120)
    description: Optional[str] = Field(None, max_length=500)
    priority: Optional[str] = Field(None, max_length=20)
    category: Optional[str] = Field(None, max_length=50)
    domain: Optional[str] = Field(None, max_length=50)
    project_tag: Optional[str] = Field(None, max_length=100)
    ritual_time: Optional[str] = Field(None, max_length=20)
    schedule_bucket: Optional[str] = Field(None, max_length=20)
    show_on_today_view: Optional[bool] = None
    is_daily_goal: Optional[bool] = None
    is_routine: Optional[bool] = None
    is_priority: Optional[bool] = None
    due_date: Optional[datetime] = None
    time_slot: Optional[str] = Field(None, max_length=50)
    is_completed: Optional[bool] = None
    completed_at: Optional[datetime] = None
    checklist: Optional[List[ChecklistItemSchema]] = None


# 4. Response schema: Returned by API (includes server-assigned id, user_id, client_id and timestamps)
class TaskResponse(TaskBase):
    id: int
    user_id: Optional[int] = None
    client_id: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# 5. Bulk Synchronization schemas
class TaskSyncRequest(BaseModel):
    tasks: List[TaskCreate] = Field(default_factory=list, description="Pending local tasks to upsert")
    deleted_client_ids: List[str] = Field(
        default_factory=list, description="Client IDs deleted locally (tombstones)"
    )


class TaskSyncResponse(BaseModel):
    tasks: List[TaskResponse]
    deleted_client_ids: List[str] = Field(default_factory=list)
