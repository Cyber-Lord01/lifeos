"""Stage 5.0-M7 comprehensive backend tests for controlled AI Calendar event deletions."""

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
from sqlalchemy import create_engine, event, text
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
    handle_propose_delete_calendar_event,
)
from app.ai.tools.handlers import CalendarEventIdentifierMismatchError  # noqa: E402
from app.ai.tools.schemas import ProposeDeleteCalendarEventArgs  # noqa: E402
from app.ai.types import (  # noqa: E402
    AIToolCall,
    AIUsage,
    ContextSource,
    NormalizedAIResponse,
    PrivacyLevel,
    RuntimePrivacyRestrictions,
    UserPrivacyPermissions,
)
from app.api.deps import get_db  # noqa: E402
from app.api.v1.endpoints.ai import (  # noqa: E402
    get_ai_orchestrator,
    get_runtime_privacy_restrictions,
)
from app.core.config import settings  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.ai_action_confirmation import (  # noqa: E402
    ACTION_STATUS_CANCELLED,
    ACTION_STATUS_EXECUTED,
    ACTION_STATUS_PENDING,
    ACTION_TYPE_DELETE_CALENDAR_EVENT,
    AIActionConfirmation,
    utc_now,
)
from app.models.calendar_event import CalendarEvent  # noqa: E402
from app.models.user import User  # noqa: E402
from app.schemas.calendar_event import (  # noqa: E402
    CalendarEventCreate,
    CalendarEventSyncRequest,
)
from app.services import ai_action_service, calendar_service  # noqa: E402
from app.services.ai_permission_service import update_user_ai_permissions  # noqa: E402
from app.services.exceptions import (  # noqa: E402
    CalendarEventNotFoundError,
    DomainValidationError,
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


class _M7TestBase(unittest.TestCase):
    """Isolated in-memory SQLite + FastAPI TestClient harness for Stage 5.0-M7."""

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
        full_name: str = "Calendar Delete User",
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


class TestStage50M7CalendarDeleteEndToEndAndSecurity(_M7TestBase):
    """Verify full backend M7 proposal, security, confirmation, deletion, and rollback behavior."""

    def test_01_proposal_creation_by_event_id_does_not_delete_and_confirm_deletes_physically(self):
        user, headers = self._create_user_and_headers("m7_by_id@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        update_user_timezone(self.db, user.id, "UTC")
        ev = self._create_rich_event(
            user.id,
            client_id="cal-del-by-id",
            title="Obsolete Sync",
            location="Room Z",
        )
        ev_id = ev.id
        ev_client_id = ev.client_id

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
                            id="call-del-1",
                            name="propose_delete_calendar_event",
                            arguments={"event_id": ev.id},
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
                    "I prepared a proposal to permanently delete 'Obsolete Sync'. "
                    "Please review and confirm if you want me to delete it."
                ),
                finish_reason="stop",
                tool_calls=[],
                privacy_level=PrivacyLevel.GENERAL,
                usage=AIUsage(prompt_tokens=25, completion_tokens=18, total_tokens=43),
            )

        provider = MockProvider(
            scripted_outcomes=[scripted, scripted],
            supports_tool_calling=True,
            supports_parallel_tool_calling=False,
        )
        app.dependency_overrides[get_ai_orchestrator] = (
            lambda: self._make_tool_call_orchestrator(provider)
        )

        chat_res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={"message": "Delete my Obsolete Sync calendar event"},
        )
        self.assertEqual(chat_res.status_code, 200, chat_res.text)
        body = chat_res.json()
        pending = body["pending_action"]
        self.assertIsNotNone(pending)
        self.assertEqual(pending["action_type"], "delete_calendar_event")
        self.assertEqual(pending["status"], "pending")
        prop = pending["proposed_calendar_event_delete"]
        self.assertEqual(prop["event_id"], ev.id)
        self.assertEqual(prop["client_id"], ev.client_id)
        self.assertEqual(prop["event"]["title"], "Obsolete Sync")
        self.assertEqual(prop["event"]["location"], "Room Z")
        self.assertNotIn("expected_updated_at", prop)

        # Proposal creation MUST NOT delete the event
        self.db.expire_all()
        still_there = calendar_service.get_calendar_event_by_id(self.db, user.id, ev.id)
        self.assertEqual(still_there.client_id, ev.client_id)

        # Explicit confirm executes physical delete and adheres to Section 7 response contract
        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{pending['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_res.status_code, 200, confirm_res.text)
        c_body = confirm_res.json()
        self.assertEqual(c_body["action_id"], pending["action_id"])
        self.assertEqual(c_body["action_type"], "delete_calendar_event")
        self.assertEqual(c_body["status"], "executed")
        self.assertEqual(c_body["executed_entity_client_id"], ev.client_id)
        self.assertIsNone(c_body["calendar_event"])
        self.assertIsNone(c_body["task"])
        self.assertTrue(c_body["confirmed_at"])

        self.db.expire_all()
        with self.assertRaises(CalendarEventNotFoundError):
            calendar_service.get_calendar_event_by_id(self.db, user.id, ev_id)

        record = (
            self.db.query(AIActionConfirmation)
            .filter(AIActionConfirmation.action_id == pending["action_id"])
            .first()
        )
        self.assertEqual(record.status, ACTION_STATUS_EXECUTED)
        self.assertEqual(record.executed_entity_client_id, ev_client_id)
        self.assertIsNotNone(record.confirmed_at)

    def test_02_proposal_creation_by_client_id(self):
        user, _ = self._create_user_and_headers("m7_by_cid@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(user.id, client_id="cal-del-by-cid", title="Coffee Catchup")

        out = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(client_id="cal-del-by-cid"),
        )
        self.assertEqual(out["action_type"], "delete_calendar_event")
        self.assertEqual(out["proposed_calendar_event_delete"]["event_id"], ev.id)
        self.assertEqual(out["proposed_calendar_event_delete"]["client_id"], "cal-del-by-cid")
        self.assertEqual(out["proposed_calendar_event_delete"]["event"]["title"], "Coffee Catchup")

    def test_03_proposal_creation_with_matching_event_id_and_client_id(self):
        user, _ = self._create_user_and_headers("m7_both_ids@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(user.id, client_id="cal-del-both")

        out = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=ev.id, client_id=ev.client_id),
        )
        self.assertEqual(out["proposed_calendar_event_delete"]["event_id"], ev.id)
        self.assertEqual(out["proposed_calendar_event_delete"]["client_id"], ev.client_id)

    def test_04_identifier_mismatch_and_missing_identifier_rejected(self):
        user, _ = self._create_user_and_headers("m7_mismatch@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev1 = self._create_rich_event(user.id, client_id="cal-m7-one", title="First")
        ev2 = self._create_rich_event(user.id, client_id="cal-m7-two", title="Second")

        with self.assertRaises(CalendarEventIdentifierMismatchError):
            handle_propose_delete_calendar_event(
                self.db,
                user.id,
                ProposeDeleteCalendarEventArgs(event_id=ev1.id, client_id=ev2.client_id),
            )

        with self.assertRaises(ValidationError):
            ProposeDeleteCalendarEventArgs()

    def test_05_forbidden_fields_rejected_by_delete_tool_schema(self):
        for bad_kwargs in [
            {"event_id": 1, "user_id": 999},
            {"event_id": 1, "id": 1},
            {"event_id": 1, "title": "Tampered"},
            {"event_id": 1, "date": "2026-11-20"},
            {"event_id": 1, "start_time": "10:00 AM"},
            {"event_id": 1, "end_time": "11:00 AM"},
            {"event_id": 1, "action_id": "forged"},
            {"event_id": 1, "payload_hash": "abc"},
            {"event_id": 1, "confirmed": True},
            {"event_id": 1, "force": True},
            {"event_id": 1, "expected_updated_at": "2026-11-18T00:00:00"},
            {"event_id": 1, "unexpected_extra": "nope"},
        ]:
            with self.subTest(bad_kwargs=bad_kwargs):
                with self.assertRaises(ValidationError):
                    ProposeDeleteCalendarEventArgs(**bad_kwargs)

    def test_06_nonexistent_and_cross_user_event_proposals_rejected(self):
        user_a, _ = self._create_user_and_headers("m7_owner@example.com")
        user_b, _ = self._create_user_and_headers("m7_attacker@example.com")
        for u in (user_a, user_b):
            update_user_ai_permissions(
                self.db,
                u.id,
                {"allow_calendar_context": True, "allow_calendar_write": True},
            )
        ev_a = self._create_rich_event(user_a.id, client_id="cal-a-owned")

        with self.assertRaises(CalendarEventNotFoundError):
            handle_propose_delete_calendar_event(
                self.db,
                user_b.id,
                ProposeDeleteCalendarEventArgs(event_id=ev_a.id),
            )
        with self.assertRaises(CalendarEventNotFoundError):
            handle_propose_delete_calendar_event(
                self.db,
                user_b.id,
                ProposeDeleteCalendarEventArgs(client_id=ev_a.client_id),
            )
        with self.assertRaises(CalendarEventNotFoundError):
            handle_propose_delete_calendar_event(
                self.db,
                user_a.id,
                ProposeDeleteCalendarEventArgs(event_id=999999),
            )

    def test_07_permission_matrix_read_write_and_ephemeral_mode(self):
        user, headers = self._create_user_and_headers("m7_perms@example.com")
        ev = self._create_rich_event(user.id, client_id="cal-perm-1")

        # Neither read nor write enabled
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": False, "allow_calendar_write": False},
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_delete_calendar_event(
                self.db, user.id, ProposeDeleteCalendarEventArgs(event_id=ev.id)
            )

        # Write enabled, read disabled -> still blocked!
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": False, "allow_calendar_write": True},
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_delete_calendar_event(
                self.db, user.id, ProposeDeleteCalendarEventArgs(event_id=ev.id)
            )

        # Read enabled, write disabled -> still blocked!
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": False},
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_delete_calendar_event(
                self.db, user.id, ProposeDeleteCalendarEventArgs(event_id=ev.id)
            )

        # Both enabled, ephemeral mode ON -> blocked!
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            handle_propose_delete_calendar_event(
                self.db,
                user.id,
                ProposeDeleteCalendarEventArgs(event_id=ev.id),
                ephemeral_mode=True,
            )

        # Registry also blocks propose_delete_calendar_event unless BOTH read & write enabled
        registry = build_default_tool_registry()
        entry = registry.get_registration("propose_delete_calendar_event")
        self.assertIsNotNone(entry)
        self.assertEqual(
            APPROVED_TOOL_DOMAINS["propose_delete_calendar_event"],
            ("calendar_write", ContextSource.CALENDAR_WRITE),
        )
        self.assertFalse(
            registry.is_entry_permitted(
                entry,
                permissions=UserPrivacyPermissions(
                    allow_calendar_context=True,
                    allow_calendar_write=False,
                    ephemeral_mode=False,
                ),
            )
        )
        self.assertFalse(
            registry.is_entry_permitted(
                entry,
                permissions=UserPrivacyPermissions(
                    allow_calendar_context=False,
                    allow_calendar_write=True,
                    ephemeral_mode=False,
                ),
            )
        )
        self.assertFalse(
            registry.is_entry_permitted(
                entry,
                permissions=UserPrivacyPermissions(
                    allow_calendar_context=True,
                    allow_calendar_write=True,
                    ephemeral_mode=True,
                ),
            )
        )
        self.assertTrue(
            registry.is_entry_permitted(
                entry,
                permissions=UserPrivacyPermissions(
                    allow_calendar_context=True,
                    allow_calendar_write=True,
                    ephemeral_mode=False,
                ),
            )
        )

        # Executor enforces permission boundary even if called directly via execute()
        executor = ToolExecutor(registry=registry)
        with self.assertRaises(PrivacyPolicyBlockedError):
            executor.execute(
                db=self.db,
                user_id=user.id,
                tool_call=AIToolCall(
                    id="call-exec-1",
                    name="propose_delete_calendar_event",
                    arguments={"event_id": ev.id},
                ),
                runtime_permissions=UserPrivacyPermissions(
                    allow_calendar_context=True,
                    allow_calendar_write=False,
                ),
                ephemeral_mode=False,
            )

        # Revoking permission AFTER proposal creation blocks confirmation (403) and preserves event
        out = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=ev.id),
        )
        for partial_perms in [
            {"allow_calendar_context": False, "allow_calendar_write": True},
            {"allow_calendar_context": True, "allow_calendar_write": False},
        ]:
            update_user_ai_permissions(self.db, user.id, partial_perms)
            res = self.client.post(
                f"/api/v1/ai/actions/{out['action_id']}/confirm",
                headers=headers,
            )
            self.assertEqual(res.status_code, 403, res.text)
            self.assertEqual(res.json()["error_code"], "privacy_policy_blocked")
            still = calendar_service.get_calendar_event_by_id(self.db, user.id, ev.id)
            self.assertEqual(still.id, ev.id)

        # Ephemeral mode blocks listing and execution of propose_delete_calendar_event
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        self.assertEqual(
            executor.list_available_tools(
                db=self.db,
                user_id=user.id,
                ephemeral_mode=True,
            ),
            [],
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            executor.execute(
                db=self.db,
                user_id=user.id,
                ephemeral_mode=True,
                tool_call=AIToolCall(
                    id="call-exec-eph",
                    name="propose_delete_calendar_event",
                    arguments={"event_id": ev.id},
                ),
            )
        self.assertEqual(
            calendar_service.get_calendar_event_by_id(self.db, user.id, ev.id).id, ev.id
        )

    def test_08_cancellation_marks_cancelled_and_preserves_event(self):
        user, headers = self._create_user_and_headers("m7_cancel@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(user.id, client_id="cal-del-cancel", title="Keep Me")
        out = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=ev.id),
        )

        cancel_res = self.client.post(
            f"/api/v1/ai/actions/{out['action_id']}/cancel",
            headers=headers,
        )
        self.assertEqual(cancel_res.status_code, 200, cancel_res.text)
        self.assertEqual(cancel_res.json()["status"], "cancelled")
        self.assertEqual(cancel_res.json()["action_type"], "delete_calendar_event")

        self.db.expire_all()
        preserved = calendar_service.get_calendar_event_by_id(self.db, user.id, ev.id)
        self.assertEqual(preserved.title, "Keep Me")
        rec = (
            self.db.query(AIActionConfirmation)
            .filter(AIActionConfirmation.action_id == out["action_id"])
            .first()
        )
        self.assertEqual(rec.status, ACTION_STATUS_CANCELLED)

        # Re-confirming cancelled action returns 409 and preserves event
        replay = self.client.post(
            f"/api/v1/ai/actions/{out['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(replay.status_code, 409)
        self.assertEqual(
            calendar_service.get_calendar_event_by_id(self.db, user.id, ev.id).title,
            "Keep Me",
        )

    def test_09_expired_proposal_returns_410_and_preserves_event(self):
        user, headers = self._create_user_and_headers("m7_expired@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(user.id, client_id="cal-del-exp", title="Not Deleted")
        out = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=ev.id),
        )
        rec = (
            self.db.query(AIActionConfirmation)
            .filter(AIActionConfirmation.action_id == out["action_id"])
            .first()
        )
        rec.expires_at = utc_now() - timedelta(minutes=2)
        self.db.commit()

        res = self.client.post(
            f"/api/v1/ai/actions/{out['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(res.status_code, 410)
        self.assertEqual(res.json()["error_code"], "action_expired")
        self.db.expire_all()
        self.assertEqual(
            calendar_service.get_calendar_event_by_id(self.db, user.id, ev.id).title,
            "Not Deleted",
        )

    def test_10_cross_user_confirm_and_cancel_return_404_and_preserve_event(self):
        owner, _ = self._create_user_and_headers("m7_owner_iso@example.com")
        attacker, attacker_headers = self._create_user_and_headers("m7_att_iso@example.com")
        for u in (owner, attacker):
            update_user_ai_permissions(
                self.db,
                u.id,
                {"allow_calendar_context": True, "allow_calendar_write": True},
            )
        ev = self._create_rich_event(owner.id, client_id="cal-owner-only", title="Owner Event")
        out = handle_propose_delete_calendar_event(
            self.db,
            owner.id,
            ProposeDeleteCalendarEventArgs(event_id=ev.id),
        )

        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{out['action_id']}/confirm",
            headers=attacker_headers,
        )
        self.assertEqual(confirm_res.status_code, 404)

        cancel_res = self.client.post(
            f"/api/v1/ai/actions/{out['action_id']}/cancel",
            headers=attacker_headers,
        )
        self.assertEqual(cancel_res.status_code, 404)

        self.db.expire_all()
        self.assertEqual(
            calendar_service.get_calendar_event_by_id(self.db, owner.id, ev.id).title,
            "Owner Event",
        )

    def test_11_payload_tampering_detected_before_deletion(self):
        user, headers = self._create_user_and_headers("m7_tamper@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev1 = self._create_rich_event(user.id, client_id="cal-tamp-1", title="Safe Event")
        ev2 = self._create_rich_event(user.id, client_id="cal-tamp-2", title="Other Event")
        out = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=ev1.id),
        )
        rec = (
            self.db.query(AIActionConfirmation)
            .filter(AIActionConfirmation.action_id == out["action_id"])
            .first()
        )
        tampered = json.loads(rec.payload_json)
        tampered["event_id"] = ev2.id
        tampered["client_id"] = ev2.client_id
        rec.payload_json = json.dumps(tampered)
        self.db.commit()

        res = self.client.post(
            f"/api/v1/ai/actions/{out['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.json()["error_code"], "action_conflict")

        self.db.expire_all()
        self.assertEqual(calendar_service.get_calendar_event_by_id(self.db, user.id, ev1.id).id, ev1.id)
        self.assertEqual(calendar_service.get_calendar_event_by_id(self.db, user.id, ev2.id).id, ev2.id)

    def test_12_stale_state_rejection_when_event_modified_or_deleted_after_proposal(self):
        user, headers = self._create_user_and_headers("m7_stale@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev_mod = self._create_rich_event(user.id, client_id="cal-mod-stale", title="Before Edit")
        out_mod = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=ev_mod.id),
        )
        # Modify the event directly after proposal
        calendar_service.upsert_calendar_event(
            self.db,
            user.id,
            CalendarEventCreate(
                client_id=ev_mod.client_id,
                title="Edited After Proposal",
                date=ev_mod.date,
                start_time=ev_mod.start_time,
                end_time=ev_mod.end_time,
                duration_minutes=ev_mod.duration_minutes,
                category=ev_mod.category,
            ),
        )
        res_mod = self.client.post(
            f"/api/v1/ai/actions/{out_mod['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(res_mod.status_code, 409)
        self.assertEqual(res_mod.json()["error_code"], "action_conflict")
        self.db.expire_all()
        still_mod = calendar_service.get_calendar_event_by_id(self.db, user.id, ev_mod.id)
        self.assertEqual(still_mod.title, "Edited After Proposal")

        # Already deleted before confirm
        ev_gone = self._create_rich_event(user.id, client_id="cal-already-gone", title="Already Gone")
        out_gone = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=ev_gone.id),
        )
        calendar_service.delete_calendar_event_by_client_id(self.db, user.id, ev_gone.client_id)

        res_gone = self.client.post(
            f"/api/v1/ai/actions/{out_gone['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(res_gone.status_code, 409)
        self.assertEqual(res_gone.json()["error_code"], "action_conflict")

    def test_13_replay_and_mid_transaction_rollback_atomicity(self):
        user, headers = self._create_user_and_headers("m7_atomic@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev1 = self._create_rich_event(user.id, client_id="cal-replay-1", title="Replay Target")
        out1 = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=ev1.id),
        )
        first = self.client.post(
            f"/api/v1/ai/actions/{out1['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(first.status_code, 200)
        second = self.client.post(
            f"/api/v1/ai/actions/{out1['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(second.status_code, 409)
        self.assertEqual(second.json()["error_code"], "action_conflict")

        # Mid-transaction failure AFTER DELETE SQL runs BEFORE commit -> full rollback!
        ev2 = self._create_rich_event(user.id, client_id="cal-rollback-2", title="Atomic Keep")
        out2 = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=ev2.id),
        )

        def simulate_concurrent_claim_conflict():
            # Alter confirmation status mid-transaction so final EXECUTING->EXECUTED update fails
            self.db.query(AIActionConfirmation).filter(
                AIActionConfirmation.action_id == out2["action_id"]
            ).update({AIActionConfirmation.status: ACTION_STATUS_CANCELLED}, synchronize_session=False)

        with self.assertRaises(AIActionConflictError):
            ai_action_service.confirm_pending_action(
                self.db,
                user.id,
                out2["action_id"],
                _after_claim_hook=simulate_concurrent_claim_conflict,
            )

        self.db.expire_all()
        # Both the DELETE and the CANCEL update were rolled back atomically!
        kept_event = calendar_service.get_calendar_event_by_id(self.db, user.id, ev2.id)
        self.assertEqual(kept_event.title, "Atomic Keep")
        kept_rec = (
            self.db.query(AIActionConfirmation)
            .filter(AIActionConfirmation.action_id == out2["action_id"])
            .first()
        )
        self.assertEqual(kept_rec.status, ACTION_STATUS_PENDING)

    def test_14_boolean_flags_and_nullable_text_fields_match_conditional_delete(self):
        user, headers = self._create_user_and_headers("m7_boolflags@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
        )
        ev = self._create_rich_event(
            user.id,
            client_id="cal-bool-flags",
            title="Flagged Deep Work",
            description=None,
            location=None,
            has_video_call=True,
            is_deep_work=True,
            focus_mode_on=True,
        )
        ev_id = ev.id

        out = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=ev_id),
        )
        res = self.client.post(
            f"/api/v1/ai/actions/{out['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(res.status_code, 200, res.text)
        self.db.expire_all()
        with self.assertRaises(CalendarEventNotFoundError):
            calendar_service.get_calendar_event_by_id(self.db, user.id, ev_id)

    def test_15_system_instructions_and_registry_gates_for_calendar_delete(self):
        registry = build_default_tool_registry()
        both_names = [
            d.name
            for d in registry.list_permitted_definitions(
                permissions=UserPrivacyPermissions(
                    allow_calendar_context=True,
                    allow_calendar_write=True,
                    ephemeral_mode=False,
                ),
            )
        ]
        write_only_names = [
            d.name
            for d in registry.list_permitted_definitions(
                permissions=UserPrivacyPermissions(
                    allow_calendar_context=False,
                    allow_calendar_write=True,
                    ephemeral_mode=False,
                ),
            )
        ]
        read_only_names = [
            d.name
            for d in registry.list_permitted_definitions(
                permissions=UserPrivacyPermissions(
                    allow_calendar_context=True,
                    allow_calendar_write=False,
                    ephemeral_mode=False,
                ),
            )
        ]
        self.assertIn("propose_delete_calendar_event", both_names)
        self.assertNotIn("propose_delete_calendar_event", write_only_names)
        self.assertNotIn("propose_delete_calendar_event", read_only_names)

        instr_both = build_system_instruction(available_tool_names=both_names)
        self.assertIn("propose_delete_calendar_event", instr_both)
        self.assertIn("explicit user confirmation", instr_both)
        self.assertIn("deletion is permanent once confirmed", instr_both)

        instr_write_only = build_system_instruction(available_tool_names=write_only_names)
        self.assertNotIn("propose_delete_calendar_event", instr_write_only)

        instr_read_only = build_system_instruction(available_tool_names=read_only_names)
        self.assertNotIn("propose_delete_calendar_event", instr_read_only)

        # Tool source metadata sanity check
        from app.ai.provenance import TRUSTED_DOMAIN_TOOL_SOURCES

        self.assertEqual(
            TRUSTED_DOMAIN_TOOL_SOURCES["propose_delete_calendar_event"],
            ContextSource.CALENDAR_WRITE,
        )
        self.assertIn("propose_delete_calendar_event", TOOL_ARGUMENT_SPECS)


class TestStage50M7AlembicMigration(unittest.TestCase):
    """Verify e5a83c9d4b21 upgrade & non-destructive downgrade on isolated SQLite DB."""

    def _create_isolated_alembic_config(self, tmpdir: str) -> tuple[Config, Path]:
        backend_path = Path(BACKEND_DIR)
        db_path = Path(tmpdir) / "migration_m7.db"
        cfg = Config(str(backend_path / "alembic.ini"))
        cfg.set_main_option("script_location", str(backend_path / "alembic"))
        cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path}")
        return cfg, db_path

    def _seed_user_and_update_confirmation(self, db_path: Path) -> None:
        with sqlite3.connect(db_path) as conn:
            conn.execute(
                """
                INSERT INTO users (id, email, full_name, hashed_password, is_active, is_verified, created_at, updated_at)
                VALUES (1, 'mig_m7@example.com', 'Mig M7', 'hash', 1, 0, '2026-11-15 00:00:00', '2026-11-15 00:00:00')
                """
            )
            conn.execute(
                """
                INSERT INTO ai_action_confirmations (
                    action_id, user_id, action_type, status, payload_json, payload_hash,
                    created_at, expires_at, confirmed_at, executed_entity_client_id
                )
                VALUES ('keep-cal-upd', 1, 'update_calendar_event', 'pending', '{"title":"Keep"}', 'h1',
                        '2026-11-15 00:00:00', '2026-11-15 01:00:00', NULL, NULL)
                """
            )
            conn.commit()

    def test_16_upgrade_and_non_destructive_downgrade(self):
        with tempfile.TemporaryDirectory() as tmpdir, patch("logging.config.fileConfig"):
            cfg, db_path = self._create_isolated_alembic_config(tmpdir)
            command.upgrade(cfg, "d8e41b6a9f12")
            self._seed_user_and_update_confirmation(db_path)

            command.upgrade(cfg, "e5a83c9d4b21")
            with sqlite3.connect(db_path) as conn:
                ver = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
                self.assertEqual(ver, "e5a83c9d4b21")
                ddl = conn.execute(
                    "SELECT sql FROM sqlite_master WHERE type='table' AND name='ai_action_confirmations'"
                ).fetchone()[0]
                self.assertIn("delete_calendar_event", ddl)

            # Succeeds when zero delete_calendar_event rows exist
            command.downgrade(cfg, "d8e41b6a9f12")
            with sqlite3.connect(db_path) as conn:
                ver = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
                self.assertEqual(ver, "d8e41b6a9f12")
                rows = conn.execute("SELECT action_id FROM ai_action_confirmations").fetchall()
                self.assertEqual(rows, [("keep-cal-upd",)])

            # Re-upgrade, insert delete_calendar_event row, and verify non-destructive downgrade guard
            command.upgrade(cfg, "e5a83c9d4b21")
            with sqlite3.connect(db_path) as conn:
                conn.execute(
                    """
                    INSERT INTO ai_action_confirmations (
                        action_id, user_id, action_type, status, payload_json, payload_hash,
                        created_at, expires_at, confirmed_at, executed_entity_client_id
                    )
                    VALUES ('cal-del-1', 1, 'delete_calendar_event', 'pending', '{"title":"Del"}', 'h2',
                            '2026-11-15 00:00:00', '2026-11-15 01:00:00', NULL, NULL)
                    """
                )
                conn.commit()

            with self.assertRaises(RuntimeError) as ctx:
                command.downgrade(cfg, "d8e41b6a9f12")
            self.assertIn("delete_calendar_event", str(ctx.exception))
            with sqlite3.connect(db_path) as conn:
                ver = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
                self.assertEqual(ver, "e5a83c9d4b21")
                del_count = conn.execute(
                    "SELECT COUNT(*) FROM ai_action_confirmations WHERE action_id = 'cal-del-1'"
                ).fetchone()[0]
                self.assertEqual(del_count, 1)

            # Removing the delete_calendar_event row permits clean downgrade again
            with sqlite3.connect(db_path) as conn:
                conn.execute(
                    "DELETE FROM ai_action_confirmations WHERE action_id = 'cal-del-1'"
                )
                conn.commit()
            command.downgrade(cfg, "d8e41b6a9f12")
            with sqlite3.connect(db_path) as conn:
                ver = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
                self.assertEqual(ver, "d8e41b6a9f12")
                ddl = conn.execute(
                    "SELECT sql FROM sqlite_master WHERE type='table' AND name='ai_action_confirmations'"
                ).fetchone()[0]
                self.assertNotIn("delete_calendar_event", ddl)


class TestM7AuditRemediationBackend(_M7TestBase):
    """Independent audit remediation tests for M7-F1, M7-F2.E, and M7-F4."""

    def _enable_calendar_rw(self, user_id: int) -> None:
        update_user_ai_permissions(
            self.db,
            user_id,
            {"allow_calendar_context": True, "allow_calendar_write": True},
            commit=True,
        )

    def _seed_raw_event(
        self,
        user_id: int,
        *,
        client_id: str,
        title: str = "Focus Sync",
        date: str = "2026-11-20",
        start_time: str = "09:00 AM",
        end_time: str = "10:00 AM",
        duration_minutes: int | None = 60,
        category: str = "work",
        description: str | None = "Weekly check-in",
        location: str | None = "Room 302",
        has_video_call: bool = False,
        is_deep_work: bool = False,
        focus_mode_on: bool = False,
    ) -> CalendarEvent:
        now = datetime(2026, 11, 15, 12, 0, 0)
        row = CalendarEvent(
            user_id=user_id,
            client_id=client_id,
            title=title,
            calendar_title=title.strip(),
            description=description,
            date=date,
            start_time=start_time,
            end_time=end_time,
            display_start_time=start_time,
            display_end_time=end_time,
            duration_minutes=duration_minutes,
            category=category,
            tag_label="Work",
            location=location,
            room_label=None,
            header_right_label=None,
            footer_left_label=None,
            footer_right_label=None,
            has_video_call=has_video_call,
            video_provider=None,
            attendees=[],
            attendee_avatars=[],
            extra_attendees_count=0,
            is_deep_work=is_deep_work,
            focus_mode_on=focus_mode_on,
            is_tennis_habit=False,
            created_at=now,
            updated_at=now,
        )
        self.db.add(row)
        self.db.commit()
        self.db.refresh(row)
        return row

    def _propose_and_confirm_via_api(
        self,
        user: User,
        headers: dict[str, str],
        target: CalendarEvent,
    ):
        proposal = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=target.id, client_id=target.client_id),
            commit=True,
        )
        action_id = proposal["action_id"]
        confirm_resp = self.client.post(f"/api/v1/ai/actions/{action_id}/confirm", headers=headers)
        return action_id, confirm_resp

    def test_17_raw_padded_title_succeeds(self):
        user, headers = self._create_user_and_headers("m7_raw_title@example.com")
        self._enable_calendar_rw(user.id)
        row = self._seed_raw_event(user.id, client_id="raw-title-1", title="  Focus Sync  ")
        row_id = row.id

        action_id, confirm_resp = self._propose_and_confirm_via_api(user, headers, row)
        self.assertEqual(confirm_resp.status_code, 200, confirm_resp.text)
        self.db.expire_all()
        self.assertIsNone(self.db.query(CalendarEvent).filter(CalendarEvent.id == row_id).first())
        record = ai_action_service.get_owned_action_confirmation(self.db, user.id, action_id)
        self.assertEqual(record.status, ACTION_STATUS_EXECUTED)
        self.assertEqual(record.executed_entity_client_id, "raw-title-1")

    def test_18_raw_padded_description_and_location_succeed(self):
        user, headers = self._create_user_and_headers("m7_raw_desc_loc@example.com")
        self._enable_calendar_rw(user.id)
        row = self._seed_raw_event(
            user.id,
            client_id="raw-desc-loc-1",
            description="  Roadmap alignment notes  ",
            location="  Room 302  ",
        )
        row_id = row.id

        _, confirm_resp = self._propose_and_confirm_via_api(user, headers, row)
        self.assertEqual(confirm_resp.status_code, 200, confirm_resp.text)
        self.db.expire_all()
        self.assertIsNone(self.db.query(CalendarEvent).filter(CalendarEvent.id == row_id).first())

    def test_19_raw_non_canonical_clock_time_succeeds(self):
        user, headers = self._create_user_and_headers("m7_raw_time@example.com")
        self._enable_calendar_rw(user.id)
        row = self._seed_raw_event(
            user.id,
            client_id="raw-time-1",
            start_time="9:00 AM",
            end_time="10:00 AM",
        )
        row_id = row.id

        _, confirm_resp = self._propose_and_confirm_via_api(user, headers, row)
        self.assertEqual(confirm_resp.status_code, 200, confirm_resp.text)
        self.db.expire_all()
        self.assertIsNone(self.db.query(CalendarEvent).filter(CalendarEvent.id == row_id).first())

    def test_20_legacy_uppercase_category_succeeds(self):
        user, headers = self._create_user_and_headers("m7_raw_cat@example.com")
        self._enable_calendar_rw(user.id)
        row = self._seed_raw_event(
            user.id,
            client_id="raw-cat-1",
            category="DEEP_WORK",
        )
        row_id = row.id

        _, confirm_resp = self._propose_and_confirm_via_api(user, headers, row)
        self.assertEqual(confirm_resp.status_code, 200, confirm_resp.text)
        self.db.expire_all()
        self.assertIsNone(self.db.query(CalendarEvent).filter(CalendarEvent.id == row_id).first())

    def test_21_null_duration_minutes_succeeds(self):
        user, headers = self._create_user_and_headers("m7_null_dur@example.com")
        self._enable_calendar_rw(user.id)
        row = self._seed_raw_event(
            user.id,
            client_id="raw-null-dur-1",
            duration_minutes=None,
        )
        row_id = row.id

        _, confirm_resp = self._propose_and_confirm_via_api(user, headers, row)
        self.assertEqual(confirm_resp.status_code, 200, confirm_resp.text)
        self.db.expire_all()
        self.assertIsNone(self.db.query(CalendarEvent).filter(CalendarEvent.id == row_id).first())

    def test_22_modified_duration_minutes_after_proposal_conflicts(self):
        user, headers = self._create_user_and_headers("m7_mod_dur@example.com")
        self._enable_calendar_rw(user.id)
        row = self._seed_raw_event(user.id, client_id="mod-dur-1", duration_minutes=60)

        proposal = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=row.id, client_id=row.client_id),
            commit=True,
        )
        # Mutate duration_minutes directly without changing updated_at
        self.db.execute(
            text("UPDATE calendar_events SET duration_minutes = 90 WHERE id = :eid"),
            {"eid": row.id},
        )
        self.db.commit()

        confirm_resp = self.client.post(
            f"/api/v1/ai/actions/{proposal['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_resp.status_code, 409)
        self.db.expire_all()
        still_there = self.db.query(CalendarEvent).filter(CalendarEvent.id == row.id).first()
        self.assertIsNotNone(still_there)
        self.assertEqual(still_there.duration_minutes, 90)

    def test_23_modified_raw_column_after_proposal_conflicts(self):
        user, headers = self._create_user_and_headers("m7_mod_raw@example.com")
        self._enable_calendar_rw(user.id)
        row = self._seed_raw_event(
            user.id,
            client_id="mod-raw-1",
            title="Weekly Sync",
            description="Original notes",
        )

        proposal = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=row.id, client_id=row.client_id),
            commit=True,
        )
        # Modify description without touching updated_at
        self.db.execute(
            text("UPDATE calendar_events SET description = 'Edited notes' WHERE id = :eid"),
            {"eid": row.id},
        )
        self.db.commit()

        confirm_resp = self.client.post(
            f"/api/v1/ai/actions/{proposal['action_id']}/confirm",
            headers=headers,
        )
        self.assertEqual(confirm_resp.status_code, 409)
        self.db.expire_all()
        still_there = self.db.query(CalendarEvent).filter(CalendarEvent.id == row.id).first()
        self.assertIsNotNone(still_there)
        self.assertEqual(still_there.description, "Edited notes")

    def test_24_concurrent_race_between_read_and_sql_delete_rolls_back(self):
        user, _ = self._create_user_and_headers("m7_sql_race@example.com")
        self._enable_calendar_rw(user.id)
        row = self._seed_raw_event(
            user.id,
            client_id="sql-race-1",
            title="  Concurrent Race Event  ",
        )

        proposal = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=row.id, client_id=row.client_id),
            commit=True,
        )
        action_id = proposal["action_id"]

        race_triggered = {"count": 0}

        def inject_concurrent_raw_mutation(conn, cursor, statement, parameters, context, executemany):
            del conn, parameters, context, executemany
            normalized_sql = statement.lstrip().upper()
            if normalized_sql.startswith("DELETE FROM CALENDAR_EVENTS") and race_triggered["count"] == 0:
                race_triggered["count"] += 1
                # Mutate raw whitespace title after Python read & before SQL DELETE WHERE executes
                cursor.execute(
                    "UPDATE calendar_events SET title = 'Concurrent Race Event' WHERE id = ?",
                    (row.id,),
                )

        event.listen(self.engine, "before_cursor_execute", inject_concurrent_raw_mutation)
        try:
            with self.assertRaises(AIActionConflictError):
                ai_action_service.confirm_pending_action(self.db, user.id, action_id)
        finally:
            event.remove(self.engine, "before_cursor_execute", inject_concurrent_raw_mutation)

        self.assertEqual(race_triggered["count"], 1)
        self.db.expire_all()
        preserved_event = self.db.query(CalendarEvent).filter(CalendarEvent.id == row.id).first()
        self.assertIsNotNone(preserved_event)
        # Transaction rollback also reverted the injected pre-DELETE update and preserved pending confirmation
        self.assertEqual(preserved_event.title, "  Concurrent Race Event  ")
        record = ai_action_service.get_owned_action_confirmation(self.db, user.id, action_id)
        self.assertEqual(record.status, ACTION_STATUS_PENDING)

    def test_25_service_and_endpoint_ephemeral_mode_rejected(self):
        user, headers = self._create_user_and_headers("m7_ephemeral_svc@example.com")
        self._enable_calendar_rw(user.id)
        row = self._seed_raw_event(user.id, client_id="eph-svc-1")

        # Proposal creation blocked at service level when ephemeral_mode=True
        snapshot = ai_action_service.build_calendar_event_snapshot_state(row)
        expected_ts = (row.updated_at or row.created_at).replace(tzinfo=None).isoformat(
            timespec="microseconds"
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            ai_action_service.create_pending_delete_calendar_event_confirmation(
                self.db,
                user.id,
                {
                    "event_id": row.id,
                    "client_id": row.client_id,
                    "expected_updated_at": expected_ts,
                    "event": snapshot.model_dump(mode="python"),
                },
                ephemeral_mode=True,
                commit=True,
            )

        # Create normal proposal while not ephemeral, then test confirm rejection under ephemeral_mode=True
        proposal = handle_propose_delete_calendar_event(
            self.db,
            user.id,
            ProposeDeleteCalendarEventArgs(event_id=row.id, client_id=row.client_id),
            commit=True,
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            ai_action_service.confirm_pending_action(
                self.db,
                user.id,
                proposal["action_id"],
                ephemeral_mode=True,
            )

        # Verify HTTP confirm endpoint also enforces runtime ephemeral_mode restriction
        app.dependency_overrides[get_runtime_privacy_restrictions] = lambda: RuntimePrivacyRestrictions(
            ephemeral_mode=True
        )
        try:
            resp = self.client.post(
                f"/api/v1/ai/actions/{proposal['action_id']}/confirm",
                headers=headers,
            )
            self.assertEqual(resp.status_code, 403)
        finally:
            app.dependency_overrides.pop(get_runtime_privacy_restrictions, None)

        self.db.expire_all()
        self.assertIsNotNone(self.db.query(CalendarEvent).filter(CalendarEvent.id == row.id).first())
        record = ai_action_service.get_owned_action_confirmation(
            self.db, user.id, proposal["action_id"]
        )
        self.assertEqual(record.status, ACTION_STATUS_PENDING)

    def test_26_stale_sync_and_upsert_cannot_resurrect_permanently_deleted_event(self):
        user_a, headers_a = self._create_user_and_headers("m7_resurrect_a@example.com")
        user_b, _ = self._create_user_and_headers("m7_resurrect_b@example.com")
        self._enable_calendar_rw(user_a.id)
        self._enable_calendar_rw(user_b.id)

        deleted_cid = "shared-or-stale-cid-1"
        row_a = self._seed_raw_event(user_a.id, client_id=deleted_cid, title="Delete Permanently")
        row_b = self._seed_raw_event(user_b.id, client_id=deleted_cid, title="User B Same CID Event")

        _, confirm_resp = self._propose_and_confirm_via_api(user_a, headers_a, row_a)
        self.assertEqual(confirm_resp.status_code, 200, confirm_resp.text)

        # Stale device sync containing deleted_cid alongside a genuinely new event with a fresh client_id
        fresh_cid = "brand-new-ev-2"
        sync_resp = self.client.post(
            "/api/v1/calendar/events/sync",
            headers=headers_a,
            json={
                "events": [
                    {
                        "client_id": deleted_cid,
                        "title": "Stale Device Recreation",
                        "date": "2026-11-20",
                        "start_time": "09:00 AM",
                        "end_time": "10:00 AM",
                        "duration_minutes": 60,
                        "category": "work",
                    },
                    {
                        "client_id": fresh_cid,
                        "title": "Legitimate New Event",
                        "date": "2026-11-21",
                        "start_time": "11:00 AM",
                        "end_time": "12:00 PM",
                        "duration_minutes": 60,
                        "category": "work",
                    },
                ],
                "deleted_client_ids": [],
            },
        )
        self.assertEqual(sync_resp.status_code, 200, sync_resp.text)
        body = sync_resp.json()
        returned_cids = [ev["client_id"] for ev in body["events"]]
        self.assertNotIn(deleted_cid, returned_cids)
        self.assertIn(fresh_cid, returned_cids)
        self.assertIn(deleted_cid, body["deleted_client_ids"])

        # Repeated deletion sync remains idempotent
        repeat_del = calendar_service.sync_calendar_events(
            self.db,
            user_a.id,
            CalendarEventSyncRequest(events=[], deleted_client_ids=[deleted_cid]),
        )
        self.assertIn(deleted_cid, repeat_del.deleted_client_ids)
        self.assertEqual([ev.client_id for ev in repeat_del.events], [fresh_cid])

        # Direct single-event upsert (service and POST endpoint) also rejects stale recreation
        with self.assertRaises(DomainValidationError):
            calendar_service.upsert_calendar_event(
                self.db,
                user_a.id,
                CalendarEventCreate(
                    client_id=deleted_cid,
                    title="Direct Upsert Resurrection",
                    date="2026-11-20",
                    start_time="09:00 AM",
                    end_time="10:00 AM",
                    duration_minutes=60,
                    category="work",
                ),
            )
        post_resp = self.client.post(
            "/api/v1/calendar/events/",
            headers=headers_a,
            json={
                "client_id": deleted_cid,
                "title": "Direct HTTP Upsert Resurrection",
                "date": "2026-11-20",
                "start_time": "09:00 AM",
                "end_time": "10:00 AM",
                "duration_minutes": 60,
                "category": "work",
            },
        )
        self.assertEqual(post_resp.status_code, 409)

        # User B's event with the same client_id remains completely untouched (user isolation)
        self.db.expire_all()
        self.assertIsNotNone(self.db.query(CalendarEvent).filter(CalendarEvent.id == row_b.id).first())


if __name__ == "__main__":
    unittest.main()
