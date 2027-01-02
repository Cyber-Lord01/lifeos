from copy import deepcopy
from datetime import datetime, timezone
from enum import Enum, IntEnum
import json
import re
from typing import Any, Dict, List, Literal, Optional, Sequence, Set, Union

from pydantic import BaseModel, ConfigDict, Field, PrivateAttr, field_validator, model_validator

from app.schemas.ai_calendar import CalendarEventSnapshotState, EDITABLE_CALENDAR_UPDATE_FIELDS, MAX_CALENDAR_CONFLICT_ITEMS
from app.schemas.ai_cards import AIApprovalPromptResponse, AIRecommendationResponse
from app.schemas.ai_task import AITaskComposerDraft

_TOOL_NAME_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_TOOL_CALL_ID_PATTERN = re.compile(r"^[^\s\x00-\x1f\x7f]{1,128}$")
_CAMEL_ACRONYM_PATTERN = re.compile(r"([A-Z]+)([A-Z][a-z])")
_CAMEL_BOUNDARY_PATTERN = re.compile(r"([a-z0-9])([A-Z])")
_FORBIDDEN_IDENTITY_ARG_KEYS = frozenset(
    {
        "user_id",
        "owner_id",
        "current_user_id",
        "actor_user_id",
        "acting_user_id",
        "authenticated_user_id",
    }
)


def _normalize_identity_key(key: str) -> str:
    snake = _CAMEL_ACRONYM_PATTERN.sub(r"\1_\2", key.strip())
    snake = _CAMEL_BOUNDARY_PATTERN.sub(r"\1_\2", snake)
    return re.sub(r"[\s\-_.:/]+", "_", snake).strip("_").lower()


def _validate_tool_name(value: str, *, field_label: str = "Tool name") -> str:
    if not isinstance(value, str) or not _TOOL_NAME_PATTERN.match(value):
        raise ValueError(
            f"{field_label} must be 1-64 characters matching ^[A-Za-z0-9_-]+$."
        )
    return value


def _validate_tool_call_id(value: str, *, field_label: str = "tool_call_id") -> str:
    if not isinstance(value, str) or not _TOOL_CALL_ID_PATTERN.match(value):
        raise ValueError(
            f"{field_label} must be a non-empty string (1-128 chars) with no whitespace or control characters."
        )
    return value


def _assert_no_forbidden_identity_keys(
    value: Any,
    *,
    context: str,
    check_schema_required_lists: bool = False,
) -> None:
    if isinstance(value, dict):
        for raw_key, nested in value.items():
            if not isinstance(raw_key, str):
                raise ValueError(f"{context} must use string keys.")
            if _normalize_identity_key(raw_key) in _FORBIDDEN_IDENTITY_ARG_KEYS:
                raise ValueError(
                    f"{context} must not include server-authoritative user identity field '{raw_key}'."
                )
            if (
                check_schema_required_lists
                and raw_key == "required"
                and isinstance(nested, list)
            ):
                for req_item in nested:
                    if (
                        isinstance(req_item, str)
                        and _normalize_identity_key(req_item)
                        in _FORBIDDEN_IDENTITY_ARG_KEYS
                    ):
                        raise ValueError(
                            f"{context} must not require server-authoritative identity parameter '{req_item}'."
                        )
            _assert_no_forbidden_identity_keys(
                nested,
                context=context,
                check_schema_required_lists=check_schema_required_lists,
            )
    elif isinstance(value, list):
        for item in value:
            _assert_no_forbidden_identity_keys(
                item,
                context=context,
                check_schema_required_lists=check_schema_required_lists,
            )


def _validate_json_object_dict(value: Any, *, context: str) -> Dict[str, Any]:
    if not isinstance(value, dict):
        raise ValueError(f"{context} must be a JSON object (dict).")
    _assert_no_forbidden_identity_keys(value, context=context)
    try:
        json.dumps(value, allow_nan=False)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{context} must be strictly JSON-serializable without NaN/Infinity.") from exc
    return deepcopy(value)


def _validate_tool_parameters_schema(schema: Any) -> Dict[str, Any]:
    if not isinstance(schema, dict):
        raise ValueError("parameters_schema must be a JSON Schema object (dict).")
    if not schema:
        return {}
    if schema.get("type") != "object":
        raise ValueError("Non-empty parameters_schema must declare top-level type='object'.")
    _assert_no_forbidden_identity_keys(
        schema,
        context="parameters_schema",
        check_schema_required_lists=True,
    )
    if "properties" in schema:
        props = schema["properties"]
        if not isinstance(props, dict):
            raise ValueError("parameters_schema['properties'] must be a dict.")
        for prop_name, prop_schema in props.items():
            if not isinstance(prop_name, str) or not prop_name.strip():
                raise ValueError("parameters_schema['properties'] keys must be non-empty strings.")
            if not isinstance(prop_schema, dict):
                raise ValueError(
                    f"Property schema for '{prop_name}' must be a dict."
                )
    if "required" in schema:
        req = schema["required"]
        if not isinstance(req, list) or any(
            not isinstance(item, str) or not item.strip() for item in req
        ):
            raise ValueError("parameters_schema['required'] must be a list of non-empty strings.")
        if len(set(req)) != len(req):
            raise ValueError("parameters_schema['required'] must not contain duplicate entries.")
    if "additionalProperties" in schema and not isinstance(
        schema["additionalProperties"], (bool, dict)
    ):
        raise ValueError("parameters_schema['additionalProperties'] must be a bool or dict.")
    try:
        json.dumps(schema, allow_nan=False)
    except (TypeError, ValueError) as exc:
        raise ValueError("parameters_schema must be strictly JSON-serializable.") from exc
    return deepcopy(schema)


class PrivacyLevel(IntEnum):
    """
    Backend-enforced context sensitivity classification.
    Higher numbers denote strictly higher sensitivity.
    """

    GENERAL = 1
    PERSONAL = 2
    SENSITIVE = 3


class ContextSource(str, Enum):
    """
    Authoritative origin of context attached to an AI request.
    """

    GENERAL = "general"
    USER_MESSAGE = "user_message"
    TASKS = "tasks"
    TASKS_WRITE = "tasks_write"
    CALENDAR = "calendar"
    CALENDAR_WRITE = "calendar_write"
    HABITS = "habits"
    PREFERENCES = "preferences"
    FINANCE_TRANSACTIONS = "finance_transactions"
    FINANCE_BILLS = "finance_bills"
    FINANCE_SUBSCRIPTIONS = "finance_subscriptions"
    FINANCE_BUDGETS = "finance_budgets"
    PRIVATE_NOTES = "private_notes"


class ProviderId(str, Enum):
    GROQ = "groq"
    OPENROUTER = "openrouter"
    GEMINI = "gemini"
    MOCK = "mock"


class ZDRVerificationState(str, Enum):
    """
    Explicitly separates local config flags from verified provider state.
    Enabling a config boolean never automatically equals verified compliance.
    """

    NOT_ENABLED = "not_enabled"
    CONFIGURED_UNVERIFIED = "configured_unverified"
    VERIFIED = "verified"


class ClassificationCertainty(str, Enum):
    """
    Indicates whether Stage 1 privacy classification was confirmed by explicit
    rules/sources or triggered conservative fail-safe escalation due to ambiguity.
    """

    CONFIRMED = "confirmed"
    UNCERTAIN = "uncertain"


class AIMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["system", "user", "assistant", "tool"]
    content: Optional[str] = None
    name: Optional[str] = None
    tool_calls: List["AIToolCall"] = Field(default_factory=list)
    tool_call_id: Optional[str] = None
    _tool_provenance: Optional[Any] = PrivateAttr(default=None)

    @field_validator("tool_calls", mode="before")
    @classmethod
    def normalize_tool_calls(cls, value: Any) -> Any:
        if value is None:
            return []
        return value

    @model_validator(mode="after")
    def validate_role_invariants(self) -> "AIMessage":
        if self.content is not None:
            if not isinstance(self.content, str) or not self.content.strip():
                raise ValueError(
                    "Message content, when provided, must be a non-empty non-whitespace string."
                )

        if self.role == "system":
            if self.content is None:
                raise ValueError("System messages require non-empty text content.")
            if self.tool_calls:
                raise ValueError("System messages cannot contain tool_calls.")
            if self.tool_call_id is not None:
                raise ValueError("System messages cannot set tool_call_id.")
            if self.name is not None:
                raise ValueError("System messages cannot set name.")

        elif self.role == "user":
            if self.content is None:
                raise ValueError("User messages require non-empty text content.")
            if self.tool_calls:
                raise ValueError("User messages cannot contain tool_calls.")
            if self.tool_call_id is not None:
                raise ValueError("User messages cannot set tool_call_id.")
            if self.name is not None:
                if not isinstance(self.name, str) or not self.name.strip() or len(self.name.strip()) > 64:
                    raise ValueError("User message name must be 1-64 non-whitespace characters.")

        elif self.role == "assistant":
            if self.tool_call_id is not None:
                raise ValueError("Assistant messages cannot set tool_call_id.")
            if self.name is not None:
                if not isinstance(self.name, str) or not self.name.strip() or len(self.name.strip()) > 64:
                    raise ValueError("Assistant message name must be 1-64 non-whitespace characters.")
            if not self.tool_calls and self.content is None:
                raise ValueError(
                    "Assistant messages require non-empty content when tool_calls is empty."
                )
            seen_ids: Set[str] = set()
            for tc in self.tool_calls:
                if tc.id in seen_ids:
                    raise ValueError(
                        f"Assistant message contains duplicate tool_call id '{tc.id}'."
                    )
                seen_ids.add(tc.id)

        elif self.role == "tool":
            if self.tool_call_id is None:
                raise ValueError("Tool result messages require tool_call_id.")
            _validate_tool_call_id(self.tool_call_id, field_label="tool_call_id")
            if self.content is None:
                raise ValueError("Tool result messages require non-empty content.")
            if self.tool_calls:
                raise ValueError("Tool result messages cannot contain tool_calls.")
            if self.name is not None:
                _validate_tool_name(self.name, field_label="Tool result name")

        return self


class AIToolDefinition(BaseModel):
    """
    Normalized local function/tool schema compatible with provider adapters.
    """

    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=64)
    description: str = Field(..., min_length=1, max_length=500)
    parameters_schema: Dict[str, Any] = Field(default_factory=dict)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _validate_tool_name(value, field_label="Tool definition name")

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Tool description cannot be empty or whitespace.")
        return stripped

    @field_validator("parameters_schema", mode="before")
    @classmethod
    def validate_parameters_schema(cls, value: Any) -> Dict[str, Any]:
        return _validate_tool_parameters_schema(value)

    def normalized_parameters_schema(self) -> Dict[str, Any]:
        if not self.parameters_schema:
            return {"type": "object", "properties": {}}
        schema = deepcopy(self.parameters_schema)
        if "properties" not in schema:
            schema["properties"] = {}
        return schema


class AIToolCall(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1, max_length=128)
    name: str = Field(..., min_length=1, max_length=64)
    arguments: Dict[str, Any] = Field(default_factory=dict)

    @field_validator("id")
    @classmethod
    def validate_id(cls, value: str) -> str:
        return _validate_tool_call_id(value, field_label="AIToolCall.id")

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _validate_tool_name(value, field_label="AIToolCall.name")

    @field_validator("arguments", mode="before")
    @classmethod
    def validate_arguments(cls, value: Any) -> Dict[str, Any]:
        return _validate_json_object_dict(value, context="AIToolCall.arguments")


class AIToolResult(BaseModel):
    """
    Normalized structured tool execution result for correlation via tool_call_id.
    """

    model_config = ConfigDict(extra="forbid")

    tool_call_id: str = Field(..., min_length=1, max_length=128)
    name: Optional[str] = Field(default=None, min_length=1, max_length=64)
    content: Union[str, Dict[str, Any]]
    is_error: bool = False
    _tool_provenance: Optional[Any] = PrivateAttr(default=None)
    _pending_action: Optional[Any] = PrivateAttr(default=None)
    _task_composer: Optional[Any] = PrivateAttr(default=None)

    @field_validator("tool_call_id")
    @classmethod
    def validate_call_id(cls, value: str) -> str:
        return _validate_tool_call_id(value, field_label="AIToolResult.tool_call_id")

    @field_validator("name")
    @classmethod
    def validate_tool_name_optional(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        return _validate_tool_name(value, field_label="AIToolResult.name")

    @field_validator("content", mode="before")
    @classmethod
    def validate_content(cls, value: Any) -> Union[str, Dict[str, Any]]:
        if isinstance(value, str):
            if not value.strip():
                raise ValueError("AIToolResult.content cannot be empty or whitespace.")
            return value
        if isinstance(value, dict):
            return _validate_json_object_dict(value, context="AIToolResult.content")
        raise ValueError(
            "AIToolResult.content must be a non-empty string or JSON object (dict)."
        )

    def serialized_content(self) -> str:
        if isinstance(self.content, str):
            return self.content
        return json.dumps(
            self.content,
            separators=(",", ":"),
            sort_keys=True,
            allow_nan=False,
        )

    def to_message(self) -> AIMessage:
        msg = AIMessage(
            role="tool",
            tool_call_id=self.tool_call_id,
            name=self.name,
            content=self.serialized_content(),
        )
        if self._tool_provenance is not None:
            object.__setattr__(msg, "_tool_provenance", self._tool_provenance)
        return msg


class AIPendingChecklistItem(BaseModel):
    """Normalized checklist item inside a server-persisted AI task proposal."""

    model_config = ConfigDict(extra="forbid")

    id: str
    title: str
    completed: bool = False


class AIPendingTaskProposal(BaseModel):
    """Server-validated Task payload stored inside a pending AI action confirmation."""

    model_config = ConfigDict(extra="forbid")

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
    checklist: List[AIPendingChecklistItem] = Field(default_factory=list)


class AIPendingCompleteTaskPreview(BaseModel):
    """Minimized server-authoritative Task completion preview shown on the confirmation card."""

    model_config = ConfigDict(extra="forbid")

    task_id: int = Field(..., ge=1)
    client_id: str = Field(..., min_length=1, max_length=100)
    title: str = Field(..., min_length=1, max_length=120)
    due_date: Optional[str] = None
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    schedule_bucket: Literal["today", "upcoming", "someday"] = "today"
    is_completed: Literal[False] = False


class AIPendingCalendarConflictItem(BaseModel):
    """Bounded summary of an existing owned CalendarEvent overlapping a proposed slot."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=1, max_length=160)
    start_time: str = Field(..., min_length=1, max_length=20)
    end_time: str = Field(..., min_length=1, max_length=20)


class AIPendingCalendarEventProposal(BaseModel):
    """Minimized preview fields for a pending Calendar event creation confirmation."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=1, max_length=160)
    date: str = Field(..., min_length=10, max_length=10)
    start_time: str = Field(..., min_length=1, max_length=20)
    end_time: str = Field(..., min_length=1, max_length=20)
    duration_minutes: int = Field(..., ge=1, le=1440)
    category: Literal[
        "work",
        "product",
        "finance",
        "health",
        "deep-work",
        "ritual",
        "personal",
    ] = "work"
    description: Optional[str] = Field(default=None, max_length=500)
    location: Optional[str] = Field(default=None, max_length=200)
    has_video_call: bool = False
    is_deep_work: bool = False
    focus_mode_on: bool = False
    conflicting_events: List[AIPendingCalendarConflictItem] = Field(default_factory=list)


class AIPendingCalendarEventUpdateProposal(BaseModel):
    """Minimized before/after preview fields for a pending Calendar event update confirmation."""

    model_config = ConfigDict(extra="forbid")

    event_id: int = Field(..., gt=0)
    client_id: str = Field(..., min_length=1, max_length=128)
    before: CalendarEventSnapshotState
    after: CalendarEventSnapshotState
    changed_fields: List[str] = Field(
        ...,
        min_length=1,
        max_length=len(EDITABLE_CALENDAR_UPDATE_FIELDS),
    )
    conflicting_events: List[AIPendingCalendarConflictItem] = Field(
        default_factory=list,
        max_length=MAX_CALENDAR_CONFLICT_ITEMS,
    )


class AIPendingCalendarEventDeleteProposal(BaseModel):
    """Minimized server-authoritative preview fields for a pending Calendar event deletion confirmation."""

    model_config = ConfigDict(extra="forbid")

    event_id: int = Field(..., gt=0)
    client_id: str = Field(..., min_length=1, max_length=100)
    event: CalendarEventSnapshotState


class AIPendingTaskUpdateProposal(BaseModel):
    """Minimized before/after preview for a pending Task update or reschedule confirmation."""

    model_config = ConfigDict(extra="forbid")

    task_id: int = Field(..., ge=1)
    client_id: str = Field(..., min_length=1, max_length=100)
    title: str = Field(..., min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    before_due_date: Optional[str] = None
    after_due_date: Optional[str] = None
    before_time_slot: Optional[str] = None
    after_time_slot: Optional[str] = None
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    schedule_bucket: Literal["today", "upcoming", "someday"] = "today"
    changed_fields: List[str] = Field(default_factory=list)


class AIPendingDraftMessageProposal(BaseModel):
    """Editable message draft preview awaiting user approval (copy/share boundary)."""

    model_config = ConfigDict(extra="forbid")

    recipient: str = Field(..., min_length=1, max_length=120)
    channel: Optional[str] = Field(default="Message", max_length=40)
    subject: Optional[str] = Field(default=None, max_length=160)
    body: str = Field(..., min_length=1, max_length=2000)
    delivery_note: Optional[str] = Field(default=None, max_length=300)


class AIPendingAction(BaseModel):
    """Minimized server-authoritative pending confirmation metadata returned to orchestrator/chat."""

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
    ] = "create_task"
    status: Literal["pending"] = "pending"
    expires_at: datetime
    proposed_task: Optional[AIPendingTaskProposal] = None
    proposed_task_update: Optional[AIPendingTaskUpdateProposal] = None
    proposed_completion: Optional[AIPendingCompleteTaskPreview] = None
    proposed_calendar_event: Optional[AIPendingCalendarEventProposal] = None
    proposed_calendar_event_update: Optional[AIPendingCalendarEventUpdateProposal] = None
    proposed_calendar_event_delete: Optional[AIPendingCalendarEventDeleteProposal] = None
    proposed_draft_message: Optional[AIPendingDraftMessageProposal] = None
    proposed_finance_transaction: Optional[Dict[str, Any]] = None
    proposed_finance_bill: Optional[Dict[str, Any]] = None
    proposed_finance_subscription: Optional[Dict[str, Any]] = None

    @model_validator(mode="after")
    def validate_action_payload_shape(self) -> "AIPendingAction":
        expected_field_by_type = {
            "create_task": "proposed_task",
            "update_task": "proposed_task_update",
            "complete_task": "proposed_completion",
            "create_calendar_event": "proposed_calendar_event",
            "update_calendar_event": "proposed_calendar_event_update",
            "delete_calendar_event": "proposed_calendar_event_delete",
            "draft_message": "proposed_draft_message",
            "create_finance_transaction": "proposed_finance_transaction",
            "create_finance_bill": "proposed_finance_bill",
            "create_finance_subscription": "proposed_finance_subscription",
        }
        expected_field = expected_field_by_type[self.action_type]
        if getattr(self, expected_field) is None:
            raise ValueError(f"{self.action_type} pending action requires {expected_field}.")
        for field_name in expected_field_by_type.values():
            if field_name != expected_field and getattr(self, field_name) is not None:
                raise ValueError(
                    f"{self.action_type} pending action requires {expected_field} only."
                )
        return self


class AIToolChoice(BaseModel):
    """
    Provider-independent tool selection constraint.
    """

    model_config = ConfigDict(extra="forbid")

    mode: Literal["auto", "none", "required", "tool"] = "auto"
    tool_name: Optional[str] = Field(default=None, min_length=1, max_length=64)

    @model_validator(mode="after")
    def validate_choice(self) -> "AIToolChoice":
        if self.mode == "tool":
            if self.tool_name is None:
                raise ValueError("tool_name is required when AIToolChoice.mode == 'tool'.")
            _validate_tool_name(self.tool_name, field_label="AIToolChoice.tool_name")
        else:
            if self.tool_name is not None:
                raise ValueError(
                    f"tool_name must be None when AIToolChoice.mode == '{self.mode}'."
                )
        return self

    @classmethod
    def auto(cls) -> "AIToolChoice":
        return cls(mode="auto")

    @classmethod
    def none(cls) -> "AIToolChoice":
        return cls(mode="none")

    @classmethod
    def required(cls) -> "AIToolChoice":
        return cls(mode="required")

    @classmethod
    def for_tool(cls, tool_name: str) -> "AIToolChoice":
        return cls(mode="tool", tool_name=tool_name)


def validate_conversation_messages(
    messages: Sequence[AIMessage],
    *,
    require_complete_exchanges: bool = True,
) -> None:
    """
    Validate conversation-level tool-call and tool-result protocol invariants:
    - Reject empty message histories.
    - Reject globally duplicate tool_call IDs across assistant turns.
    - Ensure every role='tool' result correlates to an active preceding assistant tool call.
    - Reject duplicate tool results for the same tool_call_id.
    - Reject tool-result name mismatches when name is specified.
    - Reject interrupted or incomplete tool-call exchanges (missing tool results).
    """
    if not messages:
        raise ValueError("Conversation must contain at least one message.")

    seen_call_ids: Set[str] = set()
    pending_calls: Dict[str, AIToolCall] = {}
    answered_in_turn: Set[str] = set()

    for idx, msg in enumerate(messages):
        if msg.role == "tool":
            call_id = msg.tool_call_id
            assert call_id is not None  # Guaranteed by AIMessage invariant
            if not pending_calls:
                if call_id in answered_in_turn:
                    raise ValueError(
                        f"Duplicate tool result for tool_call_id '{call_id}' at message index {idx}."
                    )
                raise ValueError(
                    f"Unmatched tool result for tool_call_id '{call_id}' at message index {idx} with no preceding pending assistant tool call."
                )
            if call_id not in pending_calls:
                if call_id in answered_in_turn:
                    raise ValueError(
                        f"Duplicate tool result for tool_call_id '{call_id}' at message index {idx}."
                    )
                raise ValueError(
                    f"Unmatched tool result for tool_call_id '{call_id}' at message index {idx}."
                )
            matched_call = pending_calls.pop(call_id)
            if msg.name is not None and msg.name != matched_call.name:
                raise ValueError(
                    f"Tool result name '{msg.name}' at message index {idx} does not match tool call name '{matched_call.name}' for tool_call_id '{call_id}'."
                )
            answered_in_turn.add(call_id)
        else:
            if pending_calls:
                missing_ids = ", ".join(sorted(pending_calls.keys()))
                raise ValueError(
                    f"Incomplete tool-call exchange before message index {idx} (role='{msg.role}'); missing tool results for tool_call_id(s): {missing_ids}."
                )
            answered_in_turn.clear()
            if msg.role == "assistant" and msg.tool_calls:
                for tc in msg.tool_calls:
                    if tc.id in seen_call_ids:
                        raise ValueError(
                            f"Duplicate tool_call_id '{tc.id}' at message index {idx}."
                        )
                    seen_call_ids.add(tc.id)
                    pending_calls[tc.id] = tc

    if require_complete_exchanges and pending_calls:
        missing_ids = ", ".join(sorted(pending_calls.keys()))
        raise ValueError(
            f"Incomplete tool-call exchange at end of conversation; missing tool results for tool_call_id(s): {missing_ids}."
        )


AIMessage.model_rebuild()


class AIUsage(BaseModel):
    prompt_tokens: Optional[int] = Field(default=None, ge=0)
    completion_tokens: Optional[int] = Field(default=None, ge=0)
    total_tokens: Optional[int] = Field(default=None, ge=0)


class TimeoutPolicy(BaseModel):
    connect_seconds: float = Field(default=5.0, gt=0, le=60)
    read_seconds: float = Field(default=30.0, gt=0, le=300)
    total_seconds: float = Field(default=30.0, gt=0, le=300)


class RetryPolicy(BaseModel):
    max_retries: int = Field(default=2, ge=0, le=5)
    initial_backoff_seconds: float = Field(default=0.5, ge=0.0, le=10.0)
    max_backoff_seconds: float = Field(default=8.0, ge=0.0, le=60.0)
    retry_on_statuses: List[int] = Field(default_factory=lambda: [429, 502, 503, 504])


class ProviderPrivacyProfile(BaseModel):
    """
    Describes what sensitivity levels a provider may accept under current server
    configuration, clearly distinguishing local config from independent verification.
    """

    max_allowed_privacy_level: PrivacyLevel
    configured_zdr_flag: bool = False
    zdr_verification_state: ZDRVerificationState = ZDRVerificationState.NOT_ENABLED
    provider_account_zdr_verified: bool = False
    configured_tier: Optional[str] = None
    routing_zdr_requested: bool = False
    routing_enforces_zdr: bool = False
    trains_on_data_under_current_tier: Optional[bool] = None
    allows_personal_context: bool = False
    allows_minimized_finance_context: bool = False
    allows_raw_financial_records: bool = False
    policy_note: str


class ModelCapabilities(BaseModel):
    """
    Model-specific capability flags. Models never automatically inherit
    capabilities from another model on the same provider.
    """

    model_config = ConfigDict(extra="forbid")

    model_id: str = Field(..., min_length=1, max_length=120)
    supports_tool_calling: bool = False
    supports_parallel_tool_calling: bool = False
    supports_tool_choice: bool = False
    supports_streaming: bool = False
    supports_json_mode: bool = False
    capability_note: str = ""


class ProviderCapabilities(BaseModel):
    provider_id: str
    display_name: str
    role: Literal["primary", "secondary", "third", "test_only"]
    is_production_provider: bool = True
    is_implemented: bool = False
    is_configured: bool = False
    is_available: bool = False
    supports_streaming: bool = False
    supports_tool_calling: bool = False
    supports_parallel_tool_calling: bool = False
    supports_tool_choice: bool = False
    supports_json_mode: bool = False
    allowed_models: List[str] = Field(default_factory=list)
    default_model: str
    model_capabilities: Dict[str, ModelCapabilities] = Field(default_factory=dict)
    privacy_profile: ProviderPrivacyProfile


class UserPrivacyPermissions(BaseModel):
    """
    Server-derived permissions for a user session (never accepted raw from client claims).
    All personal and sensitive category permissions fail closed (False) by default:
    - allow_general_context permits Level 1 non-personal chat (subject to ephemeral ZDR rules)
    - allow_tasks_context, allow_calendar_context, allow_habits_context, and
      allow_preferences_context govern their respective structured Level 2 categories
    - allow_personal_context governs unstructured Level 2 personal disclosures / PII only
      and never acts as an umbrella for Tasks, Calendar, Habits, or Preferences
    - allow_finance_context and allow_private_notes govern Level 3 contexts independently
      and require verified ZDR + minimized payloads.
    ephemeral_mode=True restricts outbound requests to Level 1 general chat with zero
    context injection, non-persistence, and strictest verifiable provider eligibility.
    """

    allow_general_context: bool = True
    allow_tasks_context: bool = False
    allow_tasks_write: bool = False
    allow_calendar_context: bool = False
    allow_calendar_write: bool = False
    allow_habits_context: bool = False
    allow_preferences_context: bool = False
    allow_personal_context: bool = False
    allow_finance_context: bool = False
    allow_private_notes: bool = False
    ephemeral_mode: bool = False
    _is_fail_closed_baseline: bool = PrivateAttr(default=False)


class RuntimePrivacyRestrictions(BaseModel):
    """
    Optional runtime narrowing restrictions layered over persisted DB consent.

    Each boolean field is tri-state:
    - `None`: No additional runtime restriction (preserves persisted DB consent).
    - `False`: Explicit runtime denial (forces effective permission to `False`).
    - `True`: No runtime denial added (cannot escalate a `False` DB permission to `True`).

    Setting `ephemeral_mode=True` forces ephemeral mode and disables all Level 2/3
    personal and sensitive permissions.
    """

    model_config = ConfigDict(extra="forbid")

    allow_general_context: Optional[bool] = None
    allow_tasks_context: Optional[bool] = None
    allow_tasks_write: Optional[bool] = None
    allow_calendar_context: Optional[bool] = None
    allow_calendar_write: Optional[bool] = None
    allow_habits_context: Optional[bool] = None
    allow_preferences_context: Optional[bool] = None
    allow_personal_context: Optional[bool] = None
    allow_finance_context: Optional[bool] = None
    allow_private_notes: Optional[bool] = None
    ephemeral_mode: Optional[bool] = None


def intersect_privacy_permissions(
    base_permissions: UserPrivacyPermissions,
    *,
    runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
    runtime_permissions: Optional[UserPrivacyPermissions] = None,
    ephemeral_mode: bool = False,
) -> UserPrivacyPermissions:
    """
    Compute effective permissions using `base_permissions` as the strict upper boundary.

    Effective rule:
    - `effective_permission = base_permission AND runtime_restriction`
    - When a restriction field is `None` (unspecified), `base_permission` is preserved.
    - When a restriction or runtime permission flag is `False`, effective permission is `False`.
    - When `ephemeral_mode=True` from any source, all Level 2/3 flags become `False`.
    """
    effective_ephemeral = bool(
        base_permissions.ephemeral_mode
        or ephemeral_mode
        or (
            runtime_restrictions.ephemeral_mode is True
            if runtime_restrictions is not None
            else False
        )
        or (
            runtime_permissions.ephemeral_mode
            if runtime_permissions is not None
            else False
        )
    )

    def _narrow(field: str) -> bool:
        val = bool(getattr(base_permissions, field))
        if runtime_restrictions is not None:
            restr = getattr(runtime_restrictions, field)
            if restr is not None:
                val = val and bool(restr)
        if runtime_permissions is not None:
            val = val and bool(getattr(runtime_permissions, field))
        return val

    allow_general = _narrow("allow_general_context")
    if effective_ephemeral:
        return UserPrivacyPermissions(
            allow_general_context=allow_general,
            allow_tasks_context=False,
            allow_tasks_write=False,
            allow_calendar_context=False,
            allow_calendar_write=False,
            allow_habits_context=False,
            allow_preferences_context=False,
            allow_personal_context=False,
            allow_finance_context=False,
            allow_private_notes=False,
            ephemeral_mode=True,
        )

    return UserPrivacyPermissions(
        allow_general_context=allow_general,
        allow_tasks_context=_narrow("allow_tasks_context"),
        allow_tasks_write=_narrow("allow_tasks_write"),
        allow_calendar_context=_narrow("allow_calendar_context"),
        allow_calendar_write=_narrow("allow_calendar_write"),
        allow_habits_context=_narrow("allow_habits_context"),
        allow_preferences_context=_narrow("allow_preferences_context"),
        allow_personal_context=_narrow("allow_personal_context"),
        allow_finance_context=_narrow("allow_finance_context"),
        allow_private_notes=_narrow("allow_private_notes"),
        ephemeral_mode=False,
    )


class ContextItem(BaseModel):
    """
    Server-constructed context unit stamped with its real backend source.
    """

    source: ContextSource
    summary_text: str = ""
    contains_raw_financial_records: bool = False
    metadata: Dict[str, Any] = Field(default_factory=dict)


class FreeTextPrivacyAssessment(BaseModel):
    """
    Deterministic multi-signal classification result for free-text content.
    Automated heuristics are conservative and cannot detect every sensitive disclosure.
    """

    level: PrivacyLevel
    certainty: ClassificationCertainty
    detection_signals: List[str] = Field(default_factory=list)
    redactions_applied: int = 0
    sanitized_text: str


class PrivacyEvaluationResult(BaseModel):
    effective_privacy_level: PrivacyLevel
    classification_certainty: ClassificationCertainty = ClassificationCertainty.CONFIRMED
    detection_signals: List[str] = Field(default_factory=list)
    ephemeral_mode: bool = False
    persist_conversation: bool = True
    sources_evaluated: List[ContextSource] = Field(default_factory=list)
    redactions_applied: int = 0
    sanitized_messages: List[AIMessage]
    sanitized_context_notes: List[str] = Field(default_factory=list)
    policy_summary: str
    limitations_note: str = (
        "Automated Stage 1 classification uses conservative rules and heuristics; "
        "it cannot guarantee identification of every possible sensitive disclosure."
    )


class NormalizedAIRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: str
    user_id: int
    provider: str
    model: str
    system_instruction: Optional[str] = Field(default=None)
    messages: List[AIMessage]
    temperature: float = Field(default=0.4, ge=0.0, le=2.0)
    max_tokens: int = Field(default=1024, ge=1, le=8192)
    timeout_policy: TimeoutPolicy = Field(default_factory=TimeoutPolicy)
    retry_policy: RetryPolicy = Field(default_factory=RetryPolicy)
    tools: List[AIToolDefinition] = Field(default_factory=list)
    tool_choice: Optional[AIToolChoice] = None
    parallel_tool_calls: Optional[bool] = None
    stream: bool = False
    privacy_level: PrivacyLevel
    classification_certainty: ClassificationCertainty = ClassificationCertainty.CONFIRMED
    ephemeral_mode: bool = False
    persist_conversation: bool = True
    privacy_policy_summary: str = ""

    @field_validator("tool_choice", mode="before")
    @classmethod
    def coerce_tool_choice_shorthand(cls, value: Any) -> Any:
        if isinstance(value, str):
            if value in ("auto", "none", "required"):
                return AIToolChoice(mode=value)
            raise ValueError(
                "String tool_choice shorthand must be one of 'auto', 'none', or 'required'. "
                "Use AIToolChoice(mode='tool', tool_name=...) to force a specific tool."
            )
        return value

    @model_validator(mode="after")
    def validate_protocol_invariants(self) -> "NormalizedAIRequest":
        validate_conversation_messages(
            self.messages,
            require_complete_exchanges=True,
        )

        seen_tool_names: Set[str] = set()
        for tool in self.tools:
            if tool.name in seen_tool_names:
                raise ValueError(f"Duplicate tool definition name '{tool.name}'.")
            seen_tool_names.add(tool.name)

        if self.tool_choice is not None:
            if not self.tools:
                raise ValueError("tool_choice cannot be set when tools is empty.")
            if (
                self.tool_choice.mode == "tool"
                and self.tool_choice.tool_name not in seen_tool_names
            ):
                raise ValueError(
                    f"tool_choice references undeclared tool '{self.tool_choice.tool_name}'."
                )

        if self.parallel_tool_calls is True and not self.tools:
            raise ValueError("parallel_tool_calls=True cannot be set when tools is empty.")

        return self


class NormalizedAIResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: str
    provider: str
    model: str
    content: Optional[str] = None
    finish_reason: str = "stop"
    tool_calls: List[AIToolCall] = Field(default_factory=list)
    usage: AIUsage = Field(default_factory=AIUsage)
    latency_ms: int = Field(default=0, ge=0)
    privacy_level: PrivacyLevel
    privacy_sanitized: bool = True
    ephemeral_mode: bool = False
    persisted: bool = False
    is_mock: bool = False
    pending_action: Optional[AIPendingAction] = None
    pending_actions: List[AIPendingAction] = Field(default_factory=list)
    task_composer: Optional[AITaskComposerDraft] = None
    recommendation: Optional[AIRecommendationResponse] = None
    approval_prompt: Optional[AIApprovalPromptResponse] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    @model_validator(mode="after")
    def validate_response_invariants(self) -> "NormalizedAIResponse":
        if self.content is not None:
            if not isinstance(self.content, str) or not self.content.strip():
                raise ValueError(
                    "Response content, when provided, must be a non-empty non-whitespace string."
                )
        if not self.tool_calls and self.content is None:
            raise ValueError(
                "NormalizedAIResponse requires non-empty content when tool_calls is empty."
            )
        seen_ids: Set[str] = set()
        for tc in self.tool_calls:
            if tc.id in seen_ids:
                raise ValueError(
                    f"NormalizedAIResponse contains duplicate tool_call id '{tc.id}'."
                )
            seen_ids.add(tc.id)
        return self

    def to_assistant_message(self) -> AIMessage:
        return AIMessage(
            role="assistant",
            content=self.content,
            tool_calls=list(self.tool_calls),
        )


class AIStreamChunk(BaseModel):
    request_id: str
    provider: str
    model: str
    delta_text: str = ""
    done: bool = False
    finish_reason: Optional[str] = None
    usage: Optional[AIUsage] = None
