"""Stage 4.2B unit & regression tests for AI permissions, preferences, and provenance."""

import asyncio
import concurrent.futures
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from main import app
from app.ai.errors import PrivacyPolicyBlockedError
from app.ai.orchestrator import AIOrchestrator
from app.ai.privacy import PrivacyEngine
from app.ai.provenance import (
    TRUSTED_DOMAIN_TOOL_SOURCES,
    ToolMessageProvenance,
    mint_trusted_tool_message,
    mint_trusted_tool_result,
    verify_tool_message_provenance,
)
from app.ai.providers.base import MockProvider
from app.ai.providers.groq import GroqProvider
from app.ai.registry import ProviderRegistry
from app.ai.types import (
    AIMessage,
    AIToolCall,
    AIToolResult,
    ContextSource,
    NormalizedAIResponse,
    PrivacyLevel,
    UserPrivacyPermissions,
)
from app.api.v1.endpoints.ai import get_ai_orchestrator, get_user_privacy_permissions
from app.core.config import settings
from app.core.database import Base, get_db, set_sqlite_pragma
from app.core.security import hash_password
from app.models.ai_permission import UserAIPermission
from app.models.user import User
from app.models.user_preference import UserPreference
from app.services.ai_permission_service import (
    AI_PERMISSION_FIELDS,
    get_or_create_user_ai_permission,
    get_user_ai_permission,
    permission_record_to_privacy_permissions,
    resolve_user_privacy_permissions,
    update_user_ai_permissions,
)
from app.services.exceptions import DomainValidationError
from app.services.user_preference_service import (
    get_effective_user_timezone,
    get_or_create_user_preference,
    get_user_preference,
    resolve_user_date_range,
    update_user_timezone,
)

AI_ENV_KEYS = (
    "AI_ENABLED",
    "AI_DEFAULT_PROVIDER",
    "AI_DEFAULT_MODEL",
    "GROQ_API_KEY",
    "GROQ_ZDR_ENABLED",
    "ENVIRONMENT",
    "SECRET_KEY",
)


class _Stage42BDBTestCase(unittest.TestCase):
    """Shared in-memory SQLite + FastAPI TestClient harness."""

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

    def _login_headers(self, email: str, password: str = "StrongPass123!") -> dict[str, str]:
        resp = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": password},
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        token = resp.json()["access_token"]
        return {"Authorization": f"Bearer {token}"}


class TestStage42BPermissionPersistence(_Stage42BDBTestCase):
    def test_missing_permission_record_fails_closed(self):
        user = self._create_user("perm_missing@example.com")

        self.assertIsNone(get_user_ai_permission(self.db, user.id))
        perms = resolve_user_privacy_permissions(self.db, user.id)
        self.assertTrue(perms.allow_tasks_context)
        self.assertTrue(perms.allow_calendar_context)
        self.assertFalse(perms.allow_finance_context)
        self.assertTrue(perms.allow_private_notes)
        self.assertTrue(perms.allow_personal_context)

        none_perms = permission_record_to_privacy_permissions(None)
        self.assertEqual(none_perms, perms)

    def test_defaults_and_persistence_across_fresh_sessions(self):
        user = self._create_user("perm_persist@example.com")
        created = get_or_create_user_ai_permission(self.db, user.id)
        for field_name in AI_PERMISSION_FIELDS:
            expected = False if field_name == "allow_finance_context" else True
            self.assertIs(getattr(created, field_name), expected)

        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_tasks_context": True, "allow_calendar_context": True},
        )

        fresh_db = self.SessionLocal()
        try:
            loaded = get_user_ai_permission(fresh_db, user.id)
            self.assertIsNotNone(loaded)
            self.assertTrue(loaded.allow_tasks_context)
            self.assertTrue(loaded.allow_calendar_context)
            self.assertFalse(loaded.allow_finance_context)
            self.assertTrue(loaded.allow_private_notes)
            self.assertTrue(loaded.allow_personal_context)

            resolved = resolve_user_privacy_permissions(fresh_db, user.id)
            self.assertTrue(resolved.allow_tasks_context)
            self.assertTrue(resolved.allow_calendar_context)
            self.assertFalse(resolved.allow_finance_context)
            self.assertFalse(resolved.allow_private_notes)
            self.assertFalse(resolved.allow_personal_context)
        finally:
            fresh_db.close()

    def test_user_isolation(self):
        user_a = self._create_user("iso_a@example.com")
        user_b = self._create_user("iso_b@example.com")

        headers_a = self._login_headers("iso_a@example.com")
        headers_b = self._login_headers("iso_b@example.com")

        put_resp = self.client.put(
            "/api/v1/ai/permissions",
            headers=headers_a,
            json={
                "allow_tasks_context": True,
                "allow_calendar_context": True,
                "allow_finance_context": True,
                "allow_private_notes": True,
                "allow_personal_context": True,
            },
        )
        self.assertEqual(put_resp.status_code, 200, put_resp.text)

        get_b = self.client.get("/api/v1/ai/permissions", headers=headers_b)
        self.assertEqual(get_b.status_code, 200, get_b.text)
        body_b = get_b.json()
        for field_name in AI_PERMISSION_FIELDS:
            expected = False if field_name == "allow_finance_context" else True
            self.assertIs(body_b[field_name], expected)

        perms_b = resolve_user_privacy_permissions(self.db, user_b.id)
        self.assertTrue(perms_b.allow_tasks_context)
        self.assertTrue(perms_b.allow_calendar_context)
        self.assertFalse(perms_b.allow_finance_context)
        self.assertTrue(perms_b.allow_private_notes)
        self.assertTrue(perms_b.allow_personal_context)

        perms_a = resolve_user_privacy_permissions(self.db, user_a.id)
        self.assertTrue(perms_a.allow_tasks_context)
        self.assertTrue(perms_a.allow_calendar_context)

    def test_cascade_delete_when_user_removed(self):
        user = self._create_user("perm_cascade@example.com")
        user_id = user.id
        get_or_create_user_ai_permission(self.db, user_id)
        get_or_create_user_preference(self.db, user_id)

        self.db.delete(user)
        self.db.commit()

        self.assertIsNone(get_user_ai_permission(self.db, user_id))
        self.assertIsNone(get_user_preference(self.db, user_id))

    def test_concurrent_permission_creation_and_updates_single_row(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "concurrent_perms.db"
            file_engine = create_engine(
                f"sqlite:///{db_path}",
                connect_args={"check_same_thread": False, "timeout": 30},
            )
            event.listen(file_engine, "connect", set_sqlite_pragma)
            Base.metadata.create_all(bind=file_engine)
            FileSession = sessionmaker(autocommit=False, autoflush=False, bind=file_engine)

            seed = FileSession()
            user = User(
                email="concurrent_perm@example.com",
                full_name="Concurrent User",
                hashed_password=hash_password("StrongPass123!"),
                is_active=True,
            )
            seed.add(user)
            seed.commit()
            seed.refresh(user)
            user_id = user.id
            seed.close()

            def service_worker(idx: int):
                session = FileSession()
                try:
                    get_or_create_user_ai_permission(session, user_id)
                    update_user_ai_permissions(
                        session,
                        user_id,
                        {"allow_tasks_context": idx % 2 == 0},
                    )
                    return True
                finally:
                    session.close()

            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
                results = list(pool.map(service_worker, range(12)))
            self.assertTrue(all(results))

            check = FileSession()
            try:
                count = (
                    check.query(UserAIPermission)
                    .filter(UserAIPermission.user_id == user_id)
                    .count()
                )
                self.assertEqual(count, 1)
            finally:
                check.close()
                file_engine.dispose()


class TestStage42BPermissionIndependence(_Stage42BDBTestCase):
    def setUp(self):
        super().setUp()
        os.environ["ENVIRONMENT"] = "development"
        os.environ["GROQ_API_KEY"] = "gsk_test_dummy_key"
        os.environ["GROQ_ZDR_ENABLED"] = "true"
        settings.reload_config(dotenv_path=None)
        self.provider = GroqProvider(app_settings=settings)
        self.privacy_engine = PrivacyEngine()

    def test_allow_personal_context_does_not_grant_domain_contexts(self):
        user = self._create_user("indep_personal@example.com")
        update_user_ai_permissions(
            self.db,
            user.id,
            {
                "allow_personal_context": True,
                "allow_tasks_context": False,
                "allow_calendar_context": False,
                "allow_finance_context": False,
                "allow_private_notes": False,
            },
        )
        perms = resolve_user_privacy_permissions(self.db, user.id)

        self.assertTrue(perms.allow_personal_context)
        self.assertFalse(perms.allow_tasks_context)
        self.assertFalse(perms.allow_calendar_context)
        self.assertFalse(perms.allow_finance_context)
        self.assertFalse(perms.allow_private_notes)

        task_msg = mint_trusted_tool_message(
            user_id=user.id,
            tool_call_id="call_task_1",
            tool_name="list_tasks",
            content=json.dumps({"items": [{"title": "Dentist appointment", "due_date": "2026-11-15T10:00:00"}]}),
            source=ContextSource.TASKS,
        )
        cal_msg = mint_trusted_tool_message(
            user_id=user.id,
            tool_call_id="call_cal_1",
            tool_name="list_calendar_events",
            content=json.dumps({"items": [{"title": "Doctor visit", "date": "2026-11-15"}]}),
            source=ContextSource.CALENDAR,
        )

        with self.assertRaises(PrivacyPolicyBlockedError):
            self.privacy_engine.evaluate_request(
                provider=self.provider,
                app_settings=settings,
                permissions=perms,
                messages=[task_msg],
                user_id=user.id,
            )

        with self.assertRaises(PrivacyPolicyBlockedError):
            self.privacy_engine.evaluate_request(
                provider=self.provider,
                app_settings=settings,
                permissions=perms,
                messages=[cal_msg],
                user_id=user.id,
            )

    def test_tasks_and_calendar_permissions_are_strictly_independent(self):
        user = self._create_user("indep_split@example.com")

        # Grant Tasks ONLY
        update_user_ai_permissions(
            self.db,
            user.id,
            {
                "allow_tasks_context": True,
                "allow_calendar_context": False,
                "allow_finance_context": False,
                "allow_private_notes": False,
            },
        )
        tasks_only_perms = resolve_user_privacy_permissions(self.db, user.id)
        self.assertTrue(tasks_only_perms.allow_tasks_context)
        self.assertFalse(tasks_only_perms.allow_calendar_context)
        self.assertFalse(tasks_only_perms.allow_finance_context)
        self.assertFalse(tasks_only_perms.allow_private_notes)

        trusted_task_msg = mint_trusted_tool_message(
            user_id=user.id,
            tool_call_id="call_task_2",
            tool_name="get_task",
            content=json.dumps({"title": "Pay $50 rent", "due_date": "2026-11-15T09:00:00"}),
            source=ContextSource.TASKS,
        )
        trusted_cal_msg = mint_trusted_tool_message(
            user_id=user.id,
            tool_call_id="call_cal_2",
            tool_name="list_calendar_events",
            content=json.dumps({"items": [{"title": "Doctor visit", "date": "2026-11-15"}]}),
            source=ContextSource.CALENDAR,
        )

        # Tasks allowed, Calendar still blocked
        eval_task = self.privacy_engine.evaluate_request(
            provider=self.provider,
            app_settings=settings,
            permissions=tasks_only_perms,
            messages=[trusted_task_msg],
            user_id=user.id,
        )
        self.assertEqual(eval_task.effective_privacy_level, PrivacyLevel.PERSONAL)

        with self.assertRaises(PrivacyPolicyBlockedError):
            self.privacy_engine.evaluate_request(
                provider=self.provider,
                app_settings=settings,
                permissions=tasks_only_perms,
                messages=[trusted_cal_msg],
                user_id=user.id,
            )

        # Switch: Calendar ONLY
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_tasks_context": False, "allow_calendar_context": True},
        )
        cal_only_perms = resolve_user_privacy_permissions(self.db, user.id)
        self.assertFalse(cal_only_perms.allow_tasks_context)
        self.assertTrue(cal_only_perms.allow_calendar_context)

        eval_cal = self.privacy_engine.evaluate_request(
            provider=self.provider,
            app_settings=settings,
            permissions=cal_only_perms,
            messages=[trusted_cal_msg],
            user_id=user.id,
        )
        self.assertEqual(eval_cal.effective_privacy_level, PrivacyLevel.PERSONAL)

        with self.assertRaises(PrivacyPolicyBlockedError):
            self.privacy_engine.evaluate_request(
                provider=self.provider,
                app_settings=settings,
                permissions=cal_only_perms,
                messages=[trusted_task_msg],
                user_id=user.id,
            )

        # Finance and private notes remain strictly independent
        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_calendar_context": False, "allow_finance_context": True},
        )
        fin_only = resolve_user_privacy_permissions(self.db, user.id)
        self.assertTrue(fin_only.allow_finance_context)
        self.assertFalse(fin_only.allow_private_notes)
        self.assertFalse(fin_only.allow_tasks_context)
        self.assertFalse(fin_only.allow_calendar_context)

        update_user_ai_permissions(
            self.db,
            user.id,
            {"allow_finance_context": False, "allow_private_notes": True},
        )
        notes_only = resolve_user_privacy_permissions(self.db, user.id)
        self.assertTrue(notes_only.allow_private_notes)
        self.assertFalse(notes_only.allow_finance_context)
        self.assertFalse(notes_only.allow_tasks_context)
        self.assertFalse(notes_only.allow_calendar_context)


class TestStage42BAPISecurity(_Stage42BDBTestCase):
    def test_unauthenticated_and_invalid_tokens_rejected(self):
        for method, path in (
            ("GET", "/api/v1/ai/permissions"),
            ("PUT", "/api/v1/ai/permissions"),
            ("GET", "/api/v1/ai/preferences"),
            ("PUT", "/api/v1/ai/preferences"),
        ):
            res = self.client.request(method, path)
            self.assertEqual(res.status_code, 401, f"Expected 401 for {method} {path}")

            bad = self.client.request(
                method,
                path,
                headers={"Authorization": "Bearer invalid.jwt.token"},
            )
            self.assertEqual(bad.status_code, 401, f"Expected 401 on invalid token for {method} {path}")

    def test_permissions_validation_rejects_injection_and_non_booleans(self):
        other_user = self._create_user("sec_other@example.com")
        self._create_user("sec_perm@example.com")
        headers = self._login_headers("sec_perm@example.com")

        bad_payloads = [
            {},
            {"unknown_flag": True},
            {"user_id": other_user.id, "allow_tasks_context": True},
            {"id": 1, "allow_tasks_context": True},
            {"allow_tasks_context": "true"},
            {"allow_tasks_context": 1},
            {"allow_tasks_context": 0},
            {"allow_tasks_context": None},
        ]
        for payload in bad_payloads:
            res = self.client.put("/api/v1/ai/permissions", headers=headers, json=payload)
            self.assertEqual(res.status_code, 422, f"Expected 422 for payload {payload}: {res.text}")
            self.assertEqual(res.json().get("error_code"), "invalid_ai_request")

        # Verify targeted other user was completely untouched
        self.assertIsNone(get_user_ai_permission(self.db, other_user.id))

    def test_preferences_validation_rejects_injection_and_bad_timezones(self):
        self._create_user("sec_pref@example.com")
        headers = self._login_headers("sec_pref@example.com")

        bad_payloads = [
            {},
            {"user_id": 1, "timezone": "Africa/Lagos"},
            {"extra_field": "abc", "timezone": "UTC"},
            {"timezone": ""},
            {"timezone": "   "},
            {"timezone": "Mars/Olympus"},
            {"timezone": "localtime"},
            {"timezone": "posixrules"},
            {"timezone": "../UTC"},
            {"timezone": 123},
        ]
        for payload in bad_payloads:
            res = self.client.put("/api/v1/ai/preferences", headers=headers, json=payload)
            self.assertEqual(res.status_code, 422, f"Expected 422 for payload {payload}: {res.text}")
            self.assertEqual(res.json().get("error_code"), "invalid_ai_request")

    def test_chat_endpoint_remains_fail_closed_even_after_permissions_granted(self):
        self._create_user("chat_failclosed@example.com")
        headers = self._login_headers("chat_failclosed@example.com")

        # Grant all persisted permissions via API
        put_res = self.client.put(
            "/api/v1/ai/permissions",
            headers=headers,
            json={
                "allow_tasks_context": True,
                "allow_calendar_context": True,
                "allow_finance_context": True,
                "allow_private_notes": True,
                "allow_personal_context": True,
            },
        )
        self.assertEqual(put_res.status_code, 200, put_res.text)

        # Fail-closed baseline helper must STILL return all False in Stage 4.2B
        default_perms = get_user_privacy_permissions()
        self.assertFalse(default_perms.allow_tasks_context)
        self.assertFalse(default_perms.allow_calendar_context)
        self.assertFalse(default_perms.allow_finance_context)
        self.assertFalse(default_perms.allow_private_notes)
        self.assertFalse(default_perms.allow_personal_context)

        # Client attempts to override timezone or request context_scopes on /chat
        res_tz = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={"message": "Hello", "timezone": "Africa/Lagos"},
        )
        self.assertEqual(res_tz.status_code, 422, res_tz.text)
        self.assertEqual(res_tz.json().get("error_code"), "invalid_ai_request")

        os.environ["ENVIRONMENT"] = "development"
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        settings.reload_config(dotenv_path=None)

        mock_provider = MockProvider(
            scripted_outcomes=[
                lambda req: NormalizedAIResponse(
                    request_id="ai-safe",
                    provider="mock",
                    model="mock-calm-v1",
                    content="Ordinary response",
                    finish_reason="stop",
                    privacy_level=req.privacy_level,
                )
            ]
        )
        test_registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": mock_provider},
        )
        test_orch = AIOrchestrator(app_settings=settings, registry=test_registry)
        app.dependency_overrides[get_ai_orchestrator] = lambda: test_orch

        # Stage 4.2D activates persisted Tasks/Calendar consent on /api/v1/ai/chat,
        # while Level 3 Finance/Private Notes remain strictly blocked even when persisted.
        res_scope = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={"message": "List my tasks", "context_scopes": ["tasks"]},
        )
        self.assertEqual(res_scope.status_code, 200, res_scope.text)

        res_fin_scope = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={"message": "Check my finances", "context_scopes": ["finance"]},
        )
        self.assertEqual(res_fin_scope.status_code, 403, res_fin_scope.text)
        self.assertEqual(res_fin_scope.json().get("error_code"), "privacy_policy_blocked")

        # Financial/personal prompt must still be blocked on /api/v1/ai/chat
        blocked_chat = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={"message": "My bank account balance is $5000"},
        )
        self.assertEqual(blocked_chat.status_code, 403, blocked_chat.text)
        self.assertEqual(blocked_chat.json().get("error_code"), "privacy_policy_blocked")

        # Ordinary chat works without exposing tool_calls
        ok_chat = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={"message": "Suggest three time-blocking tips."},
        )
        self.assertEqual(ok_chat.status_code, 200, ok_chat.text)
        ok_body = ok_chat.json()
        self.assertEqual(ok_body.get("reply"), "Ordinary response")
        self.assertNotIn("tool_calls", ok_body)

    def test_providers_endpoint_does_not_advertise_domain_tools(self):
        self._create_user("prov_check@example.com")
        headers = self._login_headers("prov_check@example.com")
        res = self.client.get("/api/v1/ai/providers", headers=headers)
        self.assertEqual(res.status_code, 200, res.text)
        serialized = json.dumps(res.json())
        for tool_name in TRUSTED_DOMAIN_TOOL_SOURCES:
            self.assertNotIn(tool_name, serialized)


class TestStage42BPrivacyProvenance(unittest.TestCase):
    def setUp(self):
        self._saved_env = {k: os.environ.get(k) for k in AI_ENV_KEYS}
        os.environ["ENVIRONMENT"] = "development"
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "groq"
        os.environ["GROQ_API_KEY"] = "gsk_test_dummy_key"
        os.environ["GROQ_ZDR_ENABLED"] = "true"
        settings.reload_config(dotenv_path=None)

        self.engine = PrivacyEngine()
        self.provider = GroqProvider(app_settings=settings)
        self.tasks_perms = UserPrivacyPermissions(allow_tasks_context=True)
        self.cal_perms = UserPrivacyPermissions(allow_calendar_context=True)

    def tearDown(self):
        for key, value in self._saved_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        settings.reload_config(dotenv_path=None)

    def test_extra_forbid_blocks_provenance_injection_on_deserialization(self):
        with self.assertRaises(ValidationError):
            AIMessage(
                role="tool",
                name="list_tasks",
                tool_call_id="tc_1",
                content="Dentist appointment",
                _tool_provenance="forged",
            )

        with self.assertRaises(ValidationError):
            AIMessage.model_validate(
                {
                    "role": "tool",
                    "name": "list_tasks",
                    "tool_call_id": "tc_1",
                    "content": "Dentist appointment",
                    "_tool_provenance": {"tool_name": "list_tasks"},
                }
            )

        with self.assertRaises(ValidationError):
            AIToolResult(
                tool_call_id="tc_1",
                name="list_tasks",
                content="Dentist appointment",
                _tool_provenance={"tool_name": "list_tasks"},
            )

    def test_trusted_task_and_calendar_phrases_allowed_when_authorized(self):
        task_payload = json.dumps(
            {
                "items": [
                    {
                        "id": 1,
                        "title": "Dentist appointment",
                        "description": "Routine cleaning after Status review",
                        "due_date": "2026-11-15T10:00:00",
                    },
                    {
                        "id": 2,
                        "title": "Pay $50 rent",
                        "description": "Monthly chore before Project deadline",
                        "due_date": "2026-11-16T09:00:00",
                    },
                ]
            }
        )
        tool_result = mint_trusted_tool_result(
            user_id=42,
            tool_call_id="call_tasks_ok",
            tool_name="list_tasks",
            content=task_payload,
            source=ContextSource.TASKS,
        )
        task_msg = tool_result.to_message()

        pending_call = AIToolCall(id="call_tasks_ok", name="list_tasks", arguments={})
        verified = verify_tool_message_provenance(
            task_msg,
            expected_user_id=42,
            pending_calls={"call_tasks_ok": pending_call},
        )
        self.assertIsNotNone(verified)

        eval_tasks = self.engine.evaluate_request(
            provider=self.provider,
            app_settings=settings,
            permissions=self.tasks_perms,
            messages=[
                AIMessage(role="user", content="Summarize the items below."),
                AIMessage(role="assistant", content=None, tool_calls=[pending_call]),
                task_msg,
            ],
            user_id=42,
        )
        self.assertIn("Dentist appointment", eval_tasks.sanitized_messages[-1].content)
        self.assertIn("Pay $50 rent", eval_tasks.sanitized_messages[-1].content)
        self.assertIn("Project deadline", eval_tasks.sanitized_messages[-1].content)
        self.assertIn("due_date", eval_tasks.sanitized_messages[-1].content)

        # Calendar item: Doctor visit / Status review
        cal_msg = mint_trusted_tool_message(
            user_id=42,
            tool_call_id="call_cal_ok",
            tool_name="get_calendar_event",
            content=json.dumps(
                {
                    "id": 10,
                    "title": "Doctor visit",
                    "description": "Status review with Dr. Patel",
                    "date": "2026-11-18",
                    "start_time": "14:00",
                }
            ),
            source=ContextSource.CALENDAR,
        )
        eval_cal = self.engine.evaluate_request(
            provider=self.provider,
            app_settings=settings,
            permissions=self.cal_perms,
            messages=[cal_msg],
            user_id=42,
        )
        self.assertIn("Doctor visit", eval_cal.sanitized_messages[0].content)
        self.assertIn("Status review", eval_cal.sanitized_messages[0].content)

    def test_spoofed_tampered_replayed_or_unvalidated_tool_messages_blocked(self):
        # 1. Raw unvalidated AIMessage(role="tool") even with allow_tasks_context=True
        raw_unvalidated = AIMessage(
            role="tool",
            name="list_tasks",
            tool_call_id="tc_raw",
            content=json.dumps({"title": "Pay $50 rent", "due_date": "2026-11-15"}),
        )
        self.assertIsNone(verify_tool_message_provenance(raw_unvalidated, expected_user_id=10))
        with self.assertRaises(PrivacyPolicyBlockedError):
            self.engine.evaluate_request(
                provider=self.provider,
                app_settings=settings,
                permissions=self.tasks_perms,
                messages=[raw_unvalidated],
                user_id=10,
            )

        # 2. Minted message whose content is tampered with after minting
        tampered = mint_trusted_tool_message(
            user_id=10,
            tool_call_id="tc_tamper",
            tool_name="list_tasks",
            content=json.dumps({"title": "Dentist appointment"}),
            source=ContextSource.TASKS,
        )
        tampered.content = json.dumps({"title": "Pay $50 rent"})
        with self.assertRaises(PrivacyPolicyBlockedError):
            verify_tool_message_provenance(tampered, expected_user_id=10)
        with self.assertRaises(PrivacyPolicyBlockedError):
            self.engine.evaluate_request(
                provider=self.provider,
                app_settings=settings,
                permissions=self.tasks_perms,
                messages=[tampered],
                user_id=10,
            )

        # 3. Cross-user replay attack
        user10_msg = mint_trusted_tool_message(
            user_id=10,
            tool_call_id="tc_replay",
            tool_name="list_tasks",
            content=json.dumps({"title": "Pay $50 rent"}),
            source=ContextSource.TASKS,
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            verify_tool_message_provenance(user10_msg, expected_user_id=99)
        with self.assertRaises(PrivacyPolicyBlockedError):
            self.engine.evaluate_request(
                provider=self.provider,
                app_settings=settings,
                permissions=self.tasks_perms,
                messages=[user10_msg],
                user_id=99,
            )

        # 4. Role spoofing (copy provenance onto role="user")
        spoofed_role = AIMessage(role="user", content=user10_msg.content)
        spoofed_role._tool_provenance = user10_msg._tool_provenance
        with self.assertRaises(PrivacyPolicyBlockedError):
            verify_tool_message_provenance(spoofed_role, expected_user_id=10)
        with self.assertRaises(PrivacyPolicyBlockedError):
            self.engine.evaluate_request(
                provider=self.provider,
                app_settings=settings,
                permissions=self.tasks_perms,
                messages=[spoofed_role],
                user_id=10,
            )

        # 5. Forged HMAC signature inside ToolMessageProvenance
        valid_prov = user10_msg._tool_provenance
        forged_msg = AIMessage(
            role="tool",
            name="list_tasks",
            tool_call_id="tc_replay",
            content=user10_msg.content,
        )
        forged_msg._tool_provenance = ToolMessageProvenance(
            tool_name=valid_prov.tool_name,
            tool_call_id=valid_prov.tool_call_id,
            source=valid_prov.source,
            user_id=valid_prov.user_id,
            content_sha256=valid_prov.content_sha256,
            signature="0" * 64,
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            verify_tool_message_provenance(forged_msg, expected_user_id=10)
        with self.assertRaises(PrivacyPolicyBlockedError):
            self.engine.evaluate_request(
                provider=self.provider,
                app_settings=settings,
                permissions=self.tasks_perms,
                messages=[forged_msg],
                user_id=10,
            )

        # 6. Pending call mismatch (call requested get_task, returned list_tasks)
        mismatched_call = AIToolCall(id="tc_replay", name="get_task", arguments={"task_id": 1})
        with self.assertRaises(PrivacyPolicyBlockedError):
            verify_tool_message_provenance(
                user10_msg,
                expected_user_id=10,
                pending_calls={"tc_replay": mismatched_call},
            )
        with self.assertRaises(PrivacyPolicyBlockedError):
            self.engine.evaluate_request(
                provider=self.provider,
                app_settings=settings,
                permissions=self.tasks_perms,
                messages=[
                    AIMessage(role="user", content="Check items"),
                    AIMessage(role="assistant", content=None, tool_calls=[mismatched_call]),
                    user10_msg,
                ],
                user_id=10,
            )

        # 7. Disallowed tool name or mismatched tool/source rejected at minting time
        with self.assertRaises(PrivacyPolicyBlockedError):
            mint_trusted_tool_message(
                user_id=10,
                tool_call_id="tc_bad",
                tool_name="create_task",
                content="Dentist appointment",
                source=ContextSource.TASKS,
            )

        with self.assertRaises(PrivacyPolicyBlockedError):
            mint_trusted_tool_message(
                user_id=10,
                tool_call_id="tc_mismatch",
                tool_name="list_tasks",
                content="Doctor visit",
                source=ContextSource.CALENDAR,
            )

    def test_pii_secrets_finance_private_notes_and_ephemeral_still_enforced_in_trusted_output(self):
        # Contact PII inside trusted output still blocks when allow_personal_context=False
        pii_task = mint_trusted_tool_message(
            user_id=7,
            tool_call_id="tc_pii",
            tool_name="get_task",
            content=json.dumps(
                {
                    "title": "Call clinic",
                    "description": "Email alice@example.com or call 555-234-5678",
                }
            ),
            source=ContextSource.TASKS,
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            self.engine.evaluate_request(
                provider=self.provider,
                app_settings=settings,
                permissions=self.tasks_perms,
                messages=[pii_task],
                user_id=7,
            )

        # Even when BOTH allow_tasks_context and allow_personal_context are granted, PII is redacted
        eval_pii = self.engine.evaluate_request(
            provider=self.provider,
            app_settings=settings,
            permissions=UserPrivacyPermissions(
                allow_tasks_context=True,
                allow_personal_context=True,
            ),
            messages=[pii_task],
            user_id=7,
        )
        sanitized_text = eval_pii.sanitized_messages[0].content
        self.assertNotIn("alice@example.com", sanitized_text)
        self.assertNotIn("555-234-5678", sanitized_text)

        # Level 3 secrets / credentials / SSN / finance / private notes must STILL be blocked
        # even when both allow_tasks_context and allow_personal_context are True
        both_perms = UserPrivacyPermissions(
            allow_tasks_context=True,
            allow_personal_context=True,
        )
        for secret_text in (
            json.dumps({"title": "Tax task", "description": "SSN 123-45-6789"}),
            json.dumps({"title": "API task", "description": "Use key sk-proj-abcdefghijklmnopqrstuvwxyz123456"}),
            json.dumps({"title": "Balance", "account_number": "1234567890", "balance": 5000}),
            json.dumps({"title": "Finance", "description": "My bank account balance is $5000"}),
            json.dumps({"title": "Private item", "is_private_note": True, "note": "private note secret"}),
        ):
            secret_msg = mint_trusted_tool_message(
                user_id=7,
                tool_call_id="tc_secret",
                tool_name="get_task",
                content=secret_text,
                source=ContextSource.TASKS,
            )
            with self.assertRaises(PrivacyPolicyBlockedError, msg=f"Should block: {secret_text}"):
                self.engine.evaluate_request(
                    provider=self.provider,
                    app_settings=settings,
                    permissions=both_perms,
                    messages=[secret_msg],
                    user_id=7,
                )

        # Ephemeral mode strictly blocks trusted personal tool outputs
        normal_task = mint_trusted_tool_message(
            user_id=7,
            tool_call_id="tc_eph",
            tool_name="list_tasks",
            content=json.dumps({"items": [{"title": "Dentist appointment"}]}),
            source=ContextSource.TASKS,
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            self.engine.evaluate_request(
                provider=self.provider,
                app_settings=settings,
                permissions=UserPrivacyPermissions(
                    allow_tasks_context=True,
                    ephemeral_mode=True,
                ),
                messages=[normal_task],
                user_id=7,
            )

    def test_orchestrator_forwards_user_id_to_privacy_engine(self):
        mock_provider = MockProvider(
            allow_personal=True,
            configured_zdr_flag=True,
            provider_account_zdr_verified=True,
            supports_tool_calling=True,
            scripted_outcomes=[
                lambda _req: NormalizedAIResponse(
                    request_id="ai-safe-orch",
                    provider="mock",
                    model="mock-calm-v1",
                    content="Safe answer",
                    finish_reason="stop",
                    privacy_level=PrivacyLevel.PERSONAL,
                )
            ],
        )
        registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": mock_provider},
        )
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        settings.reload_config(dotenv_path=None)
        orchestrator = AIOrchestrator(app_settings=settings, registry=registry)

        user_task_msg = mint_trusted_tool_message(
            user_id=10,
            tool_call_id="tc_orch",
            tool_name="list_tasks",
            content=json.dumps({"title": "Dentist appointment", "due_date": "2026-11-15T10:00:00"}),
            source=ContextSource.TASKS,
        )
        messages = [
            AIMessage(role="user", content="Summarize the items below."),
            AIMessage(
                role="assistant",
                content=None,
                tool_calls=[AIToolCall(id="tc_orch", name="list_tasks", arguments={})],
            ),
            user_task_msg,
        ]

        # Matching user_id succeeds when allow_tasks_context=True
        resp = asyncio.run(
            orchestrator.complete_chat(
                user_id=10,
                messages=messages,
                permissions=UserPrivacyPermissions(allow_tasks_context=True),
            )
        )
        self.assertEqual(resp.content, "Safe answer")

        # Cross-user invocation blocks even when permissions allow_tasks_context=True
        with self.assertRaises(PrivacyPolicyBlockedError):
            asyncio.run(
                orchestrator.complete_chat(
                    user_id=99,
                    messages=messages,
                    permissions=UserPrivacyPermissions(allow_tasks_context=True),
                )
            )


class TestStage42BTimezonePreferences(_Stage42BDBTestCase):
    def test_default_utc_fallback_is_read_only(self):
        user = self._create_user("tz_default@example.com")
        headers = self._login_headers("tz_default@example.com")

        res = self.client.get("/api/v1/ai/preferences", headers=headers)
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertEqual(body["timezone"], "UTC")
        self.assertIsNone(body["updated_at"])

        # GET did not implicitly write a row
        self.assertIsNone(get_user_preference(self.db, user.id))
        self.assertEqual(get_effective_user_timezone(self.db, user.id), "UTC")

    def test_update_timezone_persists_and_drives_midnight_rollover(self):
        user = self._create_user("tz_lagos@example.com")
        headers = self._login_headers("tz_lagos@example.com")

        # 23:30 UTC on 2026-11-13 is still 2026-11-13 in UTC
        ref_utc = datetime(2026, 11, 13, 23, 30, 0, tzinfo=timezone.utc)
        utc_range = resolve_user_date_range(self.db, user.id, "today", reference_utc=ref_utc)
        self.assertEqual(utc_range.timezone, "UTC")
        self.assertEqual(utc_range.start_date, "2026-11-13")

        # Set persisted user timezone to Africa/Lagos (UTC+1 -> 00:30 on 2026-11-14)
        put_res = self.client.put(
            "/api/v1/ai/preferences",
            headers=headers,
            json={"timezone": "Africa/Lagos"},
        )
        self.assertEqual(put_res.status_code, 200, put_res.text)
        self.assertEqual(put_res.json()["timezone"], "Africa/Lagos")
        self.assertIsNotNone(put_res.json()["updated_at"])

        # Fresh session observes persisted timezone and computes local date rollover
        fresh_db = self.SessionLocal()
        try:
            self.assertEqual(get_effective_user_timezone(fresh_db, user.id), "Africa/Lagos")
            lagos_range = resolve_user_date_range(fresh_db, user.id, "today", reference_utc=ref_utc)
            self.assertEqual(lagos_range.timezone, "Africa/Lagos")
            self.assertEqual(lagos_range.start_date, "2026-11-14")
        finally:
            fresh_db.close()

    def test_invalid_timezone_rejected_in_service(self):
        user = self._create_user("tz_bad@example.com")
        for bad in ("", "   ", "Mars/Olympus", "localtime", "posixrules", "../UTC"):
            with self.assertRaises(DomainValidationError, msg=f"Should reject {bad!r}"):
                update_user_timezone(self.db, user.id, bad)

    def test_concurrent_preference_updates_single_row(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "concurrent_prefs.db"
            file_engine = create_engine(
                f"sqlite:///{db_path}",
                connect_args={"check_same_thread": False, "timeout": 30},
            )
            event.listen(file_engine, "connect", set_sqlite_pragma)
            Base.metadata.create_all(bind=file_engine)
            FileSession = sessionmaker(autocommit=False, autoflush=False, bind=file_engine)

            seed = FileSession()
            user = User(
                email="concurrent_pref@example.com",
                full_name="Concurrent Pref User",
                hashed_password=hash_password("StrongPass123!"),
                is_active=True,
            )
            seed.add(user)
            seed.commit()
            seed.refresh(user)
            user_id = user.id
            seed.close()

            zones = ("UTC", "Africa/Lagos", "America/New_York", "Europe/London")

            def worker(idx: int):
                session = FileSession()
                try:
                    update_user_timezone(session, user_id, zones[idx % len(zones)])
                    return True
                finally:
                    session.close()

            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
                results = list(pool.map(worker, range(12)))
            self.assertTrue(all(results))

            check = FileSession()
            try:
                count = (
                    check.query(UserPreference)
                    .filter(UserPreference.user_id == user_id)
                    .count()
                )
                self.assertEqual(count, 1)
            finally:
                check.close()
                file_engine.dispose()


class TestStage42BAlembicMigration(unittest.TestCase):
    def test_upgrade_and_downgrade_preserves_existing_data_with_no_auto_grants(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "stage42b_mig.db"
            alembic_cfg = Config(str(backend_dir / "alembic.ini"))
            alembic_cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path}")

            # 1. Build schema at pre-Stage 4.2B head (a0c23302c1e8)
            command.upgrade(alembic_cfg, "a0c23302c1e8")

            # 2. Seed pre-migration user, task, and calendar event
            conn = sqlite3.connect(db_path)
            conn.row_factory = sqlite3.Row
            cur = conn.cursor()
            cur.execute(
                "INSERT INTO users (email, full_name, hashed_password, is_active, created_at) "
                "VALUES ('existing@lifeos.dev', 'Existing User', 'hashedpw', 1, datetime('now'))"
            )
            existing_user_id = cur.lastrowid
            cur.execute(
                "INSERT INTO tasks (user_id, client_id, title, priority, category, is_completed, created_at) "
                "VALUES (?, 'cli-task-1', 'Existing Task', 'high', 'Work', 0, datetime('now'))",
                (existing_user_id,),
            )
            cur.execute(
                "INSERT INTO calendar_events (user_id, client_id, title, date, start_time, end_time, category, has_video_call, is_deep_work, focus_mode_on, is_tennis_habit, created_at, updated_at) "
                "VALUES (?, 'cli-cal-1', 'Existing Event', '2026-11-15', '10:00', '11:00', 'Work', 0, 0, 0, 0, datetime('now'), datetime('now'))",
                (existing_user_id,),
            )
            conn.commit()
            conn.close()

            # 3. Run Stage 4.2B migration to head (0e4ad582580b)
            command.upgrade(alembic_cfg, "head")

            conn = sqlite3.connect(db_path)
            conn.row_factory = sqlite3.Row
            cur = conn.cursor()

            # Existing rows preserved intact
            user_row = cur.execute("SELECT * FROM users WHERE id = ?", (existing_user_id,)).fetchone()
            self.assertEqual(user_row["email"], "existing@lifeos.dev")
            task_row = cur.execute("SELECT * FROM tasks WHERE user_id = ?", (existing_user_id,)).fetchone()
            self.assertEqual(task_row["title"], "Existing Task")
            cal_row = cur.execute(
                "SELECT * FROM calendar_events WHERE user_id = ?", (existing_user_id,)
            ).fetchone()
            self.assertEqual(cal_row["title"], "Existing Event")

            # New tables exist and NO automatic permissions were granted
            tables = {
                row["name"]
                for row in cur.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()
            }
            self.assertIn("user_ai_permissions", tables)
            self.assertIn("user_preferences", tables)
            self.assertEqual(cur.execute("SELECT COUNT(*) FROM user_ai_permissions").fetchone()[0], 0)
            self.assertEqual(cur.execute("SELECT COUNT(*) FROM user_preferences").fetchone()[0], 0)

            # Server defaults work and uniqueness per user is enforced
            cur.execute(
                "INSERT INTO user_ai_permissions (user_id, created_at, updated_at) "
                "VALUES (?, datetime('now'), datetime('now'))",
                (existing_user_id,),
            )
            perm_row = cur.execute(
                "SELECT * FROM user_ai_permissions WHERE user_id = ?",
                (existing_user_id,),
            ).fetchone()
            for col in AI_PERMISSION_FIELDS:
                self.assertEqual(perm_row[col], 0)

            with self.assertRaises(sqlite3.IntegrityError):
                cur.execute(
                    "INSERT INTO user_ai_permissions (user_id, created_at, updated_at) "
                    "VALUES (?, datetime('now'), datetime('now'))",
                    (existing_user_id,),
                )

            cur.execute(
                "INSERT INTO user_preferences (user_id, created_at, updated_at) "
                "VALUES (?, datetime('now'), datetime('now'))",
                (existing_user_id,),
            )
            pref_row = cur.execute(
                "SELECT * FROM user_preferences WHERE user_id = ?",
                (existing_user_id,),
            ).fetchone()
            self.assertEqual(pref_row["timezone"], "UTC")

            with self.assertRaises(sqlite3.IntegrityError):
                cur.execute(
                    "INSERT INTO user_preferences (user_id, created_at, updated_at) "
                    "VALUES (?, datetime('now'), datetime('now'))",
                    (existing_user_id,),
                )

            conn.commit()
            conn.close()

            # 4. Downgrade back to a0c23302c1e8 cleanly removes new tables while keeping user data
            command.downgrade(alembic_cfg, "a0c23302c1e8")

            conn = sqlite3.connect(db_path)
            conn.row_factory = sqlite3.Row
            cur = conn.cursor()
            tables_after = {
                row["name"]
                for row in cur.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()
            }
            self.assertNotIn("user_ai_permissions", tables_after)
            self.assertNotIn("user_preferences", tables_after)
            self.assertEqual(
                cur.execute("SELECT COUNT(*) FROM users WHERE id = ?", (existing_user_id,)).fetchone()[0],
                1,
            )
            conn.close()


if __name__ == "__main__":
    unittest.main()
