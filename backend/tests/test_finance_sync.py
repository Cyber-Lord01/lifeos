import sys
from pathlib import Path
import unittest

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from main import app
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db


class TestFinanceSyncAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.test_engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.TestingSessionLocal = sessionmaker(
            autocommit=False,
            autoflush=False,
            bind=cls.test_engine,
        )

    def setUp(self):
        Base.metadata.create_all(bind=self.test_engine)

        def override_get_db():
            db = self.TestingSessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

        self.headers_a = self._register_and_login(
            "fin_a@example.com", "Finance Alpha", "PasswordA123!"
        )
        self.headers_b = self._register_and_login(
            "fin_b@example.com", "Finance Beta", "PasswordB123!"
        )

    def tearDown(self):
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=self.test_engine)

    def _register_and_login(self, email: str, full_name: str, password: str) -> dict:
        self.client.post(
            "/api/v1/auth/register",
            json={"email": email, "full_name": full_name, "password": password},
        )
        res = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": password},
        )
        self.assertEqual(res.status_code, 200)
        token = res.json()["access_token"]
        return {"Authorization": f"Bearer {token}"}

    def test_requires_authentication(self):
        for method, path, payload in [
            ("get", "/api/v1/finance/transactions", None),
            ("post", "/api/v1/finance/transactions", {"title": "Tea", "amount": 4.5}),
            ("get", "/api/v1/finance/bills", None),
            ("get", "/api/v1/finance/subscriptions", None),
            ("get", "/api/v1/finance/budgets", None),
            ("get", "/api/v1/finance/summary", None),
            ("post", "/api/v1/finance/sync", {}),
        ]:
            fn = getattr(self.client, method)
            res = fn(path, json=payload) if payload is not None else fn(path)
            self.assertEqual(res.status_code, 401, f"{method.upper()} {path} should require auth")

    def test_transaction_crud_filtering_and_validation(self):
        # Invalid monetary amount & month_key rejected
        bad_amount = self.client.post(
            "/api/v1/finance/transactions",
            headers=self.headers_a,
            json={"title": "Invalid", "amount": 0, "transaction_type": "debit"},
        )
        self.assertEqual(bad_amount.status_code, 422)

        bad_month = self.client.post(
            "/api/v1/finance/transactions",
            headers=self.headers_a,
            json={"title": "Bad Month", "amount": 12.5, "month_key": "2024-13"},
        )
        self.assertEqual(bad_month.status_code, 422)

        # Create debit and credit transactions
        res_debit = self.client.post(
            "/api/v1/finance/transactions",
            headers=self.headers_a,
            json={
                "client_id": "tx-wf-1",
                "title": "Whole Foods Market",
                "merchant": "Whole Foods",
                "amount": 86.4,
                "category": "Groceries",
                "transaction_type": "debit",
                "date": "Oct 24, 2024",
                "month_key": "2024-10",
                "week_bucket": 4,
                "is_today": True,
            },
        )
        self.assertEqual(res_debit.status_code, 201)
        self.assertEqual(res_debit.json()["amount"], 86.4)

        res_credit = self.client.post(
            "/api/v1/finance/transactions",
            headers=self.headers_a,
            json={
                "client_id": "tx-sal-1",
                "title": "TechCorp Payroll",
                "amount": 3200,
                "category": "Direct Deposit",
                "transaction_type": "credit",
                "date": "Oct 15, 2024",
                "month_key": "2024-10",
                "week_bucket": 2,
                "is_today": False,
            },
        )
        self.assertEqual(res_credit.status_code, 201)

        # Filtering
        debits = self.client.get(
            "/api/v1/finance/transactions?month_key=2024-10&transaction_type=debit&search=Whole",
            headers=self.headers_a,
        )
        self.assertEqual(debits.status_code, 200)
        self.assertEqual(len(debits.json()), 1)
        self.assertEqual(debits.json()[0]["client_id"], "tx-wf-1")

        # Partial update by client_id
        patch = self.client.patch(
            "/api/v1/finance/transactions/by-client-id/tx-wf-1",
            headers=self.headers_a,
            json={"amount": 92.75},
        )
        self.assertEqual(patch.status_code, 200)
        self.assertEqual(patch.json()["amount"], 92.75)

        # Delete by client_id
        delete_res = self.client.delete(
            "/api/v1/finance/transactions/by-client-id/tx-wf-1",
            headers=self.headers_a,
        )
        self.assertEqual(delete_res.status_code, 200)

        missing = self.client.get(
            "/api/v1/finance/transactions/by-client-id/tx-wf-1",
            headers=self.headers_a,
        )
        self.assertEqual(missing.status_code, 404)

    def test_monetary_precision_budget_utilization_and_summary(self):
        # Test decimal amounts notorious for float drift: 0.10 + 0.20 = 0.30, 19.99 + 30.01 = 50.00
        for cid, amt, cat, week in [
            ("tx-p1", 0.1, "Coffee", 1),
            ("tx-p2", 0.2, "Coffee", 2),
            ("tx-p3", 19.99, "Groceries", 3),
            ("tx-p4", 30.01, "Groceries", 4),
        ]:
            r = self.client.post(
                "/api/v1/finance/transactions",
                headers=self.headers_a,
                json={
                    "client_id": cid,
                    "title": cid,
                    "amount": amt,
                    "category": cat,
                    "transaction_type": "debit",
                    "month_key": "2024-10",
                    "week_bucket": week,
                    "is_today": cid == "tx-p4",
                },
            )
            self.assertEqual(r.status_code, 201)

        # Total spending = 50.30 exactly
        self.client.post(
            "/api/v1/finance/transactions",
            headers=self.headers_a,
            json={
                "client_id": "tx-inc",
                "title": "Freelance",
                "amount": 150.3,
                "category": "Income",
                "transaction_type": "credit",
                "month_key": "2024-10",
            },
        )

        # Global monthly budget of $40.00 -> over budget by $10.30, 126% utilization
        b_global = self.client.post(
            "/api/v1/finance/budgets",
            headers=self.headers_a,
            json={
                "client_id": "budget-monthly-default",
                "name": "Monthly Spend Target",
                "limit_amount": 40.0,
                "period": "monthly",
            },
        )
        self.assertEqual(b_global.status_code, 201)

        # Category budget for Coffee of $1.00 -> spent 0.30, remaining 0.70, 30%
        b_coffee = self.client.post(
            "/api/v1/finance/budgets",
            headers=self.headers_a,
            json={
                "client_id": "budget-coffee",
                "name": "Coffee Cap",
                "limit_amount": 1.0,
                "period": "monthly",
                "month_key": "2024-10",
                "category": "Coffee",
            },
        )
        self.assertEqual(b_coffee.status_code, 201)
        coffee_data = b_coffee.json()
        self.assertEqual(coffee_data["spent_amount"], 0.3)
        self.assertEqual(coffee_data["remaining_amount"], 0.7)
        self.assertEqual(coffee_data["utilization_percentage"], 30)
        self.assertFalse(coffee_data["is_over_budget"])

        # Subscriptions: one active monthly ($15.99), one active annual normalized ($10.00/mo), one paused
        self.client.post(
            "/api/v1/finance/subscriptions",
            headers=self.headers_a,
            json={
                "client_id": "sub-1",
                "name": "Spotify",
                "monthly_cost": 15.99,
                "is_active": True,
                "icon_type": "audio",
            },
        )
        self.client.post(
            "/api/v1/finance/subscriptions",
            headers=self.headers_a,
            json={
                "client_id": "sub-2",
                "name": "Cloud",
                "monthly_cost": 10.0,
                "cycle_interval": "yearly",
                "billing_period_cost": 120.0,
                "is_active": True,
                "icon_type": "cloud",
            },
        )
        self.client.post(
            "/api/v1/finance/subscriptions",
            headers=self.headers_a,
            json={
                "client_id": "sub-3",
                "name": "Paused",
                "monthly_cost": 9.99,
                "is_active": False,
                "icon_type": "movie",
            },
        )

        # Bills: one unpaid ($145.50), one paid ($60.00)
        self.client.post(
            "/api/v1/finance/bills",
            headers=self.headers_a,
            json={
                "client_id": "bill-unpaid",
                "merchant": "Electric",
                "amount": 145.5,
                "due_date": "Oct 28",
                "category": "utilities",
                "is_paid": False,
            },
        )
        self.client.post(
            "/api/v1/finance/bills",
            headers=self.headers_a,
            json={
                "client_id": "bill-paid",
                "merchant": "Gym",
                "amount": 60.0,
                "due_date": "Oct 05",
                "category": "fitness",
                "is_paid": True,
            },
        )

        summary = self.client.get(
            "/api/v1/finance/summary?month_key=2024-10",
            headers=self.headers_a,
        )
        self.assertEqual(summary.status_code, 200)
        s = summary.json()
        self.assertEqual(s["total_spending"], 50.3)
        self.assertEqual(s["total_income"], 150.3)
        self.assertEqual(s["net_balance"], 100.0)
        self.assertEqual(s["today_spending"], 30.01)
        self.assertEqual(s["budget_limit"], 40.0)
        self.assertEqual(s["remaining_budget"], -10.3)
        self.assertTrue(s["is_over_budget"])
        self.assertEqual(s["weekly_spending"], [0.1, 0.2, 19.99, 30.01])
        self.assertEqual(s["unpaid_bills_count"], 1)
        self.assertEqual(s["unpaid_bills_total"], 145.5)
        self.assertEqual(s["paid_bills_count"], 1)
        self.assertEqual(s["active_subscriptions_count"], 2)
        self.assertEqual(s["monthly_subscriptions_total"], 25.99)

    def test_bill_payment_endpoint_is_idempotent(self):
        self.client.post(
            "/api/v1/finance/bills",
            headers=self.headers_a,
            json={
                "client_id": "bill-electric",
                "merchant": "Nordic Energy",
                "amount": 145.5,
                "due_date": "Oct 28",
                "category": "utilities",
            },
        )
        pay_1 = self.client.post(
            "/api/v1/finance/bills/by-client-id/bill-electric/pay",
            headers=self.headers_a,
        )
        self.assertEqual(pay_1.status_code, 200)
        self.assertFalse(pay_1.json()["already_paid"])
        self.assertTrue(pay_1.json()["bill"]["is_paid"])
        self.assertEqual(pay_1.json()["transaction"]["linked_bill_id"], "bill-electric")

        # Repeat call is idempotent
        pay_2 = self.client.post(
            "/api/v1/finance/bills/by-client-id/bill-electric/pay",
            headers=self.headers_a,
        )
        self.assertEqual(pay_2.status_code, 200)
        self.assertTrue(pay_2.json()["already_paid"])

        txs = self.client.get("/api/v1/finance/transactions", headers=self.headers_a).json()
        self.assertEqual(len(txs), 1)

    def test_sync_idempotency_tombstones_and_cross_user_isolation(self):
        sync_payload = {
            "transactions": [
                {
                    "client_id": "shared-tx-1",
                    "title": "Alpha Groceries",
                    "amount": 55.25,
                    "category": "Groceries",
                    "transaction_type": "debit",
                    "month_key": "2024-10",
                }
            ],
            "bills": [
                {
                    "client_id": "shared-bill-1",
                    "merchant": "Alpha Power",
                    "amount": 120.0,
                    "due_date": "Oct 29",
                    "category": "utilities",
                }
            ],
            "subscriptions": [
                {
                    "client_id": "shared-sub-1",
                    "name": "Alpha Music",
                    "monthly_cost": 10.99,
                    "icon_type": "audio",
                }
            ],
            "budgets": [
                {
                    "client_id": "budget-monthly-default",
                    "limit_amount": 3500.0,
                }
            ],
        }

        r1 = self.client.post("/api/v1/finance/sync", headers=self.headers_a, json=sync_payload)
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(len(r1.json()["transactions"]), 1)
        self.assertEqual(len(r1.json()["bills"]), 1)
        self.assertEqual(len(r1.json()["subscriptions"]), 1)
        self.assertEqual(len(r1.json()["budgets"]), 1)

        # User B can use the EXACT SAME client_ids cleanly without conflict
        r_b = self.client.post("/api/v1/finance/sync", headers=self.headers_b, json=sync_payload)
        self.assertEqual(r_b.status_code, 200)
        self.assertEqual(len(r_b.json()["transactions"]), 1)

        # Repeat sync with updated amount for User A produces zero duplicates
        sync_payload["transactions"][0]["amount"] = 70.0
        r2 = self.client.post("/api/v1/finance/sync", headers=self.headers_a, json=sync_payload)
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(len(r2.json()["transactions"]), 1)
        self.assertEqual(r2.json()["transactions"][0]["amount"], 70.0)

        # Cross-user numeric ID isolation: User B cannot inspect or delete User A's records
        alpha_tx_id = r2.json()["transactions"][0]["id"]
        alpha_bill_id = r2.json()["bills"][0]["id"]
        self.assertEqual(
            self.client.get(f"/api/v1/finance/transactions/{alpha_tx_id}", headers=self.headers_b).status_code,
            404,
        )
        self.assertEqual(
            self.client.delete(f"/api/v1/finance/bills/{alpha_bill_id}", headers=self.headers_b).status_code,
            404,
        )

        # Tombstone deletion for User A leaves User B untouched
        del_sync = self.client.post(
            "/api/v1/finance/sync",
            headers=self.headers_a,
            json={
                "deleted_transaction_client_ids": ["shared-tx-1"],
                "deleted_bill_client_ids": ["shared-bill-1"],
                "deleted_subscription_client_ids": ["shared-sub-1"],
                "deleted_budget_client_ids": ["budget-monthly-default"],
            },
        )
        self.assertEqual(del_sync.status_code, 200)
        self.assertEqual(del_sync.json()["transactions"], [])
        self.assertEqual(del_sync.json()["bills"], [])
        self.assertEqual(del_sync.json()["subscriptions"], [])
        self.assertEqual(del_sync.json()["budgets"], [])

        # User B still owns all of theirs
        summary_b = self.client.get("/api/v1/finance/summary?month_key=2024-10", headers=self.headers_b)
        self.assertEqual(summary_b.json()["total_spending"], 55.25)
        self.assertEqual(summary_b.json()["unpaid_bills_count"], 1)
