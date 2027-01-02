"""Provider-independent registry for approved AI domain tools."""

from dataclasses import dataclass
from typing import Dict, Final, List, Literal, Optional, Type

from app.ai.errors import InvalidAIRequestError
from app.ai.provenance import TRUSTED_DOMAIN_TOOL_SOURCES
from app.ai.tools.schemas import (
    TOOL_ARGUMENT_SPECS,
    _StrictToolArgsBase,
)
from app.ai.types import (
    AIToolDefinition,
    ContextSource,
    UserPrivacyPermissions,
)

PermissionDomain = Literal["tasks", "tasks_write", "calendar", "calendar_write", "general", "finance"]

APPROVED_TOOL_DOMAINS: Final[Dict[str, tuple[PermissionDomain, ContextSource]]] = {
    "list_tasks": ("tasks", ContextSource.TASKS),
    "get_task": ("tasks", ContextSource.TASKS),
    "prepare_task_composer": ("tasks_write", ContextSource.TASKS_WRITE),
    "propose_create_task": ("tasks_write", ContextSource.TASKS_WRITE),
    "propose_update_task": ("tasks_write", ContextSource.TASKS_WRITE),
    "propose_complete_task": ("tasks_write", ContextSource.TASKS_WRITE),
    "list_calendar_events": ("calendar", ContextSource.CALENDAR),
    "get_calendar_event": ("calendar", ContextSource.CALENDAR),
    "propose_create_calendar_event": ("calendar_write", ContextSource.CALENDAR_WRITE),
    "propose_update_calendar_event": ("calendar_write", ContextSource.CALENDAR_WRITE),
    "propose_delete_calendar_event": ("calendar_write", ContextSource.CALENDAR_WRITE),
    "propose_draft_message": ("general", ContextSource.GENERAL),
    "get_finance_summary": ("finance", ContextSource.FINANCE_TRANSACTIONS),
    "propose_create_transaction": ("finance", ContextSource.FINANCE_TRANSACTIONS),
    "propose_create_bill": ("finance", ContextSource.FINANCE_BILLS),
    "propose_create_subscription": ("finance", ContextSource.FINANCE_SUBSCRIPTIONS),
}

# All registered Copilot tools are advertised directly for inline action cards.
_NON_ADVERTISED_CHAT_TOOLS: Final[frozenset[str]] = frozenset()

_APPROVED_TOOL_DESCRIPTIONS: Final[Dict[str, str]] = {
    "list_tasks": (
        "Read-only search and bounded list (up to 25 items) of the authenticated user's "
        "LifeOS tasks, supporting search text, status, priority, category, domain, "
        "schedule bucket, and timezone-aware due-date filters."
    ),
    "get_task": (
        "Read-only lookup of a single LifeOS task owned by the authenticated user "
        "by either numeric task_id or stable client_id/UUID."
    ),
    "prepare_task_composer": (
        "Prepare a non-mutating, editable Copilot Task Composer draft for any new task-creation "
        "request or conversational draft refinement. Validates extracted fields without creating "
        "a Task row or AIActionConfirmation row; the user reviews/edits and submits the draft "
        "separately for confirmation."
    ),
    "propose_create_task": (
        "Prepare and persist a single pending Task creation proposal for explicit user confirmation. "
        "Validates task fields and creates only a pending approval record (status='pending'); "
        "never creates a Task directly without user confirmation."
    ),
    "propose_update_task": (
        "Prepare and persist a pending Task update/reschedule proposal for explicit user confirmation. "
        "Resolves one existing owned Task by task_id and/or client_id from prior task lookup, "
        "validates updated fields (title, description, due_date, time_slot, priority, schedule_bucket), "
        "and creates a pending approval record (status='pending'); never mutates a Task without user confirmation."
    ),
    "propose_complete_task": (
        "Prepare and persist a single pending Task completion proposal for explicit user confirmation. "
        "Resolves one existing incomplete owned Task by task_id and/or client_id and creates only a "
        "pending approval record (status='pending'); never completes a Task directly without user confirmation."
    ),
    "list_calendar_events": (
        "Read-only search and bounded list (up to 25 items) of the authenticated user's "
        "calendar events, supporting search text, category, exact/range dates, and "
        "timezone-aware relative date expressions."
    ),
    "get_calendar_event": (
        "Read-only lookup of a single calendar event owned by the authenticated user "
        "by either numeric event_id or stable client_id/UUID."
    ),
    "propose_create_calendar_event": (
        "Prepare and persist a single pending Calendar event creation proposal for explicit user confirmation. "
        "Validates date, start/end times, duration, and category, checks same-date overlaps, and creates "
        "only a pending approval record (status='pending'); never creates a Calendar event directly without user confirmation."
    ),
    "propose_update_calendar_event": (
        "Prepare and persist a single pending Calendar event update or reschedule proposal for explicit user confirmation. "
        "Resolves one existing owned Calendar event by exact event_id and/or client_id from prior calendar lookup, "
        "validates updated fields and overlaps, and creates only a pending approval record (status='pending'); "
        "never updates a Calendar event directly without user confirmation."
    ),
    "propose_delete_calendar_event": (
        "Prepare and persist a single pending Calendar event deletion proposal for explicit user confirmation. "
        "Resolves one existing owned Calendar event by exact event_id and/or client_id from prior calendar lookup, "
        "captures an authoritative pre-deletion snapshot, and creates only a pending approval record (status='pending'); "
        "never deletes a Calendar event directly without user confirmation."
    ),
    "propose_draft_message": (
        "Prepare and persist a pending editable message draft (email, team note, SMS, or Slack message) "
        "for explicit user review and approval. Never sends external messages automatically."
    ),
    "get_finance_summary": (
        "Read-only minimized summary of the authenticated user's monthly spending, income, budget pace, "
        "upcoming unpaid bills, and active subscriptions. Only permitted when allow_finance_context is enabled."
    ),
    "propose_create_transaction": (
        "Prepare and persist a pending expense (debit) or income (credit) transaction proposal for explicit "
        "user confirmation. Strictly gated by allow_finance_context; never records a transaction without confirmation."
    ),
    "propose_create_bill": (
        "Prepare and persist a pending recurring or upcoming bill proposal for explicit user confirmation. "
        "Strictly gated by allow_finance_context; never adds a bill without user confirmation."
    ),
    "propose_create_subscription": (
        "Prepare and persist a pending subscription tracking proposal for explicit user confirmation. "
        "Strictly gated by allow_finance_context; never adds a subscription without user confirmation."
    ),
}


@dataclass(frozen=True, slots=True)
class ToolRegistration:
    """Declarative metadata entry linking a tool definition to its domain and schema."""

    name: str
    domain: PermissionDomain
    context_source: ContextSource
    args_model: Type[_StrictToolArgsBase]
    definition: AIToolDefinition


class ToolRegistry:
    """Registry of approved, permission-gated read-only AI tool definitions.

    Maintains tool schemas strictly separate from domain-service execution handlers.
    Rejects duplicate registrations and any unapproved/Finance/Private-Notes tools.
    """

    def __init__(self, *, populate_defaults: bool = False) -> None:
        self._entries: Dict[str, ToolRegistration] = {}
        if populate_defaults:
            for tool_name in APPROVED_TOOL_DOMAINS:
                domain, source = APPROVED_TOOL_DOMAINS[tool_name]
                spec = TOOL_ARGUMENT_SPECS[tool_name]
                definition = AIToolDefinition(
                    name=tool_name,
                    description=_APPROVED_TOOL_DESCRIPTIONS[tool_name],
                    parameters_schema=spec.parameters_schema,
                )
                self.register(
                    ToolRegistration(
                        name=tool_name,
                        domain=domain,
                        context_source=source,
                        args_model=spec.args_model,
                        definition=definition,
                    )
                )

    def register(self, entry: ToolRegistration) -> None:
        """Register one approved read-only tool, rejecting duplicates or unapproved tools."""
        if entry.name != entry.definition.name:
            raise ValueError(
                f"Tool registration name '{entry.name}' does not match definition name '{entry.definition.name}'."
            )
        approved = APPROVED_TOOL_DOMAINS.get(entry.name)
        if approved is None or entry.name not in TRUSTED_DOMAIN_TOOL_SOURCES:
            raise ValueError(
                f"Tool '{entry.name}' is not in the approved read-only Stage 4.2C allowlist."
            )
        expected_domain, expected_source = approved
        if entry.domain != expected_domain or entry.context_source != expected_source:
            raise ValueError(
                f"Tool '{entry.name}' domain/source does not match approved policy."
            )
        if entry.name in self._entries:
            raise ValueError(f"Duplicate tool registration for '{entry.name}'.")
        self._entries[entry.name] = entry

    def is_registered(self, tool_name: str) -> bool:
        return tool_name in self._entries

    def list_names(self) -> List[str]:
        return list(self._entries.keys())

    def get_registration(self, tool_name: str) -> ToolRegistration:
        """Return registration metadata or fail closed for undeclared tool names."""
        entry = self._entries.get(tool_name)
        if entry is None:
            raise InvalidAIRequestError(
                f"Tool '{tool_name}' is not registered or permitted."
            )
        return entry

    def get_definition(self, tool_name: str) -> AIToolDefinition:
        """Return a deep copy of a registered `AIToolDefinition`."""
        return self.get_registration(tool_name).definition.model_copy(deep=True)

    def list_definitions(self) -> List[AIToolDefinition]:
        """Return all registered tool definitions as provider-compatible `AIToolDefinition`s."""
        return [entry.definition.model_copy(deep=True) for entry in self._entries.values()]

    @staticmethod
    def is_domain_permitted(
        domain: PermissionDomain,
        permissions: Optional[UserPrivacyPermissions],
    ) -> bool:
        """Return True iff server-resolved permissions explicitly permit `domain`."""
        if permissions is None or permissions.ephemeral_mode:
            return False
        if domain == "tasks":
            return bool(permissions.allow_tasks_context)
        if domain == "tasks_write":
            return bool(permissions.allow_tasks_write)
        if domain == "calendar":
            return bool(permissions.allow_calendar_context)
        if domain == "calendar_write":
            return bool(permissions.allow_calendar_write)
        if domain == "finance":
            return bool(permissions.allow_finance_context)
        if domain == "general":
            return bool(permissions.allow_personal_context)
        return False

    @staticmethod
    def is_entry_permitted(
        entry: ToolRegistration,
        permissions: Optional[UserPrivacyPermissions],
    ) -> bool:
        """Return True iff server-resolved permissions explicitly permit `entry`."""
        if permissions is None or permissions.ephemeral_mode:
            return False
        if entry.name in ("propose_complete_task", "propose_update_task"):
            return bool(
                permissions.allow_tasks_context and permissions.allow_tasks_write
            )
        if entry.name in ("propose_update_calendar_event", "propose_delete_calendar_event"):
            return bool(
                permissions.allow_calendar_context and permissions.allow_calendar_write
            )
        return ToolRegistry.is_domain_permitted(entry.domain, permissions)

    def list_permitted_definitions(
        self,
        permissions: Optional[UserPrivacyPermissions],
    ) -> List[AIToolDefinition]:
        """Filter registered tool definitions strictly by server-resolved permissions."""
        if permissions is None or permissions.ephemeral_mode:
            return []
        return [
            entry.definition.model_copy(deep=True)
            for entry in self._entries.values()
            if entry.name not in _NON_ADVERTISED_CHAT_TOOLS
            and self.is_entry_permitted(entry, permissions)
        ]


def build_default_tool_registry() -> ToolRegistry:
    """Create a fresh default registry containing the four approved Stage 4.2C tools."""
    return ToolRegistry(populate_defaults=True)


DEFAULT_TOOL_REGISTRY: Final[ToolRegistry] = build_default_tool_registry()
