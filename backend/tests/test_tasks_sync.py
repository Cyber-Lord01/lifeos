import sys
from pathlib import Path
import unittest

# Ensure backend root and virtualenv are available
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from main import app
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db


class TestTasksSyncAPI(unittest.TestCase):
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

        self.headers_a = self._register_and_login("sync_a@example.com", "Sync Alpha", "PasswordA123!")
        self.headers_b = self._register_and_login("sync_b@example.com", "Sync Beta", "PasswordB123!")

    def tearDown(self):
        Base.metadata.drop_all(bind=self.test_engine)
        app.dependency_overrides.clear()

    def _register_and_login(self, email: str, full_name: str, password: str) -> dict:
        self.client.post(
            "/api/v1/auth/register",
            json={"email": email, "full_name": full_name, "password": password},
        )
        login = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": password},
        ).json()
        return {"Authorization": f"Bearer {login['access_token']}"}

    def test_unauthenticated_sync_routes_return_401(self):
        self.assertEqual(
            self.client.post("/api/v1/tasks/sync", json={"tasks": [], "deleted_client_ids": []}).status_code,
            401,
        )
        self.assertEqual(self.client.get("/api/v1/tasks/by-client-id/task-1").status_code, 401)
        self.assertEqual(
            self.client.patch("/api/v1/tasks/by-client-id/task-1", json={"title": "X"}).status_code,
            401,
        )
        self.assertEqual(self.client.delete("/api/v1/tasks/by-client-id/task-1").status_code, 401)

    def test_extended_fields_and_checklist_roundtrip(self):
        payload = {
            "client_id": "task-1731420000-abc1",
            "title": "Finalize Q4 Roadmap",
            "description": "Coordinate with engineering & finance",
            "priority": "high",
            "category": "Quarterly Planning",
            "domain": "work",
            "project_tag": "Quarterly Planning",
            "ritual_time": "morning",
            "schedule_bucket": "today",
            "show_on_today_view": True,
            "is_daily_goal": True,
            "is_routine": False,
            "is_priority": True,
            "due_date": "2026-11-15T09:00:00",
            "time_slot": "09:00 AM",
            "is_completed": False,
            "checklist": [
                {"id": "sub-1", "title": "Review KPIs", "completed": True},
                {"id": "sub-2", "title": "Share deck", "completed": False},
            ],
        }
        create_res = self.client.post("/api/v1/tasks/", json=payload, headers=self.headers_a)
        self.assertEqual(create_res.status_code, 201)
        created = create_res.json()
        self.assertEqual(created["client_id"], "task-1731420000-abc1")
        self.assertEqual(created["domain"], "work")
        self.assertEqual(created["ritual_time"], "morning")
        self.assertEqual(created["schedule_bucket"], "today")
        self.assertTrue(created["is_daily_goal"])
        self.assertTrue(created["is_priority"])
        self.assertEqual(created["time_slot"], "09:00 AM")
        self.assertEqual(len(created["checklist"]), 2)
        self.assertTrue(created["checklist"][0]["completed"])
        self.assertFalse(created["checklist"][1]["completed"])

        # Fetch via by-client-id
        get_res = self.client.get(
            "/api/v1/tasks/by-client-id/task-1731420000-abc1", headers=self.headers_a
        )
        self.assertEqual(get_res.status_code, 200)
        self.assertEqual(get_res.json()["id"], created["id"])
        self.assertEqual(len(get_res.json()["checklist"]), 2)

    def test_post_upsert_idempotency_prevents_duplicates(self):
        client_id = "task-idem-100"
        res1 = self.client.post(
            "/api/v1/tasks/",
            json={"client_id": client_id, "title": "Draft v1", "is_completed": False},
            headers=self.headers_a,
        )
        self.assertEqual(res1.status_code, 201)
        id1 = res1.json()["id"]

        # Repeat POST with same client_id and modified fields
        res2 = self.client.post(
            "/api/v1/tasks/",
            json={"client_id": client_id, "title": "Draft v2", "is_completed": True},
            headers=self.headers_a,
        )
        self.assertEqual(res2.status_code, 201)
        self.assertEqual(res2.json()["id"], id1)
        self.assertEqual(res2.json()["title"], "Draft v2")
        self.assertTrue(res2.json()["is_completed"])

        # Only 1 record exists
        list_res = self.client.get("/api/v1/tasks/", headers=self.headers_a).json()
        self.assertEqual(len(list_res), 1)

    def test_by_client_id_patch_checklist_and_delete(self):
        client_id = "task-sub-patch-1"
        self.client.post(
            "/api/v1/tasks/",
            json={
                "client_id": client_id,
                "title": "Checklist Parent",
                "checklist": [{"id": "s1", "title": "Step 1", "completed": False}],
            },
            headers=self.headers_a,
        )

        patch_res = self.client.patch(
            f"/api/v1/tasks/by-client-id/{client_id}",
            json={
                "is_completed": True,
                "completed_at": "2026-11-12T20:15:00",
                "checklist": [{"id": "s1", "title": "Step 1", "completed": True}],
            },
            headers=self.headers_a,
        )
        self.assertEqual(patch_res.status_code, 200)
        patched = patch_res.json()
        self.assertTrue(patched["is_completed"])
        self.assertIsNotNone(patched["completed_at"])
        self.assertTrue(patched["checklist"][0]["completed"])

        del_res = self.client.delete(
            f"/api/v1/tasks/by-client-id/{client_id}", headers=self.headers_a
        )
        self.assertEqual(del_res.status_code, 200)
        self.assertEqual(
            self.client.get(f"/api/v1/tasks/by-client-id/{client_id}", headers=self.headers_a).status_code,
            404,
        )

    def test_bulk_sync_upsert_and_tombstones_idempotent(self):
        # Pre-existing server task that will be deleted via tombstone
        self.client.post(
            "/api/v1/tasks/",
            json={"client_id": "t-to-delete", "title": "Stale Task"},
            headers=self.headers_a,
        )
        # Pre-existing server task that will be updated
        self.client.post(
            "/api/v1/tasks/",
            json={"client_id": "t-to-update", "title": "Old Title"},
            headers=self.headers_a,
        )

        sync_payload = {
            "tasks": [
                {"client_id": "t-to-update", "title": "Updated Title", "priority": "high"},
                {"client_id": "t-new-offline", "title": "Created Offline", "domain": "health"},
            ],
            "deleted_client_ids": ["t-to-delete", "t-nonexistent-tombstone"],
        }

        sync_res1 = self.client.post("/api/v1/tasks/sync", json=sync_payload, headers=self.headers_a)
        self.assertEqual(sync_res1.status_code, 200)
        body1 = sync_res1.json()
        client_ids_1 = [t["client_id"] for t in body1["tasks"]]
        self.assertEqual(sorted(client_ids_1), ["t-new-offline", "t-to-update"])
        self.assertNotIn("t-to-delete", client_ids_1)

        # Repeated identical sync call does not duplicate records
        sync_res2 = self.client.post("/api/v1/tasks/sync", json=sync_payload, headers=self.headers_a)
        self.assertEqual(sync_res2.status_code, 200)
        body2 = sync_res2.json()
        self.assertEqual(len(body2["tasks"]), 2)

    def test_multi_user_same_client_id_isolation(self):
        # Both User A and User B use seed client_id 't-m1' independently
        res_a = self.client.post(
            "/api/v1/tasks/",
            json={"client_id": "t-m1", "title": "User A Seed Task"},
            headers=self.headers_a,
        )
        res_b = self.client.post(
            "/api/v1/tasks/",
            json={"client_id": "t-m1", "title": "User B Seed Task"},
            headers=self.headers_b,
        )
        self.assertEqual(res_a.status_code, 201)
        self.assertEqual(res_b.status_code, 201)
        self.assertNotEqual(res_a.json()["id"], res_b.json()["id"])

        # User B deletes 't-m1' via tombstone sync — User A's 't-m1' must remain intact!
        self.client.post(
            "/api/v1/tasks/sync",
            json={"tasks": [], "deleted_client_ids": ["t-m1"]},
            headers=self.headers_b,
        )

        list_a = self.client.get("/api/v1/tasks/", headers=self.headers_a).json()
        list_b = self.client.get("/api/v1/tasks/", headers=self.headers_b).json()
        self.assertEqual(len(list_a), 1)
        self.assertEqual(list_a[0]["title"], "User A Seed Task")
        self.assertEqual(len(list_b), 0)

        # User B trying to access User A's unique client_id gets 404
        self.client.post(
            "/api/v1/tasks/",
            json={"client_id": "only-a-secret", "title": "Secret"},
            headers=self.headers_a,
        )
        self.assertEqual(
            self.client.get("/api/v1/tasks/by-client-id/only-a-secret", headers=self.headers_b).status_code,
            404,
        )


if __name__ == "__main__":
    unittest.main()
