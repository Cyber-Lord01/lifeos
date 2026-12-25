"""Approved AI tool schemas, registry, handlers, and executor (lazy public exports)."""

from importlib import import_module
from typing import TYPE_CHECKING, Any, Dict, Tuple

if TYPE_CHECKING:
    from app.ai.tools.executor import ToolExecutor
    from app.ai.tools.handlers import (
        handle_get_calendar_event,
        handle_get_task,
        handle_list_calendar_events,
        handle_list_tasks,
        handle_prepare_task_composer,
        handle_propose_complete_task,
        handle_propose_create_calendar_event,
        handle_propose_create_task,
        handle_propose_delete_calendar_event,
        handle_propose_update_calendar_event,
        serialize_minimized_calendar_event,
        serialize_minimized_task,
    )
    from app.ai.tools.registry import (
        APPROVED_TOOL_DOMAINS,
        DEFAULT_TOOL_REGISTRY,
        ToolRegistration,
        ToolRegistry,
        build_default_tool_registry,
    )
    from app.ai.tools.schemas import (
        GetCalendarEventArgs,
        GetTaskArgs,
        ListCalendarEventsArgs,
        ListTasksArgs,
        MAX_ORCHESTRATION_BUDGET_SECONDS,
        MAX_PROVIDER_ROUND_TRIPS,
        MAX_TOOL_CALLS_PER_REQUEST,
        MAX_TOOL_CALLS_PER_RESPONSE,
        MAX_TOOL_LIST_LIMIT,
        MAX_TOOL_OUTPUT_BYTES,
        PrepareTaskComposerArgs,
        ProposeCompleteTaskArgs,
        ProposeCreateCalendarEventArgs,
        ProposeCreateTaskArgs,
        ProposeDeleteCalendarEventArgs,
        ProposeUpdateCalendarEventArgs,
        TOOL_ARGUMENT_SPECS,
    )

_EXPORT_MAP: Dict[str, Tuple[str, str]] = {
    "ToolExecutor": ("app.ai.tools.executor", "ToolExecutor"),
    "handle_get_calendar_event": ("app.ai.tools.handlers", "handle_get_calendar_event"),
    "handle_get_task": ("app.ai.tools.handlers", "handle_get_task"),
    "handle_list_calendar_events": ("app.ai.tools.handlers", "handle_list_calendar_events"),
    "handle_list_tasks": ("app.ai.tools.handlers", "handle_list_tasks"),
    "handle_prepare_task_composer": ("app.ai.tools.handlers", "handle_prepare_task_composer"),
    "handle_propose_complete_task": ("app.ai.tools.handlers", "handle_propose_complete_task"),
    "handle_propose_create_calendar_event": (
        "app.ai.tools.handlers",
        "handle_propose_create_calendar_event",
    ),
    "handle_propose_create_task": ("app.ai.tools.handlers", "handle_propose_create_task"),
    "handle_propose_delete_calendar_event": (
        "app.ai.tools.handlers",
        "handle_propose_delete_calendar_event",
    ),
    "handle_propose_update_calendar_event": (
        "app.ai.tools.handlers",
        "handle_propose_update_calendar_event",
    ),
    "serialize_minimized_calendar_event": (
        "app.ai.tools.handlers",
        "serialize_minimized_calendar_event",
    ),
    "serialize_minimized_task": ("app.ai.tools.handlers", "serialize_minimized_task"),
    "APPROVED_TOOL_DOMAINS": ("app.ai.tools.registry", "APPROVED_TOOL_DOMAINS"),
    "DEFAULT_TOOL_REGISTRY": ("app.ai.tools.registry", "DEFAULT_TOOL_REGISTRY"),
    "ToolRegistration": ("app.ai.tools.registry", "ToolRegistration"),
    "ToolRegistry": ("app.ai.tools.registry", "ToolRegistry"),
    "build_default_tool_registry": ("app.ai.tools.registry", "build_default_tool_registry"),
    "GetCalendarEventArgs": ("app.ai.tools.schemas", "GetCalendarEventArgs"),
    "GetTaskArgs": ("app.ai.tools.schemas", "GetTaskArgs"),
    "ListCalendarEventsArgs": ("app.ai.tools.schemas", "ListCalendarEventsArgs"),
    "ListTasksArgs": ("app.ai.tools.schemas", "ListTasksArgs"),
    "MAX_ORCHESTRATION_BUDGET_SECONDS": (
        "app.ai.tools.schemas",
        "MAX_ORCHESTRATION_BUDGET_SECONDS",
    ),
    "MAX_PROVIDER_ROUND_TRIPS": ("app.ai.tools.schemas", "MAX_PROVIDER_ROUND_TRIPS"),
    "MAX_TOOL_CALLS_PER_REQUEST": ("app.ai.tools.schemas", "MAX_TOOL_CALLS_PER_REQUEST"),
    "MAX_TOOL_CALLS_PER_RESPONSE": ("app.ai.tools.schemas", "MAX_TOOL_CALLS_PER_RESPONSE"),
    "MAX_TOOL_LIST_LIMIT": ("app.ai.tools.schemas", "MAX_TOOL_LIST_LIMIT"),
    "MAX_TOOL_OUTPUT_BYTES": ("app.ai.tools.schemas", "MAX_TOOL_OUTPUT_BYTES"),
    "PrepareTaskComposerArgs": ("app.ai.tools.schemas", "PrepareTaskComposerArgs"),
    "ProposeCompleteTaskArgs": ("app.ai.tools.schemas", "ProposeCompleteTaskArgs"),
    "ProposeCreateCalendarEventArgs": ("app.ai.tools.schemas", "ProposeCreateCalendarEventArgs"),
    "ProposeCreateTaskArgs": ("app.ai.tools.schemas", "ProposeCreateTaskArgs"),
    "ProposeDeleteCalendarEventArgs": (
        "app.ai.tools.schemas",
        "ProposeDeleteCalendarEventArgs",
    ),
    "ProposeUpdateCalendarEventArgs": (
        "app.ai.tools.schemas",
        "ProposeUpdateCalendarEventArgs",
    ),
    "TOOL_ARGUMENT_SPECS": ("app.ai.tools.schemas", "TOOL_ARGUMENT_SPECS"),
}

__all__ = [
    "APPROVED_TOOL_DOMAINS",
    "DEFAULT_TOOL_REGISTRY",
    "GetCalendarEventArgs",
    "GetTaskArgs",
    "ListCalendarEventsArgs",
    "ListTasksArgs",
    "MAX_ORCHESTRATION_BUDGET_SECONDS",
    "MAX_PROVIDER_ROUND_TRIPS",
    "MAX_TOOL_CALLS_PER_REQUEST",
    "MAX_TOOL_CALLS_PER_RESPONSE",
    "MAX_TOOL_LIST_LIMIT",
    "MAX_TOOL_OUTPUT_BYTES",
    "PrepareTaskComposerArgs",
    "ProposeCompleteTaskArgs",
    "ProposeCreateCalendarEventArgs",
    "ProposeCreateTaskArgs",
    "ProposeDeleteCalendarEventArgs",
    "ProposeUpdateCalendarEventArgs",
    "TOOL_ARGUMENT_SPECS",
    "ToolExecutor",
    "ToolRegistration",
    "ToolRegistry",
    "build_default_tool_registry",
    "handle_get_calendar_event",
    "handle_get_task",
    "handle_list_calendar_events",
    "handle_list_tasks",
    "handle_prepare_task_composer",
    "handle_propose_complete_task",
    "handle_propose_create_calendar_event",
    "handle_propose_create_task",
    "handle_propose_delete_calendar_event",
    "handle_propose_update_calendar_event",
    "serialize_minimized_calendar_event",
    "serialize_minimized_task",
]


def __getattr__(name: str) -> Any:
    spec = _EXPORT_MAP.get(name)
    if spec is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    module_name, attr_name = spec
    value = getattr(import_module(module_name), attr_name)
    globals()[name] = value
    return value


def __dir__() -> list[str]:
    return sorted(set(globals()) | set(__all__))
