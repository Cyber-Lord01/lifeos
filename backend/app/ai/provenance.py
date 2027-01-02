"""Cryptographically bound internal provenance for verified backend tool results."""

from dataclasses import dataclass, field
import hashlib
import hmac
import secrets
from typing import Any, Dict, Final, Optional, Union

from app.ai.errors import PrivacyPolicyBlockedError
from app.ai.types import AIMessage, AIToolCall, AIToolResult, ContextSource

# Process-private signing secret; never exported, serialized, or logged.
_PROVENANCE_HMAC_KEY: Final[bytes] = secrets.token_bytes(32)
_PROVENANCE_FORMAT_VERSION: Final[str] = "lifeos-tool-prov-v1"

# Authoritative mapping for approved read-only domain tools whose outputs come
# strictly from validated backend domain services (never from untrusted clients).
TRUSTED_DOMAIN_TOOL_SOURCES: Final[Dict[str, ContextSource]] = {
    "list_tasks": ContextSource.TASKS,
    "get_task": ContextSource.TASKS,
    "prepare_task_composer": ContextSource.TASKS_WRITE,
    "propose_create_task": ContextSource.TASKS_WRITE,
    "propose_update_task": ContextSource.TASKS_WRITE,
    "propose_complete_task": ContextSource.TASKS_WRITE,
    "list_calendar_events": ContextSource.CALENDAR,
    "get_calendar_event": ContextSource.CALENDAR,
    "propose_create_calendar_event": ContextSource.CALENDAR_WRITE,
    "propose_update_calendar_event": ContextSource.CALENDAR_WRITE,
    "propose_delete_calendar_event": ContextSource.CALENDAR_WRITE,
    "propose_draft_message": ContextSource.GENERAL,
    "get_finance_summary": ContextSource.FINANCE_TRANSACTIONS,
    "propose_create_transaction": ContextSource.FINANCE_TRANSACTIONS,
    "propose_create_bill": ContextSource.FINANCE_BILLS,
    "propose_create_subscription": ContextSource.FINANCE_SUBSCRIPTIONS,
}

# Authoritative mapping for non-mutating UI presentation tools rendered in Copilot.
TRUSTED_UI_CARD_TOOL_SOURCES: Final[Dict[str, ContextSource]] = {
    "present_recommendation": ContextSource.GENERAL,
    "present_approval_prompt": ContextSource.GENERAL,
}


def _resolve_trusted_tool_source(tool_name: str) -> Optional[ContextSource]:
    return TRUSTED_DOMAIN_TOOL_SOURCES.get(tool_name) or TRUSTED_UI_CARD_TOOL_SOURCES.get(tool_name)


@dataclass(frozen=True, slots=True)
class ToolMessageProvenance:
    """
    Sealed provenance attestation bound to user identity, tool correlation ID,
    tool name, backend domain source, and exact SHA-256 content digest.
    """

    tool_name: str
    tool_call_id: str
    source: ContextSource
    user_id: int
    content_sha256: str
    signature: bytes = field(repr=False)


def _compute_content_sha256(content: str) -> str:
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def _compute_provenance_mac(
    *,
    user_id: int,
    tool_call_id: str,
    tool_name: str,
    source: ContextSource,
    content_sha256: str,
) -> bytes:
    canonical = (
        f"{_PROVENANCE_FORMAT_VERSION}\0"
        f"{user_id}\0"
        f"{tool_call_id}\0"
        f"{tool_name}\0"
        f"{source.value}\0"
        f"{content_sha256}"
    ).encode("utf-8")
    return hmac.new(_PROVENANCE_HMAC_KEY, canonical, hashlib.sha256).digest()


def mint_trusted_tool_result(
    *,
    user_id: int,
    tool_call_id: str,
    tool_name: str,
    content: Union[str, Dict[str, Any]],
    source: ContextSource,
    is_error: bool = False,
) -> AIToolResult:
    """Mint an `AIToolResult` stamped with unforgeable backend tool provenance."""
    if not isinstance(user_id, int) or isinstance(user_id, bool) or user_id <= 0:
        raise ValueError("user_id must be a positive integer.")

    expected_source = _resolve_trusted_tool_source(tool_name)
    if expected_source is None:
        raise PrivacyPolicyBlockedError(
            f"Tool '{tool_name}' is not registered for trusted backend provenance."
        )
    if source != expected_source:
        raise PrivacyPolicyBlockedError(
            f"Source mismatch for trusted backend tool '{tool_name}'."
        )

    result = AIToolResult(
        tool_call_id=tool_call_id,
        name=tool_name,
        content=content,
        is_error=is_error,
    )
    content_digest = _compute_content_sha256(result.serialized_content())
    signature = _compute_provenance_mac(
        user_id=user_id,
        tool_call_id=result.tool_call_id,
        tool_name=tool_name,
        source=source,
        content_sha256=content_digest,
    )
    prov = ToolMessageProvenance(
        tool_name=tool_name,
        tool_call_id=result.tool_call_id,
        source=source,
        user_id=user_id,
        content_sha256=content_digest,
        signature=signature,
    )
    object.__setattr__(result, "_tool_provenance", prov)
    return result


def mint_trusted_tool_message(
    *,
    user_id: int,
    tool_call_id: str,
    tool_name: str,
    content: Union[str, Dict[str, Any]],
    source: ContextSource,
    is_error: bool = False,
) -> AIMessage:
    """Convenience helper that mints a provenance-bound `AIMessage(role='tool')`."""
    return mint_trusted_tool_result(
        user_id=user_id,
        tool_call_id=tool_call_id,
        tool_name=tool_name,
        content=content,
        source=source,
        is_error=is_error,
    ).to_message()


def verify_tool_message_provenance(
    msg: AIMessage,
    *,
    expected_user_id: Optional[int],
    pending_calls: Optional[Dict[str, AIToolCall]] = None,
) -> Optional[ToolMessageProvenance]:
    """Verify internal provenance on an `AIMessage`.

    Returns:
        - `None` if no internal provenance is attached (message must be inspected as untrusted).
        - Verified `ToolMessageProvenance` when cryptographic signature and all bindings match.

    Raises:
        PrivacyPolicyBlockedError: When provenance is present on a non-tool message,
            fails user/call/name/content binding, references an unregistered tool, or
            fails HMAC verification (fail-closed forgery/tampering rejection).
    """
    prov = getattr(msg, "_tool_provenance", None)
    if prov is None:
        return None

    if not isinstance(prov, ToolMessageProvenance):
        raise PrivacyPolicyBlockedError(
            "Untrusted or malformed internal tool provenance cannot be accepted."
        )
    if msg.role != "tool":
        raise PrivacyPolicyBlockedError(
            "Internal tool provenance is only permitted on role='tool' messages."
        )
    if (
        expected_user_id is None
        or isinstance(expected_user_id, bool)
        or not isinstance(expected_user_id, int)
        or prov.user_id != expected_user_id
    ):
        raise PrivacyPolicyBlockedError(
            "Internal tool provenance does not match the authenticated user session."
        )
    if not msg.tool_call_id or msg.tool_call_id != prov.tool_call_id:
        raise PrivacyPolicyBlockedError(
            "Internal tool provenance does not match tool_call_id."
        )
    if not msg.name or msg.name != prov.tool_name:
        raise PrivacyPolicyBlockedError(
            "Internal tool provenance does not match registered tool name."
        )
    if pending_calls is not None and msg.tool_call_id in pending_calls:
        matched_call = pending_calls[msg.tool_call_id]
        if matched_call.name != prov.tool_name:
            raise PrivacyPolicyBlockedError(
                "Internal tool provenance does not match preceding assistant tool call."
            )

    expected_source = _resolve_trusted_tool_source(prov.tool_name)
    if expected_source is None or prov.source != expected_source:
        raise PrivacyPolicyBlockedError(
            "Internal tool provenance references an unregistered or mismatched backend domain source."
        )
    if not isinstance(msg.content, str):
        raise PrivacyPolicyBlockedError(
            "Internal tool provenance requires serialized string content."
        )

    actual_digest = _compute_content_sha256(msg.content)
    if not hmac.compare_digest(actual_digest, prov.content_sha256):
        raise PrivacyPolicyBlockedError(
            "Internal tool provenance content integrity check failed."
        )

    if not isinstance(prov.signature, bytes):
        raise PrivacyPolicyBlockedError(
            "Internal tool provenance signature is invalid."
        )

    expected_sig = _compute_provenance_mac(
        user_id=prov.user_id,
        tool_call_id=prov.tool_call_id,
        tool_name=prov.tool_name,
        source=prov.source,
        content_sha256=prov.content_sha256,
    )
    if not hmac.compare_digest(expected_sig, prov.signature):
        raise PrivacyPolicyBlockedError(
            "Internal tool provenance signature verification failed."
        )

    return prov
