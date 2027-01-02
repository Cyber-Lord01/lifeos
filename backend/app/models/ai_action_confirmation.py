from datetime import datetime, timezone
import secrets
from typing import TYPE_CHECKING, Final, Optional

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import TypeDecorator

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.user import User

ACTION_TYPE_CREATE_TASK: Final[str] = "create_task"
ACTION_TYPE_UPDATE_TASK: Final[str] = "update_task"
ACTION_TYPE_COMPLETE_TASK: Final[str] = "complete_task"
ACTION_TYPE_CREATE_CALENDAR_EVENT: Final[str] = "create_calendar_event"
ACTION_TYPE_UPDATE_CALENDAR_EVENT: Final[str] = "update_calendar_event"
ACTION_TYPE_DELETE_CALENDAR_EVENT: Final[str] = "delete_calendar_event"
ACTION_TYPE_DRAFT_MESSAGE: Final[str] = "draft_message"
ACTION_TYPE_CREATE_FINANCE_TRANSACTION: Final[str] = "create_finance_transaction"
ACTION_TYPE_CREATE_FINANCE_BILL: Final[str] = "create_finance_bill"
ACTION_TYPE_CREATE_FINANCE_SUBSCRIPTION: Final[str] = "create_finance_subscription"
ALLOWED_ACTION_TYPES: Final[frozenset[str]] = frozenset(
    {
        ACTION_TYPE_CREATE_TASK,
        ACTION_TYPE_UPDATE_TASK,
        ACTION_TYPE_COMPLETE_TASK,
        ACTION_TYPE_CREATE_CALENDAR_EVENT,
        ACTION_TYPE_UPDATE_CALENDAR_EVENT,
        ACTION_TYPE_DELETE_CALENDAR_EVENT,
        ACTION_TYPE_DRAFT_MESSAGE,
        ACTION_TYPE_CREATE_FINANCE_TRANSACTION,
        ACTION_TYPE_CREATE_FINANCE_BILL,
        ACTION_TYPE_CREATE_FINANCE_SUBSCRIPTION,
    }
)

ACTION_STATUS_PENDING: Final[str] = "pending"
ACTION_STATUS_EXECUTING: Final[str] = "executing"
ACTION_STATUS_EXECUTED: Final[str] = "executed"
ACTION_STATUS_CANCELLED: Final[str] = "cancelled"
ACTION_STATUS_EXPIRED: Final[str] = "expired"
VALID_ACTION_STATUSES: Final[frozenset[str]] = frozenset(
    {
        ACTION_STATUS_PENDING,
        ACTION_STATUS_EXECUTING,
        ACTION_STATUS_EXECUTED,
        ACTION_STATUS_CANCELLED,
        ACTION_STATUS_EXPIRED,
    }
)


def utc_now() -> datetime:
    """Return the current timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


def ensure_utc(value: datetime) -> datetime:
    """Normalize a datetime to timezone-aware UTC (interpreting naive timestamps as UTC)."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def generate_server_action_id() -> str:
    """Generate a server-owned, cryptographically unpredictable public action identifier."""
    return f"act_{secrets.token_urlsafe(24)}"


class UTCDateTime(TypeDecorator):
    """Stores UTC datetimes consistently on SQLite while returning timezone-aware UTC datetimes."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: Optional[datetime], dialect) -> Optional[datetime]:
        if value is None:
            return None
        normalized = ensure_utc(value)
        if dialect.name == "sqlite":
            return normalized.replace(tzinfo=None)
        return normalized

    def process_result_value(self, value: Optional[datetime], dialect) -> Optional[datetime]:
        if value is None:
            return None
        return ensure_utc(value)


class AIActionConfirmation(Base):
    """
    Persistent, single-use confirmation record for server-proposed AI write operations.

    Binds each pending action strictly to its owning user, normalized canonical payload,
    and SHA-256 payload digest so neither the AI model nor the client can mutate or replay
    the operation upon confirmation.
    """

    __tablename__ = "ai_action_confirmations"
    __table_args__ = (
        UniqueConstraint("action_id", name="uq_ai_action_confirmations_action_id"),
        Index("ix_ai_action_confirmations_user_action", "user_id", "action_id"),
        Index("ix_ai_action_confirmations_user_status", "user_id", "status"),
        CheckConstraint(
            "action_type IN ('create_task', 'update_task', 'complete_task', 'create_calendar_event', 'update_calendar_event', 'delete_calendar_event', 'draft_message', 'create_finance_transaction', 'create_finance_bill', 'create_finance_subscription')",
            name="ck_ai_action_confirmations_action_type",
        ),
        CheckConstraint(
            "status IN ('pending', 'executing', 'executed', 'cancelled', 'expired')",
            name="ck_ai_action_confirmations_status",
        ),
    )

    id: Mapped[int] = mapped_column(
        Integer, primary_key=True, index=True, autoincrement=True
    )
    action_id: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        index=True,
        default=generate_server_action_id,
    )
    user_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    action_type: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=ACTION_STATUS_PENDING,
        server_default=ACTION_STATUS_PENDING,
        index=True,
    )
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    payload_hash: Mapped[str] = mapped_column(String(64), nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime,
        nullable=False,
        default=utc_now,
    )
    expires_at: Mapped[datetime] = mapped_column(
        UTCDateTime,
        nullable=False,
        index=True,
    )
    confirmed_at: Mapped[Optional[datetime]] = mapped_column(
        UTCDateTime,
        nullable=True,
        default=None,
    )
    executed_entity_client_id: Mapped[Optional[str]] = mapped_column(
        String(100),
        nullable=True,
        index=True,
        default=None,
    )

    # Relationships
    user: Mapped["User"] = relationship(
        "User", back_populates="ai_action_confirmations"
    )
