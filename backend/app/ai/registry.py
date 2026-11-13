from typing import Dict, List, Optional, Tuple

from app.ai.errors import InvalidProviderError, ModelNotAllowedError
from app.ai.providers.base import (
    BaseLLMProvider,
    GeminiProviderStub,
    OpenRouterProviderStub,
)
from app.ai.providers.groq import GroqProvider
from app.ai.types import ProviderCapabilities
from app.core.config import Settings, settings as default_settings


class ProviderRegistry:
    """
    Registry of LifeOS AI providers and their validated model allowlists.
    Isolates test-only MockProvider from production usage.
    """

    def __init__(
        self,
        app_settings: Optional[Settings] = None,
        *,
        allow_mock_for_testing: bool = False,
        extra_test_providers: Optional[Dict[str, BaseLLMProvider]] = None,
    ):
        self._settings = app_settings or default_settings
        if allow_mock_for_testing and self._settings.is_production:
            raise InvalidProviderError(
                "Test providers cannot be enabled when ENVIRONMENT is production."
            )
        self._allow_mock_for_testing = allow_mock_for_testing
        self._providers: Dict[str, BaseLLMProvider] = {
            "groq": GroqProvider(app_settings=self._settings),
            "openrouter": OpenRouterProviderStub(),
            "gemini": GeminiProviderStub(),
        }
        if allow_mock_for_testing and extra_test_providers:
            for key, provider in extra_test_providers.items():
                self._providers[key.strip().lower()] = provider

    def register_test_provider(self, provider: BaseLLMProvider) -> None:
        if not self._allow_mock_for_testing or self._settings.is_production:
            raise InvalidProviderError(
                "Test providers cannot be registered in a production ProviderRegistry."
            )
        self._providers[provider.provider_id.strip().lower()] = provider

    def list_providers(
        self, *, include_test_providers: bool = False
    ) -> List[ProviderCapabilities]:
        capabilities: List[ProviderCapabilities] = []
        for provider in self._providers.values():
            if not provider.is_production_provider and not include_test_providers:
                continue
            capabilities.append(provider.get_capabilities(self._settings))
        return capabilities

    def get_provider(self, provider_id: str) -> BaseLLMProvider:
        normalized = (provider_id or "").strip().lower()
        if not normalized:
            raise InvalidProviderError("AI provider identifier cannot be empty.")

        provider = self._providers.get(normalized)
        if provider is None:
            raise InvalidProviderError(
                f"Unsupported AI provider '{normalized}'. Allowed production providers: groq, openrouter, gemini.",
                provider=normalized,
            )

        if not provider.is_production_provider and (
            not self._allow_mock_for_testing or self._settings.is_production
        ):
            raise InvalidProviderError(
                f"Provider '{normalized}' is isolated to automated testing.",
                provider=normalized,
            )
        return provider

    def resolve_selection(
        self,
        *,
        requested_provider: Optional[str] = None,
        requested_model: Optional[str] = None,
    ) -> Tuple[BaseLLMProvider, str, ProviderCapabilities]:
        """
        Validate provider and model against explicit server allowlists.
        """
        default_provider_id = (
            self._settings.AI_DEFAULT_PROVIDER or "groq"
        ).strip().lower()
        target_provider_id = (
            requested_provider.strip().lower()
            if requested_provider is not None
            else default_provider_id
        )

        provider = self.get_provider(target_provider_id)
        capabilities = provider.get_capabilities(self._settings)

        if requested_model is not None:
            candidate_model = requested_model.strip()
            if not candidate_model:
                raise ModelNotAllowedError(
                    "Model identifier cannot be empty when explicitly specified.",
                    provider=provider.provider_id,
                )
        elif (
            target_provider_id == default_provider_id
            and getattr(self._settings, "_ai_default_model_explicit", False)
            and self._settings.AI_DEFAULT_MODEL
        ):
            candidate_model = self._settings.AI_DEFAULT_MODEL.strip()
        else:
            candidate_model = capabilities.default_model

        if candidate_model not in capabilities.allowed_models:
            raise ModelNotAllowedError(
                f"Model '{candidate_model}' is not in the approved allowlist for provider '{provider.provider_id}'.",
                provider=provider.provider_id,
            )

        return provider, candidate_model, capabilities
