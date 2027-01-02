"""Stage 5.0-M5 comprehensive backend tests for controlled AI Calendar event creation."""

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
from pydantic import ValidationError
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
    ProviderUnavailableError,
)
from app.ai.instructions import build_system_instruction  # noqa: E402
from app.ai.orchestrator import AIOrchestrator  # noqa: E402
from app.ai.privacy import PrivacyEngine  # noqa: E402
from app.ai.providers.base import MockProvider  # noqa: E402
from app.ai.registry import ProviderRegistry  # noqa: E402
from app.ai.tools import (  # noqa: E402
    APPROVED_TOOL_DOMAINS,
    DEFAULT_TOOL_REGISTRY,
    ProposeCreateCalendarEventArgs,
    TOOL_ARGUMENT_SPECS,
    ToolExecutor,
    build_default_tool_registry,
    handle_propose_create_calendar_event,
)
from app.ai.types import (  # noqa: E402
    AIMessage,
    AIPendingAction,
    AIToolCall,
    AIUsage,
    ContextSource,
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
    ACTION_TYPE_CREATE_CALENDAR_EVENT,
    AIActionConfirmation,
    utc_now,
)
from app.models.calendar_event import CalendarEvent  # noqa: E402
from app.models.user import User  # noqa: E402
from app.schemas.ai_calendar import (  # noqa: E402
    PendingCreateCalendarEventInput,
    parse_and_normalize_calendar_clock_time,
)
from app.schemas.calendar_event import CalendarEventCreate  # noqa: E402
from app.services import ai_action_service, calendar_service  # noqa: E402
from app.services.ai_permission_service import (  # noqa: E402
    resolve_effective_privacy_permissions,
    update_user_ai_permissions,
)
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


class _M5TestBase(unittest.TestCase):
    """Isolated SQLite + FastAPI TestClient harness for Stage 5.0-M5."""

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
        from app.core.database import Base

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
        app.dependency_overrides.clear()
        self.db.close()
        from app.core.database import Base

        Base.metadata.drop_all(bind=self.engine)
        for key, prev in self._saved_env.items():
            if prev is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = prev
        settings.reload_config(dotenv_path=None)

    def _create_user_and_headers(self, email: str, full_name: str = "Calendar User") -> tuple[User, dict[str, str]]:
        user = User(
            email=email,
            full_name=full_name,
            hashed_password=hash_password("StrongPass123!"),
            is_active=True,
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        login = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "StrongPass123!"},
        )
        self.assertEqual(login.status_code, 200)
        token = login.json()["access_token"]
        return user, {"Authorization": f"Bearer {token}"}

    def _create_event(
        self,
        user_id: int,
        *,
        client_id: str,
        title: str,
        date: str = "2026-11-16",
        start_time: str = "09:00 AM",
        end_time: str = "10:00 AM",
        category: str = "work",
    ) -> CalendarEvent:
        return calendar_service.upsert_calendar_event(
            self.db,
            user_id,
            CalendarEventCreate(
                client_id=client_id,
                title=title,
                date=date,
                start_time=start_time,
                end_time=end_time,
                category=category,
            ),
        )

    def _make_tool_call_orchestrator(
        self,
        mock_provider: MockProvider,
    ) -> AIOrchestrator:
        registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": mock_provider},
        )
        return AIOrchestrator(app_settings=settings, registry=registry)


class TestStage50M5PermissionsAndSchemas(_M5TestBase):
    """Fail-closed permissions, clock-time normalization, and strict schema rejection."""

    def test_permissions_default_fail_closed_and_independent_calendar_write_gating(self):
        user_a, headers_a = self._create_user_and_headers("cal_a@example.com")
        user_b, headers_b = self._create_user_and_headers("cal_b@example.com")

        # 1. Registry includes propose_create_calendar_event under calendar_write
        self.assertIn("propose_create_calendar_event", DEFAULT_TOOL_REGISTRY.list_names())
        self.assertEqual(
            APPROVED_TOOL_DOMAINS["propose_create_calendar_event"],
            ("calendar_write", ContextSource.CALENDAR_WRITE),
        )
        self.assertIn("propose_create_calendar_event", TOOL_ARGUMENT_SPECS)

        # 2. Default permissions fail closed for finance; explicitly disabling calendar read/write isolates them
        initial = self.client.get("/api/v1/ai/permissions", headers=headers_a)
        self.assertEqual(initial.status_code, 200)
        self.assertFalse(initial.json()["allow_finance_context"])
        self.client.put(
            "/api/v1/ai/permissions",
            headers=headers_a,
            json={
                "allow_calendar_context": False,
                "allow_calendar_write": False,
                "allow_tasks_context": False,
                "allow_tasks_write": False,
                "allow_personal_context": False,
                "allow_finance_context": False,
            },
        )

        # 3. Calendar read context alone does NOT grant calendar write proposal tool
        read_only = self.client.put(
            "/api/v1/ai/permissions",
            headers=headers_a,
            json={"allow_calendar_context": True},
        )
        self.assertEqual(read_only.status_code, 200)
        self.assertTrue(read_only.json()["allow_calendar_context"])
        self.assertFalse(read_only.json()["allow_calendar_write"])

        perms_a = resolve_effective_privacy_permissions(self.db, user_a.id)
        self.assertEqual(
            [d.name for d in DEFAULT_TOOL_REGISTRY.list_permitted_definitions(perms_a)],
            ["list_calendar_events", "get_calendar_event"],
        )

        # 4. Calendar write permission alone exposes ONLY propose_create_calendar_event
        write_only = self.client.put(
            "/api/v1/ai/permissions",
            headers=headers_b,
            json={
                "allow_calendar_write": True,
                "allow_calendar_context": False,
                "allow_tasks_context": False,
                "allow_tasks_write": False,
                "allow_personal_context": False,
                "allow_finance_context": False,
            },
        )
        self.assertEqual(write_only.status_code, 200)
        self.assertTrue(write_only.json()["allow_calendar_write"])
        self.assertFalse(write_only.json()["allow_calendar_context"])

        perms_b = resolve_effective_privacy_permissions(self.db, user_b.id)
        self.assertEqual(
            [d.name for d in DEFAULT_TOOL_REGISTRY.list_permitted_definitions(perms_b)],
            ["propose_create_calendar_event"],
        )

        # 5. Ephemeral mode and runtime restriction narrow allow_calendar_write to False
        ephemeral = resolve_effective_privacy_permissions(
            self.db, user_b.id, ephemeral_mode=True
        )
        self.assertFalse(ephemeral.allow_calendar_write)
        narrowed = resolve_effective_privacy_permissions(
            self.db,
            user_b.id,
            runtime_restrictions=RuntimePrivacyRestrictions(allow_calendar_write=False),
        )
        self.assertFalse(narrowed.allow_calendar_write)

        # 6. Validation rejects non-bool values
        for bad_val in ("true", 1, 0, None, []):
            bad_res = self.client.put(
                "/api/v1/ai/permissions",
                headers=headers_a,
                json={"allow_calendar_write": bad_val},
            )
            self.assertEqual(bad_res.status_code, 422)

    def test_clock_time_normalization_and_schema_bounds(self):
        # 12h & 24h normalization to canonical frontend format ('09:00 AM', '02:30 PM')
        self.assertEqual(
            parse_and_normalize_calendar_clock_time("9:00 am", field_name="start_time"),
            (9 * 60, "09:00 AM"),
        )
        self.assertEqual(
            parse_and_normalize_calendar_clock_time("14:30", field_name="end_time"),
            (14 * 60 + 30, "02:30 PM"),
        )
        self.assertEqual(
            parse_and_normalize_calendar_clock_time("00:00", field_name="start_time"),
            (0, "12:00 AM"),
        )
        self.assertEqual(
            parse_and_normalize_calendar_clock_time("12:00", field_name="end_time"),
            (12 * 60, "12:00 PM"),
        )

        valid_args = ProposeCreateCalendarEventArgs.model_validate(
            {
                "title": "Design Review",
                "date": "2026-11-16",
                "start_time": "9:00 am",
                "end_time": "10:15",
                "category": "Product",
                "description": "Review M5 specs",
                "location": "Room 4B",
                "has_video_call": True,
                "is_deep_work": False,
                "focus_mode_on": True,
            }
        )
        self.assertEqual(valid_args.start_time, "09:00 AM")
        self.assertEqual(valid_args.end_time, "10:15 AM")
        self.assertEqual(valid_args.category, "product")

        # Reject invalid dates, end <= start, control chars, invalid categories, forbidden fields
        bad_cases = [
            {"title": "A", "date": "2026-02-30", "start_time": "09:00 AM", "end_time": "10:00 AM"},
            {"title": "A", "date": "2026-11-16", "start_time": "10:00 AM", "end_time": "10:00 AM"},
            {"title": "A", "date": "2026-11-16", "start_time": "14:00", "end_time": "13:00"},
            {"title": "A\x00B", "date": "2026-11-16", "start_time": "09:00", "end_time": "10:00"},
            {"title": "A", "date": "2026-11-16", "start_time": "25:00", "end_time": "26:00"},
            {"title": "A", "date": "2026-11-16", "start_time": "09:00", "end_time": "10:00", "category": "invalid"},
            {"title": "A", "date": "2026-11-16", "start_time": "09:00", "end_time": "10:00", "attendees": ["alice@example.com"]},
            {"title": "A", "date": "2026-11-16", "start_time": "09:00", "end_time": "10:00", "attendee_avatars": ["https://a.com/x.png"]},
            {"title": "A", "date": "2026-11-16", "start_time": "09:00", "end_time": "10:00", "extra_attendees_count": 3},
            {"title": "A", "date": "2026-11-16", "start_time": "09:00", "end_time": "10:00", "client_id": "forged"},
            {"title": "A", "date": "2026-11-16", "start_time": "09:00", "end_time": "10:00", "duration_minutes": 999},
            {"title": "A", "date": "2026-11-16", "start_time": "09:00", "end_time": "10:00", "is_deep_work": "yes"},
        ]
        for bad in bad_cases:
            with self.subTest(bad=bad):
                with self.assertRaises(ValidationError):
                    ProposeCreateCalendarEventArgs.model_validate(bad)

        # PendingCreateCalendarEventInput rejects forged duration_minutes != end - start
        with self.assertRaises(ValidationError):
            PendingCreateCalendarEventInput.model_validate(
                {
                    "title": "Meeting",
                    "date": "2026-11-16",
                    "start_time": "09:00 AM",
                    "end_time": "10:00 AM",
                    "duration_minutes": 90,
                }
            )


class TestStage50M5HandlerConflictAndPrivacy(_M5TestBase):
    """Overlap conflict detection, ownership scoping, Level 3 privacy, and instructions."""

    def test_overlap_conflict_detection_ownership_and_boundaries(self):
        user_a, _ = self._create_user_and_headers("conf_a@example.com")
        user_b, _ = self._create_user_and_headers("conf_b@example.com")
        update_user_ai_permissions(
            self.db, user_a.id, {"allow_calendar_write": True, "allow_calendar_context": False}
        )

        # Overlapping events for User A on 2026-11-16
        self._create_event(
            user_a.id,
            client_id="ev-overlap-1",
            title="Morning Standup",
            date="2026-11-16",
            start_time="09:00 AM",
            end_time="09:30 AM",
        )
        self._create_event(
            user_a.id,
            client_id="ev-overlap-2",
            title="Architecture Sync",
            date="2026-11-16",
            start_time="09:45 AM",
            end_time="10:30 AM",
        )
        # Boundary-touching events MUST NOT overlap (8-9 AM and 10-11 AM)
        self._create_event(
            user_a.id,
            client_id="ev-before",
            title="Coffee Prep",
            date="2026-11-16",
            start_time="08:00 AM",
            end_time="09:00 AM",
        )
        self._create_event(
            user_a.id,
            client_id="ev-after",
            title="Late Block",
            date="2026-11-16",
            start_time="10:00 AM",
            end_time="11:00 AM",
        )
        # Different date event MUST NOT overlap
        self._create_event(
            user_a.id,
            client_id="ev-other-date",
            title="Tomorrow Sync",
            date="2026-11-17",
            start_time="09:00 AM",
            end_time="10:00 AM",
        )
        # Other user's overlapping event MUST NOT leak into User A's conflicts
        self._create_event(
            user_b.id,
            client_id="ev-user-b",
            title="User B Secret Board Meeting",
            date="2026-11-16",
            start_time="09:15 AM",
            end_time="09:45 AM",
        )

        # Proposal directly fails closed if allow_calendar_write is False
        update_user_ai_permissions(self.db, user_b.id, {"allow_calendar_write": False})
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_create_calendar_event(
                self.db,
                user_b.id,
                ProposeCreateCalendarEventArgs(
                    title="Blocked",
                    date="2026-11-16",
                    start_time="09:00 AM",
                    end_time="10:00 AM",
                ),
            )

        tool_call = AIToolCall(
            id="call_cal_1",
            name="propose_create_calendar_event",
            arguments={
                "title": "Focus Sprint",
                "date": "2026-11-16",
                "start_time": "09:00",
                "end_time": "10:00",
                "category": "deep-work",
                "location": "Home Office",
                "has_video_call": False,
                "is_deep_work": True,
                "focus_mode_on": False,
            },
        )
        executor = ToolExecutor()
        result = executor.execute(
            db=self.db,
            user_id=user_a.id,
            tool_call=tool_call,
            ephemeral_mode=False,
        )
        self.assertFalse(result.is_error)
        proposal = result.content["proposed_calendar_event"]
        self.assertEqual(proposal["duration_minutes"], 60)
        self.assertEqual(
            proposal["conflicting_events"],
            [
                {"title": "Morning Standup", "start_time": "09:00 AM", "end_time": "09:30 AM"},
                {"title": "Architecture Sync", "start_time": "09:45 AM", "end_time": "10:30 AM"},
            ],
        )
        # No CalendarEvent row was persisted before confirmation!
        self.assertEqual(
            self.db.query(CalendarEvent).filter(CalendarEvent.user_id == user_a.id, CalendarEvent.title == "Focus Sprint").count(),
            0,
        )
        # Privacy check for Round 2 passes with allow_calendar_write=True and allow_calendar_context=False!
        perms_a = resolve_effective_privacy_permissions(self.db, user_a.id)
        decision = PrivacyEngine().evaluate_request(
            provider=MockProvider(supports_tool_calling=True),
            app_settings=settings,
            user_id=user_a.id,
            messages=[
                AIMessage(role="user", content="Schedule Focus Sprint tomorrow 9 to 10 AM"),
                AIMessage(role="assistant", content=None, tool_calls=[tool_call]),
                result.to_message(),
            ],
            permissions=perms_a,
        )
        self.assertEqual(decision.effective_privacy_level, PrivacyLevel.PERSONAL)
        self.assertIn(ContextSource.CALENDAR_WRITE, decision.sources_evaluated)

    def test_level3_privacy_still_blocks_sensitive_payloads_and_instructions_reflect_permission(self):
        user, _ = self._create_user_and_headers("priv_cal@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_calendar_write": True})
        perms = resolve_effective_privacy_permissions(self.db, user.id)

        # Level 3 financial / email / phone / secret in tool output remains blocked
        sensitive_call = AIToolCall(
            id="call_cal_sens",
            name="propose_create_calendar_event",
            arguments={
                "title": "Transfer to IBAN DE89370400440532013000",
                "date": "2026-11-16",
                "start_time": "11:00",
                "end_time": "12:00",
            },
        )
        executor = ToolExecutor()
        sensitive_result = executor.execute(
            db=self.db,
            user_id=user.id,
            tool_call=sensitive_call,
            ephemeral_mode=False,
        )
        with self.assertRaises(PrivacyPolicyBlockedError) as blocked_ctx:
            PrivacyEngine().evaluate_request(
                provider=MockProvider(supports_tool_calling=True),
                app_settings=settings,
                user_id=user.id,
                messages=[
                    AIMessage(role="user", content="Schedule transfer meeting"),
                    AIMessage(role="assistant", content=None, tool_calls=[sensitive_call]),
                    sensitive_result.to_message(),
                ],
                permissions=perms,
            )
        self.assertIn("sensitive or financial", str(blocked_ctx.exception).lower())

        # Instructions accurately document Calendar creation enabled vs disabled
        disabled_instr = build_system_instruction(available_tool_names=["list_calendar_events"])
        self.assertIn("Calendar creation permission (`allow_calendar_write`) is NOT enabled", disabled_instr)
        enabled_instr = build_system_instruction(
            available_tool_names=["propose_create_calendar_event"],
            user_timezone="Europe/Berlin",
            local_now_iso="2026-11-15T14:00:00+01:00",
        )
        self.assertIn("propose_create_calendar_event", enabled_instr)
        self.assertIn("Europe/Berlin", enabled_instr)


class TestStage50M5OrchestratorAndEndpoints(_M5TestBase):
    """End-to-end chat proposal, single-proposal guard, rollback, confirm, cancel, and concurrency."""

    def test_orchestrator_proposal_duplicate_guard_and_failure_rollback(self):
        user, headers = self._create_user_and_headers("orch_cal@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_calendar_write": True})
        update_user_timezone(self.db, user.id, "America/New_York")

        # MockProvider proposes twice sequentially, then returns text. Second proposal must be blocked.
        calls = {"n": 0}

        def scripted(req):
            calls["n"] += 1
            if calls["n"] == 1:
                return NormalizedAIResponse(
                    request_id="req-1",
                    provider="mock",
                    model="openai/gpt-oss-20b",
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="call_cal_first",
                            name="propose_create_calendar_event",
                            arguments={
                                "title": "Weekly Roadmap Review",
                                "date": "2026-11-18",
                                "start_time": "10:00",
                                "end_time": "11:00",
                                "category": "product",
                                "location": "Zoom Link",
                                "has_video_call": True,
                                "is_deep_work": False,
                                "focus_mode_on": True,
                            },
                        )
                    ],
                    privacy_level=PrivacyLevel.GENERAL,
                    usage=AIUsage(prompt_tokens=10, completion_tokens=10, total_tokens=20),
                )
            if calls["n"] == 2:
                return NormalizedAIResponse(
                    request_id="req-2",
                    provider="mock",
                    model="openai/gpt-oss-20b",
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="call_cal_dup",
                            name="propose_create_calendar_event",
                            arguments={
                                "title": "Duplicate Event Should Be Blocked",
                                "date": "2026-11-18",
                                "start_time": "13:00",
                                "end_time": "14:00",
                            },
                        )
                    ],
                    privacy_level=PrivacyLevel.GENERAL,
                    usage=AIUsage(prompt_tokens=10, completion_tokens=10, total_tokens=20),
                )
            return NormalizedAIResponse(
                request_id="req-3",
                provider="mock",
                model="openai/gpt-oss-20b",
                content="I prepared the pending proposal for Weekly Roadmap Review. Confirm when ready.",
                finish_reason="stop",
                privacy_level=PrivacyLevel.GENERAL,
                usage=AIUsage(prompt_tokens=10, completion_tokens=10, total_tokens=20),
            )

        provider = MockProvider(
            scripted_outcomes=[scripted, scripted, scripted],
            supports_tool_calling=True,
            supports_parallel_tool_calling=False,
        )
        orchestrator = self._make_tool_call_orchestrator(provider)
        app.dependency_overrides[get_ai_orchestrator] = lambda: orchestrator

        res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={"message": "Schedule Weekly Roadmap Review on Nov 18 from 10 to 11 AM"},
        )
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertIsNotNone(body["pending_action"])
        action_id = body["pending_action"]["action_id"]
        self.assertEqual(body["pending_action"]["action_type"], "create_calendar_event")
        self.assertEqual(body["pending_action"]["proposed_calendar_event"]["start_time"], "10:00 AM")
        self.assertEqual(body["pending_action"]["proposed_calendar_event"]["end_time"], "11:00 AM")
        self.assertEqual(body["pending_action"]["proposed_calendar_event"]["duration_minutes"], 60)

        # Multi-proposal architecture (up to 3/turn) persists both pending confirmations with 0 calendar events before confirm
        self.assertEqual(self.db.query(AIActionConfirmation).filter(AIActionConfirmation.user_id == user.id).count(), 2)
        self.assertEqual(self.db.query(CalendarEvent).filter(CalendarEvent.user_id == user.id).count(), 0)
        self.assertEqual(len(body.get("pending_actions") or []), 2)

        # Now confirm via HTTP endpoint -> CalendarEvent created with calai-{action_id}
        confirm_res = self.client.post(f"/api/v1/ai/actions/{action_id}/confirm", headers=headers)
        self.assertEqual(confirm_res.status_code, 200, confirm_res.text)
        c_body = confirm_res.json()
        self.assertEqual(c_body["status"], "executed")
        self.assertEqual(c_body["action_type"], "create_calendar_event")
        self.assertIsNone(c_body["task"])
        ev = c_body["calendar_event"]
        self.assertEqual(ev["client_id"], f"calai-{action_id}")
        self.assertEqual(ev["title"], "Weekly Roadmap Review")
        self.assertEqual(ev["date"], "2026-11-18")
        self.assertEqual(ev["start_time"], "10:00 AM")
        self.assertEqual(ev["end_time"], "11:00 AM")
        self.assertEqual(ev["duration_minutes"], 60)
        self.assertEqual(ev["attendees"], [])
        self.assertEqual(self.db.query(CalendarEvent).filter(CalendarEvent.user_id == user.id).count(), 1)

        # Replay confirm returns 409 conflict
        replay_res = self.client.post(f"/api/v1/ai/actions/{action_id}/confirm", headers=headers)
        self.assertEqual(replay_res.status_code, 409)

        # Failure rollback: if round 2 provider throws, staged confirmation is rolled back cleanly
        fail_provider = MockProvider(
            scripted_outcomes=[
                lambda _r: NormalizedAIResponse(
                    request_id="req-f1",
                    provider="mock",
                    model="openai/gpt-oss-20b",
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="call_cal_fail",
                            name="propose_create_calendar_event",
                            arguments={
                                "title": "Should Rollback",
                                "date": "2026-11-19",
                                "start_time": "09:00",
                                "end_time": "10:00",
                            },
                        )
                    ],
                    privacy_level=PrivacyLevel.GENERAL,
                ),
                ProviderUnavailableError("Provider network failure", provider="mock"),
            ],
            supports_tool_calling=True,
        )
        app.dependency_overrides[get_ai_orchestrator] = lambda: self._make_tool_call_orchestrator(fail_provider)
        fail_res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={"message": "Schedule Should Rollback tomorrow 9 AM"},
        )
        self.assertGreaterEqual(fail_res.status_code, 500)
        self.assertEqual(
            self.db.query(AIActionConfirmation).filter(AIActionConfirmation.user_id == user.id).count(),
            2,  # Only the earlier 2 rows remain; failed round 3 rolled back cleanly
        )

    def test_security_tampering_permission_revocation_cross_user_expiry_and_cancel(self):
        user_a, headers_a = self._create_user_and_headers("sec_a@example.com")
        user_b, headers_b = self._create_user_and_headers("sec_b@example.com")
        update_user_ai_permissions(self.db, user_a.id, {"allow_calendar_write": True})
        update_user_ai_permissions(self.db, user_b.id, {"allow_calendar_write": True})

        payload = ai_action_service.normalize_create_calendar_event_payload(
            {
                "title": "Quarterly Planning",
                "date": "2026-11-20",
                "start_time": "02:00 PM",
                "end_time": "03:00 PM",
                "duration_minutes": 60,
                "category": "work",
            }
        )

        # 1. Cross-user confirm & cancel return 404 and leave confirmation untouched
        conf_a = ai_action_service.create_pending_calendar_event_confirmation(self.db, user_a.id, payload)
        self.assertEqual(
            self.client.post(f"/api/v1/ai/actions/{conf_a.action_id}/confirm", headers=headers_b).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(f"/api/v1/ai/actions/{conf_a.action_id}/cancel", headers=headers_b).status_code,
            404,
        )
        self.db.refresh(conf_a)
        self.assertEqual(conf_a.status, ACTION_STATUS_PENDING)

        # 2. Revoking allow_calendar_write before confirm blocks with 403 and leaves 0 events
        update_user_ai_permissions(self.db, user_a.id, {"allow_calendar_write": False})
        revoked = self.client.post(f"/api/v1/ai/actions/{conf_a.action_id}/confirm", headers=headers_a)
        self.assertEqual(revoked.status_code, 403)
        self.assertEqual(self.db.query(CalendarEvent).count(), 0)

        # 3. Payload tampering breaks SHA-256 integrity verification (409)
        update_user_ai_permissions(self.db, user_a.id, {"allow_calendar_write": True})
        tampered_data = json.loads(conf_a.payload_json)
        tampered_data["title"] = "Tampered Evil Meeting"
        conf_a.payload_json = json.dumps(tampered_data)
        self.db.commit()
        tamper_res = self.client.post(f"/api/v1/ai/actions/{conf_a.action_id}/confirm", headers=headers_a)
        self.assertEqual(tamper_res.status_code, 409)
        self.assertEqual(self.db.query(CalendarEvent).count(), 0)

        # 4. Expired confirmation returns 410 and marks expired
        conf_exp = ai_action_service.create_pending_calendar_event_confirmation(self.db, user_a.id, payload)
        conf_exp.expires_at = utc_now() - timedelta(minutes=5)
        self.db.commit()
        exp_res = self.client.post(f"/api/v1/ai/actions/{conf_exp.action_id}/confirm", headers=headers_a)
        self.assertEqual(exp_res.status_code, 410)
        self.db.refresh(conf_exp)
        self.assertEqual(conf_exp.status, ACTION_STATUS_EXPIRED)

        # 5. Cancel marks cancelled cleanly and subsequent confirm returns 409
        conf_cancel = ai_action_service.create_pending_calendar_event_confirmation(self.db, user_a.id, payload)
        cancel_res = self.client.post(f"/api/v1/ai/actions/{conf_cancel.action_id}/cancel", headers=headers_a)
        self.assertEqual(cancel_res.status_code, 200)
        self.assertEqual(cancel_res.json()["status"], ACTION_STATUS_CANCELLED)
        self.assertEqual(cancel_res.json()["action_type"], ACTION_TYPE_CREATE_CALENDAR_EVENT)
        after_cancel = self.client.post(f"/api/v1/ai/actions/{conf_cancel.action_id}/confirm", headers=headers_a)
        self.assertEqual(after_cancel.status_code, 409)
        self.assertEqual(self.db.query(CalendarEvent).count(), 0)

    def test_concurrent_confirm_calendar_event_allows_strictly_one_execution(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "concurrent_m5.db"
            engine = create_engine(
                f"sqlite:///{db_path}",
                connect_args={"check_same_thread": False, "timeout": 30},
            )

            @event.listens_for(engine, "connect")
            def _on_connect(dbapi_conn, _rec):
                cursor = dbapi_conn.cursor()
                cursor.execute("PRAGMA busy_timeout = 30000")
                cursor.close()

            from app.core.database import Base

            Base.metadata.create_all(bind=engine)
            SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

            with SessionLocal() as db:
                user = User(
                    email="race_cal@example.com",
                    full_name="Race User",
                    hashed_password=hash_password("StrongPass123!"),
                    is_active=True,
                )
                db.add(user)
                db.commit()
                db.refresh(user)
                user_id = user.id
                update_user_ai_permissions(db, user_id, {"allow_calendar_write": True})
                payload = ai_action_service.normalize_create_calendar_event_payload(
                    {
                        "title": "Single Instance Event",
                        "date": "2026-11-21",
                        "start_time": "11:00 AM",
                        "end_time": "12:00 PM",
                        "duration_minutes": 60,
                        "category": "work",
                    }
                )
                conf = ai_action_service.create_pending_calendar_event_confirmation(db, user_id, payload)
                action_id = conf.action_id

            barrier = threading.Barrier(2)

            def worker():
                barrier.wait(timeout=5)
                with SessionLocal() as thread_db:
                    try:
                        res = ai_action_service.confirm_pending_action(
                            thread_db, user_id, action_id
                        )
                        return ("ok", res.calendar_event.client_id)
                    except AIActionConflictError:
                        return ("conflict", None)

            with ThreadPoolExecutor(max_workers=2) as pool:
                outcomes = list(pool.map(lambda _i: worker(), range(2)))

            ok_count = sum(1 for k, _ in outcomes if k == "ok")
            conflict_count = sum(1 for k, _ in outcomes if k == "conflict")
            self.assertEqual(ok_count, 1, outcomes)
            self.assertEqual(conflict_count, 1, outcomes)

            with SessionLocal() as db:
                self.assertEqual(
                    db.query(CalendarEvent).filter(CalendarEvent.user_id == user_id).count(),
                    1,
                )
            engine.dispose()


class TestStage50M5AlembicMigration(unittest.TestCase):
    """Verify c4f92a7b1e03 upgrade & non-destructive downgrade on isolated SQLite databases."""

    def _create_isolated_alembic_config(self, tmpdir: str) -> tuple[Config, Path]:
        backend_path = Path(BACKEND_DIR)
        db_path = Path(tmpdir) / "migration_m5.db"
        cfg = Config(str(backend_path / "alembic.ini"))
        cfg.set_main_option("script_location", str(backend_path / "alembic"))
        cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path}")
        return cfg, db_path

    def _seed_user_and_task_confirmations(self, db_path: Path) -> None:
        with sqlite3.connect(db_path) as conn:
            conn.execute(
                """
                INSERT INTO users (id, email, full_name, hashed_password, is_active, is_verified, created_at, updated_at)
                VALUES (1, 'mig_m5@example.com', 'Mig User', 'hash', 1, 0, '2026-11-15 00:00:00', '2026-11-15 00:00:00')
                """
            )
            conn.execute(
                """
                INSERT INTO user_ai_permissions (
                    user_id, allow_tasks_context, allow_calendar_context, allow_finance_context,
                    allow_private_notes, allow_personal_context, allow_tasks_write,
                    created_at, updated_at
                )
                VALUES (1, 1, 0, 0, 0, 0, 1, '2026-11-15 00:00:00', '2026-11-15 00:00:00')
                """
            )
            conn.execute(
                """
                INSERT INTO ai_action_confirmations (
                    action_id, user_id, action_type, status, payload_json, payload_hash,
                    created_at, expires_at, confirmed_at, executed_entity_client_id
                )
                VALUES ('keep-task', 1, 'create_task', 'pending', '{"title":"Keep"}', 'h1',
                        '2026-11-15 00:00:00', '2026-11-15 01:00:00', NULL, NULL)
                """
            )
            conn.commit()

    def test_upgrade_and_safe_downgrade_with_zero_calendar_rows(self):
        with tempfile.TemporaryDirectory() as tmpdir, patch("logging.config.fileConfig"):
            cfg, db_path = self._create_isolated_alembic_config(tmpdir)
            command.upgrade(cfg, "834bfae02191")
            self._seed_user_and_task_confirmations(db_path)

            command.upgrade(cfg, "c4f92a7b1e03")
            with sqlite3.connect(db_path) as conn:
                ver = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
                self.assertEqual(ver, "c4f92a7b1e03")
                cols = {r[1]: r for r in conn.execute("PRAGMA table_info(user_ai_permissions)").fetchall()}
                self.assertIn("allow_calendar_write", cols)
                cal_val = conn.execute("SELECT allow_calendar_write FROM user_ai_permissions WHERE user_id = 1").fetchone()[0]
                self.assertEqual(cal_val, 0)
                ddl = conn.execute(
                    "SELECT sql FROM sqlite_master WHERE type='table' AND name='ai_action_confirmations'"
                ).fetchone()[0]
                self.assertIn("create_calendar_event", ddl)

            # Downgrade cleanly succeeds when zero create_calendar_event rows exist
            command.downgrade(cfg, "834bfae02191")
            with sqlite3.connect(db_path) as conn:
                ver = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
                self.assertEqual(ver, "834bfae02191")
                cols = {r[1] for r in conn.execute("PRAGMA table_info(user_ai_permissions)").fetchall()}
                self.assertNotIn("allow_calendar_write", cols)
                task_rows = conn.execute("SELECT action_id FROM ai_action_confirmations").fetchall()
                self.assertEqual(task_rows, [("keep-task",)])

    def test_downgrade_refuses_safely_when_calendar_confirmation_rows_exist(self):
        with tempfile.TemporaryDirectory() as tmpdir, patch("logging.config.fileConfig"):
            cfg, db_path = self._create_isolated_alembic_config(tmpdir)
            command.upgrade(cfg, "c4f92a7b1e03")
            self._seed_user_and_task_confirmations(db_path)
            with sqlite3.connect(db_path) as conn:
                conn.execute(
                    """
                    INSERT INTO ai_action_confirmations (
                        action_id, user_id, action_type, status, payload_json, payload_hash,
                        created_at, expires_at, confirmed_at, executed_entity_client_id
                    )
                    VALUES ('cal-row-1', 1, 'create_calendar_event', 'pending', '{"title":"Event"}', 'h2',
                            '2026-11-15 00:00:00', '2026-11-15 01:00:00', NULL, NULL)
                    """
                )
                conn.commit()

            with self.assertRaises(RuntimeError) as ctx:
                command.downgrade(cfg, "834bfae02191")
            self.assertIn("create_calendar_event", str(ctx.exception))
            with sqlite3.connect(db_path) as conn:
                ver = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
                self.assertEqual(ver, "c4f92a7b1e03")
                cal_count = conn.execute(
                    "SELECT COUNT(*) FROM ai_action_confirmations WHERE action_id = 'cal-row-1'"
                ).fetchone()[0]
                self.assertEqual(cal_count, 1)


if __name__ == "__main__":
    unittest.main()
