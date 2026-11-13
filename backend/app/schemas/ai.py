from datetime import datetime
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class AIModelCapabilityResponse(BaseModel):
    model_id: str
    supports_tool_calling: bool
    supports_parallel_tool_calling: bool
    supports_tool_choice: bool
    supports_streaming: bool
    supports_json_mode: bool
    capability_note: str = ""


class AIPrivacyProfileResponse(BaseModel):
    max_allowed_privacy_level: int
    max_allowed_privacy_label: str
    configured_zdr_flag: bool
    zdr_verification_state: str
    provider_account_zdr_verified: bool
    configured_tier: Optional[str] = None
    routing_zdr_requested: bool = False
    routing_enforces_zdr: bool
    trains_on_data_under_current_tier: Optional[bool] = None
    allows_personal_context: bool
    allows_minimized_finance_context: bool
    allows_raw_financial_records: bool
    policy_note: str


class AIProviderCapabilityResponse(BaseModel):
    provider_id: str
    display_name: str
    role: Literal["primary", "secondary", "third", "test_only"]
    is_implemented: bool
    is_configured: bool
    is_available: bool
    supports_streaming: bool
    supports_tool_calling: bool
    supports_parallel_tool_calling: bool = False
    supports_tool_choice: bool = False
    supports_json_mode: bool
    allowed_models: List[str]
    default_model: str
    model_capabilities: Dict[str, AIModelCapabilityResponse] = Field(default_factory=dict)
    privacy_profile: AIPrivacyProfileResponse


class AIProvidersListResponse(BaseModel):
    ai_enabled: bool
    default_provider: str
    default_model: str
    request_timeout_seconds: int
    max_retries: int
    max_context_messages: int
    providers: List[AIProviderCapabilityResponse]


class AIChatRequest(BaseModel):
    """
    Strictly validated AI chat payload.
    Forbids extra fields so clients cannot inject user_id or override privacy levels.

    Privacy notice: automated free-text privacy heuristics are conservative and
    cannot detect every sensitive disclosure. Users must avoid entering sensitive
    financial, medical, credential, or identifiable personal details as ordinary text.
    """

    model_config = ConfigDict(extra="forbid")

    message: str = Field(
        ...,
        min_length=1,
        max_length=4000,
        description=(
            "General text prompt for the AI assistant. Do not include sensitive "
            "financial or personal information; automated heuristics are conservative "
            "and cannot guarantee detection of every sensitive disclosure."
        ),
    )
    provider: Optional[str] = Field(default=None, max_length=40)
    model: Optional[str] = Field(default=None, max_length=120)
    context_scopes: List[
        Literal["general", "tasks", "calendar", "habits", "preferences", "finance"]
    ] = Field(default_factory=list)

    @field_validator("message")
    @classmethod
    def validate_non_whitespace_message(cls, v: str) -> str:
        stripped = v.strip()
        if not stripped:
            raise ValueError("Message cannot be empty or whitespace.")
        return stripped


class AIUsageResponse(BaseModel):
    prompt_tokens: Optional[int] = None
    completion_tokens: Optional[int] = None
    total_tokens: Optional[int] = None


class AIChatResponse(BaseModel):
    request_id: str
    user_id: int
    provider: str
    model: str
    reply: str
    finish_reason: str
    privacy_level: int
    privacy_sanitized: bool
    ephemeral_mode: bool = False
    persisted: bool = False
    usage: AIUsageResponse
    latency_ms: int
    is_mock: bool = False
    created_at: datetime
