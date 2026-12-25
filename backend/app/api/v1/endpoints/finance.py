from datetime import datetime
from typing import Any, Dict, List, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_active_user
from app.core.database import get_db
from app.models.finance import (
    FinanceBill,
    FinanceBudget,
    FinanceSubscription,
    FinanceTransaction,
)
from app.models.user import User
from app.schemas.finance import (
    BillCreate,
    BillPayResponse,
    BillResponse,
    BillUpdate,
    BudgetCreate,
    BudgetResponse,
    BudgetUpdate,
    FinanceSummaryResponse,
    FinanceSyncRequest,
    FinanceSyncResponse,
    SubscriptionCreate,
    SubscriptionResponse,
    SubscriptionUpdate,
    TransactionCreate,
    TransactionResponse,
    TransactionUpdate,
)
from app.services.exceptions import DomainValidationError
from app.services.finance_service import (
    bill_to_response,
    budget_to_response,
    compute_finance_summary,
    decimal_to_cents,
    subscription_to_response,
    transaction_to_response,
)
from app.services.query_utils import build_ilike_search_filter, escape_like_pattern

router = APIRouter()

_MONETARY_FIELD_TO_CENTS = {
    "amount": "amount_cents",
    "monthly_cost": "monthly_cost_cents",
    "billing_period_cost": "billing_period_cost_cents",
    "limit_amount": "limit_amount_cents",
}


def _apply_updates(model_obj: Any, update_data: Dict[str, Any]) -> None:
    """Apply validated Pydantic fields onto an ORM finance model, translating Decimal -> *_cents."""
    for field, value in update_data.items():
        cents_col = _MONETARY_FIELD_TO_CENTS.get(field)
        if cents_col is not None:
            setattr(model_obj, cents_col, decimal_to_cents(value) if value is not None else None)
        else:
            setattr(model_obj, field, value)
    model_obj.updated_at = datetime.now()


def _model_kwargs_from_create(data: Dict[str, Any]) -> Dict[str, Any]:
    """Translate validated create-schema dict fields into ORM constructor kwargs."""
    kwargs: Dict[str, Any] = {}
    for field, value in data.items():
        cents_col = _MONETARY_FIELD_TO_CENTS.get(field)
        if cents_col is not None:
            kwargs[cents_col] = decimal_to_cents(value) if value is not None else None
        else:
            kwargs[field] = value
    return kwargs


def _get_owned_or_404(
    db: Session,
    model_cls: Any,
    user_id: int,
    label_prefix: str,
    *,
    record_id: Optional[int] = None,
    client_id: Optional[str] = None,
) -> Any:
    query = db.query(model_cls).filter(model_cls.user_id == user_id)
    if client_id is not None:
        obj = query.filter(model_cls.client_id == client_id).first()
        label = f"client_id '{client_id}'"
    else:
        obj = query.filter(model_cls.id == record_id).first()
        label = f"ID {record_id}"
    if not obj:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{label_prefix} with {label} not found",
        )
    return obj


def _upsert_by_client_id(
    db: Session,
    model_cls: Any,
    user_id: int,
    schema_in: Any,
    *,
    default_prefix: str = "srv",
    commit: bool = True,
) -> Any:
    """Create or idempotently update an owned finance entity keyed by (user_id, client_id)."""
    raw_cid = (
        schema_in.client_id.strip()
        if isinstance(schema_in.client_id, str) and schema_in.client_id.strip()
        else None
    )
    resolved_client_id = raw_cid or f"{default_prefix}-{uuid.uuid4().hex}"
    existing = (
        db.query(model_cls)
        .filter(model_cls.user_id == user_id, model_cls.client_id == resolved_client_id)
        .first()
    )
    if existing:
        update_data = schema_in.model_dump(exclude={"client_id"}, exclude_unset=True)
        _apply_updates(existing, update_data)
        if commit:
            db.commit()
            db.refresh(existing)
        else:
            db.flush()
        return existing

    raw_data = schema_in.model_dump(exclude={"client_id"})
    kwargs = _model_kwargs_from_create(raw_data)
    new_obj = model_cls(user_id=user_id, client_id=resolved_client_id, **kwargs)
    try:
        if commit:
            db.add(new_obj)
            db.commit()
            db.refresh(new_obj)
        else:
            with db.begin_nested():
                db.add(new_obj)
                db.flush()
    except IntegrityError:
        if commit:
            db.rollback()
        existing = (
            db.query(model_cls)
            .filter(model_cls.user_id == user_id, model_cls.client_id == resolved_client_id)
            .first()
        )
        if existing is None:
            raise
        update_data = schema_in.model_dump(exclude={"client_id"}, exclude_unset=True)
        _apply_updates(existing, update_data)
        if commit:
            db.commit()
            db.refresh(existing)
        else:
            db.flush()
        return existing
    return new_obj


# ===========================================================================
# Transactions
# ===========================================================================


@router.get("/transactions", response_model=List[TransactionResponse])
def list_transactions(
    month_key: Optional[str] = Query(None, description="Filter by YYYY-MM month key"),
    transaction_type: Optional[str] = Query(None, description="Filter by debit or credit"),
    category: Optional[str] = Query(None, description="Filter by category"),
    is_today: Optional[bool] = Query(None, description="Filter by today flag"),
    linked_bill_id: Optional[str] = Query(None, description="Filter by linked bill client_id"),
    search: Optional[str] = Query(None, description="Search title, merchant, or category"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    query = db.query(FinanceTransaction).filter(FinanceTransaction.user_id == current_user.id)
    if month_key:
        query = query.filter(FinanceTransaction.month_key == month_key)
    if transaction_type in ("debit", "credit"):
        query = query.filter(FinanceTransaction.transaction_type == transaction_type)
    if category:
        query = query.filter(FinanceTransaction.category == category)
    if is_today is not None:
        query = query.filter(FinanceTransaction.is_today == is_today)
    if linked_bill_id:
        query = query.filter(FinanceTransaction.linked_bill_id == linked_bill_id)
    if search:
        try:
            pattern = escape_like_pattern(search)
        except DomainValidationError as exc:
            raise HTTPException(
                status_code=422,
                detail=str(exc),
            ) from exc
        if pattern:
            query = query.filter(
                build_ilike_search_filter(
                    pattern,
                    FinanceTransaction.title,
                    FinanceTransaction.merchant,
                    FinanceTransaction.category,
                )
            )
    rows = query.order_by(FinanceTransaction.created_at.desc(), FinanceTransaction.id.desc()).all()
    return [transaction_to_response(tx) for tx in rows]


@router.post(
    "/transactions",
    response_model=TransactionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_transaction(
    tx_in: TransactionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    tx = _upsert_by_client_id(db, FinanceTransaction, current_user.id, tx_in, commit=True)
    return transaction_to_response(tx)


@router.get("/transactions/by-client-id/{client_id}", response_model=TransactionResponse)
def get_transaction_by_client_id(
    client_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    tx = _get_owned_or_404(
        db, FinanceTransaction, current_user.id, "Transaction", client_id=client_id
    )
    return transaction_to_response(tx)


@router.patch("/transactions/by-client-id/{client_id}", response_model=TransactionResponse)
def update_transaction_by_client_id(
    client_id: str,
    tx_in: TransactionUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    tx = _get_owned_or_404(
        db, FinanceTransaction, current_user.id, "Transaction", client_id=client_id
    )
    _apply_updates(tx, tx_in.model_dump(exclude_unset=True))
    db.commit()
    db.refresh(tx)
    return transaction_to_response(tx)


@router.delete("/transactions/by-client-id/{client_id}", status_code=status.HTTP_200_OK)
def delete_transaction_by_client_id(
    client_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    tx = _get_owned_or_404(
        db, FinanceTransaction, current_user.id, "Transaction", client_id=client_id
    )
    tx_id = tx.id
    db.delete(tx)
    db.commit()
    return {
        "message": f"Transaction with client_id '{client_id}' deleted successfully",
        "id": tx_id,
        "client_id": client_id,
    }


@router.get("/transactions/{transaction_id}", response_model=TransactionResponse)
def get_transaction(
    transaction_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    tx = _get_owned_or_404(
        db, FinanceTransaction, current_user.id, "Transaction", record_id=transaction_id
    )
    return transaction_to_response(tx)


@router.patch("/transactions/{transaction_id}", response_model=TransactionResponse)
def update_transaction(
    transaction_id: int,
    tx_in: TransactionUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    tx = _get_owned_or_404(
        db, FinanceTransaction, current_user.id, "Transaction", record_id=transaction_id
    )
    _apply_updates(tx, tx_in.model_dump(exclude_unset=True))
    db.commit()
    db.refresh(tx)
    return transaction_to_response(tx)


@router.delete("/transactions/{transaction_id}", status_code=status.HTTP_200_OK)
def delete_transaction(
    transaction_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    tx = _get_owned_or_404(
        db, FinanceTransaction, current_user.id, "Transaction", record_id=transaction_id
    )
    db.delete(tx)
    db.commit()
    return {"message": f"Transaction with ID {transaction_id} deleted successfully", "id": transaction_id}


# ===========================================================================
# Bills
# ===========================================================================


@router.get("/bills", response_model=List[BillResponse])
def list_bills(
    is_paid: Optional[bool] = Query(None),
    category: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    query = db.query(FinanceBill).filter(FinanceBill.user_id == current_user.id)
    if is_paid is not None:
        query = query.filter(FinanceBill.is_paid == is_paid)
    if category:
        query = query.filter(FinanceBill.category == category)
    rows = query.order_by(FinanceBill.id.asc()).all()
    return [bill_to_response(b) for b in rows]


@router.post("/bills", response_model=BillResponse, status_code=status.HTTP_201_CREATED)
def create_bill(
    bill_in: BillCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    bill = _upsert_by_client_id(db, FinanceBill, current_user.id, bill_in, commit=True)
    return bill_to_response(bill)


@router.post("/bills/by-client-id/{client_id}/pay", response_model=BillPayResponse)
def pay_bill_by_client_id(
    client_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Idempotently pay a bill and create its linked debit transaction safely under concurrency."""
    bill_query = db.query(FinanceBill).filter(
        FinanceBill.user_id == current_user.id,
        FinanceBill.client_id == client_id,
    )
    raw_bind = db.get_bind()
    dialect_name = raw_bind.dialect.name if raw_bind is not None else "sqlite"
    if dialect_name != "sqlite":
        bill_query = bill_query.with_for_update()

    bill = bill_query.first()
    if not bill:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Bill with client_id '{client_id}' not found",
        )

    linked_tx_client_id = f"tx-bill-{bill.client_id}"
    existing_tx = (
        db.query(FinanceTransaction)
        .filter(
            FinanceTransaction.user_id == current_user.id,
            or_(
                FinanceTransaction.linked_bill_id == bill.client_id,
                FinanceTransaction.client_id == linked_tx_client_id,
            ),
        )
        .first()
    )

    if bill.is_paid and existing_tx is not None:
        return BillPayResponse(
            bill=bill_to_response(bill),
            transaction=transaction_to_response(existing_tx),
            already_paid=True,
        )

    now = datetime.now()
    if not bill.is_paid:
        paid_at_value = bill.paid_at or now
        claimed = (
            db.query(FinanceBill)
            .filter(
                FinanceBill.id == bill.id,
                FinanceBill.user_id == current_user.id,
                FinanceBill.is_paid.is_(False),
            )
            .update(
                {
                    FinanceBill.is_paid: True,
                    FinanceBill.paid_at: paid_at_value,
                    FinanceBill.updated_at: now,
                },
                synchronize_session=False,
            )
        )
        if claimed != 1:
            db.rollback()
            raced_bill = _get_owned_or_404(
                db, FinanceBill, current_user.id, "Bill", client_id=client_id
            )
            raced_tx = (
                db.query(FinanceTransaction)
                .filter(
                    FinanceTransaction.user_id == current_user.id,
                    or_(
                        FinanceTransaction.linked_bill_id == raced_bill.client_id,
                        FinanceTransaction.client_id == linked_tx_client_id,
                    ),
                )
                .first()
            )
            if raced_bill.is_paid and raced_tx is not None:
                return BillPayResponse(
                    bill=bill_to_response(raced_bill),
                    transaction=transaction_to_response(raced_tx),
                    already_paid=True,
                )
            bill = raced_bill
            existing_tx = raced_tx

    if existing_tx is None:
        tx_category = (
            "Utilities"
            if bill.category == "utilities"
            else "Software"
            if bill.category == "software"
            else "Fitness"
            if bill.category == "fitness"
            else "Lifestyle"
        )
        existing_tx = FinanceTransaction(
            user_id=current_user.id,
            client_id=linked_tx_client_id,
            title=f"{bill.merchant} (Bill Pay)",
            merchant=bill.merchant,
            subtitle="Bill payment · Today",
            badge_label="Bill Paid",
            amount_cents=bill.amount_cents,
            currency=bill.currency,
            category=tx_category,
            transaction_type="debit",
            date="Today, Just now",
            month_key=now.strftime("%Y-%m"),
            week_bucket=4,
            icon_name="bolt" if bill.category == "utilities" else "cart",
            is_today=True,
            is_cycle_aggregate=False,
            linked_bill_id=bill.client_id,
        )
        db.add(existing_tx)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raced_bill = _get_owned_or_404(
            db, FinanceBill, current_user.id, "Bill", client_id=client_id
        )
        raced_tx = (
            db.query(FinanceTransaction)
            .filter(
                FinanceTransaction.user_id == current_user.id,
                or_(
                    FinanceTransaction.linked_bill_id == raced_bill.client_id,
                    FinanceTransaction.client_id == linked_tx_client_id,
                ),
            )
            .first()
        )
        if raced_bill.is_paid and raced_tx is not None:
            return BillPayResponse(
                bill=bill_to_response(raced_bill),
                transaction=transaction_to_response(raced_tx),
                already_paid=True,
            )
        raise

    db.expire_all()
    bill = _get_owned_or_404(db, FinanceBill, current_user.id, "Bill", client_id=client_id)
    existing_tx = (
        db.query(FinanceTransaction)
        .filter(
            FinanceTransaction.user_id == current_user.id,
            or_(
                FinanceTransaction.linked_bill_id == bill.client_id,
                FinanceTransaction.client_id == linked_tx_client_id,
            ),
        )
        .one()
    )
    return BillPayResponse(
        bill=bill_to_response(bill),
        transaction=transaction_to_response(existing_tx),
        already_paid=False,
    )


@router.get("/bills/by-client-id/{client_id}", response_model=BillResponse)
def get_bill_by_client_id(
    client_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    bill = _get_owned_or_404(db, FinanceBill, current_user.id, "Bill", client_id=client_id)
    return bill_to_response(bill)


@router.patch("/bills/by-client-id/{client_id}", response_model=BillResponse)
def update_bill_by_client_id(
    client_id: str,
    bill_in: BillUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    bill = _get_owned_or_404(db, FinanceBill, current_user.id, "Bill", client_id=client_id)
    _apply_updates(bill, bill_in.model_dump(exclude_unset=True))
    db.commit()
    db.refresh(bill)
    return bill_to_response(bill)


@router.delete("/bills/by-client-id/{client_id}", status_code=status.HTTP_200_OK)
def delete_bill_by_client_id(
    client_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    bill = _get_owned_or_404(db, FinanceBill, current_user.id, "Bill", client_id=client_id)
    bill_id = bill.id
    db.delete(bill)
    db.commit()
    return {
        "message": f"Bill with client_id '{client_id}' deleted successfully",
        "id": bill_id,
        "client_id": client_id,
    }


@router.get("/bills/{bill_id}", response_model=BillResponse)
def get_bill(
    bill_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    bill = _get_owned_or_404(db, FinanceBill, current_user.id, "Bill", record_id=bill_id)
    return bill_to_response(bill)


@router.patch("/bills/{bill_id}", response_model=BillResponse)
def update_bill(
    bill_id: int,
    bill_in: BillUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    bill = _get_owned_or_404(db, FinanceBill, current_user.id, "Bill", record_id=bill_id)
    _apply_updates(bill, bill_in.model_dump(exclude_unset=True))
    db.commit()
    db.refresh(bill)
    return bill_to_response(bill)


@router.delete("/bills/{bill_id}", status_code=status.HTTP_200_OK)
def delete_bill(
    bill_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    bill = _get_owned_or_404(db, FinanceBill, current_user.id, "Bill", record_id=bill_id)
    db.delete(bill)
    db.commit()
    return {"message": f"Bill with ID {bill_id} deleted successfully", "id": bill_id}


# ===========================================================================
# Subscriptions
# ===========================================================================


@router.get("/subscriptions", response_model=List[SubscriptionResponse])
def list_subscriptions(
    is_active: Optional[bool] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    query = db.query(FinanceSubscription).filter(FinanceSubscription.user_id == current_user.id)
    if is_active is not None:
        query = query.filter(FinanceSubscription.is_active == is_active)
    rows = query.order_by(FinanceSubscription.id.asc()).all()
    return [subscription_to_response(s) for s in rows]


@router.post(
    "/subscriptions",
    response_model=SubscriptionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_subscription(
    sub_in: SubscriptionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    sub = _upsert_by_client_id(db, FinanceSubscription, current_user.id, sub_in, commit=True)
    return subscription_to_response(sub)


@router.get("/subscriptions/by-client-id/{client_id}", response_model=SubscriptionResponse)
def get_subscription_by_client_id(
    client_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    sub = _get_owned_or_404(
        db, FinanceSubscription, current_user.id, "Subscription", client_id=client_id
    )
    return subscription_to_response(sub)


@router.patch("/subscriptions/by-client-id/{client_id}", response_model=SubscriptionResponse)
def update_subscription_by_client_id(
    client_id: str,
    sub_in: SubscriptionUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    sub = _get_owned_or_404(
        db, FinanceSubscription, current_user.id, "Subscription", client_id=client_id
    )
    _apply_updates(sub, sub_in.model_dump(exclude_unset=True))
    db.commit()
    db.refresh(sub)
    return subscription_to_response(sub)


@router.delete("/subscriptions/by-client-id/{client_id}", status_code=status.HTTP_200_OK)
def delete_subscription_by_client_id(
    client_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    sub = _get_owned_or_404(
        db, FinanceSubscription, current_user.id, "Subscription", client_id=client_id
    )
    sub_id = sub.id
    db.delete(sub)
    db.commit()
    return {
        "message": f"Subscription with client_id '{client_id}' deleted successfully",
        "id": sub_id,
        "client_id": client_id,
    }


@router.get("/subscriptions/{subscription_id}", response_model=SubscriptionResponse)
def get_subscription(
    subscription_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    sub = _get_owned_or_404(
        db, FinanceSubscription, current_user.id, "Subscription", record_id=subscription_id
    )
    return subscription_to_response(sub)


@router.patch("/subscriptions/{subscription_id}", response_model=SubscriptionResponse)
def update_subscription(
    subscription_id: int,
    sub_in: SubscriptionUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    sub = _get_owned_or_404(
        db, FinanceSubscription, current_user.id, "Subscription", record_id=subscription_id
    )
    _apply_updates(sub, sub_in.model_dump(exclude_unset=True))
    db.commit()
    db.refresh(sub)
    return subscription_to_response(sub)


@router.delete("/subscriptions/{subscription_id}", status_code=status.HTTP_200_OK)
def delete_subscription(
    subscription_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    sub = _get_owned_or_404(
        db, FinanceSubscription, current_user.id, "Subscription", record_id=subscription_id
    )
    db.delete(sub)
    db.commit()
    return {
        "message": f"Subscription with ID {subscription_id} deleted successfully",
        "id": subscription_id,
    }


# ===========================================================================
# Budgets
# ===========================================================================


@router.get("/budgets", response_model=List[BudgetResponse])
def list_budgets(
    month_key: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    period: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    query = db.query(FinanceBudget).filter(FinanceBudget.user_id == current_user.id)
    if month_key:
        query = query.filter(FinanceBudget.month_key == month_key)
    if category:
        query = query.filter(FinanceBudget.category == category)
    if period:
        query = query.filter(FinanceBudget.period == period)
    budgets = query.order_by(FinanceBudget.id.asc()).all()

    transactions = (
        db.query(FinanceTransaction)
        .filter(FinanceTransaction.user_id == current_user.id)
        .all()
    )
    return [
        budget_to_response(b, transactions, month_key_override=month_key)
        for b in budgets
    ]


@router.post("/budgets", response_model=BudgetResponse, status_code=status.HTTP_201_CREATED)
def create_budget(
    budget_in: BudgetCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    budget = _upsert_by_client_id(db, FinanceBudget, current_user.id, budget_in, commit=True)
    transactions = (
        db.query(FinanceTransaction)
        .filter(FinanceTransaction.user_id == current_user.id)
        .all()
    )
    return budget_to_response(budget, transactions)


@router.get("/budgets/by-client-id/{client_id}", response_model=BudgetResponse)
def get_budget_by_client_id(
    client_id: str,
    month_key: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    budget = _get_owned_or_404(
        db, FinanceBudget, current_user.id, "Budget", client_id=client_id
    )
    transactions = (
        db.query(FinanceTransaction)
        .filter(FinanceTransaction.user_id == current_user.id)
        .all()
    )
    return budget_to_response(budget, transactions, month_key_override=month_key)


@router.patch("/budgets/by-client-id/{client_id}", response_model=BudgetResponse)
def update_budget_by_client_id(
    client_id: str,
    budget_in: BudgetUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    budget = _get_owned_or_404(
        db, FinanceBudget, current_user.id, "Budget", client_id=client_id
    )
    _apply_updates(budget, budget_in.model_dump(exclude_unset=True))
    db.commit()
    db.refresh(budget)
    transactions = (
        db.query(FinanceTransaction)
        .filter(FinanceTransaction.user_id == current_user.id)
        .all()
    )
    return budget_to_response(budget, transactions)


@router.delete("/budgets/by-client-id/{client_id}", status_code=status.HTTP_200_OK)
def delete_budget_by_client_id(
    client_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    budget = _get_owned_or_404(
        db, FinanceBudget, current_user.id, "Budget", client_id=client_id
    )
    budget_id = budget.id
    db.delete(budget)
    db.commit()
    return {
        "message": f"Budget with client_id '{client_id}' deleted successfully",
        "id": budget_id,
        "client_id": client_id,
    }


@router.get("/budgets/{budget_id}", response_model=BudgetResponse)
def get_budget(
    budget_id: int,
    month_key: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    budget = _get_owned_or_404(
        db, FinanceBudget, current_user.id, "Budget", record_id=budget_id
    )
    transactions = (
        db.query(FinanceTransaction)
        .filter(FinanceTransaction.user_id == current_user.id)
        .all()
    )
    return budget_to_response(budget, transactions, month_key_override=month_key)


@router.patch("/budgets/{budget_id}", response_model=BudgetResponse)
def update_budget(
    budget_id: int,
    budget_in: BudgetUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    budget = _get_owned_or_404(
        db, FinanceBudget, current_user.id, "Budget", record_id=budget_id
    )
    _apply_updates(budget, budget_in.model_dump(exclude_unset=True))
    db.commit()
    db.refresh(budget)
    transactions = (
        db.query(FinanceTransaction)
        .filter(FinanceTransaction.user_id == current_user.id)
        .all()
    )
    return budget_to_response(budget, transactions)


@router.delete("/budgets/{budget_id}", status_code=status.HTTP_200_OK)
def delete_budget(
    budget_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    budget = _get_owned_or_404(
        db, FinanceBudget, current_user.id, "Budget", record_id=budget_id
    )
    db.delete(budget)
    db.commit()
    return {"message": f"Budget with ID {budget_id} deleted successfully", "id": budget_id}


# ===========================================================================
# Summary & Unified Synchronization
# ===========================================================================


@router.get("/summary", response_model=FinanceSummaryResponse)
def get_finance_summary(
    month_key: Optional[str] = Query(None, description="Optional YYYY-MM scope"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Compute exact user-scoped financial summary across transactions, bills, subscriptions, and budgets."""
    transactions = (
        db.query(FinanceTransaction)
        .filter(FinanceTransaction.user_id == current_user.id)
        .all()
    )
    bills = db.query(FinanceBill).filter(FinanceBill.user_id == current_user.id).all()
    subscriptions = (
        db.query(FinanceSubscription)
        .filter(FinanceSubscription.user_id == current_user.id)
        .all()
    )
    budgets = (
        db.query(FinanceBudget).filter(FinanceBudget.user_id == current_user.id).all()
    )
    return compute_finance_summary(
        transactions=transactions,
        bills=bills,
        subscriptions=subscriptions,
        budgets=budgets,
        month_key=month_key,
    )


@router.post("/sync", response_model=FinanceSyncResponse)
def sync_finance(
    sync_in: FinanceSyncRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """
    Atomically synchronize transactions, bills, subscriptions, and budgets
    for the authenticated user. Deletes confirmed tombstones first, then upserts
    local mutations by `(user_id, client_id)` and returns the canonical server state.
    """
    deleted_tx_ids = [cid.strip() for cid in sync_in.deleted_transaction_client_ids if cid and cid.strip()]
    deleted_bill_ids = [cid.strip() for cid in sync_in.deleted_bill_client_ids if cid and cid.strip()]
    deleted_sub_ids = [cid.strip() for cid in sync_in.deleted_subscription_client_ids if cid and cid.strip()]
    deleted_budget_ids = [cid.strip() for cid in sync_in.deleted_budget_client_ids if cid and cid.strip()]

    deleted_tx_set = set(deleted_tx_ids)
    deleted_bill_set = set(deleted_bill_ids)
    deleted_sub_set = set(deleted_sub_ids)
    deleted_budget_set = set(deleted_budget_ids)

    try:
        if deleted_tx_ids:
            (
                db.query(FinanceTransaction)
                .filter(
                    FinanceTransaction.user_id == current_user.id,
                    FinanceTransaction.client_id.in_(deleted_tx_ids),
                )
                .delete(synchronize_session=False)
            )
        if deleted_bill_ids:
            (
                db.query(FinanceBill)
                .filter(
                    FinanceBill.user_id == current_user.id,
                    FinanceBill.client_id.in_(deleted_bill_ids),
                )
                .delete(synchronize_session=False)
            )
        if deleted_sub_ids:
            (
                db.query(FinanceSubscription)
                .filter(
                    FinanceSubscription.user_id == current_user.id,
                    FinanceSubscription.client_id.in_(deleted_sub_ids),
                )
                .delete(synchronize_session=False)
            )
        if deleted_budget_ids:
            (
                db.query(FinanceBudget)
                .filter(
                    FinanceBudget.user_id == current_user.id,
                    FinanceBudget.client_id.in_(deleted_budget_ids),
                )
                .delete(synchronize_session=False)
            )

        for bill_in in sync_in.bills:
            cid = bill_in.client_id.strip() if isinstance(bill_in.client_id, str) else ""
            if cid and cid in deleted_bill_set:
                continue
            _upsert_by_client_id(db, FinanceBill, current_user.id, bill_in, commit=False)

        for tx_in in sync_in.transactions:
            cid = tx_in.client_id.strip() if isinstance(tx_in.client_id, str) else ""
            if cid and cid in deleted_tx_set:
                continue
            _upsert_by_client_id(db, FinanceTransaction, current_user.id, tx_in, commit=False)

        for sub_in in sync_in.subscriptions:
            cid = sub_in.client_id.strip() if isinstance(sub_in.client_id, str) else ""
            if cid and cid in deleted_sub_set:
                continue
            _upsert_by_client_id(db, FinanceSubscription, current_user.id, sub_in, commit=False)

        for budget_in in sync_in.budgets:
            cid = budget_in.client_id.strip() if isinstance(budget_in.client_id, str) else ""
            if cid and cid in deleted_budget_set:
                continue
            _upsert_by_client_id(db, FinanceBudget, current_user.id, budget_in, commit=False)

        db.commit()
    except Exception:
        db.rollback()
        raise

    server_transactions = (
        db.query(FinanceTransaction)
        .filter(FinanceTransaction.user_id == current_user.id)
        .order_by(FinanceTransaction.created_at.desc(), FinanceTransaction.id.desc())
        .all()
    )
    server_bills = (
        db.query(FinanceBill)
        .filter(FinanceBill.user_id == current_user.id)
        .order_by(FinanceBill.id.asc())
        .all()
    )
    server_subscriptions = (
        db.query(FinanceSubscription)
        .filter(FinanceSubscription.user_id == current_user.id)
        .order_by(FinanceSubscription.id.asc())
        .all()
    )
    server_budgets = (
        db.query(FinanceBudget)
        .filter(FinanceBudget.user_id == current_user.id)
        .order_by(FinanceBudget.id.asc())
        .all()
    )

    return FinanceSyncResponse(
        transactions=[transaction_to_response(t) for t in server_transactions],
        deleted_transaction_client_ids=deleted_tx_ids,
        bills=[bill_to_response(b) for b in server_bills],
        deleted_bill_client_ids=deleted_bill_ids,
        subscriptions=[subscription_to_response(s) for s in server_subscriptions],
        deleted_subscription_client_ids=deleted_sub_ids,
        budgets=[budget_to_response(b, server_transactions) for b in server_budgets],
        deleted_budget_client_ids=deleted_budget_ids,
    )
