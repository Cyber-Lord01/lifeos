import os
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


class TestTasksAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Use an isolated in-memory SQLite database with StaticPool for the API test suite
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
        # Create fresh tables for each test
        Base.metadata.create_all(bind=self.test_engine)

        def override_get_db():
            db = self.TestingSessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

        # Register and login default test user
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "taskuser@example.com",
                "full_name": "Task Test User",
                "password": "Password123!",
            },
        )
        login_res = self.client.post(
            "/api/v1/auth/login",
            json={
                "email": "taskuser@example.com",
                "password": "Password123!",
            },
        ).json()
        self.token = login_res["access_token"]
        self.auth_headers = {"Authorization": f"Bearer {self.token}"}

    def tearDown(self):
        # Drop all tables after each test
        Base.metadata.drop_all(bind=self.test_engine)
        app.dependency_overrides.clear()

    def test_health_check(self):
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["status"], "online")

    def test_root(self):
        res = self.client.get("/")
        self.assertEqual(res.status_code, 200)
        self.assertIn("docs_url", res.json())

    def test_create_and_get_tasks(self):
        res = self.client.post(
            "/api/v1/tasks/",
            json={"title": "Task 1", "priority": "high"},
            headers=self.auth_headers,
        )
        self.assertEqual(res.status_code, 201)
        created = res.json()
        self.assertEqual(created["id"], 1)
        self.assertEqual(created["title"], "Task 1")
        self.assertEqual(created["priority"], "high")
        self.assertFalse(created["is_completed"])

        res_list = self.client.get("/api/v1/tasks/", headers=self.auth_headers)
        self.assertEqual(res_list.status_code, 200)
        tasks = res_list.json()
        self.assertEqual(len(tasks), 1)
        self.assertEqual(tasks[0]["title"], "Task 1")

    def test_get_task_by_id(self):
        post_res = self.client.post(
            "/api/v1/tasks/",
            json={"title": "Target Task"},
            headers=self.auth_headers,
        )
        task_id = post_res.json()["id"]

        get_res = self.client.get(
            f"/api/v1/tasks/{task_id}", headers=self.auth_headers
        )
        self.assertEqual(get_res.status_code, 200)
        self.assertEqual(get_res.json()["id"], task_id)
        self.assertEqual(get_res.json()["title"], "Target Task")

    def test_get_nonexistent_task(self):
        res = self.client.get("/api/v1/tasks/999", headers=self.auth_headers)
        self.assertEqual(res.status_code, 404)
        self.assertIn("not found", res.json()["detail"].lower())

    def test_update_task(self):
        post_res = self.client.post(
            "/api/v1/tasks/",
            json={"title": "Pending Task"},
            headers=self.auth_headers,
        )
        task_id = post_res.json()["id"]

        patch_res = self.client.patch(
            f"/api/v1/tasks/{task_id}",
            json={"is_completed": True, "priority": "urgent"},
            headers=self.auth_headers,
        )
        self.assertEqual(patch_res.status_code, 200)
        updated = patch_res.json()
        self.assertTrue(updated["is_completed"])
        self.assertEqual(updated["priority"], "urgent")
        self.assertEqual(updated["title"], "Pending Task")

    def test_update_nonexistent_task(self):
        patch_res = self.client.patch(
            "/api/v1/tasks/9999",
            json={"title": "New Title"},
            headers=self.auth_headers,
        )
        self.assertEqual(patch_res.status_code, 404)
        self.assertIn("not found", patch_res.json()["detail"].lower())

    def test_delete_task_success(self):
        # Create 3 tasks
        t1 = self.client.post(
            "/api/v1/tasks/", json={"title": "Task One"}, headers=self.auth_headers
        ).json()
        t2 = self.client.post(
            "/api/v1/tasks/", json={"title": "Task Two"}, headers=self.auth_headers
        ).json()
        t3 = self.client.post(
            "/api/v1/tasks/", json={"title": "Task Three"}, headers=self.auth_headers
        ).json()

        # Delete the middle task (Task Two)
        delete_res = self.client.delete(
            f"/api/v1/tasks/{t2['id']}", headers=self.auth_headers
        )
        self.assertEqual(delete_res.status_code, 200)
        data = delete_res.json()
        self.assertEqual(data["id"], t2["id"])
        self.assertIn("deleted successfully", data["message"])

        # Verify t2 is gone
        get_res = self.client.get(
            f"/api/v1/tasks/{t2['id']}", headers=self.auth_headers
        )
        self.assertEqual(get_res.status_code, 404)

        # Verify only t2 was deleted: t1 and t3 remain intact
        list_res = self.client.get("/api/v1/tasks/", headers=self.auth_headers)
        remaining_ids = [t["id"] for t in list_res.json()]
        self.assertEqual(remaining_ids, [t1["id"], t3["id"]])

    def test_delete_nonexistent_task(self):
        delete_res = self.client.delete(
            "/api/v1/tasks/88888", headers=self.auth_headers
        )
        self.assertEqual(delete_res.status_code, 404)
        self.assertIn("not found", delete_res.json()["detail"].lower())

    def test_delete_invalid_task_id_format(self):
        delete_res = self.client.delete(
            "/api/v1/tasks/invalid-id", headers=self.auth_headers
        )
        self.assertEqual(delete_res.status_code, 422)

    def test_openapi_delete_endpoint_present(self):
        openapi_res = self.client.get("/openapi.json")
        self.assertEqual(openapi_res.status_code, 200)
        openapi = openapi_res.json()
        task_item_path = openapi["paths"].get("/api/v1/tasks/{task_id}")
        self.assertIsNotNone(task_item_path)
        self.assertIn("delete", task_item_path)
        self.assertEqual(task_item_path["delete"]["tags"], ["Tasks"])

    def test_docs_page_loads(self):
        docs_res = self.client.get("/docs")
        self.assertEqual(docs_res.status_code, 200)
        self.assertIn("swagger-ui", docs_res.text.lower())


if __name__ == "__main__":
    unittest.main()
