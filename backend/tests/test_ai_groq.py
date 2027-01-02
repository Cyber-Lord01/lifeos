import asyncio
import os
import sys
import unittest
from pathlib import Path
from typing import Any, Dict, List
from unittest.mock import AsyncMock, patch

import httpx

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.ai.errors import (
    InvalidAIRequestError,
    ModelNotAllowedError,
    ProviderNotConfiguredError,
)
from app.ai.instructions import LIFEOS_SYSTEM_INSTRUCTION
from app.ai.providers.groq import GROQ_CHAT_COMPLETIONS_URL, GroqProvider
from app.ai.types import (
    AIMessage,
    AIToolDefinition,
    NormalizedAIRequest,
    PrivacyLevel,
)
from app.core.config import settings
from app.core.database import Base, get_db
from main import app


class TestStage2GroqIntegration(unittest.TestCase):
    """
    Stage 2 verification tests for Groq text-only integration using mocked HTTPX transport.
    Makes zero real external network requests.
    """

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

    def _register_and_login(self, email: str) -> tuple[str, int]:
        reg = self.client.post(
            "/api/v1/auth/register",
            json={
                "email": email,
                "full_name": "Stage2 Groq User",
                "password": "StrongPassword123!",
            },
        )
        self.assertEqual(reg.status_code, 201)
        user_id = reg.json()["id"]

        login = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "StrongPassword123!"},
        )
        self.assertEqual(login.status_code, 200)
        return login.json()["access_token"], user_id

    @staticmethod
    def _mock_groq_response(
        status_code: int = 200,
        json_body: Any = None,
        headers: Dict[str, str] | None = None,
        text_body: str | None = None,
    ) -> httpx.Response:
        request = httpx.Request("POST", GROQ_CHAT_COMPLETIONS_URL)
        if json_body is not None:
            return httpx.Response(
                status_code=status_code,
                json=json_body,
                headers=headers,
                request=request,
            )
        return httpx.Response(
            status_code=status_code,
            text=text_body or "",
            headers=headers,
            request=request,
        )

    @staticmethod
    def _enable_groq(max_retries: int = 2) -> None:
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "groq"
        os.environ["GROQ_API_KEY"] = "gsk_stage2_test_secret_token_abc123"
        os.environ["AI_MAX_RETRIES"] = str(max_retries)
        os.environ["AI_REQUEST_TIMEOUT_SECONDS"] = "15"
        settings.reload_config(dotenv_path=None)

    def test_groq_chat_success_endpoint_payload_headers_and_providers_state(self):
        self._enable_groq()
        token, user_id = self._register_and_login("groq_success@example.com")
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

        providers_res = self.client.get("/api/v1/ai/providers", headers=headers)
        self.assertEqual(providers_res.status_code, 200)
        pdata = providers_res.json()
        self.assertTrue(pdata["ai_enabled"])
        self.assertEqual(pdata["default_provider"], "groq")
        self.assertEqual(pdata["default_model"], "openai/gpt-oss-20b")
        self.assertNotIn("gsk_stage2_test_secret_token_abc123", providers_res.text)

        providers_by_id = {p["provider_id"]: p for p in pdata["providers"]}
        self.assertEqual(
            set(providers_by_id.keys()), {"groq", "openrouter", "gemini"}
        )
        self.assertTrue(providers_by_id["groq"]["is_implemented"])
        self.assertTrue(providers_by_id["groq"]["is_configured"])
        self.assertTrue(providers_by_id["groq"]["is_available"])
        self.assertTrue(providers_by_id["groq"]["supports_tool_calling"])
        self.assertFalse(providers_by_id["groq"]["supports_parallel_tool_calling"])
        self.assertTrue(providers_by_id["groq"]["supports_tool_choice"])
        self.assertTrue(
            providers_by_id["groq"]["model_capabilities"]["openai/gpt-oss-20b"][
                "supports_tool_calling"
            ]
        )
        self.assertFalse(
            providers_by_id["groq"]["model_capabilities"]["openai/gpt-oss-120b"][
                "supports_tool_calling"
            ]
        )
        self.assertFalse(providers_by_id["groq"]["supports_streaming"])
        self.assertEqual(
            providers_by_id["groq"]["allowed_models"],
            ["openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"],
        )
        self.assertFalse(providers_by_id["openrouter"]["is_implemented"])
        self.assertFalse(providers_by_id["openrouter"]["is_available"])
        self.assertFalse(providers_by_id["gemini"]["is_implemented"])
        self.assertFalse(providers_by_id["gemini"]["is_available"])

        captured_calls: List[Dict[str, Any]] = []

        async def fake_post(client_self, url, **kwargs):
            captured_calls.append({"url": url, "kwargs": kwargs})
            return self._mock_groq_response(
                status_code=200,
                json_body={
                    "id": "chatcmpl-stage2-1",
                    "object": "chat.completion",
                    "model": "openai/gpt-oss-20b",
                    "choices": [
                        {
                            "index": 0,
                            "message": {
                                "role": "assistant",
                                "content": "Deep work works best in 60-90 minute distraction-free blocks.",
                            },
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {
                        "prompt_tokens": 18,
                        "completion_tokens": 14,
                        "total_tokens": 32,
                    },
                },
            )

        with patch("httpx.AsyncClient.post", new=fake_post):
            chat_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "How should I structure deep work blocks?"},
                headers=headers,
            )

        self.assertEqual(chat_res.status_code, 200)
        body = chat_res.json()
        self.assertEqual(body["user_id"], user_id)
        self.assertEqual(body["provider"], "groq")
        self.assertEqual(body["model"], "openai/gpt-oss-20b")
        self.assertEqual(
            body["reply"],
            "Deep work works best in 60-90 minute distraction-free blocks.",
        )
        self.assertEqual(body["finish_reason"], "stop")
        self.assertEqual(body["privacy_level"], 1)
        self.assertTrue(body["privacy_sanitized"])
        self.assertTrue(body["persisted"])
        self.assertFalse(body["is_mock"])
        self.assertEqual(body["usage"]["prompt_tokens"], 18)
        self.assertEqual(body["usage"]["completion_tokens"], 14)
        self.assertEqual(body["usage"]["total_tokens"], 32)
        self.assertNotIn("gsk_stage2_test_secret_token_abc123", chat_res.text)

        self.assertEqual(len(captured_calls), 1)
        call = captured_calls[0]
        self.assertEqual(call["url"], GROQ_CHAT_COMPLETIONS_URL)
        self.assertEqual(
            call["kwargs"]["headers"],
            {
                "Authorization": "Bearer gsk_stage2_test_secret_token_abc123",
                "Content-Type": "application/json",
            },
        )
        payload = call["kwargs"]["json"]
        self.assertEqual(payload["model"], "openai/gpt-oss-20b")
        self.assertEqual(len(payload["messages"]), 2)
        self.assertEqual(payload["messages"][0]["role"], "system")
        self.assertTrue(payload["messages"][0]["content"].startswith(LIFEOS_SYSTEM_INSTRUCTION))
        self.assertEqual(
            payload["messages"][1],
            {"role": "user", "content": "How should I structure deep work blocks?"},
        )
        self.assertFalse(payload["stream"])
        self.assertNotIn("tools", payload)

    def test_allowlisted_alternate_model_works_and_disallowed_model_rejected(self):
        self._enable_groq()
        token, _ = self._register_and_login("groq_models@example.com")
        headers = {"Authorization": f"Bearer {token}"}

        seen_models: List[str] = []

        async def fake_post(client_self, url, **kwargs):
            seen_models.append(kwargs["json"]["model"])
            return self._mock_groq_response(
                status_code=200,
                json_body={
                    "model": "openai/gpt-oss-120b",
                    "choices": [
                        {
                            "message": {"role": "assistant", "content": "Pong from 120B."},
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {"prompt_tokens": 5, "completion_tokens": 4, "total_tokens": 9},
                },
            )

        with patch("httpx.AsyncClient.post", new=fake_post):
            ok_res = self.client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "Summarize focus techniques briefly.",
                    "model": "openai/gpt-oss-120b",
                },
                headers=headers,
            )
            bad_res = self.client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "Summarize focus techniques briefly.",
                    "model": "llama-3.3-70b-versatile",
                },
                headers=headers,
            )

        self.assertEqual(ok_res.status_code, 200)
        self.assertEqual(ok_res.json()["model"], "openai/gpt-oss-120b")
        self.assertEqual(seen_models, ["openai/gpt-oss-120b"])
        self.assertEqual(bad_res.status_code, 400)
        self.assertEqual(bad_res.json()["error_code"], "model_not_allowed")

    def test_missing_api_key_or_disabled_ai_fails_before_http(self):
        token, _ = self._register_and_login("groq_missing_key@example.com")
        headers = {"Authorization": f"Bearer {token}"}

        # 1. AI_ENABLED=false even with key present
        os.environ["AI_ENABLED"] = "false"
        os.environ["GROQ_API_KEY"] = "gsk_present_when_disabled"
        settings.reload_config(dotenv_path=None)

        with patch(
            "httpx.AsyncClient.post", side_effect=AssertionError("Network prohibited")
        ):
            disabled_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Explain Pomodoro method."},
                headers=headers,
            )
        self.assertEqual(disabled_res.status_code, 503)
        self.assertEqual(disabled_res.json()["error_code"], "ai_disabled")

        # 2. AI_ENABLED=true without GROQ_API_KEY
        os.environ["AI_ENABLED"] = "true"
        os.environ.pop("GROQ_API_KEY", None)
        settings.reload_config(dotenv_path=None)

        with patch(
            "httpx.AsyncClient.post", side_effect=AssertionError("Network prohibited")
        ):
            missing_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Explain Pomodoro method."},
                headers=headers,
            )
        self.assertEqual(missing_res.status_code, 503)
        self.assertEqual(missing_res.json()["error_code"], "provider_not_configured")

    def test_invalid_api_key_401_and_403_return_502_without_retry_or_secret_leak(self):
        self._enable_groq(max_retries=2)
        token, _ = self._register_and_login("groq_bad_key@example.com")
        headers = {"Authorization": f"Bearer {token}"}

        for upstream_status in (401, 403):
            mock_post = AsyncMock(
                return_value=self._mock_groq_response(
                    status_code=upstream_status,
                    json_body={
                        "error": {
                            "message": "Invalid API Key gsk_stage2_test_secret_token_abc123",
                            "type": "invalid_request_error",
                        }
                    },
                )
            )
            with patch("httpx.AsyncClient.post", mock_post), patch(
                "asyncio.sleep", new=AsyncMock()
            ) as sleep_mock:
                res = self.client.post(
                    "/api/v1/ai/chat",
                    json={"message": "What is deep work?"},
                    headers=headers,
                )

            self.assertEqual(res.status_code, 502)
            body = res.json()
            self.assertEqual(body["error_code"], "provider_auth_error")
            self.assertFalse(body["retryable"])
            self.assertNotIn("gsk_stage2_test_secret_token_abc123", res.text)
            self.assertNotIn("Invalid API Key", res.text)
            # Auth errors must never be retried
            self.assertEqual(mock_post.await_count, 1)
            sleep_mock.assert_not_awaited()

    def test_timeout_retries_then_returns_504_and_transient_timeout_recovers(self):
        self._enable_groq(max_retries=2)
        token, _ = self._register_and_login("groq_timeout@example.com")
        headers = {"Authorization": f"Bearer {token}"}

        # 1. Exhausted timeouts across 1 initial + 2 retries = 3 calls
        timeout_mock = AsyncMock(
            side_effect=httpx.ReadTimeout("timed out with gsk_stage2_test_secret_token_abc123")
        )
        with patch("httpx.AsyncClient.post", timeout_mock), patch(
            "asyncio.sleep", new=AsyncMock()
        ) as sleep_mock:
            res_fail = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Explain time blocking."},
                headers=headers,
            )

        self.assertEqual(res_fail.status_code, 504)
        self.assertEqual(res_fail.json()["error_code"], "provider_timeout")
        self.assertTrue(res_fail.json()["retryable"])
        self.assertNotIn("gsk_stage2_test_secret_token_abc123", res_fail.text)
        self.assertEqual(timeout_mock.await_count, 3)
        self.assertEqual([c.args[0] for c in sleep_mock.await_args_list], [0.5, 1.0])

        # 2. Succeeds on retry after transient timeout
        ok_resp = self._mock_groq_response(
            status_code=200,
            json_body={
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {"role": "assistant", "content": "Recovered after timeout."},
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 9, "completion_tokens": 4, "total_tokens": 13},
            },
        )
        flaky_mock = AsyncMock(
            side_effect=[httpx.ConnectTimeout("connect timeout"), ok_resp]
        )
        with patch("httpx.AsyncClient.post", flaky_mock), patch(
            "asyncio.sleep", new=AsyncMock()
        ) as sleep_mock:
            res_ok = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Explain time blocking."},
                headers=headers,
            )

        self.assertEqual(res_ok.status_code, 200)
        self.assertEqual(res_ok.json()["reply"], "Recovered after timeout.")
        self.assertEqual(flaky_mock.await_count, 2)
        self.assertEqual(sleep_mock.await_count, 1)

    def test_rate_limit_429_and_server_errors_no_fallback_sanitized_responses(self):
        self._enable_groq(max_retries=2)
        token, _ = self._register_and_login("groq_rate_5xx@example.com")
        headers = {"Authorization": f"Bearer {token}"}

        # 1. Exhausted 429 preserves Retry-After and returns 429 rate_limit_exceeded
        rate_mock = AsyncMock(
            return_value=self._mock_groq_response(
                status_code=429,
                headers={"Retry-After": "12"},
                json_body={
                    "error": {
                        "message": "Rate limit reached for org_secret_123",
                        "type": "rate_limit_exceeded",
                    }
                },
            )
        )
        with patch("httpx.AsyncClient.post", rate_mock), patch(
            "asyncio.sleep", new=AsyncMock()
        ) as sleep_mock:
            res_429 = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Give 3 calm productivity tips."},
                headers=headers,
            )

        self.assertEqual(res_429.status_code, 429)
        self.assertEqual(res_429.headers.get("Retry-After"), "12")
        body_429 = res_429.json()
        self.assertEqual(body_429["error_code"], "rate_limit_exceeded")
        self.assertEqual(body_429["retry_after_seconds"], 12)
        self.assertEqual(body_429["provider"], "groq")
        self.assertNotIn("org_secret_123", res_429.text)
        self.assertEqual(rate_mock.await_count, 3)
        # Backoff delay capped cleanly at policy.max_backoff_seconds (8.0s)
        self.assertEqual([c.args[0] for c in sleep_mock.await_args_list], [8.0, 8.0])

        # 2. Exhausted 503 returns 503 provider_unavailable without leaking upstream body
        unavailable_mock = AsyncMock(
            return_value=self._mock_groq_response(
                status_code=503,
                text_body="Internal upstream stack trace Bearer gsk_leaked_upstream",
            )
        )
        with patch("httpx.AsyncClient.post", unavailable_mock), patch(
            "asyncio.sleep", new=AsyncMock()
        ):
            res_503 = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Give 3 calm productivity tips."},
                headers=headers,
            )

        self.assertEqual(res_503.status_code, 503)
        self.assertEqual(res_503.json()["error_code"], "provider_unavailable")
        self.assertEqual(res_503.json()["provider"], "groq")
        self.assertNotIn("stack trace", res_503.text)
        self.assertNotIn("gsk_leaked_upstream", res_503.text)
        self.assertEqual(unavailable_mock.await_count, 3)

        # 3. Transient 503 recovers cleanly on retry without falling back
        ok_resp = self._mock_groq_response(
            status_code=200,
            json_body={
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {"role": "assistant", "content": "Recovered from 503."},
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 7, "completion_tokens": 4, "total_tokens": 11},
            },
        )
        transient_503 = AsyncMock(
            side_effect=[
                self._mock_groq_response(status_code=503, text_body="upstream overloaded"),
                ok_resp,
            ]
        )
        with patch("httpx.AsyncClient.post", transient_503), patch(
            "asyncio.sleep", new=AsyncMock()
        ):
            res_recovered = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Give 3 calm productivity tips."},
                headers=headers,
            )
        self.assertEqual(res_recovered.status_code, 200)
        self.assertEqual(res_recovered.json()["reply"], "Recovered from 503.")
        self.assertEqual(transient_503.await_count, 2)

        # 4. Network transport errors retry cleanly and never leak raw exception text
        transport_mock = AsyncMock(
            side_effect=httpx.ConnectError("TLS failure Authorization=Bearer gsk_transport_secret")
        )
        real_async_client = httpx.AsyncClient
        observed_timeouts: List[httpx.Timeout] = []

        def spy_async_client(*args, **kwargs):
            if "timeout" in kwargs:
                observed_timeouts.append(kwargs["timeout"])
            return real_async_client(*args, **kwargs)

        with patch("httpx.AsyncClient", side_effect=spy_async_client), patch.object(
            real_async_client, "post", transport_mock
        ), patch("asyncio.sleep", new=AsyncMock()):
            res_transport = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Give 3 calm productivity tips."},
                headers=headers,
            )
        self.assertEqual(res_transport.status_code, 503)
        self.assertEqual(res_transport.json()["error_code"], "provider_unavailable")
        self.assertNotIn("TLS failure", res_transport.text)
        self.assertNotIn("gsk_transport_secret", res_transport.text)
        self.assertEqual(transport_mock.await_count, 3)
        self.assertEqual(len(observed_timeouts), 1)
        self.assertEqual(observed_timeouts[0].read, 15.0)
        self.assertEqual(observed_timeouts[0].connect, 5.0)

    def test_decommissioned_model_400_malformed_payload_and_unexpected_exception_sanitized(self):
        self._enable_groq(max_retries=1)
        token, _ = self._register_and_login("groq_errors_misc@example.com")
        headers = {"Authorization": f"Bearer {token}"}

        # 1. 400 model_decommissioned fails cleanly without retry
        decomm_mock = AsyncMock(
            return_value=self._mock_groq_response(
                status_code=400,
                json_body={
                    "error": {
                        "message": "The model has been decommissioned raw internal details",
                        "code": "model_decommissioned",
                    }
                },
            )
        )
        with patch("httpx.AsyncClient.post", decomm_mock), patch(
            "asyncio.sleep", new=AsyncMock()
        ):
            res_decomm = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Explain box breathing."},
                headers=headers,
            )
        self.assertEqual(res_decomm.status_code, 503)
        self.assertEqual(res_decomm.json()["error_code"], "provider_unavailable")
        self.assertFalse(res_decomm.json()["retryable"])
        self.assertNotIn("raw internal details", res_decomm.text)
        self.assertEqual(decomm_mock.await_count, 1)

        # 2. Malformed 200 payload or empty content
        malformed_mock = AsyncMock(
            return_value=self._mock_groq_response(
                status_code=200,
                json_body={"choices": [{"message": {"role": "assistant", "content": "  "}}]},
            )
        )
        with patch("httpx.AsyncClient.post", malformed_mock):
            res_empty = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Explain box breathing."},
                headers=headers,
            )
        self.assertEqual(res_empty.status_code, 503)
        self.assertEqual(res_empty.json()["error_code"], "provider_unavailable")

        # 3. Unexpected RuntimeError never leaks keys, prompts, or tracebacks
        crash_mock = AsyncMock(
            side_effect=RuntimeError(
                "Crash header Authorization=Bearer gsk_leak_probe PromptSecretMarker traceback"
            )
        )
        with self.assertLogs("lifeos.ai.orchestrator", level="WARNING") as logs, patch(
            "httpx.AsyncClient.post", crash_mock
        ):
            res_crash = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "PromptSecretMarker help me focus"},
                headers=headers,
            )
        self.assertEqual(res_crash.status_code, 503)
        self.assertEqual(res_crash.json()["error_code"], "provider_unavailable")
        joined_logs = "\n".join(logs.output)
        for sensitive in (
            "gsk_leak_probe",
            "gsk_stage2_test_secret_token_abc123",
            "PromptSecretMarker",
            "traceback",
        ):
            self.assertNotIn(sensitive, res_crash.text)
            self.assertNotIn(sensitive, joined_logs)

    def test_auth_unsupported_scopes_stage2_restrictions_and_non_logging(self):
        self._enable_groq(max_retries=0)

        # 1. Unauthenticated access rejected before orchestrator or Groq call
        with patch(
            "httpx.AsyncClient.post", side_effect=AssertionError("Network prohibited")
        ):
            unauth_res = self.client.post(
                "/api/v1/ai/chat", json={"message": "Hello Groq"}
            )
        self.assertEqual(unauth_res.status_code, 401)

        token, user_id = self._register_and_login("groq_guards@example.com")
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

        # 2. Unsupported or personal/finance scopes fail closed without calling Groq
        with patch(
            "httpx.AsyncClient.post", side_effect=AssertionError("Network prohibited")
        ):
            for blocked_scope in ("tasks", "calendar", "habits", "preferences", "finance"):
                r = self.client.post(
                    "/api/v1/ai/chat",
                    json={"message": "Help plan", "context_scopes": [blocked_scope]},
                    headers=headers,
                )
                self.assertEqual(r.status_code, 403, msg=blocked_scope)
                self.assertEqual(r.json()["error_code"], "privacy_policy_blocked")

            bad_scope_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Help plan", "context_scopes": ["emails"]},
                headers=headers,
            )
            self.assertEqual(bad_scope_res.status_code, 422)

            # Free-text sensitive content blocked before hitting Groq
            pii_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "My salary is $95,000 and email me at a@b.com"},
                headers=headers,
            )
            self.assertEqual(pii_res.status_code, 403)

            # OpenRouter, Gemini, and Mock remain unavailable / isolated
            os.environ["GEMINI_API_KEY"] = "AIzaTestKey"
            os.environ["GEMINI_API_TIER"] = "paid"
            settings.reload_config(dotenv_path=None)

            gem_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "What is deep work?", "provider": "gemini"},
                headers=headers,
            )
            self.assertEqual(gem_res.status_code, 503)
            self.assertEqual(gem_res.json()["error_code"], "provider_not_implemented")

            mock_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Hello", "provider": "mock"},
                headers=headers,
            )
            self.assertEqual(mock_res.status_code, 400)
            self.assertEqual(mock_res.json()["error_code"], "invalid_provider")

        # 3. Direct GroqProvider call rejects tools on non-tool models and rejects streaming
        provider = GroqProvider(app_settings=settings)
        with self.assertRaises(InvalidAIRequestError):
            asyncio.run(
                provider.complete(
                    NormalizedAIRequest(
                        request_id="ai-tools-check",
                        user_id=user_id,
                        provider="groq",
                        model="openai/gpt-oss-120b",
                        messages=[AIMessage(role="user", content="Hi")],
                        tools=[AIToolDefinition(name="create_task", description="Create task")],
                        privacy_level=PrivacyLevel.GENERAL,
                    )
                )
            )
        with self.assertRaises(InvalidAIRequestError):
            asyncio.run(
                provider.complete(
                    NormalizedAIRequest(
                        request_id="ai-stream-check",
                        user_id=user_id,
                        provider="groq",
                        model="openai/gpt-oss-20b",
                        messages=[AIMessage(role="user", content="Hi")],
                        stream=True,
                        privacy_level=PrivacyLevel.GENERAL,
                    )
                )
            )
        with self.assertRaises(ModelNotAllowedError):
            asyncio.run(
                provider.complete(
                    NormalizedAIRequest(
                        request_id="ai-model-check",
                        user_id=user_id,
                        provider="groq",
                        model="unlisted-model",
                        messages=[AIMessage(role="user", content="Hi")],
                        privacy_level=PrivacyLevel.GENERAL,
                    )
                )
            )

        os.environ.pop("GROQ_API_KEY", None)
        settings.reload_config(dotenv_path=None)
        with self.assertRaises(ProviderNotConfiguredError):
            asyncio.run(
                provider.complete(
                    NormalizedAIRequest(
                        request_id="ai-nokey-check",
                        user_id=user_id,
                        provider="groq",
                        model="openai/gpt-oss-20b",
                        messages=[AIMessage(role="user", content="Hi")],
                        privacy_level=PrivacyLevel.GENERAL,
                    )
                )
            )

        # 4. Telemetry logs never contain API key, prompt text, or assistant reply
        self._enable_groq(max_retries=0)
        ok_resp = self._mock_groq_response(
            status_code=200,
            json_body={
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": "UniqueReplyMarkerDelta calm planning",
                        },
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 11, "completion_tokens": 7, "total_tokens": 18},
            },
        )
        with self.assertLogs("lifeos", level="INFO") as logs, patch(
            "httpx.AsyncClient.post", AsyncMock(return_value=ok_resp)
        ):
            res_log = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "UniquePromptMarkerGamma explain deep work"},
                headers=headers,
            )

        self.assertEqual(res_log.status_code, 200)
        joined = "\n".join(logs.output)
        self.assertNotIn("UniquePromptMarkerGamma", joined)
        self.assertNotIn("UniqueReplyMarkerDelta", joined)
        self.assertNotIn("gsk_stage2_test_secret_token_abc123", joined)
        self.assertIn(f"'user_id': {user_id}", joined)
        self.assertIn("'provider': 'groq'", joined)

    def test_ai_endpoints_accept_oauth2_form_token_from_swagger_endpoint(self):
        self._enable_groq(max_retries=0)
        reg = self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "ai_oauth_form@example.com",
                "full_name": "AI Form Auth",
                "password": "StrongPassword123!",
            },
        )
        self.assertEqual(reg.status_code, 201)

        token_res = self.client.post(
            "/api/v1/auth/token",
            data={
                "username": "AI_OAuth_Form@Example.com",
                "password": "StrongPassword123!",
            },
        )
        self.assertEqual(token_res.status_code, 200)
        bearer_token = token_res.json()["access_token"]
        headers = {"Authorization": f"Bearer {bearer_token}"}

        providers_res = self.client.get("/api/v1/ai/providers", headers=headers)
        self.assertEqual(providers_res.status_code, 200)

        ok_resp = self._mock_groq_response(
            status_code=200,
            json_body={
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {"role": "assistant", "content": "Authenticated via OAuth2 form token."},
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 8, "completion_tokens": 6, "total_tokens": 14},
            },
        )
        with patch("httpx.AsyncClient.post", AsyncMock(return_value=ok_resp)):
            chat_res = self.client.post(
                "/api/v1/ai/chat",
                json={"message": "Explain Pomodoro briefly."},
                headers=headers,
            )

        self.assertEqual(chat_res.status_code, 200)
        self.assertEqual(
            chat_res.json()["reply"], "Authenticated via OAuth2 form token."
        )


if __name__ == "__main__":
    unittest.main()
