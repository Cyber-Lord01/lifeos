from datetime import datetime, timezone
import json
import re
from typing import Any, Dict, List, Optional, Tuple
import uuid

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.ai_conversation import AIConversation, AIMessage

DEFAULT_CONVERSATION_TITLE = "New chat"
_WHITESPACE_RE = re.compile(r"\s+")


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def ensure_ai_conversation_tables(db: Session) -> None:
    """Safely ensure ai_conversations and ai_messages exist on the active engine."""
    bind = db.get_bind()
    if bind is not None:
        AIConversation.__table__.create(bind=bind, checkfirst=True)
        AIMessage.__table__.create(bind=bind, checkfirst=True)


def derive_conversation_title(prompt: str, max_length: int = 48) -> str:
    cleaned = _WHITESPACE_RE.sub(" ", (prompt or "").strip())
    if not cleaned:
        return DEFAULT_CONVERSATION_TITLE
    if len(cleaned) <= max_length:
        return cleaned
    truncated = cleaned[:max_length].rsplit(" ", 1)[0].strip()
    return f"{truncated or cleaned[:max_length].strip()}..."


def list_user_conversations(
    db: Session,
    user_id: int,
    limit: int = 50,
) -> List[Tuple[AIConversation, int, Optional[str]]]:
    """Return user's conversations ordered newest-first with message count and preview."""
    ensure_ai_conversation_tables(db)
    conversations = (
        db.query(AIConversation)
        .filter(AIConversation.user_id == user_id)
        .order_by(AIConversation.updated_at.desc(), AIConversation.created_at.desc())
        .limit(max(1, min(limit, 100)))
        .all()
    )
    if not conversations:
        return []

    conv_ids = [c.id for c in conversations]
    counts_rows = (
        db.query(AIMessage.conversation_id, func.count(AIMessage.id))
        .filter(AIMessage.conversation_id.in_(conv_ids))
        .group_by(AIMessage.conversation_id)
        .all()
    )
    counts_map = {cid: int(cnt) for cid, cnt in counts_rows}

    results: List[Tuple[AIConversation, int, Optional[str]]] = []
    for conv in conversations:
        last_msg = (
            db.query(AIMessage.content)
            .filter(AIMessage.conversation_id == conv.id)
            .order_by(AIMessage.created_at.desc())
            .first()
        )
        preview: Optional[str] = None
        if last_msg and last_msg[0]:
            text = _WHITESPACE_RE.sub(" ", str(last_msg[0]).strip())
            preview = text[:96] + ("..." if len(text) > 96 else "")
        results.append((conv, counts_map.get(conv.id, 0), preview))
    return results


def create_user_conversation(
    db: Session,
    user_id: int,
    title: Optional[str] = None,
) -> AIConversation:
    ensure_ai_conversation_tables(db)
    now = _utc_now()
    conv = AIConversation(
        id=str(uuid.uuid4()),
        user_id=user_id,
        title=(title or "").strip()[:120] or DEFAULT_CONVERSATION_TITLE,
        created_at=now,
        updated_at=now,
    )
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return conv


def get_user_conversation_with_messages(
    db: Session,
    user_id: int,
    conversation_id: str,
) -> Optional[Tuple[AIConversation, List[AIMessage]]]:
    ensure_ai_conversation_tables(db)
    conv = (
        db.query(AIConversation)
        .filter(
            AIConversation.id == conversation_id,
            AIConversation.user_id == user_id,
        )
        .first()
    )
    if conv is None:
        return None

    messages = (
        db.query(AIMessage)
        .filter(
            AIMessage.conversation_id == conv.id,
            AIMessage.user_id == user_id,
        )
        .order_by(AIMessage.created_at.asc(), AIMessage.id.asc())
        .all()
    )
    return conv, messages


def rename_user_conversation(
    db: Session,
    user_id: int,
    conversation_id: str,
    title: str,
) -> Optional[AIConversation]:
    ensure_ai_conversation_tables(db)
    conv = (
        db.query(AIConversation)
        .filter(
            AIConversation.id == conversation_id,
            AIConversation.user_id == user_id,
        )
        .first()
    )
    if conv is None:
        return None
    cleaned = _WHITESPACE_RE.sub(" ", (title or "").strip())[:120]
    if cleaned:
        conv.title = cleaned
        conv.updated_at = _utc_now()
        db.commit()
        db.refresh(conv)
    return conv


def delete_user_conversation(
    db: Session,
    user_id: int,
    conversation_id: str,
) -> bool:
    ensure_ai_conversation_tables(db)
    conv = (
        db.query(AIConversation)
        .filter(
            AIConversation.id == conversation_id,
            AIConversation.user_id == user_id,
        )
        .first()
    )
    if conv is None:
        return False
    db.delete(conv)
    db.commit()
    return True


def clear_user_conversations(db: Session, user_id: int) -> int:
    ensure_ai_conversation_tables(db)
    conversations = (
        db.query(AIConversation)
        .filter(AIConversation.user_id == user_id)
        .all()
    )
    count = len(conversations)
    for conv in conversations:
        db.delete(conv)
    db.commit()
    return count


def append_chat_exchange(
    db: Session,
    user_id: int,
    conversation_id: Optional[str],
    user_text: str,
    assistant_text: str,
    assistant_payload: Optional[Dict[str, Any]] = None,
) -> AIConversation:
    """Persist a user+assistant turn into an existing or newly created conversation."""
    ensure_ai_conversation_tables(db)
    now = _utc_now()
    conv: Optional[AIConversation] = None
    if conversation_id:
        conv = (
            db.query(AIConversation)
            .filter(
                AIConversation.id == conversation_id,
                AIConversation.user_id == user_id,
            )
            .first()
        )

    if conv is None:
        conv = AIConversation(
            id=str(uuid.uuid4()),
            user_id=user_id,
            title=derive_conversation_title(user_text),
            created_at=now,
            updated_at=now,
        )
        db.add(conv)
        db.flush()
    else:
        if not conv.title or conv.title == DEFAULT_CONVERSATION_TITLE:
            conv.title = derive_conversation_title(user_text)
        conv.updated_at = now

    user_msg = AIMessage(
        id=str(uuid.uuid4()),
        conversation_id=conv.id,
        user_id=user_id,
        sender="user",
        content=user_text,
        payload_json=None,
        created_at=now,
    )
    assistant_created_at = datetime.fromtimestamp(now.timestamp() + 0.001, tz=timezone.utc)
    serialized_payload: Optional[str] = None
    if assistant_payload:
        filtered = {k: v for k, v in assistant_payload.items() if v is not None}
        if filtered:
            serialized_payload = json.dumps(filtered, default=str)

    assistant_msg = AIMessage(
        id=str(uuid.uuid4()),
        conversation_id=conv.id,
        user_id=user_id,
        sender="assistant",
        content=assistant_text,
        payload_json=serialized_payload,
        created_at=assistant_created_at,
    )

    db.add(user_msg)
    db.add(assistant_msg)
    conv.updated_at = assistant_created_at
    db.commit()
    db.refresh(conv)
    return conv


def parse_message_payload(payload_json: Optional[str]) -> Optional[Dict[str, Any]]:
    if not payload_json:
        return None
    try:
        parsed = json.loads(payload_json)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None
