"""Regression & live-flow tests for Copilot UI cards, task-composer fallback, and Copilot branding/privacy fixes."""

import asyncio
import os
from pathlib import Path
import sys
import unittest

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.ai.errors import PrivacyPolicyBlockedError  # noqa: E402
from app.ai.orchestrator import AIOrchestrator  # noqa: E402
from app.ai.privacy import PrivacyEngine, PrivacyLevel  # noqa: E402
from app.ai.provenance import mint_trusted_tool_message  # noqa: E402
from app.ai.providers.base import MockProvider  # noqa: E402
from app.ai.registry import ProviderRegistry  # noqa: E402
from app.ai.types import (  # noqa: E402
    AIMessage,
    AIToolCall,
    AIUsage,
    ContextSource,
    ModelCapabilities,
    NormalizedAIRequest,
    NormalizedAIResponse,
    UserPrivacyPermissions,
)
from app.api.deps import get_db  # noqa: E402
from app.api.v1.endpoints.ai import get_ai_orchestrator  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.core.database import Base  # noqa: E402
from app.core.rate_limit import reset_memory_rate_limiter  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.ai_permission_service import update_user_ai_permissions  # noqa: E402
from main import app  # noqa: E402


class _ToolChoiceMockProvider(MockProvider):
    """Mock provider supporting tool_choice for orchestrator card tests."""

    def __init__(self, outcomes):
        super().__init__(scripted_outcomes=outcomes)

    def get_model_capabilities(self, model: str) -> ModelCapabilities:
        return ModelCapabilities(
            model_id=model,
            supports_tool_calling=True,
            supports_parallel_tool_calling=False,
            supports_tool_choice=True,
            supports_streaming=False,
            supports_json_mode=True,
        )


class TestCopilotCardsAndBrandingFixes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=cls.engine)

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()

    def setUp(self):
        self._saved_env = {
            k: os.environ.get(k)
            for k in (
                "ENVIRONMENT",
                "AI_ENABLED",
                "AI_DEFAULT_PROVIDER",
                "AI_DEFAULT_MODEL",
                "GROQ_API_KEY",
                "RATE_LIMIT_ENABLED",
                "RATE_LIMIT_STORAGE_URL",
            )
        }
        reset_memory_rate_limiter()
        Base.metadata.create_all(bind=self.engine)
        self.db = self.SessionLocal()

        os.environ["ENVIRONMENT"] = "development"
        os.environ["AI_ENABLED"] = "true"
        os.environ["AI_DEFAULT_PROVIDER"] = "mock"
        os.environ["AI_DEFAULT_MODEL"] = "mock-calm-v1"
        os.environ["GROQ_API_KEY"] = "gsk_test_key_placeholder_123456"
        os.environ["RATE_LIMIT_ENABLED"] = "false"
        os.environ["RATE_LIMIT_STORAGE_URL"] = "memory://"
        settings.reload_config(dotenv_path=None)

        def override_get_db():
            db = self.SessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides.clear()
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)
        for k, v in self._saved_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        settings.reload_config(dotenv_path=None)

    def _create_authed_user(self, email: str = "cards_user@example.com"):
        user = User(
            email=email,
            full_name="Cards User",
            hashed_password=hash_password("StrongPassword123!"),
            is_active=True,
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        login_res = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "StrongPassword123!"},
        )
        self.assertEqual(login_res.status_code, 200)
        token = login_res.json()["access_token"]
        return user, {"Authorization": f"Bearer {token}"}

    def test_ai_created_client_id_and_task_budget_prompt_not_false_level3_and_no_groq_leak(self):
        groq = ProviderRegistry(settings).get_provider("groq")
        self.assertEqual(groq.display_name, "LifeOS Copilot")
        self.assertNotIn("groq", groq.build_privacy_profile(settings).policy_note.lower())

        perms = UserPrivacyPermissions(
            allow_tasks_context=True,
            allow_tasks_write=True,
            allow_calendar_context=True,
            allow_calendar_write=True,
        )
        engine = PrivacyEngine()

        trusted_msg = mint_trusted_tool_message(
            user_id=7,
            tool_call_id="call_tasks_1",
            tool_name="list_tasks",
            content={
                "items": [
                    {
                        "id": 17,
                        "client_id": "ai-act_ajXBr7OxdUNbFDaS-xgJ73LD1tUMJHk3",
                        "title": "LifeOS Copilot Test",
                        "priority": "high",
                    }
                ]
            },
            source=ContextSource.TASKS,
        )
        tasks_eval = engine.evaluate_request(
            provider=groq,
            app_settings=settings,
            permissions=perms,
            messages=[
                AIMessage(role="user", content="List my tasks"),
                AIMessage(
                    role="assistant",
                    content=None,
                    tool_calls=[AIToolCall(id="call_tasks_1", name="list_tasks", arguments={})],
                ),
                trusted_msg,
            ],
            user_id=7,
        )
        self.assertEqual(tasks_eval.effective_privacy_level, PrivacyLevel.PERSONAL)

        prompt_eval = engine.evaluate_request(
            provider=groq,
            app_settings=settings,
            permissions=perms,
            messages=[
                AIMessage(
                    role="user",
                    content="Create a high-priority task to review Q4 budget tomorrow at 14:00",
                )
            ],
            user_id=7,
        )
        self.assertLessEqual(prompt_eval.effective_privacy_level, PrivacyLevel.PERSONAL)

        # Trusted TASKS_WRITE proposal output carrying an AI-created task client_id must stay Level 2 PERSONAL
        write_proposal_msg = mint_trusted_tool_message(
            user_id=7,
            tool_call_id="call_complete_1",
            tool_name="propose_complete_task",
            content={
                "status": "pending",
                "action_type": "complete_task",
                "confirmation_required": True,
                "proposed_completion": {
                    "task_id": 16,
                    "client_id": "ai-act_hCsSMDbVzHTxOR6hIoG3pu1f9a62b04U",
                    "title": "Python tutorial due",
                    "due_date": "2026-11-18",
                    "priority": "high",
                    "is_completed": False,
                },
            },
            source=ContextSource.TASKS_WRITE,
        )
        write_eval = engine.evaluate_request(
            provider=groq,
            app_settings=settings,
            permissions=perms,
            messages=[
                AIMessage(role="user", content="Mark my task python as completed"),
                AIMessage(
                    role="assistant",
                    content=None,
                    tool_calls=[
                        AIToolCall(
                            id="call_complete_1",
                            name="propose_complete_task",
                            arguments={"task_id": 16},
                        )
                    ],
                ),
                write_proposal_msg,
            ],
            user_id=7,
        )
        self.assertEqual(write_eval.effective_privacy_level, PrivacyLevel.PERSONAL)

        # Genuine sensitive financial disclosure still fails closed cleanly without leaking "Groq" or "ZDR"
        with self.assertRaises(PrivacyPolicyBlockedError) as blocked_ctx:
            engine.evaluate_request(
                provider=groq,
                app_settings=settings,
                permissions=UserPrivacyPermissions(allow_finance_context=True),
                messages=[
                    AIMessage(
                        role="user",
                        content="My checking account #482910 has $18,450 balance.",
                    )
                ],
                user_id=7,
            )
        err_text = str(blocked_ctx.exception).lower()
        self.assertNotIn("groq", err_text)
        self.assertNotIn("console zdr", err_text)

    def test_task_composer_forced_tool_choice_and_plain_text_fallback(self):
        user, _ = self._create_authed_user("composer_fallback@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_write": True})

        provider = _ToolChoiceMockProvider(
            outcomes=[
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content="Sure! What title and due date would you like for your task?",
                    finish_reason="stop",
                    usage=AIUsage(prompt_tokens=20, completion_tokens=15, total_tokens=35),
                    is_mock=True,
                )
            ]
        )
        registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": provider},
        )
        orch = AIOrchestrator(app_settings=settings, registry=registry)
        res = asyncio.run(
            orch.complete_chat(
                user_id=user.id,
                messages=[
                    AIMessage(
                        role="user",
                        content="[Active Task Composer Draft] Help me create a task",
                    )
                ],
                requested_provider="mock",
                requested_model="mock-calm-v1",
                db=self.db,
            )
        )
        self.assertIsNotNone(provider.recorded_requests[0].tool_choice)
        self.assertEqual(provider.recorded_requests[0].tool_choice.mode, "auto")
        self.assertEqual(
            [tool.name for tool in provider.recorded_requests[0].tools],
            ["prepare_task_composer"],
        )
        self.assertIsNotNone(res.task_composer)
        self.assertIn("title", res.task_composer.missing_required_fields)

    def test_recommendation_and_approval_cards_emitted_via_chat_endpoint(self):
        user, headers = self._create_authed_user("cards_emit@example.com")
        update_user_ai_permissions(self.db, user.id, {"allow_tasks_context": True})

        rec_provider = _ToolChoiceMockProvider(
            outcomes=[
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="call_rec_1",
                            name="present_recommendation",
                            arguments={
                                "category": "tasks",
                                "title": "Prioritize High-Impact Tasks First",
                                "recommendation": "Complete Q4 Product Roadmap before afternoon meetings.",
                                "rationale": "High priority work finishes faster in uninterrupted morning focus.",
                                "expected_impact": "Frees 90 minutes this afternoon.",
                                "confidence": 88,
                                "signals": [{"label": "Morning focus window", "value": "9:00-11:00"}],
                                "alternatives": [{"title": "Batch quick admin tasks first"}],
                            },
                        )
                    ],
                    usage=AIUsage(prompt_tokens=30, completion_tokens=40, total_tokens=70),
                    is_mock=True,
                ),
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content="Here is my recommendation for structuring your tasks today.",
                    finish_reason="stop",
                    usage=AIUsage(prompt_tokens=60, completion_tokens=15, total_tokens=75),
                    is_mock=True,
                ),
            ]
        )
        registry = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": rec_provider},
        )
        app.dependency_overrides[get_ai_orchestrator] = lambda: AIOrchestrator(
            app_settings=settings, registry=registry
        )

        rec_res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={
                "message": "What do you recommend for my tasks today?",
                "provider": "mock",
                "model": "mock-calm-v1",
            },
        )
        self.assertEqual(rec_res.status_code, 200, rec_res.text)
        rec_body = rec_res.json()
        self.assertIsNotNone(rec_body["recommendation"])
        self.assertEqual(rec_body["recommendation"]["title"], "Prioritize High-Impact Tasks First")
        self.assertEqual(rec_body["recommendation"]["confidence"], 88)

        apr_provider = _ToolChoiceMockProvider(
            outcomes=[
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content=None,
                    finish_reason="tool_calls",
                    tool_calls=[
                        AIToolCall(
                            id="call_apr_1",
                            name="present_approval_prompt",
                            arguments={
                                "title": "Weekly Planning Preferences",
                                "subtitle": "Choose how you want to organize this week.",
                                "questions": [
                                    {
                                        "prompt": "Preferred deep-work block?",
                                        "type": "single_choice",
                                        "required": True,
                                        "options": [
                                            {"label": "Morning (09:00-11:00)"},
                                            {"label": "Afternoon (14:00-16:00)"},
                                        ],
                                    }
                                ],
                                "submit_label": "Apply Choices",
                            },
                        )
                    ],
                    usage=AIUsage(prompt_tokens=30, completion_tokens=40, total_tokens=70),
                    is_mock=True,
                ),
                lambda req: NormalizedAIResponse(
                    request_id=req.request_id,
                    provider="mock",
                    model=req.model,
                    privacy_level=req.privacy_level,
                    content="Answer this quick question so I can build your weekly plan.",
                    finish_reason="stop",
                    usage=AIUsage(prompt_tokens=60, completion_tokens=15, total_tokens=75),
                    is_mock=True,
                ),
            ]
        )
        registry2 = ProviderRegistry(
            settings,
            allow_mock_for_testing=True,
            extra_test_providers={"mock": apr_provider},
        )
        app.dependency_overrides[get_ai_orchestrator] = lambda: AIOrchestrator(
            app_settings=settings, registry=registry2
        )

        apr_res = self.client.post(
            "/api/v1/ai/chat",
            headers=headers,
            json={
                "message": "Ask me a few questions to plan my week",
                "provider": "mock",
                "model": "mock-calm-v1",
            },
        )
        self.assertEqual(apr_res.status_code, 200, apr_res.text)
        apr_body = apr_res.json()
        self.assertIsNotNone(apr_body["approval_prompt"])
        self.assertEqual(apr_body["approval_prompt"]["title"], "Weekly Planning Preferences")
        self.assertEqual(len(apr_body["approval_prompt"]["questions"]), 1)
