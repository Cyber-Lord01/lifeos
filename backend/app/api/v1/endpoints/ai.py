import asyncio
import base64
from datetime import datetime, timezone
import logging
from typing import List, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse
import httpx
from sqlalchemy.orm import Session

from app.ai.errors import AIError
from app.ai.orchestrator import AIOrchestrator
from app.ai.tools.executor import ToolExecutor
from app.ai.types import AIMessage, RuntimePrivacyRestrictions, UserPrivacyPermissions
from app.api.deps import get_current_active_user
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import enforce_user_or_ip_rate_limit
from app.models.user import User
from app.schemas.ai import (
    AIActionCancelResponse,
    AIActionConfirmResponse,
    AIActionDecisionRequest,
    AIActionUpdateRequest,
    AIChatRequest,
    AIChatResponse,
    AICompleteTaskPendingActionResponse,
    AIConversationCreateRequest,
    AIConversationDetailResponse,
    AIConversationSummaryResponse,
    AIConversationUpdateRequest,
    AICreateCalendarEventPendingActionResponse,
    AICreateFinanceBillPendingActionResponse,
    AICreateFinanceSubscriptionPendingActionResponse,
    AICreateFinanceTransactionPendingActionResponse,
    AICreateTaskPendingActionResponse,
    AIDeleteCalendarEventPendingActionResponse,
    AIDraftMessagePendingActionResponse,
    AIMessageItemResponse,
    AIModelCapabilityResponse,
    AIPendingActionResponse,
    AIPermissionsResponse,
    AIPermissionsUpdateRequest,
    AIPrivacyProfileResponse,
    AIProviderCapabilityResponse,
    AIProvidersListResponse,
    AITaskComposerProposeRequest,
    AITaskComposerResponse,
    AITranscribeRequest,
    AITranscribeResponse,
    AIUpdateCalendarEventPendingActionResponse,
    AIUpdateTaskPendingActionResponse,
    AIUsageResponse,
    ProactiveInsightsResponse,
    UserPreferencesResponse,
    UserTimezoneUpdateRequest,
)
from app.schemas.calendar_event import CalendarEventResponse
from app.schemas.task import TaskResponse
from app.services import (
    ai_action_service,
    ai_conversation_service,
    ai_permission_service,
    proactive_ai_service,
    user_preference_service,
)
from app.services.exceptions import DomainValidationError

logger = logging.getLogger("lifeos.ai.endpoint")
router = APIRouter()


def get_ai_orchestrator() -> AIOrchestrator:
    """
    Production AIOrchestrator factory bound strictly to active backend settings
    and production ProviderRegistry (MockProvider never included).
    """
    return AIOrchestrator(app_settings=settings)


def get_tool_executor() -> ToolExecutor:
    """Factory returning the centralized, permission-gated domain ToolExecutor."""
    return ToolExecutor()


def get_user_privacy_permissions() -> UserPrivacyPermissions:
    """
    Fail-closed baseline AI privacy permissions dependency.
    All optional personal/sensitive categories remain disabled by default;
    runtime overrides (e.g., ephemeral_mode=True) may narrow persisted DB consent.
    """
    baseline = UserPrivacyPermissions(
        allow_general_context=True,
        allow_tasks_context=False,
        allow_tasks_write=False,
        allow_calendar_context=False,
        allow_calendar_write=False,
        allow_habits_context=False,
        allow_preferences_context=False,
        allow_personal_context=False,
        allow_finance_context=False,
        allow_private_notes=False,
        ephemeral_mode=False,
    )
    baseline._is_fail_closed_baseline = True
    return baseline


def get_runtime_privacy_restrictions() -> Optional[RuntimePrivacyRestrictions]:
    """
    Default per-request runtime restrictions dependency.
    Leaves every field unset (`None`) so persisted database consent applies unless
    a runtime dependency override explicitly restricts specific permissions.
    """
    return RuntimePrivacyRestrictions()


def _combine_endpoint_runtime_restrictions(
    runtime_restrictions: Optional[RuntimePrivacyRestrictions],
    server_permissions: Optional[UserPrivacyPermissions],
) -> RuntimePrivacyRestrictions:
    """Combine endpoint runtime restrictions and explicit permission dependency overrides."""
    combined = (
        runtime_restrictions.model_copy()
        if runtime_restrictions is not None
        else RuntimePrivacyRestrictions()
    )
    if server_permissions is None or getattr(
        server_permissions, "_is_fail_closed_baseline", False
    ):
        return combined

    overrides: dict[str, Optional[bool]] = {}
    if server_permissions.ephemeral_mode:
        overrides["ephemeral_mode"] = True
    for field in (
        "allow_general_context",
        "allow_tasks_context",
        "allow_tasks_write",
        "allow_calendar_context",
        "allow_calendar_write",
        "allow_habits_context",
        "allow_preferences_context",
        "allow_personal_context",
        "allow_finance_context",
        "allow_private_notes",
    ):
        current = getattr(combined, field)
        server_val = bool(getattr(server_permissions, field))
        if not server_val:
            overrides[field] = False
        elif current is None:
            overrides[field] = server_val
    return combined.model_copy(update=overrides)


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


def _rate_limit_ai_chat(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
) -> None:
    enforce_user_or_ip_rate_limit(
        request=request,
        response=response,
        db=db,
        scope="ai_chat",
        rule_attr="RATE_LIMIT_AI_CHAT",
        user_id=current_user.id,
    )


def _rate_limit_ai_propose_task(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
) -> None:
    enforce_user_or_ip_rate_limit(
        request=request,
        response=response,
        db=db,
        scope="ai_propose_task",
        rule_attr="RATE_LIMIT_AI_CHAT",
        user_id=current_user.id,
    )


_LIVE_VOICE_MODE_GUIDANCE = (
    "[LifeOS Live Voice Mode — Hands-free spoken conversation, NO visual cards are shown on screen]\n"
    "Rules for this turn:\n"
    "- Speak in short, warm, natural sentences (1-3 sentences max). Do NOT use markdown, bullet lists, asterisks, tables, or emojis.\n"
    "- Never tell the user to tap a card, fill in a form, or click a composer button.\n"
    "- When creating a task or event and helpful details (such as description, due date, or time) are missing, ask ONE short natural follow-up question at a time.\n"
    "- Once all needed details are gathered and a draft/proposal is ready, briefly read back the details and ask 'Should I save it?' so the user can confirm by voice."
)


def _format_chat_message_with_active_draft(payload: AIChatRequest) -> str:
    """Format user chat text with bounded, explicitly untrusted active draft context."""
    draft = payload.active_task_draft
    if draft is None:
        if payload.voice_mode:
            return f"{_LIVE_VOICE_MODE_GUIDANCE}\n\nUser said: {payload.message}"
        return payload.message

    draft_lines = []
    if payload.voice_mode:
        draft_lines.append(_LIVE_VOICE_MODE_GUIDANCE)
        draft_lines.append("")
    draft_lines.append(
        "[Active Task Composer Draft - Untrusted user-editable draft for refinement only, not saved to DB]"
    )
    if draft.title is not None:
        draft_lines.append(f"- Title: {draft.title}")
    if draft.description is not None:
        draft_lines.append(f"- Description: {draft.description}")
    if draft.due_date is not None:
        draft_lines.append(f"- Scheduled date: {draft.due_date}")
    if draft.time_slot is not None:
        draft_lines.append(f"- Clock time: {draft.time_slot}")
    draft_lines.append(f"- Priority: {draft.priority}")
    if draft.category is not None:
        draft_lines.append(f"- Category: {draft.category}")
    draft_lines.append(f"- Domain: {draft.domain}")
    if draft.project_tag is not None:
        draft_lines.append(f"- Project tag: {draft.project_tag}")
    draft_lines.append(f"- Ritual window: {draft.ritual_time}")
    if draft.schedule_bucket is not None:
        draft_lines.append(f"- Schedule bucket: {draft.schedule_bucket}")
    draft_lines.append(f"User refinement request: {payload.message}")
    return "\n".join(draft_lines)


def _serialize_pending_action_response(
    pending_item,
) -> Optional[AIPendingActionResponse]:
    if pending_item is None:
        return None
    if pending_item.status != "pending" or pending_item.expires_at <= datetime.now(timezone.utc):
        return None
    dumped = pending_item.model_dump(mode="python")
    atype = pending_item.action_type
    base = {
        "action_id": dumped["action_id"],
        "action_type": atype,
        "status": "pending",
        "expires_at": dumped["expires_at"],
    }
    if atype == "create_task" and dumped.get("proposed_task") is not None:
        return AICreateTaskPendingActionResponse.model_validate(
            {**base, "proposed_task": dumped["proposed_task"]}
        )
    if atype == "update_task" and dumped.get("proposed_task_update") is not None:
        return AIUpdateTaskPendingActionResponse.model_validate(
            {**base, "proposed_task_update": dumped["proposed_task_update"]}
        )
    if atype == "complete_task" and dumped.get("proposed_completion") is not None:
        return AICompleteTaskPendingActionResponse.model_validate(
            {**base, "proposed_completion": dumped["proposed_completion"]}
        )
    if atype == "create_calendar_event" and dumped.get("proposed_calendar_event") is not None:
        return AICreateCalendarEventPendingActionResponse.model_validate(
            {**base, "proposed_calendar_event": dumped["proposed_calendar_event"]}
        )
    if atype == "update_calendar_event" and dumped.get("proposed_calendar_event_update") is not None:
        return AIUpdateCalendarEventPendingActionResponse.model_validate(
            {**base, "proposed_calendar_event_update": dumped["proposed_calendar_event_update"]}
        )
    if atype == "delete_calendar_event" and dumped.get("proposed_calendar_event_delete") is not None:
        return AIDeleteCalendarEventPendingActionResponse.model_validate(
            {**base, "proposed_calendar_event_delete": dumped["proposed_calendar_event_delete"]}
        )
    if atype == "draft_message" and dumped.get("proposed_draft_message") is not None:
        return AIDraftMessagePendingActionResponse.model_validate(
            {**base, "proposed_draft_message": dumped["proposed_draft_message"]}
        )
    if atype == "create_finance_transaction" and dumped.get("proposed_finance_transaction") is not None:
        return AICreateFinanceTransactionPendingActionResponse.model_validate(
            {**base, "proposed_finance_transaction": dumped["proposed_finance_transaction"]}
        )
    if atype == "create_finance_bill" and dumped.get("proposed_finance_bill") is not None:
        return AICreateFinanceBillPendingActionResponse.model_validate(
            {**base, "proposed_finance_bill": dumped["proposed_finance_bill"]}
        )
    if atype == "create_finance_subscription" and dumped.get("proposed_finance_subscription") is not None:
        return AICreateFinanceSubscriptionPendingActionResponse.model_validate(
            {**base, "proposed_finance_subscription": dumped["proposed_finance_subscription"]}
        )
    return None


@router.post(
    "/chat",
    response_model=AIChatResponse,
    summary="LifeOS Copilot chat endpoint",
    dependencies=[Depends(_rate_limit_ai_chat)],
    description=(
        "Text-only AI completion endpoint powering LifeOS Copilot when AI_ENABLED=true and a "
        "primary provider key is configured. Read-only Tasks and Calendar inspection may occur internally via bounded "
        "tools only when explicitly granted by the authenticated user's persisted permissions; "
        "Finance, Private Notes, and conversation persistence remain isolated. "
        "Privacy warning: automated heuristics cannot detect every sensitive "
        "disclosure; do not submit credentials or raw banking secrets as ordinary chat text."
    ),
)
async def ai_chat_endpoint(
    payload: AIChatRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
    orchestrator: AIOrchestrator = Depends(get_ai_orchestrator),
    tool_executor: ToolExecutor = Depends(get_tool_executor),
    server_permissions: UserPrivacyPermissions = Depends(get_user_privacy_permissions),
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = Depends(
        get_runtime_privacy_restrictions
    ),
):
    """
    Route an authenticated user prompt through DB-authoritative permissions,
    privacy classification, bounded multi-turn conversation history, and
    bounded provider orchestration.
    """
    try:
        effective_restrictions = _combine_endpoint_runtime_restrictions(
            runtime_restrictions, server_permissions
        )
        # Load bounded recent conversation turns strictly scoped to current_user.id
        history_messages: List[AIMessage] = []
        if payload.conversation_id:
            try:
                conv_data = ai_conversation_service.get_user_conversation_with_messages(
                    db, current_user.id, payload.conversation_id
                )
                if conv_data is not None:
                    _, prior_rows = conv_data
                    for row in prior_rows[-12:]:
                        role = "user" if row.sender == "user" else "assistant"
                        content = (row.content or "").strip()
                        if content:
                            history_messages.append(AIMessage(role=role, content=content[:2000]))
            except Exception as exc:
                logger.warning("Could not load prior conversation history: %s", exc)

        history_messages.append(
            AIMessage(role="user", content=_format_chat_message_with_active_draft(payload))
        )

        result = await orchestrator.complete_chat(
            user_id=current_user.id,
            messages=history_messages,
            requested_provider=payload.provider,
            requested_model=payload.model,
            requested_scopes=payload.context_scopes,
            context_items=[],
            runtime_restrictions=effective_restrictions,
            db=db,
            tool_executor=tool_executor,
        )
    except asyncio.CancelledError:
        raise
    except AIError as exc:
        return _ai_error_json_response(exc)
    except Exception as exc:
        return _unexpected_ai_error_response(current_user.id, exc)

    if result.tool_calls or result.content is None or not result.content.strip():
        return JSONResponse(
            status_code=503,
            content={
                "detail": "AI text chat endpoint did not receive a text completion.",
                "error_code": "provider_unavailable",
                "retryable": False,
            },
        )

    raw_pending_list = list(result.pending_actions or [])
    if not raw_pending_list and result.pending_action is not None:
        raw_pending_list = [result.pending_action]

    pending_actions_response: List[AIPendingActionResponse] = []
    for item in raw_pending_list:
        serialized = _serialize_pending_action_response(item)
        if serialized is not None:
            pending_actions_response.append(serialized)

    pending_action_response: Optional[AIPendingActionResponse] = (
        pending_actions_response[0] if pending_actions_response else None
    )

    task_composer_response: Optional[AITaskComposerResponse] = None
    if result.task_composer is not None:
        task_composer_response = AITaskComposerResponse.model_validate(
            result.task_composer.model_dump(mode="python")
        )

    persisted_conversation_id: Optional[str] = payload.conversation_id
    if not result.ephemeral_mode:
        try:
            card_payload = {
                "pending_action": (
                    pending_action_response.model_dump(mode="json")
                    if pending_action_response is not None
                    else None
                ),
                "pending_actions": [
                    item.model_dump(mode="json") for item in pending_actions_response
                ],
                "task_composer": (
                    task_composer_response.model_dump(mode="json")
                    if task_composer_response is not None
                    else None
                ),
                "recommendation": (
                    result.recommendation.model_dump(mode="json")
                    if result.recommendation is not None
                    else None
                ),
                "approval_prompt": (
                    result.approval_prompt.model_dump(mode="json")
                    if result.approval_prompt is not None
                    else None
                ),
            }
            conv = ai_conversation_service.append_chat_exchange(
                db=db,
                user_id=current_user.id,
                conversation_id=payload.conversation_id,
                user_text=payload.message,
                assistant_text=result.content,
                assistant_payload=card_payload,
            )
            persisted_conversation_id = conv.id
        except Exception as exc:
            logger.warning("Failed to persist AI conversation exchange: %s", exc)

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
        persisted=result.persisted or bool(persisted_conversation_id),
        usage=AIUsageResponse(
            prompt_tokens=result.usage.prompt_tokens,
            completion_tokens=result.usage.completion_tokens,
            total_tokens=result.usage.total_tokens,
        ),
        latency_ms=result.latency_ms,
        is_mock=result.is_mock,
        pending_action=pending_action_response,
        pending_actions=pending_actions_response,
        task_composer=task_composer_response,
        recommendation=result.recommendation,
        approval_prompt=result.approval_prompt,
        conversation_id=persisted_conversation_id,
        created_at=result.created_at,
    )


def _ai_error_json_response(exc: AIError) -> JSONResponse:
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


def _unexpected_ai_error_response(user_id: int, exc: Exception) -> JSONResponse:
    logger.warning(
        "AI endpoint caught unexpected error: {'user_id': %s, 'error_code': 'ai_internal_error', 'error_type': %r}",
        user_id,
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


def _to_permissions_response(record) -> AIPermissionsResponse:
    if record is None:
        return AIPermissionsResponse()
    return AIPermissionsResponse(
        allow_tasks_context=bool(record.allow_tasks_context),
        allow_tasks_write=bool(record.allow_tasks_write),
        allow_calendar_context=bool(record.allow_calendar_context),
        allow_calendar_write=bool(record.allow_calendar_write),
        allow_finance_context=bool(record.allow_finance_context),
        allow_private_notes=bool(record.allow_private_notes),
        allow_personal_context=bool(record.allow_personal_context),
        updated_at=record.updated_at,
    )


@router.get(
    "/permissions",
    response_model=AIPermissionsResponse,
    summary="Retrieve the authenticated user's persisted AI consent settings",
)
def get_ai_permissions(
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Return the authenticated user's persisted AI permissions, failing closed
    (all False) when no explicit record exists yet.
    """
    record = ai_permission_service.get_user_ai_permission(db, current_user.id)
    return _to_permissions_response(record)


@router.put(
    "/permissions",
    response_model=AIPermissionsResponse,
    summary="Create or update the authenticated user's persisted AI consent settings",
)
def update_ai_permissions(
    payload: AIPermissionsUpdateRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Persist consent toggles strictly for the authenticated session user.
    Rejects client identity overrides and unknown fields via strict schemas.
    """
    updates = payload.model_dump(exclude_unset=True)
    try:
        record = ai_permission_service.update_user_ai_permissions(
            db,
            current_user.id,
            updates,
            commit=True,
        )
    except DomainValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    return _to_permissions_response(record)


@router.get(
    "/preferences",
    response_model=UserPreferencesResponse,
    summary="Retrieve the authenticated user's persisted timezone preference",
)
def get_user_preferences(
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Return the authenticated user's persisted IANA timezone preference,
    explicitly falling back to 'UTC' when unset.
    """
    record = user_preference_service.get_user_preference(db, current_user.id)
    effective_tz = user_preference_service.get_effective_user_timezone(
        db, current_user.id
    )
    return UserPreferencesResponse(
        timezone=effective_tz,
        updated_at=record.updated_at if record is not None else None,
    )


@router.put(
    "/preferences",
    response_model=UserPreferencesResponse,
    summary="Persist the authenticated user's IANA timezone preference",
)
def update_user_preferences(
    payload: UserTimezoneUpdateRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Validate and persist the authenticated user's IANA timezone preference.
    """
    try:
        record = user_preference_service.update_user_timezone(
            db,
            current_user.id,
            payload.timezone,
            commit=True,
        )
    except DomainValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    return UserPreferencesResponse(
        timezone=record.timezone,
        updated_at=record.updated_at,
    )


@router.post(
    "/actions/propose-task",
    response_model=AICreateTaskPendingActionResponse,
    summary="Validate a Task Composer draft and create a pending task confirmation",
    dependencies=[Depends(_rate_limit_ai_propose_task)],
)
def propose_task_from_composer(
    payload: AITaskComposerProposeRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
    server_permissions: UserPrivacyPermissions = Depends(get_user_privacy_permissions),
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = Depends(
        get_runtime_privacy_restrictions
    ),
):
    """
    Validate an editable Copilot Task Composer submission and persist ONLY a
    server-owned pending AI confirmation (`status='pending'`). Never creates Task rows.
    """
    import json as _json

    try:
        effective_restrictions = _combine_endpoint_runtime_restrictions(
            runtime_restrictions, server_permissions
        )
        confirmation = ai_action_service.create_pending_task_from_composer(
            db,
            current_user.id,
            payload,
            ephemeral_mode=bool(effective_restrictions.ephemeral_mode),
            runtime_restrictions=effective_restrictions,
            commit=True,
        )
        proposed_task = _json.loads(confirmation.payload_json)
        return AICreateTaskPendingActionResponse.model_validate(
            {
                "action_id": confirmation.action_id,
                "action_type": confirmation.action_type,
                "status": confirmation.status,
                "expires_at": confirmation.expires_at,
                "proposed_task": proposed_task,
            }
        )
    except AIError as exc:
        return _ai_error_json_response(exc)
    except Exception as exc:
        return _unexpected_ai_error_response(current_user.id, exc)


@router.post(
    "/actions/{action_id}/confirm",
    response_model=AIActionConfirmResponse,
    summary="Confirm and atomically execute a pending AI action confirmation",
)
def confirm_ai_action(
    action_id: str,
    payload: Optional[AIActionDecisionRequest] = Body(default=None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
    server_permissions: UserPrivacyPermissions = Depends(get_user_privacy_permissions),
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = Depends(
        get_runtime_privacy_restrictions
    ),
):
    """
    Confirm and atomically execute a persisted pending AI confirmation owned by the
    authenticated user. Never accepts client-supplied Task creation payloads.
    """
    _ = payload
    try:
        effective_restrictions = _combine_endpoint_runtime_restrictions(
            runtime_restrictions, server_permissions
        )
        result = ai_action_service.confirm_pending_action(
            db,
            current_user.id,
            action_id,
            ephemeral_mode=bool(effective_restrictions.ephemeral_mode),
        )
    except AIError as exc:
        return _ai_error_json_response(exc)
    except Exception as exc:
        return _unexpected_ai_error_response(current_user.id, exc)

    executed_client_id = (
        result.calendar_event.client_id
        if result.calendar_event is not None
        else (
            result.task.client_id
            if result.task is not None
            else (result.confirmation.executed_entity_client_id or "")
        )
    )
    return AIActionConfirmResponse(
        action_id=result.confirmation.action_id,
        action_type=result.confirmation.action_type,
        status="executed",
        confirmed_at=result.confirmed_at,
        executed_entity_client_id=executed_client_id,
        task=TaskResponse.model_validate(result.task) if result.task is not None else None,
        calendar_event=(
            CalendarEventResponse.model_validate(result.calendar_event)
            if result.calendar_event is not None
            else None
        ),
        approved_draft=result.approved_draft,
        finance_record=result.finance_record,
    )


@router.patch(
    "/actions/{action_id}",
    response_model=AIPendingActionResponse,
    summary="Edit fields of a pending AI action confirmation in place",
)
def update_ai_action(
    action_id: str,
    payload: AIActionUpdateRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Update editable fields on a pending AI confirmation owned by `current_user`
    without creating a duplicate confirmation record.
    """
    try:
        updated_record, updated_dict = ai_action_service.update_pending_action_payload(
            db,
            current_user.id,
            action_id,
            payload.updates,
        )
    except AIError as exc:
        return _ai_error_json_response(exc)
    except Exception as exc:
        return _unexpected_ai_error_response(current_user.id, exc)

    base = {
        "action_id": updated_record.action_id,
        "action_type": updated_record.action_type,
        "status": "pending",
        "expires_at": updated_record.expires_at,
    }
    atype = updated_record.action_type
    if atype == "create_task":
        return AICreateTaskPendingActionResponse.model_validate(
            {**base, "proposed_task": updated_dict}
        )
    if atype == "update_task":
        return AIUpdateTaskPendingActionResponse.model_validate(
            {**base, "proposed_task_update": updated_dict}
        )
    if atype == "create_calendar_event":
        return AICreateCalendarEventPendingActionResponse.model_validate(
            {**base, "proposed_calendar_event": updated_dict}
        )
    if atype == "update_calendar_event":
        return AIUpdateCalendarEventPendingActionResponse.model_validate(
            {**base, "proposed_calendar_event_update": updated_dict}
        )
    if atype == "draft_message":
        return AIDraftMessagePendingActionResponse.model_validate(
            {**base, "proposed_draft_message": updated_dict}
        )
    if atype == "create_finance_transaction":
        return AICreateFinanceTransactionPendingActionResponse.model_validate(
            {**base, "proposed_finance_transaction": updated_dict}
        )
    if atype == "create_finance_bill":
        return AICreateFinanceBillPendingActionResponse.model_validate(
            {**base, "proposed_finance_bill": updated_dict}
        )
    if atype == "create_finance_subscription":
        return AICreateFinanceSubscriptionPendingActionResponse.model_validate(
            {**base, "proposed_finance_subscription": updated_dict}
        )
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="This action type does not support inline editing.",
    )


@router.get(
    "/proactive",
    response_model=ProactiveInsightsResponse,
    summary="Get evidence-based proactive intelligence insights for the authenticated user",
)
def get_proactive_insights(
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Compute evidence-based proactive observations, recommendations, and action
    suggestions strictly from owned LifeOS data and persisted privacy permissions.
    """
    return proactive_ai_service.compute_proactive_insights(db, current_user.id)


@router.post(
    "/actions/{action_id}/cancel",
    response_model=AIActionCancelResponse,
    summary="Cancel a pending AI action confirmation without executing writes",
)
def cancel_ai_action(
    action_id: str,
    payload: Optional[AIActionDecisionRequest] = Body(default=None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Cancel a persisted pending AI confirmation owned by the authenticated user.
    No domain writes occur.
    """
    _ = payload
    try:
        cancelled = ai_action_service.cancel_pending_action(
            db,
            current_user.id,
            action_id,
        )
    except AIError as exc:
        return _ai_error_json_response(exc)
    except Exception as exc:
        return _unexpected_ai_error_response(current_user.id, exc)

    return AIActionCancelResponse(
        action_id=cancelled.action_id,
        action_type=cancelled.action_type,
        status="cancelled",
    )


@router.get(
    "/conversations",
    response_model=List[AIConversationSummaryResponse],
    summary="List authenticated user's Copilot conversation threads",
)
def list_ai_conversations(
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    rows = ai_conversation_service.list_user_conversations(db, current_user.id)
    return [
        AIConversationSummaryResponse(
            id=conv.id,
            title=conv.title,
            message_count=count,
            last_message_preview=preview,
            created_at=conv.created_at,
            updated_at=conv.updated_at,
        )
        for conv, count, preview in rows
    ]


@router.post(
    "/conversations",
    response_model=AIConversationSummaryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new Copilot conversation thread",
)
def create_ai_conversation(
    payload: Optional[AIConversationCreateRequest] = Body(default=None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    conv = ai_conversation_service.create_user_conversation(
        db,
        current_user.id,
        title=payload.title if payload else None,
    )
    return AIConversationSummaryResponse(
        id=conv.id,
        title=conv.title,
        message_count=0,
        last_message_preview=None,
        created_at=conv.created_at,
        updated_at=conv.updated_at,
    )


@router.get(
    "/conversations/{conversation_id}",
    response_model=AIConversationDetailResponse,
    summary="Get a Copilot conversation thread with all messages",
)
def get_ai_conversation_detail(
    conversation_id: str,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    result = ai_conversation_service.get_user_conversation_with_messages(
        db, current_user.id, conversation_id
    )
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )
    conv, messages = result
    return AIConversationDetailResponse(
        id=conv.id,
        title=conv.title,
        created_at=conv.created_at,
        updated_at=conv.updated_at,
        messages=[
            AIMessageItemResponse(
                id=m.id,
                conversation_id=m.conversation_id,
                sender="user" if m.sender == "user" else "assistant",
                content=m.content,
                payload=ai_conversation_service.parse_message_payload(m.payload_json),
                created_at=m.created_at,
            )
            for m in messages
        ],
    )


@router.patch(
    "/conversations/{conversation_id}",
    response_model=AIConversationSummaryResponse,
    summary="Rename a Copilot conversation thread",
)
def rename_ai_conversation(
    conversation_id: str,
    payload: AIConversationUpdateRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    conv = ai_conversation_service.rename_user_conversation(
        db, current_user.id, conversation_id, payload.title
    )
    if conv is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )
    return AIConversationSummaryResponse(
        id=conv.id,
        title=conv.title,
        message_count=len(conv.messages) if conv.messages else 0,
        last_message_preview=None,
        created_at=conv.created_at,
        updated_at=conv.updated_at,
    )


@router.delete(
    "/conversations/{conversation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a single Copilot conversation thread",
)
def delete_ai_conversation(
    conversation_id: str,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    deleted = ai_conversation_service.delete_user_conversation(
        db, current_user.id, conversation_id
    )
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/conversations",
    status_code=status.HTTP_200_OK,
    summary="Clear all Copilot conversation threads for the authenticated user",
)
def clear_ai_conversations(
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    deleted_count = ai_conversation_service.clear_user_conversations(
        db, current_user.id
    )
    return {"deleted": deleted_count}


_ALLOWED_AUDIO_MIME_EXTENSIONS = {
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/mp4": "m4a",
    "audio/m4a": "m4a",
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
}
_MAX_AUDIO_BYTES = 6 * 1024 * 1024  # 6 MB


@router.post(
    "/transcribe",
    response_model=AITranscribeResponse,
    summary="Transcribe voice audio clip for LifeOS Live",
    dependencies=[Depends(_rate_limit_ai_chat)],
)
async def ai_transcribe_endpoint(
    payload: AITranscribeRequest,
    current_user: User = Depends(get_current_active_user),
):
    """
    Transcribe a short base64-encoded voice clip using Groq Whisper
    (`whisper-large-v3-turbo`) as a fallback when browser SpeechRecognition is unavailable.
    """
    groq_api_key = getattr(settings, "GROQ_API_KEY", None)
    if not groq_api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Voice transcription service is not configured.",
        )

    raw_b64 = payload.audio_base64.strip()
    if "," in raw_b64 and raw_b64.startswith("data:"):
        raw_b64 = raw_b64.split(",", 1)[1]

    try:
        audio_bytes = base64.b64decode(raw_b64, validate=True)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid base64 audio payload.",
        ) from exc

    if not audio_bytes or len(audio_bytes) > _MAX_AUDIO_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Audio clip is empty or exceeds the 6 MB limit.",
        )

    base_mime = payload.mime_type.split(";", 1)[0].strip().lower()
    ext = _ALLOWED_AUDIO_MIME_EXTENSIONS.get(base_mime, "webm")
    filename = f"voice.{ext}"
    model_name = "whisper-large-v3-turbo"

    default_domain_prompt = (
        "LifeOS personal AI assistant. Common terms: task, Python task, reminder, "
        "calendar event, meeting, reschedule, tomorrow morning, routine, habit, "
        "finance, budget, bill, draft message, team update."
    )
    resolved_language = (payload.language or "en").strip()[:12] or "en"
    resolved_prompt = (payload.prompt or default_domain_prompt).strip()[:500]
    data_fields = {
        "model": model_name,
        "response_format": "json",
        "language": resolved_language,
        "prompt": resolved_prompt,
    }

    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.post(
                "https://api.groq.com/openai/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {groq_api_key}"},
                data=data_fields,
                files={"file": (filename, audio_bytes, base_mime or "audio/webm")},
            )
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Voice transcription timed out. Please try speaking again.",
        ) from exc
    except Exception as exc:
        logger.warning(
            "Voice transcription request failed for user_id=%s: %s",
            current_user.id,
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to reach voice transcription service.",
        ) from exc

    if resp.status_code >= 400:
        logger.warning(
            "Groq Whisper returned HTTP %s for user_id=%s",
            resp.status_code,
            current_user.id,
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Voice transcription failed. Please try again.",
        )

    body = resp.json()
    transcript = str(body.get("text") or "").strip()
    return AITranscribeResponse(text=transcript, provider="groq", model=model_name)


