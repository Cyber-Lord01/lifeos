import re
from typing import Optional

# Defensive secret / PII scrubbing patterns for normalized error messages
_BEARER_PATTERN = re.compile(r"Bearer\s+[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE)
_JWT_PATTERN = re.compile(r"\beyJ[A-Za-z0-9_\-]{6,}\.[A-Za-z0-9_\-]{6,}\.[A-Za-z0-9_\-]{6,}\b")
_KEY_PREFIX_PATTERN = re.compile(
    r"(?<![A-Za-z0-9])(?:gsk_|sk-or-v1-|sk-or-|sk-proj-|sk-|AIza|xai-|hf_)[A-Za-z0-9_\-]{6,}"
)
_AUTH_HEADER_KV_PATTERN = re.compile(
    r"(['\"]?(?:authorization|x-api-key|x-goog-api-key|api-key|apikey)['\"]?\s*[:=]\s*['\"]?)(?:Bearer\s+|Token\s+)?([^\s\"',;\}]+)",
    re.IGNORECASE,
)
_SENSITIVE_FIELD_KV_PATTERN = re.compile(
    r"(['\"]?(?:groq_api_key|openrouter_api_key|gemini_api_key|api_key|secret_key|access_token|refresh_token|password)['\"]?\s*[:=]\s*['\"]?)([^\s\"',;\}]+)",
    re.IGNORECASE,
)
_QUERY_KEY_PATTERN = re.compile(
    r"([?&](?:key|api_key|apikey|token|access_token|refresh_token|secret|auth|authorization)=)[^&\s'\"]+",
    re.IGNORECASE,
)

MAX_PUBLIC_ERROR_LENGTH = 500


def sanitize_error_message(raw_message: str) -> str:
    """
    Strip potential API keys, JWTs, auth headers, and sensitive query parameters
    before exposing or logging an error message.
    """
    if not raw_message:
        return "An AI orchestration error occurred."
    sanitized = _BEARER_PATTERN.sub("Bearer [REDACTED]", raw_message)
    sanitized = _JWT_PATTERN.sub("[REDACTED_JWT]", sanitized)
    sanitized = _AUTH_HEADER_KV_PATTERN.sub(r"\1[REDACTED]", sanitized)
    sanitized = _SENSITIVE_FIELD_KV_PATTERN.sub(r"\1[REDACTED]", sanitized)
    sanitized = _KEY_PREFIX_PATTERN.sub("[REDACTED_KEY]", sanitized)
    sanitized = _QUERY_KEY_PATTERN.sub(r"\1[REDACTED]", sanitized)
    if len(sanitized) > MAX_PUBLIC_ERROR_LENGTH:
        sanitized = sanitized[:MAX_PUBLIC_ERROR_LENGTH].rstrip() + "..."
    return sanitized


class AIError(Exception):
    """
    Base normalized exception for all LifeOS AI orchestration errors.
    """

    error_code: str = "ai_error"
    http_status: int = 500
    retryable: bool = False

    def __init__(
        self,
        message: str,
        *,
        provider: Optional[str] = None,
        retry_after_seconds: Optional[int] = None,
        error_code: Optional[str] = None,
        http_status: Optional[int] = None,
        retryable: Optional[bool] = None,
    ):
        safe_msg = sanitize_error_message(message)
        super().__init__(safe_msg)
        self.message = safe_msg
        self.provider = provider
        self.retry_after_seconds = retry_after_seconds
        if error_code is not None:
            self.error_code = error_code
        if http_status is not None:
            self.http_status = http_status
        if retryable is not None:
            self.retryable = retryable

    def to_public_dict(self) -> dict:
        """
        Return strictly non-secret structured error payload for API responses.
        """
        payload = {
            "detail": self.message,
            "error_code": self.error_code,
            "retryable": self.retryable,
        }
        if self.provider:
            payload["provider"] = self.provider
        if self.retry_after_seconds is not None:
            payload["retry_after_seconds"] = self.retry_after_seconds
        return payload


class AIDisabledError(AIError):
    error_code = "ai_disabled"
    http_status = 503
    retryable = False


class InvalidAIRequestError(AIError):
    error_code = "invalid_ai_request"
    http_status = 400
    retryable = False


class InvalidProviderError(AIError):
    error_code = "invalid_provider"
    http_status = 400
    retryable = False


class ModelNotAllowedError(AIError):
    error_code = "model_not_allowed"
    http_status = 400
    retryable = False


class ProviderNotConfiguredError(AIError):
    error_code = "provider_not_configured"
    http_status = 503
    retryable = False


class ProviderNotImplementedError(AIError):
    error_code = "provider_not_implemented"
    http_status = 503
    retryable = False


class PrivacyPolicyBlockedError(AIError):
    error_code = "privacy_policy_blocked"
    http_status = 403
    retryable = False


class ProviderAuthError(AIError):
    """
    Upstream AI provider credential error mapped to 502 so mobile clients
    do not confuse upstream AI key errors with LifeOS JWT 401 expiration.
    """

    error_code = "provider_auth_error"
    http_status = 502
    retryable = False


class RateLimitError(AIError):
    error_code = "rate_limit_exceeded"
    http_status = 429
    retryable = True


class ProviderTimeoutError(AIError):
    error_code = "provider_timeout"
    http_status = 504
    retryable = True


class ProviderUnavailableError(AIError):
    error_code = "provider_unavailable"
    http_status = 503
    retryable = True


class AIActionNotFoundError(AIError):
    error_code = "action_not_found"
    http_status = 404
    retryable = False


class AIActionConflictError(AIError):
    error_code = "action_conflict"
    http_status = 409
    retryable = False


class AIActionExpiredError(AIError):
    error_code = "action_expired"
    http_status = 410
    retryable = False
