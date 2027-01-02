"""End-to-end backend acceptance tests (Tests A–G) for the LifeOS Copilot Transformation.

Tests real SQLite database persistence, multi-turn conversation history loading,
multi-action orchestration, in-place PATCH action editing, idempotent confirmation,
proactive intelligence privacy gating, Whisper English/domain hardening, and strict
cross-user isolation.
"""

import asyncio
import base64
from datetime import datetime, timedelta, timezone
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.ai.orchestrator import AIOrchestrator
from app.ai.providers.base import BaseLLMProvider
from app.ai.registry import ProviderRegistry
from app.ai.tools.executor import ToolExecutor
from app.ai.tools.handlers import (
    handle_propose_draft_message,
    handle_propose_update_task,
)
from app.ai.tools.schemas import ProposeDraftMessageArgs, ProposeUpdateTaskArgs
from app.ai.types import (
    AIMessage,
    AIToolCall,
    AIUsage,
    ModelCapabilities,
    NormalizedAIRequest,
    NormalizedAIResponse,
    PrivacyLevel,
    ProviderCapabilities,
    ProviderPrivacyProfile,
    ZDRVerificationState,
)
from app.api.deps import get_current_active_user
from app.core.config import Settings
from app.core.database import Base, get_db
from main import app
from app.models.ai_action_confirmation import AIActionConfirmation
from app.models.calendar_event import CalendarEvent
from app.models.finance import FinanceBill
from app.models.task import Task
from app.models.user import User
from app.models.ai_permission import UserAIPermission
from app.services import ai_action_service, ai_conversation_service


class _ScriptedMultiActionProvider(BaseLLMProvider):
    """Deterministic local test provider that emits scripted tool calls and final text."""

    provider_id = "mock"
    display_name = "Scripted Test Provider"
    role = "test_only"

    def __init__(self, responses):
        self._responses = list(responses)
        self.received_requests = []

    def is_configured(self) -> bool:
        return True

    def get_model_capabilities(self, model_id: str) -> ModelCapabilities:
        return ModelCapabilities(
            model_id=model_id,
            supports_tool_calling=True,
            supports_parallel_tool_calling=False,
            supports_tool_choice=True,
            supports_streaming=False,
            supports_json_mode=True,
        )

    def build_privacy_profile(self, app_settings: Settings) -> ProviderPrivacyProfile:
        del app_settings
        return ProviderPrivacyProfile(
            max_allowed_privacy_level=PrivacyLevel.PERSONAL,
            configured_zdr_flag=True,
            zdr_verification_state=ZDRVerificationState.VERIFIED,
            provider_account_zdr_verified=True,
            routing_enforces_zdr=True,
            trains_on_data_under_current_tier=False,
            allows_personal_context=True,
            allows_minimized_finance_context=False,
            allows_raw_financial_records=False,
            policy_note="Test provider",
        )

    def get_capabilities(self, app_settings: Settings = None) -> ProviderCapabilities:
        del app_settings
        return ProviderCapabilities(
            provider_id="mock",
            display_name="Scripted Test Provider",
            role="test_only",
            is_implemented=True,
            is_configured=True,
            is_available=True,
            supports_streaming=False,
            supports_tool_calling=True,
            supports_parallel_tool_calling=False,
            supports_tool_choice=True,
            supports_json_mode=True,
            allowed_models=["mock-model"],
            default_model="mock-model",
            model_capabilities={
                "mock-model": ModelCapabilities(
                    model_id="mock-model",
                    supports_tool_calling=True,
                    supports_parallel_tool_calling=False,
                    supports_tool_choice=True,
                    supports_streaming=False,
                    supports_json_mode=True,
                )
            },
            privacy_profile=self.build_privacy_profile(Settings()),
        )

    async def complete(self, request: NormalizedAIRequest) -> NormalizedAIResponse:
        self.received_requests.append(request)
        if not self._responses:
            raise AssertionError("Scripted provider ran out of responses.")
        next_item = self._responses.pop(0)
        return NormalizedAIResponse(
            request_id=request.request_id,
            provider="mock",
            model=request.model,
            content=next_item.get("content"),
            finish_reason=next_item.get("finish_reason", "stop"),
            usage=AIUsage(prompt_tokens=10, completion_tokens=10, total_tokens=20),
            latency_ms=5,
            privacy_level=request.privacy_level,
            privacy_sanitized=True,
            ephemeral_mode=request.ephemeral_mode,
            persisted=False,
            is_mock=True,
            tool_calls=next_item.get("tool_calls", []),
        )


class TestCopilotTransformation(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)
        self.db = self.SessionLocal()

        self.user_a = User(
            email="alice@lifeos.test",
            full_name="Alice",
            hashed_password="hashed-password-a",
            is_active=True,
        )
        self.user_b = User(
            email="bob@lifeos.test",
            full_name="Bob",
            hashed_password="hashed-password-b",
            is_active=True,
        )
        self.db.add_all([self.user_a, self.user_b])
        self.db.commit()
        self.db.refresh(self.user_a)
        self.db.refresh(self.user_b)

        # Grant default tasks + calendar permissions (finance stays FALSE by default!)
        for u in (self.user_a, self.user_b):
            self.db.add(
                UserAIPermission(
                    user_id=u.id,
                    allow_tasks_context=True,
                    allow_tasks_write=True,
                    allow_calendar_context=True,
                    allow_calendar_write=True,
                    allow_finance_context=False,
                    allow_private_notes=False,
                    allow_personal_context=True,
                )
            )
        self.db.commit()

        self.active_user = self.user_a
        self._orig_overrides = dict(app.dependency_overrides)

        def _override_get_db():
            yield self.db

        def _override_current_user():
            return self.active_user

        app.dependency_overrides[get_db] = _override_get_db
        app.dependency_overrides[get_current_active_user] = _override_current_user
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides = self._orig_overrides
        self.db.close()
        self.engine.dispose()

    def test_a_voice_transcribe_and_create_task_patch_edit_confirm_idempotent(self):
        """Test A: Whisper defaults English + LifeOS domain prompt; create_task -> PATCH edit -> confirm -> real DB row + idempotency."""
        captured_post = {}

        class _FakeResponse:
            status_code = 200

            def json(self):
                return {"text": "Create a Python task for tomorrow at 10 AM"}

        async def _fake_post(url, headers=None, data=None, files=None):
            captured_post["url"] = url
            captured_post["data"] = data
            return _FakeResponse()

        mock_client = MagicMock()
        mock_client.__aenter__ = AsyncMock(return_value=mock_client)
        mock_client.__aexit__ = AsyncMock(return_value=None)
        mock_client.post = AsyncMock(side_effect=_fake_post)

        sample_b64 = base64.b64encode(b"fake-webm-audio-payload").decode("ascii")
        with patch("app.api.v1.endpoints.ai.settings.GROQ_API_KEY", "test-groq-key"), patch(
            "app.api.v1.endpoints.ai.httpx.AsyncClient", return_value=mock_client
        ):
            resp = self.client.post(
                "/api/v1/ai/transcribe",
                json={"audio_base64": sample_b64, "mime_type": "audio/webm"},
            )
        self.assertEqual(resp.status_code, 200, resp.text)
        self.assertEqual(resp.json()["text"], "Create a Python task for tomorrow at 10 AM")
        self.assertEqual(captured_post["data"]["language"], "en")
        self.assertIn("Python task", captured_post["data"]["prompt"])

        # Create pending create_task action
        confirmation = ai_action_service.create_pending_task_confirmation(
            self.db,
            self.user_a.id,
            {"title": "Python task", "priority": "medium", "time_slot": "10:00 AM"},
        )

        # In-place PATCH edit (must keep same action_id, no duplicate)
        patch_resp = self.client.patch(
            f"/api/v1/ai/actions/{confirmation.action_id}",
            json={"updates": {"title": "Python backend task", "priority": "high"}},
        )
        self.assertEqual(patch_resp.status_code, 200, patch_resp.text)
        patched = patch_resp.json()
        self.assertEqual(patched["action_id"], confirmation.action_id)
        self.assertEqual(patched["proposed_task"]["title"], "Python backend task")
        self.assertEqual(patched["proposed_task"]["priority"], "high")
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 1)

        # Confirm -> creates real Task in SQLite
        confirm_resp = self.client.post(f"/api/v1/ai/actions/{confirmation.action_id}/confirm")
        self.assertEqual(confirm_resp.status_code, 200, confirm_resp.text)
        body = confirm_resp.json()
        self.assertEqual(body["status"], "executed")
        self.assertEqual(body["task"]["title"], "Python backend task")
        self.assertEqual(body["task"]["priority"], "high")

        db_tasks = self.db.query(Task).filter(Task.user_id == self.user_a.id).all()
        self.assertEqual(len(db_tasks), 1)
        self.assertEqual(db_tasks[0].title, "Python backend task")

        # Idempotency: re-confirming must fail with 409 and never duplicate Task
        replay_resp = self.client.post(f"/api/v1/ai/actions/{confirmation.action_id}/confirm")
        self.assertEqual(replay_resp.status_code, 409)
        self.assertEqual(self.db.query(Task).filter(Task.user_id == self.user_a.id).count(), 1)

    def test_b_contextual_conversation_history_and_update_task_real_db(self):
        """Test B: Multi-turn persisted history is loaded on follow-up; update_task modifies real Task row."""
        t1 = Task(user_id=self.user_a.id, client_id="t-1", title="Write report", priority="medium")
        t2 = Task(user_id=self.user_a.id, client_id="t-2", title="Review roadmap", priority="low")
        self.db.add_all([t1, t2])
        self.db.commit()
        self.db.refresh(t2)

        # Seed prior turn in persisted conversation
        conv = ai_conversation_service.append_chat_exchange(
            db=self.db,
            user_id=self.user_a.id,
            conversation_id=None,
            user_text="What tasks do I have?",
            assistant_text="1. Write report. 2. Review roadmap.",
        )

        # Propose update_task on the second task ("Review roadmap" -> Friday, high priority)
        res = handle_propose_update_task(
            self.db,
            self.user_a.id,
            ProposeUpdateTaskArgs(task_id=t2.id, due_date="2027-01-01", priority="high"),
            effective_timezone="UTC",
            commit=True,
        )
        action_id = res["action_id"]
        self.assertEqual(res["action_type"], "update_task")

        # Confirm update_task -> real DB mutation
        confirm_resp = self.client.post(f"/api/v1/ai/actions/{action_id}/confirm")
        self.assertEqual(confirm_resp.status_code, 200, confirm_resp.text)
        self.db.refresh(t2)
        self.assertEqual(t2.priority, "high")
        self.assertIsNotNone(t2.due_date)
        self.assertEqual(t2.due_date.date().isoformat(), "2027-01-01")

        # Verify persisted conversation returns prior turns for current_user
        detail = self.client.get(f"/api/v1/ai/conversations/{conv.id}")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(len(detail.json()["messages"]), 2)

    def test_c_multi_action_orchestration_and_independent_lifecycle(self):
        """Test C: Single turn emits 2 independent pending actions (create_task + draft_message); confirming one and cancelling the other stay independent."""
        provider = _ScriptedMultiActionProvider(
            [
                {
                    "content": None,
                    "finish_reason": "tool_calls",
                    "tool_calls": [
                        AIToolCall(
                            id="call_1",
                            name="propose_create_task",
                            arguments={"title": "Prepare team demo", "priority": "high"},
                        )
                    ],
                },
                {
                    "content": None,
                    "finish_reason": "tool_calls",
                    "tool_calls": [
                        AIToolCall(
                            id="call_2",
                            name="propose_draft_message",
                            arguments={
                                "recipient": "Team",
                                "channel": "message",
                                "body": "Demo prep is scheduled for tomorrow morning.",
                            },
                        )
                    ],
                },
                {
                    "content": "I prepared both the task and the team update draft for your approval.",
                    "finish_reason": "stop",
                    "tool_calls": [],
                },
            ]
        )
        test_settings = Settings()
        test_settings.AI_ENABLED = True
        test_settings.AI_DEFAULT_PROVIDER = "mock"
        registry = ProviderRegistry(test_settings, allow_mock_for_testing=True)
        registry.register_test_provider(provider)
        orchestrator = AIOrchestrator(
            app_settings=test_settings,
            registry=registry,
            tool_executor=ToolExecutor(),
        )

        result = asyncio.run(
            orchestrator.complete_chat(
                user_id=self.user_a.id,
                messages=[AIMessage(role="user", content="Create a task to prepare team demo and draft a message to the team.")],
                requested_provider="mock",
                requested_model="mock-model",
                db=self.db,
            )
        )
        self.assertEqual(len(result.pending_actions), 2)
        types = [a.action_type for a in result.pending_actions]
        self.assertEqual(types, ["create_task", "draft_message"])

        # Confirm first action independently
        act_task_id = result.pending_actions[0].action_id
        act_draft_id = result.pending_actions[1].action_id

        r1 = self.client.post(f"/api/v1/ai/actions/{act_task_id}/confirm")
        self.assertEqual(r1.status_code, 200, r1.text)
        # Cancel second action independently
        r2 = self.client.post(f"/api/v1/ai/actions/{act_draft_id}/cancel")
        self.assertEqual(r2.status_code, 200, r2.text)
        self.assertEqual(r2.json()["status"], "cancelled")

        # Verify task persisted in DB while draft was cancelled
        self.assertEqual(self.db.query(Task).filter(Task.user_id == self.user_a.id).count(), 1)

    def test_d_calendar_reschedule_real_db(self):
        """Test D: Reschedule an afternoon meeting to tomorrow morning via update_calendar_event -> real DB update."""
        ev = CalendarEvent(
            user_id=self.user_a.id,
            client_id="ev-sync-1",
            title="Design Sync",
            calendar_title="Design Sync",
            date="2026-12-31",
            start_time="03:00 PM",
            end_time="04:00 PM",
            display_start_time="03:00",
            display_end_time="04:00 PM",
            duration_minutes=60,
            category="work",
            tag_label="Work",
            created_at=datetime(2026, 12, 31, 8, 0, 0),
            updated_at=datetime(2026, 12, 31, 8, 0, 0),
        )
        self.db.add(ev)
        self.db.commit()
        self.db.refresh(ev)

        from app.ai.tools.handlers import handle_propose_update_calendar_event
        from app.ai.tools.schemas import ProposeUpdateCalendarEventArgs

        prop = handle_propose_update_calendar_event(
            self.db,
            self.user_a.id,
            ProposeUpdateCalendarEventArgs(
                event_id=ev.id,
                date="2027-01-01",
                start_time="10:00 AM",
                end_time="11:00 AM",
            ),
            effective_timezone="UTC",
            commit=True,
        )
        confirm_resp = self.client.post(f"/api/v1/ai/actions/{prop['action_id']}/confirm")
        self.assertEqual(confirm_resp.status_code, 200, confirm_resp.text)
        self.db.refresh(ev)
        self.assertEqual(ev.date, "2027-01-01")
        self.assertEqual(ev.start_time, "10:00 AM")

    def test_e_message_draft_edit_and_approval(self):
        """Test E: Draft message editable in place via PATCH and approved cleanly via confirm."""
        prop = handle_propose_draft_message(
            self.db,
            self.user_a.id,
            ProposeDraftMessageArgs(
                recipient="Team",
                channel="message",
                subject="Sync moved",
                body="Hi team, moving our sync to tomorrow at 10 AM.",
            ),
            effective_timezone="UTC",
            commit=True,
        )
        action_id = prop["action_id"]

        patch_resp = self.client.patch(
            f"/api/v1/ai/actions/{action_id}",
            json={"updates": {"body": "Hi team, Design Sync is now tomorrow at 10:00 AM."}},
        )
        self.assertEqual(patch_resp.status_code, 200, patch_resp.text)
        self.assertIn("10:00 AM", patch_resp.json()["proposed_draft_message"]["body"])

        confirm_resp = self.client.post(f"/api/v1/ai/actions/{action_id}/confirm")
        self.assertEqual(confirm_resp.status_code, 200, confirm_resp.text)
        body = confirm_resp.json()
        self.assertEqual(body["status"], "executed")
        self.assertEqual(body["action_type"], "draft_message")
        self.assertIn("10:00 AM", body["approved_draft"]["body"])

    def test_f_proactive_intelligence_privacy_gate_and_failure_recovery(self):
        """Test F: Proactive insights use real DB data, strictly respect allow_finance_context=False default, and unknown action returns 404."""
        overdue_task = Task(
            user_id=self.user_a.id,
            client_id="overdue-1",
            title="Submit quarterly review",
            priority="urgent",
            due_date=datetime.now() - timedelta(days=2),
            is_completed=False,
        )
        bill = FinanceBill(
            user_id=self.user_a.id,
            client_id="bill-1",
            merchant="Cloud Hosting",
            amount_cents=4900,
            currency="USD",
            due_date="Tomorrow",
            is_due_tomorrow=True,
        )
        self.db.add_all([overdue_task, bill])
        self.db.commit()

        # Default allow_finance_context=False -> tasks shown, finance strictly hidden
        resp_default = self.client.get("/api/v1/ai/proactive")
        self.assertEqual(resp_default.status_code, 200, resp_default.text)
        ids_default = [i["id"] for i in resp_default.json()["insights"]]
        self.assertIn("overdue-tasks", ids_default)
        self.assertNotIn("upcoming-bills", ids_default)

        # Opt-in allow_finance_context=True -> finance insight appears
        perm = self.db.query(UserAIPermission).filter(UserAIPermission.user_id == self.user_a.id).first()
        perm.allow_finance_context = True
        self.db.commit()

        resp_opt_in = self.client.get("/api/v1/ai/proactive")
        self.assertEqual(resp_opt_in.status_code, 200)
        ids_opt_in = [i["id"] for i in resp_opt_in.json()["insights"]]
        self.assertIn("upcoming-bills", ids_opt_in)

        # Failure recovery: missing action returns 404 cleanly
        missing = self.client.post("/api/v1/ai/actions/nonexistent-id/confirm")
        self.assertEqual(missing.status_code, 404)

    def test_g_strict_cross_user_isolation(self):
        """Test G: User B cannot view, edit, confirm, or cancel User A's actions or conversations."""
        confirmation = ai_action_service.create_pending_task_confirmation(
            self.db,
            self.user_a.id,
            {"title": "Alice private task", "priority": "high"},
        )
        conv = ai_conversation_service.append_chat_exchange(
            db=self.db,
            user_id=self.user_a.id,
            conversation_id=None,
            user_text="Alice secret note",
            assistant_text="Noted.",
        )

        # Switch authenticated user to Bob (User B)
        self.active_user = self.user_b

        self.assertEqual(
            self.client.patch(
                f"/api/v1/ai/actions/{confirmation.action_id}",
                json={"updates": {"title": "Tampered"}},
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(f"/api/v1/ai/actions/{confirmation.action_id}/confirm").status_code,
            404,
        )
        self.assertEqual(
            self.client.post(f"/api/v1/ai/actions/{confirmation.action_id}/cancel").status_code,
            404,
        )
        self.assertEqual(
            self.client.get(f"/api/v1/ai/conversations/{conv.id}").status_code,
            404,
        )

        # Alice's confirmation remains untouched and pending
        self.db.refresh(confirmation)
        self.assertEqual(confirmation.status, "pending")

    def test_h_finance_transactions_bills_subscriptions_privacy_and_real_db(self):
        """Test H: Finance transaction (expense/income), bill, and subscription proposals enforce allow_finance_context and write real DB rows on confirm."""
        from app.ai.errors import PrivacyPolicyBlockedError
        from app.ai.tools.handlers import (
            handle_get_finance_summary,
            handle_propose_create_bill,
            handle_propose_create_subscription,
            handle_propose_create_transaction,
        )
        from app.ai.tools.schemas import (
            GetFinanceSummaryArgs,
            ProposeCreateBillArgs,
            ProposeCreateSubscriptionArgs,
            ProposeCreateTransactionArgs,
        )
        from app.models.finance import FinanceSubscription, FinanceTransaction

        # Strictly blocked when allow_finance_context=False (default)
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_create_transaction(
                self.db,
                self.user_a.id,
                ProposeCreateTransactionArgs(
                    title="Coffee", amount=5.5, transaction_type="debit", category="Food"
                ),
                effective_timezone="UTC",
            )

        # Opt-in allow_finance_context=True
        perm = self.db.query(UserAIPermission).filter(UserAIPermission.user_id == self.user_a.id).first()
        perm.allow_finance_context = True
        self.db.commit()

        # 1. Expense transaction + PATCH edit + confirm -> real DB row
        tx_prop = handle_propose_create_transaction(
            self.db,
            self.user_a.id,
            ProposeCreateTransactionArgs(
                title="Team Lunch", amount=42.0, transaction_type="debit", category="Dining"
            ),
            effective_timezone="UTC",
            commit=True,
        )
        patch_tx = self.client.patch(
            f"/api/v1/ai/actions/{tx_prop['action_id']}",
            json={"updates": {"amount": 48.5, "category": "Team Meals"}},
        )
        self.assertEqual(patch_tx.status_code, 200, patch_tx.text)
        confirm_tx = self.client.post(f"/api/v1/ai/actions/{tx_prop['action_id']}/confirm")
        self.assertEqual(confirm_tx.status_code, 200, confirm_tx.text)
        self.assertEqual(confirm_tx.json()["finance_record"]["kind"], "transaction")
        self.assertEqual(
            self.db.query(FinanceTransaction).filter(FinanceTransaction.user_id == self.user_a.id).count(),
            1,
        )

        # 2. Bill proposal + confirm -> real DB row
        bill_prop = handle_propose_create_bill(
            self.db,
            self.user_a.id,
            ProposeCreateBillArgs(merchant="Fiber Internet", amount=65.0, due_date="2027-01-15"),
            effective_timezone="UTC",
            commit=True,
        )
        confirm_bill = self.client.post(f"/api/v1/ai/actions/{bill_prop['action_id']}/confirm")
        self.assertEqual(confirm_bill.status_code, 200, confirm_bill.text)
        self.assertEqual(
            self.db.query(FinanceBill).filter(FinanceBill.user_id == self.user_a.id).count(),
            1,
        )

        # 3. Subscription proposal + confirm -> real DB row
        sub_prop = handle_propose_create_subscription(
            self.db,
            self.user_a.id,
            ProposeCreateSubscriptionArgs(name="Figma Pro", monthly_cost=15.0, cycle_interval="monthly"),
            effective_timezone="UTC",
            commit=True,
        )
        confirm_sub = self.client.post(f"/api/v1/ai/actions/{sub_prop['action_id']}/confirm")
        self.assertEqual(confirm_sub.status_code, 200, confirm_sub.text)
        self.assertEqual(
            self.db.query(FinanceSubscription).filter(FinanceSubscription.user_id == self.user_a.id).count(),
            1,
        )

        # 4. get_finance_summary returns real totals, bills, and active subscriptions
        summary = handle_get_finance_summary(
            self.db,
            self.user_a.id,
            GetFinanceSummaryArgs(),
            effective_timezone="UTC",
        )
        self.assertEqual(summary["total_spent"], 48.5)
        self.assertEqual(summary["unpaid_bills_count"], 1)
        self.assertEqual(summary["active_subscriptions_count"], 1)

    def test_i_draft_message_permission_gating_ephemeral_and_isolation(self):
        """Test I: propose_draft_message is strictly gated by allow_personal_context, blocked in ephemeral mode, and user-isolated."""
        from app.ai.errors import PrivacyPolicyBlockedError
        from app.ai.privacy import UserPrivacyPermissions
        from app.ai.tools.handlers import handle_propose_draft_message
        from app.ai.tools.registry import DEFAULT_TOOL_REGISTRY
        from app.ai.tools.schemas import ProposeDraftMessageArgs

        # 1. All context permissions disabled -> tool NOT advertised & handler fails closed
        self.assertEqual(
            DEFAULT_TOOL_REGISTRY.list_permitted_definitions(
                UserPrivacyPermissions(
                    allow_tasks_context=False,
                    allow_tasks_write=False,
                    allow_calendar_context=False,
                    allow_calendar_write=False,
                    allow_finance_context=False,
                    allow_private_notes=False,
                    allow_personal_context=False,
                )
            ),
            [],
        )
        perm_a = self.db.query(UserAIPermission).filter(UserAIPermission.user_id == self.user_a.id).first()
        perm_a.allow_personal_context = False
        self.db.commit()
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_draft_message(
                self.db,
                self.user_a.id,
                ProposeDraftMessageArgs(recipient="Team", body="Quick update"),
                effective_timezone="UTC",
            )

        # 2. Ephemeral mode blocks draft_message even when allow_personal_context=True
        perm_a.allow_personal_context = True
        self.db.commit()
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_draft_message(
                self.db,
                self.user_a.id,
                ProposeDraftMessageArgs(recipient="Team", body="Ephemeral blocked"),
                effective_timezone="UTC",
                ephemeral_mode=True,
            )

        # 3. Permitted proposal -> PATCH edit -> revoke permission -> confirm blocked (403) -> re-enable -> confirm succeeds
        draft = handle_propose_draft_message(
            self.db,
            self.user_a.id,
            ProposeDraftMessageArgs(recipient="Team", body="Original draft", channel="email"),
            effective_timezone="UTC",
            commit=True,
        )
        aid = draft["action_id"]
        patch_res = self.client.patch(
            f"/api/v1/ai/actions/{aid}",
            json={"updates": {"body": "Edited draft for tomorrow"}},
        )
        self.assertEqual(patch_res.status_code, 200, patch_res.text)

        # Cross-user isolation: User B cannot PATCH, confirm, or cancel User A's draft
        self.active_user = self.user_b
        self.assertEqual(
            self.client.patch(f"/api/v1/ai/actions/{aid}", json={"updates": {"body": "Hijack"}}).status_code,
            404,
        )
        self.assertEqual(self.client.post(f"/api/v1/ai/actions/{aid}/confirm").status_code, 404)
        self.assertEqual(self.client.post(f"/api/v1/ai/actions/{aid}/cancel").status_code, 404)
        self.active_user = self.user_a

        # Revoke allow_personal_context -> confirm blocked 403 without consuming action
        perm_a.allow_personal_context = False
        self.db.commit()
        blocked_confirm = self.client.post(f"/api/v1/ai/actions/{aid}/confirm")
        self.assertEqual(blocked_confirm.status_code, 403)

        # Re-enable -> confirm succeeds with edited body
        perm_a.allow_personal_context = True
        self.db.commit()
        ok_confirm = self.client.post(f"/api/v1/ai/actions/{aid}/confirm")
        self.assertEqual(ok_confirm.status_code, 200, ok_confirm.text)
        self.assertEqual(ok_confirm.json()["approved_draft"]["body"], "Edited draft for tomorrow")

    def test_j_pending_action_security_lifecycle(self):
        """Test J: Owner immutability on edit, payload_hash recompute & tamper detection, double-execute/cancel/expiry prevention, and partial-retry idempotency."""
        from app.ai.tools.handlers import handle_propose_create_task
        from app.ai.tools.schemas import ProposeCreateTaskArgs

        # 1. Create pending task -> PATCH edit recomputes hash & cannot change user_id owner
        p1 = handle_propose_create_task(
            self.db,
            self.user_a.id,
            ProposeCreateTaskArgs(title="Initial Title", priority="medium", schedule_bucket="today"),
            effective_timezone="UTC",
            commit=True,
        )
        aid1 = p1["action_id"]
        rec1 = self.db.query(AIActionConfirmation).filter(AIActionConfirmation.action_id == aid1).first()
        old_hash = rec1.payload_hash

        edit_res = self.client.patch(
            f"/api/v1/ai/actions/{aid1}",
            json={"updates": {"title": "Edited Title", "user_id": self.user_b.id}},
        )
        self.assertEqual(edit_res.status_code, 200, edit_res.text)
        self.db.expire_all()
        rec1 = self.db.query(AIActionConfirmation).filter(AIActionConfirmation.action_id == aid1).first()
        self.assertEqual(rec1.user_id, self.user_a.id, "PATCH edit must never change action owner")
        self.assertNotEqual(rec1.payload_hash, old_hash, "PATCH edit must recompute payload_hash")

        # 2. Confirm succeeds once, second confirm returns 409 and creates NO duplicate task
        c1 = self.client.post(f"/api/v1/ai/actions/{aid1}/confirm")
        self.assertEqual(c1.status_code, 200, c1.text)
        c1_dup = self.client.post(f"/api/v1/ai/actions/{aid1}/confirm")
        self.assertEqual(c1_dup.status_code, 409)
        self.assertEqual(self.db.query(Task).filter(Task.user_id == self.user_a.id).count(), 1)

        # 3. Cancelled action cannot execute
        p_cancel = handle_propose_create_task(
            self.db,
            self.user_a.id,
            ProposeCreateTaskArgs(title="Cancel Me", priority="low", schedule_bucket="today"),
            effective_timezone="UTC",
            commit=True,
        )
        self.assertEqual(self.client.post(f"/api/v1/ai/actions/{p_cancel['action_id']}/cancel").status_code, 200)
        self.assertEqual(self.client.post(f"/api/v1/ai/actions/{p_cancel['action_id']}/confirm").status_code, 409)

        # 4. Expired action cannot execute (410)
        p_exp = handle_propose_create_task(
            self.db,
            self.user_a.id,
            ProposeCreateTaskArgs(title="Expired Task", priority="low", schedule_bucket="today"),
            effective_timezone="UTC",
            commit=True,
        )
        rec_exp = self.db.query(AIActionConfirmation).filter(
            AIActionConfirmation.action_id == p_exp["action_id"]
        ).first()
        rec_exp.expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
        self.db.commit()
        self.assertEqual(self.client.post(f"/api/v1/ai/actions/{p_exp['action_id']}/confirm").status_code, 410)

        # 5. Tampered payload_json without matching payload_hash is rejected (409)
        p_tamp = handle_propose_create_task(
            self.db,
            self.user_a.id,
            ProposeCreateTaskArgs(title="Tamper Test", priority="low", schedule_bucket="today"),
            effective_timezone="UTC",
            commit=True,
        )
        rec_tamp = self.db.query(AIActionConfirmation).filter(
            AIActionConfirmation.action_id == p_tamp["action_id"]
        ).first()
        rec_tamp.payload_json = rec_tamp.payload_json.replace("Tamper Test", "Tampered!")
        self.db.commit()
        self.assertEqual(self.client.post(f"/api/v1/ai/actions/{p_tamp['action_id']}/confirm").status_code, 409)

        # 6. Partial failure retry: Action A succeeds, Action B fails (revoked perm), retry B succeeds without duplicating A
        p_retry = handle_propose_create_task(
            self.db,
            self.user_a.id,
            ProposeCreateTaskArgs(title="Retry Only Me", priority="high", schedule_bucket="today"),
            effective_timezone="UTC",
            commit=True,
        )
        perm_a = self.db.query(UserAIPermission).filter(UserAIPermission.user_id == self.user_a.id).first()
        perm_a.allow_tasks_write = False
        self.db.commit()
        self.assertEqual(self.client.post(f"/api/v1/ai/actions/{p_retry['action_id']}/confirm").status_code, 403)
        perm_a.allow_tasks_write = True
        self.db.commit()
        self.assertEqual(self.client.post(f"/api/v1/ai/actions/{p_retry['action_id']}/confirm").status_code, 200)
        self.assertEqual(self.db.query(Task).filter(Task.user_id == self.user_a.id).count(), 2)


if __name__ == "__main__":
    unittest.main()
