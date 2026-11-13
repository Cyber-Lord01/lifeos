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

from app.core.database import Base, get_db

TEST_DB_FILE = backend_dir / "test_persistence.db"


class TestDatabasePersistence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Remove any lingering test database file
        if TEST_DB_FILE.exists():
            TEST_DB_FILE.unlink()

        cls.engine = create_engine(
            f"sqlite:///{TEST_DB_FILE}",
            connect_args={"check_same_thread": False},
        )
        cls.SessionLocal = sessionmaker(
            autocommit=False,
            autoflush=False,
            bind=cls.engine,
        )
        Base.metadata.create_all(bind=cls.engine)

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()
        if TEST_DB_FILE.exists():
            TEST_DB_FILE.unlink()

    def _get_test_client(self):
        """Simulates booting a new application instance with fresh dependency injection."""
        def override_get_db():
            db = self.SessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db
        return TestClient(app)

    def test_persistence_across_backend_restarts(self):
        # --- PHASE 1: Initial App Boot ---
        client_session_1 = self._get_test_client()

        # Register persistent user
        reg_res = client_session_1.post(
            "/api/v1/auth/register",
            json={
                "email": "persist@example.com",
                "full_name": "Persist User",
                "password": "PersistPassword123!",
            },
        )
        self.assertEqual(reg_res.status_code, 201)

        # Login to obtain access token
        login_res = client_session_1.post(
            "/api/v1/auth/login",
            json={
                "email": "persist@example.com",
                "password": "PersistPassword123!",
            },
        ).json()
        token = login_res["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # Create two tasks
        t1_res = client_session_1.post(
            "/api/v1/tasks/",
            json={
                "title": "Persistent Task 1",
                "description": "Must survive restart",
                "priority": "high",
                "category": "Architecture",
            },
            headers=headers,
        )
        self.assertEqual(t1_res.status_code, 201)
        t1_data = t1_res.json()
        t1_id = t1_data["id"]

        t2_res = client_session_1.post(
            "/api/v1/tasks/",
            json={
                "title": "Persistent Task 2",
                "priority": "low",
                "category": "Operations",
            },
            headers=headers,
        )
        self.assertEqual(t2_res.status_code, 201)
        t2_id = t2_res.json()["id"]

        # Simulate backend shutdown / process exit
        app.dependency_overrides.clear()
        del client_session_1

        # --- PHASE 2: Backend Restart Simulation 1 ---
        client_session_2 = self._get_test_client()

        # Fetch all tasks from restarted instance
        list_res = client_session_2.get("/api/v1/tasks/", headers=headers)
        self.assertEqual(list_res.status_code, 200)
        tasks = list_res.json()
        self.assertEqual(len(tasks), 2)

        # Verify task 1 details survived intact
        task1 = next(t for t in tasks if t["id"] == t1_id)
        self.assertEqual(task1["title"], "Persistent Task 1")
        self.assertEqual(task1["description"], "Must survive restart")
        self.assertEqual(task1["priority"], "high")
        self.assertEqual(task1["category"], "Architecture")
        self.assertFalse(task1["is_completed"])

        # Update task 1 on the restarted backend
        patch_res = client_session_2.patch(
            f"/api/v1/tasks/{t1_id}",
            json={"is_completed": True, "priority": "urgent"},
            headers=headers,
        )
        self.assertEqual(patch_res.status_code, 200)
        self.assertTrue(patch_res.json()["is_completed"])

        # Simulate second backend shutdown
        app.dependency_overrides.clear()
        del client_session_2

        # --- PHASE 3: Backend Restart Simulation 2 ---
        client_session_3 = self._get_test_client()

        # Verify the updated state survived the second restart
        get_res = client_session_3.get(f"/api/v1/tasks/{t1_id}", headers=headers)
        self.assertEqual(get_res.status_code, 200)
        self.assertTrue(get_res.json()["is_completed"])
        self.assertEqual(get_res.json()["priority"], "urgent")

        # Delete task 2
        del_res = client_session_3.delete(f"/api/v1/tasks/{t2_id}", headers=headers)
        self.assertEqual(del_res.status_code, 200)

        # Simulate third backend shutdown
        app.dependency_overrides.clear()
        del client_session_3

        # --- PHASE 4: Backend Restart Simulation 3 ---
        client_session_4 = self._get_test_client()

        # Verify deletion persisted: task 2 should return 404
        get_deleted = client_session_4.get(f"/api/v1/tasks/{t2_id}", headers=headers)
        self.assertEqual(get_deleted.status_code, 404)

        # Only task 1 should remain in the database
        final_list = client_session_4.get("/api/v1/tasks/", headers=headers).json()
        self.assertEqual(len(final_list), 1)
        self.assertEqual(final_list[0]["id"], t1_id)

        app.dependency_overrides.clear()


if __name__ == "__main__":
    unittest.main()
