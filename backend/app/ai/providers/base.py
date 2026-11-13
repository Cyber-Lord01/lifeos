from abc import ABC, abstractmethod
import time
from typing import AsyncIterator, Callable, List, Literal, Optional, Sequence, Union

from app.ai.errors import (
    AIError,
    PrivacyPolicyBlockedError,
    ProviderNotImplementedError,
)
from app.ai.types import (
    AIStreamChunk,
    AIUsage,
    ModelCapabilities,
    NormalizedAIRequest,
    NormalizedAIResponse,
    PrivacyLevel,
    ProviderCapabilities,
    ProviderPrivacyProfile,
    RetryPolicy,
    ZDRVerificationState,
)
from app.core.config import Settings


def compute_retry_delay(attempt_index: int, policy: RetryPolicy) -> float:
    """
    Compute bounded exponential backoff delay in seconds (0-indexed attempt).
    """
    if attempt_index < 0:
        return 0.0
    raw = policy.initial_backoff_seconds * (2**attempt_index)
    return min(policy.max_backoff_seconds, raw)


class BaseLLMProvider(ABC):
    """
    Provider-independent adapter contract for LifeOS AI orchestration.
    All production AI providers (Groq, OpenRouter, Gemini) implement this interface.
    """

    provider_id: str
    display_name: str
    role: Literal["primary", "secondary", "third", "test_only"]
    is_production_provider: bool = True
    is_implemented: bool = False
    supports_streaming: bool = False
    supports_tool_calling: bool = False
    supports_parallel_tool_calling: bool = False
    supports_tool_choice: bool = False
    supports_json_mode: bool = False
    allowed_models: List[str] = []
    default_model: str = ""

    def get_model_capabilities(self, model: str) -> ModelCapabilities:
        """
        Return model-specific capability flags. Models never automatically
        inherit capabilities enabled for another model.
        """
        return ModelCapabilities(
            model_id=model,
            supports_tool_calling=False,
            supports_parallel_tool_calling=False,
            supports_tool_choice=False,
            supports_streaming=self.supports_streaming,
            supports_json_mode=self.supports_json_mode,
            capability_note=(
                f"Tool calling is not enabled for model '{model}' on provider '{self.provider_id}'."
            ),
        )

    @abstractmethod
    def is_configured(self, app_settings: Settings) -> bool:
        """
        Return True only when required server-side credentials are present.
        """
        raise NotImplementedError

    @abstractmethod
    def build_privacy_profile(self, app_settings: Settings) -> ProviderPrivacyProfile:
        """
        Compute privacy eligibility under active settings.
        Must distinguish local flags from independently verified ZDR status.
        """
        raise NotImplementedError

    def get_capabilities(self, app_settings: Settings) -> ProviderCapabilities:
        configured = self.is_configured(app_settings)
        available = bool(
            app_settings.AI_ENABLED and self.is_implemented and configured
        )
        model_caps = {
            model: self.get_model_capabilities(model)
            for model in self.allowed_models
        }
        return ProviderCapabilities(
            provider_id=self.provider_id,
            display_name=self.display_name,
            role=self.role,
            is_production_provider=self.is_production_provider,
            is_implemented=self.is_implemented,
            is_configured=configured,
            is_available=available,
            supports_streaming=self.supports_streaming,
            supports_tool_calling=self.supports_tool_calling,
            supports_parallel_tool_calling=self.supports_parallel_tool_calling,
            supports_tool_choice=self.supports_tool_choice,
            supports_json_mode=self.supports_json_mode,
            allowed_models=list(self.allowed_models),
            default_model=self.default_model,
            model_capabilities=model_caps,
            privacy_profile=self.build_privacy_profile(app_settings),
        )

    def validate_privacy(
        self,
        privacy_level: PrivacyLevel,
        app_settings: Settings,
        *,
        ephemeral_mode: bool = False,
    ) -> ProviderPrivacyProfile:
        """
        Enforce that this provider/tier satisfies conservative eligibility rules
        for the classified sensitivity level and ephemeral-mode requirements.
        """
        profile = self.build_privacy_profile(app_settings)

        if ephemeral_mode:
            if privacy_level > PrivacyLevel.GENERAL:
                raise PrivacyPolicyBlockedError(
                    "Ephemeral mode permits only Level 1 general context.",
                    provider=self.provider_id,
                )
            if profile.trains_on_data_under_current_tier is not False:
                raise PrivacyPolicyBlockedError(
                    f"Provider '{self.provider_id}' does not guarantee non-training terms required for ephemeral mode.",
                    provider=self.provider_id,
                )
            if not (profile.configured_zdr_flag or profile.provider_account_zdr_verified):
                raise PrivacyPolicyBlockedError(
                    f"Provider '{self.provider_id}' lacks configured ZDR constraints required for ephemeral mode.",
                    provider=self.provider_id,
                )

        if privacy_level > profile.max_allowed_privacy_level:
            raise PrivacyPolicyBlockedError(
                f"Provider '{self.provider_id}' does not permit sensitivity level "
                f"{int(privacy_level)} under current configuration: {profile.policy_note}",
                provider=self.provider_id,
            )

        if privacy_level >= PrivacyLevel.PERSONAL:
            if profile.trains_on_data_under_current_tier is not False:
                raise PrivacyPolicyBlockedError(
                    f"Provider '{self.provider_id}' cannot receive personal or sensitive data on a training-enabled or unverified-training tier.",
                    provider=self.provider_id,
                )
            if not profile.allows_personal_context:
                raise PrivacyPolicyBlockedError(
                    f"Provider '{self.provider_id}' is not eligible for Level 2 personal context.",
                    provider=self.provider_id,
                )

        if privacy_level >= PrivacyLevel.SENSITIVE:
            if (
                not profile.allows_minimized_finance_context
                or not profile.provider_account_zdr_verified
                or profile.zdr_verification_state != ZDRVerificationState.VERIFIED
            ):
                raise PrivacyPolicyBlockedError(
                    f"Provider '{self.provider_id}' is not independently verified for Level 3 sensitive/financial context.",
                    provider=self.provider_id,
                )

        return profile

    @abstractmethod
    async def complete(self, request: NormalizedAIRequest) -> NormalizedAIResponse:
        raise NotImplementedError

    async def stream(
        self, request: NormalizedAIRequest
    ) -> AsyncIterator[AIStreamChunk]:
        raise ProviderNotImplementedError(
            f"Streaming is not yet implemented for provider '{self.provider_id}'.",
            provider=self.provider_id,
        )
        if False:  # pragma: no cover - keeps generator typing valid
            yield AIStreamChunk(
                request_id=request.request_id,
                provider=self.provider_id,
                model=request.model,
                delta_text="",
                done=True,
            )


class _Stage1UnimplementedProvider(BaseLLMProvider):
    """
    Stage 1 placeholder adapter representing planned providers without making
    any external network calls.
    """

    is_implemented: bool = False

    async def complete(self, request: NormalizedAIRequest) -> NormalizedAIResponse:
        raise ProviderNotImplementedError(
            f"Provider '{self.provider_id}' integration is not yet implemented in Stage 1.",
            provider=self.provider_id,
        )


class OpenRouterProviderStub(_Stage1UnimplementedProvider):
    provider_id = "openrouter"
    display_name = "OpenRouter (Secondary Gateway — Stage 3 Pending)"
    role = "secondary"
    supports_streaming = True
    supports_tool_calling = True
    supports_json_mode = True
    default_model = "anthropic/claude-3.5-sonnet"
    allowed_models = [
        "anthropic/claude-3.5-sonnet",
        "openai/gpt-4o-mini",
        "meta-llama/llama-3.3-70b-instruct",
        "google/gemini-2.0-flash-001",
    ]

    def is_configured(self, app_settings: Settings) -> bool:
        return bool(app_settings.OPENROUTER_API_KEY)

    def build_privacy_profile(self, app_settings: Settings) -> ProviderPrivacyProfile:
        enforce_zdr = bool(app_settings.OPENROUTER_ENFORCE_ZDR)
        return ProviderPrivacyProfile(
            # Upstream endpoint retention cannot be verified from a local flag alone
            max_allowed_privacy_level=PrivacyLevel.GENERAL,
            configured_zdr_flag=enforce_zdr,
            zdr_verification_state=(
                ZDRVerificationState.CONFIGURED_UNVERIFIED
                if enforce_zdr
                else ZDRVerificationState.NOT_ENABLED
            ),
            provider_account_zdr_verified=False,
            configured_tier=None,
            routing_zdr_requested=enforce_zdr,
            routing_enforces_zdr=False,
            trains_on_data_under_current_tier=None if enforce_zdr else True,
            allows_personal_context=False,
            allows_minimized_finance_context=False,
            allows_raw_financial_records=False,
            policy_note=(
                "OPENROUTER_ENFORCE_ZDR=true is configured as a local routing preference, "
                "but does not establish verified downstream ZDR enforcement; restricted to Level 1 general context."
                if enforce_zdr
                else "OPENROUTER_ENFORCE_ZDR=false permits routing to third-party endpoints that may log or train on prompts; strictly limited to Level 1 general context."
            ),
        )


class GeminiProviderStub(_Stage1UnimplementedProvider):
    provider_id = "gemini"
    display_name = "Google Gemini (Optional Third — Stage 4 Pending)"
    role = "third"
    supports_streaming = True
    supports_tool_calling = True
    supports_json_mode = True
    default_model = "gemini-2.5-flash"
    allowed_models = [
        "gemini-2.5-flash",
        "gemini-2.5-pro",
        "gemini-2.0-flash",
    ]

    def is_configured(self, app_settings: Settings) -> bool:
        return bool(app_settings.GEMINI_API_KEY)

    def build_privacy_profile(self, app_settings: Settings) -> ProviderPrivacyProfile:
        tier = (app_settings.GEMINI_API_TIER or "free").strip().lower()
        is_paid = tier == "paid"
        return ProviderPrivacyProfile(
            # Paid Cloud billing disables model training, NOT Zero Data Retention; Level 3 stays blocked
            max_allowed_privacy_level=(
                PrivacyLevel.PERSONAL if is_paid else PrivacyLevel.GENERAL
            ),
            configured_zdr_flag=False,
            zdr_verification_state=ZDRVerificationState.NOT_ENABLED,
            provider_account_zdr_verified=False,
            configured_tier="paid" if is_paid else "free",
            routing_zdr_requested=False,
            routing_enforces_zdr=False,
            trains_on_data_under_current_tier=not is_paid,
            allows_personal_context=is_paid,
            allows_minimized_finance_context=False,
            allows_raw_financial_records=False,
            policy_note=(
                "GEMINI_API_TIER=paid configured: paid Google Cloud billing terms disallow prompt training/human review, "
                "but do NOT establish Zero Data Retention; Level 3 sensitive data remains blocked."
                if is_paid
                else "GEMINI_API_TIER=free (unpaid): prompts/responses may be used for Google model training and human review. Level 2 personal and Level 3 sensitive data are strictly blocked."
            ),
        )


ScriptedOutcome = Union[str, AIError, Callable[[NormalizedAIRequest], NormalizedAIResponse]]


class MockProvider(BaseLLMProvider):
    """
    Isolated test-only provider for unit/integration verification.
    NEVER exposed in production ProviderRegistry or production endpoints.
    """

    provider_id = "mock"
    display_name = "Mock Test Provider (Testing Only)"
    role = "test_only"
    is_production_provider = False
    is_implemented = True
    supports_streaming = False
    supports_tool_calling = False
    supports_json_mode = True
    default_model = "mock-calm-v1"
    allowed_models = ["mock-calm-v1", "mock-pro-v1"]

    def __init__(
        self,
        *,
        scripted_outcomes: Optional[Sequence[ScriptedOutcome]] = None,
        allow_personal: bool = True,
        allow_minimized_finance: bool = False,
        configured: bool = True,
        configured_zdr_flag: bool = False,
        provider_account_zdr_verified: bool = False,
        trains_on_data_under_current_tier: Optional[bool] = False,
        supports_tool_calling: bool = False,
        supports_parallel_tool_calling: bool = False,
        supports_tool_choice: bool = False,
    ):
        self._outcomes = list(scripted_outcomes or ["Mock test response."])
        self._allow_personal = allow_personal
        self._allow_minimized_finance = allow_minimized_finance
        self._configured = configured
        self._configured_zdr_flag = configured_zdr_flag
        self._provider_account_zdr_verified = provider_account_zdr_verified
        self._trains_on_data = trains_on_data_under_current_tier
        self.supports_tool_calling = supports_tool_calling
        self.supports_parallel_tool_calling = supports_parallel_tool_calling
        self.supports_tool_choice = supports_tool_choice
        self.recorded_requests: List[NormalizedAIRequest] = []

    def get_model_capabilities(self, model: str) -> ModelCapabilities:
        return ModelCapabilities(
            model_id=model,
            supports_tool_calling=self.supports_tool_calling,
            supports_parallel_tool_calling=self.supports_parallel_tool_calling,
            supports_tool_choice=self.supports_tool_choice,
            supports_streaming=self.supports_streaming,
            supports_json_mode=self.supports_json_mode,
            capability_note="Test-only MockProvider capabilities.",
        )

    def is_configured(self, app_settings: Settings) -> bool:
        return self._configured

    def build_privacy_profile(self, app_settings: Settings) -> ProviderPrivacyProfile:
        max_level = PrivacyLevel.GENERAL
        if self._allow_minimized_finance and self._provider_account_zdr_verified:
            max_level = PrivacyLevel.SENSITIVE
        elif self._allow_personal and self._trains_on_data is False:
            max_level = PrivacyLevel.PERSONAL
        zdr_state = (
            ZDRVerificationState.VERIFIED
            if self._provider_account_zdr_verified
            else (
                ZDRVerificationState.CONFIGURED_UNVERIFIED
                if self._configured_zdr_flag
                else ZDRVerificationState.NOT_ENABLED
            )
        )
        return ProviderPrivacyProfile(
            max_allowed_privacy_level=max_level,
            configured_zdr_flag=self._configured_zdr_flag,
            zdr_verification_state=zdr_state,
            provider_account_zdr_verified=self._provider_account_zdr_verified,
            configured_tier="test_only",
            routing_zdr_requested=self._configured_zdr_flag,
            routing_enforces_zdr=self._provider_account_zdr_verified,
            trains_on_data_under_current_tier=self._trains_on_data,
            allows_personal_context=self._allow_personal,
            allows_minimized_finance_context=self._allow_minimized_finance,
            allows_raw_financial_records=False,
            policy_note="Test-only deterministic MockProvider (never available in production).",
        )

    async def complete(self, request: NormalizedAIRequest) -> NormalizedAIResponse:
        start = time.monotonic()
        self.recorded_requests.append(request)

        outcome = self._outcomes.pop(0) if len(self._outcomes) > 1 else self._outcomes[0]
        if isinstance(outcome, AIError):
            raise outcome
        if callable(outcome):
            return outcome(request)

        latency_ms = max(0, int((time.monotonic() - start) * 1000))
        return NormalizedAIResponse(
            request_id=request.request_id,
            provider=self.provider_id,
            model=request.model,
            content=str(outcome),
            finish_reason="stop",
            usage=AIUsage(prompt_tokens=12, completion_tokens=8, total_tokens=20),
            latency_ms=latency_ms,
            privacy_level=request.privacy_level,
            privacy_sanitized=True,
            ephemeral_mode=request.ephemeral_mode,
            persisted=False if request.ephemeral_mode else False,
            is_mock=True,
        )
