"""Stage 5.0-M6 comprehensive backend tests for controlled AI Calendar event updates."""

from datetime import datetime, timedelta
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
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
    InvalidAIRequestError,
    PrivacyPolicyBlockedError,
)
from app.ai.instructions import build_system_instruction  # noqa: E402
from app.ai.orchestrator import AIOrchestrator  # noqa: E402
from app.ai.providers.base import MockProvider  # noqa: E402
from app.ai.registry import ProviderRegistry  # noqa: E402
from app.ai.tools import (  # noqa: E402
    APPROVED_TOOL_DOMAINS,
    TOOL_ARGUMENT_SPECS,
    ToolExecutor,
    build_default_tool_registry,
    handle_propose_update_calendar_event,
)
from app.ai.tools.handlers import CalendarEventIdentifierMismatchError  # noqa: E402
from app.ai.tools.schemas import ProposeUpdateCalendarEventArgs  # noqa: E402
from app.ai.types import (  # noqa: E402
    AIMessage,
    AIPendingAction,
    AIToolCall,
    AIUsage,
    ContextSource,
    NormalizedAIResponse,
    PrivacyLevel,
    UserPrivacyPermissions,
)
from app.api.deps import get_db  # noqa: E402
from app.api.v1.endpoints.ai import get_ai_orchestrator  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.ai_action_confirmation import (  # noqa: E402
    ACTION_STATUS_CANCELLED,
    ACTION_STATUS_EXECUTED,
    ACTION_STATUS_PENDING,
    ACTION_TYPE_UPDATE_CALENDAR_EVENT,
    AIActionConfirmation,
    utc_now,
)
from app.models.calendar_event import CalendarEvent  # noqa: E402
from app.models.user import User  # noqa: E402
from app.schemas.ai_calendar import (  # noqa: E402
    CalendarEventSnapshotState,
    PendingUpdateCalendarEventInput,
)
from app.schemas.calendar_event import CalendarEventCreate  # noqa: E402
from app.services import ai_action_service, calendar_service  # noqa: E402
from app.services.ai_permission_service import update_user_ai_permissions  # noqa: E402
from app.services.exceptions import CalendarEventNotFoundError  # noqa: E402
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


class _M6TestBase(unittest.TestCase):
    """Isolated SQLite + FastAPI TestClient harness for Stage 5.0-M6."""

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

    def _create_user_and_headers(
        self,
        email: str,
        full_name: str = "Calendar Update User",
    ) -> tuple[User, dict[str, str]]:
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

    def _create_rich_event(
        self,
        user_id: int,
        *,
        client_id: str,
        title: str = "Weekly Product Sync",
        date: str = "2026-11-18",
        start_time: str = "09:00 AM",
        end_time: str = "10:00 AM",
        category: str = "work",
        description: str | None = "Review roadmap milestones",
        location: str | None = "Conference Room B",
        has_video_call: bool = True,
        video_provider: str | None = "Google Meet",
        is_deep_work: bool = False,
        focus_mode_on: bool = False,
        attendees: list[str] | None = None,
        attendee_avatars: list[str] | None = None,
        extra_attendees_count: int | None = None,
        is_tennis_habit: bool = False,
    ) -> CalendarEvent:
        return calendar_service.upsert_calendar_event(
            self.db,
            user_id,
            CalendarEventCreate(
                client_id=client_id,
                title=title,
                calendar_title=title,
                description=description,
                date=date,
                start_time=start_time,
                end_time=end_time,
                display_start_time=start_time.rsplit(" ", 1)[0],
                display_end_time=end_time,
                duration_minutes=60,
                category=category,
                tag_label="Work",
                location=location,
                room_label=location if category == "product" else None,
                footer_left_label=location,
                footer_right_label="Focus Mode On" if focus_mode_on else None,
                has_video_call=has_video_call,
                video_provider=video_provider,
                attendees=attendees if attendees is not None else [],
                attendee_avatars=attendee_avatars if attendee_avatars is not None else [],
                extra_attendees_count=extra_attendees_count,
                is_deep_work=is_deep_work,
                focus_mode_on=focus_mode_on,
                is_tennis_habit=is_tennis_habit,
            ),
        )


    def _make_tool_call_orchestrator(self, provider: MockProvider) -> AIOrchestrator:
        registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": provider},
        )
        return AIOrchestrator(app_settings=settings, registry=registry)


class TestStage50M6CalendarUpdateEndToEndAndSecurity(_M6TestBase):
    """Verify full backend M6 tool/orchestrator/endpoint/service workflow & protections."""

    def test_1_valid_title_update_via_chat_and_confirm(self):
        user, headers = self._create_user_and_headers("m6_title@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        update_user_timezone(self.db, user.id, "UTC")
        ev = self._create_rich_event(
            user.id,
            client_id="cal-title-1",
            title="Initial Planning",
        )

        calls = {"n": 0}

        def scripted(req):
            calls["n"] += 1
            if calls["n"] == 1:
                return NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="call-upd-title-1",
                            name="propose_update_calendar_event",
                            arguments={
                                "event_id": ev.id,
                                "client_id": ev.client_id,
                                "title": "Q4 Roadmap Alignment",
                            },
                        )
                    ],
                    privacy_level=PrivacyLevel.GENERAL,
                    usage=AIUsage(prompt_tokens=20, completion_tokens=15, total_tokens=35),
                )
            return NormalizedAIResponse(
                request_id=req.request_id,
                provider="mock",
                model=req.model,
                content=(
                    "I prepared a proposal to rename 'Initial Planning' to "
                    "'Q4 Roadmap Alignment'. Please confirm to apply it."
                ),
                finish_reason="stop",
                tool_calls=[],
                privacy_level=PrivacyLevel.GENERAL,
                usage=AIUsage(prompt_tokens=30, completion_tokens=18, total_tokens=48),
            )

        provider = MockProvider(
            scripted_outcomes=[scripted, scripted],
            supports_tool_calling=True,
            supports_parallel_tool_calling=False,
        )
        orchestrator = self._make_tool_call_orchestrator(provider)
        app.dependency_overrides[get_ai_orchestrator] = lambda: orchestrator

        chat_res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={
                "message": "Rename Initial Planning to Q4 Roadmap Alignment",
            },
        )
        self.assertEqual(chat_res.status_code, 200, chat_res.text)
        body = chat_res.json()
        pending = body["pending_action"]
        self.assertIsNotNone(pending)
        self.assertEqual(pending["action_type"], "update_calendar_event")
        upd = pending["proposed_calendar_event_update"]
        self.assertEqual(upd["event_id"], ev.id)
        self.assertEqual(upd["client_id"], ev.client_id)
        self.assertEqual(upd["changed_fields"], ["title"])
        self.assertEqual(upd["before"]["title"], "Initial Planning")
        self.assertEqual(upd["after"]["title"], "Q4 Roadmap Alignment")

        # Proposal alone did NOT mutate the DB row
        self.db.expire_all()
        before_confirm = calendar_service.get_calendar_event_by_id(self.db, user.id, ev.id)
        self.assertEqual(before_confirm.title, "Initial Planning")

        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{pending['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_res.status_code, 200, confirm_res.text)
        confirm_data = confirm_res.json()
        self.assertEqual(confirm_data["action_type"], "update_calendar_event")
        self.assertEqual(confirm_data["status"], "executed")
        self.assertEqual(confirm_data["calendar_event"]["title"], "Q4 Roadmap Alignment")
        self.assertEqual(confirm_data["calendar_event"]["calendar_title"], "Q4 Roadmap Alignment")

    def test_2_valid_time_reschedule_and_duration_recalculation(self):
        user, headers = self._create_user_and_headers("m6_time@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(
            user.id,
            client_id="cal-time-1",
            start_time="09:00 AM",
            end_time="10:00 AM",
        )

        tool_out = handle_propose_update_calendar_event(
            self.db,
            user.id,
            ProposeUpdateCalendarEventArgs(
                event_id=ev.id,
                start_time="13:30",
                end_time="15:45",
            ),
        )
        upd = tool_out["proposed_calendar_event_update"]
        self.assertEqual(upd["changed_fields"], ["start_time", "end_time"])
        self.assertEqual(upd["before"]["duration_minutes"], 60)
        self.assertEqual(upd["after"]["start_time"], "01:30 PM")
        self.assertEqual(upd["after"]["end_time"], "03:45 PM")
        self.assertEqual(upd["after"]["duration_minutes"], 135)

        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{tool_out['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_res.status_code, 200, confirm_res.text)
        event_data = confirm_res.json()["calendar_event"]
        self.assertEqual(event_data["start_time"], "01:30 PM")
        self.assertEqual(event_data["end_time"], "03:45 PM")
        self.assertEqual(event_data["display_start_time"], "01:30")
        self.assertEqual(event_data["display_end_time"], "03:45 PM")
        self.assertEqual(event_data["duration_minutes"], 135)

    def test_3_valid_date_move(self):
        user, headers = self._create_user_and_headers("m6_date@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(user.id, client_id="cal-date-1", date="2026-11-18")
        tool_out = handle_propose_update_calendar_event(
            self.db,
            user.id,
            ProposeUpdateCalendarEventArgs(client_id=ev.client_id, date="2026-11-25"),
        )
        self.assertEqual(tool_out["proposed_calendar_event_update"]["changed_fields"], ["date"])
        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{tool_out['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_res.status_code, 200)
        self.assertEqual(confirm_res.json()["calendar_event"]["date"], "2026-11-25")

    def test_4_5_6_combined_update_derived_fields_and_preserved_custom_fields(self):
        user, headers = self._create_user_and_headers("m6_combined@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(
            user.id,
            client_id="cal-combined-1",
            title="Design Sync",
            date="2026-11-18",
            start_time="09:00 AM",
            end_time="10:00 AM",
            category="work",
            location="Old Room",
            has_video_call=True,
            video_provider="Google Meet",
            attendees=["Alice", "Bob"],
            attendee_avatars=["a.png", "b.png"],
            extra_attendees_count=3,
            is_tennis_habit=True,
        )

        tool_out = handle_propose_update_calendar_event(
            self.db,
            user.id,
            ProposeUpdateCalendarEventArgs(
                event_id=ev.id,
                date="2026-11-20",
                start_time="10:00",
                end_time="11:15",
                location="Studio B",
                category="product",
                is_deep_work=True,
                focus_mode_on=True,
            ),
        )
        upd = tool_out["proposed_calendar_event_update"]
        self.assertEqual(
            upd["changed_fields"],
            ["date", "start_time", "end_time", "category", "location", "is_deep_work", "focus_mode_on"],
        )
        self.assertEqual(upd["after"]["duration_minutes"], 75)

        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{tool_out['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_res.status_code, 200, confirm_res.text)
        self.db.expire_all()
        updated = calendar_service.get_calendar_event_by_id(self.db, user.id, ev.id)
        # Updated scalar & derived fields
        self.assertEqual(updated.date, "2026-11-20")
        self.assertEqual(updated.start_time, "10:00 AM")
        self.assertEqual(updated.end_time, "11:15 AM")
        self.assertEqual(updated.display_start_time, "10:00")
        self.assertEqual(updated.display_end_time, "11:15 AM")
        self.assertEqual(updated.duration_minutes, 75)
        self.assertEqual(updated.category, "product")
        self.assertEqual(updated.tag_label, "Product")
        self.assertEqual(updated.location, "Studio B")
        self.assertEqual(updated.room_label, "Studio B")
        self.assertEqual(updated.footer_left_label, "Studio B")
        self.assertTrue(updated.is_deep_work)
        self.assertTrue(updated.focus_mode_on)
        self.assertEqual(updated.footer_right_label, "Focus Mode On")
        # Preserved non-updated / custom fields
        self.assertEqual(updated.title, "Design Sync")
        self.assertTrue(updated.has_video_call)
        self.assertEqual(updated.video_provider, "Google Meet")
        self.assertEqual(updated.attendees, ["Alice", "Bob"])
        self.assertEqual(updated.attendee_avatars, ["a.png", "b.png"])
        self.assertEqual(updated.extra_attendees_count, 3)
        self.assertTrue(updated.is_tennis_habit)

    def test_7_and_8_overlap_detection_excludes_self_and_reports_other_events(self):
        user, _ = self._create_user_and_headers("m6_overlap@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        target = self._create_rich_event(
            user.id,
            client_id="cal-self",
            title="Self Event",
            date="2026-11-21",
            start_time="10:00 AM",
            end_time="11:00 AM",
        )
        other = self._create_rich_event(
            user.id,
            client_id="cal-other",
            title="Existing Standup",
            date="2026-11-21",
            start_time="11:30 AM",
            end_time="12:30 PM",
        )
        self.assertIsNotNone(other.id)

        # Moving target to 10:30 AM - 11:15 AM overlaps only its own old slot -> 0 conflicts
        no_conflict = handle_propose_update_calendar_event(
            self.db,
            user.id,
            ProposeUpdateCalendarEventArgs(
                event_id=target.id,
                start_time="10:30 AM",
                end_time="11:15 AM",
            ),
        )
        self.assertEqual(
            no_conflict["proposed_calendar_event_update"]["conflicting_events"],
            [],
        )

        # Moving target to 11:00 AM - 12:00 PM overlaps 'Existing Standup'
        with_conflict = handle_propose_update_calendar_event(
            self.db,
            user.id,
            ProposeUpdateCalendarEventArgs(
                event_id=target.id,
                start_time="11:00 AM",
                end_time="12:00 PM",
            ),
        )
        self.assertEqual(
            with_conflict["proposed_calendar_event_update"]["conflicting_events"],
            [
                {
                    "title": "Existing Standup",
                    "start_time": "11:30 AM",
                    "end_time": "12:30 PM",
                }
            ],
        )

    def test_9_missing_calendar_context_blocks_tool_service_and_confirm(self):
        user, headers = self._create_user_and_headers("m6_no_ctx@example.com")
        ev = self._create_rich_event(user.id, client_id="cal-noctx")

        # Write enabled, context disabled -> tool not advertised and blocked at execution
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": False, "allow_calendar_write": True},
        )
        registry = build_default_tool_registry()
        executor = ToolExecutor(registry=registry)
        permitted_names = [
            t.name for t in executor.list_available_tools(db=self.db, user_id=user.id)
        ]
        self.assertIn("propose_create_calendar_event", permitted_names)
        self.assertNotIn("propose_update_calendar_event", permitted_names)

        with self.assertRaises(PrivacyPolicyBlockedError):
            executor.execute(
                db=self.db,
                user_id=user.id,
                tool_call=AIToolCall(
                    id="call-noctx",
                    name="propose_update_calendar_event",
                    arguments={"event_id": ev.id, "title": "Should Fail"},
                ),
            )

        # Enable both to create confirmation, then revoke allow_calendar_context before confirm
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        tool_out = handle_propose_update_calendar_event(
            self.db,
            user.id,
            ProposeUpdateCalendarEventArgs(event_id=ev.id, title="Updated Later"),
        )
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": False, "allow_calendar_write": True},
        )
        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{tool_out['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_res.status_code, 403)
        self.assertEqual(confirm_res.json()["error_code"], "privacy_policy_blocked")

    def test_10_missing_calendar_write_blocks_tool_service_and_confirm(self):
        user, headers = self._create_user_and_headers("m6_no_write@example.com")
        ev = self._create_rich_event(user.id, client_id="cal-nowrite")

        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": False},
        )
        executor = ToolExecutor(registry=build_default_tool_registry())
        permitted_names = [
            t.name for t in executor.list_available_tools(db=self.db, user_id=user.id)
        ]
        self.assertIn("list_calendar_events", permitted_names)
        self.assertNotIn("propose_update_calendar_event", permitted_names)

        with self.assertRaises(PrivacyPolicyBlockedError):
            executor.execute(
                db=self.db,
                user_id=user.id,
                tool_call=AIToolCall(
                    id="call-nowrite",
                    name="propose_update_calendar_event",
                    arguments={"event_id": ev.id, "title": "Should Fail"},
                ),
            )

        # Create pending action then revoke allow_calendar_write prior to confirm
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        tool_out = handle_propose_update_calendar_event(
            self.db,
            user.id,
            ProposeUpdateCalendarEventArgs(event_id=ev.id, title="Updated Later"),
        )
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": False},
        )
        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{tool_out['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_res.status_code, 403)
        self.assertEqual(confirm_res.json()["error_code"], "privacy_policy_blocked")

    def test_11_ephemeral_mode_blocks_proposal(self):
        user, _ = self._create_user_and_headers("m6_eph@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(user.id, client_id="cal-eph")
        executor = ToolExecutor(registry=build_default_tool_registry())

        permitted = executor.list_available_tools(
            db=self.db,
            user_id=user.id,
            ephemeral_mode=True,
        )
        self.assertEqual(permitted, [])

        with self.assertRaises(PrivacyPolicyBlockedError):
            executor.execute(
                db=self.db,
                user_id=user.id,
                ephemeral_mode=True,
                tool_call=AIToolCall(
                    id="call-eph",
                    name="propose_update_calendar_event",
                    arguments={"event_id": ev.id, "title": "Ephemeral Attempt"},
                ),
            )

    def test_12_cross_user_event_update_rejected(self):
        user_a, headers_a = self._create_user_and_headers("m6_user_a@example.com")
        user_b, _ = self._create_user_and_headers("m6_user_b@example.com")
        update_user_ai_permissions(
            self.db,
            user_a.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        update_user_ai_permissions(
            self.db,
            user_b.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev_b = self._create_rich_event(user_b.id, client_id="cal-user-b")

        executor = ToolExecutor(registry=build_default_tool_registry())
        result = executor.execute(
            db=self.db,
            user_id=user_a.id,
            tool_call=AIToolCall(
                id="call-cross-user",
                name="propose_update_calendar_event",
                arguments={"event_id": ev_b.id, "title": "Hijacked Title"},
            ),
        )
        self.assertTrue(result.is_error)
        self.assertEqual(result.content.get("error_code"), "calendar_event_not_found")

        # User B creates legitimate proposal; User A cannot confirm it (non-disclosing 404)
        out_b = handle_propose_update_calendar_event(
            self.db,
            user_b.id,
            ProposeUpdateCalendarEventArgs(event_id=ev_b.id, title="Legit B Update"),
        )
        hijack_confirm = self.client.post(
            f"/api/v1/ai/actions/{out_b['action_id']}/confirm",
            headers=headers_a,
        )
        self.assertEqual(hijack_confirm.status_code, 404)

    def test_13_mismatched_event_id_and_client_id_rejected(self):
        user, _ = self._create_user_and_headers("m6_mismatch@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev1 = self._create_rich_event(user.id, client_id="cal-m1", title="Event One")
        ev2 = self._create_rich_event(user.id, client_id="cal-m2", title="Event Two")

        with self.assertRaises(CalendarEventIdentifierMismatchError):
            handle_propose_update_calendar_event(
                self.db,
                user.id,
                ProposeUpdateCalendarEventArgs(
                    event_id=ev1.id,
                    client_id=ev2.client_id,
                    title="Ambiguous Update",
                ),
            )

        executor = ToolExecutor(registry=build_default_tool_registry())
        res = executor.execute(
            db=self.db,
            user_id=user.id,
            tool_call=AIToolCall(
                id="call-mismatch",
                name="propose_update_calendar_event",
                arguments={
                    "event_id": ev1.id,
                    "client_id": ev2.client_id,
                    "title": "Ambiguous Update",
                },
            ),
        )
        self.assertTrue(res.is_error)
        self.assertEqual(res.content.get("error_code"), "calendar_event_identifier_mismatch")

    def test_14_nonexistent_target_event_rejected(self):
        user, _ = self._create_user_and_headers("m6_missing@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        with self.assertRaises(CalendarEventNotFoundError):
            handle_propose_update_calendar_event(
                self.db,
                user.id,
                ProposeUpdateCalendarEventArgs(event_id=999999, title="Missing"),
            )

    def test_15_empty_and_noop_updates_rejected(self):
        user, _ = self._create_user_and_headers("m6_noop@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(user.id, client_id="cal-noop", title="Same Title")

        # Empty schema arguments (no editable fields supplied)
        with self.assertRaises(ValidationError):
            ProposeUpdateCalendarEventArgs(event_id=ev.id)

        # No-op (identical value to current event state)
        with self.assertRaises(InvalidAIRequestError):
            handle_propose_update_calendar_event(
                self.db,
                user.id,
                ProposeUpdateCalendarEventArgs(event_id=ev.id, title="Same Title"),
            )

        # Forbidden/unsupported override keys rejected
        with self.assertRaises(ValidationError):
            ProposeUpdateCalendarEventArgs(event_id=ev.id, title="X", user_id=2)

    def test_16_invalid_time_range_rejected(self):
        user, _ = self._create_user_and_headers("m6_badtime@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(
            user.id,
            client_id="cal-badtime",
            start_time="09:00 AM",
            end_time="10:00 AM",
        )
        # Both start and end provided in invalid order
        with self.assertRaises(ValidationError):
            ProposeUpdateCalendarEventArgs(
                event_id=ev.id,
                start_time="11:00 AM",
                end_time="10:00 AM",
            )
        # Only start_time moved past existing end_time
        with self.assertRaises(InvalidAIRequestError):
            handle_propose_update_calendar_event(
                self.db,
                user.id,
                ProposeUpdateCalendarEventArgs(
                    event_id=ev.id,
                    start_time="10:30 AM",
                ),
            )

    def test_17_stale_event_state_rejected_when_modified_before_confirmation(self):
        user, headers = self._create_user_and_headers("m6_stale@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(user.id, client_id="cal-stale", title="Original Slot")
        tool_out = handle_propose_update_calendar_event(
            self.db,
            user.id,
            ProposeUpdateCalendarEventArgs(event_id=ev.id, title="AI Rename"),
        )

        # Concurrent manual edit updates the row + updated_at before confirm
        ev_row = self.db.query(CalendarEvent).filter(CalendarEvent.id == ev.id).first()
        ev_row.title = "User Manual Edit"
        ev_row.updated_at = ev_row.updated_at + timedelta(seconds=5)
        self.db.commit()

        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{tool_out['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_res.status_code, 409)
        self.assertEqual(confirm_res.json()["error_code"], "action_conflict")

        self.db.expire_all()
        final_ev = calendar_service.get_calendar_event_by_id(self.db, user.id, ev.id)
        self.assertEqual(final_ev.title, "User Manual Edit")

    def test_18_replay_confirmation_rejected(self):
        user, headers = self._create_user_and_headers("m6_replay@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(user.id, client_id="cal-replay")
        tool_out = handle_propose_update_calendar_event(
            self.db,
            user.id,
            ProposeUpdateCalendarEventArgs(event_id=ev.id, title="Updated Once"),
        )
        first = self.client.post(
            f"/api/v1/ai/actions/{tool_out['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(first.status_code, 200)

        second = self.client.post(
            f"/api/v1/ai/actions/{tool_out['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(second.status_code, 409)
        self.assertEqual(second.json()["error_code"], "action_conflict")

    def test_19_expired_confirmation_rejected(self):
        user, headers = self._create_user_and_headers("m6_expired@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(user.id, client_id="cal-expired", title="Before Expiry")
        tool_out = handle_propose_update_calendar_event(
            self.db,
            user.id,
            ProposeUpdateCalendarEventArgs(event_id=ev.id, title="Too Late"),
        )
        record = (
            self.db.query(AIActionConfirmation)
            .filter(AIActionConfirmation.action_id == tool_out["action_id"])
            .first()
        )
        record.expires_at = utc_now() - timedelta(minutes=2)
        self.db.commit()

        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{tool_out['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_res.status_code, 410)
        self.assertEqual(confirm_res.json()["error_code"], "action_expired")

        self.db.expire_all()
        unchanged = calendar_service.get_calendar_event_by_id(self.db, user.id, ev.id)
        self.assertEqual(unchanged.title, "Before Expiry")


class TestStage50M6AlembicMigration(unittest.TestCase):
    """20. Verify d8e41b6a9f12 upgrade & non-destructive downgrade on isolated SQLite DB."""

    def _create_isolated_alembic_config(self, tmpdir: str) -> tuple[Config, Path]:
        backend_path = Path(BACKEND_DIR)
        db_path = Path(tmpdir) / "migration_m6.db"
        cfg = Config(str(backend_path / "alembic.ini"))
        cfg.set_main_option("script_location", str(backend_path / "alembic"))
        cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path}")
        return cfg, db_path

    def _seed_user_and_existing_confirmations(self, db_path: Path) -> None:
        with sqlite3.connect(db_path) as conn:
            conn.execute(
                """
                INSERT INTO users (id, email, full_name, hashed_password, is_active, is_verified, created_at, updated_at)
                VALUES (1, 'mig_m6@example.com', 'Mig M6', 'hash', 1, 0, '2026-11-15 00:00:00', '2026-11-15 00:00:00')
                """
            )
            conn.execute(
                """
                INSERT INTO ai_action_confirmations (
                    action_id, user_id, action_type, status, payload_json, payload_hash,
                    created_at, expires_at, confirmed_at, executed_entity_client_id
                )
                VALUES ('keep-cal-create', 1, 'create_calendar_event', 'pending', '{"title":"Keep"}', 'h1',
                        '2026-11-15 00:00:00', '2026-11-15 01:00:00', NULL, NULL)
                """
            )
            conn.commit()

    def test_20_upgrade_and_non_destructive_downgrade(self):
        with tempfile.TemporaryDirectory() as tmpdir, patch("logging.config.fileConfig"):
            cfg, db_path = self._create_isolated_alembic_config(tmpdir)
            command.upgrade(cfg, "c4f92a7b1e03")
            self._seed_user_and_existing_confirmations(db_path)

            command.upgrade(cfg, "d8e41b6a9f12")
            with sqlite3.connect(db_path) as conn:
                ver = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
                self.assertEqual(ver, "d8e41b6a9f12")
                ddl = conn.execute(
                    "SELECT sql FROM sqlite_master WHERE type='table' AND name='ai_action_confirmations'"
                ).fetchone()[0]
                self.assertIn("update_calendar_event", ddl)

            # Succeeds when zero update_calendar_event rows exist
            command.downgrade(cfg, "c4f92a7b1e03")
            with sqlite3.connect(db_path) as conn:
                ver = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
                self.assertEqual(ver, "c4f92a7b1e03")
                rows = conn.execute("SELECT action_id FROM ai_action_confirmations").fetchall()
                self.assertEqual(rows, [("keep-cal-create",)])

            # Re-upgrade, insert update_calendar_event row, and verify non-destructive downgrade guard
            command.upgrade(cfg, "d8e41b6a9f12")
            with sqlite3.connect(db_path) as conn:
                conn.execute(
                    """
                    INSERT INTO ai_action_confirmations (
                        action_id, user_id, action_type, status, payload_json, payload_hash,
                        created_at, expires_at, confirmed_at, executed_entity_client_id
                    )
                    VALUES ('cal-upd-1', 1, 'update_calendar_event', 'pending', '{"title":"Upd"}', 'h2',
                            '2026-11-15 00:00:00', '2026-11-15 01:00:00', NULL, NULL)
                    """
                )
                conn.commit()

            with self.assertRaises(RuntimeError) as ctx:
                command.downgrade(cfg, "c4f92a7b1e03")
            self.assertIn("update_calendar_event", str(ctx.exception))
            with sqlite3.connect(db_path) as conn:
                ver = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
                self.assertEqual(ver, "d8e41b6a9f12")
                upd_count = conn.execute(
                    "SELECT COUNT(*) FROM ai_action_confirmations WHERE action_id = 'cal-upd-1'"
                ).fetchone()[0]
                self.assertEqual(upd_count, 1)


if __name__ == "__main__":
    unittest.main()
