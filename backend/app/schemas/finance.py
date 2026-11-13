from datetime import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import re
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

_MONTH_KEY_PATTERN = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _validate_decimal_amount(
    value,
    *,
    allow_zero: bool = False,
    field_name: str = "amount",
) -> Optional[Decimal]:
    """Validate and normalize monetary input to 2 decimal places using Decimal."""
    if value is None:
        return None
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must be a valid monetary number")
    try:
        dec = Decimal(str(value))
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(f"{field_name} must be a valid monetary number") from exc

    if not dec.is_finite():
        raise ValueError(f"{field_name} must be finite")
    if allow_zero:
        if dec < Decimal("0"):
            raise ValueError(f"{field_name} must be zero or positive")
    else:
        if dec <= Decimal("0"):
            raise ValueError(f"{field_name} must be greater than zero")

    return dec.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _validate_currency(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip().upper()
    if not cleaned or len(cleaned) > 10 or not cleaned.isalpha():
        raise ValueError("currency must be an alphabetic currency code (e.g. USD)")
    return cleaned


def _validate_month_key(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    if cleaned == "":
        return None
    if not _MONTH_KEY_PATTERN.match(cleaned):
        raise ValueError("month_key must match YYYY-MM format")
    return cleaned


# ---------------------------------------------------------------------------
# Transactions
# ---------------------------------------------------------------------------


class TransactionBase(BaseModel):
    client_id: Optional[str] = Field(None, min_length=1, max_length=100)
    title: str = Field(..., min_length=1, max_length=160)
    merchant: Optional[str] = Field(None, max_length=160)
    subtitle: Optional[str] = Field(None, max_length=200)
    badge_label: Optional[str] = Field(None, max_length=60)
    amount: Decimal = Field(..., description="Positive monetary amount")
    currency: str = Field(default="USD", max_length=10)
    category: str = Field(default="General", min_length=1, max_length=80)
    transaction_type: Literal["debit", "credit"] = Field(default="debit")
    date: str = Field(default="Today, Just now", min_length=1, max_length=60)
    month_key: Optional[str] = Field(None, max_length=7)
    week_bucket: Optional[int] = Field(None, ge=1, le=4)
    icon_name: Optional[
        Literal["cart", "salary", "coffee", "car", "bolt", "home", "sparkles"]
    ] = None
    is_today: bool = Field(default=False)
    is_cycle_aggregate: bool = Field(default=False)
    linked_bill_id: Optional[str] = Field(None, max_length=100)

    @field_validator("title", "category", "date")
    @classmethod
    def strip_required_text(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Field cannot be empty")
        return cleaned

    @field_validator("amount", mode="before")
    @classmethod
    def check_amount(cls, v) -> Decimal:
        validated = _validate_decimal_amount(v, allow_zero=False, field_name="amount")
        assert validated is not None
        return validated

    @field_validator("currency")
    @classmethod
    def check_currency(cls, v: str) -> str:
        validated = _validate_currency(v)
        assert validated is not None
        return validated

    @field_validator("month_key")
    @classmethod
    def check_month_key(cls, v: Optional[str]) -> Optional[str]:
        return _validate_month_key(v)


class TransactionCreate(TransactionBase):
    pass


class TransactionUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=160)
    merchant: Optional[str] = Field(None, max_length=160)
    subtitle: Optional[str] = Field(None, max_length=200)
    badge_label: Optional[str] = Field(None, max_length=60)
    amount: Optional[Decimal] = None
    currency: Optional[str] = Field(None, max_length=10)
    category: Optional[str] = Field(None, min_length=1, max_length=80)
    transaction_type: Optional[Literal["debit", "credit"]] = None
    date: Optional[str] = Field(None, min_length=1, max_length=60)
    month_key: Optional[str] = Field(None, max_length=7)
    week_bucket: Optional[int] = Field(None, ge=1, le=4)
    icon_name: Optional[
        Literal["cart", "salary", "coffee", "car", "bolt", "home", "sparkles"]
    ] = None
    is_today: Optional[bool] = None
    is_cycle_aggregate: Optional[bool] = None
    linked_bill_id: Optional[str] = Field(None, max_length=100)

    @field_validator("amount", mode="before")
    @classmethod
    def check_amount(cls, v) -> Optional[Decimal]:
        return _validate_decimal_amount(v, allow_zero=False, field_name="amount")

    @field_validator("currency")
    @classmethod
    def check_currency(cls, v: Optional[str]) -> Optional[str]:
        return _validate_currency(v)

    @field_validator("month_key")
    @classmethod
    def check_month_key(cls, v: Optional[str]) -> Optional[str]:
        return _validate_month_key(v)


class TransactionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    client_id: str
    title: str
    merchant: Optional[str] = None
    subtitle: Optional[str] = None
    badge_label: Optional[str] = None
    amount: float
    currency: str
    category: str
    transaction_type: Literal["debit", "credit"]
    date: str
    month_key: Optional[str] = None
    week_bucket: Optional[int] = None
    icon_name: Optional[str] = None
    is_today: bool
    is_cycle_aggregate: bool
    linked_bill_id: Optional[str] = None
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------------------
# Bills
# ---------------------------------------------------------------------------


class BillBase(BaseModel):
    client_id: Optional[str] = Field(None, min_length=1, max_length=100)
    merchant: str = Field(..., min_length=1, max_length=160)
    amount: Decimal = Field(..., description="Positive bill amount")
    currency: str = Field(default="USD", max_length=10)
    due_date: str = Field(..., min_length=1, max_length=60)
    due_badge_label: Optional[str] = Field(None, max_length=60)
    is_due_tomorrow: bool = Field(default=False)
    is_auto_pay: bool = Field(default=False)
    payment_method_label: Optional[str] = Field(None, max_length=60)
    category: Literal["utilities", "software", "fitness", "lifestyle"] = Field(
        default="utilities"
    )
    is_paid: bool = Field(default=False)
    paid_at: Optional[datetime] = None
    is_subscription: bool = Field(default=False)
    cycle_interval: Optional[Literal["monthly", "yearly"]] = None
    icon_name: Optional[str] = Field(None, max_length=30)

    @field_validator("merchant", "due_date")
    @classmethod
    def strip_required_text(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Field cannot be empty")
        return cleaned

    @field_validator("amount", mode="before")
    @classmethod
    def check_amount(cls, v) -> Decimal:
        validated = _validate_decimal_amount(v, allow_zero=False, field_name="amount")
        assert validated is not None
        return validated

    @field_validator("currency")
    @classmethod
    def check_currency(cls, v: str) -> str:
        validated = _validate_currency(v)
        assert validated is not None
        return validated


class BillCreate(BillBase):
    pass


class BillUpdate(BaseModel):
    merchant: Optional[str] = Field(None, min_length=1, max_length=160)
    amount: Optional[Decimal] = None
    currency: Optional[str] = Field(None, max_length=10)
    due_date: Optional[str] = Field(None, min_length=1, max_length=60)
    due_badge_label: Optional[str] = Field(None, max_length=60)
    is_due_tomorrow: Optional[bool] = None
    is_auto_pay: Optional[bool] = None
    payment_method_label: Optional[str] = Field(None, max_length=60)
    category: Optional[Literal["utilities", "software", "fitness", "lifestyle"]] = None
    is_paid: Optional[bool] = None
    paid_at: Optional[datetime] = None
    is_subscription: Optional[bool] = None
    cycle_interval: Optional[Literal["monthly", "yearly"]] = None
    icon_name: Optional[str] = Field(None, max_length=30)

    @field_validator("amount", mode="before")
    @classmethod
    def check_amount(cls, v) -> Optional[Decimal]:
        return _validate_decimal_amount(v, allow_zero=False, field_name="amount")

    @field_validator("currency")
    @classmethod
    def check_currency(cls, v: Optional[str]) -> Optional[str]:
        return _validate_currency(v)


class BillResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    client_id: str
    merchant: str
    amount: float
    currency: str
    due_date: str
    due_badge_label: Optional[str] = None
    is_due_tomorrow: bool
    is_auto_pay: bool
    payment_method_label: Optional[str] = None
    category: str
    is_paid: bool
    paid_at: Optional[datetime] = None
    is_subscription: bool
    cycle_interval: Optional[str] = None
    icon_name: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class BillPayResponse(BaseModel):
    bill: BillResponse
    transaction: Optional[TransactionResponse] = None
    already_paid: bool = False


# ---------------------------------------------------------------------------
# Subscriptions
# ---------------------------------------------------------------------------


class SubscriptionBase(BaseModel):
    client_id: Optional[str] = Field(None, min_length=1, max_length=100)
    name: str = Field(..., min_length=1, max_length=160)
    price_label: Optional[str] = Field(None, max_length=60)
    monthly_cost: Decimal = Field(..., description="Monthly normalized subscription cost")
    currency: str = Field(default="USD", max_length=10)
    icon_type: Literal["audio", "movie", "bot", "cloud"] = Field(default="cloud")
    tone: Literal["neutral", "coral", "lavender"] = Field(default="neutral")
    is_active: bool = Field(default=True)
    cycle_interval: Literal["monthly", "yearly"] = Field(default="monthly")
    billing_period_cost: Optional[Decimal] = None

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("name cannot be empty")
        return cleaned

    @field_validator("monthly_cost", mode="before")
    @classmethod
    def check_monthly_cost(cls, v) -> Decimal:
        validated = _validate_decimal_amount(
            v, allow_zero=True, field_name="monthly_cost"
        )
        assert validated is not None
        return validated

    @field_validator("billing_period_cost", mode="before")
    @classmethod
    def check_period_cost(cls, v) -> Optional[Decimal]:
        return _validate_decimal_amount(
            v, allow_zero=True, field_name="billing_period_cost"
        )

    @field_validator("currency")
    @classmethod
    def check_currency(cls, v: str) -> str:
        validated = _validate_currency(v)
        assert validated is not None
        return validated


class SubscriptionCreate(SubscriptionBase):
    pass


class SubscriptionUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=160)
    price_label: Optional[str] = Field(None, max_length=60)
    monthly_cost: Optional[Decimal] = None
    currency: Optional[str] = Field(None, max_length=10)
    icon_type: Optional[Literal["audio", "movie", "bot", "cloud"]] = None
    tone: Optional[Literal["neutral", "coral", "lavender"]] = None
    is_active: Optional[bool] = None
    cycle_interval: Optional[Literal["monthly", "yearly"]] = None
    billing_period_cost: Optional[Decimal] = None

    @field_validator("monthly_cost", mode="before")
    @classmethod
    def check_monthly_cost(cls, v) -> Optional[Decimal]:
        return _validate_decimal_amount(
            v, allow_zero=True, field_name="monthly_cost"
        )

    @field_validator("billing_period_cost", mode="before")
    @classmethod
    def check_period_cost(cls, v) -> Optional[Decimal]:
        return _validate_decimal_amount(
            v, allow_zero=True, field_name="billing_period_cost"
        )

    @field_validator("currency")
    @classmethod
    def check_currency(cls, v: Optional[str]) -> Optional[str]:
        return _validate_currency(v)


class SubscriptionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    client_id: str
    name: str
    price_label: Optional[str] = None
    monthly_cost: float
    currency: str
    icon_type: str
    tone: str
    is_active: bool
    cycle_interval: str
    billing_period_cost: Optional[float] = None
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------------------
# Budgets
# ---------------------------------------------------------------------------


class BudgetBase(BaseModel):
    client_id: Optional[str] = Field(None, min_length=1, max_length=100)
    name: str = Field(default="Monthly Spend Target", min_length=1, max_length=120)
    limit_amount: Decimal = Field(..., description="Budget cap (>= 0)")
    currency: str = Field(default="USD", max_length=10)
    period: Literal["monthly", "weekly", "yearly"] = Field(default="monthly")
    month_key: Optional[str] = Field(None, max_length=7)
    category: Optional[str] = Field(None, max_length=80)

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("name cannot be empty")
        return cleaned

    @field_validator("limit_amount", mode="before")
    @classmethod
    def check_limit_amount(cls, v) -> Decimal:
        validated = _validate_decimal_amount(
            v, allow_zero=True, field_name="limit_amount"
        )
        assert validated is not None
        return validated

    @field_validator("currency")
    @classmethod
    def check_currency(cls, v: str) -> str:
        validated = _validate_currency(v)
        assert validated is not None
        return validated

    @field_validator("month_key")
    @classmethod
    def check_month_key(cls, v: Optional[str]) -> Optional[str]:
        return _validate_month_key(v)


class BudgetCreate(BudgetBase):
    pass


class BudgetUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=120)
    limit_amount: Optional[Decimal] = None
    currency: Optional[str] = Field(None, max_length=10)
    period: Optional[Literal["monthly", "weekly", "yearly"]] = None
    month_key: Optional[str] = Field(None, max_length=7)
    category: Optional[str] = Field(None, max_length=80)

    @field_validator("limit_amount", mode="before")
    @classmethod
    def check_limit_amount(cls, v) -> Optional[Decimal]:
        return _validate_decimal_amount(
            v, allow_zero=True, field_name="limit_amount"
        )

    @field_validator("currency")
    @classmethod
    def check_currency(cls, v: Optional[str]) -> Optional[str]:
        return _validate_currency(v)

    @field_validator("month_key")
    @classmethod
    def check_month_key(cls, v: Optional[str]) -> Optional[str]:
        return _validate_month_key(v)


class BudgetResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    client_id: str
    name: str
    limit_amount: float
    currency: str
    period: str
    month_key: Optional[str] = None
    category: Optional[str] = None
    spent_amount: float = 0.0
    remaining_amount: float = 0.0
    utilization_percentage: int = 0
    is_over_budget: bool = False
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------------------
# Financial Summary & Unified Sync
# ---------------------------------------------------------------------------


class CategorySummaryItem(BaseModel):
    category: str
    debit_total: float
    credit_total: float
    transaction_count: int


class FinanceSummaryResponse(BaseModel):
    month_key: Optional[str] = None
    total_income: float
    total_spending: float
    net_balance: float
    today_spending: float
    budget_limit: float
    remaining_budget: float
    budget_utilization_percentage: int
    is_over_budget: bool
    weekly_spending: List[float]
    weekly_average: float
    category_breakdown: List[CategorySummaryItem]
    unpaid_bills_count: int
    unpaid_bills_total: float
    paid_bills_count: int
    active_subscriptions_count: int
    monthly_subscriptions_total: float


class FinanceSyncRequest(BaseModel):
    transactions: List[TransactionCreate] = Field(default_factory=list)
    deleted_transaction_client_ids: List[str] = Field(default_factory=list)

    bills: List[BillCreate] = Field(default_factory=list)
    deleted_bill_client_ids: List[str] = Field(default_factory=list)

    subscriptions: List[SubscriptionCreate] = Field(default_factory=list)
    deleted_subscription_client_ids: List[str] = Field(default_factory=list)

    budgets: List[BudgetCreate] = Field(default_factory=list)
    deleted_budget_client_ids: List[str] = Field(default_factory=list)


class FinanceSyncResponse(BaseModel):
    transactions: List[TransactionResponse]
    deleted_transaction_client_ids: List[str] = Field(default_factory=list)

    bills: List[BillResponse]
    deleted_bill_client_ids: List[str] = Field(default_factory=list)

    subscriptions: List[SubscriptionResponse]
    deleted_subscription_client_ids: List[str] = Field(default_factory=list)

    budgets: List[BudgetResponse]
    deleted_budget_client_ids: List[str] = Field(default_factory=list)
