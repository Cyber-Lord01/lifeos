import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any, Optional
from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.user import User


class Task(Base):
    """
    SQLAlchemy ORM model representing a LifeOS task owned by a user.
    """
    __tablename__ = "tasks"
    __table_args__ = (
        UniqueConstraint("user_id", "client_id", name="uq_tasks_user_client_id"),
    )

    id: Mapped[int] = mapped_column(
        Integer, primary_key=True, index=True, autoincrement=True
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    client_id: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
        index=True,
        default=lambda: f"srv-{uuid.uuid4().hex}",
    )
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    priority: Mapped[str] = mapped_column(String(20), nullable=False, default="medium")
    category: Mapped[Optional[str]] = mapped_column(String(50), nullable=True, default="General")

    # Extended LifeOS Domain & Scheduling Attributes
    domain: Mapped[str] = mapped_column(String(50), nullable=False, default="work")
    project_tag: Mapped[Optional[str]] = mapped_column(String(100), nullable=True, default="General")
    ritual_time: Mapped[str] = mapped_column(String(20), nullable=False, default="anytime")
    schedule_bucket: Mapped[str] = mapped_column(String(20), nullable=False, default="today")
    show_on_today_view: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_daily_goal: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_routine: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_priority: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    due_date: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    time_slot: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    is_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    checklist: Mapped[Optional[list[dict[str, Any]]]] = mapped_column(JSON, nullable=True, default=list)

    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=datetime.now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=datetime.now, onupdate=datetime.now
    )

    # Relationships
    owner: Mapped["User"] = relationship("User", back_populates="tasks")
