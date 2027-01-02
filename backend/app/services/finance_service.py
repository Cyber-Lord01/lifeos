from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP
from typing import Iterable, List, Optional

from app.models.finance import (
    FinanceBill,
    FinanceBudget,
    FinanceSubscription,
    FinanceTransaction,
)
from app.schemas.finance import (
    BillResponse,
    BudgetResponse,
    CategorySummaryItem,
    FinanceSummaryResponse,
    SubscriptionResponse,
    TransactionResponse,
)

_CENTS_FACTOR = Decimal("100")
_CENT = Decimal("0.01")


def decimal_to_cents(amount: Decimal) -> int:
    """Convert a validated Decimal monetary amount into exact integer cents."""
    quantized = amount.quantize(_CENT, rounding=ROUND_HALF_UP)
    return int(quantized * _CENTS_FACTOR)


def cents_to_float(cents: int) -> float:
    """Convert integer cents to a 2-decimal rounded float for JSON responses."""
    return float((Decimal(cents) / _CENTS_FACTOR).quantize(_CENT, rounding=ROUND_HALF_UP))


def _compute_utilization_percentage(spent_cents: int, limit_cents: int) -> int:
    if limit_cents > 0:
        pct = (Decimal(spent_cents) * Decimal(100) / Decimal(limit_cents)).quantize(
            Decimal("1"), rounding=ROUND_HALF_UP
        )
        return int(pct)
    return 100 if spent_cents > 0 else 0


def transaction_to_response(tx: FinanceTransaction) -> TransactionResponse:
    return TransactionResponse(
        id=tx.id,
        user_id=tx.user_id,
        client_id=tx.client_id,
        title=tx.title,
        merchant=tx.merchant,
        subtitle=tx.subtitle,
        badge_label=tx.badge_label,
        amount=cents_to_float(tx.amount_cents),
        currency=tx.currency,
        category=tx.category,
        transaction_type="credit" if tx.transaction_type == "credit" else "debit",
        date=tx.date,
        month_key=tx.month_key,
        week_bucket=tx.week_bucket,
        icon_name=tx.icon_name,
        is_today=tx.is_today,
        is_cycle_aggregate=tx.is_cycle_aggregate,
        linked_bill_id=tx.linked_bill_id,
        created_at=tx.created_at,
        updated_at=tx.updated_at,
    )


def bill_to_response(bill: FinanceBill) -> BillResponse:
    return BillResponse(
        id=bill.id,
        user_id=bill.user_id,
        client_id=bill.client_id,
        merchant=bill.merchant,
        amount=cents_to_float(bill.amount_cents),
        currency=bill.currency,
        due_date=bill.due_date,
        due_badge_label=bill.due_badge_label,
        is_due_tomorrow=bill.is_due_tomorrow,
        is_auto_pay=bill.is_auto_pay,
        payment_method_label=bill.payment_method_label,
        category=bill.category,
        is_paid=bill.is_paid,
        paid_at=bill.paid_at,
        is_subscription=bill.is_subscription,
        cycle_interval=bill.cycle_interval,
        icon_name=bill.icon_name,
        created_at=bill.created_at,
        updated_at=bill.updated_at,
    )


def subscription_to_response(sub: FinanceSubscription) -> SubscriptionResponse:
    return SubscriptionResponse(
        id=sub.id,
        user_id=sub.user_id,
        client_id=sub.client_id,
        name=sub.name,
        price_label=sub.price_label,
        monthly_cost=cents_to_float(sub.monthly_cost_cents),
        currency=sub.currency,
        icon_type=sub.icon_type,
        tone=sub.tone,
        is_active=sub.is_active,
        cycle_interval=sub.cycle_interval,
        billing_period_cost=(
            cents_to_float(sub.billing_period_cost_cents)
            if sub.billing_period_cost_cents is not None
            else None
        ),
        created_at=sub.created_at,
        updated_at=sub.updated_at,
    )


def budget_to_response(
    budget: FinanceBudget,
    transactions: Iterable[FinanceTransaction],
    *,
    month_key_override: Optional[str] = None,
) -> BudgetResponse:
    """Serialize a FinanceBudget enriched with exact spent/remaining/utilization metrics."""
    effective_month = budget.month_key or month_key_override
    category_filter = budget.category.strip().lower() if budget.category else None

    spent_cents = 0
    for tx in transactions:
        if tx.transaction_type != "debit":
            continue
        if effective_month and tx.month_key != effective_month:
            continue
        if category_filter and tx.category.strip().lower() != category_filter:
            continue
        spent_cents += tx.amount_cents

    limit_cents = budget.limit_amount_cents
    remaining_cents = limit_cents - spent_cents
    is_over = remaining_cents < 0 or (limit_cents == 0 and spent_cents > 0)

    return BudgetResponse(
        id=budget.id,
        user_id=budget.user_id,
        client_id=budget.client_id,
        name=budget.name,
        limit_amount=cents_to_float(limit_cents),
        currency=budget.currency,
        period=budget.period,
        month_key=budget.month_key,
        category=budget.category,
        spent_amount=cents_to_float(spent_cents),
        remaining_amount=cents_to_float(remaining_cents),
        utilization_percentage=_compute_utilization_percentage(spent_cents, limit_cents),
        is_over_budget=is_over,
        created_at=budget.created_at,
        updated_at=budget.updated_at,
    )


def compute_finance_summary(
    *,
    transactions: List[FinanceTransaction],
    bills: List[FinanceBill],
    subscriptions: List[FinanceSubscription],
    budgets: List[FinanceBudget],
    month_key: Optional[str] = None,
) -> FinanceSummaryResponse:
    """
    Calculate exact monthly/overall financial metrics in integer minor units.
    Mirrors frontend `calculateMonthlyFinancials` and `calculateSubscriptionsSummary`
    while remaining completely free of IEEE-754 floating-point drift.
    """
    scoped_tx = (
        [tx for tx in transactions if tx.month_key == month_key]
        if month_key
        else list(transactions)
    )

    total_spending_cents = 0
    total_income_cents = 0
    today_spending_cents = 0
    weekly_buckets_cents = [0, 0, 0, 0]
    category_acc: dict[str, dict[str, int]] = defaultdict(
        lambda: {"debit_cents": 0, "credit_cents": 0, "count": 0}
    )

    for tx in scoped_tx:
        entry = category_acc[tx.category]
        entry["count"] += 1
        if tx.transaction_type == "debit":
            total_spending_cents += tx.amount_cents
            entry["debit_cents"] += tx.amount_cents
            if tx.is_today:
                today_spending_cents += tx.amount_cents
            if tx.week_bucket in (1, 2, 3, 4):
                weekly_buckets_cents[tx.week_bucket - 1] += tx.amount_cents
        else:
            total_income_cents += tx.amount_cents
            entry["credit_cents"] += tx.amount_cents

    net_balance_cents = total_income_cents - total_spending_cents

    # Resolve applicable overall budget:
    # 1. Exact (month_key, category=None) match
    # 2. Global monthly target (`budget-monthly-default` or month_key=None, category=None)
    overall_budget: Optional[FinanceBudget] = None
    if month_key:
        overall_budget = next(
            (
                b
                for b in budgets
                if b.month_key == month_key and not b.category
            ),
            None,
        )
    if overall_budget is None:
        overall_budget = next(
            (
                b
                for b in budgets
                if (b.client_id == "budget-monthly-default" or (not b.month_key and not b.category))
            ),
            None,
        )

    budget_limit_cents = overall_budget.limit_amount_cents if overall_budget else 0
    remaining_budget_cents = budget_limit_cents - total_spending_cents
    is_over_budget = (
        remaining_budget_cents < 0
        or (budget_limit_cents == 0 and total_spending_cents > 0)
    )

    weekly_average_cents = int(
        (Decimal(sum(weekly_buckets_cents)) / Decimal(4)).quantize(
            Decimal("1"), rounding=ROUND_HALF_UP
        )
    )

    category_breakdown = [
        CategorySummaryItem(
            category=cat,
            debit_total=cents_to_float(vals["debit_cents"]),
            credit_total=cents_to_float(vals["credit_cents"]),
            transaction_count=vals["count"],
        )
        for cat, vals in sorted(
            category_acc.items(),
            key=lambda item: (-item[1]["debit_cents"], item[0].lower()),
        )
    ]

    unpaid_bills = [b for b in bills if not b.is_paid]
    paid_bills_count = len(bills) - len(unpaid_bills)
    unpaid_bills_total_cents = sum(b.amount_cents for b in unpaid_bills)

    active_subs = [s for s in subscriptions if s.is_active]
    monthly_subs_total_cents = sum(s.monthly_cost_cents for s in active_subs)

    return FinanceSummaryResponse(
        month_key=month_key,
        total_income=cents_to_float(total_income_cents),
        total_spending=cents_to_float(total_spending_cents),
        net_balance=cents_to_float(net_balance_cents),
        today_spending=cents_to_float(today_spending_cents),
        budget_limit=cents_to_float(budget_limit_cents),
        remaining_budget=cents_to_float(remaining_budget_cents),
        budget_utilization_percentage=_compute_utilization_percentage(
            total_spending_cents, budget_limit_cents
        ),
        is_over_budget=is_over_budget,
        weekly_spending=[cents_to_float(c) for c in weekly_buckets_cents],
        weekly_average=cents_to_float(weekly_average_cents),
        category_breakdown=category_breakdown,
        unpaid_bills_count=len(unpaid_bills),
        unpaid_bills_total=cents_to_float(unpaid_bills_total_cents),
        paid_bills_count=paid_bills_count,
        active_subscriptions_count=len(active_subs),
        monthly_subscriptions_total=cents_to_float(monthly_subs_total_cents),
    )


def get_ai_finance_summary(
    db,
    user_id: int,
    *,
    include_recent_categories: bool = True,
    include_bills: bool = True,
    transaction_limit: int = 100,
    bill_limit: int = 20,
    subscription_limit: int = 20,
) -> dict:
    """Return a bounded, user-scoped read-only financial summary for AI tool handlers."""
    txns = (
        db.query(FinanceTransaction)
        .filter(FinanceTransaction.user_id == user_id)
        .order_by(FinanceTransaction.created_at.desc())
        .limit(transaction_limit)
        .all()
    )
    currency = txns[0].currency if txns else "USD"
    total_spent_cents = sum(t.amount_cents for t in txns if t.transaction_type == "debit")
    total_income_cents = sum(t.amount_cents for t in txns if t.transaction_type == "credit")

    category_totals: dict[str, int] = {}
    if include_recent_categories:
        for t in txns:
            if t.transaction_type == "debit":
                cat = t.category or "General"
                category_totals[cat] = category_totals.get(cat, 0) + t.amount_cents
    top_categories = [
        {"category": k, "amount": cents_to_float(v)}
        for k, v in sorted(category_totals.items(), key=lambda kv: kv[1], reverse=True)[:5]
    ]

    upcoming_bills: list[dict] = []
    if include_bills:
        bills = (
            db.query(FinanceBill)
            .filter(FinanceBill.user_id == user_id)
            .limit(bill_limit)
            .all()
        )
        for b in bills:
            if not getattr(b, "is_paid", False):
                upcoming_bills.append(
                    {
                        "merchant": b.merchant,
                        "amount": cents_to_float(b.amount_cents),
                        "currency": b.currency,
                        "due_date": b.due_date,
                        "is_due_tomorrow": bool(b.is_due_tomorrow),
                    }
                )

    subs = (
        db.query(FinanceSubscription)
        .filter(
            FinanceSubscription.user_id == user_id,
            FinanceSubscription.is_active.is_(True),
        )
        .limit(subscription_limit)
        .all()
    )
    active_subscriptions = [
        {
            "name": s.name,
            "monthly_cost": cents_to_float(s.monthly_cost_cents),
            "currency": s.currency,
            "cycle_interval": s.cycle_interval,
        }
        for s in subs
    ]

    return {
        "currency": currency,
        "transaction_count": len(txns),
        "total_spent": cents_to_float(total_spent_cents),
        "total_income": cents_to_float(total_income_cents),
        "net_flow": cents_to_float(total_income_cents - total_spent_cents),
        "top_spending_categories": top_categories,
        "unpaid_bills_count": len(upcoming_bills),
        "unpaid_bills": upcoming_bills[:8],
        "active_subscriptions_count": len(active_subscriptions),
        "active_subscriptions": active_subscriptions[:10],
    }
