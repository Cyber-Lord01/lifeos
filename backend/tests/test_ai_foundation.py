import asyncio
import logging
import os
import sys
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

import jwt

# Ensure backend root and virtualenv site-packages are importable
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.ai.errors import (
    AIDisabledError,
    InvalidProviderError,
    ModelNotAllowedError,
    PrivacyPolicyBlockedError,
    ProviderAuthError,
    ProviderNotConfiguredError,
    ProviderNotImplementedError,
    ProviderTimeoutError,
    ProviderUnavailableError,
    RateLimitError,
    sanitize_error_message,
)
from app.ai.orchestrator import AIOrchestrator
from app.ai.privacy import (
    PrivacyEngine,
    _TRANSACTION_FINANCIAL_PHRASE_PATTERN,
    assess_free_text,
    safe_ai_log_fields,
)
from app.ai.providers.base import MockProvider, compute_retry_delay
from app.ai.providers.groq import GroqProvider
from app.ai.registry import ProviderRegistry
from app.ai.types import (
    AIMessage,
    ClassificationCertainty,
    ContextItem,
    ContextSource,
    PrivacyLevel,
    RetryPolicy,
    UserPrivacyPermissions,
    ZDRVerificationState,
)
from app.api.v1.endpoints.ai import get_ai_orchestrator, get_user_privacy_permissions
from app.core.config import Settings, settings
from app.core.database import Base, get_db
from app.core.security import create_access_token, create_refresh_token
from app.models.user import User
from main import app


class TestAIFoundation(unittest.TestCase):
    AI_ENV_KEYS = (
        "AI_ENABLED",
        "AI_DEFAULT_PROVIDER",
        "AI_DEFAULT_MODEL",
        "GROQ_API_KEY",
        "GROQ_ZDR_ENABLED",
        "OPENROUTER_API_KEY",
        "OPENROUTER_ENFORCE_ZDR",
        "GEMINI_API_KEY",
        "GEMINI_API_TIER",
        "AI_REQUEST_TIMEOUT_SECONDS",
        "AI_MAX_RETRIES",
        "AI_MAX_CONTEXT_MESSAGES",
        "ENVIRONMENT",
        "SECRET_KEY",
        "DATABASE_URL",
        "CORS_ALLOWED_ORIGINS",
        "TRUSTED_HOSTS",
        "RATE_LIMIT_ENABLED",
        "RATE_LIMIT_STORAGE_URL",
    )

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
        self._saved_env = {k: os.environ.get(k) for k in self.AI_ENV_KEYS}
        for key in self.AI_ENV_KEYS:
            os.environ.pop(key, None)
        os.environ["ENVIRONMENT"] = "development"
        settings.reload_config(dotenv_path=None)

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
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=self.test_engine)
        for key, value in self._saved_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        settings.reload_config()

    def _register_and_login(
        self,
        email: str,
        full_name: str = "AI Test User",
        password: str = "StrongPass123!",
    ) -> tuple[str, int]:
        reg = self.client.post(
            "/api/v1/auth/register",
            json={"email": email, "full_name": full_name, "password": password},
        )
        self.assertEqual(reg.status_code, 201)
        user_id = reg.json()["id"]

        login = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": password},
        )
        self.assertEqual(login.status_code, 200)
        return login.json()["access_token"], user_id

    # ------------------------------------------------------------------
    # 1. Configuration defaults, dotenv loading & OS env precedence
    # ------------------------------------------------------------------
    def test_configuration_defaults_and_missing_keys_do_not_break_startup(self):
        with patch(
            "app.core.config.DEFAULT_ENV_FILE",
            Path(tempfile.gettempdir()) / "nonexistent-lifeos-defaults-test.env",
        ):
            cfg = Settings()
            cfg.reload_config(dotenv_path=None)

            self.assertFalse(cfg.AI_ENABLED)
            self.assertEqual(cfg.AI_DEFAULT_PROVIDER, "groq")
            self.assertEqual(cfg.AI_DEFAULT_MODEL, "openai/gpt-oss-20b")
            self.assertIsNone(cfg.GROQ_API_KEY)
            self.assertFalse(cfg.GROQ_ZDR_ENABLED)
            self.assertIsNone(cfg.OPENROUTER_API_KEY)
            self.assertTrue(cfg.OPENROUTER_ENFORCE_ZDR)
            self.assertIsNone(cfg.GEMINI_API_KEY)
            self.assertEqual(cfg.GEMINI_API_TIER, "free")
            self.assertEqual(cfg.AI_REQUEST_TIMEOUT_SECONDS, 30)
            self.assertEqual(cfg.AI_MAX_RETRIES, 2)
            self.assertEqual(cfg.AI_MAX_CONTEXT_MESSAGES, 16)

            # Even in production mode with valid production config, missing AI keys must not fail startup
            os.environ["ENVIRONMENT"] = "production"
            os.environ["SECRET_KEY"] = "production-strong-secret-key-at-least-32-chars-ok"
            os.environ["DATABASE_URL"] = "postgresql+psycopg://user:pass@localhost:5432/lifeos_prod"
            os.environ["CORS_ALLOWED_ORIGINS"] = "https://app.lifeos.example"
            os.environ["TRUSTED_HOSTS"] = "api.lifeos.example"
            os.environ["RATE_LIMIT_STORAGE_URL"] = "database"
            cfg.validate_production_config()
            self.assertFalse(cfg.AI_ENABLED)

    def test_os_env_takes_precedence_over_dotenv_and_secrets_not_in_repr(self):
        with tempfile.NamedTemporaryFile("w", suffix=".env", delete=False) as tf:
            tf.write(
                "\n".join(
                    [
                        "AI_ENABLED=false",
                        "AI_DEFAULT_PROVIDER=openrouter",
                        "GROQ_API_KEY=dotenv-gsk-secret-value-12345",
                        "GEMINI_API_TIER=free",
                    ]
                )
            )
            tmp_env_path = Path(tf.name)

        try:
            os.environ["AI_ENABLED"] = "true"
            os.environ["GROQ_API_KEY"] = "os-env-gsk-override-98765"

            cfg = Settings()
            cfg.reload_config(dotenv_path=tmp_env_path)

            # OS env overrides .env, while .env fills remaining unset values
            self.assertTrue(cfg.AI_ENABLED)
            self.assertEqual(cfg.GROQ_API_KEY, "os-env-gsk-override-98765")
            self.assertEqual(cfg.AI_DEFAULT_PROVIDER, "openrouter")
            self.assertEqual(cfg.AI_DEFAULT_MODEL, "anthropic/claude-3.5-sonnet")
            self.assertEqual(cfg.GEMINI_API_TIER, "free")

            # Secrets must never appear in repr or summary diagnostics
            self.assertNotIn("os-env-gsk-override-98765", repr(cfg))
            self.assertNotIn("dotenv-gsk-secret-value-12345", repr(cfg))
            summary = cfg.get_non_secret_ai_summary()
            self.assertTrue(summary["groq_configured"])
            self.assertNotIn("os-env-gsk-override-98765", str(summary))
        finally:
            tmp_env_path.unlink(missing_ok=True)

    # ------------------------------------------------------------------
    # 2. Provider registry, selection, allowlisting & MockProvider isolation
    # ------------------------------------------------------------------
    def test_provider_registry_lists_only_production_providers_and_isolates_mock(self):
        registry = ProviderRegistry(settings)
        providers = registry.list_providers()
        ids = [p.provider_id for p in providers]

        self.assertEqual(ids, ["groq", "openrouter", "gemini"])
        self.assertNotIn("mock", ids)
        for p in providers:
            self.assertTrue(p.is_production_provider)
            self.assertEqual(p.is_implemented, p.provider_id == "groq")
            self.assertFalse(p.is_configured)
            self.assertFalse(p.is_available)

        with self.assertRaises(InvalidProviderError):
            registry.get_provider("mock")
        with self.assertRaises(InvalidProviderError):
            registry.get_provider("openai")
        with self.assertRaises(InvalidProviderError):
            registry.get_provider("")

    def test_provider_selection_switching_and_model_allowlisting(self):
        registry = ProviderRegistry(settings)

        # Default selection (groq)
        p_groq, model_groq, _ = registry.resolve_selection()
        self.assertEqual(p_groq.provider_id, "groq")
        self.assertEqual(model_groq, "openai/gpt-oss-20b")

        # Switching to OpenRouter picks OpenRouter default model automatically
        p_or, model_or, _ = registry.resolve_selection(requested_provider="openrouter")
        self.assertEqual(p_or.provider_id, "openrouter")
        self.assertEqual(model_or, "anthropic/claude-3.5-sonnet")

        # Explicit allowlisted model works
        p_gem, model_gem, _ = registry.resolve_selection(
            requested_provider="gemini",
            requested_model="gemini-2.5-pro",
        )
        self.assertEqual(p_gem.provider_id, "gemini")
        self.assertEqual(model_gem, "gemini-2.5-pro")

        # Unlisted or empty model is rejected
        with self.assertRaises(ModelNotAllowedError):
            registry.resolve_selection(
                requested_provider="groq",
                requested_model="gpt-4o-unlisted",
            )
        with self.assertRaises(ModelNotAllowedError):
            registry.resolve_selection(requested_provider="groq", requested_model="  ")

        # Explicit env-level AI_DEFAULT_MODEL must also pass allowlist validation
        os.environ["AI_DEFAULT_PROVIDER"] = "groq"
        os.environ["AI_DEFAULT_MODEL"] = "unlisted-env-model"
        settings.reload_config(dotenv_path=None)
        strict_registry = ProviderRegistry(settings)
        with self.assertRaises(ModelNotAllowedError):
            strict_registry.resolve_selection()

    def test_missing_api_keys_raise_provider_not_configured(self):
        os.environ["AI_ENABLED"] = "true"
        settings.reload_config(dotenv_path=None)

        orchestrator = AIOrchestrator(app_settings=settings)
        with self.assertRaises(ProviderNotConfiguredError) as ctx:
            asyncio.run(
                orchestrator.complete_chat(
                    user_id=1,
                    messages=[AIMessage(role="user", content="Explain Pomodoro method.")],
                )
            )
        self.assertEqual(ctx.exception.error_code, "provider_not_configured")
        self.assertEqual(ctx.exception.http_status, 503)

    # ------------------------------------------------------------------
    # 3. Privacy classification, permissions & provider privacy eligibility
    # ------------------------------------------------------------------
    def test_privacy_classification_by_actual_source_and_pattern_redaction(self):
        engine = PrivacyEngine()

        # General query -> Level 1
        lvl1, sources1, red1, msgs1, _ = engine.classify_sources(
            requested_scopes=["general"],
            messages=[AIMessage(role="user", content="How do I structure my morning?")],
        )
        self.assertEqual(lvl1, PrivacyLevel.GENERAL)
        self.assertEqual(red1, 0)
        self.assertIn(ContextSource.GENERAL, sources1)

        # Tasks / Calendar -> Level 2
        lvl2, _, _, _, _ = engine.classify_sources(
            requested_scopes=[],
            context_items=[
                ContextItem(source=ContextSource.TASKS, summary_text="1 active priority task")
            ],
            messages=[AIMessage(role="user", content="What should I tackle first?")],
        )
        self.assertEqual(lvl2, PrivacyLevel.PERSONAL)

        # Finance -> Level 3; embedded secrets/cards redacted
        lvl3, _, red3, msgs3, _ = engine.classify_sources(
            requested_scopes=["finance"],
            messages=[
                AIMessage(
                    role="user",
                    content="Check gsk_secret_token_99999 and card 4111 1111 1111 1111",
                )
            ],
        )
        self.assertEqual(lvl3, PrivacyLevel.SENSITIVE)
        self.assertGreaterEqual(red3, 2)
        self.assertNotIn("gsk_secret_token_99999", msgs3[0].content)
        self.assertNotIn("4111 1111 1111 1111", msgs3[0].content)

        # Raw financial records are strictly forbidden even as context items
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.classify_sources(
                context_items=[
                    ContextItem(
                        source=ContextSource.FINANCE_TRANSACTIONS,
                        summary_text="Coffee $5.00",
                        contains_raw_financial_records=True,
                    )
                ],
                messages=[AIMessage(role="user", content="Review spending")],
            )

    def test_level2_permissions_and_provider_eligibility_no_silent_downgrade(self):
        engine = PrivacyEngine()
        registry = ProviderRegistry(settings)

        # Default permission allows only Level 1 -> Level 2 blocked
        groq_provider = registry.get_provider("groq")
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=groq_provider,
                app_settings=settings,
                permissions=UserPrivacyPermissions(allow_personal_context=False),
                messages=[AIMessage(role="user", content="Summarize today's tasks")],
                requested_scopes=["tasks"],
            )

        # Even WITH user permission, Gemini FREE tier must strictly block Level 2 & Level 3
        os.environ["GEMINI_API_TIER"] = "free"
        settings.reload_config(dotenv_path=None)
        gemini_provider = registry.get_provider("gemini")
        gemini_profile = gemini_provider.build_privacy_profile(settings)
        self.assertEqual(gemini_profile.max_allowed_privacy_level, PrivacyLevel.GENERAL)
        self.assertTrue(gemini_profile.trains_on_data_under_current_tier)

        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=gemini_provider,
                app_settings=settings,
                permissions=UserPrivacyPermissions(allow_tasks_context=True),
                messages=[AIMessage(role="user", content="Summarize today's tasks")],
                requested_scopes=["tasks"],
            )

        # Gemini PAID tier permits Level 2 when user consent is granted
        os.environ["GEMINI_API_TIER"] = "paid"
        settings.reload_config(dotenv_path=None)
        paid_eval = engine.evaluate_request(
            provider=gemini_provider,
            app_settings=settings,
            permissions=UserPrivacyPermissions(allow_tasks_context=True),
            messages=[AIMessage(role="user", content="Summarize today's tasks")],
            requested_scopes=["tasks"],
        )
        self.assertEqual(paid_eval.effective_privacy_level, PrivacyLevel.PERSONAL)

        # OpenRouter with ZDR disabled blocks Level 2 even when user permitted Calendar context
        os.environ["OPENROUTER_ENFORCE_ZDR"] = "false"
        settings.reload_config(dotenv_path=None)
        or_provider = registry.get_provider("openrouter")
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=or_provider,
                app_settings=settings,
                permissions=UserPrivacyPermissions(allow_calendar_context=True),
                messages=[AIMessage(role="user", content="What's on my calendar?")],
                requested_scopes=["calendar"],
            )

    def test_level3_default_blocking_and_zdr_flag_verification_distinction(self):
        os.environ["GROQ_ZDR_ENABLED"] = "true"
        os.environ["OPENROUTER_ENFORCE_ZDR"] = "true"
        settings.reload_config(dotenv_path=None)

        registry = ProviderRegistry(settings)
        groq_profile = registry.get_provider("groq").build_privacy_profile(settings)
        or_profile = registry.get_provider("openrouter").build_privacy_profile(settings)

        # Local ZDR config flags MUST NOT mark account-level ZDR as independently verified
        self.assertTrue(groq_profile.configured_zdr_flag)
        self.assertEqual(
            groq_profile.zdr_verification_state, ZDRVerificationState.CONFIGURED_UNVERIFIED
        )
        self.assertFalse(groq_profile.provider_account_zdr_verified)

        self.assertTrue(or_profile.configured_zdr_flag)
        self.assertFalse(or_profile.provider_account_zdr_verified)

        # Level 3 blocked by default even on ZDR-configured provider
        engine = PrivacyEngine()
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=registry.get_provider("groq"),
                app_settings=settings,
                permissions=UserPrivacyPermissions(
                    allow_personal_context=True,
                    allow_finance_context=False,
                ),
                messages=[AIMessage(role="user", content="Budget overview")],
                requested_scopes=["finance"],
            )

        # Even if finance opt-in flag is true, unminimized transaction items are rejected
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=registry.get_provider("groq"),
                app_settings=settings,
                permissions=UserPrivacyPermissions(allow_finance_context=True),
                messages=[AIMessage(role="user", content="Budget overview")],
                context_items=[
                    ContextItem(
                        source=ContextSource.FINANCE_TRANSACTIONS,
                        summary_text="14 transactions listed",
                    )
                ],
            )

    # ------------------------------------------------------------------
    # 4. API endpoints, authentication, user isolation, disabled & errors
    # ------------------------------------------------------------------
    def test_endpoints_require_authentication_and_reject_inactive_users(self):
        res_list = self.client.get("/api/v1/ai/providers")
        self.assertEqual(res_list.status_code, 401)

        res_chat = self.client.post("/api/v1/ai/chat", json={"message": "Hello"})
        self.assertEqual(res_chat.status_code, 401)

        token, user_id = self._register_and_login("inactive_ai@example.com")
        db = self.TestingSessionLocal()
        user = db.query(User).filter(User.id == user_id).first()
        user.is_active = False
        db.commit()
        db.close()

        res_inactive = self.client.get(
            "/api/v1/ai/providers",
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(res_inactive.status_code, 400)

    def test_providers_endpoint_returns_non_secret_flags_only_even_with_keys_set(self):
        os.environ["AI_ENABLED"] = "false"
        os.environ["GROQ_API_KEY"] = "gsk_super_secret_should_never_leak"
        os.environ["OPENROUTER_API_KEY"] = "sk-or-v1-super-secret-never-leak"
        os.environ["GEMINI_API_KEY"] = "AIzaSySuperSecretNeverLeak"
        settings.reload_config(dotenv_path=None)

        token, _ = self._register_and_login("providers_view@example.com")
        res = self.client.get(
            "/api/v1/ai/providers",
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(res.status_code, 200)
        raw_text = res.text
        self.assertNotIn("gsk_super_secret", raw_text)
        self.assertNotIn("sk-or-v1-super-secret", raw_text)
        self.assertNotIn("AIzaSySuperSecretNeverLeak", raw_text)

        data = res.json()
        self.assertFalse(data["ai_enabled"])
        self.assertEqual(len(data["providers"]), 3)
        for p in data["providers"]:
            self.assertNotEqual(p["provider_id"], "mock")
            self.assertTrue(p["is_configured"])
            self.assertEqual(p["is_implemented"], p["provider_id"] == "groq")
            self.assertFalse(p["is_available"])

    def test_chat_endpoint_rejects_client_user_id_or_privacy_override_and_blocks_disabled(self):
        os.environ["AI_ENABLED"] = "false"
        os.environ["GROQ_API_KEY"] = "gsk_test_key_ignored_when_disabled"
        settings.reload_config(dotenv_path=None)

        token, _ = self._register_and_login("ai_disabled@example.com")
        headers = {"Authorization": f"Bearer {token}"}

        # Attempting to smuggle user_id or privacy_level must be rejected by schema (422)
        tamper_res = self.client.post(
            "/api/v1/ai/chat",
            json={"message": "Hello", "user_id": 9999, "privacy_level": 1},
            headers=headers,
        )
        self.assertEqual(tamper_res.status_code, 422)

        # Disabled AI returns 503 cleanly with no external call
        disabled_res = self.client.post(
            "/api/v1/ai/chat",
            json={"message": "Hello"},
            headers=headers,
        )
        self.assertEqual(disabled_res.status_code, 503)
        self.assertEqual(disabled_res.json()["error_code"], "ai_disabled")

    def test_chat_endpoint_returns_unavailable_for_unimplemented_providers_with_zero_network_calls(self):
        os.environ["AI_ENABLED"] = "true"
        os.environ["GROQ_API_KEY"] = "gsk_dummy_stage1_key"
        os.environ["GEMINI_API_KEY"] = "AIzaDummyStage2TestKey"
        os.environ["GEMINI_API_TIER"] = "paid"
        settings.reload_config(dotenv_path=None)

        token, _ = self._register_and_login("stage1_stub@example.com")
        headers = {"Authorization": f"Bearer {token}"}
        self.client.put(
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

        # Assert no outbound async HTTP transport calls ever fire for unimplemented Stage 3+ providers
        with patch("httpx.AsyncClient.request", side_effect=AssertionError("Network prohibited")), patch(
            "httpx.AsyncClient.post", side_effect=AssertionError("Network prohibited")
        ):
            # Unimplemented secondary/third provider returns 503 provider_not_implemented
            res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "What is deep work?", "provider": "gemini"},
                headers=headers,
            )
            self.assertEqual(res.status_code, 503)
            self.assertEqual(res.json()["error_code"], "provider_not_implemented")

            # Production endpoint must also reject 'mock'
            mock_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Hello", "provider": "mock"},
                headers=headers,
            )
            self.assertEqual(mock_res.status_code, 400)
            self.assertEqual(mock_res.json()["error_code"], "invalid_provider")

            # Level 2 & Level 3 are blocked fail-closed (403) at the API boundary
            p2_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Check my tasks", "context_scopes": ["tasks"]},
                headers=headers,
            )
            self.assertEqual(p2_res.status_code, 403)
            self.assertEqual(p2_res.json()["error_code"], "privacy_policy_blocked")

            p3_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Check my spending", "context_scopes": ["finance"]},
                headers=headers,
            )
            self.assertEqual(p3_res.status_code, 403)
            self.assertEqual(p3_res.json()["error_code"], "privacy_policy_blocked")

    def test_mock_provider_in_isolated_test_orchestrator_user_isolation_and_safe_logging(self):
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        settings.reload_config(dotenv_path=None)

        mock_provider = MockProvider(scripted_outcomes=["Calm reply for authenticated session."])
        test_registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": mock_provider},
        )
        test_orchestrator = AIOrchestrator(app_settings=settings, registry=test_registry)
        app.dependency_overrides[get_ai_orchestrator] = lambda: test_orchestrator

        token_a, id_a = self._register_and_login("user_a_ai@example.com", "User A")
        token_b, id_b = self._register_and_login("user_b_ai@example.com", "User B")
        self.assertNotEqual(id_a, id_b)

        with self.assertLogs("lifeos.ai.orchestrator", level="INFO") as logs:
            res_a = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "PrivatePromptMarkerAlpha plan morning"},
                headers={"Authorization": f"Bearer {token_a}"},
            )
            res_b = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "PrivatePromptMarkerBeta explain focus"},
                headers={"Authorization": f"Bearer {token_b}"},
            )

        self.assertEqual(res_a.status_code, 200)
        self.assertEqual(res_b.status_code, 200)
        self.assertEqual(res_a.json()["user_id"], id_a)
        self.assertEqual(res_b.json()["user_id"], id_b)
        self.assertTrue(res_a.json()["is_mock"])
        self.assertEqual(mock_provider.recorded_requests[0].user_id, id_a)
        self.assertEqual(mock_provider.recorded_requests[1].user_id, id_b)

        # Verify logs NEVER recorded raw prompts or secrets
        joined_logs = "\n".join(logs.output)
        self.assertNotIn("PrivatePromptMarkerAlpha", joined_logs)
        self.assertNotIn("PrivatePromptMarkerBeta", joined_logs)
        self.assertIn(f"'user_id': {id_a}", joined_logs)
        self.assertIn(f"'user_id': {id_b}", joined_logs)

    def test_normalized_error_mappings_timeouts_retries_and_sanitization(self):
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        settings.reload_config(dotenv_path=None)

        token, _ = self._register_and_login("ai_errors@example.com")
        headers = {"Authorization": f"Bearer {token}"}

        # Verify exponential backoff calculation
        retry_policy = RetryPolicy(initial_backoff_seconds=0.5, max_backoff_seconds=2.0)
        self.assertEqual(compute_retry_delay(0, retry_policy), 0.5)
        self.assertEqual(compute_retry_delay(1, retry_policy), 1.0)
        self.assertEqual(compute_retry_delay(2, retry_policy), 2.0)
        self.assertEqual(compute_retry_delay(5, retry_policy), 2.0)

        # Verify normalized secret scrubbing in errors
        scrubbed = sanitize_error_message(
            "Auth failed with Bearer abcdef12345 and gsk_secretkey123 and ?key=AIzaFakeSecret"
        )
        self.assertNotIn("abcdef12345", scrubbed)
        self.assertNotIn("gsk_secretkey123", scrubbed)
        self.assertNotIn("AIzaFakeSecret", scrubbed)

        error_cases = [
            (ProviderAuthError("Invalid key gsk_should_redact", provider="groq"), 502, "provider_auth_error"),
            (RateLimitError("Rate limited", provider="groq", retry_after_seconds=12), 429, "rate_limit_exceeded"),
            (ProviderTimeoutError("Timed out", provider="groq"), 504, "provider_timeout"),
            (ProviderUnavailableError("Upstream down", provider="groq"), 503, "provider_unavailable"),
        ]

        for exc, expected_status, expected_code in error_cases:
            mock_provider = MockProvider(scripted_outcomes=[exc])
            test_registry = ProviderRegistry(
                settings,
                allow_mock_for_testing=True,
                extra_test_providers={"mock": mock_provider},
            )
            test_orchestrator = AIOrchestrator(app_settings=settings, registry=test_registry)
            app.dependency_overrides[get_ai_orchestrator] = lambda o=test_orchestrator: o

            res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Ping"},
                headers=headers,
            )
            self.assertEqual(res.status_code, expected_status)
            body = res.json()
            self.assertEqual(body["error_code"], expected_code)
            self.assertNotIn("gsk_should_redact", body["detail"])
            if expected_status == 429:
                self.assertEqual(res.headers.get("Retry-After"), "12")

    # ------------------------------------------------------------------
    # 5. Stage 1 Security Remediation Regression Tests
    # ------------------------------------------------------------------
    def test_ordinary_financial_and_personal_chat_text_cannot_bypass_as_level1(self):
        os.environ["AI_ENABLED"] = "true"
        os.environ["GROQ_API_KEY"] = "gsk_dummy_stage1_key"
        settings.reload_config(dotenv_path=None)

        token, _ = self._register_and_login("freetext_bypass@example.com")
        headers = {"Authorization": f"Bearer {token}"}
        engine = PrivacyEngine()

        # General abstract educational prompts still classify safely as Level 1
        general_prompts = [
            "What is the 50/30/20 budgeting rule?",
            "Explain how compound interest works.",
            "How do I build a calmer morning routine?",
        ]
        for text in general_prompts:
            assessment = assess_free_text(text)
            self.assertEqual(assessment.level, PrivacyLevel.GENERAL, msg=text)
            self.assertEqual(assessment.certainty, ClassificationCertainty.CONFIRMED, msg=text)

        # Financial & credential disclosures without card/IBAN patterns must NOT be Level 1
        sensitive_financial_prompts = [
            "My checking account #482910 has $18,450 and rent is $2,400 due tomorrow.",
            "I earn $95,000 salary and received a $4,200 paycheck this month.",
            "Analyze my transactions: 2026-11-01 Payroll +4200.00; 2026-11-02 Landlord -2400.00",
            "My credit score is 720 and I paid 640 at Costco yesterday.",
            "Debug secret token aB9xK2mP7qR4tV8wZ1yC6nL3sD5f",
            "Inspect JWT eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NSJ9.dummysig12345",
        ]
        for prompt in sensitive_financial_prompts:
            assessment = assess_free_text(prompt)
            self.assertEqual(assessment.level, PrivacyLevel.SENSITIVE, msg=prompt)
            res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": prompt, "context_scopes": []},
                headers=headers,
            )
            self.assertEqual(res.status_code, 403, msg=prompt)
            self.assertEqual(res.json()["error_code"], "privacy_policy_blocked")

        # Personal PII & private disclosures without scopes must NOT pass as Level 1 when personal context is disabled
        self.client.put(
            "/api/v1/ai/permissions",
            json={
                "allow_tasks_context": False,
                "allow_calendar_context": False,
                "allow_personal_context": False,
                "allow_private_notes": False,
                "allow_finance_context": False,
            },
            headers=headers,
        )
        personal_prompts = [
            "Email alice.smith@company.com or call +1-555-234-5678 about Friday.",
            "I live at 42 Maple Street, Apt 4B and work at Acme Corp.",
            "My therapy appointment is tomorrow at 3pm and my doctor updated my prescription.",
        ]
        for prompt in personal_prompts:
            assessment = assess_free_text(prompt)
            self.assertGreaterEqual(assessment.level, PrivacyLevel.PERSONAL, msg=prompt)
            res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": prompt},
                headers=headers,
            )
            self.assertEqual(res.status_code, 403, msg=prompt)
            self.assertEqual(res.json()["error_code"], "privacy_policy_blocked")

        # Email and phone numbers are also scrubbed when sanitized
        scrubbed_pii = assess_free_text("Reach me at alice@example.com or (555) 234-5678")
        self.assertNotIn("alice@example.com", scrubbed_pii.sanitized_text)
        self.assertNotIn("234-5678", scrubbed_pii.sanitized_text)
        self.assertEqual(engine.analyze_inputs(messages=[AIMessage(role="user", content="My salary is 85000")])[0], PrivacyLevel.SENSITIVE)

    def test_uncertain_classifications_are_distinguished_and_fail_safely(self):
        registry = ProviderRegistry(settings)
        engine = PrivacyEngine()
        groq_provider = registry.get_provider("groq")

        uncertain_prompts = [
            "Transfer 850 to savings before Friday",
            "Total due 1,240.50 on invoice 7781",
            "Account 77812 pending check",
            "How should I manage my debt?",
            "Personal details: ref 99123 status review",
        ]
        for prompt in uncertain_prompts:
            assessment = assess_free_text(prompt)
            self.assertEqual(assessment.certainty, ClassificationCertainty.UNCERTAIN, msg=prompt)
            self.assertGreaterEqual(assessment.level, PrivacyLevel.PERSONAL, msg=prompt)

            # Fails closed under default permissions (and financial ambiguity fails even with allow_personal_context=True)
            with self.assertRaises(PrivacyPolicyBlockedError, msg=prompt):
                engine.evaluate_request(
                    provider=groq_provider,
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(),
                    messages=[AIMessage(role="user", content=prompt)],
                )

        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=groq_provider,
                app_settings=settings,
                permissions=UserPrivacyPermissions(allow_personal_context=True),
                messages=[AIMessage(role="user", content="Total due 1,240.50 on invoice 7781")],
            )

    def test_ephemeral_mode_enforces_non_persistence_no_context_and_strict_provider_eligibility(self):
        os.environ["AI_ENABLED"] = "true"
        os.environ["GROQ_ZDR_ENABLED"] = "false"
        os.environ["OPENROUTER_ENFORCE_ZDR"] = "true"
        os.environ["GEMINI_API_TIER"] = "paid"
        settings.reload_config(dotenv_path=None)

        engine = PrivacyEngine()
        registry = ProviderRegistry(settings)

        # No personal/financial context or scopes permitted in ephemeral mode even if consent flags are True
        zdr_mock = MockProvider(configured_zdr_flag=True)
        for bad_kwargs in (
            {"requested_scopes": ["tasks"], "messages": [AIMessage(role="user", content="Plan day")]},
            {
                "context_items": [ContextItem(source=ContextSource.TASKS, summary_text="1 open task")],
                "messages": [AIMessage(role="user", content="Hello")],
            },
            {"messages": [AIMessage(role="user", content="My checking balance is $500")]},
            {"messages": [AIMessage(role="user", content="How should I manage my debt?")]},
        ):
            with self.assertRaises(PrivacyPolicyBlockedError):
                engine.evaluate_request(
                    provider=zdr_mock,
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(
                        allow_personal_context=True,
                        allow_finance_context=True,
                        ephemeral_mode=True,
                    ),
                    **bad_kwargs,
                )

        # Ineligible providers fail closed in ephemeral mode even for Level 1 general prompts
        for provider_id in ("groq", "openrouter", "gemini"):
            with self.assertRaises(PrivacyPolicyBlockedError, msg=provider_id):
                engine.evaluate_request(
                    provider=registry.get_provider(provider_id),
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(ephemeral_mode=True),
                    messages=[AIMessage(role="user", content="What is deep work?")],
                )

        # Gemini free and non-ZDR MockProvider also fail closed
        non_zdr_mock = MockProvider(configured_zdr_flag=False)
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=non_zdr_mock,
                app_settings=settings,
                permissions=UserPrivacyPermissions(ephemeral_mode=True),
                messages=[AIMessage(role="user", content="What is deep work?")],
            )

        # Groq WITH GROQ_ZDR_ENABLED=true meets LifeOS-configurable non-training + ZDR conditions for Level 1 only
        os.environ["GROQ_ZDR_ENABLED"] = "true"
        settings.reload_config(dotenv_path=None)
        groq_ephem = engine.evaluate_request(
            provider=registry.get_provider("groq"),
            app_settings=settings,
            permissions=UserPrivacyPermissions(ephemeral_mode=True),
            messages=[AIMessage(role="user", content="What is deep work?")],
        )
        self.assertTrue(groq_ephem.ephemeral_mode)
        self.assertFalse(groq_ephem.persist_conversation)

        # Orchestrator + API endpoint preserve ephemeral_mode=True & persist_conversation=False end-to-end
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        settings.reload_config(dotenv_path=None)
        zdr_mock_orch = MockProvider(
            scripted_outcomes=["Calm general explanation."],
            configured_zdr_flag=True,
        )
        test_registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": zdr_mock_orch},
        )
        test_orchestrator = AIOrchestrator(app_settings=settings, registry=test_registry)
        app.dependency_overrides[get_ai_orchestrator] = lambda: test_orchestrator
        app.dependency_overrides[get_user_privacy_permissions] = lambda: UserPrivacyPermissions(
            ephemeral_mode=True
        )

        token, _ = self._register_and_login("ephemeral_user@example.com")
        res = self.client.post(
            "/api/v1/ai/chat",
            json={"message": "What is deep work?"},
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["ephemeral_mode"])
        self.assertFalse(body["persisted"])
        self.assertTrue(zdr_mock_orch.recorded_requests[0].ephemeral_mode)
        self.assertFalse(zdr_mock_orch.recorded_requests[0].persist_conversation)

    def test_all_sensitive_finance_categories_and_private_notes_require_minimization_and_verified_zdr(self):
        os.environ["GROQ_ZDR_ENABLED"] = "true"
        os.environ["OPENROUTER_ENFORCE_ZDR"] = "true"
        os.environ["GEMINI_API_TIER"] = "paid"
        settings.reload_config(dotenv_path=None)

        engine = PrivacyEngine()
        registry = ProviderRegistry(settings)
        verified_mock = MockProvider(
            allow_personal=True,
            allow_minimized_finance=True,
            configured_zdr_flag=True,
            provider_account_zdr_verified=True,
        )

        # Every Level 3 category rejects unminimized payloads, nested raw metadata, or raw content smuggling
        for src in (
            ContextSource.FINANCE_TRANSACTIONS,
            ContextSource.FINANCE_BILLS,
            ContextSource.FINANCE_SUBSCRIPTIONS,
            ContextSource.FINANCE_BUDGETS,
            ContextSource.PRIVATE_NOTES,
        ):
            with self.assertRaises(PrivacyPolicyBlockedError, msg=f"unminimized {src}"):
                engine.evaluate_request(
                    provider=verified_mock,
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(
                        allow_finance_context=True,
                        allow_private_notes=True,
                    ),
                    messages=[AIMessage(role="user", content="Summarize trends")],
                    context_items=[ContextItem(source=src, summary_text="Summary aggregate only")],
                )

            with self.assertRaises(PrivacyPolicyBlockedError, msg=f"nested raw meta {src}"):
                engine.evaluate_request(
                    provider=verified_mock,
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(
                        allow_finance_context=True,
                        allow_private_notes=True,
                    ),
                    messages=[AIMessage(role="user", content="Summarize trends")],
                    context_items=[
                        ContextItem(
                            source=src,
                            summary_text="Summary aggregate only",
                            metadata={
                                "is_minimized_aggregate": True,
                                "nested": {"amount_cents": 2500},
                            },
                        )
                    ],
                )

            with self.assertRaises(PrivacyPolicyBlockedError, msg=f"smuggled ledger {src}"):
                engine.evaluate_request(
                    provider=verified_mock,
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(
                        allow_finance_context=True,
                        allow_private_notes=True,
                    ),
                    messages=[AIMessage(role="user", content="Summarize trends")],
                    context_items=[
                        ContextItem(
                            source=src,
                            summary_text="2026-11-01 Payroll +4200.00; 2026-11-02 Landlord -2400.00",
                            metadata={"is_minimized_aggregate": True},
                        )
                    ],
                )

        # PRIVATE_NOTES requires allow_private_notes=True separately from allow_finance_context=True
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=verified_mock,
                app_settings=settings,
                permissions=UserPrivacyPermissions(
                    allow_finance_context=True,
                    allow_private_notes=False,
                ),
                messages=[AIMessage(role="user", content="Review summary")],
                context_items=[
                    ContextItem(
                        source=ContextSource.PRIVATE_NOTES,
                        summary_text="High-level theme count: 2 reflection themes.",
                        metadata={"is_minimized_aggregate": True},
                    )
                ],
            )

        # Unverified ZDR/tier flags NEVER unlock Level 3 on Groq, OpenRouter, or Gemini (paid or free)
        for pid in ("groq", "openrouter", "gemini"):
            provider = registry.get_provider(pid)
            profile = provider.build_privacy_profile(settings)
            self.assertFalse(profile.provider_account_zdr_verified, msg=pid)
            self.assertFalse(profile.allows_minimized_finance_context, msg=pid)
            self.assertLessEqual(profile.max_allowed_privacy_level, PrivacyLevel.PERSONAL, msg=pid)
            if pid == "openrouter":
                self.assertFalse(profile.routing_enforces_zdr)
                self.assertFalse(profile.allows_personal_context)

            with self.assertRaises(PrivacyPolicyBlockedError, msg=f"Level 3 allowed on {pid}"):
                engine.evaluate_request(
                    provider=provider,
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(
                        allow_finance_context=True,
                        allow_private_notes=True,
                    ),
                    messages=[AIMessage(role="user", content="Review minimized finance aggregate")],
                    context_items=[
                        ContextItem(
                            source=ContextSource.FINANCE_BUDGETS,
                            summary_text="Budget adherence index: 75 percent across 3 buckets.",
                            metadata={"is_minimized_aggregate": True},
                        )
                    ],
                )

    def test_provider_switching_cannot_weaken_privacy_and_mock_blocked_in_production(self):
        # Switching from non-training Groq default to training/unverified Gemini-free or OpenRouter must fail closed
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "groq"
        os.environ["GROQ_API_KEY"] = "gsk_dummy"
        os.environ["OPENROUTER_API_KEY"] = "sk-or-v1-dummy"
        os.environ["GEMINI_API_KEY"] = "AIzaSyDummyKey123456"
        os.environ["GEMINI_API_TIER"] = "free"
        settings.reload_config(dotenv_path=None)

        orchestrator = AIOrchestrator(app_settings=settings)
        for weaker_provider in ("gemini", "openrouter"):
            with self.assertRaises(PrivacyPolicyBlockedError, msg=weaker_provider):
                asyncio.run(
                    orchestrator.complete_chat(
                        user_id=1,
                        messages=[AIMessage(role="user", content="What is deep work?")],
                        requested_provider=weaker_provider,
                    )
                )

        # Switching from Groq (ZDR=true) to Gemini (paid, no ZDR flag) also drops ZDR protection -> blocked
        os.environ["GROQ_ZDR_ENABLED"] = "true"
        os.environ["GEMINI_API_TIER"] = "paid"
        settings.reload_config(dotenv_path=None)
        orchestrator_zdr = AIOrchestrator(app_settings=settings)
        with self.assertRaises(PrivacyPolicyBlockedError):
            asyncio.run(
                orchestrator_zdr.complete_chat(
                    user_id=1,
                    messages=[AIMessage(role="user", content="What is deep work?")],
                    requested_provider="gemini",
                )
            )

        # Production registry forbids MockProvider even if AI_DEFAULT_PROVIDER=mock or register_test_provider is called
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        settings.reload_config(dotenv_path=None)
        prod_registry = ProviderRegistry(settings)
        with self.assertRaises(InvalidProviderError):
            prod_registry.register_test_provider(MockProvider())
        with self.assertRaises(InvalidProviderError):
            prod_registry.resolve_selection()

        # Production environment rejects allow_mock_for_testing=True explicitly
        os.environ["ENVIRONMENT"] = "production"
        os.environ["SECRET_KEY"] = "production-strong-secret-key-at-least-32-chars-ok"
        settings.reload_config(dotenv_path=None)
        with self.assertRaises(InvalidProviderError):
            ProviderRegistry(settings, allow_mock_for_testing=True)

    def test_unexpected_provider_exceptions_validation_leakage_sanitization_and_chat_auth_hardening(self):
        # 1. Expanded sanitization of JWTs, auth headers, and query secrets
        sample_jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI5OSJ9.signaturepart999"
        raw_err = (
            f"Upstream failed header Authorization: Bearer secret_hdr_tok "
            f"x-api-key=hf_supersecret99 token={sample_jwt} "
            f"https://api.example.com/v1?api_key=gsk_querykey123&token=tok_abc_999"
        )
        scrubbed = sanitize_error_message(raw_err)
        for forbidden in ("secret_hdr_tok", "hf_supersecret99", "signaturepart999", "gsk_querykey123", "tok_abc_999"):
            self.assertNotIn(forbidden, scrubbed)

        # 2. Unexpected non-AIError exception from provider must be normalized and never expose secrets/prompts
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        settings.reload_config(dotenv_path=None)

        def broken_provider(_req: object):
            raise RuntimeError(
                f"HTTP crash gsk_raw_provider_secret Authorization=Bearer leaked_tok {sample_jwt} prompt=SecretMarker"
            )

        broken_mock = MockProvider(scripted_outcomes=[broken_provider])
        test_registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": broken_mock},
        )
        test_orchestrator = AIOrchestrator(app_settings=settings, registry=test_registry)
        app.dependency_overrides[get_ai_orchestrator] = lambda: test_orchestrator

        token, user_id = self._register_and_login("hardened_user@example.com")
        with self.assertLogs("lifeos.ai.orchestrator", level="WARNING") as logs:
            err_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "What is deep work?"},
                headers={"Authorization": f"Bearer {token}"},
            )
        self.assertEqual(err_res.status_code, 503)
        body = err_res.json()
        self.assertEqual(body["error_code"], "provider_unavailable")
        for leaked in ("gsk_raw_provider_secret", "leaked_tok", "SecretMarker", sample_jwt, token):
            self.assertNotIn(leaked, err_res.text)
            self.assertNotIn(leaked, "\n".join(logs.output))
        self.assertIn("'error_type': 'RuntimeError'", "\n".join(logs.output))

        # 3. Validation (422) responses must never echo sensitive prompt or extra field input values
        secret_probe = "My checking balance is $18,450 and gsk_validation_leak_test"
        val_res = self.client.post(
            "/api/v1/ai/chat",
            json={
                "message": secret_probe,
                "user_id": 9999,
                "allow_finance_context": True,
            },
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(val_res.status_code, 422)
        self.assertEqual(val_res.json()["error_code"], "invalid_ai_request")
        self.assertNotIn("18,450", val_res.text)
        self.assertNotIn("gsk_validation_leak_test", val_res.text)
        self.assertNotIn("9999", val_res.text)
        for err_item in val_res.json()["detail"]:
            self.assertNotIn("input", err_item)

        # Oversized message also fails validation without echoing payload
        long_secret = "gsk_oversized_secret_" + ("A" * 4050)
        long_res = self.client.post(
            "/api/v1/ai/chat",
            json={"message": long_secret},
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(long_res.status_code, 422)
        self.assertNotIn("gsk_oversized_secret", long_res.text)

        # 4. Authentication bypass rejections on POST /api/v1/ai/chat
        expired_token = create_access_token(user_id, expires_delta=timedelta(seconds=-30))
        refresh_token = create_refresh_token(user_id)
        forged_token = jwt.encode(
            {"sub": str(user_id), "type": "access"},
            "wrong-signing-key-32-chars-minimum!!",
            algorithm="HS256",
        )
        for bad_header in (
            {"Authorization": f"Bearer {expired_token}"},
            {"Authorization": f"Bearer {refresh_token}"},
            {"Authorization": f"Bearer {forged_token}"},
            {"Authorization": "Basic dXNlcjpwYXNz"},
        ):
            auth_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "What is deep work?"},
                headers=bad_header,
            )
            self.assertEqual(auth_res.status_code, 401)

        # Inactive user attempting POST /api/v1/ai/chat is rejected (400)
        db = self.TestingSessionLocal()
        user = db.query(User).filter(User.id == user_id).first()
        user.is_active = False
        db.commit()
        db.close()
        inactive_res = self.client.post(
            "/api/v1/ai/chat",
            json={"message": "What is deep work?"},
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(inactive_res.status_code, 400)

    def test_scheduling_due_date_prompts_do_not_trigger_financial_level_3_while_financial_due_phrases_do(self):
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "groq"
        os.environ["GROQ_API_KEY"] = "gsk_dummy_due_date_key"
        os.environ["GROQ_ZDR_ENABLED"] = "false"
        settings.reload_config(dotenv_path=None)

        engine = PrivacyEngine()
        groq_provider = GroqProvider(settings)
        least_privilege_write_permissions = UserPrivacyPermissions(
            allow_tasks_context=False,
            allow_tasks_write=True,
        )
        task_permissions = UserPrivacyPermissions(
            allow_tasks_context=True,
            allow_tasks_write=True,
        )
        all_non_zdr_permissions = UserPrivacyPermissions(
            allow_tasks_context=True,
            allow_tasks_write=True,
            allow_finance_context=True,
        )
        financial_sources = {
            ContextSource.FINANCE_TRANSACTIONS,
            ContextSource.FINANCE_BILLS,
            ContextSource.FINANCE_SUBSCRIPTIONS,
            ContextSource.FINANCE_BUDGETS,
        }

        # Direct regex boundary & separator verification for _TRANSACTION_FINANCIAL_PHRASE_PATTERN
        must_match_phrases = [
            "amount due",
            "Amount  due",
            "Amount\ndue",
            "Amount\tdue",
            "amount-due",
            "total due",
            "total-due",
            "minimum due",
            "minimum-due",
            "past due",
            "past-due",
            "balance due",
            "balance-due",
            "payment due",
            "payment-due",
        ]
        for phrase in must_match_phrases:
            self.assertIsNotNone(
                _TRANSACTION_FINANCIAL_PHRASE_PATTERN.search(phrase),
                msg=f"Expected financial phrase pattern match for {phrase!r}",
            )

        must_not_match_phrases = [
            "past duet",
            "past duel",
            "total duet",
            "paramount due",
            "payment duets",
        ]
        for phrase in must_not_match_phrases:
            self.assertIsNone(
                _TRANSACTION_FINANCIAL_PHRASE_PATTERN.search(phrase),
                msg=f"Unexpected false financial phrase match for {phrase!r}",
            )

        general_scheduling_and_boundary_prompts = [
            (
                "Create a task titled 'LifeOS Copilot Test' with the description "
                "'Testing AI task creation and frontend integration.' "
                "Set its priority to High and its due date to November 17, 2026."
            ),
            "Create a task due tomorrow.",
            "What tasks are due today?",
            "I have a task due next Friday.",
            "Create a task due next Friday at 5pm.",
            "Set the deadline for November 17, 2026.",
            "Create a task with a due date of November 17, 2026.",
            "Create a task to practice my past duet for Lesson 12.",
            "Read chapter 3 about the past duel in 1804.",
            "Total duet practice is 2 hours.",
            "The paramount due date is November 17, 2026.",
        ]
        for prompt in general_scheduling_and_boundary_prompts:
            assessment = assess_free_text(prompt)
            self.assertEqual(assessment.level, PrivacyLevel.GENERAL, msg=prompt)
            self.assertEqual(assessment.certainty, ClassificationCertainty.CONFIRMED, msg=prompt)
            self.assertEqual(assessment.detection_signals, [], msg=prompt)

            eval_res = engine.evaluate_request(
                provider=groq_provider,
                app_settings=settings,
                permissions=least_privilege_write_permissions,
                requested_scopes=["general"],
                messages=[AIMessage(role="user", content=prompt)],
            )
            self.assertEqual(eval_res.effective_privacy_level, PrivacyLevel.GENERAL, msg=prompt)
            self.assertEqual(eval_res.classification_certainty, ClassificationCertainty.CONFIRMED, msg=prompt)
            self.assertEqual(eval_res.detection_signals, [], msg=prompt)
            self.assertFalse(set(eval_res.sources_evaluated) & financial_sources, msg=prompt)

        personal_task_read_prompts = [
            "Show my tasks due on November 17, 2026.",
        ]
        for prompt in personal_task_read_prompts:
            assessment = assess_free_text(prompt)
            self.assertEqual(assessment.level, PrivacyLevel.PERSONAL, msg=prompt)
            self.assertEqual(assessment.certainty, ClassificationCertainty.CONFIRMED, msg=prompt)
            self.assertEqual(assessment.detection_signals, ["personal_tasks_reference"], msg=prompt)

            eval_res = engine.evaluate_request(
                provider=groq_provider,
                app_settings=settings,
                permissions=task_permissions,
                requested_scopes=["general", "tasks"],
                messages=[AIMessage(role="user", content=prompt)],
            )
            self.assertEqual(eval_res.effective_privacy_level, PrivacyLevel.PERSONAL, msg=prompt)
            self.assertEqual(eval_res.classification_certainty, ClassificationCertainty.CONFIRMED, msg=prompt)
            self.assertIn("personal_tasks_reference", eval_res.detection_signals, msg=prompt)
            self.assertFalse(set(eval_res.sources_evaluated) & financial_sources, msg=prompt)

        financial_and_mixed_cases = [
            (
                "Total due 1,240.50 on invoice 7781.",
                ClassificationCertainty.UNCERTAIN,
                ["account_or_reference_identifier", "financial_disclosure_signals"],
            ),
            (
                "Amount due is 500.",
                ClassificationCertainty.UNCERTAIN,
                ["financial_disclosure_signals"],
            ),
            (
                "Amount  due is 500.",
                ClassificationCertainty.UNCERTAIN,
                ["financial_disclosure_signals"],
            ),
            (
                "Amount\ndue is 500.",
                ClassificationCertainty.UNCERTAIN,
                ["financial_disclosure_signals"],
            ),
            (
                "Amount\tdue is 500.",
                ClassificationCertainty.UNCERTAIN,
                ["financial_disclosure_signals"],
            ),
            (
                "Amount-due is 500.",
                ClassificationCertainty.UNCERTAIN,
                ["financial_disclosure_signals"],
            ),
            (
                "Total-due is 500.",
                ClassificationCertainty.UNCERTAIN,
                ["financial_disclosure_signals"],
            ),
            (
                "Minimum due is 50.",
                ClassificationCertainty.UNCERTAIN,
                ["financial_disclosure_signals"],
            ),
            (
                "Minimum-due is 50.",
                ClassificationCertainty.UNCERTAIN,
                ["financial_disclosure_signals"],
            ),
            (
                "Past due notice for 500.",
                ClassificationCertainty.UNCERTAIN,
                ["financial_disclosure_signals"],
            ),
            (
                "Past-due notice for 500.",
                ClassificationCertainty.UNCERTAIN,
                ["financial_disclosure_signals"],
            ),
            (
                "Balance due Friday.",
                ClassificationCertainty.UNCERTAIN,
                ["uncertain_financial_context"],
            ),
            (
                "Payment due on the 15th.",
                ClassificationCertainty.UNCERTAIN,
                ["uncertain_financial_context"],
            ),
            (
                "My rent is $2,400 due tomorrow.",
                ClassificationCertainty.CONFIRMED,
                ["financial_disclosure_signals"],
            ),
            (
                "My checking account #482910 has $18,450 and rent is $2,400 due tomorrow.",
                ClassificationCertainty.CONFIRMED,
                ["account_or_reference_identifier", "financial_disclosure_signals"],
            ),
            (
                "Create a task reminding me to pay my rent of $2,400 tomorrow.",
                ClassificationCertainty.CONFIRMED,
                ["financial_disclosure_signals"],
            ),
            (
                "My electricity bill is due Friday; create a reminder.",
                ClassificationCertainty.UNCERTAIN,
                ["financial_disclosure_signals"],
            ),
            (
                "My invoice balance is 500, and I need a task to pay it tomorrow.",
                ClassificationCertainty.CONFIRMED,
                ["financial_disclosure_signals"],
            ),
        ]
        for prompt, expected_certainty, expected_signals in financial_and_mixed_cases:
            assessment = assess_free_text(prompt)
            self.assertEqual(assessment.level, PrivacyLevel.SENSITIVE, msg=prompt)
            self.assertEqual(assessment.certainty, expected_certainty, msg=prompt)
            self.assertEqual(assessment.detection_signals, expected_signals, msg=prompt)
            with self.assertRaises(PrivacyPolicyBlockedError, msg=prompt):
                engine.evaluate_request(
                    provider=groq_provider,
                    app_settings=settings,
                    permissions=all_non_zdr_permissions,
                    requested_scopes=["general", "tasks"],
                    messages=[AIMessage(role="user", content=prompt)],
                )

    def test_productivity_capability_inquiries_allowed_only_without_pii_or_lookup(self):
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "groq"
        os.environ["GROQ_API_KEY"] = "gsk_dummy_capability_key"
        settings.reload_config(dotenv_path=None)

        engine = PrivacyEngine()
        registry = ProviderRegistry(settings)
        groq_provider = registry.get_provider("groq")

        allowed_capability_prompts = [
            "Can you access my calendar and automatically reschedule my appointments?",
            "Can you create, edit, or complete my tasks?",
            "Can you help me organize my schedule?",
            "Are you able to manage my meetings?",
            "Can you help me organize my to-do list?",
            "Can you update my todo items?",
        ]
        for prompt in allowed_capability_prompts:
            assessment = assess_free_text(prompt)
            self.assertEqual(assessment.level, PrivacyLevel.GENERAL, msg=prompt)
            self.assertEqual(assessment.certainty, ClassificationCertainty.CONFIRMED, msg=prompt)
            self.assertEqual(assessment.detection_signals, [], msg=prompt)

            eval_res = engine.evaluate_request(
                provider=groq_provider,
                app_settings=settings,
                permissions=UserPrivacyPermissions(),
                requested_scopes=["general"],
                messages=[AIMessage(role="user", content=prompt)],
            )
            self.assertEqual(eval_res.effective_privacy_level, PrivacyLevel.GENERAL, msg=prompt)

        blocked_prompts = [
            "What's on my calendar?",
            "Check my tasks for tomorrow.",
            "My appointment is at 3pm.",
            "My doctor appointment is on my calendar.",
            "My calendar has a meeting at 14:00.",
            "My name is John and my appointment is tomorrow.",
            "Can you check my tasks for tomorrow?",
            "Can you reschedule my appointment to 3pm?",
            "Can you access my calendar? My appointment is tomorrow.",
            "Can you manage my calendar with Sarah?",
            "Can you access my calendar and check my bank balance?",
            "Can you track my spending and budgets?",
            "Can you access my finance records or add expenses?",
        ]
        for prompt in blocked_prompts:
            assessment = assess_free_text(prompt)
            self.assertGreaterEqual(assessment.level, PrivacyLevel.PERSONAL, msg=prompt)
            with self.assertRaises(PrivacyPolicyBlockedError, msg=prompt):
                engine.evaluate_request(
                    provider=groq_provider,
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(),
                    requested_scopes=["general"],
                    messages=[AIMessage(role="user", content=prompt)],
                )

        # Verify end-to-end API behavior with mocked orchestrator and untouched permissions
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        settings.reload_config(dotenv_path=None)
        mock_provider = MockProvider(
            scripted_outcomes=[
                "I cannot access or modify your calendar yet, though I can help you plan manually."
            ]
        )
        test_registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": mock_provider},
        )
        test_orchestrator = AIOrchestrator(app_settings=settings, registry=test_registry)
        app.dependency_overrides[get_ai_orchestrator] = lambda: test_orchestrator

        token, _ = self._register_and_login("capability_guard@example.com")
        headers = {"Authorization": f"Bearer {token}"}

        allowed_api_res = self.client.post(
            "/api/v1/ai/chat",
            json={
                "message": "Can you access my calendar and automatically reschedule my appointments?",
                "context_scopes": ["general"],
            },
            headers=headers,
        )
        self.assertEqual(allowed_api_res.status_code, 200)

        # Requesting a non-general context_scope still fails closed when permissions are disabled
        self.client.put(
            "/api/v1/ai/permissions",
            json={
                "allow_tasks_context": False,
                "allow_calendar_context": False,
                "allow_personal_context": False,
                "allow_private_notes": False,
                "allow_finance_context": False,
            },
            headers=headers,
        )
        scoped_api_res = self.client.post(
            "/api/v1/ai/chat",
            json={
                "message": "Can you access my calendar and automatically reschedule my appointments?",
                "context_scopes": ["calendar"],
            },
            headers=headers,
        )
        self.assertEqual(scoped_api_res.status_code, 403)
        self.assertEqual(scoped_api_res.json()["error_code"], "privacy_policy_blocked")

        for prompt in blocked_prompts[:6]:
            blocked_api_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": prompt, "context_scopes": ["general"]},
                headers=headers,
            )
            self.assertEqual(blocked_api_res.status_code, 403, msg=prompt)
            self.assertEqual(blocked_api_res.json()["error_code"], "privacy_policy_blocked", msg=prompt)


if __name__ == "__main__":
    unittest.main()
