"""Stage 5.0-M2 unit, security, privacy, and end-to-end tests for AI Task proposal integration."""

import asyncio
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
import httpx
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.ai.errors import (
    AIError,
    InvalidAIRequestError,
    PrivacyPolicyBlockedError,
    ProviderUnavailableError,
)
from app.ai.instructions import LIFEOS_SYSTEM_INSTRUCTION, build_system_instruction
from app.ai.orchestrator import AIOrchestrator
from app.ai.privacy import PrivacyEngine
from app.ai.provenance import (
    TRUSTED_DOMAIN_TOOL_SOURCES,
    mint_trusted_tool_message,
    verify_tool_message_provenance,
)
from app.ai.providers.groq import GroqProvider
from app.ai.providers.base import MockProvider
from app.ai.registry import ProviderRegistry
from app.ai.tools import (
    APPROVED_TOOL_DOMAINS,
    DEFAULT_TOOL_REGISTRY,
    ListTasksArgs,
    ProposeCreateTaskArgs,
    TOOL_ARGUMENT_SPECS,
    ToolExecutor,
    ToolRegistration,
    ToolRegistry,
    build_default_tool_registry,
    handle_list_tasks,
    handle_propose_create_task,
)
from app.ai.types import (
    AIMessage,
    AIPendingAction,
    AIToolCall,
    AIToolDefinition,
    AIUsage,
    ClassificationCertainty,
    ContextSource,
    NormalizedAIResponse,
    PrivacyLevel,
    RuntimePrivacyRestrictions,
    UserPrivacyPermissions,
)
from app.api.deps import get_db
from app.api.v1.endpoints.ai import get_ai_orchestrator, get_user_privacy_permissions
from app.core.config import settings
from app.core.database import Base
from app.core.security import hash_password
from main import app
from app.models.ai_action_confirmation import AIActionConfirmation
from app.models.task import Task
from app.models.user import User
from app.schemas.task import TaskCreate
from app.services import task_service
from app.services.ai_permission_service import update_user_ai_permissions
from app.services.user_preference_service import update_user_timezone

AI_ENV_KEYS = (
    "AI_ENABLED",
    "AI_DEFAULT_PROVIDER",
    "AI_DEFAULT_MODEL",
    "GROQ_API_KEY",
    "GROQ_ZDR_ENABLED",
    "ENVIRONMENT",
    "SECRET_KEY",
)


class _M2TestBase(unittest.TestCase):
    """Isolated in-memory SQLite + FastAPI TestClient harness for Stage 5.0-M2."""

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
        self._saved_env = {k: os.environ.get(k) for k in AI_ENV_KEYS}
        Base.metadata.create_all(bind=self.engine)
        self.db = self.SessionLocal()

        os.environ["ENVIRONMENT"] = "development"
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        os.environ["AI_DEFAULT_MODEL"] = "openai/gpt-oss-20b"
        os.environ["GROQ_API_KEY"] = "gsk_test_dummy_key_123456"
        os.environ["GROQ_ZDR_ENABLED"] = "true"
        settings.reload_config(dotenv_path=None)

        def override_get_db():
            session = self.SessionLocal()
            try:
                yield session
            finally:
                session.close()

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

    def tearDown(self):
        self.db.close()
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=self.engine)
        for key, value in self._saved_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        settings.reload_config(dotenv_path=None)

    def _create_user(self, email: str, full_name: str = "M2 User") -> User:
        user = User(
            email=email,
            full_name=full_name,
            hashed_password=hash_password("StrongPass123!"),
            is_active=True,
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        update_user_ai_permissions(
            self.db,
            user.id,
            {
                "allow_tasks_context": False,
                "allow_tasks_write": False,
                "allow_calendar_context": False,
                "allow_calendar_write": False,
                "allow_finance_context": False,
                "allow_private_notes": False,
                "allow_personal_context": False,
            },
        )
        return user

    def _login_headers(self, email: str, password: str = "StrongPass123!") -> dict[str, str]:
        resp = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": password},
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        return {"Authorization": f"Bearer {resp.json()['access_token']}"}

    def _build_mock_orchestrator(
        self,
        *,
        scripted_outcomes,
        allow_minimized_finance: bool = False,
        supports_parallel_tool_calling: bool = False,
        supports_tool_choice: bool = True,
        configured_zdr_flag: bool = False,
        provider_account_zdr_verified: bool = False,
    ) -> tuple[AIOrchestrator, MockProvider]:
        mock_provider = MockProvider(
            scripted_outcomes=scripted_outcomes,
            allow_personal=True,
            allow_minimized_finance=allow_minimized_finance,
            configured_zdr_flag=configured_zdr_flag,
            provider_account_zdr_verified=provider_account_zdr_verified,
            supports_tool_calling=True,
            supports_parallel_tool_calling=supports_parallel_tool_calling,
            supports_tool_choice=supports_tool_choice,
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


class TestStage50M2ToolRegistration(unittest.TestCase):
    """Tool registration, strict schema bounds, and write-surface minimization."""

    def test_propose_create_task_registered_alongside_readonly_tools_only(self):
        expected = [
            "list_tasks",
            "get_task",
            "prepare_task_composer",
            "propose_create_task",
            "propose_update_task",
            "propose_complete_task",
            "list_calendar_events",
            "get_calendar_event",
            "propose_create_calendar_event",
            "propose_update_calendar_event",
            "propose_delete_calendar_event",
            "propose_draft_message",
            "get_finance_summary",
            "propose_create_transaction",
            "propose_create_bill",
            "propose_create_subscription",
        ]
        self.assertEqual(DEFAULT_TOOL_REGISTRY.list_names(), expected)
        self.assertEqual(list(APPROVED_TOOL_DOMAINS.keys()), expected)
        self.assertEqual(set(TOOL_ARGUMENT_SPECS.keys()), set(expected))
        self.assertEqual(set(TRUSTED_DOMAIN_TOOL_SOURCES.keys()), set(expected))
        self.assertEqual(
            APPROVED_TOOL_DOMAINS["prepare_task_composer"],
            ("tasks_write", ContextSource.TASKS_WRITE),
        )
        self.assertEqual(
            APPROVED_TOOL_DOMAINS["propose_create_task"],
            ("tasks_write", ContextSource.TASKS_WRITE),
        )
        self.assertEqual(
            APPROVED_TOOL_DOMAINS["propose_complete_task"],
            ("tasks_write", ContextSource.TASKS_WRITE),
        )
        self.assertEqual(
            APPROVED_TOOL_DOMAINS["propose_create_calendar_event"],
            ("calendar_write", ContextSource.CALENDAR_WRITE),
        )
        self.assertEqual(
            APPROVED_TOOL_DOMAINS["propose_update_calendar_event"],
            ("calendar_write", ContextSource.CALENDAR_WRITE),
        )
        self.assertEqual(
            APPROVED_TOOL_DOMAINS["propose_delete_calendar_event"],
            ("calendar_write", ContextSource.CALENDAR_WRITE),
        )

        # No other write tools are exposed anywhere in the approved registry.
        write_like_names = [
            name
            for name in DEFAULT_TOOL_REGISTRY.list_names()
            if not name.startswith(("list_", "get_"))
        ]
        self.assertEqual(
            write_like_names,
            [
                "prepare_task_composer",
                "propose_create_task",
                "propose_update_task",
                "propose_complete_task",
                "propose_create_calendar_event",
                "propose_update_calendar_event",
                "propose_delete_calendar_event",
                "propose_draft_message",
                "propose_create_transaction",
                "propose_create_bill",
                "propose_create_subscription",
            ],
        )

        defn = DEFAULT_TOOL_REGISTRY.get_definition("propose_create_task")
        schema = defn.parameters_schema
        self.assertEqual(schema.get("additionalProperties"), False)
        self.assertEqual(schema.get("required"), ["title"])
        checklist_item_schema = schema["properties"]["checklist"]["items"]
        self.assertEqual(checklist_item_schema.get("additionalProperties"), False)
        self.assertEqual(
            set(checklist_item_schema.get("required", [])),
            {"id", "title", "completed"},
        )

        # Unapproved write tools remain blocked from registration.
        reg = ToolRegistry(populate_defaults=False)
        for blocked_name, domain, source in [
            ("create_task", "tasks_write", ContextSource.TASKS_WRITE),
            ("update_task", "tasks_write", ContextSource.TASKS_WRITE),
            ("delete_task", "tasks", ContextSource.TASKS),
            ("create_calendar_event", "calendar", ContextSource.CALENDAR),
            ("create_expense", "finance", ContextSource.FINANCE_TRANSACTIONS),
        ]:
            with self.assertRaises(ValueError):
                reg.register(
                    ToolRegistration(
                        name=blocked_name,
                        domain=domain,  # type: ignore[arg-type]
                        context_source=source,
                        args_model=ProposeCreateTaskArgs,
                        definition=AIToolDefinition(name=blocked_name, description="Blocked"),
                    )
                )


class TestStage50M2Permissions(_M2TestBase):
    """Independent allow_tasks_write gating across registry, executor, and handler."""

    def test_independent_permission_filtering_ephemeral_and_runtime_narrowing(self):
        user = self._create_user("m2_perms@example.com")
        executor = ToolExecutor(registry=build_default_tool_registry())

        # Default (no permission record): nothing exposed, direct execution & handler fail closed.
        self.assertEqual(
            executor.list_available_tools(db=self.db, user_id=user.id),
            [],
        )
        tc = AIToolCall(
            id="call_denied_1",
            name="propose_create_task",
            arguments={"title": "Study Python"},
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            executor.execute(db=self.db, user_id=user.id, tool_call=tc)
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_create_task(
                self.db,
                user.id,
                ProposeCreateTaskArgs(title="Study Python"),
            )

        # Enabling ONLY allow_tasks_context leaves propose_create_task disabled.
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_context": True})
        self.assertEqual(
            [t.name for t in executor.list_available_tools(db=self.db, user_id=user.id)],
            ["list_tasks", "get_task"],
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            executor.execute(db=self.db, user_id=user.id, tool_call=tc)
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_create_task(
                self.db,
                user.id,
                ProposeCreateTaskArgs(title="Study Python"),
            )

        # Runtime escalation attempt cannot override persisted False write consent.
        self.assertEqual(
            [
                t.name
                for t in executor.list_available_tools(
                    db=self.db,
                    user_id=user.id,
                    runtime_restrictions=RuntimePrivacyRestrictions(allow_tasks_write=True),
                    runtime_permissions=UserPrivacyPermissions(
                        allow_tasks_context=True,
                        allow_tasks_write=True,
                    ),
                )
            ],
            ["list_tasks", "get_task"],
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            executor.execute(
                db=self.db,
                user_id=user.id,
                tool_call=tc,
                runtime_restrictions=RuntimePrivacyRestrictions(allow_tasks_write=True),
                runtime_permissions=UserPrivacyPermissions(
                    allow_tasks_context=True,
                    allow_tasks_write=True,
                ),
            )
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_create_task(
                self.db,
                user.id,
                ProposeCreateTaskArgs(title="Study Python"),
                runtime_restrictions=RuntimePrivacyRestrictions(allow_tasks_write=True),
                runtime_permissions=UserPrivacyPermissions(allow_tasks_write=True),
            )

        # Enabling ONLY allow_tasks_write (with allow_tasks_context=False) exposes ONLY prepare_task_composer (composer-first policy).
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_tasks_context": False, "allow_tasks_write": True},
        )
        self.assertEqual(
            [t.name for t in executor.list_available_tools(db=self.db, user_id=user.id)],
            ["prepare_task_composer", "propose_create_task"],
        )

        # Ephemeral mode blocks propose_create_task everywhere.
        self.assertEqual(
            executor.list_available_tools(db=self.db, user_id=user.id, ephemeral_mode=True),
            [],
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            executor.execute(db=self.db, user_id=user.id, tool_call=tc, ephemeral_mode=True)
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_create_task(
                self.db,
                user.id,
                ProposeCreateTaskArgs(title="Study Python"),
                ephemeral_mode=True,
            )

        # Runtime restriction allow_tasks_write=False narrows persisted True to blocked.
        self.assertEqual(
            executor.list_available_tools(
                db=self.db,
                user_id=user.id,
                runtime_restrictions=RuntimePrivacyRestrictions(allow_tasks_write=False),
            ),
            [],
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_create_task(
                self.db,
                user.id,
                ProposeCreateTaskArgs(title="Study Python"),
                runtime_restrictions=RuntimePrivacyRestrictions(allow_tasks_write=False),
            )

        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)
        self.assertEqual(self.db.query(Task).count(), 0)

    def test_system_instructions_reflect_write_permissions_and_lifecycle_boundaries(self):
        self.assertEqual(build_system_instruction(), LIFEOS_SYSTEM_INSTRUCTION)

        read_only = build_system_instruction(available_tool_names=["list_tasks", "get_task"])
        self.assertIn("Task creation permission (`allow_tasks_write`) is NOT enabled", read_only)
        self.assertNotIn("call `propose_create_task` AT MOST ONCE", read_only)

        write_only = build_system_instruction(
            available_tool_names=["propose_create_task"],
            user_timezone="America/New_York",
            local_now_iso="2026-11-14T18:00:00-05:00",
        )
        self.assertIn("propose_create_task", write_only)
        self.assertIn("Tasks read access is not permitted", write_only)
        self.assertIn("**Proposed**", write_only)
        self.assertIn("**Pending approval**", write_only)
        self.assertIn("Confirmed and executed", write_only)
        self.assertIn("timezone=America/New_York", write_only)
        self.assertIn("2026-11-14T18:00:00-05:00", write_only)


class TestStage50M2ProposalValidation(_M2TestBase):
    """Strict Task proposal schema validation, M1.1 checklist reuse, and normalization."""

    def test_valid_proposal_persists_single_confirmation_and_zero_tasks(self):
        user = self._create_user("m2_valid@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})
        update_user_timezone(self.db, user.id, "America/New_York")
        executor = ToolExecutor(registry=build_default_tool_registry())

        with patch.object(
            task_service,
            "upsert_task",
            side_effect=AssertionError("propose_create_task must NEVER execute upsert_task"),
        ):
            res = executor.execute(
                db=self.db,
                user_id=user.id,
                tool_call=AIToolCall(
                    id="call_valid_1",
                    name="propose_create_task",
                    arguments={
                        "title": "  Study Python  ",
                        "description": "  Complete generator drills  ",
                        "priority": "high",
                        "category": "  Learning ",
                        "due_date": "2026-11-15T09:00:00",
                        "checklist": [
                            {"id": "step-1", "title": "  Read PEP 255 ", "completed": False}
                        ],
                    },
                ),
            )

        self.assertFalse(res.is_error)
        self.assertIsNotNone(res._tool_provenance)
        pending = getattr(res, "_pending_action", None)
        self.assertIsInstance(pending, AIPendingAction)
        self.assertEqual(pending.action_type, "create_task")
        self.assertEqual(pending.status, "pending")
        self.assertEqual(pending.proposed_task.title, "Study Python")
        self.assertEqual(pending.proposed_task.priority, "high")
        self.assertEqual(pending.proposed_task.category, "Learning")
        # 2026-11-15T09:00:00 naive local timestamp stays naive local wall-clock for America/New_York
        self.assertEqual(
            pending.proposed_task.due_date,
            datetime(2026, 11, 15, 9, 0),
        )
        self.assertIsNone(pending.proposed_task.due_date.tzinfo)
        self.assertEqual(len(pending.proposed_task.checklist), 1)
        self.assertEqual(pending.proposed_task.checklist[0].id, "step-1")
        self.assertEqual(pending.proposed_task.checklist[0].title, "Read PEP 255")

        # Tool output sent to Groq must not leak action_id, payload_hash, or internal DB ids.
        llm_payload = json.loads(res.serialized_content())
        self.assertNotIn("action_id", llm_payload)
        self.assertNotIn("payload_hash", llm_payload)
        self.assertNotIn(pending.action_id, res.serialized_content())
        self.assertEqual(llm_payload["status"], "pending")
        self.assertEqual(llm_payload["confirmation_required"], True)

        # Database has 1 confirmation and 0 tasks.
        confirmations = self.db.query(AIActionConfirmation).all()
        self.assertEqual(len(confirmations), 1)
        self.assertEqual(confirmations[0].action_id, pending.action_id)
        self.assertEqual(confirmations[0].status, "pending")
        self.assertEqual(self.db.query(Task).count(), 0)

    def test_invalid_fields_unknown_keys_bad_checklists_and_ownership_fields_rejected(self):
        user = self._create_user("m2_invalid@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})
        executor = ToolExecutor(registry=build_default_tool_registry())

        bad_argument_cases = [
            {},  # missing title
            {"title": "   "},  # blank title
            {"title": "Valid", "unknown_field": "x"},  # unknown top-level
            {"title": "Valid", "id": 123},  # model-controlled id
            {"title": "Valid", "client_id": "forged-client-id"},
            {"title": "Valid", "user_id": 99},
            {"title": "Valid", "owner_id": 99},
            {"title": "Valid", "is_completed": True},
            {"title": "Valid", "completed_at": "2026-11-15T09:00:00Z"},
            {"title": "Valid", "created_at": "2026-11-15T09:00:00Z"},
            {"title": "Valid", "updated_at": "2026-11-15T09:00:00Z"},
            {"title": "Valid", "allow_tasks_write": True},
            {"title": "Valid", "timezone": "UTC"},
            {"title": "Valid", "priority": "critical"},
            {"title": "Valid", "ritual_time": "midnight"},
            {"title": "Valid", "schedule_bucket": "archive"},
            {"title": "Valid", "is_priority": 1},  # strict boolean required
            {"title": "Valid", "due_date": "tomorrow at 9am"},  # non-ISO date
            {"title": "Valid", "title\n": "Valid"},  # unknown key / control char
            {"title": "Bad\x00Title"},  # control char
            {"title": "Valid", "checklist": [{"id": "   ", "title": "Step", "completed": False}]},
            {"title": "Valid", "checklist": [{"id": "s1", "title": "   ", "completed": False}]},
            {"title": "Valid", "checklist": [{"id": "s1", "title": "Step", "completed": "yes"}]},
            {
                "title": "Valid",
                "checklist": [{"id": "s1", "title": "Step", "completed": False, "extra": 1}],
            },
            {"title": "Valid", "checklist": [{"title": "Missing ID", "completed": False}]},
        ]

        for idx, args in enumerate(bad_argument_cases):
            with self.assertRaises(
                (InvalidAIRequestError, ValidationError),
                msg=f"case={idx}: {args}",
            ):
                executor.execute(
                    db=self.db,
                    user_id=user.id,
                    tool_call=AIToolCall(
                        id=f"bad_call_{idx}",
                        name="propose_create_task",
                        arguments=args,
                    ),
                )

        # Direct Pydantic schema checks match too.
        with self.assertRaises(ValidationError):
            ProposeCreateTaskArgs.model_validate({"title": "Valid", "client_id": "abc"})

        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)
        self.assertEqual(self.db.query(Task).count(), 0)


class TestStage50M2Orchestration(_M2TestBase):
    """Bounded orchestrator loop, duplicate-proposal blocking, provenance, and rollback safety."""

    def test_duplicate_proposal_attempts_in_single_request_blocked_cleanly(self):
        user = self._create_user("m2_dup@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})

        orch, provider = self._build_mock_orchestrator(
            scripted_outcomes=[
                # Round 1: valid composer draft
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="fc_prop_1",
                            name="prepare_task_composer",
                            arguments={"title": "Study Python", "priority": "high"},
                        )
                    ],
                    usage=AIUsage(prompt_tokens=60, completion_tokens=15, total_tokens=75),
                    is_mock=True,
                ),
                # Round 2: model attempts a second duplicate composer call in same request
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="fc_prop_2",
                            name="prepare_task_composer",
                            arguments={"title": "Duplicate Task", "priority": "low"},
                        )
                    ],
                    usage=AIUsage(prompt_tokens=90, completion_tokens=15, total_tokens=105),
                    is_mock=True,
                ),
                # Round 3: final response after controlled duplicate-block error
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content="I prepared one task composer draft to study Python (high priority).",
                    finish_reason="stop",
                    usage=AIUsage(prompt_tokens=110, completion_tokens=20, total_tokens=130),
                    is_mock=True,
                ),
            ]
        )

        result = asyncio.run(
            orch.complete_chat(
                user_id=user.id,
                messages=[AIMessage(role="user", content="[Active Task Composer Draft] Create a task to study Python")],
                requested_provider="mock",
                requested_model="mock-calm-v1",
                db=self.db,
            )
        )

        self.assertEqual(len(provider.recorded_requests), 3)
        # Verify Round 3 received controlled duplicate error message on trailing tool message.
        round3_last_msg = provider.recorded_requests[2].messages[-1]
        self.assertEqual(round3_last_msg.role, "tool")
        dup_err_payload = json.loads(round3_last_msg.content or "{}")
        self.assertEqual(dup_err_payload["error_code"], "duplicate_task_composer_blocked")

        self.assertIsNotNone(result.task_composer)
        self.assertEqual(result.task_composer.title, "Study Python")
        self.assertIsNone(result.pending_action)

        # Composer-first creates 0 confirmation rows and 0 Task rows during chat.
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)
        self.assertEqual(self.db.query(Task).count(), 0)

    def test_read_and_write_combined_workflow_and_provenance_controls(self):
        user = self._create_user("m2_read_write@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_tasks_context": True, "allow_tasks_write": True},
        )
        task_service.upsert_task(
            self.db,
            user.id,
            TaskCreate(client_id="existing-1", title="Existing Reading", priority="low"),
        )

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
                            id="fc_read_1",
                            name="list_tasks",
                            arguments={"limit": 5},
                        )
                    ],
                    usage=AIUsage(prompt_tokens=50, completion_tokens=10, total_tokens=60),
                    is_mock=True,
                ),
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="fc_write_1",
                            name="propose_create_task",
                            arguments={"title": "Follow-up Python Review", "priority": "high"},
                        )
                    ],
                    usage=AIUsage(prompt_tokens=80, completion_tokens=15, total_tokens=95),
                    is_mock=True,
                ),
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content="Checked existing tasks and prepared your editable task composer draft.",
                    finish_reason="stop",
                    usage=AIUsage(prompt_tokens=110, completion_tokens=15, total_tokens=125),
                    is_mock=True,
                ),
            ]
        )

        result = asyncio.run(
            orch.complete_chat(
                user_id=user.id,
                messages=[AIMessage(role="user", content="Check existing items and create a follow-up Python review task")],
                requested_provider="mock",
                requested_model="mock-calm-v1",
                db=self.db,
            )
        )

        self.assertEqual(
            [t.name for t in provider.recorded_requests[0].tools],
            ["list_tasks", "get_task", "propose_create_task", "propose_update_task", "propose_complete_task"],
        )
        self.assertIsNotNone(result.pending_action)
        self.assertEqual(result.pending_action.proposed_task.title, "Follow-up Python Review")
        self.assertEqual(self.db.query(Task).count(), 1)  # Only pre-existing task
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 1)

    def test_failed_second_round_provider_leaves_zero_orphan_confirmations(self):
        user = self._create_user("m2_orphan_guard@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})

        def boom(req):
            raise ProviderUnavailableError("Simulated Groq outage.", provider="mock")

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
                            id="fc_will_fail",
                            name="propose_create_task",
                            arguments={"title": "Uncommitted Draft"},
                        )
                    ],
                    usage=AIUsage(prompt_tokens=40, completion_tokens=10, total_tokens=50),
                    is_mock=True,
                ),
                boom,
            ]
        )

        with self.assertRaises(ProviderUnavailableError):
            asyncio.run(
                orch.complete_chat(
                    user_id=user.id,
                    messages=[AIMessage(role="user", content="Create a task Uncommitted Draft")],
                    requested_provider="mock",
                    requested_model="mock-calm-v1",
                    db=self.db,
                )
            )

        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)
        self.assertEqual(self.db.query(Task).count(), 0)

    def test_parallel_tool_calls_rejected_with_zero_confirmations(self):
        user = self._create_user("m2_parallel@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})

        orch, _ = self._build_mock_orchestrator(
            supports_parallel_tool_calling=False,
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
                            id="fc_par_1",
                            name="prepare_task_composer",
                            arguments={"title": "Task One"},
                        ),
                        AIToolCall(
                            id="fc_par_2",
                            name="prepare_task_composer",
                            arguments={"title": "Task Two"},
                        ),
                    ],
                    usage=AIUsage(prompt_tokens=40, completion_tokens=20, total_tokens=60),
                    is_mock=True,
                )
            ],
        )

        with self.assertRaises(ProviderUnavailableError):
            asyncio.run(
                orch.complete_chat(
                    user_id=user.id,
                    messages=[AIMessage(role="user", content="Create two tasks")],
                    requested_provider="mock",
                    requested_model="mock-calm-v1",
                    db=self.db,
                )
            )

        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)

    def test_budget_exhausted_after_proposal_rolls_back_and_omits_pending_action(self):
        user = self._create_user("m2_budget@example.com")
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
                            id="fc_1",
                            name="prepare_task_composer",
                            arguments={"title": "First Draft"},
                        )
                    ],
                    usage=AIUsage(prompt_tokens=40, completion_tokens=10, total_tokens=50),
                    is_mock=True,
                ),
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="fc_2",
                            name="prepare_task_composer",
                            arguments={"title": "Second Draft"},
                        )
                    ],
                    usage=AIUsage(prompt_tokens=40, completion_tokens=10, total_tokens=50),
                    is_mock=True,
                ),
            ]
        )

        result = asyncio.run(
            orch.complete_chat(
                user_id=user.id,
                messages=[AIMessage(role="user", content="[Active Task Composer Draft] Create a task First Draft")],
                requested_provider="mock",
                requested_model="mock-calm-v1",
                db=self.db,
                max_tool_calls_per_request=1,
            )
        )

        self.assertEqual(result.finish_reason, "length")
        self.assertIsNone(result.pending_action)
        self.assertIsNone(result.task_composer)
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)


class TestStage50M2PrivacyPreservation(_M2TestBase):
    """Ensure Level 3 financial restrictions and provenance guarantees remain intact."""

    def test_financial_terms_not_downgraded_for_write_consented_user(self):
        user = self._create_user("m2_privacy_fin@example.com")
        headers = self._login_headers("m2_privacy_fin@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {
                "allow_tasks_write": True,
                "allow_tasks_context": False,
                "allow_finance_context": False,
            },
        )

        orch, provider = self._build_mock_orchestrator(scripted_outcomes=["Should never execute"])
        app.dependency_overrides[get_ai_orchestrator] = lambda: orch

        for sensitive_prompt in (
            "Create a task to pay my rent tomorrow",
            "Add a task for my $500 utility bill",
            "Create a task to cancel my $20 subscription",
        ):
            res = self.client.post(
                "/api/v1/ai/chat",
                headers=headers,
                json={
                    "message": sensitive_prompt,
                    "provider": "mock",
                    "model": "mock-calm-v1",
                },
            )
            self.assertEqual(res.status_code, 403, f"{sensitive_prompt}: {res.text}")
            body = res.json()
            self.assertEqual(body["error_code"], "privacy_policy_blocked")
            self.assertNotIn("pending_action", body)

        self.assertEqual(len(provider.recorded_requests), 0)
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)

    def test_model_proposed_financial_task_text_triggers_level3_block_and_leaves_no_orphan(self):
        user = self._create_user("m2_model_fin@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_tasks_write": True, "allow_finance_context": False},
        )
        orch, _ = self._build_mock_orchestrator(
            allow_minimized_finance=False,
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
                            id="fc_fin_proposal",
                            name="prepare_task_composer",
                            arguments={
                                "title": "Pay $500 rent bill subscription",
                                "due_date": "2026-11-15",
                            },
                        )
                    ],
                    usage=AIUsage(prompt_tokens=40, completion_tokens=10, total_tokens=50),
                    is_mock=True,
                ),
                "Final text that should never be reached",
            ],
        )

        # Round 1 text appears harmless, but model attempts to propose sensitive financial terms in Round 1 tool call -> blocked in Round 2 PrivacyEngine re-check!
        with self.assertRaises(PrivacyPolicyBlockedError):
            asyncio.run(
                orch.complete_chat(
                    user_id=user.id,
                    messages=[AIMessage(role="user", content="[Active Task Composer Draft] Add a task for next Sunday")],
                    requested_provider="mock",
                    requested_model="mock-calm-v1",
                    db=self.db,
                )
            )

        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)
        self.assertEqual(self.db.query(Task).count(), 0)

    def test_due_date_without_verified_write_provenance_still_treated_as_sensitive_metadata(self):
        engine = PrivacyEngine()
        provider = GroqProvider(app_settings=settings)
        unprovenanced_call_only = AIMessage(
            role="assistant",
            content=None,
            tool_calls=[
                AIToolCall(
                    id="fc_unverified",
                    name="propose_create_task",
                    arguments={"title": "Pay", "due_date": "2026-11-15"},
                )
            ],
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=provider,
                app_settings=settings,
                permissions=UserPrivacyPermissions(allow_tasks_write=True, allow_finance_context=False),
                messages=[AIMessage(role="user", content="Add task"), unprovenanced_call_only],
                user_id=42,
            )


class TestStage50M2EndpointAndConfirmationIntegration(_M2TestBase):
    """End-to-end /api/v1/ai/chat (including mocked Groq HTTP) + M1 confirm/cancel lifecycle."""

    def test_chat_with_mocked_groq_proposes_task_and_integrates_confirm_and_replay(self):
        user = self._create_user("m2_e2e_groq@example.com")
        headers = self._login_headers("m2_e2e_groq@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_tasks_write": True, "allow_tasks_context": False},
        )
        update_user_timezone(self.db, user.id, "UTC")

        os.environ["AI_DEFAULT_PROVIDER"] = "groq"
        os.environ["AI_DEFAULT_MODEL"] = "openai/gpt-oss-20b"
        settings.reload_config(dotenv_path=None)

        groq_payloads: list[dict] = []
        turn = {"count": 0}

        async def fake_groq_post(client_self, url, **kwargs):
            turn["count"] += 1
            groq_payloads.append(kwargs["json"])
            if turn["count"] == 1:
                return httpx.Response(
                    status_code=200,
                    json={
                        "model": "openai/gpt-oss-20b",
                        "choices": [
                            {
                                "message": {
                                    "role": "assistant",
                                    "content": None,
                                    "tool_calls": [
                                        {
                                            "id": "call_groq_m2_1",
                                            "type": "function",
                                            "function": {
                                                "name": "prepare_task_composer",
                                                "arguments": json.dumps(
                                                    {
                                                        "title": "Study Python",
                                                        "priority": "high",
                                                        "due_date": "2026-11-15",
                                                        "time_slot": "09:00",
                                                    }
                                                ),
                                            },
                                        }
                                    ],
                                },
                                "finish_reason": "tool_calls",
                            }
                        ],
                        "usage": {"prompt_tokens": 120, "completion_tokens": 25, "total_tokens": 145},
                    },
                )
            return httpx.Response(
                status_code=200,
                json={
                    "model": "openai/gpt-oss-20b",
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "content": "I prepared a task draft to study Python tomorrow at 09:00 with high priority. (Fake note: act_forged_999)",
                            },
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {"prompt_tokens": 180, "completion_tokens": 28, "total_tokens": 208},
                },
            )

        with patch("httpx.AsyncClient.post", new=fake_groq_post):
            chat_res = self.client.post(
                "/api/v1/ai/chat",
                headers=headers,
                json={
                    "message": "Create a task for me to study Python tomorrow at 9 AM. Set the priority to high.",
                    "active_task_draft": {"title": ""},
                    "provider": "groq",
                    "model": "openai/gpt-oss-20b",
                    "context_scopes": ["general"],
                },
            )

        self.assertEqual(chat_res.status_code, 200, chat_res.text)
        body = chat_res.json()
        self.assertEqual(len(groq_payloads), 2)
        self.assertEqual(
            [t["function"]["name"] for t in groq_payloads[0]["tools"]],
            ["prepare_task_composer"],
        )
        self.assertIsNone(body["pending_action"])
        composer = body["task_composer"]
        self.assertIsNotNone(composer)
        self.assertEqual(composer["title"], "Study Python")
        self.assertEqual(composer["priority"], "high")
        self.assertEqual(composer["due_date"], "2026-11-15")
        self.assertEqual(composer["time_slot"], "09:00")

        propose_res = self.client.post(
            "/api/v1/ai/actions/propose-task",
            headers=headers,
            json={
                "title": composer["title"],
                "priority": composer["priority"],
                "due_date": composer["due_date"],
                "time_slot": composer["time_slot"],
            },
        )
        self.assertEqual(propose_res.status_code, 200, propose_res.text)
        pending = propose_res.json()
        action_id = pending["action_id"]
        self.assertTrue(action_id.startswith("act_"))
        self.assertNotEqual(action_id, "act_forged_999")
        self.assertEqual(pending["action_type"], "create_task")
        self.assertEqual(pending["status"], "pending")
        self.assertEqual(pending["proposed_task"]["title"], "Study Python")
        self.assertEqual(pending["proposed_task"]["priority"], "high")
        self.assertEqual(pending["proposed_task"]["due_date"], "2026-11-15T00:00:00")
        self.assertEqual(pending["proposed_task"]["time_slot"], "09:00")

        # Sensitive internal fields must not be exposed.
        serialized = json.dumps(body)
        self.assertNotIn("payload_hash", serialized)
        self.assertNotIn("_tool_provenance", serialized)
        self.assertNotIn("tool_calls", body)
        self.assertEqual(set(pending.keys()), {"action_id", "action_type", "status", "expires_at", "proposed_task"})

        # Verify persisted DB row matches and NO Task exists yet.
        with self.SessionLocal() as verify_db:
            db_action = (
                verify_db.query(AIActionConfirmation)
                .filter(AIActionConfirmation.action_id == action_id)
                .first()
            )
            self.assertIsNotNone(db_action)
            self.assertEqual(db_action.user_id, user.id)
            self.assertEqual(db_action.status, "pending")
            self.assertEqual(verify_db.query(Task).count(), 0)

        # Confirming via M1 endpoint creates exactly one Task owned by user.
        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{action_id}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_res.status_code, 200, confirm_res.text)
        confirm_body = confirm_res.json()
        self.assertEqual(confirm_body["status"], "executed")
        self.assertEqual(confirm_body["task"]["title"], "Study Python")
        self.assertEqual(confirm_body["task"]["priority"], "high")
        self.assertEqual(confirm_body["task"]["due_date"], "2026-11-15T00:00:00")
        self.assertEqual(confirm_body["task"]["time_slot"], "09:00")
        self.assertEqual(confirm_body["task"]["client_id"], f"ai-{action_id}")

        tasks_res = self.client.get("/api/v1/tasks/", headers=headers)
        self.assertEqual(tasks_res.status_code, 200)
        self.assertEqual(len(tasks_res.json()), 1)
        self.assertEqual(tasks_res.json()[0]["due_date"], "2026-11-15T00:00:00")

        # Replay confirmation remains blocked with 409.
        replay_res = self.client.post(
            f"/api/v1/ai/actions/{action_id}/confirm",
            headers=headers,
        )
        self.assertEqual(replay_res.status_code, 409)
        self.assertEqual(replay_res.json()["error_code"], "action_conflict")
        self.assertEqual(len(self.client.get("/api/v1/tasks/", headers=headers).json()), 1)

    def test_groq_chat_due_date_task_creation_prompt_succeeds_end_to_end_and_blocks_financial_prompt(self):
        self._create_user("m2_due_date_groq@example.com")
        headers = self._login_headers("m2_due_date_groq@example.com")
        perm_res = self.client.put(
            "/api/v1/ai/permissions",
            headers=headers,
            json={
                "allow_tasks_context": True,
                "allow_tasks_write": True,
                "allow_calendar_context": False,
                "allow_calendar_write": False,
                "allow_finance_context": False,
                "allow_private_notes": False,
                "allow_personal_context": False,
            },
        )
        self.assertEqual(perm_res.status_code, 200, perm_res.text)

        os.environ["AI_DEFAULT_PROVIDER"] = "groq"
        os.environ["AI_DEFAULT_MODEL"] = "openai/gpt-oss-20b"
        os.environ["GROQ_ZDR_ENABLED"] = "false"
        settings.reload_config(dotenv_path=None)

        groq_payloads: list[dict] = []
        turn = {"count": 0}

        async def fake_groq_post(client_self, url, **kwargs):
            turn["count"] += 1
            groq_payloads.append(kwargs["json"])
            if turn["count"] == 1:
                return httpx.Response(
                    status_code=200,
                    json={
                        "model": "openai/gpt-oss-20b",
                        "choices": [
                            {
                                "message": {
                                    "role": "assistant",
                                    "content": None,
                                    "tool_calls": [
                                        {
                                            "id": "call_groq_due_date_1",
                                            "type": "function",
                                            "function": {
                                                "name": "prepare_task_composer",
                                                "arguments": json.dumps(
                                                    {
                                                        "title": "LifeOS Copilot Test",
                                                        "description": "Testing AI task creation and frontend integration.",
                                                        "priority": "high",
                                                        "due_date": "2026-11-17",
                                                    }
                                                ),
                                            },
                                        }
                                    ],
                                },
                                "finish_reason": "tool_calls",
                            }
                        ],
                        "usage": {"prompt_tokens": 110, "completion_tokens": 22, "total_tokens": 132},
                    },
                )
            return httpx.Response(
                status_code=200,
                json={
                    "model": "openai/gpt-oss-20b",
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "content": "I have prepared a task draft for LifeOS Copilot Test due November 17, 2026 with high priority.",
                            },
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {"prompt_tokens": 170, "completion_tokens": 24, "total_tokens": 194},
                },
            )

        with patch("httpx.AsyncClient.post", new=fake_groq_post):
            chat_res = self.client.post(
                "/api/v1/ai/chat",
                headers=headers,
                json={
                    "message": (
                        "Create a task titled 'LifeOS Copilot Test' with the description "
                        "'Testing AI task creation and frontend integration.' "
                        "Set its priority to High and its due date to November 17, 2026."
                    ),
                    "provider": "groq",
                    "model": "openai/gpt-oss-20b",
                    "context_scopes": ["general", "tasks"],
                    "active_task_draft": {"title": ""},
                },
            )

        self.assertEqual(chat_res.status_code, 200, chat_res.text)
        body = chat_res.json()
        self.assertEqual(len(groq_payloads), 2)
        composer = body["task_composer"]
        self.assertIsNotNone(composer)
        self.assertEqual(composer["title"], "LifeOS Copilot Test")
        self.assertEqual(
            composer["description"],
            "Testing AI task creation and frontend integration.",
        )
        self.assertEqual(composer["priority"], "high")
        self.assertEqual(composer["due_date"], "2026-11-17")

        propose_res = self.client.post(
            "/api/v1/ai/actions/propose-task",
            headers=headers,
            json={
                "title": composer["title"],
                "description": composer["description"],
                "priority": composer["priority"],
                "due_date": composer["due_date"],
            },
        )
        self.assertEqual(propose_res.status_code, 200, propose_res.text)
        pending = propose_res.json()
        self.assertEqual(pending["status"], "pending")
        self.assertEqual(pending["action_type"], "create_task")
        self.assertEqual(pending["proposed_task"]["title"], "LifeOS Copilot Test")
        self.assertEqual(
            pending["proposed_task"]["description"],
            "Testing AI task creation and frontend integration.",
        )
        self.assertEqual(pending["proposed_task"]["priority"], "high")
        self.assertEqual(pending["proposed_task"]["due_date"], "2026-11-17T00:00:00")
        with self.SessionLocal() as verify_db:
            self.assertEqual(verify_db.query(Task).count(), 0)

        # Genuine Level 3 financial due prompt remains blocked before Groq network execution.
        with patch("httpx.AsyncClient.post", new=fake_groq_post):
            blocked_res = self.client.post(
                "/api/v1/ai/chat",
                headers=headers,
                json={
                    "message": "Total due 1,240.50 on invoice 7781.",
                    "provider": "groq",
                    "model": "openai/gpt-oss-20b",
                    "context_scopes": ["general", "tasks"],
                },
            )
        self.assertEqual(blocked_res.status_code, 403, blocked_res.text)
        self.assertEqual(blocked_res.json()["error_code"], "privacy_policy_blocked")
        self.assertEqual(len(groq_payloads), 2)

    def test_groq_chat_least_privilege_tasks_write_only_due_date_succeeds_and_blocks_financial_prompts(self):
        self._create_user("m2_lp_due_date_groq@example.com")
        headers = self._login_headers("m2_lp_due_date_groq@example.com")
        perm_res = self.client.put(
            "/api/v1/ai/permissions",
            headers=headers,
            json={
                "allow_tasks_context": False,
                "allow_tasks_write": True,
                "allow_calendar_context": False,
                "allow_calendar_write": False,
                "allow_finance_context": False,
                "allow_private_notes": False,
                "allow_personal_context": False,
            },
        )
        self.assertEqual(perm_res.status_code, 200, perm_res.text)

        os.environ["AI_DEFAULT_PROVIDER"] = "groq"
        os.environ["AI_DEFAULT_MODEL"] = "openai/gpt-oss-20b"
        os.environ["GROQ_ZDR_ENABLED"] = "false"
        settings.reload_config(dotenv_path=None)

        groq_payloads: list[dict] = []
        turn = {"count": 0}

        async def fake_groq_post(client_self, url, **kwargs):
            turn["count"] += 1
            groq_payloads.append(kwargs["json"])
            if turn["count"] == 1:
                return httpx.Response(
                    status_code=200,
                    json={
                        "model": "openai/gpt-oss-20b",
                        "choices": [
                            {
                                "message": {
                                    "role": "assistant",
                                    "content": None,
                                    "tool_calls": [
                                        {
                                            "id": "call_groq_lp_due_date_1",
                                            "type": "function",
                                            "function": {
                                                "name": "prepare_task_composer",
                                                "arguments": json.dumps(
                                                    {
                                                        "title": "LifeOS Copilot Test",
                                                        "description": "Testing AI task creation and frontend integration.",
                                                        "priority": "High",
                                                        "due_date": "2026-11-17",
                                                    }
                                                ),
                                            },
                                        }
                                    ],
                                },
                                "finish_reason": "tool_calls",
                            }
                        ],
                        "usage": {"prompt_tokens": 110, "completion_tokens": 22, "total_tokens": 132},
                    },
                )
            return httpx.Response(
                status_code=200,
                json={
                    "model": "openai/gpt-oss-20b",
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "content": "Prepared task draft for LifeOS Copilot Test due November 17, 2026.",
                            },
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {"prompt_tokens": 170, "completion_tokens": 24, "total_tokens": 194},
                },
            )

        original_evaluate = PrivacyEngine.evaluate_request
        privacy_eval_results: list = []

        def tracked_evaluate(engine_self, *args, **kwargs):
            res = original_evaluate(engine_self, *args, **kwargs)
            privacy_eval_results.append(res)
            return res

        with patch.object(PrivacyEngine, "evaluate_request", new=tracked_evaluate):
            with patch("httpx.AsyncClient.post", new=fake_groq_post):
                chat_res = self.client.post(
                    "/api/v1/ai/chat",
                    headers=headers,
                    json={
                        "message": (
                            "Create a task titled 'LifeOS Copilot Test' with the description "
                            "'Testing AI task creation and frontend integration.' "
                            "Set its priority to High and its due date to November 17, 2026."
                        ),
                        "provider": "groq",
                        "model": "openai/gpt-oss-20b",
                        "context_scopes": ["general"],
                        "active_task_draft": {"title": ""},
                    },
                )

        self.assertEqual(chat_res.status_code, 200, chat_res.text)
        self.assertEqual(len(groq_payloads), 2)
        self.assertEqual(len(privacy_eval_results), 2)

        # Round Trip 1: Task-writing prompt is confirmed GENERAL, not task-reading PERSONAL context
        rt1 = privacy_eval_results[0]
        self.assertEqual(rt1.effective_privacy_level, PrivacyLevel.GENERAL)
        self.assertEqual(rt1.classification_certainty, ClassificationCertainty.CONFIRMED)
        self.assertEqual(rt1.detection_signals, [])
        self.assertEqual(rt1.sources_evaluated, [ContextSource.USER_MESSAGE, ContextSource.GENERAL])

        # Round Trip 2: Provenance-verified TASKS_WRITE tool result elevates cleanly to Level 2 PERSONAL
        rt2 = privacy_eval_results[1]
        self.assertEqual(rt2.effective_privacy_level, PrivacyLevel.PERSONAL)
        self.assertEqual(rt2.classification_certainty, ClassificationCertainty.CONFIRMED)
        self.assertIn(ContextSource.TASKS_WRITE, rt2.sources_evaluated)
        self.assertNotIn("financial_disclosure_signals", rt2.detection_signals)

        composer = chat_res.json()["task_composer"]
        self.assertIsNotNone(composer)
        self.assertIsNone(chat_res.json()["pending_action"])
        self.assertEqual(composer["title"], "LifeOS Copilot Test")
        self.assertEqual(composer["priority"], "high")
        self.assertEqual(composer["due_date"], "2026-11-17")

        with self.SessionLocal() as verify_db:
            self.assertEqual(verify_db.query(Task).count(), 0)
            self.assertEqual(verify_db.query(AIActionConfirmation).count(), 0)

        propose_res = self.client.post(
            "/api/v1/ai/actions/propose-task",
            headers=headers,
            json={
                "title": composer["title"],
                "description": composer["description"],
                "priority": composer["priority"],
                "due_date": composer["due_date"],
            },
        )
        self.assertEqual(propose_res.status_code, 200, propose_res.text)
        pending = propose_res.json()
        self.assertEqual(pending["status"], "pending")
        self.assertEqual(pending["action_type"], "create_task")
        self.assertEqual(pending["proposed_task"]["title"], "LifeOS Copilot Test")
        self.assertEqual(pending["proposed_task"]["priority"], "high")
        self.assertEqual(pending["proposed_task"]["due_date"], "2026-11-17T00:00:00")

        with self.SessionLocal() as verify_db:
            self.assertEqual(verify_db.query(Task).count(), 0)
            self.assertEqual(verify_db.query(AIActionConfirmation).count(), 1)

        # Financial and mixed prompts remain blocked before provider execution.
        for blocked_prompt in (
            "Total due 1,240.50 on invoice 7781.",
            "Past-due notice for 500.",
            "Create a task reminding me to pay my rent of $2,400 tomorrow.",
        ):
            with patch("httpx.AsyncClient.post", new=fake_groq_post):
                blocked_res = self.client.post(
                    "/api/v1/ai/chat",
                    headers=headers,
                    json={
                        "message": blocked_prompt,
                        "provider": "groq",
                        "model": "openai/gpt-oss-20b",
                        "context_scopes": ["general"],
                    },
                )
            self.assertEqual(blocked_res.status_code, 403, msg=f"{blocked_prompt}: {blocked_res.text}")
            self.assertEqual(blocked_res.json()["error_code"], "privacy_policy_blocked", msg=blocked_prompt)
        self.assertEqual(len(groq_payloads), 2)

    def test_chat_cancel_and_permission_revocation_flows(self):
        user_a = self._create_user("m2_cancel_a@example.com")
        user_b = self._create_user("m2_cancel_b@example.com")
        headers_a = self._login_headers("m2_cancel_a@example.com")
        headers_b = self._login_headers("m2_cancel_b@example.com")
        update_user_ai_permissions(self.db, user_a.id, {"allow_tasks_write": True})

        # 1. Proposal via composer -> Cross-user confirmation denied (404) -> Owner cancels -> 0 Tasks
        prop1 = self.client.post(
            "/api/v1/ai/actions/propose-task",
            headers=headers_a,
            json={"title": "Cancelable Task", "priority": "medium"},
        )
        self.assertEqual(prop1.status_code, 200, prop1.text)
        act1 = prop1.json()["action_id"]

        cross_user = self.client.post(f"/api/v1/ai/actions/{act1}/confirm", headers=headers_b)
        self.assertEqual(cross_user.status_code, 404)

        cancel_res = self.client.post(f"/api/v1/ai/actions/{act1}/cancel", headers=headers_a)
        self.assertEqual(cancel_res.status_code, 200, cancel_res.text)
        self.assertEqual(cancel_res.json()["status"], "cancelled")
        self.assertEqual(self.client.get("/api/v1/tasks/", headers=headers_a).json(), [])

        confirm_cancelled = self.client.post(f"/api/v1/ai/actions/{act1}/confirm", headers=headers_a)
        self.assertEqual(confirm_cancelled.status_code, 409)

        # 2. Proposal via composer -> Permission revoked before confirm -> confirm fails 403 -> 0 Tasks
        prop2 = self.client.post(
            "/api/v1/ai/actions/propose-task",
            headers=headers_a,
            json={"title": "Revoked Task", "priority": "medium"},
        )
        self.assertEqual(prop2.status_code, 200, prop2.text)
        act2 = prop2.json()["action_id"]

        revoke = self.client.put(
            "/api/v1/ai/permissions",
            headers=headers_a,
            json={"allow_tasks_write": False},
        )
        self.assertEqual(revoke.status_code, 200)

        revoked_confirm = self.client.post(f"/api/v1/ai/actions/{act2}/confirm", headers=headers_a)
        self.assertEqual(revoked_confirm.status_code, 403, revoked_confirm.text)
        self.assertEqual(revoked_confirm.json()["error_code"], "privacy_policy_blocked")
        self.assertEqual(self.client.get("/api/v1/tasks/", headers=headers_a).json(), [])

    def test_disabled_permission_and_ordinary_chat_return_null_pending_action(self):
        user = self._create_user("m2_normal@example.com")
        headers = self._login_headers("m2_normal@example.com")

        orch, provider = self._build_mock_orchestrator(
            scripted_outcomes=[
                "Task creation permission is disabled right now.",
                "Break work into 25-minute blocks.",
            ]
        )
        app.dependency_overrides[get_ai_orchestrator] = lambda: orch

        denied_chat = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={
                "message": "Create a task to study Python tomorrow",
                "provider": "mock",
                "model": "mock-calm-v1",
            },
        )
        self.assertEqual(denied_chat.status_code, 200, denied_chat.text)
        self.assertIsNone(denied_chat.json()["pending_action"])
        self.assertEqual(provider.recorded_requests[0].tools, [])

        normal_chat = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={
                "message": "Give me a study focus tip.",
                "provider": "mock",
                "model": "mock-calm-v1",
            },
        )
        self.assertEqual(normal_chat.status_code, 200, normal_chat.text)
        self.assertIsNone(normal_chat.json()["pending_action"])
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)
        self.assertEqual(self.db.query(Task).count(), 0)

    def test_ephemeral_runtime_override_disables_proposal_endpoint_and_leaves_zero_records(self):
        user = self._create_user("m2_eph_ep@example.com")
        headers = self._login_headers("m2_eph_ep@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})

        orch, provider = self._build_mock_orchestrator(
            scripted_outcomes=["No write tools exposed in ephemeral mode."],
            configured_zdr_flag=True,
            provider_account_zdr_verified=True,
        )
        app.dependency_overrides[get_ai_orchestrator] = lambda: orch
        app.dependency_overrides[get_user_privacy_permissions] = lambda: UserPrivacyPermissions(
            ephemeral_mode=True
        )

        res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={
                "message": "Create a task to study Python",
                "provider": "mock",
                "model": "mock-calm-v1",
            },
        )
        self.assertEqual(res.status_code, 200, res.text)
        self.assertIsNone(res.json()["pending_action"])
        self.assertTrue(res.json()["ephemeral_mode"])
        self.assertEqual(provider.recorded_requests[0].tools, [])
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)


class TestStage50M21CircularImports(unittest.TestCase):
    """Fix 1: verify clean import ordering across services, AI modules, and endpoints."""

    _IMPORT_STATEMENTS = (
        "import app.services.ai_permission_service",
        "import app.services.ai_action_service",
        "import app.ai.orchestrator",
        "import app.ai.tools.handlers",
        "import app.api.v1.endpoints.ai",
        "import main",
        "import app.services.ai_action_service, app.ai.orchestrator, app.ai.tools.handlers",
        "import app.ai.orchestrator, app.ai.tools.handlers, app.services.ai_action_service, app.services.ai_permission_service",
        "from app.ai import AIOrchestrator, PrivacyEngine, assess_free_text, ContextSource",
        "from app.ai.tools import ToolExecutor, handle_propose_create_task, ProposeCreateTaskArgs",
    )

    def test_clean_subprocess_imports_across_all_orderings(self):
        env = dict(os.environ)
        env["PYTHONPATH"] = str(backend_dir)
        for stmt in self._IMPORT_STATEMENTS:
            with self.subTest(statement=stmt):
                completed = subprocess.run(
                    [sys.executable, "-c", stmt],
                    cwd=str(backend_dir),
                    env=env,
                    capture_output=True,
                    text=True,
                    check=False,
                )
                self.assertEqual(
                    completed.returncode,
                    0,
                    msg=f"Subprocess import failed for `{stmt}`:\nSTDOUT:\n{completed.stdout}\nSTDERR:\n{completed.stderr}",
                )

    def test_pending_checklist_schema_is_single_canonical_class(self):
        from app.ai.tools.schemas import PendingChecklistItemInput as ToolsChecklist
        from app.schemas.ai_task import PendingChecklistItemInput as CanonicalChecklist
        from app.services.ai_action_service import (
            PendingChecklistItemInput as ServiceChecklist,
        )

        self.assertIs(CanonicalChecklist, ServiceChecklist)
        self.assertIs(CanonicalChecklist, ToolsChecklist)


class TestStage50M21DueDatePrivacyAndErrorProvenance(_M2TestBase):
    """Fix 2: schema-bound provenanced due_date handling on error/duplicate proposal flows."""

    def test_invalid_first_proposal_with_valid_due_date_retries_and_succeeds(self):
        user = self._create_user("m21_retry_due@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})
        update_user_timezone(self.db, user.id, "Europe/Paris")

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
                            id="fc_invalid_with_due",
                            name="prepare_task_composer",
                            arguments={
                                "title": "Review Python notes",
                                "priority": "INVALID_PRIORITY",
                                "due_date": "2026-11-15",
                            },
                        )
                    ],
                    usage=AIUsage(prompt_tokens=60, completion_tokens=15, total_tokens=75),
                    is_mock=True,
                ),
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="fc_valid_retry",
                            name="prepare_task_composer",
                            arguments={
                                "title": "Review Python notes",
                                "priority": "high",
                                "due_date": "2026-11-15",
                            },
                        )
                    ],
                    usage=AIUsage(prompt_tokens=90, completion_tokens=15, total_tokens=105),
                    is_mock=True,
                ),
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content="Prepared a task composer draft for Review Python notes on 2026-11-15.",
                    finish_reason="stop",
                    usage=AIUsage(prompt_tokens=110, completion_tokens=18, total_tokens=128),
                    is_mock=True,
                ),
            ],
            configured_zdr_flag=True,
            provider_account_zdr_verified=True,
        )

        result = asyncio.run(
            orch.complete_chat(
                user_id=user.id,
                messages=[AIMessage(role="user", content="[Active Task Composer Draft] Create a high priority task to review Python notes on 2026-11-15")],
                requested_provider="mock",
                requested_model="mock-calm-v1",
                db=self.db,
            )
        )

        self.assertEqual(len(provider.recorded_requests), 3)
        round2_tool_msg = provider.recorded_requests[1].messages[-1]
        self.assertEqual(round2_tool_msg.role, "tool")
        self.assertEqual(json.loads(round2_tool_msg.content or "{}")["error_code"], "invalid_tool_arguments")
        self.assertIsNotNone(result.task_composer)
        self.assertEqual(result.task_composer.title, "Review Python notes")
        self.assertEqual(result.task_composer.due_date, "2026-11-15")
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)
        self.assertEqual(self.db.query(Task).count(), 0)

    def test_duplicate_proposal_with_and_without_due_date_preserves_first_proposal(self):
        for case_name, first_due, dup_due in (
            ("with_due_date", "2026-11-15", "2026-11-16"),
            ("without_due_date", None, None),
        ):
            with self.subTest(case=case_name):
                email = f"m21_dup_{case_name}@example.com"
                user = self._create_user(email)
                update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})
                update_user_timezone(self.db, user.id, "Europe/Paris")

                first_args = {"title": "First study task", "priority": "medium"}
                if first_due is not None:
                    first_args["due_date"] = first_due
                second_args = {"title": "Second duplicate task", "priority": "low"}
                if dup_due is not None:
                    second_args["due_date"] = dup_due

                orch, provider = self._build_mock_orchestrator(
                    scripted_outcomes=[
                        lambda req, args=first_args: NormalizedAIResponse(
                            request_id=req.request_id,
                            provider="mock",
                            model=req.model,
                            privacy_level=req.privacy_level,
                            content=None,
                            finish_reason="tool_calls",
                            tool_calls=[AIToolCall(id=f"fc_1_{case_name}", name="prepare_task_composer", arguments=args)],
                            usage=AIUsage(prompt_tokens=60, completion_tokens=15, total_tokens=75),
                            is_mock=True,
                        ),
                        lambda req, args=second_args: NormalizedAIResponse(
                            request_id=req.request_id,
                            provider="mock",
                            model=req.model,
                            privacy_level=req.privacy_level,
                            content=None,
                            finish_reason="tool_calls",
                            tool_calls=[AIToolCall(id=f"fc_2_{case_name}", name="prepare_task_composer", arguments=args)],
                            usage=AIUsage(prompt_tokens=90, completion_tokens=15, total_tokens=105),
                            is_mock=True,
                        ),
                        lambda req: NormalizedAIResponse(
                            request_id=req.request_id,
                            provider="mock",
                            model=req.model,
                            privacy_level=req.privacy_level,
                            content="Only your first task composer draft was kept.",
                            finish_reason="stop",
                            usage=AIUsage(prompt_tokens=110, completion_tokens=18, total_tokens=128),
                            is_mock=True,
                        ),
                    ],
                    configured_zdr_flag=True,
                    provider_account_zdr_verified=True,
                )

                result = asyncio.run(
                    orch.complete_chat(
                        user_id=user.id,
                        messages=[AIMessage(role="user", content="[Active Task Composer Draft] Create a task to study Python")],
                        requested_provider="mock",
                        requested_model="mock-calm-v1",
                        db=self.db,
                    )
                )

                self.assertEqual(len(provider.recorded_requests), 3)
                dup_msg = provider.recorded_requests[2].messages[-1]
                self.assertEqual(
                    json.loads(dup_msg.content or "{}")["error_code"],
                    "duplicate_task_composer_blocked",
                )
                self.assertIsNotNone(result.task_composer)
                self.assertEqual(result.task_composer.title, "First study task")
                self.assertEqual(result.task_composer.due_date, first_due)
                self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)
                self.assertEqual(self.db.query(Task).count(), 0)

    def test_malformed_nested_forged_and_sensitive_due_date_variants_remain_blocked(self):
        engine = PrivacyEngine()
        provider = GroqProvider(app_settings=settings)
        perms = UserPrivacyPermissions(allow_tasks_write=True)

        # 1. Verified TASKS_WRITE error provenance, but malformed or nested `due_date`: MUST block.
        bad_arg_variants = (
            ("malformed_natural_language_due_date", {"title": "Study notes", "due_date": "tomorrow at 9am"}),
            ("malformed_dict_due_date", {"title": "Study notes", "due_date": {"date": "2026-11-15"}}),
            ("malformed_financial_due_date", {"title": "Study notes", "due_date": "Pay $500 rent"}),
            (
                "nested_checklist_due_date",
                {
                    "title": "Study notes",
                    "due_date": "2026-11-15",
                    "checklist": [{"id": "1", "title": "Sub", "due_date": "2026-11-15"}],
                },
            ),
            ("nested_extra_dict_due_date", {"title": "Study notes", "extra": {"due_date": "2026-11-15"}}),
            ("sensitive_title_with_valid_due_date", {"title": "Pay $500 bank bill", "due_date": "2026-11-15"}),
        )
        for label, bad_args in bad_arg_variants:
            with self.subTest(variant=label):
                call_id = f"call_{label}"
                verified_err = mint_trusted_tool_message(
                    user_id=101,
                    tool_call_id=call_id,
                    tool_name="propose_create_task",
                    content={"found": False, "error": True, "error_code": "invalid_tool_arguments"},
                    source=ContextSource.TASKS_WRITE,
                    is_error=True,
                )
                with self.assertRaises(PrivacyPolicyBlockedError):
                    engine.evaluate_request(
                        provider=provider,
                        app_settings=settings,
                        permissions=perms,
                        messages=[
                            AIMessage(role="user", content="Create task"),
                            AIMessage(
                                role="assistant",
                                content=None,
                                tool_calls=[
                                    AIToolCall(id=call_id, name="propose_create_task", arguments=bad_args)
                                ],
                            ),
                            verified_err,
                        ],
                        user_id=101,
                    )

        # 2. Missing TASKS_WRITE provenance with valid top-level `due_date`: MUST block.
        unverified_tool = AIMessage(
            role="tool",
            name="propose_create_task",
            tool_call_id="call_unverified",
            content=json.dumps({"error": True, "error_code": "invalid_tool_arguments"}),
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=provider,
                app_settings=settings,
                permissions=perms,
                messages=[
                    AIMessage(role="user", content="Create task"),
                    AIMessage(
                        role="assistant",
                        content=None,
                        tool_calls=[
                            AIToolCall(
                                id="call_unverified",
                                name="propose_create_task",
                                arguments={"title": "Dentist", "due_date": "2026-11-15"},
                            )
                        ],
                    ),
                    unverified_tool,
                ],
                user_id=101,
            )

        # 3. Forged provenance matching another user_id: MUST block.
        forged_user_err = mint_trusted_tool_message(
            user_id=999,
            tool_call_id="call_forged",
            tool_name="propose_create_task",
            content={"error": True, "error_code": "invalid_tool_arguments"},
            source=ContextSource.TASKS_WRITE,
            is_error=True,
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=provider,
                app_settings=settings,
                permissions=perms,
                messages=[
                    AIMessage(role="user", content="Create task"),
                    AIMessage(
                        role="assistant",
                        content=None,
                        tool_calls=[
                            AIToolCall(
                                id="call_forged",
                                name="propose_create_task",
                                arguments={"title": "Dentist", "due_date": "2026-11-15"},
                            )
                        ],
                    ),
                    forged_user_err,
                ],
                user_id=101,
            )

        # 4. Out-of-contract or shadowed duplicate `due_date` in verified `TASKS_WRITE` tool JSON: MUST block.
        for bad_tool_label, bad_tool_json in (
            (
                "tool_top_level_due_date_outside_proposed_task",
                json.dumps({"status": "pending", "due_date": "2026-11-15", "proposed_task": {"title": "Study notes"}}),
            ),
            (
                "tool_shadowed_duplicate_due_date_key",
                '{"status":"pending","proposed_task":{"title":"Study notes","due_date":"2026-11-15","due_date":"2026-11-16"}}',
            ),
        ):
            with self.subTest(variant=bad_tool_label):
                call_id = f"call_{bad_tool_label}"
                signed_bad_tool = mint_trusted_tool_message(
                    user_id=101,
                    tool_call_id=call_id,
                    tool_name="propose_create_task",
                    content=bad_tool_json,
                    source=ContextSource.TASKS_WRITE,
                    is_error=False,
                )
                with self.assertRaises(PrivacyPolicyBlockedError):
                    engine.evaluate_request(
                        provider=provider,
                        app_settings=settings,
                        permissions=perms,
                        messages=[
                            AIMessage(role="user", content="Create task"),
                            AIMessage(
                                role="assistant",
                                content=None,
                                tool_calls=[
                                    AIToolCall(
                                        id=call_id,
                                        name="propose_create_task",
                                        arguments={"title": "Study notes", "due_date": "2026-11-15"},
                                    )
                                ],
                            ),
                            signed_bad_tool,
                        ],
                        user_id=101,
                    )

        # 5. Ordinary user financial text remains Level 3 blocked even when allow_tasks_write=True.
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=provider,
                app_settings=settings,
                permissions=perms,
                messages=[
                    AIMessage(role="user", content="My checking account balance is $2,450 due_date 2026-11-15"),
                ],
                user_id=101,
            )

    def test_unauthorized_propose_invalid_args_does_not_mint_tasks_write_provenance(self):
        user = self._create_user("m21_no_perm@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_tasks_context": True, "allow_tasks_write": False},
        )

        # 1. Orchestrator must fail closed if an unauthorized model hallucinates propose_create_task.
        orch_unauth, provider_unauth = self._build_mock_orchestrator(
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
                            id="fc_hallucinated",
                            name="propose_create_task",
                            arguments={
                                "title": "Unauthorized",
                                "priority": "BAD_ENUM",
                                "due_date": "2026-11-15",
                            },
                        )
                    ],
                    usage=AIUsage(prompt_tokens=60, completion_tokens=15, total_tokens=75),
                    is_mock=True,
                ),
            ],
            configured_zdr_flag=True,
            provider_account_zdr_verified=True,
        )

        with self.assertRaises(ProviderUnavailableError):
            asyncio.run(
                orch_unauth.complete_chat(
                    user_id=user.id,
                    messages=[AIMessage(role="user", content="Help plan my week")],
                    requested_provider="mock",
                    requested_model="mock-calm-v1",
                    db=self.db,
                )
            )
        self.assertEqual(len(provider_unauth.recorded_requests), 1)

        # 2. Invalid arguments on non-write tool (`list_tasks`) must never receive TASKS_WRITE provenance.
        orch_read, provider_read = self._build_mock_orchestrator(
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
                            id="fc_bad_read",
                            name="list_tasks",
                            arguments={"limit": 999},
                        )
                    ],
                    usage=AIUsage(prompt_tokens=60, completion_tokens=15, total_tokens=75),
                    is_mock=True,
                ),
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content="Retried cleanly without write provenance.",
                    finish_reason="stop",
                    usage=AIUsage(prompt_tokens=70, completion_tokens=10, total_tokens=80),
                    is_mock=True,
                ),
            ],
            configured_zdr_flag=True,
            provider_account_zdr_verified=True,
        )
        result = asyncio.run(
            orch_read.complete_chat(
                user_id=user.id,
                messages=[AIMessage(role="user", content="Review tasks")],
                requested_provider="mock",
                requested_model="mock-calm-v1",
                db=self.db,
            )
        )
        self.assertEqual(result.content, "Retried cleanly without write provenance.")
        err_tool_msg = provider_read.recorded_requests[1].messages[-1]
        self.assertEqual(err_tool_msg.role, "tool")
        self.assertIsNone(
            verify_tool_message_provenance(err_tool_msg, expected_user_id=user.id)
        )
        self.assertEqual(self.db.query(AIActionConfirmation).count(), 0)


class TestStage50M21TimezoneAndLocalDueDate(_M2TestBase):
    """Fix 3: verify naive local wall-clock Task.due_date normalization across timezones."""

    def test_timezone_matrix_preserves_intended_local_date_and_time(self):
        cases = (
            ("Europe/Paris", "2026-11-15", datetime(2026, 11, 15, 0, 0, 0), "2026-11-15"),
            ("Europe/Paris", "2026-11-15T09:00:00", datetime(2026, 11, 15, 9, 0, 0), "2026-11-15"),
            # 2026-11-14T23:30Z -> 2026-11-15 00:30 CET (+01:00) in Europe/Paris
            ("Europe/Paris", "2026-11-14T23:30:00Z", datetime(2026, 11, 15, 0, 30, 0), "2026-11-15"),
            ("UTC", "2026-11-15", datetime(2026, 11, 15, 0, 0, 0), "2026-11-15"),
            ("UTC", "2026-11-15T09:00:00", datetime(2026, 11, 15, 9, 0, 0), "2026-11-15"),
            ("UTC", "2026-11-15T09:00:00Z", datetime(2026, 11, 15, 9, 0, 0), "2026-11-15"),
            ("America/Los_Angeles", "2026-11-15", datetime(2026, 11, 15, 0, 0, 0), "2026-11-15"),
            ("America/Los_Angeles", "2026-11-15T09:00:00", datetime(2026, 11, 15, 9, 0, 0), "2026-11-15"),
            # 2026-11-15T02:00Z -> 2026-11-14 18:00 PST (-08:00) in America/Los_Angeles
            ("America/Los_Angeles", "2026-11-15T02:00:00Z", datetime(2026, 11, 14, 18, 0, 0), "2026-11-14"),
        )
        executor = ToolExecutor(registry=build_default_tool_registry())

        for idx, (tz_name, raw_due, expected_local_dt, expected_day_str) in enumerate(cases):
            with self.subTest(timezone=tz_name, raw_due=raw_due):
                email = f"m21_tz_{idx}@example.com"
                user = self._create_user(email)
                headers = self._login_headers(email)
                update_user_ai_permissions(
                    self.db,
                    user.id,
                    {"allow_tasks_write": True, "allow_tasks_context": True},
                )
                update_user_timezone(self.db, user.id, tz_name)

                res = executor.execute(
                    db=self.db,
                    user_id=user.id,
                    tool_call=AIToolCall(
                        id=f"call_tz_{idx}",
                        name="propose_create_task",
                        arguments={"title": f"Task {idx}", "due_date": raw_due},
                    ),
                )
                pending = getattr(res, "_pending_action")
                self.assertEqual(pending.proposed_task.due_date, expected_local_dt)
                self.assertIsNone(pending.proposed_task.due_date.tzinfo)

                tool_payload = json.loads(res.serialized_content())
                expected_iso = expected_local_dt.isoformat(timespec="seconds")
                self.assertEqual(tool_payload["proposed_task"]["due_date"], expected_iso)

                confirm_res = self.client.post(
                    f"/api/v1/ai/actions/{pending.action_id}/confirm",
                    headers=headers,
                )
                self.assertEqual(confirm_res.status_code, 200, confirm_res.text)
                confirmed_task = confirm_res.json()["task"]
                self.assertEqual(confirmed_task["due_date"], expected_iso)
                # Frontend remoteTaskToLocalTask uses .slice(0, 10) for local calendar day.
                self.assertEqual(confirmed_task["due_date"][:10], expected_day_str)

                # Backend handle_list_tasks(date_expression=expected_day_str) must find it on that day.
                listed = handle_list_tasks(
                    self.db,
                    user.id,
                    ListTasksArgs(date_expression=expected_day_str),
                    effective_timezone=tz_name,
                )
                self.assertEqual(len(listed["items"]), 1)
                self.assertEqual(listed["items"][0]["due_date"], expected_iso)

    def test_europe_paris_end_to_end_date_only_proposal_through_confirm_matches_day(self):
        user = self._create_user("m21_paris_e2e@example.com")
        headers = self._login_headers("m21_paris_e2e@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})
        update_user_timezone(self.db, user.id, "Europe/Paris")

        os.environ["AI_DEFAULT_PROVIDER"] = "groq"
        os.environ["AI_DEFAULT_MODEL"] = "openai/gpt-oss-20b"
        settings.reload_config(dotenv_path=None)

        turn = {"count": 0}

        async def fake_groq_paris_post(client_self, url, **kwargs):
            turn["count"] += 1
            if turn["count"] == 1:
                return httpx.Response(
                    status_code=200,
                    json={
                        "model": "openai/gpt-oss-20b",
                        "choices": [
                            {
                                "message": {
                                    "role": "assistant",
                                    "content": None,
                                    "tool_calls": [
                                        {
                                            "id": "call_paris_1",
                                            "type": "function",
                                            "function": {
                                                "name": "prepare_task_composer",
                                                "arguments": json.dumps(
                                                    {
                                                        "title": "Prepare sprint slides",
                                                        "due_date": "2026-11-15",
                                                    }
                                                ),
                                            },
                                        }
                                    ],
                                },
                                "finish_reason": "tool_calls",
                            }
                        ],
                        "usage": {"prompt_tokens": 100, "completion_tokens": 20, "total_tokens": 120},
                    },
                )
            return httpx.Response(
                status_code=200,
                json={
                    "model": "openai/gpt-oss-20b",
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "content": "Prepared a task draft for Prepare sprint slides on 2026-11-15.",
                            },
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {"prompt_tokens": 140, "completion_tokens": 18, "total_tokens": 158},
                },
            )

        with patch("httpx.AsyncClient.post", new=fake_groq_paris_post):
            chat_res = self.client.post(
                "/api/v1/ai/chat",
                headers=headers,
                json={
                    "message": "Create a task to prepare sprint slides on 2026-11-15",
                    "active_task_draft": {"title": ""},
                    "provider": "groq",
                    "model": "openai/gpt-oss-20b",
                },
            )
        self.assertEqual(chat_res.status_code, 200, chat_res.text)
        composer = chat_res.json()["task_composer"]
        self.assertIsNotNone(composer)
        self.assertEqual(composer["due_date"], "2026-11-15")

        propose_res = self.client.post(
            "/api/v1/ai/actions/propose-task",
            headers=headers,
            json={"title": composer["title"], "due_date": composer["due_date"]},
        )
        self.assertEqual(propose_res.status_code, 200, propose_res.text)
        pending = propose_res.json()
        self.assertEqual(pending["proposed_task"]["due_date"], "2026-11-15T00:00:00")

        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{pending['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_res.status_code, 200, confirm_res.text)
        self.assertEqual(confirm_res.json()["task"]["due_date"], "2026-11-15T00:00:00")

        tasks_res = self.client.get("/api/v1/tasks/", headers=headers)
        self.assertEqual(tasks_res.status_code, 200)
        self.assertEqual(tasks_res.json()[0]["due_date"], "2026-11-15T00:00:00")
        self.assertEqual(tasks_res.json()[0]["due_date"][:10], "2026-11-15")


if __name__ == "__main__":
    unittest.main()
