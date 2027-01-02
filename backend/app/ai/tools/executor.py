"""Centralized permission-gated executor for approved Stage 4.2C AI tools."""

from datetime import datetime
import logging
import time
from typing import Any, Callable, Dict, Final, List, Optional

from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.ai.errors import AIError, InvalidAIRequestError, PrivacyPolicyBlockedError
from app.ai.provenance import mint_trusted_tool_result
from app.ai.tools.handlers import (
    CalendarEventIdentifierMismatchError,
    TaskAlreadyCompletedError,
    TaskIdentifierMismatchError,
    handle_get_calendar_event,
    handle_get_finance_summary,
    handle_get_task,
    handle_list_calendar_events,
    handle_list_tasks,
    handle_prepare_task_composer,
    handle_propose_complete_task,
    handle_propose_create_bill,
    handle_propose_create_calendar_event,
    handle_propose_create_subscription,
    handle_propose_create_task,
    handle_propose_create_transaction,
    handle_propose_delete_calendar_event,
    handle_propose_draft_message,
    handle_propose_update_calendar_event,
    handle_propose_update_task,
)
from app.ai.tools.registry import DEFAULT_TOOL_REGISTRY, ToolRegistry
from app.ai.tools.schemas import MAX_TOOL_OUTPUT_BYTES
from app.ai.types import (
    AIPendingAction,
    AITaskComposerDraft,
    AIToolCall,
    AIToolDefinition,
    AIToolResult,
    RuntimePrivacyRestrictions,
    UserPrivacyPermissions,
)
from app.services.ai_permission_service import resolve_effective_privacy_permissions
from app.services.exceptions import (
    CalendarEventNotFoundError,
    DomainValidationError,
    TaskNotFoundError,
)
from app.services.user_preference_service import get_effective_user_timezone

logger = logging.getLogger("lifeos.ai.tools")

_SEALED_HANDLERS: Final[Dict[str, Callable[..., Dict[str, Any]]]] = {
    "list_tasks": handle_list_tasks,
    "get_task": handle_get_task,
    "prepare_task_composer": handle_prepare_task_composer,
    "propose_create_task": handle_propose_create_task,
    "propose_update_task": handle_propose_update_task,
    "propose_complete_task": handle_propose_complete_task,
    "list_calendar_events": handle_list_calendar_events,
    "get_calendar_event": handle_get_calendar_event,
    "propose_create_calendar_event": handle_propose_create_calendar_event,
    "propose_update_calendar_event": handle_propose_update_calendar_event,
    "propose_delete_calendar_event": handle_propose_delete_calendar_event,
    "propose_draft_message": handle_propose_draft_message,
    "get_finance_summary": handle_get_finance_summary,
    "propose_create_transaction": handle_propose_create_transaction,
    "propose_create_bill": handle_propose_create_bill,
    "propose_create_subscription": handle_propose_create_subscription,
}
_LIST_HANDLERS: Final[frozenset[str]] = frozenset(
    {"list_tasks", "list_calendar_events"}
)


class ToolExecutor:
    """Centralized, fail-closed executor for read-only Task and Calendar tools."""

    def __init__(
        self,
        *,
        registry: Optional[ToolRegistry] = None,
        max_output_bytes: int = MAX_TOOL_OUTPUT_BYTES,
    ) -> None:
        if isinstance(max_output_bytes, bool) or max_output_bytes < 512:
            raise ValueError("max_output_bytes must be an integer >= 512.")
        self._registry = registry or DEFAULT_TOOL_REGISTRY
        self._max_output_bytes = max_output_bytes

    @property
    def registry(self) -> ToolRegistry:
        return self._registry

    def list_available_tools(
        self,
        *,
        db: Session,
        user_id: int,
        ephemeral_mode: bool = False,
        runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
        runtime_permissions: Optional[UserPrivacyPermissions] = None,
    ) -> List[AIToolDefinition]:
        """Return tool definitions permitted for `user_id` under server consent."""
        self._validate_authenticated_user_id(user_id)
        effective_perms = resolve_effective_privacy_permissions(
            db,
            user_id,
            runtime_restrictions=runtime_restrictions,
            runtime_permissions=runtime_permissions,
            ephemeral_mode=ephemeral_mode,
        )
        return self._registry.list_permitted_definitions(effective_perms)

    @staticmethod
    def _validate_authenticated_user_id(user_id: Any) -> int:
        if isinstance(user_id, bool) or not isinstance(user_id, int) or user_id <= 0:
            raise InvalidAIRequestError(
                "Authenticated positive user_id is required for tool execution."
            )
        return user_id

    @staticmethod
    def _format_validation_error(tool_name: str, exc: ValidationError) -> str:
        first = exc.errors()[0] if exc.errors() else None
        if first:
            loc = ".".join(str(part) for part in first.get("loc", ()))
            msg = str(first.get("msg", "Invalid tool argument."))
            if loc:
                return f"Invalid arguments for '{tool_name}' ({loc}): {msg}"
            return f"Invalid arguments for '{tool_name}': {msg}"
        return f"Invalid arguments for tool '{tool_name}'."

    def execute(
        self,
        *,
        db: Session,
        user_id: int,
        tool_call: AIToolCall,
        ephemeral_mode: bool = False,
        runtime_restrictions: Optional[RuntimePrivacyRestrictions] = None,
        runtime_permissions: Optional[UserPrivacyPermissions] = None,
        reference_utc: Optional[datetime] = None,
        commit_writes: bool = True,
    ) -> AIToolResult:
        """Validate, authorize, execute, bound, and stamp a registered domain tool call."""
        start = time.monotonic()

        # 1. Validate caller tool-call structure
        if not isinstance(tool_call, AIToolCall):
            try:
                tool_call = AIToolCall.model_validate(tool_call)
            except ValidationError as exc:
                raise InvalidAIRequestError("Invalid tool call structure.") from exc

        # 2. Verify registered + sealed allowlisted handler
        registration = self._registry.get_registration(tool_call.name)
        handler = _SEALED_HANDLERS.get(tool_call.name)
        if handler is None:
            raise InvalidAIRequestError(
                f"Tool '{tool_call.name}' has no approved backend handler."
            )

        # 3. Strictly validate arguments against tool schema (no identity/TZ/permission overrides)
        try:
            validated_args = registration.args_model.model_validate(tool_call.arguments)
        except ValidationError as exc:
            raise InvalidAIRequestError(
                self._format_validation_error(tool_call.name, exc)
            ) from exc

        # 4. Resolve authenticated backend user identity
        auth_user_id = self._validate_authenticated_user_id(user_id)

        # 5. Resolve server-side DB consent and intersect any narrowing runtime constraint
        effective_perms = resolve_effective_privacy_permissions(
            db,
            auth_user_id,
            runtime_restrictions=runtime_restrictions,
            runtime_permissions=runtime_permissions,
            ephemeral_mode=ephemeral_mode,
        )

        # 6. Resolve user's persisted timezone preference
        effective_timezone = get_effective_user_timezone(db, auth_user_id)

        # 7. Enforce fail-closed domain authorization
        if effective_perms.ephemeral_mode:
            raise PrivacyPolicyBlockedError(
                "Domain tool execution is blocked in ephemeral mode."
            )
        if not self._registry.is_entry_permitted(registration, effective_perms):
            if tool_call.name == "propose_complete_task":
                raise PrivacyPolicyBlockedError(
                    "Explicit user consent for both 'tasks' context and 'tasks_write' is required to execute 'propose_complete_task'."
                )
            if tool_call.name in ("propose_update_calendar_event", "propose_delete_calendar_event"):
                raise PrivacyPolicyBlockedError(
                    f"Explicit user consent for both 'calendar' context and 'calendar_write' is required to execute '{tool_call.name}'."
                )
            raise PrivacyPolicyBlockedError(
                f"Explicit user consent for '{registration.domain}' context is required to execute '{tool_call.name}'."
            )

        # 8. Execute domain-service handler strictly scoped to auth_user_id
        pending_action: Optional[AIPendingAction] = None
        task_composer: Optional[AITaskComposerDraft] = None
        try:
            if tool_call.name == "prepare_task_composer":
                payload = handler(
                    db,
                    auth_user_id,
                    validated_args,
                    effective_timezone=effective_timezone,
                    reference_utc=reference_utc,
                    runtime_permissions=runtime_permissions,
                    runtime_restrictions=runtime_restrictions,
                    ephemeral_mode=ephemeral_mode,
                    commit=False,
                    max_output_bytes=self._max_output_bytes,
                )
                task_composer = AITaskComposerDraft.model_validate(payload["task_composer"])
                tool_content = payload["tool_content"]
            elif tool_call.name in (
                "propose_create_task",
                "propose_update_task",
                "propose_complete_task",
                "propose_create_calendar_event",
                "propose_update_calendar_event",
                "propose_delete_calendar_event",
                "propose_draft_message",
                "propose_create_transaction",
                "propose_create_bill",
                "propose_create_subscription",
            ):
                payload = handler(
                    db,
                    auth_user_id,
                    validated_args,
                    effective_timezone=effective_timezone,
                    reference_utc=reference_utc,
                    runtime_permissions=runtime_permissions,
                    runtime_restrictions=runtime_restrictions,
                    ephemeral_mode=ephemeral_mode,
                    commit=commit_writes,
                    max_output_bytes=self._max_output_bytes,
                )
                if tool_call.name == "propose_create_transaction":
                    pending_action = AIPendingAction.model_validate(
                        {
                            "action_id": payload["action_id"],
                            "action_type": payload["action_type"],
                            "status": payload["status"],
                            "expires_at": payload["expires_at"],
                            "proposed_finance_transaction": payload["proposed_finance_transaction"],
                        }
                    )
                    tool_content: Dict[str, Any] = {
                        "status": payload["status"],
                        "action_type": payload["action_type"],
                        "confirmation_required": True,
                        "expires_at": payload["expires_at"],
                        "timezone": payload["timezone"],
                        "proposed_finance_transaction": payload["proposed_finance_transaction"],
                        "notice": "Pending user confirmation. Transaction has NOT been recorded yet.",
                    }
                elif tool_call.name == "propose_create_bill":
                    pending_action = AIPendingAction.model_validate(
                        {
                            "action_id": payload["action_id"],
                            "action_type": payload["action_type"],
                            "status": payload["status"],
                            "expires_at": payload["expires_at"],
                            "proposed_finance_bill": payload["proposed_finance_bill"],
                        }
                    )
                    tool_content = {
                        "status": payload["status"],
                        "action_type": payload["action_type"],
                        "confirmation_required": True,
                        "expires_at": payload["expires_at"],
                        "timezone": payload["timezone"],
                        "proposed_finance_bill": payload["proposed_finance_bill"],
                        "notice": "Pending user confirmation. Bill has NOT been created yet.",
                    }
                elif tool_call.name == "propose_create_subscription":
                    pending_action = AIPendingAction.model_validate(
                        {
                            "action_id": payload["action_id"],
                            "action_type": payload["action_type"],
                            "status": payload["status"],
                            "expires_at": payload["expires_at"],
                            "proposed_finance_subscription": payload["proposed_finance_subscription"],
                        }
                    )
                    tool_content = {
                        "status": payload["status"],
                        "action_type": payload["action_type"],
                        "confirmation_required": True,
                        "expires_at": payload["expires_at"],
                        "timezone": payload["timezone"],
                        "proposed_finance_subscription": payload["proposed_finance_subscription"],
                        "notice": "Pending user confirmation. Subscription has NOT been added yet.",
                    }
                elif tool_call.name == "propose_create_task":
                    pending_action = AIPendingAction.model_validate(
                        {
                            "action_id": payload["action_id"],
                            "action_type": payload["action_type"],
                            "status": payload["status"],
                            "expires_at": payload["expires_at"],
                            "proposed_task": payload["proposed_task"],
                        }
                    )
                    tool_content: Dict[str, Any] = {
                        "status": payload["status"],
                        "action_type": payload["action_type"],
                        "confirmation_required": True,
                        "expires_at": payload["expires_at"],
                        "timezone": payload["timezone"],
                        "proposed_task": payload["proposed_task"],
                        "notice": "Pending user confirmation. Task has NOT been created yet.",
                    }
                elif tool_call.name == "propose_update_task":
                    pending_action = AIPendingAction.model_validate(
                        {
                            "action_id": payload["action_id"],
                            "action_type": payload["action_type"],
                            "status": payload["status"],
                            "expires_at": payload["expires_at"],
                            "proposed_task_update": payload["proposed_task_update"],
                        }
                    )
                    tool_content = {
                        "status": payload["status"],
                        "action_type": payload["action_type"],
                        "confirmation_required": True,
                        "expires_at": payload["expires_at"],
                        "timezone": payload["timezone"],
                        "proposed_task_update": payload["proposed_task_update"],
                        "notice": "Pending user confirmation. Task has NOT been updated yet.",
                    }
                elif tool_call.name == "propose_draft_message":
                    pending_action = AIPendingAction.model_validate(
                        {
                            "action_id": payload["action_id"],
                            "action_type": payload["action_type"],
                            "status": payload["status"],
                            "expires_at": payload["expires_at"],
                            "proposed_draft_message": payload["proposed_draft_message"],
                        }
                    )
                    tool_content = {
                        "status": payload["status"],
                        "action_type": payload["action_type"],
                        "confirmation_required": True,
                        "expires_at": payload["expires_at"],
                        "timezone": payload["timezone"],
                        "proposed_draft_message": payload["proposed_draft_message"],
                        "notice": "Pending user review. Message draft has NOT been approved or sent yet.",
                    }
                elif tool_call.name == "propose_complete_task":
                    pending_action = AIPendingAction.model_validate(
                        {
                            "action_id": payload["action_id"],
                            "action_type": payload["action_type"],
                            "status": payload["status"],
                            "expires_at": payload["expires_at"],
                            "proposed_completion": payload["proposed_completion"],
                        }
                    )
                    tool_content = {
                        "status": payload["status"],
                        "action_type": payload["action_type"],
                        "confirmation_required": True,
                        "expires_at": payload["expires_at"],
                        "timezone": payload["timezone"],
                        "proposed_completion": payload["proposed_completion"],
                        "notice": "Pending user confirmation. Task has NOT been completed yet.",
                    }
                elif tool_call.name == "propose_create_calendar_event":
                    pending_action = AIPendingAction.model_validate(
                        {
                            "action_id": payload["action_id"],
                            "action_type": payload["action_type"],
                            "status": payload["status"],
                            "expires_at": payload["expires_at"],
                            "proposed_calendar_event": payload["proposed_calendar_event"],
                        }
                    )
                    tool_content = {
                        "status": payload["status"],
                        "action_type": payload["action_type"],
                        "confirmation_required": True,
                        "expires_at": payload["expires_at"],
                        "timezone": payload["timezone"],
                        "proposed_calendar_event": payload["proposed_calendar_event"],
                        "notice": "Pending user confirmation. Calendar event has NOT been created yet.",
                    }
                elif tool_call.name == "propose_update_calendar_event":
                    pending_action = AIPendingAction.model_validate(
                        {
                            "action_id": payload["action_id"],
                            "action_type": payload["action_type"],
                            "status": payload["status"],
                            "expires_at": payload["expires_at"],
                            "proposed_calendar_event_update": payload[
                                "proposed_calendar_event_update"
                            ],
                        }
                    )
                    tool_content = {
                        "status": payload["status"],
                        "action_type": payload["action_type"],
                        "confirmation_required": True,
                        "expires_at": payload["expires_at"],
                        "timezone": payload["timezone"],
                        "proposed_calendar_event_update": payload[
                            "proposed_calendar_event_update"
                        ],
                        "notice": "Pending user confirmation. Calendar event has NOT been updated yet.",
                    }
                else:
                    pending_action = AIPendingAction.model_validate(
                        {
                            "action_id": payload["action_id"],
                            "action_type": payload["action_type"],
                            "status": payload["status"],
                            "expires_at": payload["expires_at"],
                            "proposed_calendar_event_delete": payload[
                                "proposed_calendar_event_delete"
                            ],
                        }
                    )
                    tool_content = {
                        "status": payload["status"],
                        "action_type": payload["action_type"],
                        "confirmation_required": True,
                        "expires_at": payload["expires_at"],
                        "timezone": payload["timezone"],
                        "proposed_calendar_event_delete": payload[
                            "proposed_calendar_event_delete"
                        ],
                        "notice": "Pending user confirmation. Calendar event has NOT been deleted yet.",
                    }
            elif tool_call.name in _LIST_HANDLERS:
                tool_content = handler(
                    db,
                    auth_user_id,
                    validated_args,
                    effective_timezone=effective_timezone,
                    reference_utc=reference_utc,
                    max_output_bytes=self._max_output_bytes,
                )
            else:
                tool_content = handler(
                    db,
                    auth_user_id,
                    validated_args,
                    effective_timezone=effective_timezone,
                    max_output_bytes=self._max_output_bytes,
                )
        except TaskNotFoundError:
            latency_ms = round((time.monotonic() - start) * 1000)
            logger.info(
                "AI tool lookup miss: %s",
                {
                    "tool_name": tool_call.name,
                    "user_id": auth_user_id,
                    "status": "not_found",
                    "latency_ms": latency_ms,
                },
            )
            # Missing records receive NO trusted provenance and expose no cross-user details
            return AIToolResult(
                tool_call_id=tool_call.id,
                name=tool_call.name,
                content={
                    "found": False,
                    "error_code": "task_not_found",
                    "message": "The requested task was not found.",
                },
                is_error=True,
            )
        except TaskAlreadyCompletedError:
            latency_ms = round((time.monotonic() - start) * 1000)
            logger.info(
                "AI tool completion proposal skipped (already completed): %s",
                {
                    "tool_name": tool_call.name,
                    "user_id": auth_user_id,
                    "status": "already_completed",
                    "latency_ms": latency_ms,
                },
            )
            return AIToolResult(
                tool_call_id=tool_call.id,
                name=tool_call.name,
                content={
                    "proposed": False,
                    "error_code": "task_already_completed",
                    "message": "This task is already completed.",
                },
                is_error=True,
            )
        except TaskIdentifierMismatchError:
            latency_ms = round((time.monotonic() - start) * 1000)
            logger.info(
                "AI tool completion proposal rejected (identifier mismatch): %s",
                {
                    "tool_name": tool_call.name,
                    "user_id": auth_user_id,
                    "status": "identifier_mismatch",
                    "latency_ms": latency_ms,
                },
            )
            return AIToolResult(
                tool_call_id=tool_call.id,
                name=tool_call.name,
                content={
                    "proposed": False,
                    "error_code": "task_identifier_mismatch",
                    "message": "The provided task_id and client_id do not match the same task.",
                },
                is_error=True,
            )
        except CalendarEventIdentifierMismatchError:
            latency_ms = round((time.monotonic() - start) * 1000)
            logger.info(
                "AI tool calendar update proposal rejected (identifier mismatch): %s",
                {
                    "tool_name": tool_call.name,
                    "user_id": auth_user_id,
                    "status": "identifier_mismatch",
                    "latency_ms": latency_ms,
                },
            )
            return AIToolResult(
                tool_call_id=tool_call.id,
                name=tool_call.name,
                content={
                    "proposed": False,
                    "error_code": "calendar_event_identifier_mismatch",
                    "message": "The provided event_id and client_id do not match the same calendar event.",
                },
                is_error=True,
            )
        except CalendarEventNotFoundError:
            latency_ms = round((time.monotonic() - start) * 1000)
            logger.info(
                "AI tool lookup miss: %s",
                {
                    "tool_name": tool_call.name,
                    "user_id": auth_user_id,
                    "status": "not_found",
                    "latency_ms": latency_ms,
                },
            )
            return AIToolResult(
                tool_call_id=tool_call.id,
                name=tool_call.name,
                content={
                    "found": False,
                    "error_code": "calendar_event_not_found",
                    "message": "The requested calendar event was not found.",
                },
                is_error=True,
            )
        except DomainValidationError as exc:
            raise InvalidAIRequestError(str(exc)) from exc
        except AIError:
            raise
        except Exception as exc:
            latency_ms = round((time.monotonic() - start) * 1000)
            logger.warning(
                "AI tool execution failure: %s",
                {
                    "tool_name": tool_call.name,
                    "user_id": auth_user_id,
                    "error_type": type(exc).__name__,
                    "status": "error",
                    "latency_ms": latency_ms,
                },
            )
            raise AIError(
                f"Tool '{tool_call.name}' could not complete safely.",
                error_code="tool_execution_failed",
                http_status=500,
                retryable=False,
            ) from None

        # 9-12. Mint Stage 4.2B cryptographic provenance on successful backend output only
        result = mint_trusted_tool_result(
            user_id=auth_user_id,
            tool_call_id=tool_call.id,
            tool_name=tool_call.name,
            content=tool_content,
            source=registration.context_source,
            is_error=False,
        )
        if pending_action is not None:
            object.__setattr__(result, "_pending_action", pending_action)
        if task_composer is not None:
            object.__setattr__(result, "_task_composer", task_composer)

        # Defense-in-depth output size verification after final canonical serialization
        if len(result.serialized_content().encode("utf-8")) > self._max_output_bytes:
            raise AIError(
                f"Tool '{tool_call.name}' exceeded maximum allowed output size.",
                error_code="tool_output_too_large",
                http_status=500,
                retryable=False,
            )

        latency_ms = round((time.monotonic() - start) * 1000)
        logger.info(
            "AI tool executed: %s",
            {
                "tool_name": tool_call.name,
                "user_id": auth_user_id,
                "timezone": effective_timezone,
                "returned_count": tool_content.get("returned_count", 1),
                "truncated": bool(
                    tool_content.get("truncated") or tool_content.get("output_truncated")
                ),
                "status": "ok",
                "latency_ms": latency_ms,
            },
        )
        return result
