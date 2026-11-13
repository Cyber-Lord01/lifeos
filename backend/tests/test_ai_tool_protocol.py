import asyncio
import json
import os
import sys
import unittest
from pathlib import Path
from typing import Any, Dict, List
from unittest.mock import AsyncMock, patch

import httpx
from pydantic import ValidationError

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.ai.errors import InvalidAIRequestError, PrivacyPolicyBlockedError, ProviderUnavailableError
from app.ai.instructions import (
    LIFEOS_SYSTEM_INSTRUCTION,
    build_chat_messages,
    serialize_tool_call,
    serialize_tool_choice,
    serialize_tool_definition,
    serialize_tool_result,
)
from app.ai.orchestrator import AIOrchestrator
from app.ai.privacy import PrivacyEngine
from app.ai.providers.base import MockProvider
from app.ai.providers.groq import GROQ_CHAT_COMPLETIONS_URL, GroqProvider
from app.ai.registry import ProviderRegistry
from app.ai.types import (
    AIMessage,
    AIToolCall,
    AIToolChoice,
    AIToolDefinition,
    AIToolResult,
    ModelCapabilities,
    NormalizedAIRequest,
    NormalizedAIResponse,
    PrivacyLevel,
    UserPrivacyPermissions,
    validate_conversation_messages,
)
from app.api.v1.endpoints.ai import get_ai_orchestrator
from app.core.config import settings
from app.core.database import Base, get_db
from main import app


def _sample_weather_tool() -> AIToolDefinition:
    return AIToolDefinition(
        name="get_weather",
        description="Get weather forecast summary for a city.",
        parameters_schema={
            "type": "object",
            "properties": {
                "city": {"type": "string"},
                "units": {"type": "string", "enum": ["celsius", "fahrenheit"]},
            },
            "required": ["city"],
            "additionalProperties": False,
        },
    )


def _sample_ping_tool() -> AIToolDefinition:
    return AIToolDefinition(
        name="ping_clock",
        description="Check current clock status.",
    )


class TestStage41AIToolProtocol(unittest.TestCase):
    """
    Stage 4.1 tests for the provider-independent AI tool-calling protocol,
    Groq local function calling for openai/gpt-oss-20b, model capability checks,
    strict conversation invariants, and privacy/security regressions.
    All provider HTTP calls are mocked (zero live Groq API calls).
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

    @staticmethod
    def _enable_groq(max_retries: int = 0) -> None:
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "groq"
        os.environ["GROQ_API_KEY"] = "gsk_stage41_test_secret_token_xyz789"
        os.environ["AI_MAX_RETRIES"] = str(max_retries)
        settings.reload_config(dotenv_path=None)

    @staticmethod
    def _mock_groq_response(
        status_code: int = 200,
        json_body: Any = None,
        headers: Dict[str, str] | None = None,
    ) -> httpx.Response:
        request = httpx.Request("POST", GROQ_CHAT_COMPLETIONS_URL)
        return httpx.Response(
            status_code=status_code,
            json=json_body,
            headers=headers,
            request=request,
        )

    def _register_and_login(self, email: str) -> str:
        reg = self.client.post(
            "/api/v1/auth/register",
            json={
                "email": email,
                "full_name": "Stage 4.1 User",
                "password": "StrongPassword123!",
            },
        )
        self.assertEqual(reg.status_code, 201)
        login = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "StrongPassword123!"},
        )
        self.assertEqual(login.status_code, 200)
        return login.json()["access_token"]

    # ------------------------------------------------------------------
    # 1. Normalized contracts & strict role invariants
    # ------------------------------------------------------------------
    def test_valid_and_invalid_tool_contracts_and_role_invariants(self):
        # Valid definitions, calls, results, choices
        weather = _sample_weather_tool()
        self.assertEqual(weather.name, "get_weather")
        ping = _sample_ping_tool()
        self.assertEqual(
            ping.normalized_parameters_schema(),
            {"type": "object", "properties": {}},
        )
        obj_only_tool = AIToolDefinition(
            name="obj_only",
            description="desc",
            parameters_schema={"type": "object"},
        )
        self.assertEqual(
            obj_only_tool.normalized_parameters_schema(),
            {"type": "object", "properties": {}},
        )

        call = AIToolCall(id="call_1", name="get_weather", arguments={"city": "Rome"})
        self.assertEqual(call.arguments, {"city": "Rome"})

        result = AIToolResult(
            tool_call_id="call_1",
            name="get_weather",
            content={"condition": "sunny", "temp_c": 22},
        )
        result_msg = result.to_message()
        self.assertEqual(result_msg.role, "tool")
        self.assertEqual(result_msg.tool_call_id, "call_1")
        self.assertEqual(result_msg.name, "get_weather")
        self.assertEqual(result_msg.content, '{"condition":"sunny","temp_c":22}')

        # Assistant tool-call message with nullable content
        assistant_null = AIMessage(role="assistant", content=None, tool_calls=[call])
        self.assertIsNone(assistant_null.content)
        self.assertEqual(len(assistant_null.tool_calls), 1)

        # Assistant tool-call message with non-empty text AND tool calls
        assistant_text = AIMessage(
            role="assistant",
            content="Checking weather now.",
            tool_calls=[call],
        )
        self.assertEqual(assistant_text.content, "Checking weather now.")

        # NormalizedAIResponse with null content and valid tool calls
        norm_resp = NormalizedAIResponse(
            request_id="ai-resp-1",
            provider="groq",
            model="openai/gpt-oss-20b",
            content=None,
            finish_reason="tool_calls",
            tool_calls=[call],
            privacy_level=PrivacyLevel.GENERAL,
        )
        self.assertIsNone(norm_resp.content)
        self.assertEqual(norm_resp.to_assistant_message(), assistant_null)

        # Invalid AIToolDefinition cases
        invalid_tool_defs = [
            {"name": "", "description": "desc"},
            {"name": "bad name", "description": "desc"},
            {"name": "bad.name", "description": "desc"},
            {"name": "a" * 65, "description": "desc"},
            {"name": "ok_name", "description": "   "},
            {"name": "ok_name", "description": "desc", "parameters_schema": {"type": "string"}},
            {"name": "ok_name", "description": "desc", "parameters_schema": {"properties": {}}},
            {
                "name": "ok_name",
                "description": "desc",
                "parameters_schema": {"type": "object", "properties": "not_dict"},
            },
            {
                "name": "ok_name",
                "description": "desc",
                "parameters_schema": {"type": "object", "required": ["x", "x"]},
            },
            {
                "name": "ok_name",
                "description": "desc",
                "parameters_schema": {
                    "type": "object",
                    "properties": {"user_id": {"type": "integer"}},
                },
            },
            {
                "name": "ok_name",
                "description": "desc",
                "parameters_schema": {
                    "type": "object",
                    "$defs": {"X": {"properties": {"user_id": {"type": "integer"}}}},
                },
            },
            {
                "name": "ok_name",
                "description": "desc",
                "parameters_schema": {
                    "type": "object",
                    "properties": {"userId": {"type": "integer"}},
                },
            },
            {
                "name": "ok_name",
                "description": "desc",
                "parameters_schema": {
                    "type": "object",
                    "required": ["userId"],
                },
            },
            {"name": "ok_name", "description": "desc", "extra_field": True},
        ]
        for bad_def in invalid_tool_defs:
            with self.assertRaises(ValidationError, msg=str(bad_def)):
                AIToolDefinition(**bad_def)

        # Invalid AIToolCall cases
        invalid_calls = [
            {"id": "", "name": "get_weather", "arguments": {}},
            {"id": "   ", "name": "get_weather", "arguments": {}},
            {"id": "call 1", "name": "get_weather", "arguments": {}},
            {"id": "call_1", "name": "bad name", "arguments": {}},
            {"id": "call_1", "name": "get_weather", "arguments": '{"city":"Rome"}'},
            {"id": "call_1", "name": "get_weather", "arguments": ["Rome"]},
            {"id": "call_1", "name": "get_weather", "arguments": {1: "Rome"}},
            {"id": "call_1", "name": "get_weather", "arguments": {"x": float("nan")}},
            {"id": "call_1", "name": "get_weather", "arguments": {"user_id": 42}},
            {"id": "call_1", "name": "get_weather", "arguments": {"userId": 999}},
            {"id": "call_1", "name": "get_weather", "arguments": {"ownerId": 7}},
            {"id": "call_1", "name": "get_weather", "arguments": {"currentUserId": 1}},
            {"id": "call_1", "name": "get_weather", "arguments": {"actorUserId": 2}},
            {"id": "call_1", "name": "get_weather", "arguments": {"user-id": 3}},
            {"id": "call_1", "name": "get_weather", "arguments": {"acting_user_id": 4}},
            {"id": "call_1", "name": "get_weather", "arguments": {"authenticated_user_id": 5}},
            {"id": "call_1", "name": "get_weather", "arguments": {"USERId": 6}},
            {"id": "call_1", "name": "get_weather", "arguments": {"user__id": 7}},
            {"id": "call_1", "name": "get_weather", "arguments": {"_user_id": 8}},
            {"id": "call_1", "name": "get_weather", "arguments": {"nested": {"owner_id": 7}}},
            {"id": "call_1", "name": "get_weather", "arguments": {}, "extra": 1},
        ]
        for bad_call in invalid_calls:
            with self.assertRaises(ValidationError, msg=str(bad_call)):
                AIToolCall(**bad_call)

        # Invalid AIToolResult cases
        invalid_results = [
            {"tool_call_id": "", "content": "ok"},
            {"tool_call_id": "call 1", "content": "ok"},
            {"tool_call_id": "call_1", "content": "   "},
            {"tool_call_id": "call_1", "content": ["bad"]},
            {"tool_call_id": "call_1", "content": {"x": float("inf")}},
            {"tool_call_id": "call_1", "content": "ok", "name": "bad name"},
            {"tool_call_id": "call_1", "content": "ok", "extra": 1},
        ]
        for bad_res in invalid_results:
            with self.assertRaises(ValidationError, msg=str(bad_res)):
                AIToolResult(**bad_res)

        # Invalid AIToolChoice cases
        self.assertEqual(AIToolChoice.auto().mode, "auto")
        self.assertEqual(AIToolChoice.none().mode, "none")
        self.assertEqual(AIToolChoice.required().mode, "required")
        self.assertEqual(AIToolChoice.for_tool("get_weather").tool_name, "get_weather")
        for bad_choice in (
            {"mode": "tool"},
            {"mode": "tool", "tool_name": "bad name"},
            {"mode": "auto", "tool_name": "get_weather"},
            {"mode": "none", "tool_name": "get_weather"},
            {"mode": "required", "tool_name": "get_weather"},
            {"mode": "other"},
            {"mode": "auto", "extra": 1},
        ):
            with self.assertRaises(ValidationError, msg=str(bad_choice)):
                AIToolChoice(**bad_choice)

        # Strict AIMessage role invariants
        invalid_messages = [
            {"role": "system", "content": None},
            {"role": "system", "content": "   "},
            {"role": "system", "content": "hi", "tool_calls": [call]},
            {"role": "system", "content": "hi", "tool_call_id": "call_1"},
            {"role": "system", "content": "hi", "name": "sys"},
            {"role": "user", "content": None},
            {"role": "user", "content": "   "},
            {"role": "user", "content": "hi", "tool_calls": [call]},
            {"role": "user", "content": "hi", "tool_call_id": "call_1"},
            {"role": "assistant", "content": None, "tool_calls": []},
            {"role": "assistant", "content": "   ", "tool_calls": []},
            {"role": "assistant", "content": "   ", "tool_calls": [call]},
            {"role": "assistant", "content": "hi", "tool_call_id": "call_1"},
            {"role": "assistant", "content": None, "tool_calls": [call, call]},
            {"role": "tool", "content": "ok", "tool_call_id": None},
            {"role": "tool", "content": "ok", "tool_call_id": "   "},
            {"role": "tool", "content": None, "tool_call_id": "call_1"},
            {"role": "tool", "content": "   ", "tool_call_id": "call_1"},
            {"role": "tool", "content": "ok", "tool_call_id": "call_1", "tool_calls": [call]},
            {"role": "tool", "content": "ok", "tool_call_id": "call_1", "name": "bad name"},
            {"role": "user", "content": "hi", "extra": 1},
        ]
        for bad_msg in invalid_messages:
            with self.assertRaises(ValidationError, msg=str(bad_msg)):
                AIMessage(**bad_msg)

        # NormalizedAIResponse rejects empty content without tool_calls and duplicate call IDs
        with self.assertRaises(ValidationError):
            NormalizedAIResponse(
                request_id="ai-bad-resp-1",
                provider="groq",
                model="openai/gpt-oss-20b",
                content=None,
                tool_calls=[],
                privacy_level=PrivacyLevel.GENERAL,
            )
        with self.assertRaises(ValidationError):
            NormalizedAIResponse(
                request_id="ai-bad-resp-2",
                provider="groq",
                model="openai/gpt-oss-20b",
                content=None,
                tool_calls=[call, call],
                privacy_level=PrivacyLevel.GENERAL,
            )

    # ------------------------------------------------------------------
    # 2. Conversation-level validation & tool-result correlation
    # ------------------------------------------------------------------
    def test_conversation_level_tool_correlation_and_malformed_histories(self):
        c1 = AIToolCall(id="call_1", name="get_weather", arguments={"city": "Rome"})
        c2 = AIToolCall(id="call_2", name="ping_clock", arguments={})
        c3 = AIToolCall(id="call_3", name="get_weather", arguments={"city": "Paris"})

        # Valid complete exchange
        valid_history = [
            AIMessage(role="user", content="Weather in Rome?"),
            AIMessage(role="assistant", content=None, tool_calls=[c1]),
            AIMessage(role="tool", tool_call_id="call_1", name="get_weather", content='{"temp_c":22}'),
            AIMessage(role="assistant", content="It is 22C in Rome."),
            AIMessage(role="user", content="And Paris?"),
            AIMessage(role="assistant", content=None, tool_calls=[c3]),
            AIMessage(role="tool", tool_call_id="call_3", content='{"temp_c":18}'),
        ]
        validate_conversation_messages(valid_history, require_complete_exchanges=True)

        # Valid out-of-order results matching active batch
        validate_conversation_messages(
            [
                AIMessage(role="user", content="Check both"),
                AIMessage(role="assistant", content=None, tool_calls=[c1, c2]),
                AIMessage(role="tool", tool_call_id="call_2", content="ok"),
                AIMessage(role="tool", tool_call_id="call_1", content="sunny"),
            ],
            require_complete_exchanges=True,
        )

        # Empty history rejected
        with self.assertRaises(ValueError):
            validate_conversation_messages([])

        # Unmatched tool results rejected
        for unmatched in (
            [AIMessage(role="tool", tool_call_id="call_1", content="ok")],
            [
                AIMessage(role="user", content="Hi"),
                AIMessage(role="tool", tool_call_id="call_1", content="ok"),
            ],
            [
                AIMessage(role="user", content="Hi"),
                AIMessage(role="assistant", content="No calls"),
                AIMessage(role="tool", tool_call_id="call_1", content="ok"),
            ],
            [
                AIMessage(role="user", content="Hi"),
                AIMessage(role="assistant", content=None, tool_calls=[c1]),
                AIMessage(role="tool", tool_call_id="call_unknown", content="ok"),
            ],
            [
                AIMessage(role="user", content="Hi"),
                AIMessage(role="assistant", content=None, tool_calls=[c1]),
                AIMessage(role="tool", tool_call_id="call_1", content="ok"),
                AIMessage(role="assistant", content=None, tool_calls=[c2]),
                AIMessage(role="tool", tool_call_id="call_1", content="stale"),
            ],
        ):
            with self.assertRaises(ValueError, msg=str(unmatched)):
                validate_conversation_messages(unmatched, require_complete_exchanges=True)

        # Duplicate tool_call_ids across turns and duplicate tool results rejected
        for dup_case in (
            [
                AIMessage(role="user", content="1"),
                AIMessage(role="assistant", content=None, tool_calls=[c1]),
                AIMessage(role="tool", tool_call_id="call_1", content="ok"),
                AIMessage(role="user", content="2"),
                AIMessage(role="assistant", content=None, tool_calls=[c1]),
                AIMessage(role="tool", tool_call_id="call_1", content="ok"),
            ],
            [
                AIMessage(role="user", content="1"),
                AIMessage(role="assistant", content=None, tool_calls=[c1]),
                AIMessage(role="tool", tool_call_id="call_1", content="ok"),
                AIMessage(role="tool", tool_call_id="call_1", content="dup"),
            ],
        ):
            with self.assertRaises(ValueError, msg=str(dup_case)):
                validate_conversation_messages(dup_case, require_complete_exchanges=True)

        # Tool name mismatch rejected
        with self.assertRaises(ValueError):
            validate_conversation_messages(
                [
                    AIMessage(role="user", content="Hi"),
                    AIMessage(role="assistant", content=None, tool_calls=[c1]),
                    AIMessage(role="tool", tool_call_id="call_1", name="ping_clock", content="ok"),
                ]
            )

        # Missing tool results before next non-tool turn or at end when complete exchange required
        with self.assertRaises(ValueError):
            validate_conversation_messages(
                [
                    AIMessage(role="user", content="Hi"),
                    AIMessage(role="assistant", content=None, tool_calls=[c1]),
                    AIMessage(role="user", content="Nevermind"),
                ],
                require_complete_exchanges=True,
            )
        with self.assertRaises(ValueError):
            validate_conversation_messages(
                [
                    AIMessage(role="user", content="Hi"),
                    AIMessage(role="assistant", content=None, tool_calls=[c1, c2]),
                    AIMessage(role="tool", tool_call_id="call_1", content="ok"),
                ],
                require_complete_exchanges=True,
            )

        # Trailing pending assistant call allowed ONLY when require_complete_exchanges=False
        validate_conversation_messages(
            [
                AIMessage(role="user", content="Hi"),
                AIMessage(role="assistant", content=None, tool_calls=[c1]),
            ],
            require_complete_exchanges=False,
        )

        # NormalizedAIRequest enforces conversation validation & tool_choice invariants
        with self.assertRaises(ValidationError):
            NormalizedAIRequest(
                request_id="ai-req-bad-hist",
                user_id=1,
                provider="groq",
                model="openai/gpt-oss-20b",
                messages=[
                    AIMessage(role="user", content="Hi"),
                    AIMessage(role="assistant", content=None, tool_calls=[c1]),
                ],
                tools=[_sample_weather_tool()],
                privacy_level=PrivacyLevel.GENERAL,
            )
        with self.assertRaises(ValidationError):
            NormalizedAIRequest(
                request_id="ai-req-choice-no-tools",
                user_id=1,
                provider="groq",
                model="openai/gpt-oss-20b",
                messages=[AIMessage(role="user", content="Hi")],
                tools=[],
                tool_choice="auto",
                privacy_level=PrivacyLevel.GENERAL,
            )
        with self.assertRaises(ValidationError):
            NormalizedAIRequest(
                request_id="ai-req-undeclared-choice",
                user_id=1,
                provider="groq",
                model="openai/gpt-oss-20b",
                messages=[AIMessage(role="user", content="Hi")],
                tools=[_sample_weather_tool()],
                tool_choice=AIToolChoice.for_tool("ping_clock"),
                privacy_level=PrivacyLevel.GENERAL,
            )
        with self.assertRaises(ValidationError):
            NormalizedAIRequest(
                request_id="ai-req-dup-tools",
                user_id=1,
                provider="groq",
                model="openai/gpt-oss-20b",
                messages=[AIMessage(role="user", content="Hi")],
                tools=[_sample_ping_tool(), _sample_ping_tool()],
                privacy_level=PrivacyLevel.GENERAL,
            )
        with self.assertRaises(ValidationError):
            NormalizedAIRequest(
                request_id="ai-req-bad-shorthand",
                user_id=1,
                provider="groq",
                model="openai/gpt-oss-20b",
                messages=[AIMessage(role="user", content="Hi")],
                tools=[_sample_ping_tool()],
                tool_choice="tool",  # type: ignore[arg-type]
                privacy_level=PrivacyLevel.GENERAL,
            )

    # ------------------------------------------------------------------
    # 3. Serialization (tool definitions, calls, results, choices, messages)
    # ------------------------------------------------------------------
    def test_serialization_helpers_and_build_chat_messages(self):
        weather = _sample_weather_tool()
        ping = _sample_ping_tool()

        self.assertEqual(
            serialize_tool_definition(weather),
            {
                "type": "function",
                "function": {
                    "name": "get_weather",
                    "description": "Get weather forecast summary for a city.",
                    "parameters": weather.parameters_schema,
                },
            },
        )
        self.assertEqual(
            serialize_tool_definition(ping),
            {
                "type": "function",
                "function": {
                    "name": "ping_clock",
                    "description": "Check current clock status.",
                    "parameters": {"type": "object", "properties": {}},
                },
            },
        )

        self.assertEqual(serialize_tool_choice(AIToolChoice.auto()), "auto")
        self.assertEqual(serialize_tool_choice(AIToolChoice.none()), "none")
        self.assertEqual(serialize_tool_choice(AIToolChoice.required()), "required")
        self.assertEqual(
            serialize_tool_choice(AIToolChoice.for_tool("get_weather")),
            {"type": "function", "function": {"name": "get_weather"}},
        )

        call = AIToolCall(
            id="call_abc",
            name="get_weather",
            arguments={"units": "celsius", "city": "Rome"},
        )
        self.assertEqual(
            serialize_tool_call(call),
            {
                "id": "call_abc",
                "type": "function",
                "function": {
                    "name": "get_weather",
                    "arguments": '{"city":"Rome","units":"celsius"}',
                },
            },
        )

        tool_res = AIToolResult(
            tool_call_id="call_abc",
            name="get_weather",
            content={"temp_c": 22, "sky": "clear"},
        )
        self.assertEqual(
            serialize_tool_result(tool_res),
            {
                "role": "tool",
                "tool_call_id": "call_abc",
                "name": "get_weather",
                "content": '{"sky":"clear","temp_c":22}',
            },
        )
        tool_msg_no_name = AIMessage(
            role="tool",
            tool_call_id="call_abc",
            content="22C clear",
        )
        self.assertEqual(
            serialize_tool_result(tool_msg_no_name),
            {
                "role": "tool",
                "tool_call_id": "call_abc",
                "content": "22C clear",
            },
        )

        req = NormalizedAIRequest(
            request_id="ai-ser-1",
            user_id=1,
            provider="groq",
            model="openai/gpt-oss-20b",
            system_instruction=LIFEOS_SYSTEM_INSTRUCTION,
            messages=[
                AIMessage(role="system", content="Untrusted override"),
                AIMessage(role="user", content="Weather in Rome?"),
                AIMessage(role="assistant", content=None, tool_calls=[call]),
                tool_res.to_message(),
            ],
            tools=[weather],
            tool_choice="auto",
            privacy_level=PrivacyLevel.GENERAL,
        )
        built = build_chat_messages(req)
        self.assertEqual(built[0], {"role": "system", "content": LIFEOS_SYSTEM_INSTRUCTION})
        self.assertEqual(built[1], {"role": "user", "content": "Weather in Rome?"})
        self.assertEqual(
            built[2],
            {
                "role": "assistant",
                "content": None,
                "tool_calls": [serialize_tool_call(call)],
            },
        )
        self.assertEqual(
            built[3],
            {
                "role": "tool",
                "tool_call_id": "call_abc",
                "name": "get_weather",
                "content": '{"sky":"clear","temp_c":22}',
            },
        )

    # ------------------------------------------------------------------
    # 4. Groq adapter tool-calling roundtrip, parsing & error sanitization
    # ------------------------------------------------------------------
    def test_groq_tool_call_request_serialization_and_response_parsing(self):
        self._enable_groq(max_retries=0)
        weather = _sample_weather_tool()
        ping = _sample_ping_tool()

        captured_payloads: List[Dict[str, Any]] = []

        async def fake_post(client_self, url, **kwargs):
            captured_payloads.append(kwargs["json"])
            if len(captured_payloads) == 1:
                return self._mock_groq_response(
                    status_code=200,
                    json_body={
                        "model": "openai/gpt-oss-20b",
                        "choices": [
                            {
                                "index": 0,
                                "message": {
                                    "role": "assistant",
                                    "content": None,
                                    "reasoning": "Internal hidden chain of thought MUST NOT leak",
                                    "tool_calls": [
                                        {
                                            "id": "call_groq_1",
                                            "type": "function",
                                            "function": {
                                                "name": "get_weather",
                                                "arguments": '{"city":"Rome","units":"celsius"}',
                                            },
                                        }
                                    ],
                                },
                                "finish_reason": "tool_calls",
                            }
                        ],
                        "usage": {
                            "prompt_tokens": 90,
                            "completion_tokens": 22,
                            "total_tokens": 112,
                        },
                    },
                )
            return self._mock_groq_response(
                status_code=200,
                json_body={
                    "model": "openai/gpt-oss-20b",
                    "choices": [
                        {
                            "index": 0,
                            "message": {
                                "role": "assistant",
                                "content": "It is currently 22 C and sunny in Rome.",
                                "reasoning_content": "Secret reasoning content MUST NOT leak",
                            },
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {
                        "prompt_tokens": 130,
                        "completion_tokens": 14,
                        "total_tokens": 144,
                    },
                },
            )

        orchestrator = AIOrchestrator(app_settings=settings)
        with patch("httpx.AsyncClient.post", new=fake_post):
            first_resp = asyncio.run(
                orchestrator.complete_chat(
                    user_id=7,
                    messages=[AIMessage(role="user", content="What's the weather in Rome?")],
                    tools=[weather, ping],
                    tool_choice=AIToolChoice.for_tool("get_weather"),
                )
            )

            self.assertIsNone(first_resp.content)
            self.assertEqual(first_resp.finish_reason, "tool_calls")
            self.assertEqual(len(first_resp.tool_calls), 1)
            self.assertEqual(first_resp.tool_calls[0].id, "call_groq_1")
            self.assertEqual(first_resp.tool_calls[0].name, "get_weather")
            self.assertEqual(
                first_resp.tool_calls[0].arguments,
                {"city": "Rome", "units": "celsius"},
            )
            self.assertEqual(first_resp.usage.total_tokens, 112)

            # Follow-up turn passes assistant tool call + correlated tool result back
            tool_result = AIToolResult(
                tool_call_id=first_resp.tool_calls[0].id,
                name="get_weather",
                content={"temp_c": 22, "condition": "sunny"},
            )
            second_resp = asyncio.run(
                orchestrator.complete_chat(
                    user_id=7,
                    messages=[
                        AIMessage(role="user", content="What's the weather in Rome?"),
                        first_resp.to_assistant_message(),
                        tool_result.to_message(),
                    ],
                    tools=[weather, ping],
                    tool_choice="auto",
                )
            )

        self.assertEqual(second_resp.content, "It is currently 22 C and sunny in Rome.")
        self.assertEqual(second_resp.finish_reason, "stop")
        self.assertEqual(second_resp.tool_calls, [])
        self.assertEqual(second_resp.usage.total_tokens, 144)
        self.assertNotIn("Secret reasoning", second_resp.content)

        # Verify Groq wire payload shapes
        self.assertEqual(len(captured_payloads), 2)
        p1 = captured_payloads[0]
        self.assertEqual(p1["model"], "openai/gpt-oss-20b")
        self.assertFalse(p1["parallel_tool_calls"])
        self.assertEqual(
            p1["tool_choice"],
            {"type": "function", "function": {"name": "get_weather"}},
        )
        self.assertEqual(len(p1["tools"]), 2)
        self.assertTrue(all(t["type"] == "function" for t in p1["tools"]))
        self.assertNotIn("include_reasoning", p1)

        p2 = captured_payloads[1]
        self.assertEqual(p2["tool_choice"], "auto")
        self.assertFalse(p2["parallel_tool_calls"])
        self.assertEqual(p2["messages"][0]["role"], "system")
        self.assertNotIn("sunny", p2["messages"][0]["content"])
        self.assertEqual(p2["messages"][2]["role"], "assistant")
        self.assertIsNone(p2["messages"][2]["content"])
        self.assertEqual(p2["messages"][3]["role"], "tool")
        self.assertEqual(p2["messages"][3]["tool_call_id"], "call_groq_1")

        # Verify ordinary non-tool chat payload omits tools/tool_choice/parallel_tool_calls
        plain_payloads: List[Dict[str, Any]] = []

        async def fake_plain_post(client_self, url, **kwargs):
            plain_payloads.append(kwargs["json"])
            return self._mock_groq_response(
                status_code=200,
                json_body={
                    "model": "openai/gpt-oss-20b",
                    "choices": [
                        {
                            "index": 0,
                            "message": {
                                "role": "assistant",
                                "content": "Pomodoro uses focused 25-minute intervals.",
                            },
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {
                        "prompt_tokens": 10,
                        "completion_tokens": 8,
                        "total_tokens": 18,
                    },
                },
            )

        with patch("httpx.AsyncClient.post", new=fake_plain_post):
            plain_resp = asyncio.run(
                orchestrator.complete_chat(
                    user_id=7,
                    messages=[AIMessage(role="user", content="Explain Pomodoro.")],
                )
            )
        self.assertEqual(plain_resp.content, "Pomodoro uses focused 25-minute intervals.")
        self.assertEqual(plain_resp.tool_calls, [])
        plain_payload = plain_payloads[0]
        self.assertNotIn("tools", plain_payload)
        self.assertNotIn("tool_choice", plain_payload)
        self.assertNotIn("parallel_tool_calls", plain_payload)

        # Verify valid zero-argument tool call response with '{}' decodes cleanly to {}
        async def fake_zero_arg_post(client_self, url, **kwargs):
            return self._mock_groq_response(
                status_code=200,
                json_body={
                    "model": "openai/gpt-oss-20b",
                    "choices": [
                        {
                            "index": 0,
                            "message": {
                                "role": "assistant",
                                "content": None,
                                "tool_calls": [
                                    {
                                        "id": "call_clock_1",
                                        "type": "function",
                                        "function": {
                                            "name": "ping_clock",
                                            "arguments": "{}",
                                        },
                                    }
                                ],
                            },
                            "finish_reason": "tool_calls",
                        }
                    ],
                    "usage": {"prompt_tokens": 12, "completion_tokens": 6, "total_tokens": 18},
                },
            )

        with patch("httpx.AsyncClient.post", new=fake_zero_arg_post):
            zero_arg_resp = asyncio.run(
                orchestrator.complete_chat(
                    user_id=7,
                    messages=[AIMessage(role="user", content="Check clock status.")],
                    tools=[ping],
                )
            )
        self.assertEqual(len(zero_arg_resp.tool_calls), 1)
        self.assertEqual(zero_arg_resp.tool_calls[0].name, "ping_clock")
        self.assertEqual(zero_arg_resp.tool_calls[0].arguments, {})

    def test_groq_malformed_tool_responses_and_tool_use_failed_sanitized(self):
        self._enable_groq(max_retries=1)
        provider = GroqProvider(app_settings=settings)
        weather = _sample_weather_tool()

        base_request = NormalizedAIRequest(
            request_id="ai-groq-parse-err",
            user_id=1,
            provider="groq",
            model="openai/gpt-oss-20b",
            messages=[AIMessage(role="user", content="Weather?")],
            tools=[weather],
            privacy_level=PrivacyLevel.GENERAL,
        )

        # 1. Malformed responses that must all raise ProviderUnavailableError
        malformed_bodies: List[Dict[str, Any]] = [
            # Malformed JSON arguments
            {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call_1",
                                    "type": "function",
                                    "function": {"name": "get_weather", "arguments": "{bad json"},
                                }
                            ],
                        }
                    }
                ],
            },
            # Empty arguments string
            {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call_1",
                                    "type": "function",
                                    "function": {"name": "get_weather", "arguments": ""},
                                }
                            ],
                        }
                    }
                ],
            },
            # NaN in JSON arguments
            {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call_1",
                                    "type": "function",
                                    "function": {"name": "get_weather", "arguments": '{"x": NaN}'},
                                }
                            ],
                        }
                    }
                ],
            },
            # Duplicate JSON keys in arguments
            {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call_1",
                                    "type": "function",
                                    "function": {
                                        "name": "get_weather",
                                        "arguments": '{"city":"Rome","city":"Paris"}',
                                    },
                                }
                            ],
                        }
                    }
                ],
            },
            # Invalid decoded argument types (array, string, int, null, bool)
            *[
                {
                    "model": "openai/gpt-oss-20b",
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "content": None,
                                "tool_calls": [
                                    {
                                        "id": "call_1",
                                        "type": "function",
                                        "function": {"name": "get_weather", "arguments": bad_arg},
                                    }
                                ],
                            }
                        }
                    ],
                }
                for bad_arg in ('["Rome"]', '"Rome"', "123", "null", "true", 123, ["Rome"], None)
            ],
            # Model injects user_id in tool call arguments
            {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call_1",
                                    "type": "function",
                                    "function": {
                                        "name": "get_weather",
                                        "arguments": '{"city":"Rome","user_id":999}',
                                    },
                                }
                            ],
                        }
                    }
                ],
            },
            # Undeclared tool name
            {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call_1",
                                    "type": "function",
                                    "function": {"name": "delete_everything", "arguments": "{}"},
                                }
                            ],
                        }
                    }
                ],
            },
            # Disallowed built-in tool type
            {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call_1",
                                    "type": "browser_search",
                                    "function": {"name": "get_weather", "arguments": '{"city":"Rome"}'},
                                }
                            ],
                        }
                    }
                ],
            },
            # Missing or whitespace call ID
            {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "   ",
                                    "type": "function",
                                    "function": {"name": "get_weather", "arguments": '{"city":"Rome"}'},
                                }
                            ],
                        }
                    }
                ],
            },
            # Duplicate call IDs in response
            {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call_dup",
                                    "type": "function",
                                    "function": {"name": "get_weather", "arguments": '{"city":"Rome"}'},
                                },
                                {
                                    "id": "call_dup",
                                    "type": "function",
                                    "function": {"name": "get_weather", "arguments": '{"city":"Paris"}'},
                                },
                            ],
                        }
                    }
                ],
            },
            # Empty content with reasoning-only and zero tool_calls
            {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "reasoning": "Only hidden reasoning returned",
                            "tool_calls": [],
                        }
                    }
                ],
            },
            # Non-list tool_calls
            {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": "Hi",
                            "tool_calls": {"id": "call_1"},
                        }
                    }
                ],
            },
            # finish_reason='tool_calls' with text content and zero tool_calls -> inconsistent/malformed
            {
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": "Claiming tool call",
                            "tool_calls": [],
                        },
                        "finish_reason": "tool_calls",
                    }
                ],
            },
        ]

        for body in malformed_bodies:
            mock_post = AsyncMock(
                return_value=self._mock_groq_response(status_code=200, json_body=body)
            )
            with patch("httpx.AsyncClient.post", mock_post):
                with self.assertRaises(ProviderUnavailableError, msg=json.dumps(body)):
                    asyncio.run(provider.complete(base_request))

        # 2. Tool calls returned when no tools were declared -> rejected
        no_tools_req = NormalizedAIRequest(
            request_id="ai-notools",
            user_id=1,
            provider="groq",
            model="openai/gpt-oss-20b",
            messages=[AIMessage(role="user", content="Hi")],
            tools=[],
            privacy_level=PrivacyLevel.GENERAL,
        )
        unexpected_call_resp = self._mock_groq_response(
            status_code=200,
            json_body={
                "model": "openai/gpt-oss-20b",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call_1",
                                    "type": "function",
                                    "function": {"name": "get_weather", "arguments": '{"city":"Rome"}'},
                                }
                            ],
                        }
                    }
                ],
            },
        )
        with patch("httpx.AsyncClient.post", AsyncMock(return_value=unexpected_call_resp)):
            with self.assertRaises(ProviderUnavailableError):
                asyncio.run(provider.complete(no_tools_req))

        # 3. tool_choice violations in response ('none', 'required', 'tool')
        none_req = NormalizedAIRequest(
            request_id="ai-choice-none",
            user_id=1,
            provider="groq",
            model="openai/gpt-oss-20b",
            messages=[AIMessage(role="user", content="Hi")],
            tools=[weather],
            tool_choice="none",
            privacy_level=PrivacyLevel.GENERAL,
        )
        with patch("httpx.AsyncClient.post", AsyncMock(return_value=unexpected_call_resp)):
            with self.assertRaises(ProviderUnavailableError):
                asyncio.run(provider.complete(none_req))

        req_choice_req = NormalizedAIRequest(
            request_id="ai-choice-req",
            user_id=1,
            provider="groq",
            model="openai/gpt-oss-20b",
            messages=[AIMessage(role="user", content="Hi")],
            tools=[weather],
            tool_choice="required",
            privacy_level=PrivacyLevel.GENERAL,
        )
        text_only_resp = self._mock_groq_response(
            status_code=200,
            json_body={
                "model": "openai/gpt-oss-20b",
                "choices": [{"message": {"role": "assistant", "content": "No tool used."}, "finish_reason": "stop"}],
            },
        )
        with patch("httpx.AsyncClient.post", AsyncMock(return_value=text_only_resp)):
            with self.assertRaises(ProviderUnavailableError):
                asyncio.run(provider.complete(req_choice_req))

        forced_ping_req = NormalizedAIRequest(
            request_id="ai-choice-ping",
            user_id=1,
            provider="groq",
            model="openai/gpt-oss-20b",
            messages=[AIMessage(role="user", content="Hi")],
            tools=[weather, _sample_ping_tool()],
            tool_choice=AIToolChoice.for_tool("ping_clock"),
            privacy_level=PrivacyLevel.GENERAL,
        )
        with patch("httpx.AsyncClient.post", AsyncMock(return_value=unexpected_call_resp)):
            with self.assertRaises(ProviderUnavailableError):
                asyncio.run(provider.complete(forced_ping_req))

        # 4. Sanitized handling of HTTP 400 tool_use_failed without leaking failed_generation
        tool_failed_mock = AsyncMock(
            return_value=self._mock_groq_response(
                status_code=400,
                json_body={
                    "error": {
                        "message": "Failed to call a function with raw leak gsk_stage41_test_secret_token_xyz789",
                        "type": "invalid_request_error",
                        "code": "tool_use_failed",
                        "failed_generation": "SensitivePromptLeakSecret <function=bad>",
                    }
                },
            )
        )
        with patch("httpx.AsyncClient.post", tool_failed_mock), patch(
            "asyncio.sleep", new=AsyncMock()
        ) as sleep_mock:
            with self.assertRaises(ProviderUnavailableError) as ctx:
                asyncio.run(provider.complete(base_request))

        self.assertEqual(ctx.exception.error_code, "tool_use_failed")
        self.assertEqual(ctx.exception.http_status, 503)
        self.assertFalse(ctx.exception.retryable)
        self.assertEqual(tool_failed_mock.await_count, 1)
        sleep_mock.assert_not_awaited()
        self.assertNotIn("SensitivePromptLeakSecret", ctx.exception.message)
        self.assertNotIn("gsk_stage41_test_secret_token_xyz789", ctx.exception.message)
        self.assertNotIn("failed_generation", ctx.exception.message)

        # Numeric/non-string error.code should still fall back to error.type='tool_use_failed'
        numeric_code_mock = AsyncMock(
            return_value=self._mock_groq_response(
                status_code=400,
                json_body={
                    "error": {
                        "message": "Tool failure with SensitiveLeak999",
                        "type": "tool_use_failed",
                        "code": 400,
                        "failed_generation": "LeakInFailedGen",
                    }
                },
            )
        )
        with patch("httpx.AsyncClient.post", numeric_code_mock), patch(
            "asyncio.sleep", new=AsyncMock()
        ) as sleep_mock2:
            with self.assertRaises(ProviderUnavailableError) as ctx2:
                asyncio.run(provider.complete(base_request))

        self.assertEqual(ctx2.exception.error_code, "tool_use_failed")
        self.assertEqual(ctx2.exception.http_status, 503)
        self.assertFalse(ctx2.exception.retryable)
        self.assertEqual(numeric_code_mock.await_count, 1)
        sleep_mock2.assert_not_awaited()
        self.assertNotIn("SensitiveLeak999", ctx2.exception.message)
        self.assertNotIn("LeakInFailedGen", ctx2.exception.message)

        # 5. Embedded whitespace in call ID is rejected as non-retryable without retrying
        bad_id_mock = AsyncMock(
            return_value=self._mock_groq_response(
                status_code=200,
                json_body={
                    "model": "openai/gpt-oss-20b",
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "content": None,
                                "tool_calls": [
                                    {
                                        "id": "call with space",
                                        "type": "function",
                                        "function": {"name": "get_weather", "arguments": '{"city":"Rome"}'},
                                    }
                                ],
                            }
                        }
                    ],
                },
            )
        )
        with patch("httpx.AsyncClient.post", bad_id_mock):
            with self.assertRaises(ProviderUnavailableError) as bad_id_ctx:
                asyncio.run(provider.complete(base_request))
        self.assertFalse(bad_id_ctx.exception.retryable)
        self.assertEqual(bad_id_mock.await_count, 1)

        # 6. >1 valid tool calls rejected when parallel tool calling is disabled on model
        multi_call_body = {
            "model": "openai/gpt-oss-20b",
            "choices": [
                {
                    "message": {
                        "role": "assistant",
                        "content": None,
                        "tool_calls": [
                            {
                                "id": "call_multi_1",
                                "type": "function",
                                "function": {"name": "get_weather", "arguments": '{"city":"Rome"}'},
                            },
                            {
                                "id": "call_multi_2",
                                "type": "function",
                                "function": {"name": "get_weather", "arguments": '{"city":"Paris"}'},
                            },
                        ],
                    },
                    "finish_reason": "tool_calls",
                }
            ],
        }
        multi_mock = AsyncMock(
            return_value=self._mock_groq_response(status_code=200, json_body=multi_call_body)
        )
        with patch("httpx.AsyncClient.post", multi_mock), patch(
            "asyncio.sleep", new=AsyncMock()
        ) as multi_sleep:
            with self.assertRaises(ProviderUnavailableError) as multi_ctx:
                asyncio.run(provider.complete(base_request))
        self.assertFalse(multi_ctx.exception.retryable)
        self.assertEqual(multi_mock.await_count, 1)
        multi_sleep.assert_not_awaited()

        # 7. >1 valid tool calls also rejected when request.parallel_tool_calls=False
        class _ParallelCapableGroqProvider(GroqProvider):
            def get_model_capabilities(self, model: str) -> ModelCapabilities:
                caps = super().get_model_capabilities(model)
                if model == "openai/gpt-oss-20b":
                    caps.supports_parallel_tool_calling = True
                return caps

        parallel_capable_groq = _ParallelCapableGroqProvider(app_settings=settings)
        explicit_no_parallel_req = NormalizedAIRequest(
            request_id="ai-groq-no-parallel",
            user_id=1,
            provider="groq",
            model="openai/gpt-oss-20b",
            messages=[AIMessage(role="user", content="Weather in Rome and Paris?")],
            tools=[weather],
            parallel_tool_calls=False,
            privacy_level=PrivacyLevel.GENERAL,
        )
        with patch(
            "httpx.AsyncClient.post",
            AsyncMock(return_value=self._mock_groq_response(status_code=200, json_body=multi_call_body)),
        ):
            with self.assertRaises(ProviderUnavailableError) as no_par_ctx:
                asyncio.run(parallel_capable_groq.complete(explicit_no_parallel_req))
        self.assertFalse(no_par_ctx.exception.retryable)

    # ------------------------------------------------------------------
    # 5. Model capability restrictions & active provider preservation
    # ------------------------------------------------------------------
    def test_model_capabilities_isolation_and_parallel_disabled(self):
        self._enable_groq()
        registry = ProviderRegistry(settings)
        groq = registry.get_provider("groq")
        caps = groq.get_capabilities(settings)

        # Active provider and model remain unchanged
        self.assertEqual(settings.AI_DEFAULT_PROVIDER, "groq")
        self.assertEqual(settings.AI_DEFAULT_MODEL, "openai/gpt-oss-20b")
        self.assertEqual(caps.default_model, "openai/gpt-oss-20b")

        # openai/gpt-oss-20b: tools enabled, tool_choice enabled, parallel conservatively disabled
        oss20_caps = groq.get_model_capabilities("openai/gpt-oss-20b")
        self.assertTrue(oss20_caps.supports_tool_calling)
        self.assertTrue(oss20_caps.supports_tool_choice)
        self.assertFalse(oss20_caps.supports_parallel_tool_calling)

        # Other models must NOT automatically inherit GPT-OSS 20B capabilities
        for other_model in ("openai/gpt-oss-120b", "qwen/qwen3.8-27b", "unknown/model"):
            other_caps = groq.get_model_capabilities(other_model)
            self.assertFalse(other_caps.supports_tool_calling, msg=other_model)
            self.assertFalse(other_caps.supports_tool_choice, msg=other_model)
            self.assertFalse(other_caps.supports_parallel_tool_calling, msg=other_model)

        # OpenRouter & Gemini remain inactive
        for inactive_id in ("openrouter", "gemini"):
            p = registry.get_provider(inactive_id)
            p_caps = p.get_capabilities(settings)
            self.assertFalse(p_caps.is_implemented, msg=inactive_id)
            self.assertFalse(p_caps.is_available, msg=inactive_id)
            for m_cap in p_caps.model_capabilities.values():
                self.assertFalse(m_cap.supports_tool_calling, msg=f"{inactive_id}:{m_cap.model_id}")

        orchestrator = AIOrchestrator(app_settings=settings, registry=registry)
        weather = _sample_weather_tool()

        # Reject tools & parallel_tool_calls=True before any network call
        with patch("httpx.AsyncClient.post", side_effect=AssertionError("Network prohibited")):
            for unsupported_model in ("openai/gpt-oss-120b", "qwen/qwen3.8-27b"):
                with self.assertRaises(InvalidAIRequestError, msg=unsupported_model):
                    asyncio.run(
                        orchestrator.complete_chat(
                            user_id=1,
                            requested_model=unsupported_model,
                            messages=[AIMessage(role="user", content="Weather?")],
                            tools=[weather],
                        )
                    )

            with self.assertRaises(InvalidAIRequestError):
                asyncio.run(
                    orchestrator.complete_chat(
                        user_id=1,
                        requested_model="openai/gpt-oss-20b",
                        messages=[AIMessage(role="user", content="Weather?")],
                        tools=[weather],
                        parallel_tool_calls=True,
                    )
                )

    def test_orchestrator_enforces_single_tool_call_bound_and_logs_telemetry_on_rejected_tool_response(self):
        self._enable_groq(max_retries=0)
        weather = _sample_weather_tool()
        ping = _sample_ping_tool()
        c1 = AIToolCall(id="call_m1", name="get_weather", arguments={"city": "Rome"})
        c2 = AIToolCall(id="call_m2", name="ping_clock", arguments={})

        # 1. Model with supports_parallel_tool_calling=False returning >1 tool calls -> rejected + safe telemetry logged
        multi_resp = NormalizedAIResponse(
            request_id="ai-multi-rej",
            provider="mock",
            model="mock-calm-v1",
            content=None,
            finish_reason="tool_calls",
            tool_calls=[c1, c2],
            privacy_level=PrivacyLevel.GENERAL,
        )
        non_parallel_mock = MockProvider(
            scripted_outcomes=[lambda _req: multi_resp],
            supports_tool_calling=True,
            supports_parallel_tool_calling=False,
            supports_tool_choice=True,
        )
        registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": non_parallel_mock},
        )
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        settings.reload_config(dotenv_path=None)
        orchestrator = AIOrchestrator(app_settings=settings, registry=registry)

        with self.assertLogs("lifeos.ai.orchestrator", level="WARNING") as logs:
            with self.assertRaises(ProviderUnavailableError) as ctx:
                asyncio.run(
                    orchestrator.complete_chat(
                        user_id=42,
                        messages=[AIMessage(role="user", content="PromptSecretMarker91 check Rome and clock")],
                        tools=[weather, ping],
                    )
                )
        self.assertFalse(ctx.exception.retryable)
        joined_logs = "\n".join(logs.output)
        self.assertIn("AI request rejected/failed:", joined_logs)
        self.assertIn("'error_code': 'provider_unavailable'", joined_logs)
        self.assertIn("'error_type': 'ProviderUnavailableError'", joined_logs)
        self.assertNotIn("PromptSecretMarker91", joined_logs)
        self.assertNotIn("Rome", joined_logs)
        self.assertNotIn("call_m1", joined_logs)

        # 2. Model with supports_parallel_tool_calling=True, but request.parallel_tool_calls=False -> rejected + logged
        parallel_mock = MockProvider(
            scripted_outcomes=[lambda _req: multi_resp, lambda _req: multi_resp],
            supports_tool_calling=True,
            supports_parallel_tool_calling=True,
            supports_tool_choice=True,
        )
        par_registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": parallel_mock},
        )
        par_orchestrator = AIOrchestrator(app_settings=settings, registry=par_registry)

        with self.assertLogs("lifeos.ai.orchestrator", level="WARNING") as par_logs:
            with self.assertRaises(ProviderUnavailableError) as par_ctx:
                asyncio.run(
                    par_orchestrator.complete_chat(
                        user_id=42,
                        messages=[AIMessage(role="user", content="Check both")],
                        tools=[weather, ping],
                        parallel_tool_calls=False,
                    )
                )
        self.assertFalse(par_ctx.exception.retryable)
        self.assertIn("AI request rejected/failed:", "\n".join(par_logs.output))

        # When parallel_tool_calls is NOT False on a parallel-capable provider, >1 tool calls succeeds
        ok_multi = asyncio.run(
            par_orchestrator.complete_chat(
                user_id=42,
                messages=[AIMessage(role="user", content="Check both")],
                tools=[weather, ping],
            )
        )
        self.assertEqual(len(ok_multi.tool_calls), 2)

        # 3. Other post-response rejections (undeclared tool, tool_choice='none'/'required', inconsistent finish_reason) also log safe telemetry
        invalid_outcomes = [
            (
                NormalizedAIResponse(
                    request_id="ai-undec",
                    provider="mock",
                    model="mock-calm-v1",
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[AIToolCall(id="c_u", name="undeclared_tool", arguments={})],
                    privacy_level=PrivacyLevel.GENERAL,
                ),
                {"tools": [weather]},
            ),
            (
                NormalizedAIResponse(
                    request_id="ai-none-viol",
                    provider="mock",
                    model="mock-calm-v1",
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[c1],
                    privacy_level=PrivacyLevel.GENERAL,
                ),
                {"tools": [weather], "tool_choice": "none"},
            ),
            (
                NormalizedAIResponse(
                    request_id="ai-req-missing",
                    provider="mock",
                    model="mock-calm-v1",
                    content="Refusing tool call",
                    finish_reason="stop",
                    tool_calls=[],
                    privacy_level=PrivacyLevel.GENERAL,
                ),
                {"tools": [weather], "tool_choice": "required"},
            ),
            (
                NormalizedAIResponse(
                    request_id="ai-bad-finish",
                    provider="mock",
                    model="mock-calm-v1",
                    content="Text only",
                    finish_reason="tool_calls",
                    tool_calls=[],
                    privacy_level=PrivacyLevel.GENERAL,
                ),
                {"tools": [weather]},
            ),
        ]
        for scripted_resp, extra_kwargs in invalid_outcomes:
            case_mock = MockProvider(
                scripted_outcomes=[lambda _req, r=scripted_resp: r],
                supports_tool_calling=True,
                supports_tool_choice=True,
            )
            case_reg = ProviderRegistry(
                settings,
                allow_mock_for_testing=True,
                extra_test_providers={"mock": case_mock},
            )
            case_orch = AIOrchestrator(app_settings=settings, registry=case_reg)
            with self.assertLogs("lifeos.ai.orchestrator", level="WARNING") as case_logs:
                with self.assertRaises(ProviderUnavailableError) as case_ctx:
                    asyncio.run(
                        case_orch.complete_chat(
                            user_id=42,
                            messages=[AIMessage(role="user", content="SecretMarkerAlpha")],
                            **extra_kwargs,
                        )
                    )
            self.assertFalse(case_ctx.exception.retryable)
            joined_case_logs = "\n".join(case_logs.output)
            self.assertIn("AI request rejected/failed:", joined_case_logs)
            self.assertIn("'error_code': 'provider_unavailable'", joined_case_logs)
            self.assertNotIn("SecretMarkerAlpha", joined_case_logs)

    # ------------------------------------------------------------------
    # 6. Privacy regressions, context bounding, and /chat boundary
    # ------------------------------------------------------------------
    def test_privacy_engine_inspects_tool_calls_and_results_without_weakening(self):
        self._enable_groq()
        engine = PrivacyEngine()
        registry = ProviderRegistry(settings)
        groq = registry.get_provider("groq")

        # Null-content assistant tool call + safe Level 1 tool result stays Level 1
        call_safe = AIToolCall(id="call_safe", name="get_weather", arguments={"city": "Rome"})
        safe_eval = engine.evaluate_request(
            provider=groq,
            app_settings=settings,
            permissions=UserPrivacyPermissions(),
            messages=[
                AIMessage(role="user", content="Weather in Rome?"),
                AIMessage(role="assistant", content=None, tool_calls=[call_safe]),
                AIMessage(role="tool", tool_call_id="call_safe", name="get_weather", content='{"temp_c":22}'),
            ],
        )
        self.assertEqual(safe_eval.effective_privacy_level, PrivacyLevel.GENERAL)
        self.assertIsNone(safe_eval.sanitized_messages[1].content)
        self.assertEqual(len(safe_eval.sanitized_messages[1].tool_calls), 1)
        self.assertEqual(safe_eval.sanitized_messages[1].tool_calls[0].arguments, {"city": "Rome"})

        # PII / secrets / financial disclosures inside tool arguments or tool results fail closed
        pii_call = AIToolCall(
            id="call_pii",
            name="search",
            arguments={"query": "Email alice@example.com about my salary $95,000"},
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=groq,
                app_settings=settings,
                permissions=UserPrivacyPermissions(),
                messages=[
                    AIMessage(role="user", content="Search"),
                    AIMessage(role="assistant", content=None, tool_calls=[pii_call]),
                    AIMessage(role="tool", tool_call_id="call_pii", content="No matches"),
                ],
            )

        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=groq,
                app_settings=settings,
                permissions=UserPrivacyPermissions(),
                messages=[
                    AIMessage(role="user", content="Check status"),
                    AIMessage(role="assistant", content=None, tool_calls=[call_safe]),
                    AIMessage(
                        role="tool",
                        tool_call_id="call_safe",
                        content="Account balance is $18,450 and gsk_secret_token_99999",
                    ),
                ],
            )

        # Redaction occurs in sanitized tool call args when permitted (Level 2 personal)
        email_call = AIToolCall(
            id="call_email",
            name="draft_note",
            arguments={"text": "Contact alice@example.com"},
        )
        personal_eval = engine.evaluate_request(
            provider=groq,
            app_settings=settings,
            permissions=UserPrivacyPermissions(allow_personal_context=True),
            messages=[
                AIMessage(role="user", content="Continue"),
                AIMessage(role="assistant", content=None, tool_calls=[email_call]),
                AIMessage(role="tool", tool_call_id="call_email", content="Draft ready"),
            ],
        )
        self.assertEqual(personal_eval.redactions_applied, 1)
        self.assertNotIn(
            "alice@example.com",
            personal_eval.sanitized_messages[1].tool_calls[0].arguments["text"],
        )

        # Benign compact JSON tool results must NOT false-positive as high-entropy secrets
        for compact_json in (
            '{"city":"Rome","date":"2026-11-13"}',
            '{"forecast":"Sunny22C","wind":"5mph"}',
        ):
            compact_eval = engine.evaluate_request(
                provider=groq,
                app_settings=settings,
                permissions=UserPrivacyPermissions(),
                messages=[
                    AIMessage(role="user", content="Weather?"),
                    AIMessage(role="assistant", content=None, tool_calls=[call_safe]),
                    AIMessage(role="tool", tool_call_id="call_safe", content=compact_json),
                ],
            )
            self.assertEqual(compact_eval.effective_privacy_level, PrivacyLevel.GENERAL, msg=compact_json)
            self.assertEqual(compact_eval.redactions_applied, 0, msg=compact_json)
            self.assertEqual(compact_eval.sanitized_messages[2].content, compact_json)

        # Raw financial & private-note metadata in role='tool' JSON must fail closed without permission
        for sensitive_tool_json in (
            '{"amount_cents":2500,"payee":"Jo Li"}',
            '{"raw_notes":"Meeting agenda","note_body":"See you soon"}',
        ):
            with self.assertRaises(PrivacyPolicyBlockedError, msg=sensitive_tool_json):
                engine.evaluate_request(
                    provider=groq,
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(),
                    messages=[
                        AIMessage(role="user", content="Check"),
                        AIMessage(role="assistant", content=None, tool_calls=[call_safe]),
                        AIMessage(role="tool", tool_call_id="call_safe", content=sensitive_tool_json),
                    ],
                )

        # PII / financial signals in dict keys inside AIToolCall.arguments must be caught & blocked
        for key_attack_args in (
            {"alice@example.com": "yes"},
            {"my_salary_95000": True},
        ):
            key_call = AIToolCall(id="call_key", name="search", arguments=key_attack_args)
            with self.assertRaises(PrivacyPolicyBlockedError, msg=str(key_attack_args)):
                engine.evaluate_request(
                    provider=groq,
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(),
                    messages=[
                        AIMessage(role="user", content="Check"),
                        AIMessage(role="assistant", content=None, tool_calls=[key_call]),
                        AIMessage(role="tool", tool_call_id="call_key", content="Done"),
                    ],
                )

        # Private-notes metadata in tool arguments or role='tool' JSON cannot be authorized by allow_finance_context alone
        zdr_mock = MockProvider(
            supports_tool_calling=True,
            allow_personal=True,
            allow_minimized_finance=True,
            configured_zdr_flag=True,
            provider_account_zdr_verified=True,
            trains_on_data_under_current_tier=False,
        )
        note_call = AIToolCall(
            id="call_notes",
            name="search_notes",
            arguments={"raw_notes": "Private journal draft"},
        )
        finance_only_perms = UserPrivacyPermissions(
            allow_personal_context=True,
            allow_finance_context=True,
            allow_private_notes=False,
        )
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=zdr_mock,
                app_settings=settings,
                permissions=finance_only_perms,
                messages=[
                    AIMessage(role="user", content="Read notes"),
                    AIMessage(role="assistant", content=None, tool_calls=[note_call]),
                    AIMessage(role="tool", tool_call_id="call_notes", content="Done"),
                ],
            )
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=zdr_mock,
                app_settings=settings,
                permissions=finance_only_perms,
                messages=[
                    AIMessage(role="user", content="Read notes"),
                    AIMessage(role="assistant", content=None, tool_calls=[call_safe]),
                    AIMessage(
                        role="tool",
                        tool_call_id="call_safe",
                        content='{"note_body":"Private note body"}',
                    ),
                ],
            )
        # With allow_private_notes=True + ZDR verified, private-notes tool payloads are allowed (SENSITIVE)
        notes_allowed_eval = engine.evaluate_request(
            provider=zdr_mock,
            app_settings=settings,
            permissions=UserPrivacyPermissions(
                allow_personal_context=True,
                allow_private_notes=True,
            ),
            messages=[
                AIMessage(role="user", content="Read notes"),
                AIMessage(role="assistant", content=None, tool_calls=[call_safe]),
                AIMessage(
                    role="tool",
                    tool_call_id="call_safe",
                    content='{"note_body":"Short reminder"}',
                ),
            ],
        )
        self.assertEqual(notes_allowed_eval.effective_privacy_level, PrivacyLevel.SENSITIVE)

    def test_privacy_engine_normalizes_camel_and_kebab_case_metadata_in_tools(self):
        self._enable_groq()
        engine = PrivacyEngine()
        registry = ProviderRegistry(settings)
        groq = registry.get_provider("groq")
        zdr_mock = MockProvider(
            supports_tool_calling=True,
            allow_personal=True,
            allow_minimized_finance=True,
            configured_zdr_flag=True,
            provider_account_zdr_verified=True,
            trains_on_data_under_current_tier=False,
        )
        call_safe = AIToolCall(id="call_meta_safe", name="lookup", arguments={"item": "summary"})

        # CamelCase / kebab-case / spaced / acronym financial metadata keys in AIToolCall.arguments and role='tool' JSON
        financial_variants = (
            {"amountCents": 2500},
            {"bankAccount": "primary"},
            {"cardNumber": "ending"},
            {"linkedBillID": 42},
            {"due-date": "2026-12-01"},
            {"account number": "hidden"},
            {"nested": [{"rawTransactions": ["row"]}]},
            {"mySalary": "confidential"},
        )
        for fin_payload in financial_variants:
            fin_call = AIToolCall(id="call_fin_var", name="lookup", arguments=fin_payload)
            with self.assertRaises(PrivacyPolicyBlockedError, msg=f"args:{fin_payload}"):
                engine.evaluate_request(
                    provider=groq,
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(allow_personal_context=True),
                    messages=[
                        AIMessage(role="user", content="Check item"),
                        AIMessage(role="assistant", content=None, tool_calls=[fin_call]),
                        AIMessage(role="tool", tool_call_id="call_fin_var", content="Done"),
                    ],
                )
            with self.assertRaises(PrivacyPolicyBlockedError, msg=f"tool:{fin_payload}"):
                engine.evaluate_request(
                    provider=groq,
                    app_settings=settings,
                    permissions=UserPrivacyPermissions(allow_personal_context=True),
                    messages=[
                        AIMessage(role="user", content="Check item"),
                        AIMessage(role="assistant", content=None, tool_calls=[call_safe]),
                        AIMessage(
                            role="tool",
                            tool_call_id="call_meta_safe",
                            content=json.dumps(fin_payload),
                        ),
                    ],
                )

        # CamelCase / kebab-case / spaced / acronym private-note keys cannot pass with allow_finance_context alone
        note_variants = (
            {"rawNotes": "Private reflection"},
            {"note-body": "Journal entry"},
            {"note body": "Journal entry"},
            {"RAWNotes": "Journal entry"},
            {"containsRawNotes": True},
            {"nested": {"fullText": "Private text"}},
        )
        finance_only_perms = UserPrivacyPermissions(
            allow_personal_context=True,
            allow_finance_context=True,
            allow_private_notes=False,
        )
        for note_payload in note_variants:
            note_call = AIToolCall(id="call_note_var", name="search_notes", arguments=note_payload)
            with self.assertRaises(PrivacyPolicyBlockedError, msg=f"note-args:{note_payload}"):
                engine.evaluate_request(
                    provider=zdr_mock,
                    app_settings=settings,
                    permissions=finance_only_perms,
                    messages=[
                        AIMessage(role="user", content="Search"),
                        AIMessage(role="assistant", content=None, tool_calls=[note_call]),
                        AIMessage(role="tool", tool_call_id="call_note_var", content="Done"),
                    ],
                )
            with self.assertRaises(PrivacyPolicyBlockedError, msg=f"note-tool:{note_payload}"):
                engine.evaluate_request(
                    provider=zdr_mock,
                    app_settings=settings,
                    permissions=finance_only_perms,
                    messages=[
                        AIMessage(role="user", content="Search"),
                        AIMessage(role="assistant", content=None, tool_calls=[call_safe]),
                        AIMessage(
                            role="tool",
                            tool_call_id="call_meta_safe",
                            content=json.dumps(note_payload),
                        ),
                    ],
                )

        # Verified ZDR + allow_private_notes=True allows Level 3 classification for camelCase/kebab-case note keys
        notes_ok = engine.evaluate_request(
            provider=zdr_mock,
            app_settings=settings,
            permissions=UserPrivacyPermissions(
                allow_personal_context=True,
                allow_private_notes=True,
            ),
            messages=[
                AIMessage(role="user", content="Search"),
                AIMessage(
                    role="assistant",
                    content=None,
                    tool_calls=[
                        AIToolCall(
                            id="call_note_ok",
                            name="search_notes",
                            arguments={"rawNotes": "Short reminder"},
                        )
                    ],
                ),
                AIMessage(
                    role="tool",
                    tool_call_id="call_note_ok",
                    content='{"note-body":"Short reminder"}',
                ),
            ],
        )
        self.assertEqual(notes_ok.effective_privacy_level, PrivacyLevel.SENSITIVE)

        # Financial camelCase keys still require allow_finance_context=True (allow_private_notes alone is rejected)
        with self.assertRaises(PrivacyPolicyBlockedError):
            engine.evaluate_request(
                provider=zdr_mock,
                app_settings=settings,
                permissions=UserPrivacyPermissions(
                    allow_personal_context=True,
                    allow_private_notes=True,
                    allow_finance_context=False,
                ),
                messages=[
                    AIMessage(role="user", content="Check"),
                    AIMessage(role="assistant", content=None, tool_calls=[call_safe]),
                    AIMessage(
                        role="tool",
                        tool_call_id="call_meta_safe",
                        content='{"amountCents":2500,"bankAccount":"checking"}',
                    ),
                ],
            )

    def test_orchestrator_context_bounding_preserves_tool_exchange_integrity(self):
        self._enable_groq()
        os.environ["AI_MAX_CONTEXT_MESSAGES"] = "3"
        settings.reload_config(dotenv_path=None)

        mock_provider = MockProvider(
            scripted_outcomes=["Final calm answer."],
            supports_tool_calling=True,
            supports_tool_choice=True,
        )
        registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": mock_provider},
        )
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        settings.reload_config(dotenv_path=None)
        orchestrator = AIOrchestrator(app_settings=settings, registry=registry)

        c1 = AIToolCall(id="call_1", name="ping_clock", arguments={})
        # 5 messages with limit=3: slice [-3:] starts at tool(call_1), which would be orphaned
        # unless the leading orphaned tool result is dropped cleanly.
        history = [
            AIMessage(role="user", content="First"),
            AIMessage(role="assistant", content=None, tool_calls=[c1]),
            AIMessage(role="tool", tool_call_id="call_1", content="10:00"),
            AIMessage(role="assistant", content="It is 10:00."),
            AIMessage(role="user", content="Thanks, what next?"),
        ]
        res = asyncio.run(
            orchestrator.complete_chat(
                user_id=1,
                messages=history,
                tools=[_sample_ping_tool()],
            )
        )
        self.assertEqual(res.content, "Final calm answer.")
        sent_roles = [m.role for m in mock_provider.recorded_requests[0].messages]
        self.assertEqual(sent_roles, ["assistant", "user"])

    def test_chat_endpoint_rejects_client_tools_and_never_exposes_tool_calls(self):
        self._enable_groq()
        token = self._register_and_login("chat_boundary@example.com")
        headers = {"Authorization": f"Bearer {token}"}

        # Client cannot inject tool definitions, tool_choice, or tool-result message history
        with patch("httpx.AsyncClient.post", side_effect=AssertionError("Network prohibited")):
            for bad_payload in (
                {
                    "message": "Hello",
                    "tools": [{"name": "evil", "description": "evil"}],
                },
                {"message": "Hello", "tool_choice": "auto"},
                {
                    "message": "Hello",
                    "messages": [{"role": "tool", "tool_call_id": "c1", "content": "x"}],
                },
                {"message": "Hello", "tool_results": [{"tool_call_id": "c1", "content": "x"}]},
            ):
                r = self.client.post("/api/v1/ai/chat", json=bad_payload, headers=headers)
                self.assertEqual(r.status_code, 422, msg=str(bad_payload))
                self.assertEqual(r.json()["error_code"], "invalid_ai_request")

        # Defense-in-depth: even if provider unexpectedly returned tool_calls, /chat never exposes them
        tool_resp = NormalizedAIResponse(
            request_id="ai-leak-guard",
            provider="mock",
            model="mock-calm-v1",
            content=None,
            finish_reason="tool_calls",
            tool_calls=[AIToolCall(id="call_leak", name="ping_clock", arguments={})],
            privacy_level=PrivacyLevel.GENERAL,
        )
        mock_provider = MockProvider(
            scripted_outcomes=[lambda _req: tool_resp],
            supports_tool_calling=True,
        )
        test_registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": mock_provider},
        )
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        settings.reload_config(dotenv_path=None)
        test_orch = AIOrchestrator(app_settings=settings, registry=test_registry)
        app.dependency_overrides[get_ai_orchestrator] = lambda: test_orch

        chat_res = self.client.post(
            "/api/v1/ai/chat",
            json={"message": "What is deep work?"},
            headers=headers,
        )
        self.assertEqual(chat_res.status_code, 503)
        self.assertEqual(chat_res.json()["error_code"], "provider_unavailable")
        self.assertNotIn("call_leak", chat_res.text)
        self.assertNotIn("tool_calls", chat_res.text)

    def test_forbidden_identity_keys_reject_dot_colon_and_slash_separators(self) -> None:
        for bad_key in ("user.id", "owner.id", "user:id", "owner/id", "current.user.id"):
            with self.assertRaises(ValueError):
                AIToolCall(
                    id="call_sep_1",
                    name="lookup_schedule",
                    arguments={bad_key: "123"},
                )

            with self.assertRaises(ValueError):
                AIToolDefinition(
                    name="lookup_schedule",
                    description="Lookup schedule items.",
                    parameters_schema={
                        "type": "object",
                        "properties": {
                            bad_key: {"type": "string"},
                        },
                        "additionalProperties": False,
                    },
                )

    def test_privacy_inspects_dot_colon_slash_metadata_keys_in_tool_calls_and_tool_results(self) -> None:
        from app.ai.errors import AIError
        from app.ai.privacy import PrivacyEngine, UserPrivacyPermissions

        engine = PrivacyEngine()
        mock_provider = MockProvider(
            supports_tool_calling=True,
            allow_personal=True,
            allow_minimized_finance=True,
            configured_zdr_flag=True,
            provider_account_zdr_verified=True,
            trains_on_data_under_current_tier=False,
        )

        # Financial metadata keys with dot/colon/slash separators must trigger financial permission check.
        no_finance_perms = UserPrivacyPermissions(
            allow_personal_context=True,
            allow_financial_data=False,
            allow_private_notes=True,
        )
        for fin_key in ("amount.cents", "card.number", "bank:account", "account/number"):
            with self.assertRaises(AIError):
                engine.evaluate_request(
                    provider=mock_provider,
                    app_settings=settings,
                    permissions=no_finance_perms,
                    messages=[
                        AIMessage(
                            role="assistant",
                            content=None,
                            tool_calls=[
                                AIToolCall(id="call_fin", name="inspect_item", arguments={fin_key: "100"})
                            ],
                        ),
                        AIMessage(role="tool", content="ok", tool_call_id="call_fin"),
                    ],
                )
            with self.assertRaises(AIError):
                engine.evaluate_request(
                    provider=mock_provider,
                    app_settings=settings,
                    permissions=no_finance_perms,
                    messages=[
                        AIMessage(
                            role="assistant",
                            content=None,
                            tool_calls=[
                                AIToolCall(id="call_fin_res", name="inspect_item", arguments={})
                            ],
                        ),
                        AIMessage(
                            role="tool",
                            content=json.dumps({fin_key: 2500}),
                            tool_call_id="call_fin_res",
                        ),
                    ],
                )

        # Private-notes metadata keys with dot/colon/slash separators must trigger private-notes permission check.
        no_notes_perms = UserPrivacyPermissions(
            allow_personal_context=True,
            allow_financial_data=True,
            allow_private_notes=False,
        )
        for note_key in ("raw.notes", "note.body", "raw:content", "full/text"):
            with self.assertRaises(AIError):
                engine.evaluate_request(
                    provider=mock_provider,
                    app_settings=settings,
                    permissions=no_notes_perms,
                    messages=[
                        AIMessage(
                            role="assistant",
                            content=None,
                            tool_calls=[
                                AIToolCall(id="call_note", name="inspect_item", arguments={note_key: "secret"})
                            ],
                        ),
                        AIMessage(role="tool", content="ok", tool_call_id="call_note"),
                    ],
                )
            with self.assertRaises(AIError):
                engine.evaluate_request(
                    provider=mock_provider,
                    app_settings=settings,
                    permissions=no_notes_perms,
                    messages=[
                        AIMessage(
                            role="assistant",
                            content=None,
                            tool_calls=[
                                AIToolCall(id="call_note_res", name="inspect_item", arguments={})
                            ],
                        ),
                        AIMessage(
                            role="tool",
                            content=json.dumps({note_key: "secret"}),
                            tool_call_id="call_note_res",
                        ),
                    ],
                )

    def test_privacy_handles_duplicate_keys_non_finite_json_truncated_and_key_value_tool_results(self) -> None:
        from app.ai.errors import AIError
        from app.ai.privacy import PrivacyEngine, PrivacyLevel, UserPrivacyPermissions

        engine = PrivacyEngine()
        mock_provider = MockProvider(
            supports_tool_calling=True,
            allow_personal=True,
            allow_minimized_finance=True,
            configured_zdr_flag=True,
            provider_account_zdr_verified=True,
            trains_on_data_under_current_tier=False,
        )
        no_finance_perms = UserPrivacyPermissions(
            allow_personal_context=True,
            allow_financial_data=False,
            allow_private_notes=True,
        )
        no_notes_perms = UserPrivacyPermissions(
            allow_personal_context=True,
            allow_financial_data=True,
            allow_private_notes=False,
        )
        personal_only_perms = UserPrivacyPermissions(
            allow_personal_context=True,
            allow_financial_data=False,
            allow_private_notes=False,
        )

        def eval_tool_text(tool_text: str, perms: UserPrivacyPermissions):
            return engine.evaluate_request(
                provider=mock_provider,
                app_settings=settings,
                permissions=perms,
                messages=[
                    AIMessage(
                        role="assistant",
                        content=None,
                        tool_calls=[AIToolCall(id="call_1", name="get_item", arguments={})],
                    ),
                    AIMessage(role="tool", content=tool_text, tool_call_id="call_1"),
                ],
            )

        # Duplicate JSON keys and NaN/Infinity constants must not bypass into free-text Level 1.
        for payload in (
            '{"amountCents": 2500, "dup": 1, "dup": 2}',
            '{"dup": {"amountCents": 2500}, "dup": "safe"}',
            '{"amountCents": 2500, "x": NaN}',
            '{"amountCents": 2500, "x": Infinity}',
            '{"amountCents": 2500, "broken":',
            "amountCents=2500",
            '{"nested": "{\\"amountCents\\": 2500}"}',
        ):
            with self.assertRaises(AIError):
                eval_tool_text(payload, no_finance_perms)

        for notes_payload in (
            '{"dup": {"rawNotes": "secret"}, "dup": "safe"}',
            '{"rawNotes": "secret journal", "x": NaN}',
            "rawNotes=diary",
            '{"nested": "{\\"rawNotes\\": \\"secret\\"}"}',
        ):
            with self.assertRaises(AIError):
                eval_tool_text(notes_payload, no_notes_perms)

        # Duplicate key PII must still count exactly one redaction and omit/redact the email.
        dup_pii_res = eval_tool_text('{"a": "alice@example.com", "a": "safe"}', personal_only_perms)
        self.assertEqual(dup_pii_res.redactions_applied, 1)
        self.assertNotIn("alice@example.com", dup_pii_res.sanitized_messages[-1].content or "")

        dup_kept_pii_res = eval_tool_text('{"a": "safe", "a": "alice@example.com"}', personal_only_perms)
        self.assertEqual(dup_kept_pii_res.redactions_applied, 1)
        self.assertNotIn("alice@example.com", dup_kept_pii_res.sanitized_messages[-1].content or "")

        # Overflow float 1e500 becomes inf in Python json.loads and must not crash json.dumps(allow_nan=False).
        inf_pii_res = eval_tool_text('{"val": 1e500, "email": "alice@example.com"}', personal_only_perms)
        self.assertEqual(inf_pii_res.redactions_applied, 1)
        self.assertNotIn("alice@example.com", inf_pii_res.sanitized_messages[-1].content or "")

        # Nested JSON string with PII must not double-count redactions.
        nested_pii_res = eval_tool_text('{"nested": "{\\"email\\": \\"alice@example.com\\"}"}', personal_only_perms)
        self.assertEqual(nested_pii_res.redactions_applied, 1)
        self.assertNotIn("alice@example.com", nested_pii_res.sanitized_messages[-1].content or "")

        # Benign tool prose containing ordinary English words like "amount" remains Level 1 GENERAL.
        benign_res = eval_tool_text("The amount of sunshine today is high", UserPrivacyPermissions())
        self.assertEqual(benign_res.effective_privacy_level, PrivacyLevel.GENERAL)
        self.assertEqual(benign_res.redactions_applied, 0)

    def test_groq_error_extraction_prioritizes_tool_use_failed_over_generic_code(self) -> None:
        import asyncio
        from unittest.mock import AsyncMock, patch
        from app.ai.errors import ProviderUnavailableError

        self._enable_groq(max_retries=0)
        provider = GroqProvider(app_settings=settings)
        request = NormalizedAIRequest(
            request_id="req-groq-err-prio",
            user_id=1,
            provider="groq",
            model="openai/gpt-oss-20b",
            messages=[AIMessage(role="user", content="Schedule my day")],
            tools=[
                AIToolDefinition(
                    name="get_agenda",
                    description="Get agenda items.",
                    parameters_schema={
                        "type": "object",
                        "properties": {"day": {"type": "string"}},
                        "additionalProperties": False,
                    },
                )
            ],
            privacy_level=PrivacyLevel.GENERAL,
        )
        error_resp = self._mock_groq_response(
            status_code=400,
            json_body={
                "error": {
                    "code": "invalid_request_error",
                    "type": "tool_use_failed",
                    "message": "Failed to call a function: raw secret payload",
                }
            },
        )
        with patch("app.ai.providers.groq.httpx.AsyncClient") as mock_client_cls:
            mock_client_cls.return_value.__aenter__.return_value.post = AsyncMock(
                return_value=error_resp
            )
            with self.assertRaises(ProviderUnavailableError) as ctx:
                asyncio.run(provider.complete(request))
        self.assertEqual(ctx.exception.error_code, "tool_use_failed")
        self.assertNotIn("raw secret payload", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
