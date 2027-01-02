from datetime import datetime
from typing import Annotated, Any, Dict, List, Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.ai_cards import (
    AIApprovalPromptResponse,
    AIRecommendationResponse,
)
from app.schemas.ai_task import (
    AIActiveTaskDraftInput,
    AITaskComposerDraft,
    AITaskComposerProposeRequest,
)
from app.schemas.calendar_event import CalendarEventResponse
from app.schemas.task import TaskResponse
from app.services.exceptions import DomainValidationError
from app.services.time_utils import is_valid_timezone, normalize_timezone_name


class AITaskComposerResponse(AITaskComposerDraft):
    """Public response model for Copilot Task Composer drafts."""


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
    active_task_draft: Optional[AIActiveTaskDraftInput] = None
    conversation_id: Optional[str] = Field(default=None, max_length=64)
    voice_mode: bool = Field(
        default=False,
        description="When true, formats replies for natural hands-free spoken conversation without visual cards.",
    )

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


class AIPendingChecklistItemResponse(BaseModel):
    id: str
    title: str
    completed: bool = False


class AIPendingTaskProposalResponse(BaseModel):
    title: str
    description: Optional[str] = None
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    category: Optional[str] = "General"
    domain: str = "work"
    project_tag: Optional[str] = "General"
    ritual_time: Literal["morning", "afternoon", "evening", "anytime"] = "anytime"
    schedule_bucket: Literal["today", "upcoming", "someday"] = "today"
    show_on_today_view: bool = True
    is_daily_goal: bool = False
    is_routine: bool = False
    is_priority: bool = False
    due_date: Optional[datetime] = None
    time_slot: Optional[str] = None
    checklist: List[AIPendingChecklistItemResponse] = Field(default_factory=list)


class AIPendingCompleteTaskResponse(BaseModel):
    task_id: int
    client_id: str
    title: str
    due_date: Optional[str] = None
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    schedule_bucket: Literal["today", "upcoming", "someday"] = "today"
    is_completed: Literal[False] = False


class AICreateTaskPendingActionResponse(BaseModel):
    action_id: str
    action_type: Literal["create_task"] = "create_task"
    status: Literal["pending"] = "pending"
    expires_at: datetime
    proposed_task: AIPendingTaskProposalResponse


class AICompleteTaskPendingActionResponse(BaseModel):
    action_id: str
    action_type: Literal["complete_task"] = "complete_task"
    status: Literal["pending"] = "pending"
    expires_at: datetime
    proposed_completion: AIPendingCompleteTaskResponse


class AIPendingCalendarConflictResponse(BaseModel):
    title: str
    start_time: str
    end_time: str


class AIPendingCalendarEventProposalResponse(BaseModel):
    title: str
    date: str
    start_time: str
    end_time: str
    duration_minutes: int
    category: Literal[
        "work",
        "product",
        "finance",
        "health",
        "deep-work",
        "ritual",
        "personal",
    ] = "work"
    description: Optional[str] = None
    location: Optional[str] = None
    has_video_call: bool = False
    is_deep_work: bool = False
    focus_mode_on: bool = False
    conflicting_events: List[AIPendingCalendarConflictResponse] = Field(default_factory=list)


class AICreateCalendarEventPendingActionResponse(BaseModel):
    action_id: str
    action_type: Literal["create_calendar_event"] = "create_calendar_event"
    status: Literal["pending"] = "pending"
    expires_at: datetime
    proposed_calendar_event: AIPendingCalendarEventProposalResponse


class AICalendarEventSnapshotStateResponse(BaseModel):
    title: str
    date: str
    start_time: str
    end_time: str
    duration_minutes: int
    category: Literal[
        "work",
        "product",
        "finance",
        "health",
        "deep-work",
        "ritual",
        "personal",
    ] = "work"
    description: Optional[str] = None
    location: Optional[str] = None
    has_video_call: bool = False
    is_deep_work: bool = False
    focus_mode_on: bool = False


class AIPendingCalendarEventUpdateProposalResponse(BaseModel):
    event_id: int
    client_id: str
    before: AICalendarEventSnapshotStateResponse
    after: AICalendarEventSnapshotStateResponse
    changed_fields: List[str]
    conflicting_events: List[AIPendingCalendarConflictResponse] = Field(default_factory=list)


class AIUpdateCalendarEventPendingActionResponse(BaseModel):
    action_id: str
    action_type: Literal["update_calendar_event"] = "update_calendar_event"
    status: Literal["pending"] = "pending"
    expires_at: datetime
    proposed_calendar_event_update: AIPendingCalendarEventUpdateProposalResponse


class AIPendingCalendarEventDeleteProposalResponse(BaseModel):
    event_id: int
    client_id: str
    event: AICalendarEventSnapshotStateResponse


class AIDeleteCalendarEventPendingActionResponse(BaseModel):
    action_id: str
    action_type: Literal["delete_calendar_event"] = "delete_calendar_event"
    status: Literal["pending"] = "pending"
    expires_at: datetime
    proposed_calendar_event_delete: AIPendingCalendarEventDeleteProposalResponse


class AIPendingTaskUpdateProposalResponse(BaseModel):
    task_id: int
    client_id: str
    title: str
    before: Dict[str, Any] = Field(default_factory=dict)
    after: Dict[str, Any] = Field(default_factory=dict)
    changed_fields: List[str] = Field(default_factory=list)


class AIUpdateTaskPendingActionResponse(BaseModel):
    action_id: str
    action_type: Literal["update_task"] = "update_task"
    status: Literal["pending"] = "pending"
    expires_at: datetime
    proposed_task_update: AIPendingTaskUpdateProposalResponse


class AIPendingDraftMessageProposalResponse(BaseModel):
    recipient: str
    channel: Literal["message", "email", "slack", "sms"] = "message"
    subject: Optional[str] = None
    body: str
    delivery_note: str = (
        "LifeOS prepares and approves message drafts locally. "
        "External sending requires a connected messaging integration."
    )


class AIDraftMessagePendingActionResponse(BaseModel):
    action_id: str
    action_type: Literal["draft_message"] = "draft_message"
    status: Literal["pending"] = "pending"
    expires_at: datetime
    proposed_draft_message: AIPendingDraftMessageProposalResponse


class AICreateFinanceTransactionPendingActionResponse(BaseModel):
    action_id: str
    action_type: Literal["create_finance_transaction"] = "create_finance_transaction"
    status: Literal["pending"] = "pending"
    expires_at: datetime
    proposed_finance_transaction: Dict[str, Any]


class AICreateFinanceBillPendingActionResponse(BaseModel):
    action_id: str
    action_type: Literal["create_finance_bill"] = "create_finance_bill"
    status: Literal["pending"] = "pending"
    expires_at: datetime
    proposed_finance_bill: Dict[str, Any]


class AICreateFinanceSubscriptionPendingActionResponse(BaseModel):
    action_id: str
    action_type: Literal["create_finance_subscription"] = "create_finance_subscription"
    status: Literal["pending"] = "pending"
    expires_at: datetime
    proposed_finance_subscription: Dict[str, Any]


AIPendingActionResponse = Annotated[
    Union[
        AICreateTaskPendingActionResponse,
        AIUpdateTaskPendingActionResponse,
        AICompleteTaskPendingActionResponse,
        AICreateCalendarEventPendingActionResponse,
        AIUpdateCalendarEventPendingActionResponse,
        AIDeleteCalendarEventPendingActionResponse,
        AIDraftMessagePendingActionResponse,
        AICreateFinanceTransactionPendingActionResponse,
        AICreateFinanceBillPendingActionResponse,
        AICreateFinanceSubscriptionPendingActionResponse,
    ],
    Field(discriminator="action_type"),
]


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
    pending_action: Optional[AIPendingActionResponse] = None
    pending_actions: List[AIPendingActionResponse] = Field(default_factory=list)
    task_composer: Optional[AITaskComposerResponse] = None
    recommendation: Optional[AIRecommendationResponse] = None
    approval_prompt: Optional[AIApprovalPromptResponse] = None
    conversation_id: Optional[str] = None
    created_at: datetime


class AIPermissionsResponse(BaseModel):
    """
    Authenticated user's persisted AI context/domain consent settings.
    Exposes strictly permission flags without secrets or internal DB identifiers.
    """

    model_config = ConfigDict(extra="forbid")

    allow_tasks_context: bool = True
    allow_tasks_write: bool = True
    allow_calendar_context: bool = True
    allow_calendar_write: bool = True
    allow_finance_context: bool = False
    allow_private_notes: bool = True
    allow_personal_context: bool = True
    updated_at: Optional[datetime] = None


class AIPermissionsUpdateRequest(BaseModel):
    """
    Strictly validated consent update payload for PUT /api/v1/ai/permissions.
    Rejects extra/unknown fields, user identity overrides, nulls, and non-booleans.
    """

    model_config = ConfigDict(extra="forbid")

    allow_tasks_context: Optional[bool] = None
    allow_tasks_write: Optional[bool] = None
    allow_calendar_context: Optional[bool] = None
    allow_calendar_write: Optional[bool] = None
    allow_finance_context: Optional[bool] = None
    allow_private_notes: Optional[bool] = None
    allow_personal_context: Optional[bool] = None

    @field_validator(
        "allow_tasks_context",
        "allow_tasks_write",
        "allow_calendar_context",
        "allow_calendar_write",
        "allow_finance_context",
        "allow_private_notes",
        "allow_personal_context",
        mode="before",
    )
    @classmethod
    def require_strict_boolean(cls, value: Any) -> bool:
        if not isinstance(value, bool):
            raise ValueError("Permission settings must be strict booleans (true or false).")
        return value

    @model_validator(mode="after")
    def require_at_least_one_field(self) -> "AIPermissionsUpdateRequest":
        if not self.model_fields_set:
            raise ValueError("At least one AI permission field must be provided.")
        return self


class UserPreferencesResponse(BaseModel):
    """
    Authenticated user's persisted preferences (explicitly separated from AI consent).
    """

    model_config = ConfigDict(extra="forbid")

    timezone: str = "UTC"
    updated_at: Optional[datetime] = None


class UserTimezoneUpdateRequest(BaseModel):
    """
    Strictly validated IANA timezone update payload.
    """

    model_config = ConfigDict(extra="forbid")

    timezone: str = Field(..., min_length=1, max_length=64)

    @field_validator("timezone")
    @classmethod
    def validate_iana_timezone(cls, value: str) -> str:
        if not isinstance(value, str):
            raise ValueError("timezone must be a valid IANA timezone string.")
        cleaned = value.strip()
        if not cleaned or not is_valid_timezone(cleaned):
            raise ValueError(f"Unsupported or invalid IANA timezone '{cleaned}'.")
        try:
            return normalize_timezone_name(cleaned)
        except DomainValidationError as exc:
            raise ValueError(str(exc)) from exc


class AIActionDecisionRequest(BaseModel):
    """
    Optional request body for POST /api/v1/ai/actions/{action_id}/confirm and /cancel.
    Strictly forbids arbitrary payload overrides or extra fields.
    """

    model_config = ConfigDict(extra="forbid")


class AIActionUpdateRequest(BaseModel):
    """
    In-place editable fields for PATCH /api/v1/ai/actions/{action_id}.
    Updates a still-pending action owned by the authenticated user without
    creating a duplicate confirmation record.
    """

    model_config = ConfigDict(extra="forbid")

    updates: Dict[str, Any] = Field(
        ...,
        description="Partial field updates for the pending action payload.",
    )


class AIActionConfirmResponse(BaseModel):
    """Response returned when a pending AI write confirmation executes atomically."""

    model_config = ConfigDict(extra="forbid")

    action_id: str
    action_type: Literal[
        "create_task",
        "update_task",
        "complete_task",
        "create_calendar_event",
        "update_calendar_event",
        "delete_calendar_event",
        "draft_message",
        "create_finance_transaction",
        "create_finance_bill",
        "create_finance_subscription",
    ]
    status: Literal["executed"]
    confirmed_at: datetime
    executed_entity_client_id: str
    task: Optional[TaskResponse] = None
    calendar_event: Optional[CalendarEventResponse] = None
    approved_draft: Optional[Dict[str, Any]] = None
    finance_record: Optional[Dict[str, Any]] = None


class AIActionCancelResponse(BaseModel):
    """Response returned when a pending AI write confirmation is cancelled."""

    model_config = ConfigDict(extra="forbid")

    action_id: str
    action_type: Literal[
        "create_task",
        "update_task",
        "complete_task",
        "create_calendar_event",
        "update_calendar_event",
        "delete_calendar_event",
        "draft_message",
        "create_finance_transaction",
        "create_finance_bill",
        "create_finance_subscription",
    ]
    status: Literal["cancelled"]


class AIConversationCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Optional[str] = Field(default=None, max_length=120)


class AIConversationUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=1, max_length=120)


class AIConversationSummaryResponse(BaseModel):
    id: str
    title: str
    message_count: int = 0
    last_message_preview: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class AIMessageItemResponse(BaseModel):
    id: str
    conversation_id: str
    sender: Literal["user", "assistant"]
    content: str
    payload: Optional[Dict[str, Any]] = None
    created_at: datetime


class AIConversationDetailResponse(BaseModel):
    id: str
    title: str
    created_at: datetime
    updated_at: datetime
    messages: List[AIMessageItemResponse] = Field(default_factory=list)


class AITranscribeRequest(BaseModel):
    """Strictly validated audio transcription request for LifeOS Live voice fallback."""

    model_config = ConfigDict(extra="forbid")

    audio_base64: str = Field(
        ...,
        min_length=8,
        max_length=8_500_000,
        description="Base64-encoded voice audio clip (max ~6 MB decoded).",
    )
    mime_type: str = Field(default="audio/webm", max_length=64)
    language: Optional[str] = Field(default=None, max_length=16)
    prompt: Optional[str] = Field(default=None, max_length=500)


class AITranscribeResponse(BaseModel):
    text: str
    provider: str = "groq"
    model: str = "whisper-large-v3-turbo"


class ProactiveInsightItem(BaseModel):
    """Evidence-based proactive intelligence observation, recommendation, or action suggestion."""

    id: str
    kind: Literal["observation", "recommendation", "action_suggestion"]
    category: Literal["tasks", "calendar", "routines", "finance"]
    title: str
    summary: str
    suggested_prompt: str
    evidence_count: int = 0
    severity: Literal["info", "attention", "urgent"] = "info"


class ProactiveInsightsResponse(BaseModel):
    generated_at: datetime
    timezone: str
    insights: List[ProactiveInsightItem] = Field(default_factory=list)



