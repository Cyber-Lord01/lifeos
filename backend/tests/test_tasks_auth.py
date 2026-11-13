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


class TestTasksAuthAndOwnership(unittest.TestCase):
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

        # Register User A and User B
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "userA@example.com",
                "full_name": "User Alpha",
                "password": "PasswordAlpha123!",
            },
        )
        login_a = self.client.post(
            "/api/v1/auth/login",
            json={
                "email": "userA@example.com",
                "password": "PasswordAlpha123!",
            },
        ).json()
        self.token_a = login_a["access_token"]
        self.headers_a = {"Authorization": f"Bearer {self.token_a}"}

        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "userB@example.com",
                "full_name": "User Beta",
                "password": "PasswordBeta123!",
            },
        )
        login_b = self.client.post(
            "/api/v1/auth/login",
            json={
                "email": "userB@example.com",
                "password": "PasswordBeta123!",
            },
        ).json()
        self.token_b = login_b["access_token"]
        self.headers_b = {"Authorization": f"Bearer {self.token_b}"}

    def tearDown(self):
        Base.metadata.drop_all(bind=self.test_engine)
        app.dependency_overrides.clear()

    def test_unauthenticated_requests_return_401(self):
        # GET all tasks
        self.assertEqual(self.client.get("/api/v1/tasks/").status_code, 401)
        # POST task
        self.assertEqual(
            self.client.post("/api/v1/tasks/", json={"title": "Test"}).status_code, 401
        )
        # GET by ID
        self.assertEqual(self.client.get("/api/v1/tasks/1").status_code, 401)
        # PATCH
        self.assertEqual(
            self.client.patch("/api/v1/tasks/1", json={"title": "Updated"}).status_code,
            401,
        )
        # DELETE
        self.assertEqual(self.client.delete("/api/v1/tasks/1").status_code, 401)

    def test_user_task_isolation_and_ownership(self):
        # User A creates Task A1 and Task A2
        t_a1 = self.client.post(
            "/api/v1/tasks/",
            json={"title": "Task A1", "priority": "high"},
            headers=self.headers_a,
        ).json()
        t_a2 = self.client.post(
            "/api/v1/tasks/",
            json={"title": "Task A2", "priority": "medium"},
            headers=self.headers_a,
        ).json()

        # User B creates Task B1
        t_b1 = self.client.post(
            "/api/v1/tasks/",
            json={"title": "Task B1", "priority": "low"},
            headers=self.headers_b,
        ).json()

        # User A lists tasks -> only A1 and A2
        list_a = self.client.get("/api/v1/tasks/", headers=self.headers_a).json()
        ids_a = [t["id"] for t in list_a]
        self.assertEqual(len(list_a), 2)
        self.assertIn(t_a1["id"], ids_a)
        self.assertIn(t_a2["id"], ids_a)
        self.assertNotIn(t_b1["id"], ids_a)

        # User B lists tasks -> only B1
        list_b = self.client.get("/api/v1/tasks/", headers=self.headers_b).json()
        ids_b = [t["id"] for t in list_b]
        self.assertEqual(len(list_b), 1)
        self.assertEqual(ids_b, [t_b1["id"]])

        # User A can get, update, and delete Task A1
        get_a1 = self.client.get(
            f"/api/v1/tasks/{t_a1['id']}", headers=self.headers_a
        )
        self.assertEqual(get_a1.status_code, 200)

        patch_a1 = self.client.patch(
            f"/api/v1/tasks/{t_a1['id']}",
            json={"is_completed": True},
            headers=self.headers_a,
        )
        self.assertEqual(patch_a1.status_code, 200)
        self.assertTrue(patch_a1.json()["is_completed"])

        del_a1 = self.client.delete(
            f"/api/v1/tasks/{t_a1['id']}", headers=self.headers_a
        )
        self.assertEqual(del_a1.status_code, 200)

    def test_cross_user_access_returns_404_preventing_id_enumeration(self):
        # User A creates a secret task
        t_a = self.client.post(
            "/api/v1/tasks/",
            json={"title": "User A Private Note"},
            headers=self.headers_a,
        ).json()
        task_id = t_a["id"]

        # User B attempts to GET User A's task
        res_get = self.client.get(
            f"/api/v1/tasks/{task_id}", headers=self.headers_b
        )
        self.assertEqual(res_get.status_code, 404)
        self.assertIn("not found", res_get.json()["detail"].lower())

        # User B attempts to PATCH User A's task
        res_patch = self.client.patch(
            f"/api/v1/tasks/{task_id}",
            json={"title": "Hacked Title"},
            headers=self.headers_b,
        )
        self.assertEqual(res_patch.status_code, 404)

        # Verify User A's task title was not modified
        verify_a = self.client.get(
            f"/api/v1/tasks/{task_id}", headers=self.headers_a
        ).json()
        self.assertEqual(verify_a["title"], "User A Private Note")

        # User B attempts to DELETE User A's task
        res_del = self.client.delete(
            f"/api/v1/tasks/{task_id}", headers=self.headers_b
        )
        self.assertEqual(res_del.status_code, 404)

        # Verify User A's task still exists
        verify_still_exists = self.client.get(
            f"/api/v1/tasks/{task_id}", headers=self.headers_a
        )
        self.assertEqual(verify_still_exists.status_code, 200)


if __name__ == "__main__":
    unittest.main()
