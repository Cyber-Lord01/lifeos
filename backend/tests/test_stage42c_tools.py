"""Stage 4.2C unit & security regression tests for read-only Task and Calendar AI tools."""

import asyncio
import copy
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.ai.errors import (
    AIError,
    InvalidAIRequestError,
    PrivacyPolicyBlockedError,
)
from app.ai.instructions import serialize_tool_definition
from app.ai.orchestrator import AIOrchestrator
from app.ai.privacy import PrivacyEngine
from app.ai.provenance import (
    TRUSTED_DOMAIN_TOOL_SOURCES,
    ToolMessageProvenance,
    mint_trusted_tool_result,
    verify_tool_message_provenance,
)
from app.ai.providers.groq import GroqProvider
from app.ai.tools import (
    APPROVED_TOOL_DOMAINS,
    DEFAULT_TOOL_REGISTRY,
    GetCalendarEventArgs,
    GetTaskArgs,
    ListCalendarEventsArgs,
    ListTasksArgs,
    MAX_ORCHESTRATION_BUDGET_SECONDS,
    MAX_PROVIDER_ROUND_TRIPS,
    MAX_TOOL_CALLS_PER_REQUEST,
    MAX_TOOL_CALLS_PER_RESPONSE,
    MAX_TOOL_LIST_LIMIT,
    MAX_TOOL_OUTPUT_BYTES,
    TOOL_ARGUMENT_SPECS,
    ToolExecutor,
    ToolRegistration,
    ToolRegistry,
    build_default_tool_registry,
    handle_get_calendar_event,
    handle_get_task,
    handle_list_calendar_events,
    handle_list_tasks,
)
from app.ai.types import (
    AIMessage,
    AIToolCall,
    AIToolDefinition,
    ContextSource,
    NormalizedAIRequest,
    PrivacyLevel,
    UserPrivacyPermissions,
)
from app.core.config import settings
from app.core.database import Base
from app.core.security import hash_password
from app.models.user import User
from app.schemas.calendar_event import CalendarEventCreate
from app.schemas.task import ChecklistItemSchema, TaskCreate
from app.services import calendar_service, task_service
from app.services.ai_permission_service import update_user_ai_permissions
from app.services.exceptions import CalendarEventNotFoundError, TaskNotFoundError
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


class _Stage42CTestBase(unittest.TestCase):
    """Shared in-memory SQLite fixture for Stage 4.2C tests."""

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
        self.user_a = self._create_user("tools_a@example.com", "User Alpha")
        self.user_b = self._create_user("tools_b@example.com", "User Beta")

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)
        for key, value in self._saved_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        settings.reload_config(dotenv_path=None)

    def _create_user(self, email: str, full_name: str = "Test User") -> User:
        user = User(
            email=email,
            full_name=full_name,
            hashed_password=hash_password("StrongPass123!"),
            is_active=True,
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        return user


class TestStage42CToolRegistryAndSchemas(unittest.TestCase):
    """Tool registry, schema validation, budget constants, and Groq payload compatibility."""

    def test_budget_constants_and_approved_tool_set(self):
        self.assertEqual(MAX_TOOL_LIST_LIMIT, 25)
        self.assertEqual(MAX_TOOL_OUTPUT_BYTES, 8192)
        self.assertEqual(MAX_TOOL_CALLS_PER_REQUEST, 6)
        self.assertEqual(MAX_TOOL_CALLS_PER_RESPONSE, 1)
        self.assertEqual(MAX_PROVIDER_ROUND_TRIPS, 7)
        self.assertEqual(MAX_ORCHESTRATION_BUDGET_SECONDS, 28.0)

        expected_names = [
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
        self.assertEqual(DEFAULT_TOOL_REGISTRY.list_names(), expected_names)
        self.assertEqual(list(APPROVED_TOOL_DOMAINS.keys()), expected_names)
        self.assertEqual(set(TOOL_ARGUMENT_SPECS.keys()), set(expected_names))
        self.assertEqual(set(TRUSTED_DOMAIN_TOOL_SOURCES.keys()), set(expected_names))

        for name in expected_names:
            self.assertTrue(DEFAULT_TOOL_REGISTRY.is_registered(name))
            defn = DEFAULT_TOOL_REGISTRY.get_definition(name)
            self.assertEqual(defn.name, name)
            self.assertTrue(defn.description.strip())
            self.assertEqual(defn.parameters_schema.get("additionalProperties"), False)

    def test_groq_tool_definition_and_payload_serialization(self):
        prev_groq_key = os.environ.get("GROQ_API_KEY")
        os.environ["GROQ_API_KEY"] = "test-groq-key"
        settings.reload_config(dotenv_path=None)
        try:
            defs = DEFAULT_TOOL_REGISTRY.list_definitions()
            serialized = [serialize_tool_definition(d) for d in defs]
            self.assertEqual(len(serialized), 16)
            for item in serialized:
                self.assertEqual(item["type"], "function")
                fn = item["function"]
                self.assertIn(fn["name"], APPROVED_TOOL_DOMAINS)
                self.assertIsInstance(fn["parameters"], dict)
                self.assertEqual(fn["parameters"]["type"], "object")
                self.assertEqual(fn["parameters"]["additionalProperties"], False)

            provider = GroqProvider(app_settings=settings)
            norm_req = NormalizedAIRequest(
                request_id="stage42c-req-1",
                user_id=1,
                provider="groq",
                model="openai/gpt-oss-20b",
                messages=[AIMessage(role="user", content="What tasks are due today?")],
                tools=defs,
                tool_choice="auto",
                privacy_level=PrivacyLevel.PERSONAL,
            )
            payload = provider._build_payload(norm_req)
            self.assertEqual(payload["model"], "openai/gpt-oss-20b")
            self.assertEqual(payload["parallel_tool_calls"], False)
            self.assertEqual(payload["tool_choice"], "auto")
            self.assertEqual(len(payload["tools"]), 16)
            self.assertEqual(
                [t["function"]["name"] for t in payload["tools"]],
                [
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
                ],
            )
        finally:
            if prev_groq_key is None:
                os.environ.pop("GROQ_API_KEY", None)
            else:
                os.environ["GROQ_API_KEY"] = prev_groq_key
            settings.reload_config(dotenv_path=None)

    def test_registry_blocks_duplicates_unapproved_and_non_task_calendar_sources(self):
        reg = build_default_tool_registry()
        with self.assertRaises(ValueError):
            reg.register(
                ToolRegistration(
                    name="list_tasks",
                    domain="tasks",
                    context_source=ContextSource.TASKS,
                    args_model=ListTasksArgs,
                    definition=AIToolDefinition(name="list_tasks", description="Dup"),
                )
            )

        empty_reg = ToolRegistry(populate_defaults=False)
        for bad_name, bad_domain, bad_source in [
            ("delete_task", "tasks", ContextSource.TASKS),
            ("create_calendar_event", "calendar", ContextSource.CALENDAR),
            ("list_finance_entries", "finance", ContextSource.FINANCE_TRANSACTIONS),
            ("get_private_notes", "notes", ContextSource.PRIVATE_NOTES),
            ("get_profile", "personal", ContextSource.PREFERENCES),
        ]:
            with self.assertRaises((ValueError, InvalidAIRequestError)):
                empty_reg.register(
                    ToolRegistration(
                        name=bad_name,
                        domain=bad_domain,  # type: ignore[arg-type]
                        context_source=bad_source,
                        args_model=ListTasksArgs,
                        definition=AIToolDefinition(name=bad_name, description="Blocked"),
                    )
                )

        # Returned definitions are deep copies so mutating one cannot poison registry
        d1 = reg.get_definition("list_tasks")
        d1.parameters_schema["properties"]["injected"] = {"type": "string"}
        d2 = reg.get_definition("list_tasks")
        self.assertNotIn("injected", d2.parameters_schema["properties"])

    def test_registry_independent_permission_gating_and_fail_closed(self):
        self.assertEqual(DEFAULT_TOOL_REGISTRY.list_permitted_definitions(None), [])
        self.assertEqual(
            DEFAULT_TOOL_REGISTRY.list_permitted_definitions(
                UserPrivacyPermissions(
                    allow_tasks_context=True,
                    allow_calendar_context=True,
                    ephemeral_mode=True,
                )
            ),
            [],
        )
        self.assertEqual(
            [
                d.name
                for d in DEFAULT_TOOL_REGISTRY.list_permitted_definitions(
                    UserPrivacyPermissions(
                        allow_personal_context=True,
                        allow_finance_context=True,
                        allow_private_notes=True,
                    )
                )
            ],
            [
                "propose_draft_message",
                "get_finance_summary",
                "propose_create_transaction",
                "propose_create_bill",
                "propose_create_subscription",
            ],
        )
        self.assertEqual(
            DEFAULT_TOOL_REGISTRY.list_permitted_definitions(
                UserPrivacyPermissions(allow_private_notes=True)
            ),
            [],
        )
        self.assertEqual(
            [
                d.name
                for d in DEFAULT_TOOL_REGISTRY.list_permitted_definitions(
                    UserPrivacyPermissions(allow_tasks_context=True)
                )
            ],
            ["list_tasks", "get_task"],
        )
        self.assertEqual(
            [
                d.name
                for d in DEFAULT_TOOL_REGISTRY.list_permitted_definitions(
                    UserPrivacyPermissions(allow_calendar_context=True)
                )
            ],
            ["list_calendar_events", "get_calendar_event"],
        )
        self.assertEqual(
            [
                d.name
                for d in DEFAULT_TOOL_REGISTRY.list_permitted_definitions(
                    UserPrivacyPermissions(
                        allow_tasks_context=True,
                        allow_calendar_context=True,
                    )
                )
            ],
            ["list_tasks", "get_task", "list_calendar_events", "get_calendar_event"],
        )

    def test_strict_schema_validation_rejects_bad_arguments(self):
        # Extra / identity-override keys rejected across all 4 argument schemas
        for model_cls, valid_base in [
            (ListTasksArgs, {}),
            (GetTaskArgs, {"task_id": 1}),
            (ListCalendarEventsArgs, {}),
            (GetCalendarEventArgs, {"event_id": 1}),
        ]:
            for forbidden in (
                {"user_id": 99},
                {"owner_id": 99},
                {"timezone": "Europe/London"},
                {"permissions": {"allow_tasks_context": True}},
                {"allow_tasks_context": True},
                {"unknown_arg": "x"},
            ):
                payload = copy.deepcopy(valid_base)
                payload.update(forbidden)
                with self.assertRaises(ValidationError):
                    model_cls.model_validate(payload)

        # ListTasksArgs validation + blank search_query normalized cleanly to None
        self.assertEqual(ListTasksArgs().limit, 25)
        self.assertEqual(ListTasksArgs(status="PENDING", priority="HIGH").status, "pending")
        self.assertIsNone(ListTasksArgs(search_query="   ").search_query)
        for bad_kwargs in [
            {"status": "archived"},
            {"priority": "critical"},
            {"schedule_bucket": "invalid_bucket"},
            {"limit": 0},
            {"limit": 26},
            {"limit": True},
            {"date_expression": "today", "due_from": "2026-11-13"},
            {"due_from": "2026-11-20", "due_to": "2026-11-10"},
            {"due_from": "not-a-date"},
            {"search_query": "bad\x00query"},
            {"search_query": "x" * 201},
        ]:
            with self.assertRaises(ValidationError):
                ListTasksArgs(**bad_kwargs)

        # GetTaskArgs & GetCalendarEventArgs validation (XOR, strict ints, safe UUID/client_id)
        for model_cls, id_key in [(GetTaskArgs, "task_id"), (GetCalendarEventArgs, "event_id")]:
            self.assertEqual(model_cls(**{id_key: 42}).model_dump()[id_key], 42)
            self.assertEqual(model_cls(client_id="rec-123").client_id, "rec-123")
            self.assertEqual(
                model_cls(client_id="550E8400-E29B-41D4-A716-446655440000").client_id,
                "550E8400-E29B-41D4-A716-446655440000",
            )
            for bad_kwargs in [
                {},
                {id_key: 1, "client_id": "rec-1"},
                {id_key: 0},
                {id_key: -5},
                {id_key: True},
                {"client_id": ""},
                {"client_id": "   "},
                {"client_id": "../secret"},
                {"client_id": "bad id"},
                {"client_id": "550e8400-e29b-41d4-a716-zzzzzzzzzzzz"},
                {"client_id": "bad\nid"},
            ]:
                with self.assertRaises(ValidationError):
                    model_cls(**bad_kwargs)

        # ListCalendarEventsArgs validation
        self.assertEqual(ListCalendarEventsArgs().limit, 25)
        for bad_kwargs in [
            {"date": "14-11-2026"},
            {"date": "2026-11-14", "start_date": "2026-11-01"},
            {"date_expression": "today", "date": "2026-11-14"},
            {"date_expression": "today", "end_date": "2026-11-20"},
            {"start_date": "2026-11-20", "end_date": "2026-11-10"},
            {"limit": 26},
            {"limit": False},
        ]:
            with self.assertRaises(ValidationError):
                ListCalendarEventsArgs(**bad_kwargs)


class TestStage42CTaskTools(_Stage42CTestBase):
    """Read-only list_tasks and get_task execution, filtering, ownership, and truncation."""

    def _seed_tasks(self):
        t1 = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(
                client_id="t-dentist",
                title="Dentist appointment",
                description="Routine checkup with Dr. Bello",
                priority="high",
                category="Medical",
                domain="health",
                due_date="2026-11-14T10:00:00",
                schedule_bucket="today",
                is_completed=False,
                checklist=[
                    ChecklistItemSchema(id="c1", title="Bring insurance card", completed=False),
                    ChecklistItemSchema(id="c2", title="Arrive 10m early", completed=True),
                ],
            ),
        )
        t2 = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(
                client_id="550e8400-e29b-41d4-a716-446655440001",
                title="Pay electric bill",
                description="Quarterly utility payment",
                priority="urgent",
                category="Utilities",
                domain="home",
                due_date="2026-11-13T17:00:00",
                schedule_bucket="upcoming",
                is_completed=True,
            ),
        )
        t3 = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(
                client_id="t-backlog",
                title="Read distributed systems chapter",
                priority="low",
                category="Study",
                domain="learning",
                schedule_bucket="backlog",
                is_completed=False,
            ),
        )
        t_other = task_service.upsert_task(
            self.db,
            self.user_b.id,
            TaskCreate(
                client_id="t-dentist-other",
                title="Dentist appointment for User B",
                description="User B confidential task",
                priority="high",
                category="Medical",
                domain="health",
                due_date="2026-11-14T11:00:00",
                schedule_bucket="today",
                is_completed=False,
            ),
        )
        return t1, t2, t3, t_other

    def test_list_tasks_filters_dates_timezone_and_minimization(self):
        t1, t2, t3, t_other = self._seed_tasks()

        payload = handle_list_tasks(
            self.db,
            self.user_a.id,
            ListTasksArgs(),
            effective_timezone="UTC",
        )
        self.assertEqual(payload["returned_count"], 3)
        self.assertEqual(payload["total_matched"], 3)
        self.assertFalse(payload["truncated"])
        self.assertFalse(payload["output_truncated"])
        self.assertIsNone(payload["truncation_reason"])
        returned_ids = {item["client_id"] for item in payload["items"]}
        self.assertEqual(returned_ids, {t1.client_id, t2.client_id, t3.client_id})
        self.assertNotIn(t_other.client_id, returned_ids)
        for item in payload["items"]:
            self.assertNotIn("user_id", item)

        # Search query + pending status + priority/domain/bucket
        filtered = handle_list_tasks(
            self.db,
            self.user_a.id,
            ListTasksArgs(
                search_query="Dentist",
                status="pending",
                priority="high",
                domain="health",
                schedule_bucket="today",
            ),
            effective_timezone="UTC",
        )
        self.assertEqual([i["client_id"] for i in filtered["items"]], [t1.client_id])
        self.assertEqual(filtered["items"][0]["checklist_count"], 2)
        self.assertNotIn("checklist", filtered["items"][0])

        # Completed filter
        completed = handle_list_tasks(
            self.db,
            self.user_a.id,
            ListTasksArgs(status="completed"),
            effective_timezone="UTC",
        )
        self.assertEqual([i["client_id"] for i in completed["items"]], [t2.client_id])

        # Timezone midnight rollover via persisted user preference in ToolExecutor:
        # 2026-11-13 23:30Z -> UTC=2026-11-13 (t2), Africa/Lagos=2026-11-14 (t1)
        update_user_ai_permissions(self.db, self.user_a.id, {"allow_tasks_context": True})
        update_user_timezone(self.db, self.user_a.id, "Africa/Lagos")
        ref_utc = datetime(2026, 11, 13, 23, 30, 0, tzinfo=timezone.utc)

        executor = ToolExecutor()
        lagos_today = executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(
                id="call-t-tz-1",
                name="list_tasks",
                arguments={"date_expression": "today"},
            ),
            reference_utc=ref_utc,
        ).content
        self.assertEqual([i["client_id"] for i in lagos_today["items"]], [t1.client_id])
        self.assertEqual(lagos_today["timezone"], "Africa/Lagos")

        update_user_timezone(self.db, self.user_a.id, "UTC")
        utc_today = executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(
                id="call-t-tz-2",
                name="list_tasks",
                arguments={"date_expression": "today"},
            ),
            reference_utc=ref_utc,
        ).content
        self.assertEqual([i["client_id"] for i in utc_today["items"]], [t2.client_id])
        self.assertEqual(utc_today["timezone"], "UTC")

        # Explicit due_from / due_to inclusive calendar range
        ranged = handle_list_tasks(
            self.db,
            self.user_a.id,
            ListTasksArgs(due_from="2026-11-13", due_to="2026-11-13"),
            effective_timezone="UTC",
        )
        self.assertEqual([i["client_id"] for i in ranged["items"]], [t2.client_id])

        # Empty match returns clean empty list
        empty = handle_list_tasks(
            self.db,
            self.user_a.id,
            ListTasksArgs(search_query="nonexistent_xyz_task"),
            effective_timezone="UTC",
        )
        self.assertEqual(empty["items"], [])
        self.assertEqual(empty["returned_count"], 0)
        self.assertEqual(empty["total_matched"], 0)
        self.assertFalse(empty["truncated"])

    def test_get_task_by_id_uuid_missing_and_cross_user_isolation(self):
        t1, t2, _, t_other = self._seed_tasks()
        update_user_ai_permissions(self.db, self.user_a.id, {"allow_tasks_context": True})
        executor = ToolExecutor()

        by_id = executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(id="call-gt-1", name="get_task", arguments={"task_id": t1.id}),
        )
        self.assertFalse(by_id.is_error)
        self.assertEqual(by_id.content["task"]["id"], t1.id)
        self.assertEqual(len(by_id.content["task"]["checklist"]), 2)
        self.assertNotIn("user_id", by_id.content["task"])

        by_uuid = executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(id="call-gt-2", name="get_task", arguments={"client_id": t2.client_id}),
        )
        self.assertFalse(by_uuid.is_error)
        self.assertEqual(by_uuid.content["task"]["id"], t2.id)

        # Handler directly raises TaskNotFoundError for missing or cross-user record
        with self.assertRaises(TaskNotFoundError):
            handle_get_task(
                self.db,
                self.user_a.id,
                GetTaskArgs(task_id=t_other.id),
                effective_timezone="UTC",
            )

        # ToolExecutor wraps missing and cross-user lookups into identical non-leaking errors
        missing = executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(id="call-gt-miss", name="get_task", arguments={"task_id": 999999}),
        )
        cross_id = executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(id="call-gt-cross-id", name="get_task", arguments={"task_id": t_other.id}),
        )
        cross_cid = executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(
                id="call-gt-cross-cid",
                name="get_task",
                arguments={"client_id": t_other.client_id},
            ),
        )
        expected_err = {
            "found": False,
            "error_code": "task_not_found",
            "message": "The requested task was not found.",
        }
        for res in (missing, cross_id, cross_cid):
            self.assertTrue(res.is_error)
            self.assertIsNone(res._tool_provenance)
            self.assertEqual(res.content, expected_err)

    def test_list_tasks_max_limit_25_and_8kb_output_truncation(self):
        update_user_ai_permissions(self.db, self.user_a.id, {"allow_tasks_context": True})
        update_user_ai_permissions(self.db, self.user_b.id, {"allow_tasks_context": True})
        executor = ToolExecutor()

        for idx in range(30):
            task_service.upsert_task(
                self.db,
                self.user_a.id,
                TaskCreate(
                    client_id=f"bulk-t-{idx:02d}",
                    title=f"Bounded Task {idx:02d}",
                    priority="medium",
                ),
            )
        capped = executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(id="call-t-cap", name="list_tasks", arguments={"limit": 25}),
        ).content
        self.assertEqual(capped["returned_count"], 25)
        self.assertEqual(capped["total_matched"], 30)
        self.assertEqual(capped["limit_applied"], 25)
        self.assertTrue(capped["truncated"])
        self.assertEqual(capped["truncation_reason"], "list_limit_reached")

        # List output size limit (<= 8192 bytes)
        for idx in range(25):
            task_service.upsert_task(
                self.db,
                self.user_b.id,
                TaskCreate(
                    client_id=f"heavy-t-{idx:02d}",
                    title=f"Heavy Task {idx:02d} " + ("planning " * 10),
                    description=("Detailed project planning step. " * 14).strip(),
                ),
            )
        byte_capped = executor.execute(
            db=self.db,
            user_id=self.user_b.id,
            tool_call=AIToolCall(id="call-t-bytes", name="list_tasks", arguments={"limit": 25}),
        )
        raw_bytes = byte_capped.serialized_content().encode("utf-8")
        self.assertLessEqual(len(raw_bytes), MAX_TOOL_OUTPUT_BYTES)
        self.assertTrue(byte_capped.content["output_truncated"])
        self.assertTrue(byte_capped.content["truncated"])
        self.assertEqual(byte_capped.content["truncation_reason"], "output_size_limit_exceeded")
        self.assertEqual(byte_capped.content["returned_count"], len(byte_capped.content["items"]))
        self.assertGreater(byte_capped.content["returned_count"], 0)
        self.assertLess(byte_capped.content["returned_count"], 25)

        # Single-task detail output also stays bounded (tested against compact max_output_bytes=1536)
        huge_task = task_service.upsert_task(
            self.db,
            self.user_b.id,
            TaskCreate(
                client_id="huge-detail-task",
                title="Oversized task",
                description="Z" * 500,
                checklist=[
                    ChecklistItemSchema(id=f"chk-{i}", title=f"Substep {i} " + ("x" * 100), completed=False)
                    for i in range(60)
                ],
            ),
        )
        compact_executor = ToolExecutor(max_output_bytes=1536)
        detail_res = compact_executor.execute(
            db=self.db,
            user_id=self.user_b.id,
            tool_call=AIToolCall(id="call-t-huge", name="get_task", arguments={"task_id": huge_task.id}),
        )
        self.assertLessEqual(len(detail_res.serialized_content().encode("utf-8")), 1536)
        self.assertTrue(detail_res.content["output_truncated"])
        self.assertEqual(detail_res.content["truncation_reason"], "output_size_limit_exceeded")


class TestStage42CCalendarTools(_Stage42CTestBase):
    """Read-only list_calendar_events and get_calendar_event behavior & timezone handling."""

    def _seed_events(self):
        ev1 = calendar_service.upsert_calendar_event(
            self.db,
            self.user_a.id,
            CalendarEventCreate(
                client_id="ev-utc-day",
                title="Quarterly Planning",
                calendar_title="Quarterly Planning",
                date="2026-11-13",
                start_time="09:00 AM",
                end_time="10:30 AM",
                location="Room B",
                category="work",
                attendees=["Ada", "Linus"],
            ),
        )
        ev2 = calendar_service.upsert_calendar_event(
            self.db,
            self.user_a.id,
            CalendarEventCreate(
                client_id="660e8400-e29b-41d4-a716-446655440002",
                title="Dentist Appointment",
                calendar_title="Dentist",
                date="2026-11-14",
                start_time="02:00 PM",
                end_time="03:00 PM",
                category="health",
                attendees=["Dr. Bello"],
            ),
        )
        ev3 = calendar_service.upsert_calendar_event(
            self.db,
            self.user_a.id,
            CalendarEventCreate(
                client_id="ev-future",
                title="Weekly Sync",
                date="2026-11-20",
                start_time="11:00 AM",
                end_time="11:30 AM",
                category="work",
            ),
        )
        ev_other = calendar_service.upsert_calendar_event(
            self.db,
            self.user_b.id,
            CalendarEventCreate(
                client_id="ev-other",
                title="Private Offsite",
                date="2026-11-14",
                start_time="08:00 AM",
                end_time="09:00 AM",
                category="work",
            ),
        )
        return ev1, ev2, ev3, ev_other

    def test_list_calendar_events_filters_and_timezone_rollover(self):
        ev1, ev2, ev3, ev_other = self._seed_events()

        all_res = handle_list_calendar_events(
            self.db,
            self.user_a.id,
            ListCalendarEventsArgs(),
            effective_timezone="UTC",
        )
        self.assertEqual(all_res["returned_count"], 3)
        self.assertEqual(
            {i["client_id"] for i in all_res["items"]},
            {ev1.client_id, ev2.client_id, ev3.client_id},
        )
        self.assertNotIn(ev_other.client_id, {i["client_id"] for i in all_res["items"]})
        for item in all_res["items"]:
            self.assertNotIn("user_id", item)
            self.assertNotIn("attendee_avatars", item)

        # Search + category + date range
        filtered = handle_list_calendar_events(
            self.db,
            self.user_a.id,
            ListCalendarEventsArgs(
                search_query="Dentist",
                start_date="2026-11-13",
                end_date="2026-11-15",
                category="health",
            ),
            effective_timezone="UTC",
        )
        self.assertEqual([i["client_id"] for i in filtered["items"]], [ev2.client_id])
        self.assertEqual(filtered["items"][0]["attendee_count"], 1)

        # Exact date filter + empty result
        exact_res = handle_list_calendar_events(
            self.db,
            self.user_a.id,
            ListCalendarEventsArgs(date="2026-11-20"),
            effective_timezone="UTC",
        )
        self.assertEqual([i["client_id"] for i in exact_res["items"]], [ev3.client_id])
        empty_res = handle_list_calendar_events(
            self.db,
            self.user_a.id,
            ListCalendarEventsArgs(date="2026-12-25"),
            effective_timezone="UTC",
        )
        self.assertEqual(empty_res["items"], [])
        self.assertEqual(empty_res["returned_count"], 0)
        self.assertEqual(empty_res["total_matched"], 0)

        # Midnight rollover via persisted timezone through ToolExecutor
        update_user_ai_permissions(self.db, self.user_a.id, {"allow_calendar_context": True})
        update_user_timezone(self.db, self.user_a.id, "Africa/Lagos")

        ref_utc = datetime(2026, 11, 13, 23, 30, 0, tzinfo=timezone.utc)
        executor = ToolExecutor()
        lagos_res = executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(
                id="call-cal-tz-1",
                name="list_calendar_events",
                arguments={"date_expression": "today"},
            ),
            reference_utc=ref_utc,
        )
        self.assertFalse(lagos_res.is_error)
        self.assertEqual([i["client_id"] for i in lagos_res.content["items"]], [ev2.client_id])
        self.assertEqual(lagos_res.content["timezone"], "Africa/Lagos")

        update_user_timezone(self.db, self.user_a.id, "UTC")
        utc_res = executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(
                id="call-cal-tz-2",
                name="list_calendar_events",
                arguments={"date_expression": "today"},
            ),
            reference_utc=ref_utc,
        )
        self.assertEqual([i["client_id"] for i in utc_res.content["items"]], [ev1.client_id])
        self.assertEqual(utc_res.content["timezone"], "UTC")

    def test_get_calendar_event_and_cross_user_isolation(self):
        ev1, ev2, _, ev_other = self._seed_events()
        update_user_ai_permissions(self.db, self.user_a.id, {"allow_calendar_context": True})
        executor = ToolExecutor()

        by_id = executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(
                id="call-ge-1",
                name="get_calendar_event",
                arguments={"event_id": ev1.id},
            ),
        )
        self.assertFalse(by_id.is_error)
        self.assertEqual(by_id.content["event"]["attendees"], ["Ada", "Linus"])
        self.assertNotIn("user_id", by_id.content["event"])

        by_uuid = executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(
                id="call-ge-2",
                name="get_calendar_event",
                arguments={"client_id": ev2.client_id},
            ),
        )
        self.assertFalse(by_uuid.is_error)
        self.assertEqual(by_uuid.content["event"]["id"], ev2.id)
        self.assertEqual(by_uuid.content["event"]["calendar_title"], "Dentist")

        with self.assertRaises(CalendarEventNotFoundError):
            handle_get_calendar_event(
                self.db,
                self.user_a.id,
                GetCalendarEventArgs(event_id=ev_other.id),
                effective_timezone="UTC",
            )

        expected_err = {
            "found": False,
            "error_code": "calendar_event_not_found",
            "message": "The requested calendar event was not found.",
        }
        for args in [
            {"event_id": 999999},
            {"event_id": ev_other.id},
            {"client_id": ev_other.client_id},
        ]:
            res = executor.execute(
                db=self.db,
                user_id=self.user_a.id,
                tool_call=AIToolCall(id="call-ge-miss", name="get_calendar_event", arguments=args),
            )
            self.assertTrue(res.is_error)
            self.assertIsNone(res._tool_provenance)
            self.assertEqual(res.content, expected_err)

    def test_calendar_list_limit_and_8kb_output_truncation(self):
        update_user_ai_permissions(self.db, self.user_a.id, {"allow_calendar_context": True})
        update_user_ai_permissions(self.db, self.user_b.id, {"allow_calendar_context": True})
        executor = ToolExecutor()

        for idx in range(30):
            calendar_service.upsert_calendar_event(
                self.db,
                self.user_a.id,
                CalendarEventCreate(
                    client_id=f"bulk-ev-{idx:02d}",
                    title=f"Calendar Slot {idx:02d}",
                    date="2026-11-18",
                    start_time="10:00 AM",
                    end_time="10:30 AM",
                ),
            )
        capped = executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(
                id="call-c-cap",
                name="list_calendar_events",
                arguments={"limit": 25},
            ),
        ).content
        self.assertEqual(capped["returned_count"], 25)
        self.assertEqual(capped["total_matched"], 30)
        self.assertTrue(capped["truncated"])
        self.assertEqual(capped["truncation_reason"], "list_limit_reached")

        for idx in range(25):
            calendar_service.upsert_calendar_event(
                self.db,
                self.user_b.id,
                CalendarEventCreate(
                    client_id=f"heavy-ev-{idx:02d}",
                    title=f"Workshop {idx:02d} " + ("agenda " * 20),
                    description="Detailed session notes " * 15,
                    date="2026-11-18",
                    start_time="01:00 PM",
                    end_time="02:00 PM",
                    location="Building " + ("North " * 30),
                ),
            )
        byte_capped = executor.execute(
            db=self.db,
            user_id=self.user_b.id,
            tool_call=AIToolCall(
                id="call-c-bytes",
                name="list_calendar_events",
                arguments={"limit": 25},
            ),
        )
        self.assertLessEqual(
            len(byte_capped.serialized_content().encode("utf-8")),
            MAX_TOOL_OUTPUT_BYTES,
        )
        self.assertTrue(byte_capped.content["output_truncated"])
        self.assertEqual(byte_capped.content["truncation_reason"], "output_size_limit_exceeded")
        self.assertEqual(byte_capped.content["returned_count"], len(byte_capped.content["items"]))
        self.assertGreater(byte_capped.content["returned_count"], 0)
        self.assertLess(byte_capped.content["returned_count"], 25)


class TestStage42CAuthorizationAndProvenance(_Stage42CTestBase):
    """Consent gating, fail-closed checks, provenance mint/verify, privacy compatibility, and boundaries."""

    def setUp(self):
        super().setUp()
        self.executor = ToolExecutor()
        self.task_a = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(
                client_id="t-exec-1",
                title="Dentist appointment",
                description="Review dental checkup schedule",
                due_date="2026-11-14T10:00:00",
                priority="high",
            ),
        )
        self.event_a = calendar_service.upsert_calendar_event(
            self.db,
            self.user_a.id,
            CalendarEventCreate(
                client_id="ev-exec-1",
                title="Team Retrospective",
                date="2026-11-14",
                start_time="03:00 PM",
                end_time="04:00 PM",
                category="work",
            ),
        )

    def test_independent_permissions_and_fail_closed_enforcement(self):
        # Explicitly disabling all permissions fails closed for both listing & executing
        update_user_ai_permissions(
            self.db,
            self.user_a.id,
            {
                "allow_personal_context": False,
                "allow_finance_context": False,
                "allow_private_notes": False,
                "allow_tasks_context": False,
                "allow_tasks_write": False,
                "allow_calendar_context": False,
                "allow_calendar_write": False,
            },
        )
        self.assertEqual(self.executor.list_available_tools(db=self.db, user_id=self.user_a.id), [])
        for tool_name, args in [
            ("list_tasks", {}),
            ("get_task", {"task_id": self.task_a.id}),
            ("list_calendar_events", {}),
            ("get_calendar_event", {"event_id": self.event_a.id}),
            ("propose_draft_message", {"recipient": "Team", "body": "Hi"}),
            ("get_finance_summary", {}),
        ]:
            with self.assertRaises(PrivacyPolicyBlockedError):
                self.executor.execute(
                    db=self.db,
                    user_id=self.user_a.id,
                    tool_call=AIToolCall(id="call-closed", name=tool_name, arguments=args),
                )

        # Personal / Finance / Private Notes NEVER unlock Tasks or Calendar
        update_user_ai_permissions(
            self.db,
            self.user_a.id,
            {
                "allow_personal_context": True,
                "allow_finance_context": True,
                "allow_private_notes": True,
                "allow_tasks_context": False,
                "allow_tasks_write": False,
                "allow_calendar_context": False,
                "allow_calendar_write": False,
            },
        )
        available_names = {
            d.name for d in self.executor.list_available_tools(db=self.db, user_id=self.user_a.id)
        }
        self.assertNotIn("list_tasks", available_names)
        self.assertNotIn("list_calendar_events", available_names)
        for tool_name in ("list_tasks", "list_calendar_events"):
            with self.assertRaises(PrivacyPolicyBlockedError):
                self.executor.execute(
                    db=self.db,
                    user_id=self.user_a.id,
                    tool_call=AIToolCall(id="call-pf", name=tool_name, arguments={}),
                )

        # Runtime permissions cannot escalate DB False -> True
        with self.assertRaises(PrivacyPolicyBlockedError):
            self.executor.execute(
                db=self.db,
                user_id=self.user_a.id,
                tool_call=AIToolCall(id="call-escalate", name="list_tasks", arguments={}),
                runtime_permissions=UserPrivacyPermissions(allow_tasks_context=True),
            )

        # Tasks enabled only -> Task tools work, Calendar blocked
        update_user_ai_permissions(
            self.db,
            self.user_a.id,
            {
                "allow_tasks_context": True,
                "allow_calendar_context": False,
                "allow_personal_context": False,
                "allow_finance_context": False,
            },
        )
        self.assertEqual(
            [d.name for d in self.executor.list_available_tools(db=self.db, user_id=self.user_a.id)],
            ["list_tasks", "get_task"],
        )
        ok_task = self.executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(id="call-t-ok", name="list_tasks", arguments={}),
        )
        self.assertFalse(ok_task.is_error)
        with self.assertRaises(PrivacyPolicyBlockedError):
            self.executor.execute(
                db=self.db,
                user_id=self.user_a.id,
                tool_call=AIToolCall(id="call-c-no", name="list_calendar_events", arguments={}),
            )

        # Ephemeral mode & narrowing runtime permissions override DB True -> blocked
        self.assertEqual(
            self.executor.list_available_tools(db=self.db, user_id=self.user_a.id, ephemeral_mode=True),
            [],
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            self.executor.execute(
                db=self.db,
                user_id=self.user_a.id,
                tool_call=AIToolCall(id="call-eph", name="list_tasks", arguments={}),
                ephemeral_mode=True,
            )
        with self.assertRaises(PrivacyPolicyBlockedError):
            self.executor.execute(
                db=self.db,
                user_id=self.user_a.id,
                tool_call=AIToolCall(id="call-narrow", name="list_tasks", arguments={}),
                runtime_permissions=UserPrivacyPermissions(allow_tasks_context=False),
            )

        # Calendar enabled only -> Calendar tools work, Tasks blocked
        update_user_ai_permissions(
            self.db,
            self.user_a.id,
            {"allow_tasks_context": False, "allow_calendar_context": True},
        )
        self.assertEqual(
            [d.name for d in self.executor.list_available_tools(db=self.db, user_id=self.user_a.id)],
            ["list_calendar_events", "get_calendar_event"],
        )
        ok_cal = self.executor.execute(
            db=self.db,
            user_id=self.user_a.id,
            tool_call=AIToolCall(
                id="call-c-ok",
                name="get_calendar_event",
                arguments={"event_id": self.event_a.id},
            ),
        )
        self.assertFalse(ok_cal.is_error)
        with self.assertRaises(PrivacyPolicyBlockedError):
            self.executor.execute(
                db=self.db,
                user_id=self.user_a.id,
                tool_call=AIToolCall(id="call-t-no", name="list_tasks", arguments={}),
            )

    def test_executor_blocks_unauthorized_tools_bad_args_and_sanitizes_db_errors(self):
        update_user_ai_permissions(
            self.db,
            self.user_a.id,
            {"allow_tasks_context": True, "allow_calendar_context": True},
        )

        # Unregistered / write / Finance tools rejected before execution
        for bad_tool in ("delete_task", "update_task", "query_finance", "get_private_notes"):
            with self.assertRaises(InvalidAIRequestError):
                self.executor.execute(
                    db=self.db,
                    user_id=self.user_a.id,
                    tool_call=AIToolCall(id="call-bad-tool", name=bad_tool, arguments={}),
                )

        # Client-supplied identity overrides are blocked both by AIToolCall and ToolExecutor
        with self.assertRaises(ValidationError):
            AIToolCall(id="call-bad-uid", name="list_tasks", arguments={"user_id": self.user_b.id})

        with self.assertRaises(InvalidAIRequestError):
            self.executor.execute(
                db=self.db,
                user_id=self.user_a.id,
                tool_call={  # type: ignore[arg-type]
                    "id": "call-raw-uid",
                    "name": "list_tasks",
                    "arguments": {"user_id": self.user_b.id},
                },
            )

        for bad_args in (
            {"timezone": "Europe/London"},
            {"limit": 100},
        ):
            with self.assertRaises(InvalidAIRequestError):
                self.executor.execute(
                    db=self.db,
                    user_id=self.user_a.id,
                    tool_call=AIToolCall(id="call-bad-arg", name="list_tasks", arguments=bad_args),
                )

        # Sanitized DB error never leaks SQL or filesystem path
        with patch.object(
            task_service,
            "query_tasks_bounded",
            side_effect=SQLAlchemyError(
                "sqlite3.OperationalError: SELECT * FROM tasks WHERE secret='/home/cyber_lord/lifeos.db'"
            ),
        ):
            with self.assertRaises(AIError) as ctx:
                self.executor.execute(
                    db=self.db,
                    user_id=self.user_a.id,
                    tool_call=AIToolCall(id="call-db-err", name="list_tasks", arguments={}),
                )
            msg = str(ctx.exception)
            self.assertNotIn("SELECT *", msg)
            self.assertNotIn("lifeos.db", msg)
            self.assertNotIn("/home/", msg)

    def test_provenance_minting_verification_tampering_and_privacy_engine(self):
        update_user_ai_permissions(
            self.db,
            self.user_a.id,
            {"allow_tasks_context": True, "allow_calendar_context": True},
        )
        privacy = PrivacyEngine()

        tool_calls = [
            AIToolCall(id="call-p1", name="list_tasks", arguments={"priority": "high"}),
            AIToolCall(id="call-p2", name="get_task", arguments={"task_id": self.task_a.id}),
            AIToolCall(id="call-p3", name="list_calendar_events", arguments={"date": "2026-11-14"}),
            AIToolCall(id="call-p4", name="get_calendar_event", arguments={"event_id": self.event_a.id}),
        ]
        perms_a = UserPrivacyPermissions(allow_tasks_context=True, allow_calendar_context=True)

        for tc in tool_calls:
            res = self.executor.execute(db=self.db, user_id=self.user_a.id, tool_call=tc)
            self.assertFalse(res.is_error)
            self.assertIsInstance(res._tool_provenance, ToolMessageProvenance)
            msg = res.to_message()
            verified_prov = verify_tool_message_provenance(
                msg,
                expected_user_id=self.user_a.id,
                pending_calls={tc.id: tc},
            )
            self.assertIsNotNone(verified_prov)
            self.assertEqual(verified_prov.source, TRUSTED_DOMAIN_TOOL_SOURCES[tc.name])
            self.assertEqual(verified_prov.user_id, self.user_a.id)

            # Cross-user verification fails
            with self.assertRaises(PrivacyPolicyBlockedError):
                verify_tool_message_provenance(
                    msg,
                    expected_user_id=self.user_b.id,
                    pending_calls={tc.id: tc},
                )

            # Tampered message content fails verification
            tampered_msg = AIMessage(
                role="tool",
                tool_call_id=msg.tool_call_id,
                name=msg.name,
                content=str(msg.content) + " ",
            )
            tampered_msg._tool_provenance = msg._tool_provenance
            with self.assertRaises(PrivacyPolicyBlockedError):
                verify_tool_message_provenance(
                    tampered_msg,
                    expected_user_id=self.user_a.id,
                    pending_calls={tc.id: tc},
                )

            # PrivacyEngine allows the serialized tool message under authorized Task/Calendar perms
            os.environ["AI_ENABLED"] = "true"
            os.environ["AI_DEFAULT_PROVIDER"] = "groq"
            os.environ["AI_DEFAULT_MODEL"] = "openai/gpt-oss-20b"
            os.environ["GROQ_API_KEY"] = "test-key"
            settings.reload_config(dotenv_path=None)
            groq_provider = GroqProvider(app_settings=settings)
            assessment = privacy.evaluate_request(
                provider=groq_provider,
                app_settings=settings,
                messages=[
                    AIMessage(role="user", content="Check my schedule"),
                    AIMessage(role="assistant", content=None, tool_calls=[tc]),
                    msg,
                ],
                permissions=perms_a,
                user_id=self.user_a.id,
            )
            self.assertEqual(assessment.effective_privacy_level, PrivacyLevel.PERSONAL)
            self.assertIn(TRUSTED_DOMAIN_TOOL_SOURCES[tc.name], assessment.sources_evaluated)

        # Unregistered tool rejected by mint_trusted_tool_result
        with self.assertRaises(PrivacyPolicyBlockedError):
            mint_trusted_tool_result(
                user_id=self.user_a.id,
                tool_call_id="c-unreg",
                tool_name="unregistered_tool",
                content={"ok": True},
                source=ContextSource.TASKS,
            )

        # Record containing secret / sensitive finance token inside task text still gets blocked
        secret_task = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(
                client_id="t-secret",
                title="Pay bank routing 123456789 with key gsk_1234567890abcdef",
            ),
        )
        secret_tc = AIToolCall(id="call-sec", name="get_task", arguments={"task_id": secret_task.id})
        secret_res = self.executor.execute(db=self.db, user_id=self.user_a.id, tool_call=secret_tc)
        with self.assertRaises(PrivacyPolicyBlockedError):
            privacy.evaluate_request(
                provider=groq_provider,
                app_settings=settings,
                messages=[
                    AIMessage(role="user", content="Show task"),
                    AIMessage(role="assistant", content=None, tool_calls=[secret_tc]),
                    secret_res.to_message(),
                ],
                permissions=perms_a,
                user_id=self.user_a.id,
            )

        # Untrusted raw tool messages (no Stage 4.2B provenance) receive strict unrelaxed inspection
        untrusted_tc = AIToolCall(id="call-untrusted", name="list_tasks", arguments={})
        untrusted_msg = AIMessage(
            role="tool",
            tool_call_id="call-untrusted",
            name="list_tasks",
            content=json.dumps({"items": [{"title": "Dentist appointment"}]}),
        )
        self.assertIsNone(
            verify_tool_message_provenance(
                untrusted_msg,
                expected_user_id=self.user_a.id,
                pending_calls={"call-untrusted": untrusted_tc},
            )
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            privacy.evaluate_request(
                provider=groq_provider,
                app_settings=settings,
                messages=[
                    AIMessage(role="user", content="List tasks"),
                    AIMessage(role="assistant", content=None, tool_calls=[untrusted_tc]),
                    untrusted_msg,
                ],
                permissions=perms_a,
                user_id=self.user_a.id,
            )

    def test_no_direct_sql_in_tools_and_orchestrator_not_wired_for_stage42d(self):
        tools_dir = backend_dir / "app" / "ai" / "tools"
        forbidden_patterns = (
            "db.query(",
            ".execute(",
            "sqlalchemy.text",
            "FROM tasks",
            "FROM calendar_events",
            "SELECT * FROM",
        )
        for py_file in sorted(tools_dir.glob("*.py")):
            src = py_file.read_text(encoding="utf-8")
            for pat in forbidden_patterns:
                self.assertNotIn(pat, src, f"Forbidden SQL pattern {pat!r} found in {py_file.name}")

        # Stage 4.2C boundary: AIOrchestrator.complete_chat does not auto-attach Stage 4.2C tools
        captured_payloads = []

        async def fake_post(self_client, url, headers=None, json=None, timeout=None):
            captured_payloads.append(json)

            class _Resp:
                status_code = 200
                text = "{}"

                def json(self):
                    return {
                        "model": "openai/gpt-oss-20b",
                        "choices": [
                            {
                                "index": 0,
                                "message": {"role": "assistant", "content": "Hello!"},
                                "finish_reason": "stop",
                            }
                        ],
                        "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15},
                    }

            return _Resp()

        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "groq"
        os.environ["AI_DEFAULT_MODEL"] = "openai/gpt-oss-20b"
        os.environ["GROQ_API_KEY"] = "test-key"
        settings.reload_config(dotenv_path=None)

        orch = AIOrchestrator(app_settings=settings)
        with patch("httpx.AsyncClient.post", new=fake_post):
            asyncio.run(
                orch.complete_chat(
                    user_id=self.user_a.id,
                    messages=[AIMessage(role="user", content="Hi")],
                )
            )
        self.assertEqual(len(captured_payloads), 1)
        self.assertNotIn("tools", captured_payloads[0])


if __name__ == "__main__":
    unittest.main()
