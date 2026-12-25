import concurrent.futures
import hashlib
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

# Ensure backend root and virtualenv are available
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import DEV_SECRET_FALLBACK, settings
from app.core.database import Base, get_db, set_sqlite_pragma
from app.core.security import hash_refresh_token
from app.models.refresh_token import RefreshToken
from app.models.task import Task
from app.models.user import User
from main import app


class TestSecurityHardening(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Database setup: SQLite memory engine with StaticPool so threads share the same in-memory DB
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

    def tearDown(self):
        Base.metadata.drop_all(bind=self.test_engine)
        app.dependency_overrides.clear()
        # Reset environment back to development defaults
        os.environ["ENVIRONMENT"] = "development"
        for env_key in (
            "SECRET_KEY",
            "DATABASE_URL",
            "CORS_ALLOWED_ORIGINS",
            "TRUSTED_HOSTS",
            "RATE_LIMIT_ENABLED",
            "RATE_LIMIT_STORAGE_URL",
        ):
            os.environ.pop(env_key, None)
        settings.reload_config()

    def test_refresh_token_hashes_stored_instead_of_raw_tokens(self):
        """
        Verify raw JWT refresh tokens are never written to the database;
        only 64-char SHA-256 hashes are persisted.
        """
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "hashing_test@example.com",
                "full_name": "Hash User",
                "password": "Password123!",
            },
        )
        login_res = self.client.post(
            "/api/v1/auth/login",
            json={
                "email": "hashing_test@example.com",
                "password": "Password123!",
            },
        )
        self.assertEqual(login_res.status_code, 200)
        raw_refresh_token = login_res.json()["refresh_token"]

        db = self.TestingSessionLocal()
        tokens = db.query(RefreshToken).all()
        self.assertEqual(len(tokens), 1)
        stored_hash = tokens[0].token

        # Verification: not raw JWT string, exactly 64-character SHA-256 hex string
        self.assertNotEqual(stored_hash, raw_refresh_token)
        self.assertEqual(len(stored_hash), 64)
        self.assertEqual(stored_hash, hash_refresh_token(raw_refresh_token))
        db.close()

    def test_valid_refresh_token_works(self):
        """
        Verify that valid refresh tokens correctly rotate and allow issuing new access tokens.
        """
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "valid_refresh@example.com",
                "full_name": "Valid User",
                "password": "Password123!",
            },
        )
        login_res = self.client.post(
            "/api/v1/auth/login",
            json={
                "email": "valid_refresh@example.com",
                "password": "Password123!",
            },
        )
        raw_refresh_token = login_res.json()["refresh_token"]

        # Call /refresh
        refresh_res = self.client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": raw_refresh_token},
        )
        self.assertEqual(refresh_res.status_code, 200)
        tokens = refresh_res.json()
        new_access = tokens["access_token"]
        new_refresh = tokens["refresh_token"]

        self.assertNotEqual(raw_refresh_token, new_refresh)

        # Authenticate with the new access token
        me_res = self.client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {new_access}"},
        )
        self.assertEqual(me_res.status_code, 200)
        self.assertEqual(me_res.json()["email"], "valid_refresh@example.com")

    def test_reuse_of_revoked_refresh_token_triggers_session_revocation(self):
        """
        Verify that reusing an already revoked refresh token triggers reuse detection:
        the request is rejected with 401 and ALL active refresh sessions for that user are revoked.
        """
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "reuse_detect@example.com",
                "full_name": "Reuse User",
                "password": "Password123!",
            },
        )
        # Login session 1
        login1 = self.client.post(
            "/api/v1/auth/login",
            json={"email": "reuse_detect@example.com", "password": "Password123!"},
        ).json()
        refresh_token_1 = login1["refresh_token"]

        # Login session 2 (e.g. mobile device)
        login2 = self.client.post(
            "/api/v1/auth/login",
            json={"email": "reuse_detect@example.com", "password": "Password123!"},
        ).json()
        refresh_token_2 = login2["refresh_token"]

        # Rotate session 1
        rotated = self.client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": refresh_token_1},
        ).json()
        new_refresh_token_1 = rotated["refresh_token"]

        # Verify session 2 and new session 1 are currently active
        db = self.TestingSessionLocal()
        active_tokens_count = (
            db.query(RefreshToken)
            .filter(RefreshToken.revoked == False)  # noqa: E712
            .count()
        )
        self.assertEqual(active_tokens_count, 2)
        db.close()

        # 1. Test replay within grace period (concurrent race burst):
        # Must be rejected with 401 WITHOUT invalidating active sessions
        race_attempt = self.client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": refresh_token_1},
        )
        self.assertEqual(race_attempt.status_code, 401)

        db = self.TestingSessionLocal()
        active_tokens_burst = (
            db.query(RefreshToken)
            .filter(RefreshToken.revoked == False)  # noqa: E712
            .count()
        )
        self.assertEqual(active_tokens_burst, 2)

        # 2. Test genuine later replay outside grace period:
        # Simulate elapsed time past the rotation grace window
        record1 = (
            db.query(RefreshToken)
            .filter(RefreshToken.token == hash_refresh_token(refresh_token_1))
            .first()
        )
        record1.revoked_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=20)
        db.commit()
        db.close()

        # Attacker replays old token after grace period
        reuse_attempt = self.client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": refresh_token_1},
        )
        self.assertEqual(reuse_attempt.status_code, 401)

        # Verify that REUSE DETECTION now invalidated ALL remaining active sessions for this user
        db = self.TestingSessionLocal()
        remaining_active = (
            db.query(RefreshToken)
            .filter(RefreshToken.revoked == False)  # noqa: E712
            .count()
        )
        self.assertEqual(remaining_active, 0)
        db.close()

        # Both new_refresh_token_1 and refresh_token_2 must now be rejected
        res_fail1 = self.client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": new_refresh_token_1},
        )
        self.assertEqual(res_fail1.status_code, 401)

        res_fail2 = self.client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": refresh_token_2},
        )
        self.assertEqual(res_fail2.status_code, 401)

    def test_concurrent_refresh_attempts_allow_only_one_success(self):
        """
        Verify atomic conditional rotation prevents concurrent race conditions:
        When multiple simultaneous requests submit the same refresh token,
        only one request successfully rotates it; all other concurrent attempts fail with 401.
        """
        with tempfile.NamedTemporaryFile(suffix=".db") as tmp_file:
            db_path = tmp_file.name
            file_engine = create_engine(
                f"sqlite:///{db_path}",
                connect_args={"check_same_thread": False, "timeout": 30},
            )
            Base.metadata.create_all(bind=file_engine)
            FileSessionLocal = sessionmaker(
                autocommit=False, autoflush=False, bind=file_engine
            )

            def override_file_db():
                db = FileSessionLocal()
                try:
                    yield db
                finally:
                    db.close()

            app.dependency_overrides[get_db] = override_file_db
            try:
                client = TestClient(app)
                client.post(
                    "/api/v1/auth/register",
                    json={
                        "email": "concurrency@example.com",
                        "full_name": "Concurrent User",
                        "password": "Password123!",
                    },
                )
                login = client.post(
                    "/api/v1/auth/login",
                    json={"email": "concurrency@example.com", "password": "Password123!"},
                ).json()
                raw_refresh_token = login["refresh_token"]

                def attempt_refresh(i):
                    c = TestClient(app)
                    return c.post(
                        "/api/v1/auth/refresh",
                        json={"refresh_token": raw_refresh_token},
                    )

                # Execute 5 concurrent refresh attempts with the exact same token
                with concurrent.futures.ThreadPoolExecutor(max_workers=5) as executor:
                    futures = [executor.submit(attempt_refresh, i) for i in range(5)]
                    responses = [f.result() for f in futures]

                status_codes = [r.status_code for r in responses]
                # Exactly one must succeed (200), and all other 4 must be rejected (401)
                self.assertEqual(status_codes.count(200), 1)
                self.assertEqual(status_codes.count(401), 4)

                # Capture the refresh token returned by the successful request
                successful_res = [r for r in responses if r.status_code == 200][0]
                new_refresh_token = successful_res.json()["refresh_token"]
                self.assertIsNotNone(new_refresh_token)
                self.assertNotEqual(new_refresh_token, raw_refresh_token)

                # Submit the newly issued refresh token after all concurrent requests finish
                next_rotation_res = client.post(
                    "/api/v1/auth/refresh",
                    json={"refresh_token": new_refresh_token},
                )
                # CRITICAL VERIFICATION: The successful request's newly issued token MUST remain valid (200 OK)
                self.assertEqual(next_rotation_res.status_code, 200)
                self.assertIn("access_token", next_rotation_res.json())
                self.assertIn("refresh_token", next_rotation_res.json())
            finally:
                # Restore memory DB override for remaining tests in this suite
                def restore_get_db():
                    db = self.TestingSessionLocal()
                    try:
                        yield db
                    finally:
                        db.close()

                app.dependency_overrides[get_db] = restore_get_db
                file_engine.dispose()

    def test_logout_correctly_revokes_hashed_refresh_token(self):
        """
        Verify session-specific logout hashes incoming token and revokes it in DB.
        """
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "logout_hash@example.com",
                "full_name": "Logout User",
                "password": "Password123!",
            },
        )
        login = self.client.post(
            "/api/v1/auth/login",
            json={"email": "logout_hash@example.com", "password": "Password123!"},
        ).json()
        access_token = login["access_token"]
        raw_refresh_token = login["refresh_token"]
        token_hash = hash_refresh_token(raw_refresh_token)

        # Before logout: DB record is not revoked
        db = self.TestingSessionLocal()
        record = db.query(RefreshToken).filter(RefreshToken.token == token_hash).first()
        self.assertIsNotNone(record)
        self.assertFalse(record.revoked)
        db.close()

        # Logout specifying the refresh token
        logout_res = self.client.post(
            "/api/v1/auth/logout",
            json={"refresh_token": raw_refresh_token},
            headers={"Authorization": f"Bearer {access_token}"},
        )
        self.assertEqual(logout_res.status_code, 200)

        # After logout: DB record is revoked
        db = self.TestingSessionLocal()
        record_after = db.query(RefreshToken).filter(RefreshToken.token == token_hash).first()
        self.assertTrue(record_after.revoked)
        db.close()

    def test_sqlite_foreign_key_enforcement(self):
        """
        Verify that PRAGMA foreign_keys=ON is active and raises IntegrityError on invalid user_id.
        """
        db = self.TestingSessionLocal()
        pragma_val = db.execute(text("PRAGMA foreign_keys;")).scalar()
        self.assertEqual(pragma_val, 1)

        # Attempting to insert a task with a non-existent user_id MUST raise IntegrityError
        invalid_task = Task(
            title="Orphan Task",
            priority="low",
            user_id=88888,  # Non-existent user
        )
        db.add(invalid_task)
        with self.assertRaises(IntegrityError):
            db.commit()
        db.rollback()
        db.close()

    def test_sqlite_cascading_deletion(self):
        """
        Verify that deleting a user automatically cascades and deletes related tasks and refresh tokens.
        """
        db = self.TestingSessionLocal()
        user = User(
            full_name="Cascade Target",
            email="cascade@example.com",
            hashed_password="some_argon2_hash",
        )
        db.add(user)
        db.commit()
        db.refresh(user)

        user_id = user.id
        # Add a task and a refresh token for this user
        task = Task(title="User Task", priority="medium", user_id=user_id)
        token = RefreshToken(
            user_id=user_id,
            token="cascade_test_token_hash_64_bytes_long_abcdef1234567890abcdef123456",
            expires_at=datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=1),
            revoked=False,
        )
        db.add_all([task, token])
        db.commit()

        # Verify records exist
        self.assertEqual(db.query(Task).filter(Task.user_id == user_id).count(), 1)
        self.assertEqual(db.query(RefreshToken).filter(RefreshToken.user_id == user_id).count(), 1)

        # Delete the user
        db.delete(user)
        db.commit()

        # Verify cascading deletion removed tasks and refresh tokens
        self.assertEqual(db.query(Task).filter(Task.user_id == user_id).count(), 0)
        self.assertEqual(db.query(RefreshToken).filter(RefreshToken.user_id == user_id).count(), 0)
        db.close()

    def test_missing_production_secret_key_fails_startup(self):
        """
        Verify that running in production without an explicitly configured SECRET_KEY fails fast.
        """
        os.environ["ENVIRONMENT"] = "production"
        if "SECRET_KEY" in os.environ:
            del os.environ["SECRET_KEY"]

        with self.assertRaises(RuntimeError) as ctx:
            settings.validate_production_config()
        self.assertIn("SECRET_KEY environment variable", str(ctx.exception))

    def test_insecure_development_secret_in_production_fails_startup(self):
        """
        Verify that running in production with default/insecure fallback secret fails fast.
        """
        os.environ["ENVIRONMENT"] = "production"
        os.environ["SECRET_KEY"] = DEV_SECRET_FALLBACK

        with self.assertRaises(RuntimeError) as ctx:
            settings.validate_production_config()
        self.assertIn("Insecure development default", str(ctx.exception))

    def test_short_production_secret_key_fails_startup(self):
        """
        Verify that a SECRET_KEY with insufficient length (< 32 chars) fails in production.
        """
        os.environ["ENVIRONMENT"] = "production"
        os.environ["SECRET_KEY"] = "too-short-key"

        with self.assertRaises(RuntimeError) as ctx:
            settings.validate_production_config()
        self.assertIn("at least 32 characters long", str(ctx.exception))

    def test_valid_production_secret_key_allows_startup(self):
        """
        Verify that valid production configuration (including strong SECRET_KEY) allows startup.
        """
        os.environ["ENVIRONMENT"] = "production"
        os.environ["SECRET_KEY"] = "a-very-strong-production-secret-key-at-least-32-chars-long-2026!"
        os.environ["DATABASE_URL"] = "postgresql+psycopg://user:pass@localhost:5432/lifeos_prod"
        os.environ["CORS_ALLOWED_ORIGINS"] = "https://app.lifeos.example"
        os.environ["TRUSTED_HOSTS"] = "api.lifeos.example"
        os.environ["RATE_LIMIT_STORAGE_URL"] = "database"

        # Must succeed without error
        settings.validate_production_config()
        self.assertEqual(
            settings.SECRET_KEY,
            "a-very-strong-production-secret-key-at-least-32-chars-long-2026!",
        )

        with TestClient(app, base_url="https://api.lifeos.example") as client:
            res = client.get("/health")
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()["status"], "online")

    def test_genuine_subsequent_replay_triggers_reuse_detection(self):
        """
        Verify that a genuine replay of an old revoked token after the grace period
        triggers reuse detection and invalidates all active sessions for that user.
        """
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "genuine_replay@example.com",
                "full_name": "Replay Target",
                "password": "Password123!",
            },
        )
        login = self.client.post(
            "/api/v1/auth/login",
            json={"email": "genuine_replay@example.com", "password": "Password123!"},
        ).json()
        t0 = login["refresh_token"]

        # Rotate t0 -> t1
        rotate_res = self.client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": t0},
        )
        self.assertEqual(rotate_res.status_code, 200)
        t1 = rotate_res.json()["refresh_token"]

        # Simulate genuine later replay: set revoked_at to 30 seconds ago (outside grace period)
        db = self.TestingSessionLocal()
        record_t0 = (
            db.query(RefreshToken)
            .filter(RefreshToken.token == hash_refresh_token(t0))
            .first()
        )
        self.assertIsNotNone(record_t0)
        record_t0.revoked_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=30)
        db.commit()
        db.close()

        # Attacker replays old revoked token t0
        replay_res = self.client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": t0},
        )
        self.assertEqual(replay_res.status_code, 401)

        # Reuse detection must have revoked t1 as well
        db = self.TestingSessionLocal()
        record_t1 = (
            db.query(RefreshToken)
            .filter(RefreshToken.token == hash_refresh_token(t1))
            .first()
        )
        self.assertTrue(record_t1.revoked)
        db.close()

        # Attempting to use t1 must now be rejected
        fail_res = self.client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": t1},
        )
        self.assertEqual(fail_res.status_code, 401)

    def test_sqlite_connection_listener_ignores_non_sqlite_connections(self):
        """
        Verify that the SQLite connection event listener safely ignores non-SQLite DB-API connections
        (e.g. PostgreSQL, MySQL) without executing PRAGMA statements.
        """
        class MockNonSQLiteConnection:
            def __init__(self):
                self.cursor_called = False

            def cursor(self):
                self.cursor_called = True
                return None

        non_sqlite_conn = MockNonSQLiteConnection()
        set_sqlite_pragma(non_sqlite_conn, None)
        # Verify cursor was never called on the non-SQLite connection
        self.assertFalse(non_sqlite_conn.cursor_called)


if __name__ == "__main__":
    unittest.main()
