import logging
import time
import uuid
from typing import Iterable, List, Literal, Optional, Sequence, Tuple, Union

from pydantic import ValidationError

from app.ai.errors import (
    AIDisabledError,
    AIError,
    InvalidAIRequestError,
    InvalidProviderError,
    ProviderNotConfiguredError,
    ProviderNotImplementedError,
    ProviderUnavailableError,
)
from app.ai.instructions import build_system_instruction
from app.ai.privacy import PrivacyEngine, safe_ai_log_fields
from app.ai.providers.base import BaseLLMProvider
from app.ai.registry import ProviderRegistry
from app.ai.types import (
    AIMessage,
    AIToolChoice,
    AIToolDefinition,
    ContextItem,
    ModelCapabilities,
    NormalizedAIRequest,
    NormalizedAIResponse,
    PrivacyEvaluationResult,
    ProviderCapabilities,
    RetryPolicy,
    TimeoutPolicy,
    UserPrivacyPermissions,
    validate_conversation_messages,
)
from app.core.config import Settings, settings as default_settings

logger = logging.getLogger("lifeos.ai.orchestrator")


class AIOrchestrator:
    """
    Central FastAPI-side AI orchestration coordinator.
    Enforces feature flags, model allowlists, backend privacy policies,
    provider readiness, normalized request/response schemas, and safe logging.
    """

    def __init__(
        self,
        *,
        app_settings: Optional[Settings] = None,
        registry: Optional[ProviderRegistry] = None,
        privacy_engine: Optional[PrivacyEngine] = None,
    ):
        self._settings = app_settings or default_settings
        self._registry = registry or ProviderRegistry(self._settings)
        self._privacy = privacy_engine or PrivacyEngine()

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
    ) -> Tuple[NormalizedAIRequest, ModelCapabilities]:
        authorized_context_notes = (
            privacy_result.sanitized_context_notes
            if (privacy_result.sanitized_context_notes and not privacy_result.ephemeral_mode)
            else ()
        )
        system_instruction = build_system_instruction(
            context_notes=authorized_context_notes
        )
        timeout_s = float(self._settings.AI_REQUEST_TIMEOUT_SECONDS)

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
        temperature: float = 0.4,
        max_tokens: int = 2048,
        tools: Sequence[AIToolDefinition] = (),
        tool_choice: Optional[Union[AIToolChoice, Literal["auto", "none", "required"]]] = None,
        parallel_tool_calls: Optional[bool] = None,
    ) -> NormalizedAIResponse:
        request_id = f"ai-{uuid.uuid4().hex[:16]}"
        start_time = time.monotonic()
        effective_permissions = permissions or UserPrivacyPermissions()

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

        # 5. Model-specific tool capability checks & normalized request validation
        normalized_request, model_caps = self._prepare_normalized_request(
            request_id=request_id,
            user_id=user_id,
            provider=provider,
            model=model,
            privacy_result=privacy_result,
            temperature=temperature,
            max_tokens=max_tokens,
            tools=tools,
            tool_choice=tool_choice,
            parallel_tool_calls=parallel_tool_calls,
        )

        try:
            response = await provider.complete(normalized_request)
            self._validate_provider_response(
                response=response,
                request=normalized_request,
                model_caps=model_caps,
                provider_id=provider.provider_id,
            )
        except AIError as exc:
            elapsed_ms = max(0, int((time.monotonic() - start_time) * 1000))
            logger.warning(
                "AI request rejected/failed: %s",
                safe_ai_log_fields(
                    request_id=request_id,
                    user_id=user_id,
                    provider=provider.provider_id,
                    model=model,
                    privacy_level=privacy_result.effective_privacy_level,
                    classification_certainty=privacy_result.classification_certainty,
                    ephemeral_mode=privacy_result.ephemeral_mode,
                    sources=privacy_result.sources_evaluated,
                    status="error",
                    error_code=exc.error_code,
                    error_type=type(exc).__name__,
                    latency_ms=elapsed_ms,
                ),
            )
            raise
        except Exception as exc:
            elapsed_ms = max(0, int((time.monotonic() - start_time) * 1000))
            logger.warning(
                "AI provider raised unexpected exception: %s",
                safe_ai_log_fields(
                    request_id=request_id,
                    user_id=user_id,
                    provider=provider.provider_id,
                    model=model,
                    privacy_level=privacy_result.effective_privacy_level,
                    classification_certainty=privacy_result.classification_certainty,
                    ephemeral_mode=privacy_result.ephemeral_mode,
                    sources=privacy_result.sources_evaluated,
                    status="error",
                    error_code="provider_unavailable",
                    error_type=type(exc).__name__,
                    latency_ms=elapsed_ms,
                ),
            )
            raise ProviderUnavailableError(
                f"Provider '{provider.provider_id}' failed due to an unexpected internal error.",
                provider=provider.provider_id,
            ) from None

        if privacy_result.ephemeral_mode:
            response.ephemeral_mode = True
            response.persisted = False

        elapsed_ms = max(0, int((time.monotonic() - start_time) * 1000))
        logger.info(
            "AI request completed: %s",
            safe_ai_log_fields(
                request_id=request_id,
                user_id=user_id,
                provider=provider.provider_id,
                model=model,
                privacy_level=privacy_result.effective_privacy_level,
                classification_certainty=privacy_result.classification_certainty,
                ephemeral_mode=privacy_result.ephemeral_mode,
                sources=privacy_result.sources_evaluated,
                status="ok",
                latency_ms=elapsed_ms,
                total_tokens=response.usage.total_tokens,
            ),
        )
        return response
