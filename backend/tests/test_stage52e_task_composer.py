"""Stage 5.2E unit, security, privacy, timezone, idempotency, and end-to-end tests for Task Composer."""

import asyncio
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.ai.errors import InvalidAIRequestError, PrivacyPolicyBlockedError, ProviderUnavailableError
from app.ai.instructions import build_system_instruction
from app.ai.orchestrator import AIOrchestrator
from app.ai.providers.base import MockProvider
from app.ai.registry import ProviderRegistry
from app.ai.tools import (
    DEFAULT_TOOL_REGISTRY,
    PrepareTaskComposerArgs,
    ToolExecutor,
    build_default_tool_registry,
    handle_prepare_task_composer,
)
from app.ai.types import (
    AIMessage,
    AITaskComposerDraft,
    AIToolCall,
    AIUsage,
    NormalizedAIResponse,
    RuntimePrivacyRestrictions,
    UserPrivacyPermissions,
)
from app.api.deps import get_db
from app.api.v1.endpoints.ai import (
    get_ai_orchestrator,
    get_runtime_privacy_restrictions,
    get_user_privacy_permissions,
)
from app.core.config import settings
from app.core.database import Base
from app.core.rate_limit import reset_memory_rate_limiter
from app.core.security import hash_password
from app.models.ai_action_confirmation import AIActionConfirmation
from app.models.task import Task
from app.models.user import User
from app.schemas.ai import AIChatRequest
from app.schemas.ai_task import (
    AIActiveTaskDraftInput,
    AITaskComposerProposeRequest,
    MAX_TASK_COMPOSER_PAYLOAD_BYTES,
)
from app.services import ai_action_service, task_service
from app.services.ai_permission_service import update_user_ai_permissions
from app.services.user_preference_service import update_user_timezone
from main import app

_ENV_KEYS = (
    "AI_ENABLED",
    "AI_DEFAULT_PROVIDER",
    "AI_DEFAULT_MODEL",
    "GROQ_API_KEY",
    "ENVIRONMENT",
    "SECRET_KEY",
    "RATE_LIMIT_ENABLED",
    "RATE_LIMIT_STORAGE_URL",
    "RATE_LIMIT_AI_CHAT",
)


class _Stage52ETestBase(unittest.TestCase):
    """Isolated in-memory SQLite + FastAPI TestClient harness for Stage 5.2E tests."""

    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=cls.engine)

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()

    def setUp(self):
        self._saved_env = {k: os.environ.get(k) for k in _ENV_KEYS}
        reset_memory_rate_limiter()
        Base.metadata.create_all(bind=self.engine)
        self.db = self.SessionLocal()

        os.environ["ENVIRONMENT"] = "development"
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        os.environ["AI_DEFAULT_MODEL"] = "openai/gpt-oss-20b"
        os.environ["GROQ_API_KEY"] = "test-groq-key"
        os.environ["RATE_LIMIT_ENABLED"] = "true"
        os.environ["RATE_LIMIT_STORAGE_URL"] = "memory://"
        os.environ["RATE_LIMIT_AI_CHAT"] = "20/minute"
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
        app.dependency_overrides.clear()
        reset_memory_rate_limiter()
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)
        for key, value in self._saved_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        settings.reload_config(dotenv_path=None)

    def _create_user(self, email: str, password: str = "StrongPass123!") -> User:
        user = User(
            full_name=email.split("@")[0],
            email=email,
            hashed_password=hash_password(password),
            is_active=True,
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        return user

    def _login_headers(self, email: str, password: str = "StrongPass123!") -> dict[str, str]:
        res = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": password},
        )
        self.assertEqual(res.status_code, 200, res.text)
        return {"Authorization": f"Bearer {res.json()['access_token']}"}

    def _build_mock_orchestrator(self, *, scripted_outcomes: list):
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        settings.reload_config(dotenv_path=None)
        mock_provider = MockProvider(
            scripted_outcomes=scripted_outcomes,
            supports_tool_calling=True,
            supports_parallel_tool_calling=False,
            supports_tool_choice=True,
        )
        registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": mock_provider},
        )
        return AIOrchestrator(
            app_settings=settings,
            registry=registry,
            tool_executor=ToolExecutor(registry=build_default_tool_registry()),
        ), mock_provider


class TestStage52ETaskComposerPreparation(_Stage52ETestBase):
    """Composer-first policy, field extraction, date/time independence, and non-mutation."""

    def test_complete_and_incomplete_task_composer_preparation_never_mutates_db(self):
        user = self._create_user("composer_prep@example.com")
        headers = self._login_headers("composer_prep@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})

        orch, provider = self._build_mock_orchestrator(
            scripted_outcomes=[
                # Turn 1: Complete task details with urgent priority and 12h time normalized to 24h HH:MM
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="tc_comp_full",
                            name="prepare_task_composer",
                            arguments={
                                "title": "  Finish assignment  ",
                                "description": "  Upload PDF before midnight  ",
                                "due_date": "2026-11-20",
                                "time_slot": "10:00 AM",
                                "priority": "URGENT",
                                "category": "Study",
                                "domain": "work",
                                "project_tag": "CS101",
                                "ritual_time": "morning",
                                "schedule_bucket": "upcoming",
                            },
                        )
                    ],
                    is_mock=True,
                ),
                "I prepared an editable Task Composer draft for your review.",
                # Turn 2: Minimal/incomplete prompt ("Help me create a task.") -> missing title cleanly flagged
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="tc_comp_empty",
                            name="prepare_task_composer",
                            arguments={},
                        )
                    ],
                    is_mock=True,
                ),
                "I opened a blank Task Composer draft so you can enter the details.",
            ]
        )
        app.dependency_overrides[get_ai_orchestrator] = lambda: orch

        full_res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={
                "message": "Create a task to finish assignment on Nov 20 at 10 AM urgent priority",
                "provider": "mock",
                "model": "mock-calm-v1",
                "active_task_draft": {"title": ""},
            },
        )
        self.assertEqual(full_res.status_code, 200, full_res.text)
        full_body = full_res.json()
        self.assertIsNone(full_body["pending_action"])
        composer = full_body["task_composer"]
        self.assertIsNotNone(composer)
        self.assertTrue(composer["draft_id"].startswith("cmp_"))
        self.assertEqual(composer["title"], "Finish assignment")
        self.assertEqual(composer["description"], "Upload PDF before midnight")
        self.assertEqual(composer["due_date"], "2026-11-20")
        self.assertEqual(composer["time_slot"], "10:00")
        self.assertEqual(composer["priority"], "urgent")
        self.assertEqual(composer["category"], "Study")
        self.assertEqual(composer["domain"], "work")
        self.assertEqual(composer["project_tag"], "CS101")
        self.assertEqual(composer["ritual_time"], "morning")
        self.assertEqual(composer["schedule_bucket"], "upcoming")
        self.assertEqual(composer["missing_required_fields"], [])
        self.assertEqual(
            set(composer.keys()),
            {
                "draft_id",
                "title",
                "description",
                "due_date",
                "time_slot",
                "priority",
                "category",
                "domain",
                "project_tag",
                "ritual_time",
                "schedule_bucket",
                "missing_required_fields",
            },
        )

        # Ensure prompt advertised prepare_task_composer only and NEVER propose_create_task
        advertised = [t.name for t in provider.recorded_requests[0].tools]
        self.assertEqual(advertised, ["prepare_task_composer"])
        self.assertIn("prepare_task_composer", build_system_instruction(available_tool_names=advertised))

        blank_res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={
                "message": "Help me create a task.",
                "provider": "mock",
                "model": "mock-calm-v1",
                "active_task_draft": {"title": ""},
            },
        )
        self.assertEqual(blank_res.status_code, 200, blank_res.text)
        blank_composer = blank_res.json()["task_composer"]
        self.assertIsNotNone(blank_composer)
        self.assertIsNone(blank_composer["title"])
        self.assertEqual(blank_composer["missing_required_fields"], ["title"])
        self.assertEqual(self.db.query(Task).count(), 0)
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)

    def test_date_only_and_time_only_composer_keep_fields_independent(self):
        user = self._create_user("composer_datetime@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})

        date_only = handle_prepare_task_composer(
            self.db,
            user.id,
            PrepareTaskComposerArgs(title="Date only task", due_date="2026-11-22"),
            effective_timezone="UTC",
        )["task_composer"]
        self.assertEqual(date_only["due_date"], "2026-11-22")
        self.assertIsNone(date_only["time_slot"])

        time_only = handle_prepare_task_composer(
            self.db,
            user.id,
            PrepareTaskComposerArgs(title="Time only task", time_slot="2:30 PM"),
            effective_timezone="UTC",
        )["task_composer"]
        self.assertIsNone(time_only["due_date"])
        self.assertEqual(time_only["time_slot"], "14:30")
        self.assertEqual(self.db.query(Task).count(), 0)
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)

    def test_model_cannot_call_propose_create_task_to_bypass_composer(self):
        user = self._create_user("composer_no_bypass@example.com")
        headers = self._login_headers("composer_no_bypass@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})

        orch, _ = self._build_mock_orchestrator(
            scripted_outcomes=[
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="tc_legacy_bypass",
                            name="propose_create_task",
                            arguments={"title": "Bypass composer"},
                        )
                    ],
                    is_mock=True,
                )
            ]
        )
        app.dependency_overrides[get_ai_orchestrator] = lambda: orch

        res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={
                "message": "Create a task to bypass composer",
                "provider": "mock",
                "model": "mock-calm-v1",
            },
        )
        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.json()["error_code"], "provider_unavailable")
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)
        self.assertEqual(self.db.query(Task).count(), 0)

    def test_invalid_composer_tool_arguments_and_permission_boundaries_fail_closed(self):
        user = self._create_user("composer_invalid@example.com")
        executor = ToolExecutor(registry=build_default_tool_registry())

        # Disabled write permission fails closed
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": False})
        with self.assertRaises(PrivacyPolicyBlockedError):
            executor.execute(
                db=self.db,
                user_id=user.id,
                tool_call=AIToolCall(id="tc_no_perm", name="prepare_task_composer", arguments={}),
            )

        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})

        # Ephemeral mode blocks composer preparation
        with self.assertRaises(PrivacyPolicyBlockedError):
            executor.execute(
                db=self.db,
                user_id=user.id,
                tool_call=AIToolCall(id="tc_ephem", name="prepare_task_composer", arguments={}),
                ephemeral_mode=True,
            )

        bad_args_list = [
            {"title": "A" * 121},
            {"title": "Valid", "description": "D" * 501},
            {"title": "Bad\x00Title"},
            {"title": "Valid", "priority": "normal"},
            {"title": "Valid", "due_date": "2026-02-30"},
            {"title": "Valid", "due_date": "2026-11-20T10:00:00"},
            {"title": "Valid", "time_slot": "25:00"},
            {"title": "Valid", "time_slot": "10:15:30"},
            {"title": "Valid", "reminder": "09:00"},
            {"title": "Valid", "estimated_duration": 30},
            {"title": "Valid", "draft_id": "cmp_forged"},
            {"title": "Valid", "action_id": "act_forged"},
            {"title": "Valid", "user_id": 99},
            {"title": "Valid", "client_id": "forged-client"},
        ]
        for idx, bad_args in enumerate(bad_args_list):
            with self.assertRaises((InvalidAIRequestError, ValidationError), msg=f"case {idx}: {bad_args}"):
                executor.execute(
                    db=self.db,
                    user_id=user.id,
                    tool_call=AIToolCall(
                        id=f"tc_bad_{idx}",
                        name="prepare_task_composer",
                        arguments=bad_args,
                    ),
                )

        # Oversized total composer payload fails closed
        with self.assertRaises(ValidationError):
            AITaskComposerDraft(
                draft_id="cmp_" + ("x" * 60),
                title="T" * 120,
                description="D" * 500,
                category="C" * 50,
                project_tag="P" * 100,
            ) if MAX_TASK_COMPOSER_PAYLOAD_BYTES < 1 else AITaskComposerDraft(
                draft_id="cmp_1",
                title="T" * 120,
                description="D" * 5000,
            )
        self.assertEqual(self.db.query(Task).count(), 0)
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)


class TestStage52EProposalEndpoint(_Stage52ETestBase):
    """Tests for POST /api/v1/ai/actions/propose-task."""

    def test_valid_submission_creates_pending_action_only_and_preserves_urgent_and_date_time(self):
        user = self._create_user("propose_valid@example.com")
        headers = self._login_headers("propose_valid@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})

        with patch.object(
            task_service,
            "upsert_task",
            side_effect=AssertionError("propose-task must NEVER call upsert_task"),
        ):
            res = self.client.post(
                "/api/v1/ai/actions/propose-task",
                headers=headers,
                json={
                    "title": "  Submit thesis draft  ",
                    "description": "  Include appendix B  ",
                    "due_date": "2026-11-24",
                    "time_slot": "2:15 PM",
                    "priority": "urgent",
                    "category": "Academic",
                    "domain": "work",
                    "project_tag": "Thesis",
                    "ritual_time": "afternoon",
                    "schedule_bucket": "upcoming",
                },
            )
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertTrue(body["action_id"].startswith("act_"))
        self.assertEqual(body["action_type"], "create_task")
        self.assertEqual(body["status"], "pending")
        proposed = body["proposed_task"]
        self.assertEqual(proposed["title"], "Submit thesis draft")
        self.assertEqual(proposed["description"], "Include appendix B")
        self.assertEqual(proposed["due_date"], "2026-11-24T00:00:00")
        self.assertEqual(proposed["time_slot"], "14:15")
        self.assertEqual(proposed["priority"], "urgent")
        self.assertEqual(proposed["domain"], "work")
        self.assertEqual(proposed["project_tag"], "Thesis")
        self.assertEqual(self.db.query(Task).count(), 0)
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 1)

        # Time without date does NOT acquire an arbitrary date
        time_only_res = self.client.post(
            "/api/v1/ai/actions/propose-task",
            headers=headers,
            json={"title": "Quick stretch", "time_slot": "16:45", "priority": "low"},
        )
        self.assertEqual(time_only_res.status_code, 200, time_only_res.text)
        self.assertIsNone(time_only_res.json()["proposed_task"]["due_date"])
        self.assertEqual(time_only_res.json()["proposed_task"]["time_slot"], "16:45")
        self.assertEqual(self.db.query(Task).count(), 0)

    def test_invalid_payloads_ownership_overrides_permissions_and_ephemeral_rejected(self):
        # Unauthenticated rejected
        unauth = self.client.post("/api/v1/ai/actions/propose-task", json={"title": "Test"})
        self.assertEqual(unauth.status_code, 401)

        user = self._create_user("propose_guards@example.com")
        headers = self._login_headers("propose_guards@example.com")

        # Disabled write permission fails closed
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": False})
        no_perm = self.client.post(
            "/api/v1/ai/actions/propose-task",
            headers=headers,
            json={"title": "Blocked Task"},
        )
        self.assertEqual(no_perm.status_code, 403)
        self.assertEqual(no_perm.json()["error_code"], "privacy_policy_blocked")

        # Only allow_tasks_context still fails closed
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_context": True, "allow_tasks_write": False})
        read_only = self.client.post(
            "/api/v1/ai/actions/propose-task",
            headers=headers,
            json={"title": "Blocked Task"},
        )
        self.assertEqual(read_only.status_code, 403)

        # Enable allow_tasks_write
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})

        # Ephemeral mode override rejects
        app.dependency_overrides[get_runtime_privacy_restrictions] = lambda: RuntimePrivacyRestrictions(
            ephemeral_mode=True
        )
        ephem = self.client.post(
            "/api/v1/ai/actions/propose-task",
            headers=headers,
            json={"title": "Blocked Ephemeral"},
        )
        self.assertEqual(ephem.status_code, 403)
        app.dependency_overrides.pop(get_runtime_privacy_restrictions, None)

        # Fail-closed baseline server permission override narrows cleanly if set
        app.dependency_overrides[get_user_privacy_permissions] = lambda: UserPrivacyPermissions(
            allow_tasks_write=False
        )
        restricted = self.client.post(
            "/api/v1/ai/actions/propose-task",
            headers=headers,
            json={"title": "Blocked Runtime"},
        )
        self.assertEqual(restricted.status_code, 403)
        app.dependency_overrides.pop(get_user_privacy_permissions, None)

        bad_bodies = [
            {},
            {"title": "   "},
            {"title": "X" * 121},
            {"title": "Bad\nTitle"},
            {"title": "Ok", "priority": "normal"},
            {"title": "Ok", "priority": "critical"},
            {"title": "Ok", "due_date": "2026-02-30"},
            {"title": "Ok", "due_date": "2026-11-20T09:00:00Z"},
            {"title": "Ok", "time_slot": "25:00"},
            {"title": "Ok", "time_slot": "noon"},
            {"title": "Ok", "reminder": "09:00"},
            {"title": "Ok", "estimated_duration": 45},
            {"title": "Ok", "id": 1},
            {"title": "Ok", "user_id": 999},
            {"title": "Ok", "client_id": "forged"},
            {"title": "Ok", "action_id": "act_forged"},
            {"title": "Ok", "status": "executed"},
            {"title": "Ok", "is_completed": True},
            {"title": "Ok", "completed_at": "2026-11-16T00:00:00Z"},
            {"title": "Ok", "created_at": "2026-11-16T00:00:00Z"},
            {"title": "Ok", "updated_at": "2026-11-16T00:00:00Z"},
            {"title": "Ok", "allow_tasks_write": True},
        ]
        for idx, body in enumerate(bad_bodies):
            if idx % 10 == 0:
                reset_memory_rate_limiter()
            res = self.client.post("/api/v1/ai/actions/propose-task", headers=headers, json=body)
            self.assertEqual(res.status_code, 422, f"case {idx} ({body}): {res.status_code} {res.text}")

        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)
        self.assertEqual(self.db.query(Task).count(), 0)

    def test_timezone_boundary_derives_bucket_using_user_timezone_without_utc_date_shift(self):
        # Reference instant: 2026-11-16T23:30:00Z
        # -> In America/Los_Angeles it is 2026-11-16 15:30 (2026-11-17 is tomorrow -> 'upcoming')
        # -> In Asia/Tokyo it is 2026-11-17 08:30 (2026-11-17 is today -> 'today')
        ref_utc = datetime(2026, 11, 16, 23, 30, 0, tzinfo=timezone.utc)

        user_la = self._create_user("tz_la@example.com")
        update_user_ai_permissions(self.db, user_la.id, {"allow_tasks_write": True})
        update_user_timezone(self.db, user_la.id, "America/Los_Angeles")
        conf_la = ai_action_service.create_pending_task_from_composer(
            self.db,
            user_la.id,
            AITaskComposerProposeRequest(title="LA target", due_date="2026-11-17"),
            reference_utc=ref_utc,
        )
        la_payload = json.loads(conf_la.payload_json)
        self.assertEqual(la_payload["due_date"], "2026-11-17T00:00:00")
        self.assertEqual(la_payload["schedule_bucket"], "upcoming")

        user_tokyo = self._create_user("tz_tokyo@example.com")
        update_user_ai_permissions(self.db, user_tokyo.id, {"allow_tasks_write": True})
        update_user_timezone(self.db, user_tokyo.id, "Asia/Tokyo")
        conf_tokyo = ai_action_service.create_pending_task_from_composer(
            self.db,
            user_tokyo.id,
            AITaskComposerProposeRequest(title="Tokyo target", due_date="2026-11-17"),
            reference_utc=ref_utc,
        )
        tokyo_payload = json.loads(conf_tokyo.payload_json)
        self.assertEqual(tokyo_payload["due_date"], "2026-11-17T00:00:00")
        self.assertEqual(tokyo_payload["schedule_bucket"], "today")

    def test_duplicate_submissions_idempotency_and_rate_limiting(self):
        user_a = self._create_user("dup_a@example.com")
        user_b = self._create_user("dup_b@example.com")
        headers_a = self._login_headers("dup_a@example.com")
        headers_b = self._login_headers("dup_b@example.com")
        update_user_ai_permissions(self.db, user_a.id, {"allow_tasks_write": True})
        update_user_ai_permissions(self.db, user_b.id, {"allow_tasks_write": True})

        payload = {"title": "Buy groceries", "due_date": "2026-11-18", "time_slot": "18:00"}
        r1 = self.client.post("/api/v1/ai/actions/propose-task", headers=headers_a, json=payload)
        r2 = self.client.post("/api/v1/ai/actions/propose-task", headers=headers_a, json=payload)
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(r1.json()["action_id"], r2.json()["action_id"])

        # Cross-user identical payload is strictly isolated to User B
        rb = self.client.post("/api/v1/ai/actions/propose-task", headers=headers_b, json=payload)
        self.assertEqual(rb.status_code, 200)
        self.assertNotEqual(r1.json()["action_id"], rb.json()["action_id"])
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 2)

        # Cancel User A's pending action -> subsequent submit creates a fresh pending action
        cancel_res = self.client.post(f"/api/v1/ai/actions/{r1.json()['action_id']}/cancel", headers=headers_a)
        self.assertEqual(cancel_res.status_code, 200)
        r3 = self.client.post("/api/v1/ai/actions/propose-task", headers=headers_a, json=payload)
        self.assertEqual(r3.status_code, 200)
        self.assertNotEqual(r3.json()["action_id"], r1.json()["action_id"])

        # Rate limit applied on /actions/propose-task
        os.environ["RATE_LIMIT_AI_CHAT"] = "2/minute"
        settings.reload_config(dotenv_path=None)
        reset_memory_rate_limiter()
        self.assertEqual(
            self.client.post("/api/v1/ai/actions/propose-task", headers=headers_a, json=payload).status_code,
            200,
        )
        self.assertEqual(
            self.client.post("/api/v1/ai/actions/propose-task", headers=headers_a, json=payload).status_code,
            200,
        )
        limited = self.client.post("/api/v1/ai/actions/propose-task", headers=headers_a, json=payload)
        self.assertEqual(limited.status_code, 429)


class TestStage52EConfirmationCompatibility(_Stage52ETestBase):
    """Explicit confirmation, permission rechecks, expiry, cross-user & replay protection."""

    def test_composer_proposal_executes_only_via_confirm_with_security_checks(self):
        user_a = self._create_user("confirm_a@example.com")
        user_b = self._create_user("confirm_b@example.com")
        headers_a = self._login_headers("confirm_a@example.com")
        headers_b = self._login_headers("confirm_b@example.com")
        update_user_ai_permissions(self.db, user_a.id, {"allow_tasks_write": True})

        prop = self.client.post(
            "/api/v1/ai/actions/propose-task",
            headers=headers_a,
            json={
                "title": "Prepare quarterly review",
                "due_date": "2026-11-25",
                "time_slot": "09:30",
                "priority": "urgent",
            },
        )
        self.assertEqual(prop.status_code, 200, prop.text)
        action_id = prop.json()["action_id"]

        # Cross-user confirmation rejected
        self.assertEqual(
            self.client.post(f"/api/v1/ai/actions/{action_id}/confirm", headers=headers_b).status_code,
            404,
        )

        # Confirm executes atomically and preserves canonical priority='urgent' and date/time
        confirm_res = self.client.post(f"/api/v1/ai/actions/{action_id}/confirm", headers=headers_a)
        self.assertEqual(confirm_res.status_code, 200, confirm_res.text)
        task_data = confirm_res.json()["task"]
        self.assertEqual(task_data["priority"], "urgent")
        self.assertEqual(task_data["due_date"], "2026-11-25T00:00:00")
        self.assertEqual(task_data["time_slot"], "09:30")
        self.assertEqual(task_data["client_id"], f"ai-{action_id}")

        # Repeated confirm blocked (anti-replay) with 1 Task only
        self.assertEqual(
            self.client.post(f"/api/v1/ai/actions/{action_id}/confirm", headers=headers_a).status_code,
            409,
        )
        self.assertEqual(len(self.client.get("/api/v1/tasks/", headers=headers_a).json()), 1)

        # Expired pending action cannot execute
        expired_conf = ai_action_service.create_pending_task_from_composer(
            self.db,
            user_a.id,
            AITaskComposerProposeRequest(title="Expired Task"),
            expires_in_minutes=1,
        )
        expired_conf.expires_at = datetime.now(timezone.utc) - timedelta(minutes=2)
        self.db.commit()
        exp_res = self.client.post(
            f"/api/v1/ai/actions/{expired_conf.action_id}/confirm",
            headers=headers_a,
        )
        self.assertEqual(exp_res.status_code, 410)
        self.assertEqual(len(self.client.get("/api/v1/tasks/", headers=headers_a).json()), 1)

        # Revoked permission cannot execute pending action
        prop2 = self.client.post(
            "/api/v1/ai/actions/propose-task",
            headers=headers_a,
            json={"title": "Revoke Before Confirm"},
        )
        self.assertEqual(prop2.status_code, 200)
        update_user_ai_permissions(self.db, user_a.id, {"allow_tasks_write": False})
        rev_res = self.client.post(
            f"/api/v1/ai/actions/{prop2.json()['action_id']}/confirm",
            headers=headers_a,
        )
        self.assertEqual(rev_res.status_code, 403)
        self.assertEqual(len(self.client.get("/api/v1/tasks/", headers=headers_a).json()), 1)


class TestStage52EConversationalRefinement(_Stage52ETestBase):
    """Tests for active_task_draft validation, privacy filtering, and refinement."""

    def test_valid_active_draft_refines_composer_without_db_mutation(self):
        user = self._create_user("refine_valid@example.com")
        headers = self._login_headers("refine_valid@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})

        orch, provider = self._build_mock_orchestrator(
            scripted_outcomes=[
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="tc_refine_1",
                            name="prepare_task_composer",
                            arguments={
                                "title": "Study Python",
                                "due_date": "2026-11-27",
                                "time_slot": "11:00",
                                "priority": "urgent",
                            },
                        )
                    ],
                    is_mock=True,
                ),
                "Updated your draft to Friday 2026-11-27 at 11:00 with urgent priority.",
            ]
        )
        app.dependency_overrides[get_ai_orchestrator] = lambda: orch

        res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={
                "message": "Move it to Friday at 11 AM and mark urgent",
                "provider": "mock",
                "model": "mock-calm-v1",
                "active_task_draft": {
                    "title": "Study Python",
                    "due_date": "2026-11-24",
                    "time_slot": "10:00 AM",
                    "priority": "medium",
                },
            },
        )
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertIsNone(body["pending_action"])
        self.assertIsNotNone(body["task_composer"])
        self.assertEqual(body["task_composer"]["due_date"], "2026-11-27")
        self.assertEqual(body["task_composer"]["time_slot"], "11:00")
        self.assertEqual(body["task_composer"]["priority"], "urgent")

        sent_user_prompt = provider.recorded_requests[0].messages[0].content or ""
        self.assertIn("Untrusted user-editable draft", sent_user_prompt)
        self.assertIn("Study Python", sent_user_prompt)
        self.assertIn("10:00", sent_user_prompt)
        self.assertEqual(self.db.query(Task).count(), 0)
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)

    def test_invalid_unexpected_oversized_and_sensitive_active_draft_blocked(self):
        user = self._create_user("refine_guards@example.com")
        headers = self._login_headers("refine_guards@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_tasks_write": True, "allow_finance_context": False},
        )

        orch, provider = self._build_mock_orchestrator(scripted_outcomes=["Should never reach"])
        app.dependency_overrides[get_ai_orchestrator] = lambda: orch

        bad_drafts = [
            {"title": "Ok", "unexpected_key": "x"},
            {"title": "Ok", "draft_id": "cmp_1"},
            {"title": "Ok", "user_id": 1},
            {"title": "Ok", "client_id": "c-1"},
            {"title": "Ok", "action_id": "act_1"},
            {"title": "Ok", "priority": "normal"},
            {"title": "Ok", "due_date": "2026-02-30"},
            {"title": "Ok", "time_slot": "99:99"},
            {"title": "Bad\x00Draft"},
            {"title": "Ok", "description": "A" * 501},
        ]
        for idx, bad_draft in enumerate(bad_drafts):
            res = self.client.post(
                "/api/v1/ai/chat",
                headers=headers,
                json={
                    "message": "Update draft",
                    "provider": "mock",
                    "model": "mock-calm-v1",
                    "active_task_draft": bad_draft,
                },
            )
            self.assertEqual(res.status_code, 422, f"bad_draft {idx}: {res.text}")

        # Oversized total draft payload fails schema bound (per-field + aggregate MAX_TASK_COMPOSER_PAYLOAD_BYTES)
        with self.assertRaises(ValidationError):
            AIActiveTaskDraftInput(title="Valid", description="D" * 5000)
        with self.assertRaises(ValidationError):
            AIActiveTaskDraftInput(title="Valid", description="😀" * 400)
        with self.assertRaises(ValidationError):
            AITaskComposerProposeRequest(title="Valid", description="😀" * 400)

        # Privacy policy enforced BEFORE calling provider when active draft carries financial/sensitive details
        sensitive_res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={
                "message": "Change priority to high",
                "provider": "mock",
                "model": "mock-calm-v1",
                "active_task_draft": {
                    "title": "Pay $2400 utility bill from checking account",
                    "priority": "medium",
                },
            },
        )
        self.assertEqual(sensitive_res.status_code, 403, sensitive_res.text)
        self.assertEqual(sensitive_res.json()["error_code"], "privacy_policy_blocked")
        self.assertEqual(len(provider.recorded_requests), 0)

        # Requests without active_task_draft remain backward compatible
        no_draft_req = AIChatRequest.model_validate({"message": "Hello Copilot"})
        self.assertIsNone(no_draft_req.active_task_draft)


if __name__ == "__main__":
    unittest.main()
