import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.user import User


class FinanceTransaction(Base):
    """
    SQLAlchemy ORM model representing a financial transaction (debit/credit)
    owned by an authenticated LifeOS user.

    Stores monetary amounts in integer minor units (`amount_cents`) to avoid
    IEEE-754 floating-point drift across aggregations.
    """

    __tablename__ = "finance_transactions"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "client_id",
            name="uq_finance_transactions_user_client_id",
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
    merchant: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    subtitle: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    badge_label: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)

    amount_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(10), nullable=False, default="USD")
    category: Mapped[str] = mapped_column(String(80), nullable=False, default="General", index=True)
    transaction_type: Mapped[str] = mapped_column(
        String(10), nullable=False, default="debit", index=True
    )

    date: Mapped[str] = mapped_column(String(60), nullable=False, default="Today, Just now")
    month_key: Mapped[Optional[str]] = mapped_column(String(7), nullable=True, index=True)
    week_bucket: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    icon_name: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)

    is_today: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_cycle_aggregate: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    linked_bill_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True, index=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=datetime.now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=datetime.now, onupdate=datetime.now
    )

    owner: Mapped["User"] = relationship("User", back_populates="finance_transactions")


class FinanceBill(Base):
    """
    SQLAlchemy ORM model representing an upcoming or paid bill commitment.
    """

    __tablename__ = "finance_bills"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "client_id",
            name="uq_finance_bills_user_client_id",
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

    merchant: Mapped[str] = mapped_column(String(160), nullable=False)
    amount_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(10), nullable=False, default="USD")

    due_date: Mapped[str] = mapped_column(String(60), nullable=False)
    due_badge_label: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    is_due_tomorrow: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_auto_pay: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    payment_method_label: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)

    category: Mapped[str] = mapped_column(String(30), nullable=False, default="utilities")
    is_paid: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    paid_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    is_subscription: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    cycle_interval: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    icon_name: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=datetime.now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=datetime.now, onupdate=datetime.now
    )

    owner: Mapped["User"] = relationship("User", back_populates="finance_bills")


class FinanceSubscription(Base):
    """
    SQLAlchemy ORM model representing a recurring subscription service.
    """

    __tablename__ = "finance_subscriptions"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "client_id",
            name="uq_finance_subscriptions_user_client_id",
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

    name: Mapped[str] = mapped_column(String(160), nullable=False)
    price_label: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    monthly_cost_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(10), nullable=False, default="USD")

    icon_type: Mapped[str] = mapped_column(String(20), nullable=False, default="cloud")
    tone: Mapped[str] = mapped_column(String(20), nullable=False, default="neutral")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, index=True)

    cycle_interval: Mapped[str] = mapped_column(String(20), nullable=False, default="monthly")
    billing_period_cost_cents: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=datetime.now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=datetime.now, onupdate=datetime.now
    )

    owner: Mapped["User"] = relationship("User", back_populates="finance_subscriptions")


class FinanceBudget(Base):
    """
    SQLAlchemy ORM model representing a user's spending budget target
    (overall monthly default, period-specific, or category-specific).
    """

    __tablename__ = "finance_budgets"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "client_id",
            name="uq_finance_budgets_user_client_id",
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

    name: Mapped[str] = mapped_column(String(120), nullable=False, default="Monthly Spend Target")
    limit_amount_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(10), nullable=False, default="USD")
    period: Mapped[str] = mapped_column(String(20), nullable=False, default="monthly")
    month_key: Mapped[Optional[str]] = mapped_column(String(7), nullable=True, index=True)
    category: Mapped[Optional[str]] = mapped_column(String(80), nullable=True, index=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=datetime.now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, default=datetime.now, onupdate=datetime.now
    )

    owner: Mapped["User"] = relationship("User", back_populates="finance_budgets")
