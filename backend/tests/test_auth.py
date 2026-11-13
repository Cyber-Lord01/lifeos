import hashlib
import sys
from datetime import datetime, timedelta, timezone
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

from app.core.config import settings
from app.core.database import Base, get_db
from app.core.security import (
    create_access_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)
from app.models.user import User
from app.models.refresh_token import RefreshToken


class TestAuthAPI(unittest.TestCase):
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

    def tearDown(self):
        Base.metadata.drop_all(bind=self.test_engine)
        app.dependency_overrides.clear()

    def test_registration_success(self):
        res = self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "user@example.com",
                "full_name": "Test User",
                "password": "StrongPassword123!",
            },
        )
        self.assertEqual(res.status_code, 201)
        data = res.json()
        self.assertEqual(data["email"], "user@example.com")
        self.assertEqual(data["full_name"], "Test User")
        self.assertTrue(data["is_active"])
        self.assertFalse(data["is_verified"])
        self.assertIn("id", data)
        self.assertIn("created_at", data)
        # Ensure password hash is NEVER leaked in response
        self.assertNotIn("password", data)
        self.assertNotIn("hashed_password", data)

    def test_duplicate_email_registration_rejected(self):
        payload = {
            "email": "duplicate@example.com",
            "full_name": "First User",
            "password": "Password123!",
        }
        res1 = self.client.post("/api/v1/auth/register", json=payload)
        self.assertEqual(res1.status_code, 201)

        # Attempt to register identical email
        res2 = self.client.post("/api/v1/auth/register", json=payload)
        self.assertEqual(res2.status_code, 400)
        self.assertIn("already exists", res2.json()["detail"].lower())

    def test_password_hashed_with_argon2id_not_plaintext(self):
        raw_password = "SuperSecretPassword987!"
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "hashcheck@example.com",
                "full_name": "Hash Check",
                "password": raw_password,
            },
        )
        db = self.TestingSessionLocal()
        user = db.query(User).filter(User.email == "hashcheck@example.com").first()
        self.assertIsNotNone(user)
        # Verify stored value is not plaintext
        self.assertNotEqual(user.hashed_password, raw_password)
        # Verify it starts with standard Argon2id header
        self.assertTrue(user.hashed_password.startswith("$argon2id$"))
        # Verify verify_password works
        self.assertTrue(verify_password(raw_password, user.hashed_password))
        self.assertFalse(verify_password("wrong_password", user.hashed_password))
        db.close()

    def test_valid_login_succeeds(self):
        # Register user
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "login@example.com",
                "full_name": "Login User",
                "password": "LoginPassword123!",
            },
        )
        # Login
        res = self.client.post(
            "/api/v1/auth/login",
            json={
                "email": "login@example.com",
                "password": "LoginPassword123!",
            },
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("access_token", data)
        self.assertIn("refresh_token", data)
        self.assertEqual(data["token_type"], "bearer")

        # Verify refresh token in DB is hashed and not stored raw
        db = self.TestingSessionLocal()
        stored_token = db.query(RefreshToken).first()
        self.assertIsNotNone(stored_token)
        self.assertNotEqual(stored_token.token, data["refresh_token"])
        self.assertEqual(len(stored_token.token), 64)
        self.assertEqual(
            stored_token.token,
            hashlib.sha256(data["refresh_token"].encode("utf-8")).hexdigest(),
        )
        db.close()

    def test_incorrect_password_rejected(self):
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "badpass@example.com",
                "full_name": "Bad Pass User",
                "password": "CorrectPassword123!",
            },
        )
        res = self.client.post(
            "/api/v1/auth/login",
            json={
                "email": "badpass@example.com",
                "password": "WrongPassword!",
            },
        )
        self.assertEqual(res.status_code, 401)
        self.assertIn("incorrect", res.json()["detail"].lower())

    def test_me_endpoint_with_valid_token(self):
        reg = self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "me@example.com",
                "full_name": "Me User",
                "password": "MePassword123!",
            },
        ).json()

        login = self.client.post(
            "/api/v1/auth/login",
            json={
                "email": "me@example.com",
                "password": "MePassword123!",
            },
        ).json()

        access_token = login["access_token"]
        res = self.client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["id"], reg["id"])
        self.assertEqual(data["email"], "me@example.com")
        self.assertEqual(data["full_name"], "Me User")

    def test_me_endpoint_rejects_missing_and_invalid_token(self):
        # Missing token
        res_no_token = self.client.get("/api/v1/auth/me")
        self.assertEqual(res_no_token.status_code, 401)

        # Invalid token
        res_bad_token = self.client.get(
            "/api/v1/auth/me",
            headers={"Authorization": "Bearer not-a-valid-jwt-token"},
        )
        self.assertEqual(res_bad_token.status_code, 401)

    def test_me_endpoint_rejects_expired_token(self):
        # Register a user
        reg = self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "expired@example.com",
                "full_name": "Expired User",
                "password": "ExpiredPassword123!",
            },
        ).json()

        # Create expired token (-10 minutes)
        expired_token = create_access_token(
            subject=reg["id"],
            expires_delta=timedelta(minutes=-10),
        )

        res = self.client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {expired_token}"},
        )
        self.assertEqual(res.status_code, 401)
        self.assertIn("expired", res.json()["detail"].lower())

    def test_refresh_token_rotation(self):
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "refresh@example.com",
                "full_name": "Refresh User",
                "password": "RefreshPassword123!",
            },
        )

        login = self.client.post(
            "/api/v1/auth/login",
            json={
                "email": "refresh@example.com",
                "password": "RefreshPassword123!",
            },
        ).json()

        old_refresh_token = login["refresh_token"]

        # Call /api/v1/auth/refresh
        refresh_res = self.client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": old_refresh_token},
        )
        self.assertEqual(refresh_res.status_code, 200)
        new_tokens = refresh_res.json()
        self.assertIn("access_token", new_tokens)
        self.assertIn("refresh_token", new_tokens)
        new_refresh_token = new_tokens["refresh_token"]
        self.assertNotEqual(old_refresh_token, new_refresh_token)

        # Attempting to re-use old refresh token must be rejected (single-use rotation)
        reuse_res = self.client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": old_refresh_token},
        )
        self.assertEqual(reuse_res.status_code, 401)

    def test_logout_invalidates_refresh_session(self):
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "logout@example.com",
                "full_name": "Logout User",
                "password": "LogoutPassword123!",
            },
        )

        login = self.client.post(
            "/api/v1/auth/login",
            json={
                "email": "logout@example.com",
                "password": "LogoutPassword123!",
            },
        ).json()

        access_token = login["access_token"]
        refresh_token_str = login["refresh_token"]

        # Logout
        logout_res = self.client.post(
            "/api/v1/auth/logout",
            json={"refresh_token": refresh_token_str},
            headers={"Authorization": f"Bearer {access_token}"},
        )
        self.assertEqual(logout_res.status_code, 200)
        self.assertIn("logged out", logout_res.json()["message"].lower())

        # Attempt to refresh using revoked token must fail
        refresh_attempt = self.client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": refresh_token_str},
        )
        self.assertEqual(refresh_attempt.status_code, 401)

    def test_oauth2_form_token_login_success_normalization_and_bearer_usage(self):
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "swagger.user@example.com",
                "full_name": "Swagger User",
                "password": "SwaggerPassword123!",
            },
        )

        # Form-encoded login matching Swagger OAuth2 Password Flow with mixed case/whitespace
        token_res = self.client.post(
            "/api/v1/auth/token",
            data={
                "username": "  Swagger.User@Example.COM  ",
                "password": "SwaggerPassword123!",
            },
        )
        self.assertEqual(token_res.status_code, 200)
        tokens = token_res.json()
        self.assertIn("access_token", tokens)
        self.assertIn("refresh_token", tokens)
        self.assertEqual(tokens["token_type"], "bearer")

        # Refresh token is hashed (SHA-256) in DB, never stored plaintext
        db = self.TestingSessionLocal()
        stored = db.query(RefreshToken).first()
        self.assertIsNotNone(stored)
        self.assertNotEqual(stored.token, tokens["refresh_token"])
        self.assertEqual(stored.token, hash_refresh_token(tokens["refresh_token"]))
        db.close()

        # Bearer token works on /auth/me and authenticated AI endpoint (/ai/providers)
        headers = {"Authorization": f"Bearer {tokens['access_token']}"}
        me_res = self.client.get("/api/v1/auth/me", headers=headers)
        self.assertEqual(me_res.status_code, 200)
        self.assertEqual(me_res.json()["email"], "swagger.user@example.com")

        ai_providers_res = self.client.get("/api/v1/ai/providers", headers=headers)
        self.assertEqual(ai_providers_res.status_code, 200)
        self.assertIn("providers", ai_providers_res.json())

        # Refresh rotation also works with the refresh token issued by /token
        refresh_res = self.client.post(
            "/api/v1/auth/refresh",
            json={"refresh_token": tokens["refresh_token"]},
        )
        self.assertEqual(refresh_res.status_code, 200)

    def test_oauth2_form_token_rejects_invalid_and_inactive_and_openapi_updated(self):
        reg_res = self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "inactive.swagger@example.com",
                "full_name": "Inactive Swagger",
                "password": "SwaggerPassword123!",
            },
        )
        self.assertEqual(reg_res.status_code, 201)
        user_id = reg_res.json()["id"]

        # Wrong password -> 401
        bad_pass = self.client.post(
            "/api/v1/auth/token",
            data={
                "username": "inactive.swagger@example.com",
                "password": "WrongPassword!",
            },
        )
        self.assertEqual(bad_pass.status_code, 401)
        self.assertEqual(bad_pass.headers.get("www-authenticate"), "Bearer")

        # Nonexistent user -> 401
        bad_user = self.client.post(
            "/api/v1/auth/token",
            data={
                "username": "nobody@example.com",
                "password": "SwaggerPassword123!",
            },
        )
        self.assertEqual(bad_user.status_code, 401)

        # Deactivate account -> /token rejects inactive account identically to /login
        db = self.TestingSessionLocal()
        user = db.query(User).filter(User.id == user_id).first()
        user.is_active = False
        db.commit()
        db.close()

        inactive_token_res = self.client.post(
            "/api/v1/auth/token",
            data={
                "username": "inactive.swagger@example.com",
                "password": "SwaggerPassword123!",
            },
        )
        self.assertEqual(inactive_token_res.status_code, 400)
        self.assertIn("inactive", inactive_token_res.json()["detail"].lower())

        # Verify OpenAPI schema advertises /api/v1/auth/token for OAuth2PasswordBearer
        openapi_res = self.client.get("/openapi.json")
        self.assertEqual(openapi_res.status_code, 200)
        schema = openapi_res.json()
        security_schemes = schema["components"]["securitySchemes"]
        self.assertIn("OAuth2PasswordBearer", security_schemes)
        oauth_flow = security_schemes["OAuth2PasswordBearer"]["flows"]["password"]
        self.assertEqual(oauth_flow["tokenUrl"], "/api/v1/auth/token")

        # Verify /token accepts form-urlencoded while /login keeps JSON contract
        token_op = schema["paths"]["/api/v1/auth/token"]["post"]
        self.assertIn("application/x-www-form-urlencoded", token_op["requestBody"]["content"])
        login_op = schema["paths"]["/api/v1/auth/login"]["post"]
        self.assertIn("application/json", login_op["requestBody"]["content"])


if __name__ == "__main__":
    unittest.main()
