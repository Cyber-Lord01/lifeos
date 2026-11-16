from datetime import datetime
from typing import TYPE_CHECKING, List, Optional
from sqlalchemy import Boolean, DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.ai_action_confirmation import AIActionConfirmation
    from app.models.ai_permission import UserAIPermission
    from app.models.calendar_event import CalendarEvent
    from app.models.finance import (
        FinanceBill,
        FinanceBudget,
        FinanceSubscription,
        FinanceTransaction,
    )
    from app.models.task import Task
    from app.models.refresh_token import RefreshToken
    from app.models.user_preference import UserPreference


class User(Base):
    """
    SQLAlchemy ORM model representing a registered LifeOS user.
    """
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(
        Integer, primary_key=True, index=True, autoincrement=True
    )
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(
        String(255), unique=True, index=True, nullable=False
    )
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.now, onupdate=datetime.now, nullable=False
    )

    # Relationships
    tasks: Mapped[List["Task"]] = relationship(
        "Task",
        back_populates="owner",
        cascade="all, delete-orphan",
    )
    calendar_events: Mapped[List["CalendarEvent"]] = relationship(
        "CalendarEvent",
        back_populates="owner",
        cascade="all, delete-orphan",
    )
    finance_transactions: Mapped[List["FinanceTransaction"]] = relationship(
        "FinanceTransaction",
        back_populates="owner",
        cascade="all, delete-orphan",
    )
    finance_bills: Mapped[List["FinanceBill"]] = relationship(
        "FinanceBill",
        back_populates="owner",
        cascade="all, delete-orphan",
    )
    finance_subscriptions: Mapped[List["FinanceSubscription"]] = relationship(
        "FinanceSubscription",
        back_populates="owner",
        cascade="all, delete-orphan",
    )
    finance_budgets: Mapped[List["FinanceBudget"]] = relationship(
        "FinanceBudget",
        back_populates="owner",
        cascade="all, delete-orphan",
    )
    refresh_tokens: Mapped[List["RefreshToken"]] = relationship(
        "RefreshToken",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    ai_permission: Mapped[Optional["UserAIPermission"]] = relationship(
        "UserAIPermission",
        back_populates="user",
        uselist=False,
        cascade="all, delete-orphan",
    )
    ai_action_confirmations: Mapped[list["AIActionConfirmation"]] = relationship(
        "AIActionConfirmation",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    preference: Mapped[Optional["UserPreference"]] = relationship(
        "UserPreference",
        back_populates="user",
        uselist=False,
        cascade="all, delete-orphan",
    )
