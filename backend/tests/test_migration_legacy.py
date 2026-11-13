import os
import sqlite3
import sys
from pathlib import Path
import unittest

# Ensure backend root and virtualenv are available
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

import main  # Ensures virtualenv site-packages are on sys.path
from alembic.config import Config
from alembic import command

MIGRATION_TEST_DB = backend_dir / "test_legacy_migration.db"


class TestLegacyMigrationStrategy(unittest.TestCase):
    def setUp(self):
        if MIGRATION_TEST_DB.exists():
            MIGRATION_TEST_DB.unlink()

        # Step 1: Create a database at the initial revision (6a6563a357cb)
        alembic_cfg = Config(str(backend_dir / "alembic.ini"))
        alembic_cfg.set_main_option("sqlalchemy.url", f"sqlite:///{MIGRATION_TEST_DB}")
        command.upgrade(alembic_cfg, "6a6563a357cb")

        # Step 2: Insert pre-auth existing task records directly into the old tasks table
        conn = sqlite3.connect(MIGRATION_TEST_DB)
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO tasks (title, description, priority, category, is_completed, created_at) "
            "VALUES ('Pre-auth Task 1', 'Important note', 'high', 'Deep Work', 0, datetime('now'))"
        )
        cursor.execute(
            "INSERT INTO tasks (title, description, priority, category, is_completed, created_at) "
            "VALUES ('Pre-auth Task 2', 'Financial review', 'medium', 'Finance', 1, datetime('now'))"
        )
        conn.commit()
        conn.close()

    def tearDown(self):
        if MIGRATION_TEST_DB.exists():
            MIGRATION_TEST_DB.unlink()

    def test_existing_tasks_survive_migration_with_dedicated_legacy_user(self):
        # Step 3: Run Alembic upgrade to head (8accd92a05ae - add_users_and_task_ownership)
        alembic_cfg = Config(str(backend_dir / "alembic.ini"))
        alembic_cfg.set_main_option("sqlalchemy.url", f"sqlite:///{MIGRATION_TEST_DB}")
        command.upgrade(alembic_cfg, "head")

        # Step 4: Verify data integrity in the upgraded database
        conn = sqlite3.connect(MIGRATION_TEST_DB)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()

        # A: Ensure the dedicated legacy user account was created explicitly
        legacy_user = cursor.execute(
            "SELECT * FROM users WHERE email = 'legacy@lifeos.internal'"
        ).fetchone()
        self.assertIsNotNone(legacy_user, "Legacy container user must exist")
        self.assertEqual(legacy_user["full_name"], "Legacy Pre-Auth User")
        self.assertEqual(legacy_user["is_active"], 0, "Legacy user must be inactive")
        legacy_user_id = legacy_user["id"]

        # B: Verify all existing tasks survived
        tasks = cursor.execute("SELECT * FROM tasks ORDER BY id ASC").fetchall()
        self.assertEqual(len(tasks), 2, "All pre-existing task records must survive")

        # C: Verify they were assigned to the legacy container account (not an arbitrary user)
        self.assertEqual(tasks[0]["title"], "Pre-auth Task 1")
        self.assertEqual(tasks[0]["user_id"], legacy_user_id)
        self.assertEqual(tasks[0]["client_id"], f"legacy-{tasks[0]['id']}")

        self.assertEqual(tasks[1]["title"], "Pre-auth Task 2")
        self.assertEqual(tasks[1]["user_id"], legacy_user_id)
        self.assertEqual(tasks[1]["client_id"], f"legacy-{tasks[1]['id']}")

        # D: Verify composite uniqueness on (user_id, client_id) is enforced at the DB level
        with self.assertRaises(sqlite3.IntegrityError):
            cursor.execute(
                "INSERT INTO tasks (user_id, client_id, title, priority, is_completed, created_at) "
                "VALUES (?, ?, 'Duplicate Client ID', 'medium', 0, datetime('now'))",
                (legacy_user_id, tasks[0]["client_id"]),
            )

        conn.close()


if __name__ == "__main__":
    unittest.main()
