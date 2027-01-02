"""Stage 5.0-M4 comprehensive backend & concurrency tests for controlled AI Task completion."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app.ai.errors import (  # noqa: E402
    AIActionConflictError,
    AIActionExpiredError,
    AIActionNotFoundError,
    InvalidAIRequestError,
    PrivacyPolicyBlockedError,
)
from app.ai.instructions import build_system_instruction  # noqa: E402
from app.ai.orchestrator import AIOrchestrator  # noqa: E402
from app.ai.privacy import PrivacyEngine  # noqa: E402
from app.ai.providers.base import MockProvider  # noqa: E402
from app.ai.registry import ProviderRegistry  # noqa: E402
from app.ai.tools import (  # noqa: E402
    APPROVED_TOOL_DOMAINS,
    DEFAULT_TOOL_REGISTRY,
    ProposeCompleteTaskArgs,
    TOOL_ARGUMENT_SPECS,
    ToolExecutor,
    build_default_tool_registry,
    handle_propose_complete_task,
)
from app.ai.types import (  # noqa: E402
    AIMessage,
    AIPendingAction,
    AIToolCall,
    AIUsage,
    NormalizedAIResponse,
    PrivacyLevel,
    RuntimePrivacyRestrictions,
    UserPrivacyPermissions,
)
from app.api.deps import get_db  # noqa: E402
from app.api.v1.endpoints.ai import get_ai_orchestrator  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.ai_action_confirmation import (  # noqa: E402
    ACTION_STATUS_CANCELLED,
    ACTION_STATUS_EXECUTED,
    ACTION_STATUS_EXPIRED,
    ACTION_STATUS_PENDING,
    ACTION_TYPE_COMPLETE_TASK,
    ACTION_TYPE_CREATE_TASK,
    AIActionConfirmation,
    utc_now,
)
from app.models.task import Task  # noqa: E402
from app.models.user import User  # noqa: E402
from app.schemas.task import TaskCreate, TaskUpdate  # noqa: E402
from app.services import ai_action_service, task_service  # noqa: E402
from app.services.ai_permission_service import update_user_ai_permissions  # noqa: E402
from app.services.user_preference_service import update_user_timezone  # noqa: E402
from main import app  # noqa: E402

AI_ENV_KEYS = (
    "AI_ENABLED",
    "AI_DEFAULT_PROVIDER",
    "AI_DEFAULT_MODEL",
    "GROQ_API_KEY",
    "GROQ_ZDR_ENABLED",
    "ENVIRONMENT",
    "SECRET_KEY",
)


class _M4TestBase(unittest.TestCase):
    """Isolated SQLite + FastAPI TestClient harness for Stage 5.0-M4."""

    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.SessionLocal = sessionmaker(
            autocommit=False,
            autoflush=False,
            bind=cls.engine,
        )

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()

    def setUp(self):
        from app.core.database import Base

        self._saved_env = {k: os.environ.get(k) for k in AI_ENV_KEYS}
        Base.metadata.create_all(bind=self.engine)
        self.db = self.SessionLocal()

        os.environ["ENVIRONMENT"] = "development"
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        os.environ["AI_DEFAULT_MODEL"] = "mock-calm-v1"
        os.environ["GROQ_API_KEY"] = "gsk_test_dummy_key_123456"
        os.environ["GROQ_ZDR_ENABLED"] = "true"
        settings.reload_config(dotenv_path=None)

        def override_get_db():
            db = self.SessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

    def tearDown(self):
        from app.core.database import Base

        app.dependency_overrides.clear()
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)
        for key, prev in self._saved_env.items():
            if prev is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = prev
        settings.reload_config(dotenv_path=None)

    def _create_user(self, email: str, password: str = "StrongPass123!") -> User:
        user = User(
            email=email,
            hashed_password=hash_password(password),
            full_name="M4 Test User",
            is_active=True,
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        return user

    def _login_headers(self, email: str, password: str = "StrongPass123!") -> dict[str, str]:
        resp = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": password},
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        return {"Authorization": f"Bearer {resp.json()['access_token']}"}

    def _create_task(
        self,
        user_id: int,
        *,
        client_id: str,
        title: str,
        due_date: datetime | None = None,
        priority: str = "medium",
        schedule_bucket: str = "today",
        is_completed: bool = False,
        completed_at: datetime | None = None,
    ) -> Task:
        return task_service.upsert_task(
            self.db,
            user_id,
            TaskCreate(
                client_id=client_id,
                title=title,
                due_date=due_date,
                priority=priority,
                schedule_bucket=schedule_bucket,
                is_completed=is_completed,
                completed_at=completed_at,
            ),
        )

    def _build_mock_orchestrator(
        self,
        *,
        scripted_outcomes,
        configured_zdr_flag: bool = True,
        provider_account_zdr_verified: bool = True,
    ) -> tuple[AIOrchestrator, MockProvider]:
        mock_provider = MockProvider(
            scripted_outcomes=scripted_outcomes,
            allow_personal=True,
            configured_zdr_flag=configured_zdr_flag,
            provider_account_zdr_verified=provider_account_zdr_verified,
            supports_tool_calling=True,
            supports_parallel_tool_calling=False,
            supports_tool_choice=True,
        )
        registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": mock_provider},
        )
        orchestrator = AIOrchestrator(
            app_settings=settings,
            registry=registry,
            tool_executor=ToolExecutor(registry=build_default_tool_registry()),
        )
        return orchestrator, mock_provider


class TestStage50M4PermissionsAndRegistration(_M4TestBase):
    """Dual permission gating, strict argument bounds, and system instruction updates."""

    def test_propose_complete_task_requires_both_context_and_write_permissions(self):
        user = self._create_user("m4_perms@example.com")
        task = self._create_task(user.id, client_id="m4-perm-task-1", title="Pay water bill")

        # 1. Both False -> zero task tools exposed
        perms_none = UserPrivacyPermissions()
        self.assertEqual(
            [d.name for d in DEFAULT_TOOL_REGISTRY.list_permitted_definitions(perms_none)],
            [],
        )

        # 2. Read-only (`allow_tasks_context=True`, `allow_tasks_write=False`) -> NO propose_complete_task
        perms_read_only = UserPrivacyPermissions(allow_tasks_context=True, allow_tasks_write=False)
        self.assertEqual(
            [d.name for d in DEFAULT_TOOL_REGISTRY.list_permitted_definitions(perms_read_only)],
            ["list_tasks", "get_task"],
        )

        # 3. Write-only (`allow_tasks_context=False`, `allow_tasks_write=True`) -> ONLY create-task tools (NO propose_complete_task)
        perms_write_only = UserPrivacyPermissions(allow_tasks_context=False, allow_tasks_write=True)
        self.assertEqual(
            [d.name for d in DEFAULT_TOOL_REGISTRY.list_permitted_definitions(perms_write_only)],
            ["prepare_task_composer", "propose_create_task"],
        )

        # Executor and handler must fail closed in write-only mode too
        update_user_ai_permissions(
            self.db, user.id, {"allow_tasks_context": False, "allow_tasks_write": True}
        )
        executor = ToolExecutor(registry=build_default_tool_registry())
        with self.assertRaises(PrivacyPolicyBlockedError):
            executor.execute(
                db=self.db,
                user_id=user.id,
                tool_call=AIToolCall(
                    id="call_complete_wo",
                    name="propose_complete_task",
                    arguments={"task_id": task.id},
                ),
            )
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_complete_task(
                self.db,
                user.id,
                ProposeCompleteTaskArgs(task_id=task.id),
            )

        # 4. Both True -> all tasks read/write tools
        perms_both = UserPrivacyPermissions(allow_tasks_context=True, allow_tasks_write=True)
        self.assertEqual(
            [d.name for d in DEFAULT_TOOL_REGISTRY.list_permitted_definitions(perms_both)],
            [
                "list_tasks",
                "get_task",
                "prepare_task_composer",
                "propose_create_task",
                "propose_update_task",
                "propose_complete_task",
            ],
        )

        # 5. Ephemeral mode -> empty list and fail-closed handler
        perms_ephem = UserPrivacyPermissions(
            allow_tasks_context=True, allow_tasks_write=True, ephemeral_mode=True
        )
        self.assertEqual(
            DEFAULT_TOOL_REGISTRY.list_permitted_definitions(perms_ephem),
            [],
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_complete_task(
                self.db,
                user.id,
                ProposeCompleteTaskArgs(task_id=task.id),
                ephemeral_mode=True,
            )

        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)
        self.db.refresh(task)
        self.assertFalse(task.is_completed)

    def test_propose_complete_task_schema_forbids_extra_fields_and_instructions_include_workflow(self):
        schema = DEFAULT_TOOL_REGISTRY.get_definition("propose_complete_task").parameters_schema
        self.assertEqual(schema.get("additionalProperties"), False)
        self.assertEqual(set(schema.get("properties", {}).keys()), {"task_id", "client_id"})
        self.assertIn("propose_complete_task", TOOL_ARGUMENT_SPECS)
        self.assertIn("propose_complete_task", APPROVED_TOOL_DOMAINS)

        with self.assertRaises(Exception):
            ProposeCompleteTaskArgs()
        with self.assertRaises(Exception):
            ProposeCompleteTaskArgs(task_id=1, is_completed=True)  # type: ignore[call-arg]
        with self.assertRaises(Exception):
            ProposeCompleteTaskArgs(task_id=1, user_id=2)  # type: ignore[call-arg]

        both_instructions = build_system_instruction(
            available_tool_names=[
                "list_tasks",
                "get_task",
                "propose_create_task",
                "propose_complete_task",
            ]
        )
        self.assertIn("propose_complete_task", both_instructions)
        self.assertIn("multiple incomplete tasks could match", both_instructions)
        self.assertIn("never edit, uncomplete, or delete tasks", both_instructions)


class TestStage50M4ProposalAndExecutionLifecycle(_M4TestBase):
    """End-to-end backend lifecycle, validation, privacy, and stale-state protection."""

    def test_end_to_end_read_propose_preview_and_explicit_confirm_completes_task(self):
        user = self._create_user("m4_e2e@example.com")
        headers = self._login_headers("m4_e2e@example.com")
        update_user_ai_permissions(
            self.db, user.id, {"allow_tasks_context": True, "allow_tasks_write": True}
        )
        update_user_timezone(self.db, user.id, "UTC")

        task = self._create_task(
            user.id,
            client_id="m4-e2e-task-1",
            title="Review project roadmap",
            due_date=datetime(2026, 11, 20, 0, 0, 0),
            priority="high",
            schedule_bucket="upcoming",
        )

        orchestrator, mock_provider = self._build_mock_orchestrator(
            scripted_outcomes=[
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    content=None,
                    tool_calls=[
                        AIToolCall(
                            id="call_m4_list",
                            name="list_tasks",
                            arguments={"search_query": "roadmap"},
                        )
                    ],
                    finish_reason="tool_calls",
                    privacy_level=req.privacy_level,
                    usage=AIUsage(),
                    is_mock=True,
                ),
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    content=None,
                    tool_calls=[
                        AIToolCall(
                            id="call_m4_complete",
                            name="propose_complete_task",
                            arguments={"task_id": task.id},
                        )
                    ],
                    finish_reason="tool_calls",
                    privacy_level=req.privacy_level,
                    usage=AIUsage(),
                    is_mock=True,
                ),
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    content="I prepared a pending completion proposal for **Review project roadmap**. Please confirm to mark it completed.",
                    finish_reason="stop",
                    privacy_level=req.privacy_level,
                    usage=AIUsage(),
                    is_mock=True,
                ),
            ]
        )

        app.dependency_overrides[get_ai_orchestrator] = lambda: orchestrator
        chat_res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={"message": "Mark my project roadmap task as done"},
        )
        self.assertEqual(chat_res.status_code, 200, chat_res.text)
        body = chat_res.json()

        pending = body["pending_action"]
        self.assertIsNotNone(pending)
        self.assertEqual(
            set(pending.keys()),
            {"action_id", "action_type", "status", "expires_at", "proposed_completion"},
        )
        self.assertNotIn("proposed_task", pending)
        self.assertEqual(pending["action_type"], "complete_task")
        self.assertEqual(pending["status"], "pending")
        self.assertEqual(
            pending["proposed_completion"],
            {
                "task_id": task.id,
                "client_id": "m4-e2e-task-1",
                "title": "Review project roadmap",
                "due_date": "2026-11-20",
                "priority": "high",
                "schedule_bucket": "upcoming",
                "is_completed": False,
            },
        )

        # Provider-facing tool message must NOT leak server action_id
        second_call_messages = mock_provider.recorded_requests[2].messages
        tool_msgs = [m for m in second_call_messages if m.role == "tool"]
        for tm in tool_msgs:
            self.assertNotIn(pending["action_id"], tm.content)

        # Before confirm: Task is still incomplete!
        self.db.expire_all()
        db_task_before = task_service.get_task_by_id(self.db, user.id, task.id)
        self.assertFalse(db_task_before.is_completed)
        self.assertIsNone(db_task_before.completed_at)

        # Confirm via authenticated endpoint
        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{pending['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_res.status_code, 200, confirm_res.text)
        confirm_body = confirm_res.json()
        self.assertEqual(confirm_body["action_id"], pending["action_id"])
        self.assertEqual(confirm_body["action_type"], "complete_task")
        self.assertEqual(confirm_body["status"], "executed")
        self.assertEqual(confirm_body["executed_entity_client_id"], "m4-e2e-task-1")
        self.assertTrue(confirm_body["task"]["is_completed"])
        self.assertIsNotNone(confirm_body["task"]["completed_at"])

        # Replaying confirm returns 409 conflict
        replay_res = self.client.post(
            f"/api/v1/ai/actions/{pending['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(replay_res.status_code, 409, replay_res.text)

    def test_ambiguous_task_matches_produce_zero_proposals_when_ai_asks_disambiguation(self):
        user = self._create_user("m4_ambig@example.com")
        headers = self._login_headers("m4_ambig@example.com")
        update_user_ai_permissions(
            self.db, user.id, {"allow_tasks_context": True, "allow_tasks_write": True}
        )
        self._create_task(user.id, client_id="m4-rep-1", title="Send Q3 report to Finance")
        self._create_task(user.id, client_id="m4-rep-2", title="Send Q3 report to Engineering")

        orchestrator, _ = self._build_mock_orchestrator(
            scripted_outcomes=[
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    content=None,
                    tool_calls=[
                        AIToolCall(
                            id="call_ambig_list",
                            name="list_tasks",
                            arguments={"search_query": "Q3 report"},
                        )
                    ],
                    finish_reason="tool_calls",
                    privacy_level=req.privacy_level,
                    usage=AIUsage(),
                    is_mock=True,
                ),
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    content="I found two incomplete tasks matching Q3 report: 'Send Q3 report to Finance' and 'Send Q3 report to Engineering'. Which one would you like to mark complete?",
                    finish_reason="stop",
                    privacy_level=req.privacy_level,
                    usage=AIUsage(),
                    is_mock=True,
                ),
            ]
        )
        app.dependency_overrides[get_ai_orchestrator] = lambda: orchestrator
        res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={"message": "Complete my Q3 report task"},
        )
        self.assertEqual(res.status_code, 200, res.text)
        self.assertIsNone(res.json()["pending_action"])
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)

    def test_missing_already_completed_mismatch_and_cross_user_isolation(self):
        user_a = self._create_user("m4_iso_a@example.com")
        user_b = self._create_user("m4_iso_b@example.com")
        headers_b = self._login_headers("m4_iso_b@example.com")
        update_user_ai_permissions(
            self.db, user_a.id, {"allow_tasks_context": True, "allow_tasks_write": True}
        )
        update_user_ai_permissions(
            self.db, user_b.id, {"allow_tasks_context": True, "allow_tasks_write": True}
        )

        task_a1 = self._create_task(user_a.id, client_id="m4-a1", title="User A open task")
        task_a2 = self._create_task(user_a.id, client_id="m4-a2", title="User A second open task")
        task_a_done = self._create_task(
            user_a.id,
            client_id="m4-adone",
            title="User A done task",
            is_completed=True,
            completed_at=datetime(2026, 11, 14, 12, 0, 0),
        )
        task_b = self._create_task(user_b.id, client_id="m4-b1", title="User B private task")

        executor = ToolExecutor(registry=build_default_tool_registry())

        # Missing task
        res_missing = executor.execute(
            db=self.db,
            user_id=user_a.id,
            tool_call=AIToolCall(id="c_miss", name="propose_complete_task", arguments={"task_id": 999999}),
        )
        self.assertTrue(res_missing.is_error)
        self.assertEqual(res_missing.content["error_code"], "task_not_found")

        # Cross-user task by id and by client_id -> non-disclosing task_not_found
        res_cross = executor.execute(
            db=self.db,
            user_id=user_a.id,
            tool_call=AIToolCall(id="c_cross", name="propose_complete_task", arguments={"task_id": task_b.id}),
        )
        self.assertTrue(res_cross.is_error)
        self.assertEqual(res_cross.content["error_code"], "task_not_found")

        res_mixed_cross = executor.execute(
            db=self.db,
            user_id=user_a.id,
            tool_call=AIToolCall(
                id="c_mix_cross",
                name="propose_complete_task",
                arguments={"task_id": task_a1.id, "client_id": task_b.client_id},
            ),
        )
        self.assertTrue(res_mixed_cross.is_error)
        self.assertEqual(res_mixed_cross.content["error_code"], "task_not_found")

        # Mismatched owned task_id + client_id -> task_identifier_mismatch
        res_mismatch = executor.execute(
            db=self.db,
            user_id=user_a.id,
            tool_call=AIToolCall(
                id="c_mismatch",
                name="propose_complete_task",
                arguments={"task_id": task_a1.id, "client_id": task_a2.client_id},
            ),
        )
        self.assertTrue(res_mismatch.is_error)
        self.assertEqual(res_mismatch.content["error_code"], "task_identifier_mismatch")

        # Already completed -> task_already_completed
        res_done = executor.execute(
            db=self.db,
            user_id=user_a.id,
            tool_call=AIToolCall(
                id="c_done",
                name="propose_complete_task",
                arguments={"client_id": task_a_done.client_id},
            ),
        )
        self.assertTrue(res_done.is_error)
        self.assertEqual(res_done.content["error_code"], "task_already_completed")
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)

        # User B cannot confirm or cancel User A's pending action
        conf_a = ai_action_service.create_pending_complete_task_confirmation(
            self.db, user_a.id, task_id=task_a1.id
        )
        self.assertEqual(
            self.client.post(f"/api/v1/ai/actions/{conf_a.action_id}/confirm", headers=headers_b).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(f"/api/v1/ai/actions/{conf_a.action_id}/cancel", headers=headers_b).status_code,
            404,
        )
        self.db.refresh(task_a1)
        self.assertFalse(task_a1.is_completed)

    def test_cancel_expiry_tamper_and_permission_revocation_on_confirm(self):
        user = self._create_user("m4_guards@example.com")
        headers = self._login_headers("m4_guards@example.com")
        update_user_ai_permissions(
            self.db, user.id, {"allow_tasks_context": True, "allow_tasks_write": True}
        )
        task = self._create_task(user.id, client_id="m4-guard-1", title="Renew passport")

        # 1. Cancel cleanly leaves task incomplete
        c1 = ai_action_service.create_pending_complete_task_confirmation(
            self.db, user.id, task_id=task.id
        )
        cancel_res = self.client.post(f"/api/v1/ai/actions/{c1.action_id}/cancel", headers=headers)
        self.assertEqual(cancel_res.status_code, 200, cancel_res.text)
        self.assertEqual(cancel_res.json()["status"], "cancelled")
        self.assertEqual(cancel_res.json()["action_type"], "complete_task")
        self.assertEqual(
            self.client.post(f"/api/v1/ai/actions/{c1.action_id}/confirm", headers=headers).status_code,
            409,
        )

        # 2. Expired action returns 410 and does not complete Task
        c2 = ai_action_service.create_pending_complete_task_confirmation(
            self.db, user.id, task_id=task.id
        )
        c2.expires_at = utc_now() - timedelta(minutes=2)
        self.db.commit()
        exp_res = self.client.post(f"/api/v1/ai/actions/{c2.action_id}/confirm", headers=headers)
        self.assertEqual(exp_res.status_code, 410, exp_res.text)

        # 3. Payload tampering triggers 409 conflict
        c3 = ai_action_service.create_pending_complete_task_confirmation(
            self.db, user.id, task_id=task.id
        )
        tampered = json.loads(c3.payload_json)
        tampered["title"] = "Tampered title"
        c3.payload_json = json.dumps(tampered, separators=(",", ":"), sort_keys=True)
        self.db.commit()
        tamper_res = self.client.post(f"/api/v1/ai/actions/{c3.action_id}/confirm", headers=headers)
        self.assertEqual(tamper_res.status_code, 409, tamper_res.text)

        # 4. Disabling allow_tasks_context OR allow_tasks_write before confirm blocks with 403
        c4 = ai_action_service.create_pending_complete_task_confirmation(
            self.db, user.id, task_id=task.id
        )
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_context": False})
        no_ctx = self.client.post(f"/api/v1/ai/actions/{c4.action_id}/confirm", headers=headers)
        self.assertEqual(no_ctx.status_code, 403, no_ctx.text)

        update_user_ai_permissions(
            self.db, user.id, {"allow_tasks_context": True, "allow_tasks_write": False}
        )
        no_write = self.client.post(f"/api/v1/ai/actions/{c4.action_id}/confirm", headers=headers)
        self.assertEqual(no_write.status_code, 403, no_write.text)

        self.db.refresh(task)
        self.assertFalse(task.is_completed)

    def test_stale_state_protection_on_confirm_for_completed_edited_and_deleted_task(self):
        user = self._create_user("m4_stale@example.com")
        headers = self._login_headers("m4_stale@example.com")
        update_user_ai_permissions(
            self.db, user.id, {"allow_tasks_context": True, "allow_tasks_write": True}
        )

        # Case A: User completes task manually before confirming AI proposal
        t_manual = self._create_task(user.id, client_id="m4-stale-manual", title="Manual done")
        c_manual = ai_action_service.create_pending_complete_task_confirmation(
            self.db, user.id, task_id=t_manual.id
        )
        fixed_completed = datetime(2026, 11, 15, 6, 0, 0)
        task_service.update_task_by_id(
            self.db,
            user.id,
            t_manual.id,
            TaskUpdate(is_completed=True, completed_at=fixed_completed),
        )
        res_a = self.client.post(f"/api/v1/ai/actions/{c_manual.action_id}/confirm", headers=headers)
        self.assertEqual(res_a.status_code, 409, res_a.text)
        self.db.refresh(t_manual)
        self.assertTrue(t_manual.is_completed)
        self.assertEqual(t_manual.completed_at, fixed_completed)

        # Case B: User edits task title before confirming AI proposal
        t_edited = self._create_task(user.id, client_id="m4-stale-edit", title="Original task title")
        c_edited = ai_action_service.create_pending_complete_task_confirmation(
            self.db, user.id, task_id=t_edited.id
        )
        task_service.update_task_by_id(
            self.db,
            user.id,
            t_edited.id,
            TaskUpdate(title="Renamed significantly"),
        )
        res_b = self.client.post(f"/api/v1/ai/actions/{c_edited.action_id}/confirm", headers=headers)
        self.assertEqual(res_b.status_code, 409, res_b.text)
        self.db.refresh(t_edited)
        self.assertFalse(t_edited.is_completed)
        self.assertEqual(t_edited.title, "Renamed significantly")

        # Case C: User deletes task before confirming AI proposal
        t_deleted = self._create_task(user.id, client_id="m4-stale-del", title="To be deleted")
        c_deleted = ai_action_service.create_pending_complete_task_confirmation(
            self.db, user.id, task_id=t_deleted.id
        )
        task_service.delete_task_by_id(self.db, user.id, t_deleted.id)
        res_c = self.client.post(f"/api/v1/ai/actions/{c_deleted.action_id}/confirm", headers=headers)
        self.assertEqual(res_c.status_code, 409, res_c.text)

    def test_duplicate_or_mixed_proposals_in_single_turn_blocked_and_level3_privacy_not_false_blocked(self):
        user = self._create_user("m4_dup@example.com")
        headers = self._login_headers("m4_dup@example.com")
        update_user_ai_permissions(
            self.db, user.id, {"allow_tasks_context": True, "allow_tasks_write": True}
        )
        task = self._create_task(
            user.id,
            client_id="m4-dup-1",
            title="File quarterly report",
            due_date=datetime(2026, 11, 22, 0, 0, 0),
        )

        # Duplicate proposal: first propose_complete_task, second attempt propose_create_task
        # Also verify with ZDR disabled that Level 3 is NOT falsely triggered by due_date
        os.environ["GROQ_ZDR_ENABLED"] = "false"
        settings.reload_config(dotenv_path=None)
        orchestrator, mock_provider = self._build_mock_orchestrator(
            configured_zdr_flag=False,
            provider_account_zdr_verified=False,
            scripted_outcomes=[
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    content=None,
                    tool_calls=[
                        AIToolCall(
                            id="call_dup_1",
                            name="propose_complete_task",
                            arguments={"task_id": task.id},
                        )
                    ],
                    finish_reason="tool_calls",
                    privacy_level=req.privacy_level,
                    usage=AIUsage(),
                    is_mock=True,
                ),
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    content=None,
                    tool_calls=[
                        AIToolCall(
                            id="call_dup_2",
                            name="propose_complete_task",
                            arguments={"task_id": task.id},
                        )
                    ],
                    finish_reason="tool_calls",
                    privacy_level=req.privacy_level,
                    usage=AIUsage(),
                    is_mock=True,
                ),
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    content="Prepared completion proposal only.",
                    finish_reason="stop",
                    privacy_level=req.privacy_level,
                    usage=AIUsage(),
                    is_mock=True,
                ),
            ]
        )
        app.dependency_overrides[get_ai_orchestrator] = lambda: orchestrator
        res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={"message": "Complete quarterly report"},
        )
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 2)
        self.assertEqual(res.json()["pending_action"]["action_type"], "complete_task")
        self.assertEqual(len(res.json().get("pending_actions") or []), 2)

        # Verify Level 3 privacy check ran cleanly without false block on due_date inside proposed_completion
        self.assertEqual(res.json()["privacy_level"], int(PrivacyLevel.PERSONAL))
        self.assertEqual(mock_provider.recorded_requests[2].privacy_level, PrivacyLevel.PERSONAL)


class TestStage50M4SQLiteConcurrency(unittest.TestCase):
    """Real multi-session file-backed SQLite concurrency tests for complete_task."""

    def setUp(self):
        from app.core.database import Base

        self._tmp_dir = tempfile.TemporaryDirectory()
        self._db_path = os.path.join(self._tmp_dir.name, "m4_concurrency.db")
        self.engine = create_engine(
            f"sqlite:///{self._db_path}",
            connect_args={"check_same_thread": False, "timeout": 10.0},
        )

        @event.listens_for(self.engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.execute("PRAGMA busy_timeout=5000;")
            cursor.close()

        Base.metadata.create_all(bind=self.engine)
        self.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)

        db = self.SessionLocal()
        try:
            user = User(
                email="m4_conc@example.com",
                hashed_password=hash_password("StrongPass123!"),
                full_name="Concurrency User",
                is_active=True,
            )
            db.add(user)
            db.commit()
            db.refresh(user)
            self.user_id = user.id
            update_user_ai_permissions(
                db, self.user_id, {"allow_tasks_context": True, "allow_tasks_write": True}
            )
        finally:
            db.close()

    def tearDown(self):
        self.engine.dispose()
        self._tmp_dir.cleanup()

    def _seed_task_and_confirmation(self, suffix: str) -> tuple[int, str]:
        db = self.SessionLocal()
        try:
            task = task_service.upsert_task(
                db,
                self.user_id,
                TaskCreate(client_id=f"conc-{suffix}", title=f"Concurrent task {suffix}"),
            )
            conf = ai_action_service.create_pending_complete_task_confirmation(
                db, self.user_id, task_id=task.id
            )
            return task.id, conf.action_id
        finally:
            db.close()

    def test_concurrent_double_confirm_executes_once(self):
        task_id, action_id = self._seed_task_and_confirmation("double")
        barrier = threading.Barrier(2)

        def worker():
            db = self.SessionLocal()
            try:
                barrier.wait(timeout=5)
                res = ai_action_service.confirm_pending_action(db, self.user_id, action_id)
                return ("ok", res.confirmation.status, res.task.is_completed)
            except AIActionConflictError as exc:
                return ("conflict", str(exc))
            finally:
                db.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(lambda _: worker(), range(2)))

        oks = [o for o in outcomes if o[0] == "ok"]
        conflicts = [o for o in outcomes if o[0] == "conflict"]
        self.assertEqual(len(oks), 1, f"Expected 1 success, got {outcomes}")
        self.assertEqual(len(conflicts), 1, f"Expected 1 conflict, got {outcomes}")
        self.assertEqual(oks[0][1], ACTION_STATUS_EXECUTED)
        self.assertTrue(oks[0][2])

        verify_db = self.SessionLocal()
        try:
            task = task_service.get_task_by_id(verify_db, self.user_id, task_id)
            self.assertTrue(task.is_completed)
            rec = ai_action_service.get_owned_action_confirmation(verify_db, self.user_id, action_id)
            self.assertEqual(rec.status, ACTION_STATUS_EXECUTED)
        finally:
            verify_db.close()

    def test_concurrent_confirm_vs_cancel_reaches_single_terminal_state(self):
        task_id, action_id = self._seed_task_and_confirmation("vs-cancel")
        barrier = threading.Barrier(2)

        def run_confirm():
            db = self.SessionLocal()
            try:
                barrier.wait(timeout=5)
                res = ai_action_service.confirm_pending_action(db, self.user_id, action_id)
                return ("confirm_ok", res.confirmation.status)
            except AIActionConflictError:
                return ("confirm_conflict",)
            finally:
                db.close()

        def run_cancel():
            db = self.SessionLocal()
            try:
                barrier.wait(timeout=5)
                rec = ai_action_service.cancel_pending_action(db, self.user_id, action_id)
                return ("cancel_ok", rec.status)
            except AIActionConflictError:
                return ("cancel_conflict",)
            finally:
                db.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(run_confirm)
            f2 = pool.submit(run_cancel)
            r1 = f1.result(timeout=10)
            r2 = f2.result(timeout=10)

        verify_db = self.SessionLocal()
        try:
            task = task_service.get_task_by_id(verify_db, self.user_id, task_id)
            rec = ai_action_service.get_owned_action_confirmation(verify_db, self.user_id, action_id)
            if r1[0] == "confirm_ok":
                self.assertEqual(r2[0], "cancel_conflict")
                self.assertEqual(rec.status, ACTION_STATUS_EXECUTED)
                self.assertTrue(task.is_completed)
            else:
                self.assertEqual(r2[0], "cancel_ok")
                self.assertEqual(rec.status, ACTION_STATUS_CANCELLED)
                self.assertFalse(task.is_completed)
        finally:
            verify_db.close()

    def test_confirm_hook_rollback_leaves_task_and_confirmation_consistent_on_midflight_error(self):
        task_id, action_id = self._seed_task_and_confirmation("rollback")
        db = self.SessionLocal()
        try:
            def fail_after_update():
                raise AIActionConflictError("Simulated mid-flight conflict after Task update")

            with self.assertRaises(AIActionConflictError):
                ai_action_service.confirm_pending_action(
                    db,
                    self.user_id,
                    action_id,
                    _after_claim_hook=fail_after_update,
                )
        finally:
            db.close()

        verify_db = self.SessionLocal()
        try:
            task = task_service.get_task_by_id(verify_db, self.user_id, task_id)
            self.assertFalse(task.is_completed)
            self.assertIsNone(task.completed_at)
            rec = ai_action_service.get_owned_action_confirmation(verify_db, self.user_id, action_id)
            self.assertEqual(rec.status, ACTION_STATUS_PENDING)
        finally:
            verify_db.close()


class TestStage50M4MigrationSafety(unittest.TestCase):
    """Isolated disposable-DB Alembic tests for revision 834bfae02191."""

    def _create_isolated_alembic_config(self, tmpdir: str) -> tuple[Config, Path]:
        backend_path = Path(BACKEND_DIR)
        db_path = Path(tmpdir) / "migration_m4.db"
        cfg = Config(str(backend_path / "alembic.ini"))
        cfg.set_main_option("script_location", str(backend_path / "alembic"))
        cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path}")
        return cfg, db_path

    def _seed_user_and_create_task_confirmation(self, db_path: Path, action_id: str) -> None:
        with sqlite3.connect(db_path) as conn:
            conn.execute(
                """
                INSERT INTO users (id, email, full_name, hashed_password, is_active, is_verified, created_at, updated_at)
                VALUES (1, 'mig_m4@example.com', 'Mig User', 'hash', 1, 0, '2026-11-15 00:00:00', '2026-11-15 00:00:00')
                """
            )
            conn.execute(
                """
                INSERT INTO ai_action_confirmations (
                    action_id, user_id, action_type, status, payload_json, payload_hash,
                    created_at, expires_at, confirmed_at, executed_entity_client_id
                )
                VALUES (?, 1, 'create_task', 'pending', '{"title":"Keep"}', 'hash-create',
                        '2026-11-15 00:00:00', '2026-11-15 01:00:00', NULL, NULL)
                """,
                (action_id,),
            )
            conn.commit()

    def _fetch_all_confirmations(self, db_path: Path) -> list[tuple]:
        with sqlite3.connect(db_path) as conn:
            return conn.execute(
                """
                SELECT id, action_id, user_id, action_type, status, payload_json, payload_hash,
                       created_at, expires_at, confirmed_at, executed_entity_client_id
                FROM ai_action_confirmations
                ORDER BY id
                """
            ).fetchall()

    def _fetch_table_ddl(self, db_path: Path) -> str:
        with sqlite3.connect(db_path) as conn:
            row = conn.execute(
                "SELECT sql FROM sqlite_master WHERE type='table' AND name='ai_action_confirmations'"
            ).fetchone()
            return row[0] if row else ""

    def _fetch_alembic_version(self, db_path: Path) -> str | None:
        with sqlite3.connect(db_path) as conn:
            row = conn.execute("SELECT version_num FROM alembic_version").fetchone()
            return row[0] if row else None

    def test_downgrade_with_zero_complete_task_records_and_reupgrade_preserves_create_task_rows(self):
        with tempfile.TemporaryDirectory() as tmpdir, patch("logging.config.fileConfig"):
            cfg, db_path = self._create_isolated_alembic_config(tmpdir)
            command.upgrade(cfg, "63bba4f8e4c3")
            self._seed_user_and_create_task_confirmation(db_path, "mig-create-only")

            command.upgrade(cfg, "834bfae02191")
            self.assertEqual(self._fetch_alembic_version(db_path), "834bfae02191")
            self.assertIn("complete_task", self._fetch_table_ddl(db_path))

            # Downgrade cleanly succeeds when no complete_task records exist.
            command.downgrade(cfg, "63bba4f8e4c3")
            self.assertEqual(self._fetch_alembic_version(db_path), "63bba4f8e4c3")
            self.assertNotIn("complete_task", self._fetch_table_ddl(db_path))
            rows_after_downgrade = self._fetch_all_confirmations(db_path)
            self.assertEqual(len(rows_after_downgrade), 1)
            self.assertEqual(rows_after_downgrade[0][1], "mig-create-only")
            self.assertEqual(rows_after_downgrade[0][3], "create_task")

            # Re-upgrade back to head preserves existing create_task record.
            command.upgrade(cfg, "834bfae02191")
            self.assertEqual(self._fetch_alembic_version(db_path), "834bfae02191")
            self.assertIn("complete_task", self._fetch_table_ddl(db_path))
            self.assertEqual(self._fetch_all_confirmations(db_path), rows_after_downgrade)

    def test_downgrade_refuses_safely_when_pending_or_executed_complete_task_records_exist(self):
        for status_value in ("pending", "executed"):
            with self.subTest(status=status_value):
                with tempfile.TemporaryDirectory() as tmpdir, patch("logging.config.fileConfig"):
                    cfg, db_path = self._create_isolated_alembic_config(tmpdir)
                    command.upgrade(cfg, "834bfae02191")
                    self._seed_user_and_create_task_confirmation(db_path, f"mig-create-{status_value}")

                    confirmed_at = "2026-11-15 00:10:00" if status_value == "executed" else None
                    executed_client = "task-client-99" if status_value == "executed" else None
                    with sqlite3.connect(db_path) as conn:
                        conn.execute(
                            """
                            INSERT INTO ai_action_confirmations (
                                action_id, user_id, action_type, status, payload_json, payload_hash,
                                created_at, expires_at, confirmed_at, executed_entity_client_id
                            )
                            VALUES (?, 1, 'complete_task', ?, '{"task_id":99}', 'hash-complete',
                                    '2026-11-15 00:00:00', '2026-11-15 01:00:00', ?, ?)
                            """,
                            (f"mig-complete-{status_value}", status_value, confirmed_at, executed_client),
                        )
                        conn.commit()

                    rows_before = self._fetch_all_confirmations(db_path)
                    ddl_before = self._fetch_table_ddl(db_path)
                    self.assertEqual(len(rows_before), 2)

                    with self.assertRaises(RuntimeError) as ctx:
                        command.downgrade(cfg, "63bba4f8e4c3")
                    self.assertIn("complete_task", str(ctx.exception))
                    self.assertIn("data-retention", str(ctx.exception))

                    # Refused downgrade leaves rows, DDL constraint, and revision untouched.
                    self.assertEqual(self._fetch_all_confirmations(db_path), rows_before)
                    self.assertEqual(self._fetch_table_ddl(db_path), ddl_before)
                    self.assertEqual(self._fetch_alembic_version(db_path), "834bfae02191")


if __name__ == "__main__":
    unittest.main()
