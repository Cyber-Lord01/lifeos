from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

# Ensure backend root is importable
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from main import app
from app.ai.errors import (
    AIActionConflictError,
    AIActionExpiredError,
    AIActionNotFoundError,
    InvalidAIRequestError,
    PrivacyPolicyBlockedError,
)
from app.ai.tools.registry import DEFAULT_TOOL_REGISTRY
from app.ai.types import (
    RuntimePrivacyRestrictions,
    UserPrivacyPermissions,
    intersect_privacy_permissions,
)
from app.core.database import Base, get_db, set_sqlite_pragma
from app.models.ai_action_confirmation import (
    ACTION_STATUS_CANCELLED,
    ACTION_STATUS_EXECUTED,
    ACTION_STATUS_EXECUTING,
    ACTION_STATUS_EXPIRED,
    ACTION_STATUS_PENDING,
    AIActionConfirmation,
    utc_now,
)
from app.models.ai_permission import UserAIPermission
from app.models.task import Task
from app.models.user import User
from app.services import ai_action_service, ai_permission_service, task_service


class TestAIActionConfirmations(unittest.TestCase):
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

        self.user_a_id, self.user_a_headers = self._register_and_login(
            "m1_user_a@example.com", "User A"
        )
        self.user_b_id, self.user_b_headers = self._register_and_login(
            "m1_user_b@example.com", "User B"
        )

    def tearDown(self):
        Base.metadata.drop_all(bind=self.test_engine)
        app.dependency_overrides.clear()

    def _register_and_login(self, email: str, full_name: str):
        reg = self.client.post(
            "/api/v1/auth/register",
            json={
                "email": email,
                "full_name": full_name,
                "password": "Password123!",
            },
        )
        self.assertIn(reg.status_code, (200, 201))
        login_res = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "Password123!"},
        )
        self.assertEqual(login_res.status_code, 200)
        token = login_res.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        with self.TestingSessionLocal() as db:
            user = db.query(User).filter(User.email == email).first()
            self.assertIsNotNone(user)
            user_id = user.id
        return user_id, headers

    def _enable_tasks_write(self, headers=None, *, value: bool = True):
        target_headers = headers or self.user_a_headers
        res = self.client.put(
            "/api/v1/ai/permissions",
            headers=target_headers,
            json={"allow_tasks_write": value},
        )
        self.assertEqual(res.status_code, 200)
        return res.json()

    def _create_pending_action(
        self,
        user_id: int,
        payload=None,
        *,
        expires_in_minutes: int = 10,
        check_permission: bool = True,
    ) -> AIActionConfirmation:
        with self.TestingSessionLocal() as db:
            return ai_action_service.create_pending_task_confirmation(
                db,
                user_id,
                payload or {"title": "Prepare M1 security review"},
                expires_in_minutes=expires_in_minutes,
                check_permission=check_permission,
                commit=True,
            )

    # ------------------------------------------------------------------
    # 1. Permission Separation, Defaults, Runtime Intersection & M1 Scope
    # ------------------------------------------------------------------

    def test_permissions_default_fail_closed_and_independent_read_write(self):
        initial = self.client.get("/api/v1/ai/permissions", headers=self.user_a_headers)
        self.assertEqual(initial.status_code, 200)
        body = initial.json()
        self.assertFalse(body["allow_finance_context"])

        # Explicitly disabling both read and write, then enabling read context does NOT grant task write permission.
        disabled = self.client.put(
            "/api/v1/ai/permissions",
            headers=self.user_a_headers,
            json={
                "allow_tasks_context": False,
                "allow_tasks_write": False,
                "allow_calendar_context": False,
                "allow_calendar_write": False,
                "allow_personal_context": False,
                "allow_finance_context": False,
            },
        )
        self.assertEqual(disabled.status_code, 200)
        read_only = self.client.put(
            "/api/v1/ai/permissions",
            headers=self.user_a_headers,
            json={"allow_tasks_context": True},
        )
        self.assertEqual(read_only.status_code, 200)
        self.assertTrue(read_only.json()["allow_tasks_context"])
        self.assertFalse(read_only.json()["allow_tasks_write"])

        # Enabling ONLY read for User A does NOT expose write proposal tool.
        # Enabling ONLY write for User B exposes task-write tools (not read tools).
        write_only = self.client.put(
            "/api/v1/ai/permissions",
            headers=self.user_b_headers,
            json={
                "allow_tasks_context": False,
                "allow_tasks_write": True,
                "allow_calendar_context": False,
                "allow_calendar_write": False,
                "allow_personal_context": False,
                "allow_finance_context": False,
            },
        )
        self.assertEqual(write_only.status_code, 200)
        self.assertTrue(write_only.json()["allow_tasks_write"])
        self.assertFalse(write_only.json()["allow_tasks_context"])

        with self.TestingSessionLocal() as db:
            resolved_a = ai_permission_service.resolve_effective_privacy_permissions(
                db, self.user_a_id
            )
            self.assertEqual(
                [d.name for d in DEFAULT_TOOL_REGISTRY.list_permitted_definitions(resolved_a)],
                ["list_tasks", "get_task"],
            )
            resolved_b = ai_permission_service.resolve_effective_privacy_permissions(
                db, self.user_b_id
            )
            self.assertTrue(resolved_b.allow_tasks_write)
            self.assertFalse(resolved_b.allow_tasks_context)
            self.assertEqual(
                [d.name for d in DEFAULT_TOOL_REGISTRY.list_permitted_definitions(resolved_b)],
                ["prepare_task_composer", "propose_create_task"],
            )

        # Registry includes all 16 approved Copilot tools.
        self.assertEqual(
            DEFAULT_TOOL_REGISTRY.list_names(),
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

    def test_permissions_validation_and_runtime_ephemeral_narrowing(self):
        for bad_val in ("true", 1, 0, None, []):
            res = self.client.put(
                "/api/v1/ai/permissions",
                headers=self.user_a_headers,
                json={"allow_tasks_write": bad_val},
            )
            self.assertEqual(res.status_code, 422)
            self.assertEqual(res.json()["error_code"], "invalid_ai_request")

        persisted = UserPrivacyPermissions(allow_tasks_write=True)
        ephemeral = intersect_privacy_permissions(
            persisted,
            runtime_restrictions=RuntimePrivacyRestrictions(ephemeral_mode=True),
        )
        self.assertFalse(ephemeral.allow_tasks_write)

        narrowed = intersect_privacy_permissions(
            persisted,
            runtime_restrictions=RuntimePrivacyRestrictions(allow_tasks_write=False),
        )
        self.assertFalse(narrowed.allow_tasks_write)

        widened_attempt = intersect_privacy_permissions(
            UserPrivacyPermissions(allow_tasks_write=False),
            runtime_restrictions=RuntimePrivacyRestrictions(allow_tasks_write=True),
        )
        self.assertFalse(widened_attempt.allow_tasks_write)

        with self.TestingSessionLocal() as db:
            created = ai_permission_service.get_or_create_user_ai_permission(
                db, self.user_a_id
            )
            self.assertFalse(created.allow_finance_context)

    # ------------------------------------------------------------------
    # 2. Proposal Creation & Schema/Hash/DB Constraint Enforcement
    # ------------------------------------------------------------------

    def test_proposal_creation_fail_closed_validation_and_hashing(self):
        # Permission explicitly disabled -> proposal creation blocked.
        self._enable_tasks_write(self.user_a_headers, value=False)
        with self.TestingSessionLocal() as db:
            with self.assertRaises(PrivacyPolicyBlockedError):
                ai_action_service.create_pending_task_confirmation(
                    db, self.user_a_id, {"title": "Blocked proposal"}
                )

        self._enable_tasks_write(self.user_a_headers, value=True)

        with self.TestingSessionLocal() as db:
            with self.assertRaises(InvalidAIRequestError):
                ai_action_service.create_pending_task_confirmation(
                    db,
                    self.user_a_id,
                    {"title": "Bad type"},
                    action_type="delete_task",
                )

            for forbidden_field, forbidden_val in (
                ("client_id", "client-injected-id"),
                ("user_id", self.user_b_id),
                ("id", 999),
                ("is_completed", True),
                ("completed_at", "2026-11-14T10:00:00Z"),
                ("unknown_extra", "abc"),
                ("title", "   "),
            ):
                payload = {"title": "Valid base title"}
                payload[forbidden_field] = forbidden_val
                with self.assertRaises(InvalidAIRequestError):
                    ai_action_service.create_pending_task_confirmation(
                        db, self.user_a_id, payload
                    )

        first = self._create_pending_action(
            self.user_a_id, {"title": "  Canonicalize   task title  ", "priority": "HIGH"}
        )
        second = self._create_pending_action(
            self.user_a_id, {"title": "Canonicalize   task title", "priority": "high"}
        )

        self.assertTrue(first.action_id.startswith("act_"))
        self.assertGreater(len(first.action_id), 25)
        self.assertLessEqual(len(first.action_id), 64)
        self.assertNotEqual(first.action_id, second.action_id)
        self.assertEqual(first.payload_json, second.payload_json)
        self.assertEqual(first.payload_hash, second.payload_hash)
        self.assertEqual(len(first.payload_hash), 64)
        self.assertEqual(first.status, ACTION_STATUS_PENDING)
        self.assertEqual(
            first.expires_at - first.created_at,
            timedelta(minutes=ai_action_service.DEFAULT_ACTION_EXPIRY_MINUTES),
        )

        # Verify database CheckConstraints reject disallowed action_type / status.
        with self.TestingSessionLocal() as db:
            bad_action = AIActionConfirmation(
                action_id="act_bad_type_constraint",
                user_id=self.user_a_id,
                action_type="unsupported_rogue_action",
                status=ACTION_STATUS_PENDING,
                payload_json="{}",
                payload_hash="0" * 64,
                created_at=utc_now(),
                expires_at=utc_now() + timedelta(minutes=10),
            )
            db.add(bad_action)
            with self.assertRaises(IntegrityError):
                db.commit()
            db.rollback()

    def test_nested_checklist_validation_rejects_extra_fields_and_blank_ids_while_preserving_valid_items(self):
        self._enable_tasks_write(self.user_a_headers, value=True)

        invalid_checklist_payloads = [
            # Unknown nested keys must be rejected cleanly, never silently discarded.
            {
                "title": "Extra field in checklist",
                "checklist": [
                    {
                        "id": "sub-1",
                        "title": "Valid title",
                        "completed": False,
                        "unexpected_nested": "should-fail",
                    }
                ],
            },
            {
                "title": "Injected identity in checklist",
                "checklist": [
                    {
                        "id": "sub-1",
                        "title": "Valid title",
                        "user_id": self.user_b_id,
                    }
                ],
            },
            # Empty or whitespace-only checklist IDs must fail closed.
            {
                "title": "Empty checklist id",
                "checklist": [{"id": "", "title": "Valid step", "completed": False}],
            },
            {
                "title": "Spaces-only checklist id",
                "checklist": [{"id": "   ", "title": "Valid step", "completed": False}],
            },
            {
                "title": "Tab/newline-only checklist id",
                "checklist": [{"id": "\t\n ", "title": "Valid step", "completed": False}],
            },
            {
                "title": "Non-string checklist id",
                "checklist": [{"id": 123, "title": "Valid step", "completed": False}],
            },
            # Blank/whitespace-only titles and non-boolean completion values must fail closed.
            {
                "title": "Whitespace-only checklist title",
                "checklist": [{"id": "sub-1", "title": "  \t ", "completed": False}],
            },
            {
                "title": "Non-boolean checklist completed string",
                "checklist": [{"id": "sub-1", "title": "Valid step", "completed": "true"}],
            },
            {
                "title": "Non-boolean checklist completed int",
                "checklist": [{"id": "sub-1", "title": "Valid step", "completed": 1}],
            },
            {
                "title": "Non-boolean checklist completed None",
                "checklist": [{"id": "sub-1", "title": "Valid step", "completed": None}],
            },
            {
                "title": "Non-object checklist entry",
                "checklist": ["plain-string-entry"],
            },
            {
                "title": "Non-list checklist field",
                "checklist": {"id": "sub-1", "title": "Valid step"},
            },
        ]

        with self.TestingSessionLocal() as db:
            for bad_payload in invalid_checklist_payloads:
                with self.assertRaises(InvalidAIRequestError):
                    ai_action_service.create_pending_task_confirmation(
                        db, self.user_a_id, bad_payload
                    )
            self.assertEqual(db.query(AIActionConfirmation).count(), 0)

        # Valid checklist items with surrounding whitespace canonicalize cleanly and execute via TaskCreate.
        valid_action = self._create_pending_action(
            self.user_a_id,
            {
                "title": "Checklist preservation test",
                "checklist": [
                    {"id": "  sub-1  ", "title": "  Review contract  ", "completed": True},
                    {"id": "sub-2", "title": "Run suite"},
                ],
            },
        )
        canonical_payload = json.loads(valid_action.payload_json)
        self.assertEqual(
            canonical_payload["checklist"],
            [
                {"id": "sub-1", "title": "Review contract", "completed": True},
                {"id": "sub-2", "title": "Run suite", "completed": False},
            ],
        )

        # Tampered persisted JSON inside checklist (even with matching SHA-256 hash) is rejected on confirm.
        tampered_extra_action = self._create_pending_action(
            self.user_a_id,
            {"title": "Tampered nested extra", "checklist": [{"id": "s1", "title": "Step", "completed": False}]},
        )
        tampered_blank_id_action = self._create_pending_action(
            self.user_a_id,
            {"title": "Tampered blank id", "checklist": [{"id": "s2", "title": "Step", "completed": False}]},
        )
        with self.TestingSessionLocal() as db:
            row_extra = db.query(AIActionConfirmation).filter_by(action_id=tampered_extra_action.action_id).one()
            d_extra = json.loads(row_extra.payload_json)
            d_extra["checklist"][0]["injected"] = "bad"
            canon_extra = ai_action_service.serialize_canonical_payload(d_extra)
            row_extra.payload_json = canon_extra
            row_extra.payload_hash = ai_action_service.compute_payload_hash(canon_extra)

            row_blank = db.query(AIActionConfirmation).filter_by(action_id=tampered_blank_id_action.action_id).one()
            d_blank = json.loads(row_blank.payload_json)
            d_blank["checklist"][0]["id"] = "   "
            canon_blank = ai_action_service.serialize_canonical_payload(d_blank)
            row_blank.payload_json = canon_blank
            row_blank.payload_hash = ai_action_service.compute_payload_hash(canon_blank)
            db.commit()

        for tampered_act in (tampered_extra_action, tampered_blank_id_action):
            tamper_res = self.client.post(
                f"/api/v1/ai/actions/{tampered_act.action_id}/confirm",
                headers=self.user_a_headers,
            )
            self.assertEqual(tamper_res.status_code, 409)
            self.assertEqual(tamper_res.json()["error_code"], "action_conflict")

        # Confirm the valid action succeeds and creates the Task with expected checklist items.
        confirm_res = self.client.post(
            f"/api/v1/ai/actions/{valid_action.action_id}/confirm",
            headers=self.user_a_headers,
        )
        self.assertEqual(confirm_res.status_code, 200)
        self.assertEqual(
            confirm_res.json()["task"]["checklist"],
            [
                {"id": "sub-1", "title": "Review contract", "completed": True},
                {"id": "sub-2", "title": "Run suite", "completed": False},
            ],
        )

        # Standard Task API compatibility with shared ChecklistItemSchema remains unchanged.
        api_task_res = self.client.post(
            "/api/v1/tasks/",
            headers=self.user_a_headers,
            json={
                "client_id": "legacy-checklist-task-1",
                "title": "Standard Task API checklist",
                "checklist": [
                    {"id": "api-1", "title": "Subtask A", "completed": False, "legacy_extra": "kept_compatible"}
                ],
            },
        )
        self.assertEqual(api_task_res.status_code, 201)
        self.assertEqual(
            api_task_res.json()["checklist"],
            [{"id": "api-1", "title": "Subtask A", "completed": False}],
        )

    # ------------------------------------------------------------------
    # 3. Authentication, Ownership & Non-Disclosing 404 Tests
    # ------------------------------------------------------------------

    def test_auth_required_and_non_disclosing_cross_user_isolation(self):
        self._enable_tasks_write(self.user_a_headers, value=True)
        action = self._create_pending_action(self.user_a_id, {"title": "Owned by A"})

        # Unauthenticated requests must fail with 401.
        self.assertEqual(
            self.client.post(f"/api/v1/ai/actions/{action.action_id}/confirm").status_code,
            401,
        )
        self.assertEqual(
            self.client.post(f"/api/v1/ai/actions/{action.action_id}/cancel").status_code,
            401,
        )

        # Missing, malformed, or cross-user IDs must return identical 404 action_not_found.
        for candidate_id in ("act_does_not_exist", "x" * 65, action.action_id):
            confirm_b = self.client.post(
                f"/api/v1/ai/actions/{candidate_id}/confirm",
                headers=self.user_b_headers,
            )
            cancel_b = self.client.post(
                f"/api/v1/ai/actions/{candidate_id}/cancel",
                headers=self.user_b_headers,
            )
            self.assertEqual(confirm_b.status_code, 404)
            self.assertEqual(cancel_b.status_code, 404)
            self.assertEqual(confirm_b.json()["error_code"], "action_not_found")
            self.assertEqual(cancel_b.json()["error_code"], "action_not_found")
            self.assertEqual(
                confirm_b.json()["detail"],
                "Pending AI action confirmation was not found.",
            )

        # Confirm User A's action is still untouched and succeeds for User A.
        confirm_a = self.client.post(
            f"/api/v1/ai/actions/{action.action_id}/confirm",
            headers=self.user_a_headers,
        )
        self.assertEqual(confirm_a.status_code, 200)
        self.assertEqual(confirm_a.json()["task"]["title"], "Owned by A")

    # ------------------------------------------------------------------
    # 4. Happy Path Execution & Body-Override Rejection
    # ------------------------------------------------------------------

    def test_confirm_happy_path_with_empty_and_dict_bodies_and_full_task_fields(self):
        self._enable_tasks_write(self.user_a_headers, value=True)

        action_no_body = self._create_pending_action(
            self.user_a_id,
            {
                "title": "Finish quarterly audit",
                "description": "Double-check all entries",
                "priority": "high",
                "category": "Deep Work",
                "domain": "work",
                "project_tag": "Security",
                "ritual_time": "morning",
                "schedule_bucket": "today",
                "show_on_today_view": True,
                "is_daily_goal": True,
                "is_routine": False,
                "is_priority": True,
                "due_date": "2026-11-20T14:30:00+02:00",
                "time_slot": "12:30 PM",
                "checklist": [
                    {"id": "sub-1", "title": "Verify hashes", "completed": False}
                ],
            },
        )
        res1 = self.client.post(
            f"/api/v1/ai/actions/{action_no_body.action_id}/confirm",
            headers=self.user_a_headers,
        )
        self.assertEqual(res1.status_code, 200)
        body1 = res1.json()
        expected_client_id = f"ai-{action_no_body.action_id}"
        self.assertEqual(body1["action_id"], action_no_body.action_id)
        self.assertEqual(body1["action_type"], "create_task")
        self.assertEqual(body1["status"], "executed")
        self.assertEqual(body1["executed_entity_client_id"], expected_client_id)
        self.assertIsNotNone(body1["confirmed_at"])
        self.assertEqual(body1["task"]["client_id"], expected_client_id)
        self.assertEqual(body1["task"]["title"], "Finish quarterly audit")
        self.assertEqual(body1["task"]["priority"], "high")
        self.assertEqual(body1["task"]["ritual_time"], "morning")
        self.assertEqual(len(body1["task"]["checklist"]), 1)
        self.assertFalse(body1["task"]["is_completed"])
        self.assertIsNone(body1["task"]["completed_at"])

        # Confirm with explicit empty JSON object `{}` also succeeds.
        action_empty_json = self._create_pending_action(
            self.user_a_id, {"title": "Second confirmed task"}
        )
        res2 = self.client.post(
            f"/api/v1/ai/actions/{action_empty_json.action_id}/confirm",
            headers=self.user_a_headers,
            json={},
        )
        self.assertEqual(res2.status_code, 200)
        self.assertEqual(res2.json()["status"], "executed")

        # Verify persisted via standard GET /api/v1/tasks/ endpoint.
        tasks_res = self.client.get("/api/v1/tasks/", headers=self.user_a_headers)
        self.assertEqual(tasks_res.status_code, 200)
        titles = {t["title"] for t in tasks_res.json()}
        self.assertEqual(titles, {"Finish quarterly audit", "Second confirmed task"})

    def test_client_override_body_rejected_on_confirm_and_cancel(self):
        self._enable_tasks_write(self.user_a_headers, value=True)
        action = self._create_pending_action(self.user_a_id, {"title": "Immutable task"})

        for payload in (
            {"title": "Injected override"},
            {"client_id": "custom-id"},
            {"user_id": self.user_b_id},
            {"task": {"title": "Hijacked"}},
            ["unexpected"],
            "string",
        ):
            bad_confirm = self.client.post(
                f"/api/v1/ai/actions/{action.action_id}/confirm",
                headers=self.user_a_headers,
                json=payload,
            )
            self.assertEqual(bad_confirm.status_code, 422)
            self.assertEqual(bad_confirm.json()["error_code"], "invalid_ai_request")

            bad_cancel = self.client.post(
                f"/api/v1/ai/actions/{action.action_id}/cancel",
                headers=self.user_a_headers,
                json=payload,
            )
            self.assertEqual(bad_cancel.status_code, 422)
            self.assertEqual(bad_cancel.json()["error_code"], "invalid_ai_request")

        with self.TestingSessionLocal() as db:
            self.assertEqual(db.query(Task).count(), 0)
            row = (
                db.query(AIActionConfirmation)
                .filter(AIActionConfirmation.action_id == action.action_id)
                .first()
            )
            self.assertEqual(row.status, ACTION_STATUS_PENDING)

    def test_malformed_json_and_whitespace_action_id_endpoint_regressions(self):
        self._enable_tasks_write(self.user_a_headers, value=True)
        action = self._create_pending_action(self.user_a_id, {"title": "Endpoint hardening task"})

        # 1. Malformed JSON bodies on both /confirm and /cancel return sanitized 422 invalid_ai_request.
        json_headers = {**self.user_a_headers, "Content-Type": "application/json"}
        for raw_bad_body in ("{not valid json", '{"title": '):
            for endpoint in ("confirm", "cancel"):
                resp = self.client.post(
                    f"/api/v1/ai/actions/{action.action_id}/{endpoint}",
                    headers=json_headers,
                    content=raw_bad_body,
                )
                self.assertEqual(resp.status_code, 422)
                payload = resp.json()
                self.assertEqual(payload["error_code"], "invalid_ai_request")
                self.assertIsInstance(payload["detail"], list)
                self.assertGreater(len(payload["detail"]), 0)
                self.assertNotIn("Traceback", resp.text)

        # 2. Whitespace-containing action IDs fail closed without leaking existence.
        whitespace_ids = (
            "%20",
            "%20%20%20",
            "act%20fake",
            "act%09tab",
            "act%0anewline",
            f"%20{action.action_id}",
            f"{action.action_id}%20",
        )
        for ws_id in whitespace_ids:
            # Auth still takes precedence if unauthenticated.
            self.assertEqual(
                self.client.post(f"/api/v1/ai/actions/{ws_id}/confirm").status_code,
                401,
            )
            self.assertEqual(
                self.client.post(f"/api/v1/ai/actions/{ws_id}/cancel").status_code,
                401,
            )
            for headers in (self.user_a_headers, self.user_b_headers):
                for endpoint in ("confirm", "cancel"):
                    res = self.client.post(
                        f"/api/v1/ai/actions/{ws_id}/{endpoint}",
                        headers=headers,
                    )
                    self.assertEqual(res.status_code, 404)
                    body = res.json()
                    self.assertEqual(body["error_code"], "action_not_found")
                    self.assertEqual(body["detail"], "Pending AI action confirmation was not found.")
                    self.assertFalse(body["retryable"])

        with self.TestingSessionLocal() as db:
            self.assertEqual(db.query(Task).count(), 0)
            row = (
                db.query(AIActionConfirmation)
                .filter(AIActionConfirmation.action_id == action.action_id)
                .one()
            )
            self.assertEqual(row.status, ACTION_STATUS_PENDING)

        # Legitimate action remains pending and confirms cleanly afterward.
        ok = self.client.post(
            f"/api/v1/ai/actions/{action.action_id}/confirm",
            headers=self.user_a_headers,
        )
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.json()["status"], ACTION_STATUS_EXECUTED)

    # ------------------------------------------------------------------
    # 5. Permission Revocation, Expiration, Cancel & Replay Lifecycle
    # ------------------------------------------------------------------

    def test_permission_revocation_blocks_confirm_without_consuming_action(self):
        # User B has allow_tasks_write explicitly disabled: confirm must fail closed (403), cancel works.
        self._enable_tasks_write(self.user_b_headers, value=False)
        seeded_b = self._create_pending_action(
            self.user_b_id, {"title": "Disabled perm row"}, check_permission=False
        )
        blocked_b = self.client.post(
            f"/api/v1/ai/actions/{seeded_b.action_id}/confirm",
            headers=self.user_b_headers,
        )
        self.assertEqual(blocked_b.status_code, 403)
        self.assertEqual(blocked_b.json()["error_code"], "privacy_policy_blocked")
        cancelled_b = self.client.post(
            f"/api/v1/ai/actions/{seeded_b.action_id}/cancel",
            headers=self.user_b_headers,
            json={},
        )
        self.assertEqual(cancelled_b.status_code, 200)
        self.assertEqual(cancelled_b.json()["status"], "cancelled")

        self._enable_tasks_write(self.user_a_headers, value=True)
        action = self._create_pending_action(self.user_a_id, {"title": "Revokable action"})

        # Disable permission before confirming.
        self._enable_tasks_write(self.user_a_headers, value=False)
        blocked = self.client.post(
            f"/api/v1/ai/actions/{action.action_id}/confirm",
            headers=self.user_a_headers,
        )
        self.assertEqual(blocked.status_code, 403)
        self.assertEqual(blocked.json()["error_code"], "privacy_policy_blocked")

        with self.TestingSessionLocal() as db:
            self.assertEqual(db.query(Task).count(), 0)
            row = (
                db.query(AIActionConfirmation)
                .filter(AIActionConfirmation.action_id == action.action_id)
                .first()
            )
            self.assertEqual(row.status, ACTION_STATUS_PENDING)
            self.assertIsNone(row.confirmed_at)

        # Re-enabling permission allows the still-pending action to be confirmed.
        self._enable_tasks_write(self.user_a_headers, value=True)
        resumed = self.client.post(
            f"/api/v1/ai/actions/{action.action_id}/confirm",
            headers=self.user_a_headers,
        )
        self.assertEqual(resumed.status_code, 200)
        self.assertEqual(resumed.json()["status"], "executed")

    def test_expired_actions_transition_to_expired_on_confirm_and_cancel(self):
        self._enable_tasks_write(self.user_a_headers, value=True)
        action1 = self._create_pending_action(self.user_a_id, {"title": "Expired confirm"})
        action2 = self._create_pending_action(self.user_a_id, {"title": "Expired cancel"})
        action3 = self._create_pending_action(self.user_a_id, {"title": "Expired and disabled"})

        past = utc_now() - timedelta(seconds=5)
        with self.TestingSessionLocal() as db:
            db.query(AIActionConfirmation).filter(
                AIActionConfirmation.action_id.in_(
                    [action1.action_id, action2.action_id, action3.action_id]
                )
            ).update({AIActionConfirmation.expires_at: past}, synchronize_session=False)
            db.commit()

        # Confirm on expired action -> 410 action_expired.
        exp_confirm = self.client.post(
            f"/api/v1/ai/actions/{action1.action_id}/confirm",
            headers=self.user_a_headers,
        )
        self.assertEqual(exp_confirm.status_code, 410)
        self.assertEqual(exp_confirm.json()["error_code"], "action_expired")

        # Subsequent retry on already-expired action -> still 410 action_expired.
        exp_retry = self.client.post(
            f"/api/v1/ai/actions/{action1.action_id}/confirm",
            headers=self.user_a_headers,
        )
        self.assertEqual(exp_retry.status_code, 410)
        self.assertEqual(exp_retry.json()["error_code"], "action_expired")

        # Cancel on expired action -> 410 action_expired.
        exp_cancel = self.client.post(
            f"/api/v1/ai/actions/{action2.action_id}/cancel",
            headers=self.user_a_headers,
        )
        self.assertEqual(exp_cancel.status_code, 410)
        self.assertEqual(exp_cancel.json()["error_code"], "action_expired")

        # Expired action even with permission disabled must still refuse execution cleanly.
        self._enable_tasks_write(self.user_a_headers, value=False)
        exp_disabled = self.client.post(
            f"/api/v1/ai/actions/{action3.action_id}/confirm",
            headers=self.user_a_headers,
        )
        self.assertEqual(exp_disabled.status_code, 410)
        self.assertEqual(exp_disabled.json()["error_code"], "action_expired")

        with self.TestingSessionLocal() as db:
            self.assertEqual(db.query(Task).count(), 0)
            statuses = {
                r.action_id: r.status
                for r in db.query(AIActionConfirmation).filter(
                    AIActionConfirmation.action_id.in_(
                        [action1.action_id, action2.action_id, action3.action_id]
                    )
                )
            }
            self.assertEqual(
                statuses,
                {
                    action1.action_id: ACTION_STATUS_EXPIRED,
                    action2.action_id: ACTION_STATUS_EXPIRED,
                    action3.action_id: ACTION_STATUS_EXPIRED,
                },
            )

    def test_cancel_succeeds_even_if_write_permission_disabled_and_prevents_replay(self):
        self._enable_tasks_write(self.user_a_headers, value=True)
        action = self._create_pending_action(self.user_a_id, {"title": "Cancel me"})

        # User can cancel even after revoking write permission.
        self._enable_tasks_write(self.user_a_headers, value=False)
        cancel_res = self.client.post(
            f"/api/v1/ai/actions/{action.action_id}/cancel",
            headers=self.user_a_headers,
        )
        self.assertEqual(cancel_res.status_code, 200)
        self.assertEqual(
            cancel_res.json(),
            {
                "action_id": action.action_id,
                "action_type": "create_task",
                "status": "cancelled",
            },
        )

        # Re-enabling write permission must NOT allow confirming a cancelled action.
        self._enable_tasks_write(self.user_a_headers, value=True)
        replay_confirm = self.client.post(
            f"/api/v1/ai/actions/{action.action_id}/confirm",
            headers=self.user_a_headers,
        )
        self.assertEqual(replay_confirm.status_code, 409)
        self.assertEqual(replay_confirm.json()["error_code"], "action_conflict")

        replay_cancel = self.client.post(
            f"/api/v1/ai/actions/{action.action_id}/cancel",
            headers=self.user_a_headers,
        )
        self.assertEqual(replay_cancel.status_code, 409)
        self.assertEqual(replay_cancel.json()["error_code"], "action_conflict")

        with self.TestingSessionLocal() as db:
            self.assertEqual(db.query(Task).count(), 0)
            row = (
                db.query(AIActionConfirmation)
                .filter(AIActionConfirmation.action_id == action.action_id)
                .first()
            )
            self.assertEqual(row.status, ACTION_STATUS_CANCELLED)
            self.assertIsNone(row.confirmed_at)
            self.assertIsNone(row.executed_entity_client_id)

    def test_replay_confirm_and_cancel_after_execution_fail_with_409(self):
        self._enable_tasks_write(self.user_a_headers, value=True)
        action = self._create_pending_action(self.user_a_id, {"title": "Single use only"})

        first = self.client.post(
            f"/api/v1/ai/actions/{action.action_id}/confirm",
            headers=self.user_a_headers,
        )
        self.assertEqual(first.status_code, 200)

        second = self.client.post(
            f"/api/v1/ai/actions/{action.action_id}/confirm",
            headers=self.user_a_headers,
        )
        self.assertEqual(second.status_code, 409)
        self.assertEqual(second.json()["error_code"], "action_conflict")

        cancel_after = self.client.post(
            f"/api/v1/ai/actions/{action.action_id}/cancel",
            headers=self.user_a_headers,
        )
        self.assertEqual(cancel_after.status_code, 409)
        self.assertEqual(cancel_after.json()["error_code"], "action_conflict")

        with self.TestingSessionLocal() as db:
            self.assertEqual(db.query(Task).count(), 1)

    # ------------------------------------------------------------------
    # 6. Tampering & Transaction Rollback Atomicity Tests
    # ------------------------------------------------------------------

    def test_tampered_payload_or_hash_is_rejected_with_409(self):
        self._enable_tasks_write(self.user_a_headers, value=True)
        a_json = self._create_pending_action(self.user_a_id, {"title": "Tamper JSON"})
        a_hash = self._create_pending_action(self.user_a_id, {"title": "Tamper Hash"})
        a_schema = self._create_pending_action(self.user_a_id, {"title": "Tamper Schema"})
        a_noncanon = self._create_pending_action(self.user_a_id, {"title": "Non Canonical"})
        a_dupkeys = self._create_pending_action(self.user_a_id, {"title": "Dup Keys"})
        a_executing = self._create_pending_action(self.user_a_id, {"title": "Already Executing"})

        with self.TestingSessionLocal() as db:
            # 1. Modify payload_json without updating hash.
            row1 = db.query(AIActionConfirmation).filter_by(action_id=a_json.action_id).one()
            row1.payload_json = row1.payload_json.replace("Tamper JSON", "Tampered!")

            # 2. Modify hash without modifying JSON.
            row2 = db.query(AIActionConfirmation).filter_by(action_id=a_hash.action_id).one()
            row2.payload_hash = "f" * 64

            # 3. Inject forbidden field + recompute hash -> schema extra='forbid' catches it.
            row3 = db.query(AIActionConfirmation).filter_by(action_id=a_schema.action_id).one()
            bad_dict = json.loads(row3.payload_json)
            bad_dict["is_completed"] = True
            bad_canon = ai_action_service.serialize_canonical_payload(bad_dict)
            row3.payload_json = bad_canon
            row3.payload_hash = ai_action_service.compute_payload_hash(bad_canon)

            # 4. Non-canonical whitespace JSON + matching hash -> canonical invariant catches it.
            row4 = db.query(AIActionConfirmation).filter_by(action_id=a_noncanon.action_id).one()
            spaced_json = json.dumps(json.loads(row4.payload_json), indent=2)
            row4.payload_json = spaced_json
            row4.payload_hash = ai_action_service.compute_payload_hash(spaced_json)

            # 5. Duplicate JSON keys + matching hash -> strict parser rejects it.
            row5 = db.query(AIActionConfirmation).filter_by(action_id=a_dupkeys.action_id).one()
            dup_json = '{"title":"First","title":"Hijacked"}'
            row5.payload_json = dup_json
            row5.payload_hash = ai_action_service.compute_payload_hash(dup_json)

            # 6. Action stuck/in-flight as 'executing' -> confirm and cancel return 409.
            row6 = db.query(AIActionConfirmation).filter_by(action_id=a_executing.action_id).one()
            row6.status = ACTION_STATUS_EXECUTING

            db.commit()

        for act in (a_json, a_hash, a_schema, a_noncanon, a_dupkeys, a_executing):
            res = self.client.post(
                f"/api/v1/ai/actions/{act.action_id}/confirm",
                headers=self.user_a_headers,
            )
            self.assertEqual(res.status_code, 409)
            self.assertEqual(res.json()["error_code"], "action_conflict")

        cancel_executing = self.client.post(
            f"/api/v1/ai/actions/{a_executing.action_id}/cancel",
            headers=self.user_a_headers,
        )
        self.assertEqual(cancel_executing.status_code, 409)
        self.assertEqual(cancel_executing.json()["error_code"], "action_conflict")

        with self.TestingSessionLocal() as db:
            self.assertEqual(db.query(Task).count(), 0)

    def test_transaction_rollback_leaves_confirmation_pending_and_zero_tasks(self):
        self._enable_tasks_write(self.user_a_headers, value=True)
        action = self._create_pending_action(self.user_a_id, {"title": "Atomic rollback task"})

        # Case A: task_service.upsert_task raises before commit (HTTP layer returns 500 safely).
        with patch(
            "app.services.ai_action_service.task_service.upsert_task",
            side_effect=RuntimeError("simulated database failure"),
        ):
            failed_res = self.client.post(
                f"/api/v1/ai/actions/{action.action_id}/confirm",
                headers=self.user_a_headers,
            )
            self.assertEqual(failed_res.status_code, 500)
            self.assertEqual(failed_res.json()["error_code"], "ai_internal_error")
            self.assertNotIn("simulated database failure", failed_res.text)

        # Case B: Failure raised AFTER upsert_task(..., commit=False) added Task and BEFORE commit.
        with self.TestingSessionLocal() as db:
            def raise_after_task_add():
                raise RuntimeError("boom after upsert_task flush")

            with self.assertRaises(RuntimeError):
                ai_action_service.confirm_pending_action(
                    db,
                    self.user_a_id,
                    action.action_id,
                    _after_claim_hook=raise_after_task_add,
                )

            self.assertEqual(db.query(Task).count(), 0)
            row = (
                db.query(AIActionConfirmation)
                .filter(AIActionConfirmation.action_id == action.action_id)
                .first()
            )
            self.assertEqual(row.status, ACTION_STATUS_PENDING)
            self.assertIsNone(row.confirmed_at)
            self.assertIsNone(row.executed_entity_client_id)

        # Confirmation can still succeed cleanly afterward.
        recovered = self.client.post(
            f"/api/v1/ai/actions/{action.action_id}/confirm",
            headers=self.user_a_headers,
        )
        self.assertEqual(recovered.status_code, 200)
        self.assertEqual(recovered.json()["task"]["title"], "Atomic rollback task")

    # ------------------------------------------------------------------
    # 7. Concurrent File-Backed SQLite Single-Use Guarantee
    # ------------------------------------------------------------------

    def _run_with_file_backed_sqlite_user(self, callback):
        """Run a concurrency test against an isolated file-backed SQLite DB and enabled user."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "concurrent_m1.db"
            file_engine = create_engine(
                f"sqlite:///{db_path}",
                connect_args={"check_same_thread": False, "timeout": 15.0},
            )
            event.listen(file_engine, "connect", set_sqlite_pragma)
            FileSessionLocal = sessionmaker(
                autocommit=False,
                autoflush=False,
                bind=file_engine,
            )
            Base.metadata.create_all(bind=file_engine)

            def override_file_db():
                db = FileSessionLocal()
                try:
                    yield db
                finally:
                    db.close()

            previous_overrides = app.dependency_overrides.copy()
            app.dependency_overrides[get_db] = override_file_db
            try:
                setup_client = TestClient(app)
                setup_client.post(
                    "/api/v1/auth/register",
                    json={
                        "email": "concurrent_m1@example.com",
                        "full_name": "Concurrent M1",
                        "password": "Password123!",
                    },
                )
                token = setup_client.post(
                    "/api/v1/auth/login",
                    json={"email": "concurrent_m1@example.com", "password": "Password123!"},
                ).json()["access_token"]
                headers = {"Authorization": f"Bearer {token}"}
                self.assertEqual(
                    setup_client.put(
                        "/api/v1/ai/permissions",
                        headers=headers,
                        json={"allow_tasks_write": True},
                    ).status_code,
                    200,
                )

                with FileSessionLocal() as db:
                    user = db.query(User).filter(User.email == "concurrent_m1@example.com").one()
                    user_id = user.id

                return callback(FileSessionLocal, user_id, headers)
            finally:
                app.dependency_overrides.clear()
                app.dependency_overrides.update(previous_overrides)
                file_engine.dispose()

    def test_concurrent_confirmations_create_at_most_one_task(self):
        def _scenario(FileSessionLocal, user_id, headers):
            with FileSessionLocal() as db:
                action = ai_action_service.create_pending_task_confirmation(
                    db, user_id, {"title": "Concurrent single-use task"}
                )
                action_id = action.action_id

            barrier = threading.Barrier(2)

            def worker():
                client = TestClient(app)
                barrier.wait(timeout=5)
                return client.post(
                    f"/api/v1/ai/actions/{action_id}/confirm",
                    headers=headers,
                )

            with ThreadPoolExecutor(max_workers=2) as pool:
                futures = [pool.submit(worker), pool.submit(worker)]
                responses = [f.result(timeout=15) for f in futures]

            status_codes = sorted(r.status_code for r in responses)
            self.assertEqual(status_codes, [200, 409])
            conflict_resp = next(r for r in responses if r.status_code == 409)
            self.assertEqual(conflict_resp.json()["error_code"], "action_conflict")

            with FileSessionLocal() as db:
                tasks = db.query(Task).all()
                self.assertEqual(len(tasks), 1)
                self.assertEqual(tasks[0].client_id, f"ai-{action_id}")
                conf = (
                    db.query(AIActionConfirmation)
                    .filter(AIActionConfirmation.action_id == action_id)
                    .one()
                )
                self.assertEqual(conf.status, ACTION_STATUS_EXECUTED)

        self._run_with_file_backed_sqlite_user(_scenario)

    def test_concurrent_confirm_vs_cancel_race_reaches_single_terminal_state(self):
        def _scenario(FileSessionLocal, user_id, headers):
            # Part A: Genuine concurrent HTTP POST /confirm vs POST /cancel races behind Barrier(2).
            rounds = 6
            expected_total_tasks = 0
            for idx in range(rounds):
                with FileSessionLocal() as db:
                    action = ai_action_service.create_pending_task_confirmation(
                        db,
                        user_id,
                        {"title": f"Concurrent confirm-vs-cancel #{idx}"},
                    )
                    action_id = action.action_id

                barrier = threading.Barrier(2)

                def run_endpoint(endpoint_name: str):
                    client = TestClient(app)
                    barrier.wait(timeout=5)
                    return client.post(
                        f"/api/v1/ai/actions/{action_id}/{endpoint_name}",
                        headers=headers,
                    )

                with ThreadPoolExecutor(max_workers=2) as pool:
                    if idx % 2 == 0:
                        f_confirm = pool.submit(run_endpoint, "confirm")
                        f_cancel = pool.submit(run_endpoint, "cancel")
                    else:
                        f_cancel = pool.submit(run_endpoint, "cancel")
                        f_confirm = pool.submit(run_endpoint, "confirm")
                    confirm_res = f_confirm.result(timeout=15)
                    cancel_res = f_cancel.result(timeout=15)

                self.assertEqual(
                    sorted([confirm_res.status_code, cancel_res.status_code]),
                    [200, 409],
                )

                with FileSessionLocal() as db:
                    conf = (
                        db.query(AIActionConfirmation)
                        .filter(AIActionConfirmation.action_id == action_id)
                        .one()
                    )
                    action_tasks = (
                        db.query(Task)
                        .filter(Task.client_id == f"ai-{action_id}")
                        .all()
                    )
                    self.assertNotEqual(conf.status, ACTION_STATUS_EXECUTING)
                    self.assertNotEqual(conf.status, ACTION_STATUS_PENDING)
                    self.assertIn(conf.status, {ACTION_STATUS_EXECUTED, ACTION_STATUS_CANCELLED})

                    if confirm_res.status_code == 200:
                        self.assertEqual(cancel_res.status_code, 409)
                        self.assertEqual(cancel_res.json()["error_code"], "action_conflict")
                        self.assertEqual(confirm_res.json()["status"], ACTION_STATUS_EXECUTED)
                        self.assertEqual(conf.status, ACTION_STATUS_EXECUTED)
                        self.assertIsNotNone(conf.confirmed_at)
                        self.assertEqual(conf.executed_entity_client_id, f"ai-{action_id}")
                        self.assertEqual(len(action_tasks), 1)
                        expected_total_tasks += 1
                    else:
                        self.assertEqual(cancel_res.status_code, 200)
                        self.assertEqual(confirm_res.json()["error_code"], "action_conflict")
                        self.assertEqual(cancel_res.json()["status"], ACTION_STATUS_CANCELLED)
                        self.assertEqual(conf.status, ACTION_STATUS_CANCELLED)
                        self.assertIsNone(conf.confirmed_at)
                        self.assertIsNone(conf.executed_entity_client_id)
                        self.assertEqual(len(action_tasks), 0)

            # Part B: Overlapping uncommitted 'executing' confirm transaction collided with cancel.
            with FileSessionLocal() as db:
                overlap_action = ai_action_service.create_pending_task_confirmation(
                    db, user_id, {"title": "Overlapping active claim vs cancel"}
                )
                overlap_id = overlap_action.action_id

            claim_entered = threading.Event()
            cancel_started = threading.Event()

            def _hold_active_claim():
                claim_entered.set()
                cancel_started.wait(timeout=0.015)
                time.sleep(0.005)

            def _confirm_worker():
                with FileSessionLocal() as db_confirm:
                    return ai_action_service.confirm_pending_action(
                        db_confirm,
                        user_id,
                        overlap_id,
                        _after_claim_hook=_hold_active_claim,
                    )

            def _cancel_worker():
                claim_entered.wait(timeout=5)
                cancel_started.set()
                with FileSessionLocal() as db_cancel:
                    with self.assertRaises(AIActionConflictError):
                        ai_action_service.cancel_pending_action(
                            db_cancel,
                            user_id,
                            overlap_id,
                        )
                return "conflict"

            with ThreadPoolExecutor(max_workers=2) as pool:
                fut_confirm = pool.submit(_confirm_worker)
                fut_cancel = pool.submit(_cancel_worker)
                confirm_result = fut_confirm.result(timeout=15)
                cancel_outcome = fut_cancel.result(timeout=15)

            self.assertEqual(confirm_result.confirmation.status, ACTION_STATUS_EXECUTED)
            self.assertEqual(cancel_outcome, "conflict")
            expected_total_tasks += 1

            with FileSessionLocal() as db:
                executing_rows = (
                    db.query(AIActionConfirmation)
                    .filter(AIActionConfirmation.status == ACTION_STATUS_EXECUTING)
                    .count()
                )
                self.assertEqual(executing_rows, 0)
                overlap_conf = (
                    db.query(AIActionConfirmation)
                    .filter(AIActionConfirmation.action_id == overlap_id)
                    .one()
                )
                self.assertEqual(overlap_conf.status, ACTION_STATUS_EXECUTED)
                self.assertIsNotNone(overlap_conf.confirmed_at)
                self.assertEqual(overlap_conf.executed_entity_client_id, f"ai-{overlap_id}")
                self.assertEqual(db.query(Task).count(), expected_total_tasks)

            # Part C: Overlapping uncommitted cancellation transaction collided with confirm.
            with FileSessionLocal() as db:
                cancel_win_action = ai_action_service.create_pending_task_confirmation(
                    db, user_id, {"title": "Overlapping cancel wins vs confirm"}
                )
                cancel_win_id = cancel_win_action.action_id

            cancel_locked = threading.Event()
            confirm_started = threading.Event()

            def _cancel_lock_holder():
                with FileSessionLocal() as db_cancel:
                    updated = (
                        db_cancel.query(AIActionConfirmation)
                        .filter(
                            AIActionConfirmation.action_id == cancel_win_id,
                            AIActionConfirmation.user_id == user_id,
                            AIActionConfirmation.status == ACTION_STATUS_PENDING,
                        )
                        .update(
                            {AIActionConfirmation.status: ACTION_STATUS_CANCELLED},
                            synchronize_session=False,
                        )
                    )
                    self.assertEqual(updated, 1)
                    cancel_locked.set()
                    confirm_started.wait(timeout=0.015)
                    time.sleep(0.005)
                    db_cancel.commit()
                return "cancelled"

            def _confirm_loser():
                cancel_locked.wait(timeout=5)
                confirm_started.set()
                with FileSessionLocal() as db_confirm:
                    with self.assertRaises(AIActionConflictError):
                        ai_action_service.confirm_pending_action(
                            db_confirm,
                            user_id,
                            cancel_win_id,
                        )
                return "conflict"

            with ThreadPoolExecutor(max_workers=2) as pool:
                fut_cancel_win = pool.submit(_cancel_lock_holder)
                fut_confirm_lose = pool.submit(_confirm_loser)
                self.assertEqual(fut_cancel_win.result(timeout=15), "cancelled")
                self.assertEqual(fut_confirm_lose.result(timeout=15), "conflict")

            with FileSessionLocal() as db:
                self.assertEqual(
                    db.query(AIActionConfirmation)
                    .filter(AIActionConfirmation.status == ACTION_STATUS_EXECUTING)
                    .count(),
                    0,
                )
                cancel_win_conf = (
                    db.query(AIActionConfirmation)
                    .filter(AIActionConfirmation.action_id == cancel_win_id)
                    .one()
                )
                self.assertEqual(cancel_win_conf.status, ACTION_STATUS_CANCELLED)
                self.assertIsNone(cancel_win_conf.confirmed_at)
                self.assertIsNone(cancel_win_conf.executed_entity_client_id)
                self.assertEqual(
                    db.query(Task).filter(Task.client_id == f"ai-{cancel_win_id}").count(),
                    0,
                )
                self.assertEqual(db.query(Task).count(), expected_total_tasks)

        self._run_with_file_backed_sqlite_user(_scenario)

    # ------------------------------------------------------------------
    # 8. Alembic Upgrade / Downgrade Migration Integrity Test
    # ------------------------------------------------------------------

    def test_alembic_upgrade_and_downgrade_preserves_existing_permissions(self):
        with tempfile.TemporaryDirectory() as tmpdir, patch("logging.config.fileConfig"):
            db_path = Path(tmpdir) / "migration_m1.db"
            alembic_cfg = Config(str(backend_dir / "alembic.ini"))
            alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))
            alembic_cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path}")

            # 1. Start from the revision immediately before M1.
            command.upgrade(alembic_cfg, "0e4ad582580b")

            # Seed an existing user and pre-M1 UserAIPermission row with allow_tasks_context=1.
            with sqlite3.connect(db_path) as conn:
                conn.execute(
                    """
                    INSERT INTO users (id, email, full_name, hashed_password, is_active, is_verified, created_at, updated_at)
                    VALUES (1, 'legacy_m1@example.com', 'Legacy User', 'hash', 1, 0, '2026-11-14 00:00:00', '2026-11-14 00:00:00')
                    """
                )
                conn.execute(
                    """
                    INSERT INTO user_ai_permissions (
                        id, user_id, allow_tasks_context, allow_calendar_context,
                        allow_finance_context, allow_private_notes, allow_personal_context,
                        created_at, updated_at
                    )
                    VALUES (1, 1, 1, 0, 0, 0, 0, '2026-11-14 00:00:00', '2026-11-14 00:00:00')
                    """
                )
                conn.commit()

            # 2. Upgrade to head (M1 revision 63bba4f8e4c3).
            command.upgrade(alembic_cfg, "head")

            engine = create_engine(f"sqlite:///{db_path}")
            try:
                inspector = inspect(engine)
                self.assertIn("ai_action_confirmations", inspector.get_table_names())
                perm_cols = {c["name"] for c in inspector.get_columns("user_ai_permissions")}
                self.assertIn("allow_tasks_write", perm_cols)
            finally:
                engine.dispose()

            with sqlite3.connect(db_path) as conn:
                row = conn.execute(
                    "SELECT allow_tasks_context, allow_tasks_write FROM user_ai_permissions WHERE user_id = 1"
                ).fetchone()
                self.assertEqual(row, (1, 0))

            # 3. Downgrade back to 0e4ad582580b cleanly while preserving user/permission row.
            command.downgrade(alembic_cfg, "0e4ad582580b")

            engine = create_engine(f"sqlite:///{db_path}")
            try:
                inspector = inspect(engine)
                self.assertNotIn("ai_action_confirmations", inspector.get_table_names())
                perm_cols = {c["name"] for c in inspector.get_columns("user_ai_permissions")}
                self.assertNotIn("allow_tasks_write", perm_cols)
            finally:
                engine.dispose()

            with sqlite3.connect(db_path) as conn:
                row = conn.execute(
                    "SELECT allow_tasks_context FROM user_ai_permissions WHERE user_id = 1"
                ).fetchone()
                self.assertEqual(row, (1,))


if __name__ == "__main__":
    unittest.main()
