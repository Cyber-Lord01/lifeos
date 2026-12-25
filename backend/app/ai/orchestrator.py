import asyncio
from datetime import datetime
import logging
import math
import time
import uuid
from typing import Any, Dict, Iterable, List, Literal, Optional, Sequence, Tuple, Union

from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.ai.errors import (
    AIDisabledError,
    AIError,
    InvalidAIRequestError,
    InvalidProviderError,
    PrivacyPolicyBlockedError,
    ProviderNotConfiguredError,
    ProviderNotImplementedError,
    ProviderTimeoutError,
    ProviderUnavailableError,
)
from app.ai.instructions import build_system_instruction
from app.ai.privacy import PrivacyEngine, safe_ai_log_fields
from app.ai.provenance import mint_trusted_tool_result, verify_tool_message_provenance
from app.ai.providers.base import BaseLLMProvider
from app.ai.registry import ProviderRegistry
from app.ai.tools.executor import ToolExecutor
from app.ai.tools.handlers import handle_prepare_task_composer
from app.ai.tools.schemas import (
    MAX_ORCHESTRATION_BUDGET_SECONDS,
    MAX_PROVIDER_ROUND_TRIPS,
    MAX_TOOL_CALLS_PER_REQUEST,
    MAX_TOOL_CALLS_PER_RESPONSE,
    PrepareTaskComposerArgs,
)
from app.ai.ui_cards import (
    PRESENT_APPROVAL_PROMPT_TOOL_DEF,
    PRESENT_RECOMMENDATION_TOOL_DEF,
    UI_CARD_TOOL_NAMES,
    execute_ui_card_tool,
    is_approval_card_request,
    is_explicit_task_composer_request,
    is_recommendation_card_request,
)
from app.schemas.ai_cards import (
    AIApprovalPromptResponse,
    AIRecommendationResponse,
)
from app.ai.types import (
    AIMessage,
    AIPendingAction,
    AITaskComposerDraft,
    AIToolCall,
    AIToolChoice,
    AIToolDefinition,
    AIToolResult,
    AIUsage,
    ContextItem,
    ContextSource,
    ModelCapabilities,
    NormalizedAIRequest,
    NormalizedAIResponse,
    PrivacyEvaluationResult,
    ProviderCapabilities,
    RetryPolicy,
    RuntimePrivacyRestrictions,
    TimeoutPolicy,
    UserPrivacyPermissions,
    intersect_privacy_permissions,
    validate_conversation_messages,
)
from app.core.config import Settings, settings as default_settings
from app.services.ai_permission_service import resolve_effective_privacy_permissions
from app.services.time_utils import get_local_now
from app.services.user_preference_service import get_effective_user_timezone

logger = logging.getLogger("lifeos.ai.orchestrator")


def _accumulate_usage(usages: Sequence[AIUsage]) -> AIUsage:
    """Aggregate token usage across bounded orchestration round trips."""
    prompt_vals = [u.prompt_tokens for u in usages if u.prompt_tokens is not None]
    completion_vals = [
        u.completion_tokens for u in usages if u.completion_tokens is not None
    ]
    total_vals = [u.total_tokens for u in usages if u.total_tokens is not None]
    return AIUsage(
        prompt_tokens=sum(prompt_vals) if prompt_vals else None,
        completion_tokens=sum(completion_vals) if completion_vals else None,
        total_tokens=sum(total_vals) if total_vals else None,
    )


class AIOrchestrator:
    """
    Central FastAPI-side AI orchestration coordinator.
    Enforces feature flags, model allowlists, backend privacy policies,
    provider readiness, normalized request/response schemas, bounded
    read-only tool execution, and safe logging.
    """

    def __init__(
        self,
        *,
        app_settings: Optional[Settings] = None,
        registry: Optional[ProviderRegistry] = None,
        privacy_engine: Optional[PrivacyEngine] = None,
        tool_executor: Optional[ToolExecutor] = None,
    ):
        self._settings = app_settings or default_settings
        self._registry = registry or ProviderRegistry(self._settings)
        self._privacy = privacy_engine or PrivacyEngine()
        self._tool_executor = tool_executor or ToolExecutor()

    def list_providers(self) -> List[ProviderCapabilities]:
        return self._registry.list_providers(include_test_providers=False)

    def _bound_context_messages(self, messages: Sequence[AIMessage]) -> List[AIMessage]:
        if not messages:
            raise InvalidAIRequestError("At least one message is required.")
        if any(msg.role == "system" for msg in messages):
            raise InvalidAIRequestError(
                "System instructions are managed internally by LifeOS and cannot be supplied by caller messages."
            )

        try:
            validate_conversation_messages(messages, require_complete_exchanges=True)
        except ValueError as exc:
            raise InvalidAIRequestError(str(exc)) from None

        limit = self._settings.AI_MAX_CONTEXT_MESSAGES
        if limit <= 0:
            # Retain only the latest user turn when context window is configured to 0
            if messages[-1].role == "tool":
                raise InvalidAIRequestError(
                    "Context message limit cannot split an active tool-result exchange."
                )
            return [messages[-1]]
        if len(messages) <= limit:
            return list(messages)
        sliced = list(messages[-limit:])
        while sliced and sliced[0].role == "tool":
            sliced.pop(0)
        if not sliced:
            raise InvalidAIRequestError(
                "Context window limit is too small to preserve a complete tool-call exchange."
            )
        try:
            validate_conversation_messages(sliced, require_complete_exchanges=True)
        except ValueError as exc:
            raise InvalidAIRequestError(str(exc)) from None
        return sliced

    def _prepare_normalized_request(
        self,
        *,
        request_id: str,
        user_id: int,
        provider: BaseLLMProvider,
        model: str,
        privacy_result: PrivacyEvaluationResult,
        temperature: float,
        max_tokens: int,
        tools: Sequence[AIToolDefinition],
        tool_choice: Optional[Union[AIToolChoice, Literal["auto", "none", "required"]]],
        parallel_tool_calls: Optional[bool],
        timeout_budget_seconds: Optional[float] = None,
        user_timezone: Optional[str] = None,
        local_now_iso: Optional[str] = None,
    ) -> Tuple[NormalizedAIRequest, ModelCapabilities]:
        authorized_context_notes = (
            privacy_result.sanitized_context_notes
            if (privacy_result.sanitized_context_notes and not privacy_result.ephemeral_mode)
            else ()
        )
        system_instruction = build_system_instruction(
            context_notes=authorized_context_notes,
            available_tool_names=[tool.name for tool in tools],
            user_timezone=user_timezone,
            local_now_iso=local_now_iso,
        )
        timeout_s = float(self._settings.AI_REQUEST_TIMEOUT_SECONDS)
        if timeout_budget_seconds is not None:
            timeout_s = max(0.05, min(timeout_s, float(timeout_budget_seconds)))

        try:
            normalized_request = NormalizedAIRequest(
                request_id=request_id,
                user_id=user_id,
                provider=provider.provider_id,
                model=model,
                system_instruction=system_instruction,
                messages=list(privacy_result.sanitized_messages),
                temperature=temperature,
                max_tokens=max_tokens,
                timeout_policy=TimeoutPolicy(
                    connect_seconds=min(5.0, timeout_s),
                    read_seconds=timeout_s,
                    total_seconds=timeout_s,
                ),
                retry_policy=RetryPolicy(max_retries=self._settings.AI_MAX_RETRIES),
                tools=list(tools),
                tool_choice=tool_choice,  # type: ignore[arg-type]
                parallel_tool_calls=parallel_tool_calls,
                stream=False,
                privacy_level=privacy_result.effective_privacy_level,
                classification_certainty=privacy_result.classification_certainty,
                ephemeral_mode=privacy_result.ephemeral_mode,
                persist_conversation=privacy_result.persist_conversation,
                privacy_policy_summary=privacy_result.policy_summary,
            )
        except ValidationError as exc:
            raise InvalidAIRequestError(
                f"Invalid AI tool-calling protocol request: {exc.errors()[0].get('msg', 'validation failed')}",
                provider=provider.provider_id,
            ) from None

        model_caps = provider.get_model_capabilities(model)
        has_tool_history = any(
            msg.role == "tool" or bool(msg.tool_calls)
            for msg in normalized_request.messages
        )
        if (normalized_request.tools or has_tool_history) and not model_caps.supports_tool_calling:
            raise InvalidAIRequestError(
                f"Tool calling is not enabled for model '{model}' on provider '{provider.provider_id}'.",
                provider=provider.provider_id,
            )
        if normalized_request.tool_choice is not None and not model_caps.supports_tool_choice:
            raise InvalidAIRequestError(
                f"Tool choice is not enabled for model '{model}' on provider '{provider.provider_id}'.",
                provider=provider.provider_id,
            )
        if (
            normalized_request.parallel_tool_calls is True
            and not model_caps.supports_parallel_tool_calling
        ):
            raise InvalidAIRequestError(
                f"Parallel tool calling is conservatively disabled for model '{model}' on provider '{provider.provider_id}'.",
                provider=provider.provider_id,
            )

        return normalized_request, model_caps

    @staticmethod
    def _validate_provider_response(
        *,
        response: NormalizedAIResponse,
        request: NormalizedAIRequest,
        model_caps: ModelCapabilities,
        provider_id: str,
    ) -> None:
        if response.tool_calls:
            if not request.tools or not model_caps.supports_tool_calling:
                raise ProviderUnavailableError(
                    f"Provider '{provider_id}' returned unexpected tool calls.",
                    provider=provider_id,
                    retryable=False,
                )
            if (
                request.tool_choice is not None
                and request.tool_choice.mode == "none"
            ):
                raise ProviderUnavailableError(
                    f"Provider '{provider_id}' returned tool calls despite tool_choice='none'.",
                    provider=provider_id,
                    retryable=False,
                )
            if len(response.tool_calls) > 1 and (
                not model_caps.supports_parallel_tool_calling
                or request.parallel_tool_calls is False
            ):
                raise ProviderUnavailableError(
                    f"Provider '{provider_id}' returned multiple tool calls while parallel tool calling is disabled.",
                    provider=provider_id,
                    retryable=False,
                )

            declared_names = {tool.name for tool in request.tools}
            seen_ids = set()
            for tc in response.tool_calls:
                if tc.id in seen_ids:
                    raise ProviderUnavailableError(
                        f"Provider '{provider_id}' returned duplicate tool call IDs.",
                        provider=provider_id,
                        retryable=False,
                    )
                seen_ids.add(tc.id)
                if tc.name not in declared_names:
                    raise ProviderUnavailableError(
                        f"Provider '{provider_id}' returned an undeclared tool call.",
                        provider=provider_id,
                        retryable=False,
                    )
                if (
                    request.tool_choice is not None
                    and request.tool_choice.mode == "tool"
                    and tc.name != request.tool_choice.tool_name
                ):
                    raise ProviderUnavailableError(
                        f"Provider '{provider_id}' violated requested tool_choice.",
                        provider=provider_id,
                        retryable=False,
                    )
        else:
            if (
                isinstance(response.finish_reason, str)
                and response.finish_reason.strip().lower() == "tool_calls"
            ):
                raise ProviderUnavailableError(
                    f"Provider '{provider_id}' reported finish_reason='tool_calls' without any valid tool calls.",
                    provider=provider_id,
                    retryable=False,
                )
            if (
                request.tool_choice is not None
                and request.tool_choice.mode in ("required", "tool")
            ):
                raise ProviderUnavailableError(
                    f"Provider '{provider_id}' failed to return a required tool call.",
                    provider=provider_id,
                    retryable=False,
                )
            if not isinstance(response.content, str) or not response.content.strip():
                raise ProviderUnavailableError(
                    f"Provider '{provider_id}' returned an empty completion response.",
                    provider=provider_id,
                    retryable=False,
                )

    @staticmethod
    def _remaining_budget_seconds(deadline: float, provider_id: str) -> float:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise ProviderTimeoutError(
                "AI request exceeded the allowed orchestration time budget.",
                provider=provider_id,
            )
        return remaining

    @staticmethod
    def _build_budget_exhausted_response(
        *,
        request_id: str,
        provider_id: str,
        model: str,
        privacy_result: PrivacyEvaluationResult,
        usages: Sequence[AIUsage],
        start_time: float,
        is_mock: bool = False,
    ) -> NormalizedAIResponse:
        elapsed_ms = max(0, int((time.monotonic() - start_time) * 1000))
        return NormalizedAIResponse(
            request_id=request_id,
            provider=provider_id,
            model=model,
            content=(
                "I reached the maximum number of lookup steps before finishing this request, "
                "so I could not complete a full answer within the execution budget. "
                "Please ask a narrower question about a specific task, date range, or calendar event."
            ),
            finish_reason="length",
            usage=_accumulate_usage(usages),
            latency_ms=elapsed_ms,
            privacy_level=privacy_result.effective_privacy_level,
            privacy_sanitized=True,
            ephemeral_mode=privacy_result.ephemeral_mode,
            persisted=False,
            is_mock=is_mock,
            tool_calls=[],
        )

    async def complete_chat(
        self,
        *,
        user_id: int,
        messages: Sequence[AIMessage],
        requested_provider: Optional[str] = None,
        requested_model: Optional[str] = None,
        requested_scopes: Iterable[str] = (),
        context_items: Sequence[ContextItem] = (),
        permissions: Optional[UserPrivacyPermissions] = None,
        runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
        temperature: float = 0.4,
        max_tokens: int = 2048,
        tools: Sequence[AIToolDefinition] = (),
        tool_choice: Optional[Union[AIToolChoice, Literal["auto", "none", "required"]]] = None,
        parallel_tool_calls: Optional[bool] = None,
        db: Optional[Session] = None,
        tool_executor: Optional[ToolExecutor] = None,
        max_orchestration_budget_seconds: Optional[float] = None,
        max_provider_round_trips: int = MAX_PROVIDER_ROUND_TRIPS,
        max_tool_calls_per_request: int = MAX_TOOL_CALLS_PER_REQUEST,
        reference_utc: Optional[datetime] = None,
    ) -> NormalizedAIResponse:
        request_id = f"ai-{uuid.uuid4().hex[:16]}"
        start_time = time.monotonic()

        budget_s = float(
            MAX_ORCHESTRATION_BUDGET_SECONDS
            if max_orchestration_budget_seconds is None
            else max_orchestration_budget_seconds
        )
        if not math.isfinite(budget_s) or budget_s <= 0 or budget_s > MAX_ORCHESTRATION_BUDGET_SECONDS:
            raise InvalidAIRequestError(
                f"max_orchestration_budget_seconds must be > 0 and <= {MAX_ORCHESTRATION_BUDGET_SECONDS}."
            )
        if (
            isinstance(max_provider_round_trips, bool)
            or not isinstance(max_provider_round_trips, int)
            or max_provider_round_trips < 1
            or max_provider_round_trips > MAX_PROVIDER_ROUND_TRIPS
        ):
            raise InvalidAIRequestError(
                f"max_provider_round_trips must be an integer between 1 and {MAX_PROVIDER_ROUND_TRIPS}."
            )
        if (
            isinstance(max_tool_calls_per_request, bool)
            or not isinstance(max_tool_calls_per_request, int)
            or max_tool_calls_per_request < 0
            or max_tool_calls_per_request > MAX_TOOL_CALLS_PER_REQUEST
        ):
            raise InvalidAIRequestError(
                f"max_tool_calls_per_request must be an integer between 0 and {MAX_TOOL_CALLS_PER_REQUEST}."
            )

        deadline = start_time + budget_s
        domain_loop_enabled = db is not None
        executor = tool_executor or self._tool_executor

        if domain_loop_enabled:
            if tools:
                raise InvalidAIRequestError(
                    "Domain tool definitions are server-controlled and cannot be supplied explicitly alongside db orchestration."
                )
            if isinstance(user_id, bool) or not isinstance(user_id, int) or user_id <= 0:
                raise InvalidAIRequestError(
                    "Authenticated positive integer user_id is required."
                )
            effective_permissions = resolve_effective_privacy_permissions(
                db,
                user_id,
                runtime_restrictions=runtime_restrictions,
                runtime_permissions=permissions,
            )
        else:
            effective_permissions = intersect_privacy_permissions(
                permissions or UserPrivacyPermissions(),
                runtime_restrictions=runtime_restrictions,
            )

        # 1. AI master toggle check (disabled by default)
        if not self._settings.AI_ENABLED:
            raise AIDisabledError(
                "AI features are disabled in the current backend configuration."
            )

        bounded_messages = self._bound_context_messages(messages)

        # 2. Provider & allowlisted model resolution (never switches/downgrades silently)
        provider, model, capabilities = self._registry.resolve_selection(
            requested_provider=requested_provider,
            requested_model=requested_model,
        )

        baseline_provider = None
        default_provider_id = (self._settings.AI_DEFAULT_PROVIDER or "groq").strip().lower()
        if requested_provider is not None and provider.provider_id != default_provider_id:
            try:
                baseline_provider = self._registry.get_provider(default_provider_id)
            except InvalidProviderError:
                baseline_provider = None

        # 3. Backend-authoritative privacy classification & policy enforcement
        privacy_result = self._privacy.evaluate_request(
            provider=provider,
            app_settings=self._settings,
            permissions=effective_permissions,
            messages=bounded_messages,
            requested_scopes=requested_scopes,
            context_items=context_items,
            baseline_provider=baseline_provider,
            user_id=user_id,
        )

        # 4. Configuration & implementation readiness gates
        if not capabilities.is_configured:
            raise ProviderNotConfiguredError(
                f"Provider '{provider.provider_id}' is not configured on this server (missing API key).",
                provider=provider.provider_id,
            )

        if not capabilities.is_implemented:
            raise ProviderNotImplementedError(
                f"Provider '{provider.provider_id}' is registered in the Stage 1 foundation, but external API execution is not yet implemented.",
                provider=provider.provider_id,
            )

        # 5. Server-derived tool advertisement (when DB session is bound)
        model_caps = provider.get_model_capabilities(model)
        last_user_text = next(
            (m.content for m in reversed(bounded_messages) if m.role == "user" and isinstance(m.content, str)),
            "",
        )
        has_active_draft = "[Active Task Composer Draft" in last_user_text
        wants_task_composer = False
        wants_recommendation = False
        wants_approval_prompt = False

        if domain_loop_enabled:
            assert db is not None
            permitted_tools = executor.list_available_tools(
                db=db,
                user_id=user_id,
                ephemeral_mode=effective_permissions.ephemeral_mode,
                runtime_restrictions=runtime_restrictions,
                runtime_permissions=effective_permissions,
            )
            wants_task_composer = any(
                t.name == "prepare_task_composer" for t in permitted_tools
            ) and is_explicit_task_composer_request(
                last_user_text, has_active_draft=has_active_draft
            )
            wants_recommendation = (
                not effective_permissions.ephemeral_mode
                and not wants_task_composer
                and model_caps.supports_tool_calling
                and is_recommendation_card_request(last_user_text)
            )
            wants_approval_prompt = (
                not effective_permissions.ephemeral_mode
                and not wants_task_composer
                and not wants_recommendation
                and model_caps.supports_tool_calling
                and is_approval_card_request(last_user_text)
            )
            if permitted_tools and model_caps.supports_tool_calling:
                _read_only_names = frozenset(
                    {
                        "list_tasks",
                        "get_task",
                        "list_calendar_events",
                        "get_calendar_event",
                    }
                )
                if wants_task_composer:
                    active_tools: Sequence[AIToolDefinition] = [
                        t for t in permitted_tools if t.name == "prepare_task_composer"
                    ]
                elif wants_recommendation:
                    active_tools = [
                        *[t for t in permitted_tools if t.name in _read_only_names],
                        PRESENT_RECOMMENDATION_TOOL_DEF,
                    ]
                elif wants_approval_prompt:
                    active_tools = [
                        *[t for t in permitted_tools if t.name in _read_only_names],
                        PRESENT_APPROVAL_PROMPT_TOOL_DEF,
                    ]
                else:
                    active_tools = permitted_tools
                base_tool_choice: Optional[Union[AIToolChoice, Literal["auto", "none", "required"]]] = (
                    "auto" if model_caps.supports_tool_choice else None
                )
                base_parallel: Optional[bool] = False
                loop_round_trips = max_provider_round_trips
            elif wants_recommendation:
                active_tools = [PRESENT_RECOMMENDATION_TOOL_DEF]
                base_tool_choice = "auto" if model_caps.supports_tool_choice else None
                base_parallel = False
                loop_round_trips = max_provider_round_trips
            elif wants_approval_prompt:
                active_tools = [PRESENT_APPROVAL_PROMPT_TOOL_DEF]
                base_tool_choice = "auto" if model_caps.supports_tool_choice else None
                base_parallel = False
                loop_round_trips = max_provider_round_trips
            else:
                active_tools = ()
                base_tool_choice = None
                base_parallel = None
                loop_round_trips = 1
        else:
            active_tools = tools
            base_tool_choice = tool_choice
            base_parallel = parallel_tool_calls
            loop_round_trips = 1

        prompt_user_timezone: Optional[str] = None
        prompt_local_now_iso: Optional[str] = None
        if (
            domain_loop_enabled
            and db is not None
            and any(
                tool.name
                in (
                    "prepare_task_composer",
                    "propose_create_task",
                    "propose_create_calendar_event",
                    "propose_update_calendar_event",
                    "propose_delete_calendar_event",
                )
                for tool in active_tools
            )
        ):
            prompt_user_timezone = get_effective_user_timezone(db, user_id)
            prompt_local_now_iso = get_local_now(
                prompt_user_timezone,
                reference_utc=reference_utc,
            ).isoformat(timespec="seconds")

        conversation: List[AIMessage] = list(bounded_messages)
        usage_turns: List[AIUsage] = []
        tool_calls_executed = 0
        seen_call_ids: set[str] = set()
        last_privacy_result = privacy_result
        round_trips_used = 0
        final_response: Optional[NormalizedAIResponse] = None
        pending_action: Optional[AIPendingAction] = None
        task_composer: Optional[AITaskComposerDraft] = None
        recommendation_card: Optional[AIRecommendationResponse] = None
        approval_card: Optional[AIApprovalPromptResponse] = None
        proposal_succeeded = False
        composer_succeeded = False
        proposal_rollback_needed = False
        budget_exhausted = False

        def _rollback_uncommitted_proposal() -> None:
            nonlocal pending_action, task_composer, recommendation_card, approval_card, proposal_rollback_needed
            if proposal_rollback_needed and db is not None:
                try:
                    db.rollback()
                except Exception:
                    pass
                proposal_rollback_needed = False
            pending_action = None
            task_composer = None
            recommendation_card = None
            approval_card = None

        try:
            for round_trip in range(1, loop_round_trips + 1):
                remaining_s = self._remaining_budget_seconds(deadline, provider.provider_id)

                if round_trip == 1:
                    turn_privacy = privacy_result
                else:
                    turn_privacy = self._privacy.evaluate_request(
                        provider=provider,
                        app_settings=self._settings,
                        permissions=effective_permissions,
                        messages=conversation,
                        requested_scopes=requested_scopes,
                        context_items=context_items,
                        baseline_provider=baseline_provider,
                        user_id=user_id,
                    )
                    last_privacy_result = turn_privacy

                if domain_loop_enabled and (
                    (active_tools and tool_calls_executed >= max_tool_calls_per_request)
                    or recommendation_card is not None
                    or approval_card is not None
                ):
                    if model_caps.supports_tool_choice:
                        turn_tools: Sequence[AIToolDefinition] = active_tools
                        turn_tool_choice: Optional[Union[AIToolChoice, Literal["auto", "none", "required"]]] = "none"
                    else:
                        turn_tools = ()
                        turn_tool_choice = None
                else:
                    turn_tools = active_tools
                    turn_tool_choice = base_tool_choice

                normalized_request, resolved_caps = self._prepare_normalized_request(
                    request_id=request_id,
                    user_id=user_id,
                    provider=provider,
                    model=model,
                    privacy_result=turn_privacy,
                    temperature=temperature,
                    max_tokens=max_tokens,
                    tools=turn_tools,
                    tool_choice=turn_tool_choice,
                    parallel_tool_calls=base_parallel,
                    timeout_budget_seconds=remaining_s if domain_loop_enabled else None,
                    user_timezone=prompt_user_timezone,
                    local_now_iso=prompt_local_now_iso,
                )

                remaining_s = self._remaining_budget_seconds(deadline, provider.provider_id)
                round_trips_used = round_trip

                try:
                    if domain_loop_enabled:
                        try:
                            turn_response = await asyncio.wait_for(
                                provider.complete(normalized_request),
                                timeout=remaining_s,
                            )
                        except asyncio.TimeoutError:
                            raise ProviderTimeoutError(
                                "AI request exceeded the allowed orchestration time budget.",
                                provider=provider.provider_id,
                            ) from None
                    else:
                        turn_response = await provider.complete(normalized_request)
                except ProviderUnavailableError as exc:
                    if (
                        domain_loop_enabled
                        and tool_calls_executed > 0
                        and (turn_tool_choice == "none" or round_trip == loop_round_trips)
                        and exc.error_code == "tool_use_failed"
                    ):
                        budget_exhausted = True
                        final_response = self._build_budget_exhausted_response(
                            request_id=request_id,
                            provider_id=provider.provider_id,
                            model=model,
                            privacy_result=turn_privacy,
                            usages=usage_turns,
                            start_time=start_time,
                            is_mock=False,
                        )
                        break
                    raise

                if (
                    domain_loop_enabled
                    and turn_tool_choice == "none"
                    and turn_response.tool_calls
                ):
                    usage_turns.append(turn_response.usage)
                    budget_exhausted = True
                    final_response = self._build_budget_exhausted_response(
                        request_id=request_id,
                        provider_id=provider.provider_id,
                        model=model,
                        privacy_result=turn_privacy,
                        usages=usage_turns,
                        start_time=start_time,
                        is_mock=turn_response.is_mock,
                    )
                    break

                allow_composer_text_fallback = (
                    domain_loop_enabled
                    and wants_task_composer
                    and round_trip == 1
                    and not turn_response.tool_calls
                    and isinstance(turn_response.content, str)
                    and bool(turn_response.content.strip())
                )
                if not allow_composer_text_fallback:
                    self._validate_provider_response(
                        response=turn_response,
                        request=normalized_request,
                        model_caps=resolved_caps,
                        provider_id=provider.provider_id,
                    )
                usage_turns.append(turn_response.usage)

                if not turn_response.tool_calls:
                    final_response = turn_response
                    break

                # Stage 4.1 legacy single-turn mode returns raw tool calls to explicit caller
                if not domain_loop_enabled:
                    final_response = turn_response
                    break

                if len(turn_response.tool_calls) > MAX_TOOL_CALLS_PER_RESPONSE:
                    raise ProviderUnavailableError(
                        f"Provider '{provider.provider_id}' returned more than {MAX_TOOL_CALLS_PER_RESPONSE} tool call in a single turn.",
                        provider=provider.provider_id,
                        retryable=False,
                    )

                if tool_calls_executed >= max_tool_calls_per_request or round_trip >= loop_round_trips:
                    budget_exhausted = True
                    final_response = self._build_budget_exhausted_response(
                        request_id=request_id,
                        provider_id=provider.provider_id,
                        model=model,
                        privacy_result=turn_privacy,
                        usages=usage_turns,
                        start_time=start_time,
                        is_mock=turn_response.is_mock,
                    )
                    break

                self._remaining_budget_seconds(deadline, provider.provider_id)
                tc = turn_response.tool_calls[0]
                if tc.id in seen_call_ids:
                    raise ProviderUnavailableError(
                        f"Provider '{provider.provider_id}' reused tool call ID '{tc.id}' across turns.",
                        provider=provider.provider_id,
                        retryable=False,
                    )
                seen_call_ids.add(tc.id)

                assert db is not None
                _write_proposal_tools = (
                    "propose_create_task",
                    "propose_complete_task",
                    "propose_create_calendar_event",
                    "propose_update_calendar_event",
                    "propose_delete_calendar_event",
                )
                allow_write_error_provenance = (
                    not effective_permissions.ephemeral_mode
                    and (
                        (
                            tc.name in ("prepare_task_composer", "propose_create_task")
                            and effective_permissions.allow_tasks_write
                        )
                        or (
                            tc.name == "propose_complete_task"
                            and effective_permissions.allow_tasks_write
                            and effective_permissions.allow_tasks_context
                        )
                        or (
                            tc.name == "propose_create_calendar_event"
                            and effective_permissions.allow_calendar_write
                        )
                        or (
                            tc.name
                            in ("propose_update_calendar_event", "propose_delete_calendar_event")
                            and effective_permissions.allow_calendar_write
                            and effective_permissions.allow_calendar_context
                        )
                    )
                )
                error_provenance_source = (
                    ContextSource.CALENDAR_WRITE
                    if tc.name
                    in (
                        "propose_create_calendar_event",
                        "propose_update_calendar_event",
                        "propose_delete_calendar_event",
                    )
                    else ContextSource.TASKS_WRITE
                )

                def _build_backend_error_tool_result(
                    error_content: Dict[str, Any],
                ) -> AIToolResult:
                    if allow_write_error_provenance:
                        return mint_trusted_tool_result(
                            user_id=user_id,
                            source=error_provenance_source,
                            tool_call_id=tc.id,
                            tool_name=tc.name,
                            content=error_content,
                            is_error=True,
                        )
                    return AIToolResult(
                        tool_call_id=tc.id,
                        name=tc.name,
                        content=error_content,
                        is_error=True,
                    )

                duplicate_proposal_blocked = False
                duplicate_composer_blocked = False
                if tc.name == "prepare_task_composer" and composer_succeeded:
                    duplicate_composer_blocked = True
                    tool_result = _build_backend_error_tool_result(
                        {
                            "error": True,
                            "error_code": "duplicate_task_composer_blocked",
                            "message": (
                                "Only one Task Composer draft may be prepared per chat request. "
                                "A draft is already ready; respond to the user describing that single draft "
                                "instead of calling prepare_task_composer again."
                            ),
                        }
                    )
                elif tc.name in _write_proposal_tools and proposal_succeeded:
                    duplicate_proposal_blocked = True
                    if tc.name in (
                        "propose_create_calendar_event",
                        "propose_update_calendar_event",
                        "propose_delete_calendar_event",
                    ):
                        tool_result = _build_backend_error_tool_result(
                            {
                                "error": True,
                                "error_code": "duplicate_calendar_proposal_blocked",
                                "message": (
                                    "Only one proposal may be created per chat request. "
                                    "A pending proposal has already been prepared; respond to the user "
                                    "describing that single pending proposal instead of calling a proposal tool again."
                                ),
                            }
                        )
                    else:
                        tool_result = _build_backend_error_tool_result(
                            {
                                "error": True,
                                "error_code": "duplicate_task_proposal_blocked",
                                "message": (
                                    "Only one task proposal may be created per chat request. "
                                    "A pending task proposal has already been prepared; respond to the user "
                                    "describing that single pending proposal instead of calling a task proposal tool again."
                                ),
                            }
                        )
                else:
                    if tc.name in UI_CARD_TOOL_NAMES:
                        tool_result = execute_ui_card_tool(tc, user_id=user_id)
                    else:
                        try:
                            tool_result = executor.execute(
                                db=db,
                                user_id=user_id,
                                tool_call=tc,
                                ephemeral_mode=effective_permissions.ephemeral_mode,
                                runtime_restrictions=runtime_restrictions,
                                runtime_permissions=effective_permissions,
                                reference_utc=reference_utc,
                                commit_writes=False,
                            )
                        except PrivacyPolicyBlockedError:
                            raise
                        except InvalidAIRequestError:
                            tool_result = _build_backend_error_tool_result(
                                {
                                    "found": False,
                                    "error": True,
                                    "error_code": "invalid_tool_arguments",
                                    "message": (
                                        "Invalid or unsupported tool arguments. Retry using only the declared schema fields, "
                                        "YYYY-MM-DD dates or supported presets, and list limit <= 25."
                                    ),
                                }
                            )

                self._remaining_budget_seconds(deadline, provider.provider_id)

                tool_msg = tool_result.to_message()
                prov = verify_tool_message_provenance(
                    tool_msg,
                    expected_user_id=user_id,
                    pending_calls={tc.id: tc},
                )
                if not tool_result.is_error and prov is None:
                    raise PrivacyPolicyBlockedError(
                        "Domain tool output lacked required cryptographic provenance.",
                        provider=provider.provider_id,
                    )

                if (
                    tc.name == "prepare_task_composer"
                    and not duplicate_composer_blocked
                    and not tool_result.is_error
                ):
                    candidate_composer = getattr(tool_result, "_task_composer", None)
                    if not isinstance(candidate_composer, AITaskComposerDraft):
                        raise AIError(
                            "Task Composer did not produce a valid draft payload.",
                            error_code="composer_generation_failed",
                            http_status=500,
                            retryable=False,
                        )
                    task_composer = candidate_composer
                    composer_succeeded = True
                elif (
                    tc.name in _write_proposal_tools
                    and not duplicate_proposal_blocked
                    and not tool_result.is_error
                ):
                    candidate_pending = getattr(tool_result, "_pending_action", None)
                    if not isinstance(candidate_pending, AIPendingAction):
                        raise AIError(
                            "Proposal did not produce a valid pending confirmation.",
                            error_code="proposal_persistence_failed",
                            http_status=500,
                            retryable=False,
                        )
                    pending_action = candidate_pending
                    proposal_succeeded = True
                    proposal_rollback_needed = True
                elif tc.name == "present_recommendation" and not tool_result.is_error:
                    candidate_rec = getattr(tool_result, "_recommendation", None)
                    if isinstance(candidate_rec, AIRecommendationResponse):
                        recommendation_card = candidate_rec
                elif tc.name == "present_approval_prompt" and not tool_result.is_error:
                    candidate_apr = getattr(tool_result, "_approval_prompt", None)
                    if isinstance(candidate_apr, AIApprovalPromptResponse):
                        approval_card = candidate_apr

                tool_calls_executed += 1
                conversation.append(
                    AIMessage(
                        role="assistant",
                        content=turn_response.content if isinstance(turn_response.content, str) and turn_response.content.strip() else None,
                        tool_calls=[tc],
                    )
                )
                conversation.append(tool_msg)

            if final_response is None:
                budget_exhausted = True
                final_response = self._build_budget_exhausted_response(
                    request_id=request_id,
                    provider_id=provider.provider_id,
                    model=model,
                    privacy_result=last_privacy_result,
                    usages=usage_turns,
                    start_time=start_time,
                    is_mock=False,
                )

            if budget_exhausted:
                _rollback_uncommitted_proposal()
            elif domain_loop_enabled and pending_action is not None:
                if (
                    final_response.tool_calls
                    or final_response.content is None
                    or not final_response.content.strip()
                ):
                    _rollback_uncommitted_proposal()
                    raise ProviderUnavailableError(
                        "AI assistant did not produce a valid completion for the task proposal.",
                        provider=provider.provider_id,
                        retryable=False,
                    )
                try:
                    db.commit()
                    proposal_rollback_needed = False
                except SQLAlchemyError:
                    _rollback_uncommitted_proposal()
                    raise AIError(
                        "Task proposal could not be persisted safely.",
                        error_code="proposal_persistence_failed",
                        http_status=500,
                        retryable=False,
                    ) from None
                final_response.pending_action = pending_action
            elif domain_loop_enabled and task_composer is not None:
                if (
                    final_response.tool_calls
                    or final_response.content is None
                    or not final_response.content.strip()
                ):
                    _rollback_uncommitted_proposal()
                    raise ProviderUnavailableError(
                        "AI assistant did not produce a valid completion for the task composer.",
                        provider=provider.provider_id,
                        retryable=False,
                    )
                final_response.task_composer = task_composer
            elif (
                domain_loop_enabled
                and wants_task_composer
                and task_composer is None
                and pending_action is None
                and not budget_exhausted
                and db is not None
                and not final_response.tool_calls
            ):
                fallback_composer_res = handle_prepare_task_composer(
                    db,
                    user_id,
                    PrepareTaskComposerArgs(),
                    effective_timezone=prompt_user_timezone or "UTC",
                    reference_utc=reference_utc,
                )
                fallback_draft = fallback_composer_res.get("task_composer")
                if isinstance(fallback_draft, dict):
                    final_response.task_composer = AITaskComposerDraft.model_validate(
                        fallback_draft
                    )

            if not budget_exhausted and final_response is not None:
                if recommendation_card is not None:
                    final_response.recommendation = recommendation_card
                if approval_card is not None:
                    final_response.approval_prompt = approval_card
        except asyncio.CancelledError:
            _rollback_uncommitted_proposal()
            elapsed_ms = max(0, int((time.monotonic() - start_time) * 1000))
            log_payload = {
                **safe_ai_log_fields(
                    request_id=request_id,
                    user_id=user_id,
                    provider=provider.provider_id,
                    model=model,
                    privacy_level=last_privacy_result.effective_privacy_level,
                    classification_certainty=last_privacy_result.classification_certainty,
                    ephemeral_mode=last_privacy_result.ephemeral_mode,
                    sources=last_privacy_result.sources_evaluated,
                    status="cancelled",
                    latency_ms=elapsed_ms,
                ),
                "round_trips": round_trips_used,
                "tool_calls_executed": tool_calls_executed,
            }
            logger.info("AI request cancelled: %s", log_payload)
            raise
        except AIError as exc:
            _rollback_uncommitted_proposal()
            elapsed_ms = max(0, int((time.monotonic() - start_time) * 1000))
            log_payload = {
                **safe_ai_log_fields(
                    request_id=request_id,
                    user_id=user_id,
                    provider=provider.provider_id,
                    model=model,
                    privacy_level=last_privacy_result.effective_privacy_level,
                    classification_certainty=last_privacy_result.classification_certainty,
                    ephemeral_mode=last_privacy_result.ephemeral_mode,
                    sources=last_privacy_result.sources_evaluated,
                    status="error",
                    error_code=exc.error_code,
                    error_type=type(exc).__name__,
                    latency_ms=elapsed_ms,
                ),
                "round_trips": round_trips_used,
                "tool_calls_executed": tool_calls_executed,
            }
            logger.warning("AI request rejected/failed: %s", log_payload)
            raise
        except Exception as exc:
            _rollback_uncommitted_proposal()
            elapsed_ms = max(0, int((time.monotonic() - start_time) * 1000))
            log_payload = {
                **safe_ai_log_fields(
                    request_id=request_id,
                    user_id=user_id,
                    provider=provider.provider_id,
                    model=model,
                    privacy_level=last_privacy_result.effective_privacy_level,
                    classification_certainty=last_privacy_result.classification_certainty,
                    ephemeral_mode=last_privacy_result.ephemeral_mode,
                    sources=last_privacy_result.sources_evaluated,
                    status="error",
                    error_code="provider_unavailable",
                    error_type=type(exc).__name__,
                    latency_ms=elapsed_ms,
                ),
                "round_trips": round_trips_used,
                "tool_calls_executed": tool_calls_executed,
            }
            logger.warning("AI provider raised unexpected exception: %s", log_payload)
            raise ProviderUnavailableError(
                f"Provider '{provider.provider_id}' failed due to an unexpected internal error.",
                provider=provider.provider_id,
            ) from None

        if domain_loop_enabled:
            final_response.usage = _accumulate_usage(usage_turns)
            final_response.latency_ms = max(0, int((time.monotonic() - start_time) * 1000))

        if last_privacy_result.ephemeral_mode:
            final_response.ephemeral_mode = True
            final_response.persisted = False

        elapsed_ms = max(0, int((time.monotonic() - start_time) * 1000))
        completed_log = {
            **safe_ai_log_fields(
                request_id=request_id,
                user_id=user_id,
                provider=provider.provider_id,
                model=model,
                privacy_level=last_privacy_result.effective_privacy_level,
                classification_certainty=last_privacy_result.classification_certainty,
                ephemeral_mode=last_privacy_result.ephemeral_mode,
                sources=last_privacy_result.sources_evaluated,
                status="ok",
                latency_ms=elapsed_ms,
                total_tokens=final_response.usage.total_tokens,
            ),
            "round_trips": round_trips_used,
            "tool_calls_executed": tool_calls_executed,
        }
        logger.info("AI request completed: %s", completed_log)
        return final_response
