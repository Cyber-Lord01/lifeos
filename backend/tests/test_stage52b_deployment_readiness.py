"""Stage 5.2B backend deployment, PostgreSQL compatibility, security, and finance tests."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import json
import logging
import os
from pathlib import Path
import secrets
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

from alembic import command
from alembic.config import Config
from dotenv import dotenv_values
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, text
from sqlalchemy.dialects import postgresql as pg_dialect
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import QueuePool, StaticPool

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

import main  # noqa: E402
from main import app, create_app  # noqa: E402
from app.core.config import DEV_SECRET_FALLBACK, Settings, settings  # noqa: E402
from app.core.security import create_access_token, decode_token  # noqa: E402
from app.core.database import Base, build_engine_kwargs, get_db  # noqa: E402
from app.core.rate_limit import (  # noqa: E402
    _consume_database_bucket_on_engine,
    build_rate_limit_cleanup_statement,
    build_rate_limit_upsert_statement,
    cleanup_expired_rate_limit_buckets,
    reset_memory_rate_limiter,
    resolve_client_ip,
)
from app.models.rate_limit import RateLimitBucket  # noqa: E402


_ENV_KEYS = (
    "ENVIRONMENT",
    "SECRET_KEY",
    "DATABASE_URL",
    "DB_POOL_SIZE",
    "DB_MAX_OVERFLOW",
    "DB_POOL_TIMEOUT",
    "DB_POOL_RECYCLE",
    "DB_CONNECT_TIMEOUT",
    "DB_POOL_PRE_PING",
    "CORS_ALLOWED_ORIGINS",
    "CORS_ALLOW_CREDENTIALS",
    "TRUSTED_HOSTS",
    "RATE_LIMIT_ENABLED",
    "RATE_LIMIT_STORAGE_URL",
    "WEB_CONCURRENCY",
    "ALLOW_SINGLE_WORKER_MEMORY_RATE_LIMIT",
    "RATE_LIMIT_TRUST_PROXY_HEADERS",
    "TRUSTED_PROXY_IPS",
    "RATE_LIMIT_AUTH_REGISTER",
    "RATE_LIMIT_AUTH_LOGIN",
    "RATE_LIMIT_AUTH_TOKEN",
    "RATE_LIMIT_AUTH_REFRESH",
    "RATE_LIMIT_AI_CHAT",
    "AI_ENABLED",
    "GROQ_API_KEY",
)


@contextmanager
def _isolated_env(**updates: str):
    saved = {key: os.environ.get(key) for key in _ENV_KEYS}
    try:
        for key in _ENV_KEYS:
            os.environ.pop(key, None)
        for key, value in updates.items():
            if value is not None:
                os.environ[key] = value
        yield
    finally:
        for key, value in saved.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        settings.reload_config()


class TestProductionConfigCorsAndTrustedHosts(unittest.TestCase):
    def _valid_prod_env(self) -> dict:
        return {
            "ENVIRONMENT": "production",
            "SECRET_KEY": "prod-strong-secret-key-at-least-32-chars-2026!",
            "DATABASE_URL": "postgresql+psycopg://lifeos:secret@db.internal:5432/lifeos",
            "CORS_ALLOWED_ORIGINS": "https://app.lifeos.example,https://admin.lifeos.example/",
            "TRUSTED_HOSTS": "api.lifeos.example,*.internal.lifeos.example",
            "RATE_LIMIT_ENABLED": "true",
            "RATE_LIMIT_STORAGE_URL": "database",
        }

    def test_production_rejects_sqlite_wildcard_cors_missing_hosts_and_memory_ratelimit(self):
        # 1. SQLite rejected in production
        env = self._valid_prod_env()
        env["DATABASE_URL"] = "sqlite:///./lifeos.db"
        with _isolated_env(**env):
            with self.assertRaises(RuntimeError) as ctx:
                Settings().validate_production_config()
            self.assertIn("non-SQLite DATABASE_URL", str(ctx.exception))

        # 2. Missing CORS_ALLOWED_ORIGINS rejected
        env = self._valid_prod_env()
        env.pop("CORS_ALLOWED_ORIGINS")
        with _isolated_env(**env):
            with self.assertRaises(RuntimeError) as ctx:
                Settings().validate_production_config()
            self.assertIn("CORS_ALLOWED_ORIGINS", str(ctx.exception))

        # 3. Wildcard CORS origin rejected (never combined with credentials)
        env = self._valid_prod_env()
        env["CORS_ALLOWED_ORIGINS"] = "*"
        with _isolated_env(**env):
            with self.assertRaises(RuntimeError) as ctx:
                Settings().validate_production_config()
            self.assertIn("Wildcard '*'", str(ctx.exception))

        # 4. Missing or wildcard TRUSTED_HOSTS rejected
        for bad_host in (None, "*"):
            env = self._valid_prod_env()
            if bad_host is None:
                env.pop("TRUSTED_HOSTS")
            else:
                env["TRUSTED_HOSTS"] = bad_host
            with _isolated_env(**env):
                with self.assertRaises(RuntimeError) as ctx:
                    Settings().validate_production_config()
                self.assertIn("TRUSTED_HOSTS", str(ctx.exception))

        # 5. Memory rate limiter rejected in production even with single worker flag
        env = self._valid_prod_env()
        env["RATE_LIMIT_STORAGE_URL"] = "memory://"
        env["ALLOW_SINGLE_WORKER_MEMORY_RATE_LIMIT"] = "true"
        env["WEB_CONCURRENCY"] = "1"
        with _isolated_env(**env):
            with self.assertRaises(RuntimeError) as ctx:
                Settings().validate_production_config()
            self.assertIn("memory://", str(ctx.exception))

        # 6. Disabled rate limiting rejected in production
        env = self._valid_prod_env()
        env["RATE_LIMIT_ENABLED"] = "false"
        with _isolated_env(**env):
            with self.assertRaises(RuntimeError) as ctx:
                Settings().validate_production_config()
            self.assertIn("RATE_LIMIT_ENABLED=true", str(ctx.exception))

    def test_staging_single_worker_memory_rate_limit_rules_and_valid_prod_config(self):
        # Staging rejects memory:// unless explicit single-worker opt-in AND WEB_CONCURRENCY == 1
        env = self._valid_prod_env()
        env["ENVIRONMENT"] = "staging"
        env["RATE_LIMIT_STORAGE_URL"] = "memory://"
        with _isolated_env(**env):
            with self.assertRaises(RuntimeError):
                Settings().validate_production_config()

        env["ALLOW_SINGLE_WORKER_MEMORY_RATE_LIMIT"] = "true"
        env["WEB_CONCURRENCY"] = "2"
        with _isolated_env(**env):
            with self.assertRaises(RuntimeError):
                Settings().validate_production_config()

        env["WEB_CONCURRENCY"] = "1"
        with _isolated_env(**env):
            cfg = Settings()
            cfg.validate_production_config()
            self.assertEqual(cfg.RATE_LIMIT_STORAGE_URL, "memory://")

        # Valid production normalizes trailing slash in origins and preserves non-wildcard CORS
        prod_env = self._valid_prod_env()
        prod_env["DATABASE_URL"] = "postgres://lifeos:secret@db.internal:5432/lifeos"
        with _isolated_env(**prod_env):
            cfg = Settings()
            cfg.validate_production_config()
            self.assertTrue(cfg.DATABASE_URL.startswith("postgresql+psycopg://"))
            self.assertEqual(
                cfg.CORS_ALLOWED_ORIGINS,
                ["https://app.lifeos.example", "https://admin.lifeos.example"],
            )
            self.assertIsNone(cfg.CORS_ALLOW_ORIGIN_REGEX)

    def test_cors_and_trusted_host_middleware_enforced_live(self):
        prod_env = self._valid_prod_env()
        with _isolated_env(**prod_env):
            settings.validate_production_config()
            client = TestClient(app, base_url="https://api.lifeos.example")

            # Valid origin receives exact origin (not *)
            ok_res = client.get(
                "/health",
                headers={"Origin": "https://app.lifeos.example"},
            )
            self.assertEqual(ok_res.status_code, 200)
            self.assertEqual(
                ok_res.headers.get("access-control-allow-origin"),
                "https://app.lifeos.example",
            )
            self.assertEqual(ok_res.headers.get("access-control-allow-credentials"), "true")

            # Disallowed origin does not receive ACAO header
            bad_origin = client.get(
                "/health",
                headers={"Origin": "https://evil.attacker.example"},
            )
            self.assertEqual(bad_origin.status_code, 200)
            self.assertIsNone(bad_origin.headers.get("access-control-allow-origin"))

            # Untrusted Host header is rejected with 400
            bad_host_client = TestClient(app, base_url="https://untrusted.example")
            bad_host_res = bad_host_client.get("/health")
            self.assertEqual(bad_host_res.status_code, 400)


class TestDatabaseEngineAndMigrations(unittest.TestCase):
    def test_engine_kwargs_for_sqlite_vs_postgresql(self):
        with _isolated_env(
            ENVIRONMENT="development",
            DB_POOL_SIZE="8",
            DB_MAX_OVERFLOW="16",
            DB_POOL_TIMEOUT="25",
            DB_POOL_RECYCLE="900",
            DB_CONNECT_TIMEOUT="7",
            DB_POOL_PRE_PING="true",
        ):
            cfg = Settings()
            sqlite_kwargs = build_engine_kwargs("sqlite:///./local.db", app_settings=cfg)
            self.assertEqual(sqlite_kwargs["connect_args"], {"check_same_thread": False})
            self.assertNotIn("pool_size", sqlite_kwargs)

            pg_kwargs = build_engine_kwargs(
                "postgres://user:pass@db.example:5432/lifeos", app_settings=cfg
            )
            self.assertTrue(pg_kwargs["pool_pre_ping"])
            self.assertEqual(pg_kwargs["pool_size"], 8)
            self.assertEqual(pg_kwargs["max_overflow"], 16)
            self.assertEqual(pg_kwargs["pool_timeout"], 25)
            self.assertEqual(pg_kwargs["pool_recycle"], 900)
            self.assertEqual(pg_kwargs["connect_args"], {"connect_timeout": 7})

    def test_lifespan_does_not_run_migrations_automatically(self):
        with _isolated_env(ENVIRONMENT="development"):
            settings.reload_config()
            with patch("app.core.database.run_alembic_upgrade") as mock_upgrade:
                with TestClient(app) as client:
                    res = client.get("/health")
                    self.assertEqual(res.status_code, 200)
                mock_upgrade.assert_not_called()

    def test_migrate_script_upgrades_empty_uninitialized_db_and_fails_nonzero_on_error(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "empty_init.db"
            env = os.environ.copy()
            env["ENVIRONMENT"] = "development"
            env["DATABASE_URL"] = f"sqlite:///{db_path}"

            proc = subprocess.run(
                [sys.executable, str(backend_dir / "scripts" / "migrate.py")],
                cwd=str(backend_dir),
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)

            conn = sqlite3.connect(db_path)
            tables = {
                row[0]
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()
            }
            head_ver = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
            conn.close()

            self.assertIn("users", tables)
            self.assertIn("tasks", tables)
            self.assertIn("rate_limit_buckets", tables)
            self.assertEqual(head_ver, "f1b2c3d4e5f6")

            # Strict environment with SQLite exits non-zero cleanly
            fail_env = env.copy()
            fail_env["ENVIRONMENT"] = "production"
            fail_env["SECRET_KEY"] = "prod-strong-secret-key-at-least-32-chars-2026!"
            fail_proc = subprocess.run(
                [sys.executable, str(backend_dir / "scripts" / "migrate.py")],
                cwd=str(backend_dir),
                env=fail_env,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertNotEqual(fail_proc.returncode, 0)

    def test_migrations_upgrade_downgrade_fresh_and_preexisting_legacy_tasks(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            legacy_db = Path(tmpdir) / "legacy.db"
            cfg = Config(str(backend_dir / "alembic.ini"))
            cfg.set_main_option("sqlalchemy.url", f"sqlite:///{legacy_db}")

            command.upgrade(cfg, "6a6563a357cb")
            conn = sqlite3.connect(legacy_db)
            conn.execute(
                "INSERT INTO tasks (title, description, priority, category, is_completed, created_at) "
                "VALUES ('Old Task', 'Preserve me', 'high', 'Work', 0, '2026-01-01 00:00:00')"
            )
            conn.commit()
            conn.close()

            command.upgrade(cfg, "head")

            conn = sqlite3.connect(legacy_db)
            conn.row_factory = sqlite3.Row
            user_row = conn.execute(
                "SELECT * FROM users WHERE email = 'legacy@lifeos.internal'"
            ).fetchone()
            self.assertIsNotNone(user_row)
            self.assertEqual(user_row["is_active"], 0)
            task_row = conn.execute("SELECT * FROM tasks").fetchone()
            self.assertEqual(task_row["user_id"], user_row["id"])
            self.assertEqual(task_row["client_id"], f"legacy-{task_row['id']}")
            conn.close()

            # Verify new migration downgrades cleanly back to previous head
            command.downgrade(cfg, "e5a83c9d4b21")
            conn = sqlite3.connect(legacy_db)
            tables_after = {
                r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
            }
            conn.close()
            self.assertNotIn("rate_limit_buckets", tables_after)

            command.upgrade(cfg, "head")

    @unittest.skipUnless(
        os.environ.get("LIFEOS_TEST_POSTGRES_URL"),
        "PostgreSQL instance not provided (set LIFEOS_TEST_POSTGRES_URL to execute)",
    )
    def test_postgresql_migrations_and_readiness_integration(self):
        pg_url = os.environ["LIFEOS_TEST_POSTGRES_URL"]
        cfg = Config(str(backend_dir / "alembic.ini"))
        cfg.set_main_option("sqlalchemy.url", pg_url)
        command.upgrade(cfg, "head")
        # Repeated migration execution must remain idempotent cleanly
        command.upgrade(cfg, "head")

        pg_engine = create_engine(pg_url)
        try:
            with pg_engine.connect() as conn:
                val = conn.execute(text("SELECT 1")).scalar()
                self.assertEqual(val, 1)

            # Live /ready check against PostgreSQL
            PgSession = sessionmaker(autocommit=False, autoflush=False, bind=pg_engine)

            def override_pg_db():
                db = PgSession()
                try:
                    yield db
                finally:
                    db.close()

            with _isolated_env(ENVIRONMENT="development"):
                settings.reload_config()
                app.dependency_overrides[get_db] = override_pg_db
                try:
                    ready_res = TestClient(app).get("/ready")
                    self.assertEqual(ready_res.status_code, 200)
                    self.assertEqual(ready_res.json()["checks"]["database"], "ok")
                finally:
                    app.dependency_overrides.clear()

            # Live PostgreSQL BIGINT window initialization, expiry reset, and cleanup verification
            wall_now = int(time.time() * 1000)
            test_key = f"pg-int-test-{os.getpid()}"
            c1, r1 = _consume_database_bucket_on_engine(
                pg_engine,
                test_key,
                window_ms=60_000,
                now_ms=wall_now,
            )
            self.assertEqual(c1, 1)
            self.assertEqual(r1, wall_now + 60_000)

            c2, r2 = _consume_database_bucket_on_engine(
                pg_engine,
                test_key,
                window_ms=60_000,
                now_ms=wall_now + 10_000,
            )
            self.assertEqual(c2, 2)
            self.assertEqual(r2, wall_now + 60_000)

            # Concurrent upserts against a shared PostgreSQL bucket key must serialize without lost updates
            concurrent_key = f"pg-concurrent-{os.getpid()}"

            def _hit_once():
                return _consume_database_bucket_on_engine(
                    pg_engine,
                    concurrent_key,
                    window_ms=120_000,
                    now_ms=wall_now,
                )[0]

            with ThreadPoolExecutor(max_workers=8) as pool:
                counts = sorted(list(pool.map(lambda _: _hit_once(), range(8))))
            self.assertEqual(counts, [1, 2, 3, 4, 5, 6, 7, 8])

            # Past expiry must reset cleanly on live PostgreSQL without 32-bit INT overflow
            c3, r3 = _consume_database_bucket_on_engine(
                pg_engine,
                test_key,
                window_ms=60_000,
                now_ms=wall_now + 70_000,
            )
            self.assertEqual(c3, 1)
            self.assertEqual(r3, wall_now + 130_000)

            deleted = cleanup_expired_rate_limit_buckets(
                pg_engine,
                now_ms=wall_now + 200_000,
                batch_size=100,
            )
            self.assertGreaterEqual(deleted, 2)

            # Staging maintenance scripts run against PostgreSQL without SECRET_KEY
            maint_env = os.environ.copy()
            for key in _ENV_KEYS:
                maint_env.pop(key, None)
            maint_env["ENVIRONMENT"] = "staging"
            maint_env["DATABASE_URL"] = pg_url

            mig_proc = subprocess.run(
                [sys.executable, str(backend_dir / "scripts" / "migrate.py")],
                cwd=str(backend_dir),
                env=maint_env,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(mig_proc.returncode, 0, mig_proc.stdout + mig_proc.stderr)

            clean_proc = subprocess.run(
                [sys.executable, str(backend_dir / "scripts" / "cleanup_rate_limits.py"), "--batch-size", "100"],
                cwd=str(backend_dir),
                env=maint_env,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(clean_proc.returncode, 0, clean_proc.stdout + clean_proc.stderr)
        finally:
            pg_engine.dispose()


class TestHealthAndReadinessProbes(unittest.TestCase):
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

    @classmethod
    def tearDownClass(cls):
        cls.test_engine.dispose()

    def tearDown(self):
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=self.test_engine)

    def test_liveness_and_readiness_success_and_failure_without_leaking_secrets(self):
        Base.metadata.create_all(bind=self.test_engine)

        def ok_db():
            db = self.TestingSessionLocal()
            try:
                yield db
            finally:
                db.close()

        with _isolated_env(ENVIRONMENT="development"):
            settings.reload_config()
            app.dependency_overrides[get_db] = ok_db
            client = TestClient(app)

            live = client.get("/health")
            self.assertEqual(live.status_code, 200)
            self.assertEqual(live.json()["status"], "online")

            ready = client.get("/ready")
            self.assertEqual(ready.status_code, 200)
            self.assertEqual(ready.json()["status"], "ready")
            self.assertEqual(ready.json()["checks"]["database"], "ok")

            # Simulate database outage & verify session closed + liveness stays 200 + readiness returns 503 safely
            closed_flags = []

            class BrokenSession:
                def execute(self, *_args, **_kwargs):
                    raise RuntimeError(
                        "connection to postgresql://admin:SuperSecretPass@10.0.0.5:5432/prod failed"
                    )

                def close(self):
                    closed_flags.append(True)

            def broken_db():
                db = BrokenSession()
                try:
                    yield db
                finally:
                    db.close()

            app.dependency_overrides[get_db] = broken_db

            live_during_outage = client.get("/health")
            self.assertEqual(live_during_outage.status_code, 200)

            not_ready = client.get("/ready")
            self.assertEqual(not_ready.status_code, 503)
            body = not_ready.json()
            self.assertEqual(body["status"], "not_ready")
            self.assertEqual(body["checks"]["database"], "unavailable")
            self.assertNotIn("SuperSecretPass", not_ready.text)
            self.assertNotIn("postgresql://", not_ready.text)
            self.assertTrue(closed_flags, "Database session must be closed after readiness failure")


class TestRateLimitingAndProxySafety(unittest.TestCase):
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

    @classmethod
    def tearDownClass(cls):
        cls.test_engine.dispose()

    def setUp(self):
        reset_memory_rate_limiter()
        Base.metadata.create_all(bind=self.test_engine)

        def override_get_db():
            db = self.TestingSessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db

    def tearDown(self):
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=self.test_engine)
        reset_memory_rate_limiter()

    def test_auth_and_ai_rate_limits_within_and_exceeding_limits_with_retry_after(self):
        with _isolated_env(
            ENVIRONMENT="development",
            RATE_LIMIT_ENABLED="true",
            RATE_LIMIT_STORAGE_URL="memory://",
            RATE_LIMIT_AUTH_REGISTER="2/minute",
            RATE_LIMIT_AUTH_LOGIN="2/minute",
            RATE_LIMIT_AUTH_REFRESH="2/minute",
            RATE_LIMIT_AI_CHAT="1/minute",
            AI_ENABLED="false",
        ):
            settings.reload_config()
            client = TestClient(app)

            # Register allowed twice, third hits 429 with Retry-After
            r1 = client.post(
                "/api/v1/auth/register",
                json={"email": "rl1@example.com", "full_name": "One", "password": "Password123!"},
            )
            self.assertEqual(r1.status_code, 201)
            self.assertEqual(r1.headers.get("x-ratelimit-limit"), "2")

            r2 = client.post(
                "/api/v1/auth/register",
                json={"email": "rl2@example.com", "full_name": "Two", "password": "Password123!"},
            )
            self.assertEqual(r2.status_code, 201)

            r3 = client.post(
                "/api/v1/auth/register",
                json={"email": "rl3@example.com", "full_name": "Three", "password": "Password123!"},
            )
            self.assertEqual(r3.status_code, 429)
            self.assertIsNotNone(r3.headers.get("retry-after"))
            self.assertEqual(r3.headers.get("x-ratelimit-remaining"), "0")

            # Login allowed twice, third hits 429
            l1 = client.post(
                "/api/v1/auth/login",
                json={"email": "rl1@example.com", "password": "Password123!"},
            )
            self.assertEqual(l1.status_code, 200)
            tokens = l1.json()
            headers = {"Authorization": f"Bearer {tokens['access_token']}"}

            l2 = client.post(
                "/api/v1/auth/login",
                json={"email": "rl1@example.com", "password": "WrongPassword999!"},
            )
            self.assertEqual(l2.status_code, 401)
            l3 = client.post(
                "/api/v1/auth/login",
                json={"email": "rl1@example.com", "password": "Password123!"},
            )
            self.assertEqual(l3.status_code, 429)
            self.assertIsNotNone(l3.headers.get("retry-after"))

            # OAuth2 /token limit (default or configured) enforced independently
            t1 = client.post(
                "/api/v1/auth/token",
                data={"username": "rl1@example.com", "password": "WrongPassword1"},
            )
            self.assertEqual(t1.status_code, 401)

            # Refresh limit (2/minute)
            rf1 = client.post("/api/v1/auth/refresh", json={"refresh_token": "bad.tok.1"})
            self.assertEqual(rf1.status_code, 401)
            rf2 = client.post("/api/v1/auth/refresh", json={"refresh_token": "bad.tok.2"})
            self.assertEqual(rf2.status_code, 401)
            rf3 = client.post("/api/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
            self.assertEqual(rf3.status_code, 429)

            # AI chat limit keyed by authenticated user_id (1/minute)
            with self.assertNoLogs("lifeos.rate_limit", level="INFO"):
                ai1 = client.post(
                    "/api/v1/ai/chat",
                    headers=headers,
                    json={"message": "SensitivePromptSecret123"},
                )
            self.assertEqual(ai1.status_code, 503)  # AI disabled, passed rate limiter

            ai2 = client.post(
                "/api/v1/ai/chat",
                headers=headers,
                json={"message": "SensitivePromptSecret456"},
            )
            self.assertEqual(ai2.status_code, 429)
            self.assertIsNotNone(ai2.headers.get("retry-after"))

    def test_database_shared_storage_and_fail_closed_when_storage_breaks(self):
        # Verify shared database storage persists counters across memory clears (multi-worker simulation)
        with _isolated_env(
            ENVIRONMENT="production",
            SECRET_KEY="prod-strong-secret-key-at-least-32-chars-2026!",
            DATABASE_URL="postgresql+psycopg://user:pass@localhost:5432/lifeos_prod",
            CORS_ALLOWED_ORIGINS="https://app.lifeos.example",
            TRUSTED_HOSTS="api.lifeos.example",
            RATE_LIMIT_ENABLED="true",
            RATE_LIMIT_STORAGE_URL="database",
            RATE_LIMIT_AUTH_LOGIN="2/minute",
        ):
            settings.reload_config()
            client = TestClient(app, base_url="https://api.lifeos.example")

            r1 = client.post(
                "/api/v1/auth/login",
                json={"email": "nobody@example.com", "password": "SuperSecretLoginPw!"},
            )
            self.assertEqual(r1.status_code, 401)

            # Clearing process-local memory must NOT affect shared SQL database counter
            reset_memory_rate_limiter()

            r2 = client.post(
                "/api/v1/auth/login",
                json={"email": "nobody@example.com", "password": "SuperSecretLoginPw!"},
            )
            self.assertEqual(r2.status_code, 401)

            r3 = client.post(
                "/api/v1/auth/login",
                json={"email": "nobody@example.com", "password": "SuperSecretLoginPw!"},
            )
            self.assertEqual(r3.status_code, 429)

            # Simulate shared rate_limit_buckets outage -> production MUST fail closed (503) and never log secrets
            with self.test_engine.begin() as conn:
                conn.execute(text("DROP TABLE rate_limit_buckets"))

            with self.assertLogs("lifeos.rate_limit", level="WARNING") as logs:
                failed_res = client.post(
                    "/api/v1/auth/login",
                    json={"email": "nobody@example.com", "password": "VerySecretPassword999"},
                )
            self.assertEqual(failed_res.status_code, 503)
            joined_logs = "\n".join(logs.output)
            self.assertNotIn("VerySecretPassword999", joined_logs)
            self.assertNotIn("postgresql+psycopg", joined_logs)

    def test_proxy_header_spoofing_protection(self):
        class _FakeClient:
            def __init__(self, host: str):
                self.host = host

        class _FakeRequest:
            def __init__(self, host: str, xff: str):
                self.client = _FakeClient(host)
                self.headers = {"x-forwarded-for": xff}

        # Arbitrary spoofed X-Forwarded-For is ignored when trust disabled or peer untrusted
        with _isolated_env(RATE_LIMIT_TRUST_PROXY_HEADERS="false", TRUSTED_PROXY_IPS="10.0.0.0/8"):
            settings.reload_config()
            req = _FakeRequest("203.0.113.9", "198.51.100.77")
            self.assertEqual(resolve_client_ip(req, app_settings=settings), "203.0.113.9")

        with _isolated_env(RATE_LIMIT_TRUST_PROXY_HEADERS="true", TRUSTED_PROXY_IPS="10.0.0.0/8"):
            settings.reload_config()
            # Direct peer outside TRUSTED_PROXY_IPS -> cannot spoof X-Forwarded-For
            untrusted_req = _FakeRequest("203.0.113.9", "198.51.100.77")
            self.assertEqual(
                resolve_client_ip(untrusted_req, app_settings=settings),
                "203.0.113.9",
            )
            # Trusted proxy peer -> resolves rightmost non-proxy client IP, ignoring attacker prefix
            trusted_req = _FakeRequest("10.1.2.3", "1.1.1.1, 198.51.100.55, 10.1.2.99")
            self.assertEqual(
                resolve_client_ip(trusted_req, app_settings=settings),
                "198.51.100.55",
            )

    def test_development_default_rate_limit_disabled_and_token_limit_enforced_when_enabled(self):
        # Default development mode leaves RATE_LIMIT_ENABLED=false for local usability
        with _isolated_env(ENVIRONMENT="development"):
            settings.reload_config()
            self.assertFalse(settings.RATE_LIMIT_ENABLED)
            client = TestClient(app)
            for idx in range(7):
                res = client.post(
                    "/api/v1/auth/token",
                    data={"username": f"nouser{idx}@example.com", "password": "BadPassword1"},
                )
                self.assertEqual(res.status_code, 401)

        # Explicitly enabled in development enforces memory:// rate limits without DB buckets table
        with _isolated_env(
            ENVIRONMENT="development",
            RATE_LIMIT_ENABLED="true",
            RATE_LIMIT_STORAGE_URL="memory://",
            RATE_LIMIT_AUTH_TOKEN="1/minute",
        ):
            settings.reload_config()
            reset_memory_rate_limiter()
            client = TestClient(app)
            first = client.post(
                "/api/v1/auth/token",
                data={"username": "nouser@example.com", "password": "BadPassword1"},
            )
            self.assertEqual(first.status_code, 401)
            second = client.post(
                "/api/v1/auth/token",
                data={"username": "nouser@example.com", "password": "BadPassword1"},
            )
            self.assertEqual(second.status_code, 429)
            self.assertIsNotNone(second.headers.get("retry-after"))

    def test_postgresql_compiled_upsert_uses_bigint_and_window_expiry_resets_cleanly(self):
        # 1. Compile actual production upsert SQL against PostgreSQL dialect
        now_ms = 1_794_828_000_000  # Exceeds signed 32-bit INT (2,147,483,647)
        window_ms = 60_000
        stmt = build_rate_limit_upsert_statement(
            "postgresql",
            "auth_login:ip:127.0.0.1",
            now_ms=now_ms,
            window_ms=window_ms,
        )
        compiled = stmt.compile(dialect=pg_dialect.dialect())
        sql_text = str(compiled)

        # Verify reset CASE binds BIGINT (never ::INTEGER) on window_reset_ms branch
        self.assertIn("window_reset_ms =", sql_text)
        reset_clause = sql_text.split("window_reset_ms =", 1)[1]
        self.assertIn("::BIGINT", reset_clause)
        self.assertNotIn("::INTEGER", reset_clause)

        # Bound parameters include 64-bit millisecond timestamps
        self.assertIn(now_ms, compiled.params.values())
        self.assertIn(now_ms + window_ms, compiled.params.values())

        # 2. Verify live SQLite window initial hit -> 429 -> expiry reset -> subsequent requests
        with _isolated_env(
            ENVIRONMENT="production",
            SECRET_KEY="prod-strong-secret-key-at-least-32-chars-2026!",
            DATABASE_URL="postgresql+psycopg://user:pass@localhost:5432/lifeos_prod",
            CORS_ALLOWED_ORIGINS="https://app.lifeos.example",
            TRUSTED_HOSTS="api.lifeos.example",
            RATE_LIMIT_ENABLED="true",
            RATE_LIMIT_STORAGE_URL="database",
            RATE_LIMIT_AUTH_LOGIN="2/minute",
        ):
            settings.reload_config()
            client = TestClient(app, base_url="https://api.lifeos.example")

            client.post(
                "/api/v1/auth/register",
                json={"email": "reset@example.com", "full_name": "Reset User", "password": "ValidPassword1!"},
            )

            with patch("app.core.rate_limit.time.time", return_value=1_794_828_000.0):
                a1 = client.post(
                    "/api/v1/auth/login",
                    json={"email": "reset@example.com", "password": "ValidPassword1!"},
                )
                self.assertEqual(a1.status_code, 200)
                self.assertEqual(a1.headers.get("x-ratelimit-remaining"), "1")

                a2 = client.post(
                    "/api/v1/auth/login",
                    json={"email": "reset@example.com", "password": "ValidPassword1!"},
                )
                self.assertEqual(a2.status_code, 200)
                self.assertEqual(a2.headers.get("x-ratelimit-remaining"), "0")

                blocked = client.post(
                    "/api/v1/auth/login",
                    json={"email": "reset@example.com", "password": "ValidPassword1!"},
                )
                self.assertEqual(blocked.status_code, 429)

            # Advance clock past the 60s window -> bucket must reset cleanly to count=1
            with patch("app.core.rate_limit.time.time", return_value=1_794_828_065.0):
                after_reset_1 = client.post(
                    "/api/v1/auth/login",
                    json={"email": "reset@example.com", "password": "ValidPassword1!"},
                )
                self.assertEqual(after_reset_1.status_code, 200)
                self.assertEqual(after_reset_1.headers.get("x-ratelimit-remaining"), "1")

                after_reset_2 = client.post(
                    "/api/v1/auth/login",
                    json={"email": "reset@example.com", "password": "ValidPassword1!"},
                )
                self.assertEqual(after_reset_2.status_code, 200)
                self.assertEqual(after_reset_2.headers.get("x-ratelimit-remaining"), "0")

    def test_single_connection_pool_lifecycle_and_concurrency(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            pooled_db = Path(tmpdir) / "pooled_rate_limit.db"
            pooled_engine = create_engine(
                f"sqlite:///{pooled_db}",
                connect_args={"check_same_thread": False},
                poolclass=QueuePool,
                pool_size=2,
                max_overflow=0,
                pool_timeout=3,
            )
            PooledSession = sessionmaker(autocommit=False, autoflush=False, bind=pooled_engine)
            Base.metadata.create_all(bind=pooled_engine)

            lock = threading.Lock()
            stats = {"active": 0, "max_active": 0, "total_checkouts": 0}

            @event.listens_for(pooled_engine, "checkout")
            def on_checkout(_dbapi_conn, _conn_record, _conn_proxy):
                with lock:
                    stats["active"] += 1
                    stats["total_checkouts"] += 1
                    if stats["active"] > stats["max_active"]:
                        stats["max_active"] = stats["active"]

            @event.listens_for(pooled_engine, "checkin")
            def on_checkin(_dbapi_conn, _conn_record):
                with lock:
                    stats["active"] = max(0, stats["active"] - 1)

            def override_pooled_db():
                db = PooledSession()
                try:
                    yield db
                finally:
                    db.close()

            try:
                app.dependency_overrides[get_db] = override_pooled_db
                with _isolated_env(
                    ENVIRONMENT="production",
                    SECRET_KEY="prod-strong-secret-key-at-least-32-chars-2026!",
                    DATABASE_URL="postgresql+psycopg://user:pass@localhost:5432/lifeos_prod",
                    CORS_ALLOWED_ORIGINS="https://app.lifeos.example",
                    TRUSTED_HOSTS="api.lifeos.example",
                    RATE_LIMIT_ENABLED="true",
                    RATE_LIMIT_STORAGE_URL="database",
                    RATE_LIMIT_AUTH_REGISTER="20/minute",
                    RATE_LIMIT_AUTH_LOGIN="20/minute",
                    RATE_LIMIT_AI_CHAT="20/minute",
                    AI_ENABLED="false",
                ):
                    settings.reload_config()
                    client = TestClient(app, base_url="https://api.lifeos.example")

                    reg = client.post(
                        "/api/v1/auth/register",
                        json={"email": "pool_user@example.com", "full_name": "Pool User", "password": "Password123!"},
                    )
                    self.assertEqual(reg.status_code, 201)

                    # 1. Single sequential login never holds > 1 simultaneous pooled connection
                    stats.update({"active": 0, "max_active": 0, "total_checkouts": 0})
                    login_res = client.post(
                        "/api/v1/auth/login",
                        json={"email": "pool_user@example.com", "password": "Password123!"},
                    )
                    self.assertEqual(login_res.status_code, 200)
                    self.assertEqual(stats["active"], 0)
                    self.assertEqual(stats["max_active"], 1)
                    token = login_res.json()["access_token"]

                    # 2. Authenticated /ai/chat reuses its session without holding two concurrent connections
                    stats.update({"active": 0, "max_active": 0, "total_checkouts": 0})
                    ai_res = client.post(
                        "/api/v1/ai/chat",
                        headers={"Authorization": f"Bearer {token}"},
                        json={"message": "hello"},
                    )
                    self.assertEqual(ai_res.status_code, 503)  # AI disabled, rate limiter passed
                    self.assertEqual(stats["active"], 0)
                    self.assertEqual(stats["max_active"], 1)

                    # 3. Concurrent requests across pool_size=2, max_overflow=0 complete cleanly without pool exhaustion
                    stats.update({"active": 0, "max_active": 0, "total_checkouts": 0})

                    def hit_login(_idx: int):
                        c = TestClient(app, base_url="https://api.lifeos.example")
                        return c.post(
                            "/api/v1/auth/login",
                            json={"email": "pool_user@example.com", "password": "Password123!"},
                        )

                    with ThreadPoolExecutor(max_workers=4) as pool:
                        results = list(pool.map(hit_login, range(6)))

                    for res in results:
                        self.assertEqual(res.status_code, 200, res.text)
                    self.assertEqual(stats["active"], 0)
                    self.assertLessEqual(stats["max_active"], 2)

                    # 4. Storage error releases connection cleanly back to pool and fails closed with 503
                    with pooled_engine.begin() as conn:
                        conn.execute(text("DROP TABLE rate_limit_buckets"))

                    stats.update({"active": 0, "max_active": 0, "total_checkouts": 0})
                    err_res = client.post(
                        "/api/v1/auth/login",
                        json={"email": "pool_user@example.com", "password": "Password123!"},
                    )
                    self.assertEqual(err_res.status_code, 503)
                    self.assertEqual(stats["active"], 0)
                    self.assertEqual(stats["max_active"], 1)
            finally:
                app.dependency_overrides.clear()
                pooled_engine.dispose()

    def test_expired_rate_limit_bucket_cleanup_helper_and_cli(self):
        # 1. Verify PostgreSQL compiled cleanup SQL uses BIGINT cutoff and bounded batch subquery
        pg_cleanup = build_rate_limit_cleanup_statement(1_794_828_000_000, batch_size=250).compile(
            dialect=pg_dialect.dialect()
        )
        pg_cleanup_sql = str(pg_cleanup)
        self.assertIn("::BIGINT", pg_cleanup_sql)
        self.assertIn("LIMIT", pg_cleanup_sql)

        with tempfile.TemporaryDirectory() as tmpdir:
            cleanup_db = Path(tmpdir) / "cleanup_test.db"
            cleanup_engine = create_engine(
                f"sqlite:///{cleanup_db}",
                connect_args={"check_same_thread": False},
            )
            Base.metadata.create_all(bind=cleanup_engine)
            try:
                now_ms = int(time.time() * 1000)

                # Empty table returns 0 cleanly
                self.assertEqual(
                    cleanup_expired_rate_limit_buckets(cleanup_engine, now_ms=now_ms, batch_size=3),
                    0,
                )

                # Seed 7 expired buckets (strictly in the past) and 3 active buckets (+1 hour relative to wall clock)
                with cleanup_engine.begin() as conn:
                    for i in range(7):
                        conn.execute(
                            RateLimitBucket.__table__.insert().values(
                                bucket_key=f"expired-{i}",
                                request_count=i + 1,
                                window_reset_ms=now_ms - ((i + 1) * 1000),
                            )
                        )
                    for i in range(3):
                        conn.execute(
                            RateLimitBucket.__table__.insert().values(
                                bucket_key=f"active-{i}",
                                request_count=1,
                                window_reset_ms=now_ms + 3_600_000 + (i * 10_000),
                            )
                        )

                # Respect bounded batch limit when max_batches=1
                first_batch_deleted = cleanup_expired_rate_limit_buckets(
                    cleanup_engine,
                    now_ms=now_ms,
                    batch_size=3,
                    max_batches=1,
                )
                self.assertEqual(first_batch_deleted, 3)

                # Finish draining remaining 4 expired rows in bounded batches
                rest_deleted = cleanup_expired_rate_limit_buckets(
                    cleanup_engine,
                    now_ms=now_ms,
                    batch_size=3,
                )
                self.assertEqual(rest_deleted, 4)

                # Active buckets remain untouched; repeated run deletes 0
                with cleanup_engine.connect() as conn:
                    remaining_keys = {
                        row[0]
                        for row in conn.execute(text("SELECT bucket_key FROM rate_limit_buckets")).fetchall()
                    }
                self.assertEqual(remaining_keys, {"active-0", "active-1", "active-2"})
                self.assertEqual(
                    cleanup_expired_rate_limit_buckets(cleanup_engine, now_ms=now_ms, batch_size=3),
                    0,
                )

                # Seed another expired row and invoke CLI script directly
                with cleanup_engine.begin() as conn:
                    conn.execute(
                        RateLimitBucket.__table__.insert().values(
                            bucket_key="cli-expired-1",
                            request_count=5,
                            window_reset_ms=1_000,
                        )
                    )

                cli_env = os.environ.copy()
                cli_env["ENVIRONMENT"] = "development"
                cli_env["DATABASE_URL"] = f"sqlite:///{cleanup_db}"
                ok_proc = subprocess.run(
                    [sys.executable, str(backend_dir / "scripts" / "cleanup_rate_limits.py"), "--batch-size", "2"],
                    cwd=str(backend_dir),
                    env=cli_env,
                    capture_output=True,
                    text=True,
                    check=False,
                )
                self.assertEqual(ok_proc.returncode, 0, ok_proc.stderr + ok_proc.stdout)
                self.assertIn("deleted=1", ok_proc.stdout + ok_proc.stderr)

                # Invalid batch size exits non-zero
                bad_arg_proc = subprocess.run(
                    [sys.executable, str(backend_dir / "scripts" / "cleanup_rate_limits.py"), "--batch-size", "0"],
                    cwd=str(backend_dir),
                    env=cli_env,
                    capture_output=True,
                    text=True,
                    check=False,
                )
                self.assertNotEqual(bad_arg_proc.returncode, 0)

                # Dropped table reports error without exposing DSN credentials
                with cleanup_engine.begin() as conn:
                    conn.execute(text("DROP TABLE rate_limit_buckets"))
                err_proc = subprocess.run(
                    [sys.executable, str(backend_dir / "scripts" / "cleanup_rate_limits.py")],
                    cwd=str(backend_dir),
                    env=cli_env,
                    capture_output=True,
                    text=True,
                    check=False,
                )
                self.assertNotEqual(err_proc.returncode, 0)
                combined = err_proc.stdout + err_proc.stderr
                self.assertNotIn("sqlite:///", combined)
            finally:
                cleanup_engine.dispose()


class TestFinanceCorrectnessHardening(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmpdir = tempfile.TemporaryDirectory()
        cls.db_path = Path(cls.tmpdir.name) / "finance_concurrency.db"
        cls.test_engine = create_engine(
            f"sqlite:///{cls.db_path}",
            connect_args={"check_same_thread": False},
        )
        cls.TestingSessionLocal = sessionmaker(
            autocommit=False,
            autoflush=False,
            bind=cls.test_engine,
        )

    @classmethod
    def tearDownClass(cls):
        cls.test_engine.dispose()
        cls.tmpdir.cleanup()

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
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "fin_hardening@example.com",
                "full_name": "Finance Hardening",
                "password": "Password123!",
            },
        )
        tok = self.client.post(
            "/api/v1/auth/login",
            json={"email": "fin_hardening@example.com", "password": "Password123!"},
        ).json()["access_token"]
        self.headers = {"Authorization": f"Bearer {tok}"}

    def tearDown(self):
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=self.test_engine)

    def test_transaction_search_escapes_literal_percent_and_underscore(self):
        tx_records = [
            {"client_id": "tx-pct", "title": "100% Bonus Cashback", "amount": 50.0},
            {"client_id": "tx-und", "title": "dev_ops Cloud Plan", "amount": 25.0},
            {"client_id": "tx-norm", "title": "Morning Coffee", "amount": 5.5},
        ]
        for tx in tx_records:
            res = self.client.post("/api/v1/finance/transactions", headers=self.headers, json=tx)
            self.assertEqual(res.status_code, 201)

        pct_hits = self.client.get(
            "/api/v1/finance/transactions",
            headers=self.headers,
            params={"search": "100%"},
        )
        self.assertEqual(pct_hits.status_code, 200)
        self.assertEqual([item["client_id"] for item in pct_hits.json()], ["tx-pct"])

        just_pct = self.client.get(
            "/api/v1/finance/transactions",
            headers=self.headers,
            params={"search": "%"},
        )
        self.assertEqual([item["client_id"] for item in just_pct.json()], ["tx-pct"])

        just_underscore = self.client.get(
            "/api/v1/finance/transactions",
            headers=self.headers,
            params={"search": "_"},
        )
        self.assertEqual([item["client_id"] for item in just_underscore.json()], ["tx-und"])

        normal_search = self.client.get(
            "/api/v1/finance/transactions",
            headers=self.headers,
            params={"search": "coffee"},
        )
        self.assertEqual([item["client_id"] for item in normal_search.json()], ["tx-norm"])

    def test_concurrent_bill_pay_is_atomic_and_creates_single_transaction(self):
        bill_res = self.client.post(
            "/api/v1/finance/bills",
            headers=self.headers,
            json={
                "client_id": "bill-race-1",
                "merchant": "Fiber Internet",
                "amount": 79.99,
                "due_date": "2026-11-20",
                "category": "utilities",
            },
        )
        self.assertEqual(bill_res.status_code, 201)

        def pay_once():
            c = TestClient(app)
            return c.post(
                "/api/v1/finance/bills/by-client-id/bill-race-1/pay",
                headers=self.headers,
            )

        with ThreadPoolExecutor(max_workers=6) as pool:
            responses = list(pool.map(lambda _: pay_once(), range(6)))

        for resp in responses:
            self.assertEqual(resp.status_code, 200, resp.text)

        already_paid_flags = [resp.json()["already_paid"] for resp in responses]
        self.assertEqual(already_paid_flags.count(False), 1)
        self.assertEqual(already_paid_flags.count(True), 5)

        tx_list = self.client.get("/api/v1/finance/transactions", headers=self.headers).json()
        linked_txs = [tx for tx in tx_list if tx.get("linked_bill_id") == "bill-race-1"]
        self.assertEqual(len(linked_txs), 1)
        self.assertEqual(linked_txs[0]["client_id"], "tx-bill-bill-race-1")

        # Subsequent sequential retry remains deterministic
        retry_res = self.client.post(
            "/api/v1/finance/bills/by-client-id/bill-race-1/pay",
            headers=self.headers,
        )
        self.assertEqual(retry_res.status_code, 200)
        self.assertTrue(retry_res.json()["already_paid"])
        self.assertEqual(retry_res.json()["transaction"]["id"], linked_txs[0]["id"])

    def test_finance_sync_rolls_back_atomically_on_midbatch_failure(self):
        seed_tx = self.client.post(
            "/api/v1/finance/transactions",
            headers=self.headers,
            json={"client_id": "keep-tx-1", "title": "Original", "amount": 10.0},
        )
        self.assertEqual(seed_tx.status_code, 201)

        # Simulate mid-batch error on second upsert inside /sync
        with patch(
            "app.api.v1.endpoints.finance._upsert_by_client_id",
            side_effect=[RuntimeError("Simulated DB failure mid-batch")],
        ):
            with self.assertRaises(RuntimeError):
                TestClient(app, raise_server_exceptions=True).post(
                    "/api/v1/finance/sync",
                    headers=self.headers,
                    json={
                        "deleted_transaction_client_ids": ["keep-tx-1"],
                        "transactions": [
                            {"client_id": "new-tx-1", "title": "Should Rollback", "amount": 22.0}
                        ],
                    },
                )

        # Tombstone deletion of keep-tx-1 must have rolled back cleanly
        after = self.client.get("/api/v1/finance/transactions", headers=self.headers).json()
        self.assertEqual([item["client_id"] for item in after], ["keep-tx-1"])


class _ListLogHandler(logging.Handler):
    def __init__(self):
        super().__init__()
        self.records: list[logging.LogRecord] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append(record)


class TestStage53BPreStagingHardening(unittest.TestCase):
    def _strict_env(self, env_name: str = "staging") -> dict:
        return {
            "ENVIRONMENT": env_name,
            "SECRET_KEY": "staging-strong-secret-key-at-least-32-chars-2026!",
            "DATABASE_URL": "postgresql+psycopg://lifeos:secret@db.internal:5432/lifeos_staging",
            "CORS_ALLOWED_ORIGINS": "https://staging-app.lifeos.example",
            "TRUSTED_HOSTS": "api-staging.lifeos.example",
            "RATE_LIMIT_ENABLED": "true",
            "RATE_LIMIT_STORAGE_URL": "database",
            "RATE_LIMIT_TRUST_PROXY_HEADERS": "true",
            "TRUSTED_PROXY_IPS": "127.0.0.1/32,10.0.0.0/8",
        }

    def test_stale_historical_bucket_cleanup_cli_preserves_future_active_rows(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "stale_clock.db"
            engine = create_engine(
                f"sqlite:///{db_path}",
                connect_args={"check_same_thread": False},
            )
            Base.metadata.create_all(bind=engine)
            try:
                now_ms = int(time.time() * 1000)
                with engine.begin() as conn:
                    conn.execute(
                        RateLimitBucket.__table__.insert().values(
                            bucket_key="stale-day-expired",
                            request_count=3,
                            window_reset_ms=now_ms - 86_400_000,
                        )
                    )
                    conn.execute(
                        RateLimitBucket.__table__.insert().values(
                            bucket_key="future-active",
                            request_count=1,
                            window_reset_ms=now_ms + 3_600_000,
                        )
                    )

                env = os.environ.copy()
                env["ENVIRONMENT"] = "development"
                env["DATABASE_URL"] = f"sqlite:///{db_path}"
                proc = subprocess.run(
                    [sys.executable, str(backend_dir / "scripts" / "cleanup_rate_limits.py"), "--batch-size", "10"],
                    cwd=str(backend_dir),
                    env=env,
                    capture_output=True,
                    text=True,
                    check=False,
                )
                self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
                self.assertIn("deleted=1", proc.stdout + proc.stderr)

                with engine.connect() as conn:
                    remaining = [
                        r[0]
                        for r in conn.execute(text("SELECT bucket_key FROM rate_limit_buckets")).fetchall()
                    ]
                self.assertEqual(remaining, ["future-active"])
            finally:
                engine.dispose()

    def test_maintenance_config_decoupled_from_secret_key_while_web_and_jwt_fail_closed(self):
        # 1. Staging without SECRET_KEY allows DB maintenance config validation,
        # while web startup validation and JWT signing still fail closed.
        with _isolated_env(
            ENVIRONMENT="staging",
            DATABASE_URL="postgresql+psycopg://user:DbPassSecret@db.internal:5432/lifeos_staging",
        ):
            cfg = Settings()
            self.assertIsNone(cfg.SECRET_KEY)
            cfg.validate_database_maintenance_config()

            with self.assertRaises(RuntimeError) as web_ctx:
                cfg.validate_production_config()
            self.assertIn("SECRET_KEY", str(web_ctx.exception))

            settings.reload_config()
            with self.assertRaises(RuntimeError):
                create_access_token(subject=1)
            with self.assertRaises(RuntimeError):
                decode_token("invalid.token.value")

        # 2. Maintenance scripts fail cleanly when DB config is missing/SQLite in staging, without leaking secrets
        with _isolated_env(ENVIRONMENT="staging"):
            cfg = Settings()
            with self.assertRaises(RuntimeError) as db_ctx:
                cfg.validate_database_maintenance_config()
            self.assertIn("PostgreSQL DATABASE_URL", str(db_ctx.exception))

        no_secret_env = os.environ.copy()
        for key in _ENV_KEYS:
            no_secret_env.pop(key, None)
        no_secret_env["ENVIRONMENT"] = "staging"
        no_secret_env["DATABASE_URL"] = "sqlite:///./lifeos.db"

        mig_proc = subprocess.run(
            [sys.executable, str(backend_dir / "scripts" / "migrate.py")],
            cwd=str(backend_dir),
            env=no_secret_env,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertNotEqual(mig_proc.returncode, 0)
        self.assertIn("PostgreSQL", mig_proc.stdout + mig_proc.stderr)
        self.assertNotIn("SECRET_KEY", mig_proc.stdout + mig_proc.stderr)

        clean_proc = subprocess.run(
            [sys.executable, str(backend_dir / "scripts" / "cleanup_rate_limits.py")],
            cwd=str(backend_dir),
            env=no_secret_env,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertNotEqual(clean_proc.returncode, 0)
        self.assertIn("PostgreSQL", clean_proc.stdout + clean_proc.stderr)

    def test_interactive_docs_restricted_in_strict_environments_and_open_in_dev(self):
        with _isolated_env(ENVIRONMENT="development"):
            settings.reload_config()
            dev_app = create_app(settings)
            self.assertEqual(dev_app.docs_url, "/docs")
            self.assertEqual(dev_app.redoc_url, "/redoc")
            self.assertEqual(dev_app.openapi_url, "/openapi.json")
            with TestClient(dev_app) as client:
                self.assertEqual(client.get("/docs").status_code, 200)
                self.assertEqual(client.get("/openapi.json").status_code, 200)
                self.assertIn("docs_url", client.get("/").json())

        for strict_env_name in ("staging", "production"):
            env = self._strict_env(strict_env_name)
            with _isolated_env(**env):
                settings.validate_production_config()
                strict_app = create_app(settings)
                self.assertIsNone(strict_app.docs_url)
                self.assertIsNone(strict_app.redoc_url)
                self.assertIsNone(strict_app.openapi_url)
                with TestClient(strict_app, base_url="https://api-staging.lifeos.example") as client:
                    self.assertEqual(client.get("/docs").status_code, 404)
                    self.assertEqual(client.get("/redoc").status_code, 404)
                    self.assertEqual(client.get("/openapi.json").status_code, 404)
                    root_body = client.get("/").json()
                    self.assertNotIn("docs_url", root_body)
                    self.assertEqual(client.get("/health").status_code, 200)

                # Shared app instance also enforces restriction dynamically
                with TestClient(app, base_url="https://api-staging.lifeos.example") as shared_client:
                    self.assertEqual(shared_client.get("/docs").status_code, 404)
                    self.assertEqual(shared_client.get("/openapi.json").status_code, 404)

    def test_security_headers_and_cors_preflight_and_hsts_semantics(self):
        # Development plain HTTP must NOT emit HSTS, must still emit baseline headers & auth no-store
        with _isolated_env(ENVIRONMENT="development"):
            settings.reload_config()
            client = TestClient(app, base_url="http://localhost")
            health = client.get("/health")
            self.assertEqual(health.status_code, 200)
            self.assertEqual(health.headers.get("x-content-type-options"), "nosniff")
            self.assertEqual(health.headers.get("x-frame-options"), "DENY")
            self.assertEqual(health.headers.get("referrer-policy"), "no-referrer")
            self.assertIsNone(health.headers.get("strict-transport-security"))

            auth_err = client.get("/api/v1/auth/me")
            self.assertEqual(auth_err.status_code, 401)
            self.assertEqual(auth_err.headers.get("cache-control"), "no-store")
            self.assertIsNone(auth_err.headers.get("strict-transport-security"))

        # Strict staging over HTTPS (or via trusted proxy X-Forwarded-Proto=https) emits HSTS cleanly
        env = self._strict_env("staging")
        with _isolated_env(**env):
            settings.validate_production_config()
            https_client = TestClient(app, base_url="https://api-staging.lifeos.example")
            res = https_client.get("/health")
            self.assertEqual(res.status_code, 200)
            self.assertIn("max-age=31536000", res.headers.get("strict-transport-security", ""))

            # CORS preflight works seamlessly with security headers & correlation ID
            preflight = https_client.options(
                "/api/v1/auth/login",
                headers={
                    "Origin": "https://staging-app.lifeos.example",
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "authorization,content-type",
                },
            )
            self.assertEqual(preflight.status_code, 200)
            self.assertEqual(
                preflight.headers.get("access-control-allow-origin"),
                "https://staging-app.lifeos.example",
            )
            self.assertEqual(preflight.headers.get("x-content-type-options"), "nosniff")
            self.assertTrue(preflight.headers.get("x-request-id", "").startswith("req-"))

            # Plain HTTP from untrusted peer spoofing X-Forwarded-Proto must NOT emit HSTS
            untrusted_http_client = TestClient(
                app,
                base_url="http://api-staging.lifeos.example",
                client=("203.0.113.9", 50000),
            )
            no_hsts = untrusted_http_client.get(
                "/health",
                headers={"X-Forwarded-Proto": "https"},
            )
            self.assertIsNone(no_hsts.headers.get("strict-transport-security"))

            # Trusted proxy X-Forwarded-Proto: https DOES emit HSTS
            trusted_proxy_client = TestClient(
                app,
                base_url="http://api-staging.lifeos.example",
                client=("127.0.0.1", 50000),
            )
            proxied_https = trusted_proxy_client.get(
                "/health",
                headers={"X-Forwarded-Proto": "https"},
            )
            self.assertIn("max-age=31536000", proxied_https.headers.get("strict-transport-security", ""))

    def test_request_correlation_and_structured_logging_excludes_secrets(self):
        handler = _ListLogHandler()
        http_log = logging.getLogger("lifeos.http")
        prev_level = http_log.level
        http_log.setLevel(logging.INFO)
        http_log.addHandler(handler)

        iso_engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        IsoSession = sessionmaker(autocommit=False, autoflush=False, bind=iso_engine)
        Base.metadata.create_all(bind=iso_engine)

        def override_iso_db():
            db = IsoSession()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_iso_db
        try:
            with _isolated_env(
                ENVIRONMENT="development",
                RATE_LIMIT_ENABLED="true",
                RATE_LIMIT_STORAGE_URL="memory://",
                RATE_LIMIT_AUTH_LOGIN="1/minute",
            ):
                reset_memory_rate_limiter()
                settings.reload_config()
                client = TestClient(app, base_url="http://localhost")

                # 1. Generates X-Request-ID when omitted
                r1 = client.get("/health?secret_query_param=do_not_log_me")
                self.assertEqual(r1.status_code, 200)
                gen_id = r1.headers.get("x-request-id", "")
                self.assertRegex(gen_id, r"^req-[0-9a-f]{16}$")

                # 2. Accepts valid incoming X-Request-ID
                r2 = client.get("/health", headers={"X-Request-ID": "trace-stg-53b.1"})
                self.assertEqual(r2.headers.get("x-request-id"), "trace-stg-53b.1")

                # 3. Rejects invalid incoming X-Request-ID (log injection defense)
                r3 = client.get(
                    "/api/v1/auth/me",
                    headers={
                        "X-Request-ID": "bad id with spaces",
                        "Authorization": "Bearer super-secret-jwt-token-value",
                    },
                )
                self.assertEqual(r3.status_code, 401)
                fallback_id = r3.headers.get("x-request-id", "")
                self.assertRegex(fallback_id, r"^req-[0-9a-f]{16}$")

                # 4. Logs 429 rate-limit response cleanly without leaking password or token
                login_res_1 = client.post(
                    "/api/v1/auth/login",
                    json={"email": "rl@example.com", "password": "MySecretLoginPass!99"},
                )
                self.assertEqual(login_res_1.status_code, 401)
                login_res_2 = client.post(
                    "/api/v1/auth/login",
                    headers={"X-Request-ID": "rl-req-429"},
                    json={"email": "rl@example.com", "password": "MySecretLoginPass!99"},
                )
                self.assertEqual(login_res_2.status_code, 429)
                self.assertEqual(login_res_2.headers.get("x-request-id"), "rl-req-429")

                messages = [rec.getMessage() for rec in handler.records]
                joined = "\n".join(messages)
                self.assertNotIn("do_not_log_me", joined)
                self.assertNotIn("super-secret-jwt-token-value", joined)
                self.assertNotIn("MySecretLoginPass!99", joined)
                self.assertNotIn("bad id with spaces", joined)

                parsed_logs = [json.loads(msg) for msg in messages]
                req2_log = next(p for p in parsed_logs if p["request_id"] == "trace-stg-53b.1")
                self.assertEqual(req2_log["status_code"], 200)
                self.assertEqual(req2_log["path"], "/health")

                rl_log = next(p for p in parsed_logs if p["request_id"] == "rl-req-429")
                self.assertEqual(rl_log["status_code"], 429)
                self.assertEqual(rl_log["method"], "POST")
                self.assertEqual(rl_log["path"], "/api/v1/auth/login")
        finally:
            app.dependency_overrides.clear()
            iso_engine.dispose()
            reset_memory_rate_limiter()
            http_log.removeHandler(handler)
            http_log.setLevel(prev_level)

    def test_dockerfile_defines_stdlib_healthcheck_without_extra_deps(self):
        dockerfile_path = backend_dir / "Dockerfile"
        if not dockerfile_path.is_file():
            self.skipTest("Dockerfile is not copied inside the runtime container image")
        dockerfile_text = dockerfile_path.read_text(encoding="utf-8")
        self.assertIn("HEALTHCHECK", dockerfile_text)
        self.assertIn("/health", dockerfile_text)
        self.assertIn("urllib.request", dockerfile_text)

    def test_unhandled_500_retains_security_headers_cors_hsts_and_logs_once(self):
        handler = _ListLogHandler()
        http_log = logging.getLogger("lifeos.http")
        prev_level = http_log.level
        http_log.setLevel(logging.INFO)
        http_log.addHandler(handler)
        try:
            env = self._strict_env("staging")
            with _isolated_env(**env):
                settings.validate_production_config()
                iso_app = create_app(settings)

                @iso_app.get("/__stage53b_boom")
                def _boom():
                    raise RuntimeError("Unexpected secret_dsn=postgresql+psycopg://leaked_pw@db:5432/app")

                @iso_app.get("/__stage53b_stream")
                def _stream():
                    return StreamingResponse(iter([b"chunk-1", b"-chunk-2"]), media_type="text/plain")

                # 1. raise_server_exceptions=False: safe JSON 500 retains CORS, security, HSTS, X-Request-ID
                err_client = TestClient(
                    iso_app,
                    base_url="https://api-staging.lifeos.example",
                    raise_server_exceptions=False,
                )
                r500 = err_client.get(
                    "/__stage53b_boom",
                    headers={
                        "Origin": "https://staging-app.lifeos.example",
                        "X-Request-ID": "trace-500-err",
                    },
                )
                self.assertEqual(r500.status_code, 500)
                self.assertEqual(r500.json(), {"detail": "Internal Server Error"})
                self.assertNotIn("leaked_pw", r500.text)
                self.assertNotIn("RuntimeError", r500.text)
                self.assertEqual(r500.headers.get("x-request-id"), "trace-500-err")
                self.assertEqual(r500.headers.get("x-content-type-options"), "nosniff")
                self.assertEqual(r500.headers.get("x-frame-options"), "DENY")
                self.assertEqual(r500.headers.get("referrer-policy"), "no-referrer")
                self.assertIn("max-age=31536000", r500.headers.get("strict-transport-security", ""))
                self.assertEqual(
                    r500.headers.get("access-control-allow-origin"),
                    "https://staging-app.lifeos.example",
                )
                self.assertEqual(r500.headers.get("access-control-allow-credentials"), "true")

                # Disallowed origin on 500 gets no ACAO header while preserving security headers
                r500_bad_origin = err_client.get(
                    "/__stage53b_boom",
                    headers={"Origin": "https://evil.attacker.example"},
                )
                self.assertEqual(r500_bad_origin.status_code, 500)
                self.assertIsNone(r500_bad_origin.headers.get("access-control-allow-origin"))
                self.assertEqual(r500_bad_origin.headers.get("x-content-type-options"), "nosniff")

                # Structured logs contain single error record per 500 and zero secrets
                err_logs = [
                    json.loads(rec.getMessage())
                    for rec in handler.records
                    if json.loads(rec.getMessage()).get("request_id") == "trace-500-err"
                ]
                self.assertEqual(len(err_logs), 1)
                self.assertEqual(err_logs[0]["event"], "http_unhandled_error")
                self.assertEqual(err_logs[0]["status_code"], 500)
                self.assertEqual(err_logs[0]["error_type"], "RuntimeError")
                self.assertNotIn("leaked_pw", json.dumps(err_logs))

                # 2. Streaming response preserves CORS + security headers + completion log
                stream_res = err_client.get(
                    "/__stage53b_stream",
                    headers={
                        "Origin": "https://staging-app.lifeos.example",
                        "X-Request-ID": "trace-stream-ok",
                    },
                )
                self.assertEqual(stream_res.status_code, 200)
                self.assertEqual(stream_res.text, "chunk-1-chunk-2")
                self.assertEqual(stream_res.headers.get("x-request-id"), "trace-stream-ok")
                self.assertEqual(stream_res.headers.get("x-content-type-options"), "nosniff")
                self.assertEqual(
                    stream_res.headers.get("access-control-allow-origin"),
                    "https://staging-app.lifeos.example",
                )

                # 3. raise_server_exceptions=True still re-raises original exception cleanly
                raising_client = TestClient(
                    iso_app,
                    base_url="https://api-staging.lifeos.example",
                    raise_server_exceptions=True,
                )
                with self.assertRaises(RuntimeError):
                    raising_client.get("/__stage53b_boom")
        finally:
            http_log.removeHandler(handler)
            http_log.setLevel(prev_level)

    def test_proxy_tls_trust_and_hsts_ingress_model(self):
        # 1. Development environment never emits HSTS (direct HTTPS or proxied)
        with _isolated_env(
            ENVIRONMENT="development",
            TRUSTED_PROXY_IPS="127.0.0.1/32",
            RATE_LIMIT_TRUST_PROXY_HEADERS="true",
        ):
            settings.reload_config()
            dev_https = TestClient(app, base_url="https://localhost")
            self.assertIsNone(dev_https.get("/health").headers.get("strict-transport-security"))
            dev_proxy = TestClient(app, base_url="http://localhost", client=("127.0.0.1", 50000))
            self.assertIsNone(
                dev_proxy.get("/health", headers={"X-Forwarded-Proto": "https"}).headers.get(
                    "strict-transport-security"
                )
            )

        # 2. Strict environment with RATE_LIMIT_TRUST_PROXY_HEADERS=false still honors TRUSTED_PROXY_IPS for TLS/HSTS
        # while keeping X-Forwarded-For ignored by rate limiting.
        env = self._strict_env("staging")
        env["RATE_LIMIT_TRUST_PROXY_HEADERS"] = "false"
        env["TRUSTED_PROXY_IPS"] = "127.0.0.1/32,10.0.0.0/8"
        with _isolated_env(**env):
            settings.validate_production_config()

            class _FakeClient:
                def __init__(self, host: str):
                    self.host = host

            class _FakeReq:
                def __init__(self, host: str, xff: str):
                    self.client = _FakeClient(host)
                    self.headers = {"x-forwarded-for": xff}

            self.assertEqual(
                resolve_client_ip(_FakeReq("127.0.0.1", "198.51.100.42"), app_settings=settings),
                "127.0.0.1",
            )

            # Direct HTTPS -> HSTS emitted
            direct_https = TestClient(app, base_url="https://api-staging.lifeos.example")
            self.assertIn(
                "max-age=31536000",
                direct_https.get("/health").headers.get("strict-transport-security", ""),
            )

            # Trusted proxy single authoritative https -> HSTS emitted even with RATE_LIMIT_TRUST_PROXY_HEADERS=false
            trusted_proxy = TestClient(
                app,
                base_url="http://api-staging.lifeos.example",
                client=("127.0.0.1", 50000),
            )
            self.assertIn(
                "max-age=31536000",
                trusted_proxy.get("/health", headers={"X-Forwarded-Proto": "https"}).headers.get(
                    "strict-transport-security", ""
                ),
            )

            # Unanimous multi-hop https -> HSTS emitted
            self.assertIn(
                "max-age=31536000",
                trusted_proxy.get("/health", headers={"X-Forwarded-Proto": "https, HTTPS"}).headers.get(
                    "strict-transport-security", ""
                ),
            )

            # Conflicting multi-hop values fail closed (neither spoofed leading nor conflicting trailing enables HSTS)
            self.assertIsNone(
                trusted_proxy.get("/health", headers={"X-Forwarded-Proto": "https, http"}).headers.get(
                    "strict-transport-security"
                )
            )
            self.assertIsNone(
                trusted_proxy.get("/health", headers={"X-Forwarded-Proto": "http, https"}).headers.get(
                    "strict-transport-security"
                )
            )
            self.assertIsNone(
                trusted_proxy.get("/health", headers={"X-Forwarded-Proto": "http"}).headers.get(
                    "strict-transport-security"
                )
            )

            # Untrusted peer spoofing X-Forwarded-Proto never gets HSTS
            untrusted_peer = TestClient(
                app,
                base_url="http://api-staging.lifeos.example",
                client=("203.0.113.9", 50000),
            )
            self.assertIsNone(
                untrusted_peer.get("/health", headers={"X-Forwarded-Proto": "https"}).headers.get(
                    "strict-transport-security"
                )
            )

        # 3. Empty TRUSTED_PROXY_IPS never trusts forwarded proto even if RATE_LIMIT_TRUST_PROXY_HEADERS=true
        env_no_proxy = self._strict_env("staging")
        env_no_proxy["TRUSTED_PROXY_IPS"] = ""
        env_no_proxy["RATE_LIMIT_TRUST_PROXY_HEADERS"] = "true"
        with _isolated_env(**env_no_proxy):
            settings.validate_production_config()
            no_proxy_client = TestClient(
                app,
                base_url="http://api-staging.lifeos.example",
                client=("127.0.0.1", 50000),
            )
            self.assertIsNone(
                no_proxy_client.get("/health", headers={"X-Forwarded-Proto": "https"}).headers.get(
                    "strict-transport-security"
                )
            )

    def test_whitespace_environment_normalization_and_doc_trailing_slash_blocking(self):
        # Whitespace-padded ENVIRONMENT values normalize consistently across Settings properties & reload_config()
        with _isolated_env(ENVIRONMENT="  staging  "):
            cfg = Settings()
            self.assertEqual(cfg.ENVIRONMENT, "staging")
            self.assertTrue(cfg.is_strict_env)
            self.assertFalse(cfg.is_production)
            os.environ["ENVIRONMENT"] = "  PRODUCTION "
            self.assertTrue(cfg.is_strict_env)
            self.assertTrue(cfg.is_production)

        # Dynamically toggled strict mode + whitespace-padded env blocks trailing-slash/duplicate-slash doc paths without 307
        env = self._strict_env("  STAGING  ")
        with _isolated_env(**env):
            settings.validate_production_config()
            strict_app = create_app(settings)
            for target_app in (strict_app, app):
                with TestClient(target_app, base_url="https://api-staging.lifeos.example") as client:
                    for path in (
                        "/docs",
                        "/docs/",
                        "https://api-staging.lifeos.example//docs/",
                        "/DOCS/",
                        "/docs/oauth2-redirect",
                        "/docs/oauth2-redirect/",
                        "/redoc",
                        "/redoc/",
                        "/openapi.json",
                        "/openapi.json/",
                    ):
                        res = client.get(path, follow_redirects=False)
                        self.assertEqual(res.status_code, 404, f"Expected 404 for {path}, got {res.status_code}")
                    self.assertNotIn("docs_url", client.get("/").json())

    def test_failing_logging_handler_does_not_break_requests_or_exceptions(self):
        class _ExplodingHandler(logging.Handler):
            def __init__(self):
                super().__init__()
                self.calls = 0

            def emit(self, record: logging.LogRecord) -> None:
                self.calls += 1
                raise OSError("Simulated broken logging sink")

            def handleError(self, record: logging.LogRecord) -> None:
                raise OSError("Simulated non-suppressed handler error")

        exploding = _ExplodingHandler()
        http_log = logging.getLogger("lifeos.http")
        prev_level = http_log.level
        prev_propagate = http_log.propagate
        http_log.setLevel(logging.INFO)
        http_log.propagate = False
        http_log.addHandler(exploding)
        try:
            with _isolated_env(ENVIRONMENT="development"):
                settings.reload_config()
                iso_app = create_app(settings)

                @iso_app.get("/__stage53b_fail_log_boom")
                def _boom():
                    raise ValueError("Original app error")

                ok_client = TestClient(iso_app, raise_server_exceptions=False)
                health_res = ok_client.get("/health")
                self.assertEqual(health_res.status_code, 200)
                self.assertGreaterEqual(exploding.calls, 1)

                # Normal HTTP errors keep their status classification
                auth_res = ok_client.get("/api/v1/auth/me")
                self.assertEqual(auth_res.status_code, 401)

                # Unhandled 500 still returns 500 cleanly without logging failure masking or recursing
                calls_before = exploding.calls
                err_res = ok_client.get("/__stage53b_fail_log_boom")
                self.assertEqual(err_res.status_code, 500)
                self.assertEqual(exploding.calls - calls_before, 1)

                # When raise_server_exceptions=True, original ValueError propagates (not OSError from logger)
                raising_client = TestClient(iso_app, raise_server_exceptions=True)
                with self.assertRaises(ValueError):
                    raising_client.get("/__stage53b_fail_log_boom")
        finally:
            http_log.removeHandler(exploding)
            http_log.setLevel(prev_level)
            http_log.propagate = prev_propagate

    def test_duplicate_forwarded_proto_header_lines_hardening(self):
        env = self._strict_env("staging")
        env["TRUSTED_PROXY_IPS"] = "127.0.0.1/32,10.0.0.0/8"
        env["RATE_LIMIT_TRUST_PROXY_HEADERS"] = "false"
        with _isolated_env(**env):
            settings.validate_production_config()

            # Direct HTTPS continues to emit HSTS cleanly
            direct_https = TestClient(app, base_url="https://api-staging.lifeos.example")
            self.assertIn(
                "max-age=31536000",
                direct_https.get("/health").headers.get("strict-transport-security", ""),
            )

            trusted_proxy = TestClient(
                app,
                base_url="http://api-staging.lifeos.example",
                client=("127.0.0.1", 50000),
            )
            untrusted_peer = TestClient(
                app,
                base_url="http://api-staging.lifeos.example",
                client=("203.0.113.9", 50000),
            )

            # Valid https cases (single header, comma-separated, duplicate lines, whitespace/case variants)
            for valid_headers in (
                [("X-Forwarded-Proto", "https")],
                [("X-Forwarded-Proto", "https, https")],
                [("X-Forwarded-Proto", "https"), ("X-Forwarded-Proto", "https")],
                [("X-Forwarded-Proto", "  HTTPS  "), ("X-Forwarded-Proto", "  Https , https ")],
            ):
                res = trusted_proxy.get("/health", headers=valid_headers)
                self.assertEqual(res.status_code, 200)
                self.assertIn(
                    "max-age=31536000",
                    res.headers.get("strict-transport-security", ""),
                    f"Expected HSTS for trusted headers {valid_headers!r}",
                )

                # Untrusted peer must NEVER get HSTS even with identical headers
                spoof = untrusted_peer.get("/health", headers=valid_headers)
                self.assertIsNone(
                    spoof.headers.get("strict-transport-security"),
                    f"Unexpected HSTS for untrusted headers {valid_headers!r}",
                )

            # Fail-closed cases (conflicting duplicate lines, empty duplicate lines, trailing commas, malformed)
            for invalid_headers in (
                [],
                [("X-Forwarded-Proto", "")],
                [("X-Forwarded-Proto", "   ")],
                [("X-Forwarded-Proto", "https,")],
                [("X-Forwarded-Proto", "https"), ("X-Forwarded-Proto", "http")],
                [("X-Forwarded-Proto", "http"), ("X-Forwarded-Proto", "https")],
                [("X-Forwarded-Proto", "https"), ("X-Forwarded-Proto", "")],
                [("X-Forwarded-Proto", ""), ("X-Forwarded-Proto", "https")],
                [("X-Forwarded-Proto", "https"), ("X-Forwarded-Proto", "https, http")],
                [("X-Forwarded-Proto", "https;q=1.0")],
            ):
                res = trusted_proxy.get("/health", headers=invalid_headers)
                self.assertEqual(res.status_code, 200)
                self.assertIsNone(
                    res.headers.get("strict-transport-security"),
                    f"Expected no HSTS for invalid/conflicting headers {invalid_headers!r}",
                )

            # Also verify raw ASGI Headers helper directly preserves/inspects multi-line tuples
            asyncio.run(self._assert_raw_asgi_duplicate_header_hsts())

    async def _assert_raw_asgi_duplicate_header_hsts(self):
        captured_headers: list[tuple[bytes, bytes]] = []

        async def _receive():
            return {"type": "http.request", "body": b"", "more_body": False}

        async def _send(message):
            if message["type"] == "http.response.start":
                captured_headers.extend(message.get("headers", []))

        scope = {
            "type": "http",
            "http_version": "1.1",
            "method": "GET",
            "scheme": "http",
            "path": "/health",
            "raw_path": b"/health",
            "root_path": "",
            "query_string": b"",
            "client": ("127.0.0.1", 50000),
            "server": ("api-staging.lifeos.example", 80),
            "headers": [
                (b"host", b"api-staging.lifeos.example"),
                (b"x-forwarded-proto", b"https"),
                (b"x-forwarded-proto", b"http"),
            ],
        }
        await app(scope, _receive, _send)
        header_names = {k.lower() for k, _ in captured_headers}
        self.assertNotIn(b"strict-transport-security", header_names)


class TestStrictSecretValidationHardening(unittest.TestCase):
    """Stage 5.3D-C (F-02): Verify placeholder and weak SECRET_KEY rejection without leaking values."""

    def _base_strict_env(self, environment: str = "staging") -> dict:
        return {
            "ENVIRONMENT": environment,
            "DATABASE_URL": "postgresql+psycopg://lifeos:secret@db.internal:5432/lifeos_staging",
            "CORS_ALLOWED_ORIGINS": "https://app.lifeos.example",
            "TRUSTED_HOSTS": "api-staging.lifeos.example",
            "RATE_LIMIT_ENABLED": "true",
            "RATE_LIMIT_STORAGE_URL": "database",
        }

    def test_strict_envs_reject_placeholders_weak_and_dev_secrets(self):
        placeholder_secrets = [
            "CHANGE_ME_AT_LEAST_32_CHARS_RANDOM_HEX_SECRET_KEY",
            "change_me_at_least_32_characters_long_secret",
            "ChAnGe_Me_MixedCase_32_Characters_Secret_Key",
            "CHANGE-ME-HYPHENATED-SECRET-KEY-32-CHARS-LONG",
            "changeme123456789012345678901234567890",
            "my-placeholder-secret-key-at-least-32-chars",
            "PLACEHOLDER_PRODUCTION_JWT_KEY_32_CHARS",
        ]
        # .env.staging.example is intentionally excluded from Docker image builds by .dockerignore
        staging_template_path = backend_dir / ".env.staging.example"
        if staging_template_path.is_file():
            template_secret = dotenv_values(staging_template_path).get("SECRET_KEY")
            self.assertTrue(template_secret)
            placeholder_secrets.insert(0, template_secret)

        for strict_env in ("staging", "production"):
            for bad_secret in placeholder_secrets:
                env = self._base_strict_env(strict_env)
                env["SECRET_KEY"] = bad_secret
                with _isolated_env(**env):
                    with self.assertRaises(RuntimeError) as ctx:
                        settings.validate_production_config()
                    msg = str(ctx.exception)
                    self.assertIn("Placeholder SECRET_KEY", msg)
                    self.assertNotIn(bad_secret, msg)

                    # Runtime JWT signing helper must also fail closed on placeholder secrets
                    with self.assertRaises(RuntimeError) as sign_ctx:
                        create_access_token("123")
                    self.assertNotIn(bad_secret, str(sign_ctx.exception))

            # Missing, empty, short, and development secrets must remain rejected
            for invalid_secret, expected_substr in (
                (None, "explicitly configured SECRET_KEY"),
                ("   ", "explicitly configured SECRET_KEY"),
                ("short-key", "at least 32 characters long"),
                (DEV_SECRET_FALLBACK, "Insecure development default"),
                ("my-Dev-Only-signing-key-32-chars-minimum", "Insecure development default"),
                ("very-INSECURE-signing-key-32-chars-minimum", "Insecure development default"),
            ):
                env = self._base_strict_env(strict_env)
                if invalid_secret is not None:
                    env["SECRET_KEY"] = invalid_secret
                with _isolated_env(**env):
                    with self.assertRaises(RuntimeError) as ctx:
                        settings.validate_production_config()
                    self.assertIn(expected_substr, str(ctx.exception))

    def test_valid_generated_secrets_accepted_and_dev_mode_preserved(self):
        generated_secrets = (
            secrets.token_hex(32),
            secrets.token_urlsafe(48),
        )
        for strict_env in ("staging", "production"):
            for valid_secret in generated_secrets:
                env = self._base_strict_env(strict_env)
                env["SECRET_KEY"] = valid_secret
                with _isolated_env(**env):
                    settings.validate_production_config()
                    token = create_access_token("user-42")
                    decoded = decode_token(token)
                    self.assertEqual(decoded.get("sub"), "user-42")

        # Development mode behavior remains unchanged (fallback allowed when unset)
        with _isolated_env(ENVIRONMENT="development"):
            settings.validate_production_config()
            self.assertEqual(settings.SECRET_KEY, DEV_SECRET_FALLBACK)


if __name__ == "__main__":
    unittest.main()
