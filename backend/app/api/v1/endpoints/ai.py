import logging

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from app.ai.errors import AIError
from app.ai.orchestrator import AIOrchestrator
from app.ai.types import AIMessage, UserPrivacyPermissions
from app.api.deps import get_current_active_user
from app.core.config import settings
from app.models.user import User
from app.schemas.ai import (
    AIChatRequest,
    AIChatResponse,
    AIModelCapabilityResponse,
    AIPrivacyProfileResponse,
    AIProviderCapabilityResponse,
    AIProvidersListResponse,
    AIUsageResponse,
)

logger = logging.getLogger("lifeos.ai.endpoint")
router = APIRouter()


def get_ai_orchestrator() -> AIOrchestrator:
    """
    Production AIOrchestrator factory bound strictly to active backend settings
    and production ProviderRegistry (MockProvider never included).
    """
    return AIOrchestrator(app_settings=settings)


def get_user_privacy_permissions() -> UserPrivacyPermissions:
    """
    Server-authoritative AI permissions dependency.
    General non-personal chat remains permitted; all Level 2 personal categories
    (Tasks, Calendar, Habits, Preferences, unstructured personal context) and Level 3
    sensitive categories (Finance, Private Notes) remain strictly disabled by default
    and fail closed. Never accepts permission overrides from client requests.
    """
    return UserPrivacyPermissions(
        allow_general_context=True,
        allow_tasks_context=False,
        allow_calendar_context=False,
        allow_habits_context=False,
        allow_preferences_context=False,
        allow_personal_context=False,
        allow_finance_context=False,
        allow_private_notes=False,
        ephemeral_mode=False,
    )


@router.get(
    "/providers",
    response_model=AIProvidersListResponse,
    summary="Inspect non-secret AI provider availability and privacy capabilities",
)
def list_ai_providers(
    current_user: User = Depends(get_current_active_user),
    orchestrator: AIOrchestrator = Depends(get_ai_orchestrator),
):
    """
    Return non-secret configuration state, capabilities, and privacy eligibility
    for registered AI providers. Requires authenticated active user session.
    """
    _ = current_user.id  # Authenticated session verified; no secrets exposed.
    summary = settings.get_non_secret_ai_summary()
    capabilities = orchestrator.list_providers()

    provider_items = [
        AIProviderCapabilityResponse(
            provider_id=cap.provider_id,
            display_name=cap.display_name,
            role=cap.role,
            is_implemented=cap.is_implemented,
            is_configured=cap.is_configured,
            is_available=cap.is_available,
            supports_streaming=cap.supports_streaming,
            supports_tool_calling=cap.supports_tool_calling,
            supports_parallel_tool_calling=cap.supports_parallel_tool_calling,
            supports_tool_choice=cap.supports_tool_choice,
            supports_json_mode=cap.supports_json_mode,
            allowed_models=cap.allowed_models,
            default_model=cap.default_model,
            model_capabilities={
                model_id: AIModelCapabilityResponse(
                    model_id=mcap.model_id,
                    supports_tool_calling=mcap.supports_tool_calling,
                    supports_parallel_tool_calling=mcap.supports_parallel_tool_calling,
                    supports_tool_choice=mcap.supports_tool_choice,
                    supports_streaming=mcap.supports_streaming,
                    supports_json_mode=mcap.supports_json_mode,
                    capability_note=mcap.capability_note,
                )
                for model_id, mcap in cap.model_capabilities.items()
            },
            privacy_profile=AIPrivacyProfileResponse(
                max_allowed_privacy_level=int(
                    cap.privacy_profile.max_allowed_privacy_level
                ),
                max_allowed_privacy_label=cap.privacy_profile.max_allowed_privacy_level.name,
                configured_zdr_flag=cap.privacy_profile.configured_zdr_flag,
                zdr_verification_state=cap.privacy_profile.zdr_verification_state.value,
                provider_account_zdr_verified=cap.privacy_profile.provider_account_zdr_verified,
                configured_tier=cap.privacy_profile.configured_tier,
                routing_zdr_requested=cap.privacy_profile.routing_zdr_requested,
                routing_enforces_zdr=cap.privacy_profile.routing_enforces_zdr,
                trains_on_data_under_current_tier=cap.privacy_profile.trains_on_data_under_current_tier,
                allows_personal_context=cap.privacy_profile.allows_personal_context,
                allows_minimized_finance_context=cap.privacy_profile.allows_minimized_finance_context,
                allows_raw_financial_records=cap.privacy_profile.allows_raw_financial_records,
                policy_note=cap.privacy_profile.policy_note,
            ),
        )
        for cap in capabilities
    ]

    return AIProvidersListResponse(
        ai_enabled=bool(summary["ai_enabled"]),
        default_provider=str(summary["default_provider"]),
        default_model=str(summary["default_model"]),
        request_timeout_seconds=int(summary["request_timeout_seconds"]),  # type: ignore[arg-type]
        max_retries=int(summary["max_retries"]),  # type: ignore[arg-type]
        max_context_messages=int(summary["max_context_messages"]),  # type: ignore[arg-type]
        providers=provider_items,
    )


@router.post(
    "/chat",
    response_model=AIChatResponse,
    summary="Stage 2 AI Companion text chat endpoint (Groq primary)",
    description=(
        "Text-only AI completion endpoint powered by Groq when AI_ENABLED=true and GROQ_API_KEY "
        "is configured. OpenRouter and Gemini remain disabled, and Tasks/Calendar/Finance context "
        "injection and conversation persistence are not enabled in Stage 2. "
        "Privacy warning: automated heuristics cannot detect every sensitive disclosure; do not "
        "submit personal, credential, or financial details as ordinary chat text."
    ),
)
async def ai_chat_endpoint(
    payload: AIChatRequest,
    current_user: User = Depends(get_current_active_user),
    orchestrator: AIOrchestrator = Depends(get_ai_orchestrator),
    server_permissions: UserPrivacyPermissions = Depends(get_user_privacy_permissions),
):
    """
    Route an authenticated user prompt through privacy classification and
    provider orchestration. Never trusts client user IDs or privacy overrides,
    and returns normalized safe errors without exposing raw exception text or secrets.
    """
    try:
        result = await orchestrator.complete_chat(
            user_id=current_user.id,
            messages=[AIMessage(role="user", content=payload.message)],
            requested_provider=payload.provider,
            requested_model=payload.model,
            requested_scopes=payload.context_scopes,
            context_items=[],
            permissions=server_permissions,
        )
    except AIError as exc:
        headers = (
            {"Retry-After": str(exc.retry_after_seconds)}
            if exc.retry_after_seconds is not None
            else None
        )
        return JSONResponse(
            status_code=exc.http_status,
            content=exc.to_public_dict(),
            headers=headers,
        )
    except Exception as exc:
        logger.warning(
            "AI endpoint caught unexpected error: {'user_id': %s, 'error_code': 'ai_internal_error', 'error_type': %r}",
            current_user.id,
            type(exc).__name__,
        )
        return JSONResponse(
            status_code=500,
            content={
                "detail": "AI service encountered an unexpected internal error.",
                "error_code": "ai_internal_error",
                "retryable": False,
            },
        )

    if result.tool_calls or result.content is None or not result.content.strip():
        return JSONResponse(
            status_code=503,
            content={
                "detail": "AI text chat endpoint did not receive a text completion.",
                "error_code": "provider_unavailable",
                "retryable": False,
            },
        )

    return AIChatResponse(
        request_id=result.request_id,
        user_id=current_user.id,
        provider=result.provider,
        model=result.model,
        reply=result.content,
        finish_reason=result.finish_reason,
        privacy_level=int(result.privacy_level),
        privacy_sanitized=result.privacy_sanitized,
        ephemeral_mode=result.ephemeral_mode,
        persisted=result.persisted,
        usage=AIUsageResponse(
            prompt_tokens=result.usage.prompt_tokens,
            completion_tokens=result.usage.completion_tokens,
            total_tokens=result.usage.total_tokens,
        ),
        latency_ms=result.latency_ms,
        is_mock=result.is_mock,
        created_at=result.created_at,
    )
