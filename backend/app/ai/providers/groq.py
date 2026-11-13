import asyncio
import json
import re
import time
from typing import Any, Dict, List, Optional, Set, Tuple

import httpx
from pydantic import ValidationError

from app.ai.errors import (
    AIError,
    InvalidAIRequestError,
    ModelNotAllowedError,
    ProviderAuthError,
    ProviderNotConfiguredError,
    ProviderTimeoutError,
    ProviderUnavailableError,
    RateLimitError,
)
from app.ai.instructions import (
    build_chat_messages,
    serialize_tool_choice,
    serialize_tool_definition,
)
from app.ai.providers.base import BaseLLMProvider, compute_retry_delay
from app.ai.types import (
    AIToolCall,
    AIUsage,
    ModelCapabilities,
    NormalizedAIRequest,
    NormalizedAIResponse,
    PrivacyLevel,
    ProviderPrivacyProfile,
    RetryPolicy,
    ZDRVerificationState,
    validate_conversation_messages,
)
from app.core.config import Settings, settings as default_settings

GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions"

_MODEL_UNAVAILABLE_ERROR_CODES = frozenset(
    {"model_decommissioned", "model_not_found"}
)
_SPECIFIC_GROQ_ERROR_CODES = frozenset(
    {
        "tool_use_failed",
        *_MODEL_UNAVAILABLE_ERROR_CODES,
        "context_length_exceeded",
    }
)
_GROQ_TOOL_CALL_ID_PATTERN = re.compile(r"^[^\s\x00-\x1f\x7f]{1,128}$")

_GROQ_MODEL_CAPABILITIES: Dict[str, ModelCapabilities] = {
    "openai/gpt-oss-20b": ModelCapabilities(
        model_id="openai/gpt-oss-20b",
        supports_tool_calling=True,
        supports_parallel_tool_calling=False,
        supports_tool_choice=True,
        supports_streaming=False,
        supports_json_mode=False,
        capability_note=(
            "Local function calling and tool_choice are enabled for openai/gpt-oss-20b. "
            "Parallel tool calling is conservatively disabled pending independent verification."
        ),
    ),
    "openai/gpt-oss-120b": ModelCapabilities(
        model_id="openai/gpt-oss-120b",
        supports_tool_calling=False,
        supports_parallel_tool_calling=False,
        supports_tool_choice=False,
        supports_streaming=False,
        supports_json_mode=False,
        capability_note=(
            "Tool calling is disabled for openai/gpt-oss-120b; "
            "other models do not automatically inherit openai/gpt-oss-20b capabilities."
        ),
    ),
    "qwen/qwen3.8-27b": ModelCapabilities(
        model_id="qwen/qwen3.8-27b",
        supports_tool_calling=False,
        supports_parallel_tool_calling=False,
        supports_tool_choice=False,
        supports_streaming=False,
        supports_json_mode=False,
        capability_note=(
            "Tool calling is disabled for qwen/qwen3.8-27b; "
            "other models do not automatically inherit openai/gpt-oss-20b capabilities."
        ),
    ),
}


def _reject_json_constant(constant: str) -> Any:
    raise ValueError(f"Unsupported non-standard JSON constant: {constant}")


def _strict_object_pairs_hook(pairs: List[Tuple[str, Any]]) -> Dict[str, Any]:
    obj: Dict[str, Any] = {}
    for key, val in pairs:
        if key in obj:
            raise ValueError(f"Duplicate JSON object key: {key}")
        obj[key] = val
    return obj


def _decode_tool_arguments(raw_arguments: Any) -> Dict[str, Any]:
    if not isinstance(raw_arguments, str):
        raise ValueError("Tool call arguments must be a JSON-encoded string.")
    if not raw_arguments.strip():
        raise ValueError("Tool call arguments string cannot be empty.")
    decoded = json.loads(
        raw_arguments,
        parse_constant=_reject_json_constant,
        object_pairs_hook=_strict_object_pairs_hook,
    )
    if not isinstance(decoded, dict):
        raise ValueError("Tool call arguments must decode to a JSON object.")
    return decoded


def _parse_retry_after(header_value: Optional[str]) -> Optional[int]:
    """
    Parse an integer Retry-After header cleanly without failing on malformed values.
    """
    if not header_value:
        return None
    stripped = header_value.strip()
    if not stripped.isdigit():
        return None
    value = int(stripped)
    return value if value >= 0 else None


def _extract_groq_error_code(response: httpx.Response) -> Optional[str]:
    """
    Extract only standardized machine error codes (never raw provider text)
    from a Groq JSON error response.
    """
    try:
        data = response.json()
    except (ValueError, TypeError):
        return None
    if not isinstance(data, dict):
        return None
    error_obj = data.get("error")
    if not isinstance(error_obj, dict):
        return None
    candidates: List[str] = []
    for key in ("code", "type"):
        candidate = error_obj.get(key)
        if isinstance(candidate, str):
            cleaned = candidate.strip().lower()
            if cleaned:
                candidates.append(cleaned)
    for code in candidates:
        if code in _SPECIFIC_GROQ_ERROR_CODES:
            return code
    return candidates[0] if candidates else None


def _safe_non_negative_int(value: Any) -> Optional[int]:
    if isinstance(value, bool):
        return None
    if isinstance(value, int) and value >= 0:
        return value
    return None


class GroqProvider(BaseLLMProvider):
    """
    Primary AI provider adapter for Groq OpenAI-compatible Chat Completions.
    Supports local function calling on openai/gpt-oss-20b without provider fallback,
    built-in Groq execution tools, or exposed internal reasoning.
    """

    provider_id = "groq"
    display_name = "Groq (Primary)"
    role = "primary"
    is_production_provider = True
    is_implemented = True
    supports_streaming = False
    supports_tool_calling = True
    supports_parallel_tool_calling = False
    supports_tool_choice = True
    supports_json_mode = False
    default_model = "openai/gpt-oss-20b"
    allowed_models: List[str] = [
        "openai/gpt-oss-20b",
        "openai/gpt-oss-120b",
        "qwen/qwen3.8-27b",
    ]

    def __init__(self, app_settings: Optional[Settings] = None):
        self._app_settings = app_settings or default_settings

    def get_model_capabilities(self, model: str) -> ModelCapabilities:
        known = _GROQ_MODEL_CAPABILITIES.get(model)
        if known is not None:
            return known.model_copy(deep=True)
        return ModelCapabilities(
            model_id=model,
            supports_tool_calling=False,
            supports_parallel_tool_calling=False,
            supports_tool_choice=False,
            supports_streaming=False,
            supports_json_mode=False,
            capability_note=(
                f"Tool calling is not enabled for model '{model}'; "
                "models do not automatically inherit openai/gpt-oss-20b capabilities."
            ),
        )

    def is_configured(self, app_settings: Settings) -> bool:
        return bool(app_settings.GROQ_API_KEY)

    def build_privacy_profile(self, app_settings: Settings) -> ProviderPrivacyProfile:
        zdr_flag = bool(app_settings.GROQ_ZDR_ENABLED)
        return ProviderPrivacyProfile(
            # Unverified local flags never unlock Level 3 sensitive financial context
            max_allowed_privacy_level=PrivacyLevel.PERSONAL,
            configured_zdr_flag=zdr_flag,
            zdr_verification_state=(
                ZDRVerificationState.CONFIGURED_UNVERIFIED
                if zdr_flag
                else ZDRVerificationState.NOT_ENABLED
            ),
            # Enabling GROQ_ZDR_ENABLED never proves account-level ZDR in Groq Console.
            provider_account_zdr_verified=False,
            configured_tier=None,
            routing_zdr_requested=False,
            routing_enforces_zdr=False,
            trains_on_data_under_current_tier=False,
            allows_personal_context=True,
            allows_minimized_finance_context=False,
            allows_raw_financial_records=False,
            policy_note=(
                "GROQ_ZDR_ENABLED=true configured locally (unverified against Groq Console); "
                "default Groq API prohibits training, but Level 3 sensitive financial context remains blocked without verified account-level ZDR."
                if zdr_flag
                else "Standard Groq policy prohibits model training, but temporary error/abuse retention up to 30 days applies without Console ZDR; Level 3 sensitive context is blocked."
            ),
        )

    def _validate_request(self, request: NormalizedAIRequest) -> str:
        api_key = self._app_settings.GROQ_API_KEY
        if not api_key:
            raise ProviderNotConfiguredError(
                "Groq provider is not configured on this server (missing API key).",
                provider=self.provider_id,
            )
        if request.stream:
            raise InvalidAIRequestError(
                "Streaming is not enabled for Groq.",
                provider=self.provider_id,
            )
        if not request.messages:
            raise InvalidAIRequestError(
                "At least one message is required.",
                provider=self.provider_id,
            )
        try:
            validate_conversation_messages(
                request.messages,
                require_complete_exchanges=True,
            )
        except ValueError as exc:
            raise InvalidAIRequestError(
                str(exc),
                provider=self.provider_id,
            ) from None

        if request.model not in self.allowed_models:
            raise ModelNotAllowedError(
                f"Model '{request.model}' is not allowlisted for provider '{self.provider_id}'.",
                provider=self.provider_id,
            )

        model_caps = self.get_model_capabilities(request.model)
        has_tool_history = any(
            msg.role == "tool" or bool(msg.tool_calls)
            for msg in request.messages
        )
        if (request.tools or has_tool_history) and not model_caps.supports_tool_calling:
            raise InvalidAIRequestError(
                f"Tool calling is not enabled for Groq model '{request.model}'.",
                provider=self.provider_id,
            )

        declared_names = set()
        for tool in request.tools:
            if tool.name in declared_names:
                raise InvalidAIRequestError(
                    f"Duplicate tool definition '{tool.name}'.",
                    provider=self.provider_id,
                )
            declared_names.add(tool.name)

        if request.tool_choice is not None:
            if not model_caps.supports_tool_choice:
                raise InvalidAIRequestError(
                    f"Tool choice is not enabled for Groq model '{request.model}'.",
                    provider=self.provider_id,
                )
            if not request.tools:
                raise InvalidAIRequestError(
                    "tool_choice requires at least one declared tool.",
                    provider=self.provider_id,
                )
            if (
                request.tool_choice.mode == "tool"
                and request.tool_choice.tool_name not in declared_names
            ):
                raise InvalidAIRequestError(
                    f"tool_choice references undeclared tool '{request.tool_choice.tool_name}'.",
                    provider=self.provider_id,
                )

        if (
            request.parallel_tool_calls is True
            and not model_caps.supports_parallel_tool_calling
        ):
            raise InvalidAIRequestError(
                f"Parallel tool calling is conservatively disabled for Groq model '{request.model}'.",
                provider=self.provider_id,
            )

        # Defense-in-depth enforcement even when called outside AIOrchestrator
        self.validate_privacy(
            request.privacy_level,
            self._app_settings,
            ephemeral_mode=request.ephemeral_mode,
        )
        return api_key

    def _build_payload(self, request: NormalizedAIRequest) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "model": request.model,
            "messages": build_chat_messages(request),
            "temperature": request.temperature,
            "max_completion_tokens": request.max_tokens,
            "stream": False,
        }
        if request.tools:
            payload["tools"] = [
                serialize_tool_definition(tool) for tool in request.tools
            ]
            model_caps = self.get_model_capabilities(request.model)
            if not model_caps.supports_parallel_tool_calling:
                payload["parallel_tool_calls"] = False
            elif request.parallel_tool_calls is not None:
                payload["parallel_tool_calls"] = request.parallel_tool_calls
            if request.tool_choice is not None:
                payload["tool_choice"] = serialize_tool_choice(request.tool_choice)
        return payload

    def _map_http_error(
        self, response: httpx.Response, request: NormalizedAIRequest
    ) -> AIError:
        status = response.status_code

        if status in (401, 403):
            return ProviderAuthError(
                "Groq authentication failed or server API key was rejected.",
                provider=self.provider_id,
            )

        if status == 429:
            retry_after = _parse_retry_after(response.headers.get("Retry-After"))
            return RateLimitError(
                "Groq rate limit exceeded. Please retry later.",
                provider=self.provider_id,
                retry_after_seconds=retry_after,
            )

        if status in (400, 404, 422):
            error_code = _extract_groq_error_code(response)
            if error_code in _MODEL_UNAVAILABLE_ERROR_CODES:
                return ProviderUnavailableError(
                    f"Configured Groq model '{request.model}' is unavailable or decommissioned.",
                    provider=self.provider_id,
                    retryable=False,
                )
            if error_code == "tool_use_failed":
                return ProviderUnavailableError(
                    "Groq failed to generate a valid tool call.",
                    provider=self.provider_id,
                    error_code="tool_use_failed",
                    retryable=False,
                )
            if error_code == "context_length_exceeded":
                return InvalidAIRequestError(
                    "Request exceeds Groq model context limits.",
                    provider=self.provider_id,
                )
            return InvalidAIRequestError(
                "Groq rejected the chat completion request.",
                provider=self.provider_id,
            )

        if status == 413:
            return InvalidAIRequestError(
                "Request exceeds Groq payload size limits.",
                provider=self.provider_id,
            )

        if status in (500, 502, 503, 504):
            return ProviderUnavailableError(
                "Groq API service is temporarily unavailable.",
                provider=self.provider_id,
                retryable=status in request.retry_policy.retry_on_statuses,
            )

        return ProviderUnavailableError(
            f"Groq API returned unexpected HTTP {status}.",
            provider=self.provider_id,
            retryable=False,
        )

    def _parse_single_tool_call(
        self,
        raw_entry: Any,
        *,
        request: NormalizedAIRequest,
        declared_names: Set[str],
        seen_ids: Set[str],
    ) -> AIToolCall:
        if not isinstance(raw_entry, dict):
            raise ProviderUnavailableError(
                "Groq returned a malformed tool call entry.",
                provider=self.provider_id,
                retryable=False,
            )
        if raw_entry.get("type") != "function":
            raise ProviderUnavailableError(
                "Groq returned an unsupported tool call type.",
                provider=self.provider_id,
                retryable=False,
            )

        call_id = raw_entry.get("id")
        if not isinstance(call_id, str) or not _GROQ_TOOL_CALL_ID_PATTERN.match(call_id):
            raise ProviderUnavailableError(
                "Groq returned a tool call without a valid id.",
                provider=self.provider_id,
                retryable=False,
            )
        if call_id in seen_ids:
            raise ProviderUnavailableError(
                "Groq returned duplicate tool call IDs.",
                provider=self.provider_id,
                retryable=False,
            )

        function_obj = raw_entry.get("function")
        if not isinstance(function_obj, dict):
            raise ProviderUnavailableError(
                "Groq returned a tool call without a valid function payload.",
                provider=self.provider_id,
                retryable=False,
            )

        tool_name = function_obj.get("name")
        if not isinstance(tool_name, str) or tool_name not in declared_names:
            raise ProviderUnavailableError(
                "Groq returned an undeclared or invalid tool call name.",
                provider=self.provider_id,
                retryable=False,
            )
        if (
            request.tool_choice is not None
            and request.tool_choice.mode == "tool"
            and tool_name != request.tool_choice.tool_name
        ):
            raise ProviderUnavailableError(
                "Groq returned a tool call that violated the requested tool_choice.",
                provider=self.provider_id,
                retryable=False,
            )

        try:
            decoded_args = _decode_tool_arguments(function_obj.get("arguments"))
            return AIToolCall(
                id=call_id,
                name=tool_name,
                arguments=decoded_args,
            )
        except (ValueError, ValidationError):
            raise ProviderUnavailableError(
                "Groq returned malformed tool call arguments.",
                provider=self.provider_id,
                retryable=False,
            ) from None

    def _parse_tool_calls(
        self,
        raw_tool_calls: Any,
        request: NormalizedAIRequest,
    ) -> List[AIToolCall]:
        if raw_tool_calls is None:
            return []
        if not isinstance(raw_tool_calls, list):
            raise ProviderUnavailableError(
                "Groq returned an invalid tool_calls structure.",
                provider=self.provider_id,
                retryable=False,
            )
        if not raw_tool_calls:
            return []

        model_caps = self.get_model_capabilities(request.model)
        if not request.tools or not model_caps.supports_tool_calling:
            raise ProviderUnavailableError(
                "Groq returned unexpected tool calls when tools were not enabled.",
                provider=self.provider_id,
                retryable=False,
            )
        if request.tool_choice is not None and request.tool_choice.mode == "none":
            raise ProviderUnavailableError(
                "Groq returned tool calls despite tool_choice='none'.",
                provider=self.provider_id,
                retryable=False,
            )

        declared_names = {tool.name for tool in request.tools}
        parsed_calls: List[AIToolCall] = []
        seen_ids: Set[str] = set()

        for raw_entry in raw_tool_calls:
            tool_call = self._parse_single_tool_call(
                raw_entry,
                request=request,
                declared_names=declared_names,
                seen_ids=seen_ids,
            )
            seen_ids.add(tool_call.id)
            parsed_calls.append(tool_call)

        if len(parsed_calls) > 1 and (
            not model_caps.supports_parallel_tool_calling
            or request.parallel_tool_calls is False
        ):
            raise ProviderUnavailableError(
                "Groq returned multiple tool calls while parallel tool calling is disabled.",
                provider=self.provider_id,
                retryable=False,
            )

        return parsed_calls

    def _parse_success_response(
        self,
        response: httpx.Response,
        request: NormalizedAIRequest,
        latency_ms: int,
    ) -> NormalizedAIResponse:
        try:
            data = response.json()
        except (ValueError, TypeError):
            raise ProviderUnavailableError(
                "Groq returned a malformed response payload.",
                provider=self.provider_id,
                retryable=False,
            ) from None

        if not isinstance(data, dict):
            raise ProviderUnavailableError(
                "Groq returned an unexpected response structure.",
                provider=self.provider_id,
                retryable=False,
            )

        choices = data.get("choices")
        if not isinstance(choices, list) or not choices:
            raise ProviderUnavailableError(
                "Groq returned no completion choices.",
                provider=self.provider_id,
                retryable=False,
            )

        first_choice = choices[0]
        if not isinstance(first_choice, dict):
            raise ProviderUnavailableError(
                "Groq returned an invalid completion choice.",
                provider=self.provider_id,
                retryable=False,
            )

        message_obj = first_choice.get("message")
        if not isinstance(message_obj, dict):
            raise ProviderUnavailableError(
                "Groq returned a completion without a message object.",
                provider=self.provider_id,
                retryable=False,
            )

        role = message_obj.get("role")
        if role is not None and role != "assistant":
            raise ProviderUnavailableError(
                "Groq returned an unexpected completion message role.",
                provider=self.provider_id,
                retryable=False,
            )

        # Intentionally ignore any provider-internal reasoning fields
        # (e.g. 'reasoning' / 'reasoning_content') so they never reach visible content.
        parsed_tool_calls = self._parse_tool_calls(
            message_obj.get("tool_calls"),
            request,
        )

        if (
            request.tool_choice is not None
            and request.tool_choice.mode in ("required", "tool")
            and not parsed_tool_calls
        ):
            raise ProviderUnavailableError(
                "Groq failed to return a required tool call.",
                provider=self.provider_id,
                retryable=False,
            )

        raw_content = message_obj.get("content")
        if raw_content is not None and not isinstance(raw_content, str):
            raise ProviderUnavailableError(
                "Groq returned an invalid completion content type.",
                provider=self.provider_id,
                retryable=False,
            )
        normalized_content: Optional[str] = None
        if isinstance(raw_content, str):
            stripped = raw_content.strip()
            normalized_content = stripped if stripped else None

        if not parsed_tool_calls and normalized_content is None:
            raise ProviderUnavailableError(
                "Groq returned an empty completion response.",
                provider=self.provider_id,
                retryable=False,
            )

        raw_finish = first_choice.get("finish_reason")
        if (
            isinstance(raw_finish, str)
            and raw_finish.strip().lower() == "tool_calls"
            and not parsed_tool_calls
        ):
            raise ProviderUnavailableError(
                "Groq reported finish_reason='tool_calls' without any valid tool calls.",
                provider=self.provider_id,
                retryable=False,
            )
        finish_reason = (
            raw_finish.strip()
            if isinstance(raw_finish, str) and raw_finish.strip()
            else ("tool_calls" if parsed_tool_calls else "stop")
        )

        usage_obj = data.get("usage")
        usage = AIUsage()
        if isinstance(usage_obj, dict):
            usage = AIUsage(
                prompt_tokens=_safe_non_negative_int(usage_obj.get("prompt_tokens")),
                completion_tokens=_safe_non_negative_int(
                    usage_obj.get("completion_tokens")
                ),
                total_tokens=_safe_non_negative_int(usage_obj.get("total_tokens")),
            )

        raw_model = data.get("model")
        resolved_model = (
            raw_model.strip()
            if isinstance(raw_model, str) and raw_model.strip()
            else request.model
        )

        return NormalizedAIResponse(
            request_id=request.request_id,
            provider=self.provider_id,
            model=resolved_model,
            content=normalized_content,
            finish_reason=finish_reason,
            tool_calls=parsed_tool_calls,
            usage=usage,
            latency_ms=latency_ms,
            privacy_level=request.privacy_level,
            privacy_sanitized=True,
            ephemeral_mode=request.ephemeral_mode,
            persisted=False,
            is_mock=False,
        )

    @staticmethod
    def _compute_backoff_delay(
        attempt_index: int,
        policy: RetryPolicy,
        retry_after_seconds: Optional[int],
    ) -> float:
        if retry_after_seconds is not None and retry_after_seconds > 0:
            return min(float(retry_after_seconds), policy.max_backoff_seconds)
        return compute_retry_delay(attempt_index, policy)

    async def complete(self, request: NormalizedAIRequest) -> NormalizedAIResponse:
        api_key = self._validate_request(request)
        payload = self._build_payload(request)
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }
        timeout = httpx.Timeout(
            timeout=request.timeout_policy.total_seconds,
            connect=request.timeout_policy.connect_seconds,
            read=request.timeout_policy.read_seconds,
            write=request.timeout_policy.connect_seconds,
        )
        max_retries = max(0, int(request.retry_policy.max_retries))
        start_time = time.monotonic()

        async with httpx.AsyncClient(timeout=timeout) as client:
            for attempt in range(max_retries + 1):
                try:
                    response = await client.post(
                        GROQ_CHAT_COMPLETIONS_URL,
                        headers=headers,
                        json=payload,
                    )
                except httpx.TimeoutException:
                    if attempt < max_retries:
                        await asyncio.sleep(
                            compute_retry_delay(attempt, request.retry_policy)
                        )
                        continue
                    raise ProviderTimeoutError(
                        "Groq completion request timed out.",
                        provider=self.provider_id,
                    ) from None
                except httpx.HTTPError:
                    if attempt < max_retries:
                        await asyncio.sleep(
                            compute_retry_delay(attempt, request.retry_policy)
                        )
                        continue
                    raise ProviderUnavailableError(
                        "Unable to reach Groq API service.",
                        provider=self.provider_id,
                    ) from None

                if 200 <= response.status_code < 300:
                    latency_ms = max(0, int((time.monotonic() - start_time) * 1000))
                    return self._parse_success_response(response, request, latency_ms)

                mapped_error = self._map_http_error(response, request)
                can_retry = (
                    mapped_error.retryable
                    and response.status_code in request.retry_policy.retry_on_statuses
                    and attempt < max_retries
                )
                if can_retry:
                    delay = self._compute_backoff_delay(
                        attempt,
                        request.retry_policy,
                        mapped_error.retry_after_seconds,
                    )
                    await asyncio.sleep(delay)
                    continue

                raise mapped_error

        raise ProviderUnavailableError(
            "Groq completion request did not produce a valid response.",
            provider=self.provider_id,
        )
