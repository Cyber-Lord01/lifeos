"""Stage 4.0 regression tests for domain services, transaction safety, API compatibility, and granular privacy."""

import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from main import app
from app.ai.errors import PrivacyPolicyBlockedError
from app.ai.privacy import PrivacyEngine
from app.ai.providers.base import MockProvider
from app.ai.types import (
    AIMessage,
    ContextItem,
    ContextSource,
    PrivacyLevel,
    UserPrivacyPermissions,
)
from app.api.v1.endpoints.ai import get_user_privacy_permissions
from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import hash_password
from app.models.calendar_event import CalendarEvent
from app.models.task import Task
from app.models.user import User
from app.schemas.calendar_event import (
    CalendarEventCreate,
    CalendarEventSyncRequest,
    CalendarEventUpdate,
)
from app.schemas.task import (
    ChecklistItemSchema,
    TaskCreate,
    TaskSyncRequest,
    TaskUpdate,
)
from app.services import calendar_service, task_service
from app.services.exceptions import (
    CalendarEventNotFoundError,
    DomainServiceError,
    EntityNotFoundError,
    TaskNotFoundError,
)


class TestStage4DomainServicesAndPrivacy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._orig_env = os.environ.copy()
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

    def setUp(self):
        Base.metadata.create_all(bind=self.engine)
        self.db = self.SessionLocal()
        self.user_a = self._create_user("svc_a@example.com", "Service Alpha")
        self.user_b = self._create_user("svc_b@example.com", "Service Beta")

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
        os.environ.clear()
        os.environ.update(self._orig_env)
        settings.reload_config(dotenv_path=None)

    def _create_user(self, email: str, full_name: str) -> User:
        user = User(
            email=email,
            full_name=full_name,
            hashed_password=hash_password("Password123!"),
            is_active=True,
            is_verified=False,
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        return user

    def _register_and_login_headers(self, email: str) -> dict:
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": email,
                "full_name": "HTTP Test User",
                "password": "Password123!",
            },
        )
        login = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "Password123!"},
        ).json()
        return {"Authorization": f"Bearer {login['access_token']}"}

    # ------------------------------------------------------------------
    # 1. Task Domain Service: CRUD, Filters, Immutability, Ownership
    # ------------------------------------------------------------------
    def test_task_service_crud_and_filters(self):
        t1 = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(
                client_id="t-work-open",
                title="Write architecture spec",
                priority="high",
                category="Engineering",
                domain="work",
                ritual_time="morning",
                schedule_bucket="today",
                show_on_today_view=True,
                is_daily_goal=True,
                is_completed=False,
                checklist=[ChecklistItemSchema(id="c1", title="Draft sections", completed=False)],
            ),
        )
        t2 = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(
                client_id="t-health-done",
                title="Morning run",
                priority="medium",
                category="Fitness",
                domain="health",
                ritual_time="morning",
                schedule_bucket="backlog",
                show_on_today_view=False,
                is_daily_goal=False,
                is_completed=True,
            ),
        )
        t3 = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(title="Auto client id task", priority="low", domain="work"),
        )
        self.assertTrue(t3.client_id.startswith("srv-"))
        self.assertEqual(len(t1.checklist), 1)

        all_a = task_service.list_tasks(self.db, self.user_a.id)
        self.assertEqual([t.id for t in all_a], [t1.id, t2.id, t3.id])

        # Verify explicit filters, including False booleans
        self.assertEqual(
            [t.client_id for t in task_service.list_tasks(self.db, self.user_a.id, is_completed=False)],
            ["t-work-open", t3.client_id],
        )
        self.assertEqual(
            [t.client_id for t in task_service.list_tasks(self.db, self.user_a.id, is_completed=True)],
            ["t-health-done"],
        )
        self.assertEqual(
            [t.client_id for t in task_service.list_tasks(self.db, self.user_a.id, domain="work", priority="high")],
            ["t-work-open"],
        )
        self.assertEqual(
            [
                t.client_id
                for t in task_service.list_tasks(
                    self.db,
                    self.user_a.id,
                    schedule_bucket="backlog",
                    category="Fitness",
                    ritual_time="morning",
                    is_daily_goal=False,
                    show_on_today_view=False,
                )
            ],
            ["t-health-done"],
        )

        # Idempotent upsert updates by client_id without duplicating
        updated_t1 = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(client_id="t-work-open", title="Write architecture spec v2", priority="urgent"),
        )
        self.assertEqual(updated_t1.id, t1.id)
        self.assertEqual(updated_t1.title, "Write architecture spec v2")
        self.assertEqual(updated_t1.priority, "urgent")
        self.assertEqual(len(task_service.list_tasks(self.db, self.user_a.id)), 3)

        # Get & update by numeric ID and client_id
        self.assertEqual(task_service.get_task_by_id(self.db, self.user_a.id, t2.id).client_id, "t-health-done")
        self.assertEqual(task_service.get_task_by_client_id(self.db, self.user_a.id, "t-work-open").id, t1.id)

        patched_id = task_service.update_task_by_id(
            self.db,
            self.user_a.id,
            t1.id,
            TaskUpdate(is_completed=True),
        )
        self.assertTrue(patched_id.is_completed)

        patched_cid = task_service.update_task_by_client_id(
            self.db,
            self.user_a.id,
            "t-health-done",
            TaskUpdate(title="Evening walk"),
        )
        self.assertEqual(patched_cid.title, "Evening walk")

        # Delete by numeric ID and client_id
        self.assertEqual(task_service.delete_task_by_id(self.db, self.user_a.id, t3.id), t3.id)
        self.assertEqual(
            task_service.delete_task_by_client_id(self.db, self.user_a.id, "t-health-done"),
            t2.id,
        )
        self.assertEqual([t.id for t in task_service.list_tasks(self.db, self.user_a.id)], [t1.id])

    def test_task_ownership_missing_records_validation_and_immutability(self):
        t_a = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(client_id="shared-task-cid", title="Alpha Owned"),
        )
        orig_created_at = t_a.created_at

        # Framework-independent exceptions for missing & cross-user records
        self.assertIsNone(sys.modules.get("fastapi") and getattr(task_service, "HTTPException", None))
        for fn in (
            lambda: task_service.get_task_by_id(self.db, self.user_b.id, t_a.id),
            lambda: task_service.update_task_by_id(self.db, self.user_b.id, t_a.id, TaskUpdate(title="Hijack")),
            lambda: task_service.delete_task_by_id(self.db, self.user_b.id, t_a.id),
            lambda: task_service.get_task_by_client_id(self.db, self.user_b.id, "shared-task-cid"),
            lambda: task_service.update_task_by_client_id(
                self.db, self.user_b.id, "shared-task-cid", TaskUpdate(title="Hijack")
            ),
            lambda: task_service.delete_task_by_client_id(self.db, self.user_b.id, "shared-task-cid"),
            lambda: task_service.get_task_by_id(self.db, self.user_a.id, 99999),
            lambda: task_service.get_task_by_client_id(self.db, self.user_a.id, "missing-cid"),
        ):
            with self.assertRaises(TaskNotFoundError) as ctx:
                fn()
            self.assertIsInstance(ctx.exception, EntityNotFoundError)
            self.assertIsInstance(ctx.exception, DomainServiceError)

        # Invalid TaskUpdate fails Pydantic validation before touching DB
        with self.assertRaises(ValidationError):
            TaskUpdate(title="")

        # client_id, id, user_id, created_at cannot be mutated via PATCH schema or direct dict helper
        updated = task_service.update_task_by_id(
            self.db,
            self.user_a.id,
            t_a.id,
            TaskUpdate(client_id="attempted-override", title="Legit Edit"),
        )
        self.assertEqual(updated.client_id, "shared-task-cid")
        self.assertEqual(updated.title, "Legit Edit")

        task_service.apply_task_updates(
            updated,
            {
                "id": 9999,
                "user_id": self.user_b.id,
                "client_id": "forged-cid",
                "created_at": orig_created_at.replace(year=2000),
                "priority": "urgent",
            },
        )
        self.db.commit()
        self.db.refresh(updated)
        self.assertEqual(updated.id, t_a.id)
        self.assertEqual(updated.user_id, self.user_a.id)
        self.assertEqual(updated.client_id, "shared-task-cid")
        self.assertEqual(updated.created_at, orig_created_at)
        self.assertEqual(updated.priority, "urgent")

    # ------------------------------------------------------------------
    # 2. Calendar Domain Service: CRUD, Filters, Immutability, Ownership
    # ------------------------------------------------------------------
    def test_calendar_service_crud_filters_immutability_and_ownership(self):
        ev1 = calendar_service.upsert_calendar_event(
            self.db,
            self.user_a.id,
            CalendarEventCreate(
                client_id="ev-1",
                title="Deep Work Block",
                date="2026-11-14",
                start_time="09:00 AM",
                end_time="11:00 AM",
                category="work",
                attendees=["Ada"],
            ),
        )
        self.assertEqual(ev1.calendar_title, "Deep Work Block")
        self.assertEqual(ev1.attendees, ["Ada"])

        ev2 = calendar_service.upsert_calendar_event(
            self.db,
            self.user_a.id,
            CalendarEventCreate(
                title="Cardio Session",
                calendar_title="Morning Run",
                date="2026-11-16",
                start_time="07:00 AM",
                end_time="08:00 AM",
                category="health",
            ),
        )
        self.assertTrue(ev2.client_id.startswith("srv-"))

        self.assertEqual(
            [e.client_id for e in calendar_service.list_calendar_events(self.db, self.user_a.id, date="2026-11-14")],
            ["ev-1"],
        )
        self.assertEqual(
            [
                e.client_id
                for e in calendar_service.list_calendar_events(
                    self.db,
                    self.user_a.id,
                    start_date="2026-11-14",
                    end_date="2026-11-16",
                    category="health",
                )
            ],
            [ev2.client_id],
        )

        # Cross-user & missing raises CalendarEventNotFoundError
        for fn in (
            lambda: calendar_service.get_calendar_event_by_id(self.db, self.user_b.id, ev1.id),
            lambda: calendar_service.update_calendar_event_by_id(
                self.db, self.user_b.id, ev1.id, CalendarEventUpdate(title="Hijack")
            ),
            lambda: calendar_service.delete_calendar_event_by_id(self.db, self.user_b.id, ev1.id),
            lambda: calendar_service.get_calendar_event_by_client_id(self.db, self.user_b.id, "ev-1"),
            lambda: calendar_service.update_calendar_event_by_client_id(
                self.db, self.user_b.id, "ev-1", CalendarEventUpdate(title="Hijack")
            ),
            lambda: calendar_service.delete_calendar_event_by_client_id(self.db, self.user_b.id, "ev-1"),
            lambda: calendar_service.get_calendar_event_by_id(self.db, self.user_a.id, 88888),
        ):
            with self.assertRaises(CalendarEventNotFoundError) as ctx:
                fn()
            self.assertIsInstance(ctx.exception, EntityNotFoundError)

        # Invalid calendar updates fail validation cleanly
        with self.assertRaises(ValidationError):
            CalendarEventUpdate(date="2024-02-31")
        with self.assertRaises(ValidationError):
            CalendarEventUpdate(duration_minutes=0)

        # client_id and user_id immutability
        orig_created = ev1.created_at
        patched = calendar_service.update_calendar_event_by_client_id(
            self.db,
            self.user_a.id,
            "ev-1",
            CalendarEventUpdate(client_id="tamper-cid", location="Studio A"),
        )
        self.assertEqual(patched.client_id, "ev-1")
        self.assertEqual(patched.location, "Studio A")

        calendar_service.apply_event_updates(
            patched,
            {"id": 777, "user_id": self.user_b.id, "client_id": "forged", "created_at": orig_created.replace(year=2001)},
        )
        self.db.commit()
        self.db.refresh(patched)
        self.assertEqual(patched.id, ev1.id)
        self.assertEqual(patched.user_id, self.user_a.id)
        self.assertEqual(patched.client_id, "ev-1")
        self.assertEqual(patched.created_at, orig_created)

        self.assertEqual(calendar_service.delete_calendar_event_by_client_id(self.db, self.user_a.id, "ev-1"), ev1.id)
        self.assertEqual(calendar_service.delete_calendar_event_by_id(self.db, self.user_a.id, ev2.id), ev2.id)
        self.assertEqual(calendar_service.list_calendar_events(self.db, self.user_a.id), [])

    # ------------------------------------------------------------------
    # 3. Sync Duplicate Client IDs & Atomic Rollback Guarantees
    # ------------------------------------------------------------------
    def test_sync_duplicate_client_ids_and_full_batch_rollback_on_failure(self):
        # Task sync handles duplicate client_ids sequentially via flush without inserting duplicates
        res = task_service.sync_tasks(
            self.db,
            self.user_a.id,
            TaskSyncRequest(
                tasks=[
                    TaskCreate(client_id="dup-task", title="First Draft", priority="low"),
                    TaskCreate(client_id="dup-task", title="Final Draft", priority="urgent"),
                    TaskCreate(client_id="tombstoned-task", title="Ignore Me"),
                ],
                deleted_client_ids=["tombstoned-task"],
            ),
        )
        self.assertEqual(len(res.tasks), 1)
        self.assertEqual(res.tasks[0].title, "Final Draft")
        self.assertEqual(res.tasks[0].priority, "urgent")

        # Seed User B task with same client_id to ensure User A tombstone cannot affect User B
        task_service.upsert_task(
            self.db,
            self.user_b.id,
            TaskCreate(client_id="dup-task", title="User B Intact"),
        )

        # Failed sync must roll back tombstone deletions and earlier flushed upserts completely
        real_upsert_task = task_service.upsert_task
        call_count = 0

        def failing_second_task(*args, **kwargs):
            nonlocal call_count
            call_count += 1
            if call_count == 2:
                raise RuntimeError("Simulated DB flush error mid-sync")
            return real_upsert_task(*args, **kwargs)

        with patch("app.services.task_service.upsert_task", side_effect=failing_second_task):
            with self.assertRaisesRegex(RuntimeError, "Simulated DB flush error"):
                task_service.sync_tasks(
                    self.db,
                    self.user_a.id,
                    TaskSyncRequest(
                        tasks=[
                            TaskCreate(client_id="partial-task", title="Should Not Persist"),
                            TaskCreate(client_id="boom-task", title="Causes Failure"),
                        ],
                        deleted_client_ids=["dup-task"],
                    ),
                )

        # Inspect via independent session: tombstone deletion & first upsert must be absent
        verify_db = self.SessionLocal()
        try:
            a_tasks = task_service.list_tasks(verify_db, self.user_a.id)
            self.assertEqual([t.client_id for t in a_tasks], ["dup-task"])
            self.assertEqual(a_tasks[0].title, "Final Draft")
            self.assertEqual(task_service.list_tasks(verify_db, self.user_b.id)[0].title, "User B Intact")
        finally:
            verify_db.close()

        # Calendar sync duplicate client_ids & complete rollback on failure
        cal_res = calendar_service.sync_calendar_events(
            self.db,
            self.user_a.id,
            CalendarEventSyncRequest(
                events=[
                    CalendarEventCreate(
                        client_id="dup-ev",
                        title="Initial Sync",
                        date="2026-11-15",
                        start_time="9:00 AM",
                        end_time="10:00 AM",
                    ),
                    CalendarEventCreate(
                        client_id="dup-ev",
                        title="Updated Sync",
                        date="2026-11-15",
                        start_time="10:00 AM",
                        end_time="11:00 AM",
                    ),
                ],
                deleted_client_ids=[],
            ),
        )
        self.assertEqual(len(cal_res.events), 1)
        self.assertEqual(cal_res.events[0].title, "Updated Sync")

        real_upsert_ev = calendar_service.upsert_calendar_event
        ev_calls = 0

        def failing_second_event(*args, **kwargs):
            nonlocal ev_calls
            ev_calls += 1
            if ev_calls == 2:
                raise RuntimeError("Simulated calendar sync crash")
            return real_upsert_ev(*args, **kwargs)

        with patch("app.services.calendar_service.upsert_calendar_event", side_effect=failing_second_event):
            with self.assertRaisesRegex(RuntimeError, "Simulated calendar sync crash"):
                calendar_service.sync_calendar_events(
                    self.db,
                    self.user_a.id,
                    CalendarEventSyncRequest(
                        events=[
                            CalendarEventCreate(
                                client_id="partial-ev",
                                title="Should Not Persist",
                                date="2026-11-16",
                                start_time="9:00 AM",
                                end_time="10:00 AM",
                            ),
                            CalendarEventCreate(
                                client_id="boom-ev",
                                title="Fails",
                                date="2026-11-16",
                                start_time="11:00 AM",
                                end_time="12:00 PM",
                            ),
                        ],
                        deleted_client_ids=["dup-ev"],
                    ),
                )

        verify_db = self.SessionLocal()
        try:
            a_events = calendar_service.list_calendar_events(verify_db, self.user_a.id)
            self.assertEqual([e.client_id for e in a_events], ["dup-ev"])
            self.assertEqual(a_events[0].title, "Updated Sync")
        finally:
            verify_db.close()

    def test_caller_managed_transaction_commit_false_does_not_commit_and_rolls_back(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "caller_tx.db"
            file_engine = create_engine(
                f"sqlite:///{db_path}",
                connect_args={"check_same_thread": False},
            )
            Base.metadata.create_all(bind=file_engine)
            FileSession = sessionmaker(autocommit=False, autoflush=False, bind=file_engine)

            seed_db = FileSession()
            try:
                user = User(
                    email="caller_tx@example.com",
                    full_name="Caller Tx",
                    hashed_password=hash_password("Password123!"),
                    is_active=True,
                )
                seed_db.add(user)
                seed_db.commit()
                seed_db.refresh(user)
                seed_task = task_service.upsert_task(
                    seed_db,
                    user.id,
                    TaskCreate(client_id="persisted-t", title="Original Task"),
                    commit=True,
                )
                seed_ev = calendar_service.upsert_calendar_event(
                    seed_db,
                    user.id,
                    CalendarEventCreate(
                        client_id="persisted-e",
                        title="Original Event",
                        date="2026-11-15",
                        start_time="1:00 PM",
                        end_time="2:00 PM",
                    ),
                    commit=True,
                )
                user_id = user.id
                seed_task_id = seed_task.id
                seed_ev_id = seed_ev.id
            finally:
                seed_db.close()

            caller_db = FileSession()
            observer_db = FileSession()
            try:
                task_service.upsert_task(
                    caller_db,
                    user_id,
                    TaskCreate(client_id="uncommitted-t", title="Pending"),
                    commit=False,
                )
                task_service.update_task_by_id(
                    caller_db,
                    user_id,
                    seed_task_id,
                    TaskUpdate(title="Mutated In Tx"),
                    commit=False,
                )
                calendar_service.update_calendar_event_by_id(
                    caller_db,
                    user_id,
                    seed_ev_id,
                    CalendarEventUpdate(title="Mutated Event"),
                    commit=False,
                )
                caller_db.flush()

                # Observer session cannot see uncommitted changes from commit=False calls
                self.assertEqual(len(task_service.list_tasks(observer_db, user_id)), 1)
                self.assertEqual(
                    task_service.get_task_by_id(observer_db, user_id, seed_task_id).title,
                    "Original Task",
                )
                self.assertEqual(
                    calendar_service.get_calendar_event_by_id(observer_db, user_id, seed_ev_id).title,
                    "Original Event",
                )

                # External caller rollback reverts every service operation cleanly
                caller_db.rollback()
                self.assertEqual(len(task_service.list_tasks(caller_db, user_id)), 1)
                self.assertEqual(
                    task_service.get_task_by_id(caller_db, user_id, seed_task_id).title,
                    "Original Task",
                )
                self.assertEqual(
                    calendar_service.get_calendar_event_by_id(caller_db, user_id, seed_ev_id).title,
                    "Original Event",
                )

                # External caller commit persists caller-managed batch atomically
                task_service.delete_task_by_id(caller_db, user_id, seed_task_id, commit=False)
                calendar_service.delete_calendar_event_by_id(caller_db, user_id, seed_ev_id, commit=False)
                caller_db.commit()
            finally:
                caller_db.close()
                observer_db.close()

            final_db = FileSession()
            try:
                self.assertEqual(task_service.list_tasks(final_db, user_id), [])
                self.assertEqual(calendar_service.list_calendar_events(final_db, user_id), [])
            finally:
                final_db.close()
                file_engine.dispose()

    # ------------------------------------------------------------------
    # 4. REST API Contract & Compatibility Shim Verification
    # ------------------------------------------------------------------
    def test_rest_api_404_messages_delete_payloads_and_legacy_shim(self):
        from app.api.v1.endpoints.task import (
            create_task as legacy_create_task,
            delete_task as legacy_delete_task,
            get_task as legacy_get_task,
            get_tasks as legacy_get_tasks,
            id_counter,
            mock_task_db,
            router as legacy_router,
            update_task as legacy_update_task,
        )

        self.assertIsNotNone(legacy_router)
        self.assertEqual(mock_task_db, [])
        self.assertEqual(id_counter, 1)
        for fn in (legacy_get_tasks, legacy_create_task, legacy_get_task, legacy_update_task, legacy_delete_task):
            self.assertTrue(callable(fn))

        headers = self._register_and_login_headers("compat_user@example.com")

        # Exact 404 details preserved
        r_missing_t_id = self.client.get("/api/v1/tasks/999", headers=headers)
        self.assertEqual(r_missing_t_id.status_code, 404)
        self.assertEqual(r_missing_t_id.json()["detail"], "Task with ID 999 not found")

        r_missing_t_cid = self.client.get("/api/v1/tasks/by-client-id/nope", headers=headers)
        self.assertEqual(r_missing_t_cid.status_code, 404)
        self.assertEqual(r_missing_t_cid.json()["detail"], "Task with client_id 'nope' not found")

        r_missing_e_id = self.client.get("/api/v1/calendar/events/999", headers=headers)
        self.assertEqual(r_missing_e_id.status_code, 404)
        self.assertEqual(r_missing_e_id.json()["detail"], "Calendar event with ID 999 not found")

        r_missing_e_cid = self.client.get("/api/v1/calendar/events/by-client-id/nope", headers=headers)
        self.assertEqual(r_missing_e_cid.status_code, 404)
        self.assertEqual(r_missing_e_cid.json()["detail"], "Calendar event with client_id 'nope' not found")

        # Exact delete payload format preserved for both by-client-id and numeric ID
        t_created = self.client.post(
            "/api/v1/tasks/",
            json={"client_id": "t-del-cid", "title": "Delete By CID"},
            headers=headers,
        ).json()
        t_del = self.client.delete("/api/v1/tasks/by-client-id/t-del-cid", headers=headers)
        self.assertEqual(t_del.status_code, 200)
        self.assertEqual(
            t_del.json(),
            {
                "message": "Task with client_id 't-del-cid' deleted successfully",
                "id": t_created["id"],
                "client_id": "t-del-cid",
            },
        )

        ev_created = self.client.post(
            "/api/v1/calendar/events/",
            json={
                "client_id": "e-del-cid",
                "title": "Delete By CID Event",
                "date": "2026-11-15",
                "start_time": "2:00 PM",
                "end_time": "3:00 PM",
            },
            headers=headers,
        ).json()
        ev_del = self.client.delete(f"/api/v1/calendar/events/{ev_created['id']}", headers=headers)
        self.assertEqual(ev_del.status_code, 200)
        self.assertEqual(
            ev_del.json(),
            {
                "message": f"Calendar event with ID {ev_created['id']} deleted successfully",
                "id": ev_created["id"],
            },
        )

    # ------------------------------------------------------------------
    # 5. Granular Least-Privilege Privacy Matrix & Fail-Closed Production
    # ------------------------------------------------------------------
    def test_granular_privacy_permissions_strict_isolation_and_fail_closed_defaults(self):
        default_perms = UserPrivacyPermissions()
        self.assertTrue(default_perms.allow_general_context)
        self.assertFalse(default_perms.allow_tasks_context)
        self.assertFalse(default_perms.allow_calendar_context)
        self.assertFalse(default_perms.allow_habits_context)
        self.assertFalse(default_perms.allow_preferences_context)
        self.assertFalse(default_perms.allow_personal_context)
        self.assertFalse(default_perms.allow_finance_context)
        self.assertFalse(default_perms.allow_private_notes)
        self.assertFalse(default_perms.ephemeral_mode)

        engine = PrivacyEngine()
        level2_provider = MockProvider(allow_personal=True, configured_zdr_flag=False)
        verified_zdr_provider = MockProvider(
            allow_personal=True,
            allow_minimized_finance=True,
            configured_zdr_flag=True,
            provider_account_zdr_verified=True,
        )

        # allow_general_context=True never bypasses personal/task/calendar/finance/private-note blocks
        for blocked_call in (
            {"messages": [AIMessage(role="user", content="Summarize my tasks")], "requested_scopes": []},
            {"messages": [AIMessage(role="user", content="What's on my calendar?")], "requested_scopes": []},
            {"messages": [AIMessage(role="user", content="Email alice@example.com")], "requested_scopes": []},
            {"messages": [AIMessage(role="user", content="My checking balance is $500")], "requested_scopes": []},
            {"messages": [AIMessage(role="user", content="Hello")], "requested_scopes": ["tasks"]},
            {"messages": [AIMessage(role="user", content="Hello")], "requested_scopes": ["calendar"]},
            {"messages": [AIMessage(role="user", content="Hello")], "requested_scopes": ["habits"]},
            {"messages": [AIMessage(role="user", content="Hello")], "requested_scopes": ["preferences"]},
            {"messages": [AIMessage(role="user", content="Hello")], "requested_scopes": ["finance"]},
        ):
            with self.assertRaises(PrivacyPolicyBlockedError, msg=str(blocked_call)):
                engine.evaluate_request(
                    provider=verified_zdr_provider,
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(allow_general_context=True),
                    **blocked_call,
                )

        # allow_general_context=False blocks even Level 1 general chat
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=level2_provider,
                app_settings=settings,
                permissions=UserPrivacyPermissions(allow_general_context=False),
                messages=[AIMessage(role="user", content="What is deep work?")],
                requested_scopes=["general"],
            )

        # Tasks-only grants Tasks, blocks Calendar, Habits, Preferences, Personal PII, Finance, Private Notes
        tasks_only = UserPrivacyPermissions(allow_tasks_context=True)
        tasks_eval = engine.evaluate_request(
            provider=level2_provider,
            app_settings=settings,
            permissions=tasks_only,
            messages=[AIMessage(role="user", content="Summarize my tasks for today")],
            requested_scopes=["tasks"],
            context_items=[ContextItem(source=ContextSource.TASKS, summary_text="2 pending tasks")],
        )
        self.assertEqual(tasks_eval.effective_privacy_level, PrivacyLevel.PERSONAL)

        for disallowed_under_tasks in (
            {"messages": [AIMessage(role="user", content="What's on my calendar?")], "requested_scopes": ["calendar"]},
            {"messages": [AIMessage(role="user", content="Check my calendar schedule")], "requested_scopes": []},
            {"messages": [AIMessage(role="user", content="Plan day")], "requested_scopes": ["tasks", "calendar"]},
            {"messages": [AIMessage(role="user", content="Review habits")], "requested_scopes": ["habits"]},
            {"messages": [AIMessage(role="user", content="Show preferences")], "requested_scopes": ["preferences"]},
            {"messages": [AIMessage(role="user", content="Email alice@example.com about my tasks")], "requested_scopes": ["tasks"]},
            {"messages": [AIMessage(role="user", content="My tasks for my doctor")], "requested_scopes": ["tasks"]},
            {
                "messages": [AIMessage(role="user", content="Review notes")],
                "context_items": [
                    ContextItem(
                        source=ContextSource.PRIVATE_NOTES,
                        summary_text="2 reflection themes",
                        metadata={"is_minimized_aggregate": True},
                    )
                ],
            },
        ):
            with self.assertRaises(PrivacyPolicyBlockedError, msg=str(disallowed_under_tasks)):
                engine.evaluate_request(
                    provider=verified_zdr_provider,
                    app_settings=settings,
                    permissions=tasks_only,
                    **disallowed_under_tasks,
                )

        # Calendar-only grants Calendar, blocks Tasks, Habits, Preferences, Personal PII, Finance, Private Notes
        calendar_only = UserPrivacyPermissions(allow_calendar_context=True)
        cal_eval = engine.evaluate_request(
            provider=level2_provider,
            app_settings=settings,
            permissions=calendar_only,
            messages=[AIMessage(role="user", content="What's on my calendar?")],
            requested_scopes=["calendar"],
            context_items=[ContextItem(source=ContextSource.CALENDAR, summary_text="1 block at 10am")],
        )
        self.assertEqual(cal_eval.effective_privacy_level, PrivacyLevel.PERSONAL)

        for disallowed_under_calendar in (
            {"messages": [AIMessage(role="user", content="Show my tasks")], "requested_scopes": ["tasks"]},
            {"messages": [AIMessage(role="user", content="Show my tasks")], "requested_scopes": []},
            {"messages": [AIMessage(role="user", content="Habits")], "requested_scopes": ["habits"]},
            {"messages": [AIMessage(role="user", content="Call 555-234-5678 before my meeting")], "requested_scopes": ["calendar"]},
        ):
            with self.assertRaises(PrivacyPolicyBlockedError, msg=str(disallowed_under_calendar)):
                engine.evaluate_request(
                    provider=verified_zdr_provider,
                    app_settings=settings,
                    permissions=calendar_only,
                    **disallowed_under_calendar,
                )

        # Habits & Preferences require their own independent permissions
        self.assertEqual(
            engine.evaluate_request(
                provider=level2_provider,
                app_settings=settings,
                permissions=UserPrivacyPermissions(allow_habits_context=True),
                messages=[AIMessage(role="user", content="Streak check")],
                requested_scopes=["habits"],
            ).effective_privacy_level,
            PrivacyLevel.PERSONAL,
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=level2_provider,
                app_settings=settings,
                permissions=UserPrivacyPermissions(allow_habits_context=True),
                messages=[AIMessage(role="user", content="Preference check")],
                requested_scopes=["preferences"],
            )
        self.assertEqual(
            engine.evaluate_request(
                provider=level2_provider,
                app_settings=settings,
                permissions=UserPrivacyPermissions(allow_preferences_context=True),
                messages=[AIMessage(role="user", content="Preference check")],
                requested_scopes=["preferences"],
            ).effective_privacy_level,
            PrivacyLevel.PERSONAL,
        )

        # allow_personal_context=True governs PII/free-text personal disclosures ONLY (never Tasks/Calendar/Habits/Prefs/Finance)
        pii_eval = engine.evaluate_request(
            provider=level2_provider,
            app_settings=settings,
            permissions=UserPrivacyPermissions(allow_personal_context=True),
            messages=[AIMessage(role="user", content="Draft an intro to reach me at alice@example.com")],
        )
        self.assertEqual(pii_eval.effective_privacy_level, PrivacyLevel.PERSONAL)
        self.assertEqual(pii_eval.redactions_applied, 1)

        for disallowed_under_personal_only in (
            {"messages": [AIMessage(role="user", content="Plan day")], "requested_scopes": ["tasks"]},
            {"messages": [AIMessage(role="user", content="Summarize my tasks")], "requested_scopes": []},
            {"messages": [AIMessage(role="user", content="Plan day")], "requested_scopes": ["calendar"]},
            {"messages": [AIMessage(role="user", content="What's on my calendar?")], "requested_scopes": []},
            {"messages": [AIMessage(role="user", content="Habits")], "requested_scopes": ["habits"]},
            {"messages": [AIMessage(role="user", content="Preferences")], "requested_scopes": ["preferences"]},
            {"messages": [AIMessage(role="user", content="Budget")], "requested_scopes": ["finance"]},
        ):
            with self.assertRaises(PrivacyPolicyBlockedError, msg=str(disallowed_under_personal_only)):
                engine.evaluate_request(
                    provider=verified_zdr_provider,
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(allow_personal_context=True),
                    **disallowed_under_personal_only,
                )

        # Finance-only and Private-notes-only operate independently without requiring allow_personal_context
        fin_eval = engine.evaluate_request(
            provider=verified_zdr_provider,
            app_settings=settings,
            permissions=UserPrivacyPermissions(allow_finance_context=True),
            messages=[AIMessage(role="user", content="High-level category trend")],
            context_items=[
                ContextItem(
                    source=ContextSource.FINANCE_BUDGETS,
                    summary_text="Category allocation adherence at 82 percent.",
                    metadata={"is_minimized_aggregate": True},
                )
            ],
        )
        self.assertEqual(fin_eval.effective_privacy_level, PrivacyLevel.SENSITIVE)

        notes_eval = engine.evaluate_request(
            provider=verified_zdr_provider,
            app_settings=settings,
            permissions=UserPrivacyPermissions(allow_private_notes=True),
            messages=[AIMessage(role="user", content="Review journal themes")],
            context_items=[
                ContextItem(
                    source=ContextSource.PRIVATE_NOTES,
                    summary_text="High-level theme count: 2 reflection themes.",
                    metadata={"is_minimized_aggregate": True},
                )
            ],
        )
        self.assertEqual(notes_eval.effective_privacy_level, PrivacyLevel.SENSITIVE)

        # Finance permission cannot unlock Private Notes, and Private Notes cannot unlock Finance
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=verified_zdr_provider,
                app_settings=settings,
                permissions=UserPrivacyPermissions(allow_private_notes=True),
                messages=[AIMessage(role="user", content="Spending check")],
                context_items=[
                    ContextItem(
                        source=ContextSource.FINANCE_BILLS,
                        summary_text="2 recurring categories active.",
                        metadata={"is_minimized_aggregate": True},
                    )
                ],
            )

        # Ephemeral mode blocks all personal/domain scopes even if all granular permissions are True
        ephemeral_all_granted = UserPrivacyPermissions(
            allow_general_context=True,
            allow_tasks_context=True,
            allow_calendar_context=True,
            allow_habits_context=True,
            allow_preferences_context=True,
            allow_personal_context=True,
            allow_finance_context=True,
            allow_private_notes=True,
            ephemeral_mode=True,
        )
        for blocked_ephemeral in (
            {"messages": [AIMessage(role="user", content="Plan day")], "requested_scopes": ["tasks"]},
            {"messages": [AIMessage(role="user", content="Schedule check")], "requested_scopes": ["calendar"]},
            {"messages": [AIMessage(role="user", content="Summarize my tasks")], "requested_scopes": []},
            {"messages": [AIMessage(role="user", content="What's on my calendar?")], "requested_scopes": []},
            {
                "messages": [AIMessage(role="user", content="Notes")],
                "context_items": [
                    ContextItem(
                        source=ContextSource.PRIVATE_NOTES,
                        summary_text="1 theme",
                        metadata={"is_minimized_aggregate": True},
                    )
                ],
            },
        ):
            with self.assertRaises(PrivacyPolicyBlockedError, msg=str(blocked_ephemeral)):
                engine.evaluate_request(
                    provider=verified_zdr_provider,
                    app_settings=settings,
                    permissions=ephemeral_all_granted,
                    **blocked_ephemeral,
                )

    def test_production_ai_endpoint_permissions_stay_strictly_fail_closed(self):
        os.environ["AI_ENABLED"] = "true"
        os.environ["GROQ_API_KEY"] = "gsk_dummy_stage4_key"
        settings.reload_config(dotenv_path=None)

        prod_perms = get_user_privacy_permissions()
        self.assertTrue(prod_perms.allow_general_context)
        self.assertFalse(prod_perms.allow_tasks_context)
        self.assertFalse(prod_perms.allow_calendar_context)
        self.assertFalse(prod_perms.allow_habits_context)
        self.assertFalse(prod_perms.allow_preferences_context)
        self.assertFalse(prod_perms.allow_personal_context)
        self.assertFalse(prod_perms.allow_finance_context)
        self.assertFalse(prod_perms.allow_private_notes)
        self.assertFalse(prod_perms.ephemeral_mode)

        headers = self._register_and_login_headers("ai_fail_closed@example.com")
        disable_res = self.client.put(
            "/api/v1/ai/permissions",
            json={
                "allow_tasks_context": False,
                "allow_tasks_write": False,
                "allow_calendar_context": False,
                "allow_calendar_write": False,
                "allow_finance_context": False,
                "allow_private_notes": False,
                "allow_personal_context": False,
            },
            headers=headers,
        )
        self.assertEqual(disable_res.status_code, 200)
        for scope in ("tasks", "calendar", "habits", "preferences", "finance"):
            res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Help me review this", "context_scopes": [scope]},
                headers=headers,
            )
            self.assertEqual(res.status_code, 403, msg=scope)
            self.assertEqual(res.json()["error_code"], "privacy_policy_blocked")

        for free_text in (
            "Summarize my tasks for tomorrow",
            "What's on my calendar today?",
            "Email alice@example.com",
            "My checking balance is $1200",
        ):
            res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": free_text, "context_scopes": []},
                headers=headers,
            )
            self.assertEqual(res.status_code, 403, msg=free_text)
            self.assertEqual(res.json()["error_code"], "privacy_policy_blocked")


if __name__ == "__main__":
    unittest.main()
