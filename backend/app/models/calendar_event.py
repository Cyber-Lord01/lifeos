import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Optional
from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.user import User


class CalendarEvent(Base):
    """
    SQLAlchemy ORM model representing a LifeOS calendar event owned by a user.
    Preserves a permanent client-generated identifier (`client_id`) keyed per user
    for idempotent offline synchronization.
    """

    __tablename__ = "calendar_events"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "client_id",
            name="uq_calendar_events_user_client_id",
        ),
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

    title: Mapped[str] = mapped_column(String(160), nullable=False)
    calendar_title: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    # ISO YYYY-MM-DD date string keeps Month/Week/Day filtering timezone-safe
    date: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    start_time: Mapped[str] = mapped_column(String(20), nullable=False)
    end_time: Mapped[str] = mapped_column(String(20), nullable=False)
    display_start_time: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    display_end_time: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    duration_minutes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    category: Mapped[str] = mapped_column(String(30), nullable=False, default="work")
    tag_label: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)

    location: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    room_label: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    header_right_label: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    footer_left_label: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    footer_right_label: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)

    has_video_call: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    video_provider: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)

    attendees: Mapped[Optional[list[str]]] = mapped_column(
        JSON, nullable=True, default=list
    )
    attendee_avatars: Mapped[Optional[list[str]]] = mapped_column(
        JSON, nullable=True, default=list
    )
    extra_attendees_count: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    is_deep_work: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    focus_mode_on: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_tennis_habit: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=datetime.now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=datetime.now, onupdate=datetime.now
    )

    owner: Mapped["User"] = relationship("User", back_populates="calendar_events")
