"""UI-card intent routing and validated presentation tools for Copilot cards."""

import re
import uuid
from typing import Any, Dict, List, Optional

from pydantic import ValidationError

from app.ai.provenance import mint_trusted_tool_result
from app.ai.types import AIToolCall, AIToolDefinition, AIToolResult, ContextSource
from app.schemas.ai_cards import (
    AIApprovalOptionSchema,
    AIApprovalPromptResponse,
    AIApprovalQuestionSchema,
    AIRecommendationAlternativeSchema,
    AIRecommendationResponse,
    AIRecommendationSignalSchema,
)

UI_CARD_TOOL_NAMES = frozenset({"present_recommendation", "present_approval_prompt"})

_TASK_COMPOSER_EXCLUDE_RE = re.compile(
    r"\b(?:complete|mark\b.*\bcomplete|finish|done|delete|remove|cancel|list|show|what\s+tasks|"
    r"check\b.*\b(?:tasks|items)|inspect|existing\s+(?:tasks|items))\b",
    re.IGNORECASE,
)
_TASK_COMPOSER_INTENT_RE = re.compile(
    r"(?:\b(?:"
    r"help\s+me\s+(?:create|add|make|draft|build|start|set\s+up)\s+(?:a\s+)?(?:new\s+)?(?:[a-z0-9\-]+\s+){0,3}(?:task|project|goal|routine|habit|reminder|plan|checklist|todo|to-do|item)|"
    r"(?:create|add|make|draft|start|open|build|set\s+up)\s+(?:a\s+)?(?:new\s+)?(?:[a-z0-9\-]+\s+){0,3}(?:task|project|goal|routine|habit|reminder|checklist|todo|to-do)|"
    r"new\s+(?:task|project)\s+draft|"
    r"update\s+(?:the\s+)?(?:active\s+)?task\s+draft"
    r")\b|(?:^|\s)/task\b)",
    re.IGNORECASE,
)

_RECOMMENDATION_INTENT_RE = re.compile(
    r"\b(?:"
    r"recommend(?:ation|ations)?(?:\s+(?:card|for|on|what|how|me))?|"
    r"give\s+me\s+(?:a\s+)?recommendation(?:s)?|"
    r"show\s+(?:me\s+)?(?:a\s+)?recommendation(?:s)?|"
    r"what\s+do\s+you\s+recommend|"
    r"what\s+should\s+i\s+(?:focus\s+on|prioritize|do\s+first|work\s+on)|"
    r"prioritize\s+my\s+(?:tasks|day|week|schedule|work)|"
    r"(?:help\s+me\s+)?(?:organis|organiz)e\s+my\s+(?:week|day|schedule|tasks)|"
    r"(?:help\s+me\s+)?plan\s+my\s+(?:week|day|schedule)|"
    r"suggest\s+(?:a\s+)?(?:plan|schedule|focus|routine|way\s+to)"
    r")\b",
    re.IGNORECASE,
)

_APPROVAL_INTENT_RE = re.compile(
    r"\b(?:"
    r"ask\s+me\s+(?:a\s+few\s+|some\s+|clarifying\s+)?questions|"
    r"clarifying\s+questions|"
    r"questionnaire|"
    r"interactive\s+(?:options|questions|choices)|"
    r"approval\s+card|"
    r"help\s+me\s+(?:decide|choose|pick)(?:\s+with\s+(?:options|questions))?|"
    r"plan\s+my\s+(?:week|day)\s+with\s+(?:options|questions)"
    r")\b",
    re.IGNORECASE,
)

PRESENT_RECOMMENDATION_TOOL_DEF = AIToolDefinition(
    name="present_recommendation",
    description=(
        "Present a structured interactive Recommendation Card in LifeOS Copilot when offering "
        "a concrete recommendation, prioritization, or plan with rationale, signals, and optional alternatives."
    ),
    parameters_schema={
        "type": "object",
        "required": ["title", "recommendation", "category"],
        "properties": {
            "category": {
                "type": "string",
                "enum": ["calendar", "finance", "tasks", "focus", "wellness", "general"],
                "description": "Domain category for the recommendation badge.",
            },
            "category_label": {
                "type": ["string", "null"],
                "maxLength": 48,
                "description": "Optional custom pill label such as 'FOCUS' or 'SCHEDULE'.",
            },
            "title": {
                "type": "string",
                "maxLength": 160,
                "description": "Concise headline for the recommendation card.",
            },
            "recommendation": {
                "type": "string",
                "maxLength": 600,
                "description": "Clear actionable recommendation summary.",
            },
            "rationale": {
                "type": ["string", "null"],
                "maxLength": 400,
                "description": "Why this recommendation makes sense right now.",
            },
            "expected_impact": {
                "type": ["string", "null"],
                "maxLength": 240,
                "description": "Expected benefit if the user applies this recommendation.",
            },
            "confidence": {
                "type": ["integer", "null"],
                "minimum": 0,
                "maximum": 100,
                "description": "Integer confidence percentage from 0 to 100.",
            },
            "signals": {
                "type": "array",
                "maxItems": 4,
                "items": {
                    "type": "object",
                    "required": ["label"],
                    "properties": {
                        "label": {"type": "string", "maxLength": 120},
                        "value": {"type": ["string", "null"], "maxLength": 120},
                    },
                    "additionalProperties": False,
                },
                "description": "Up to 4 concise supporting signals/facts.",
            },
            "alternatives": {
                "type": "array",
                "maxItems": 3,
                "items": {
                    "type": "object",
                    "required": ["title"],
                    "properties": {
                        "title": {"type": "string", "maxLength": 140},
                        "summary": {"type": ["string", "null"], "maxLength": 240},
                    },
                    "additionalProperties": False,
                },
                "description": "Up to 3 alternative options the user can pick instead.",
            },
            "primary_action_label": {
                "type": ["string", "null"],
                "maxLength": 64,
                "description": "Label for primary accept button, e.g. 'Apply Plan'.",
            },
        },
        "additionalProperties": False,
    },
)

PRESENT_APPROVAL_PROMPT_TOOL_DEF = AIToolDefinition(
    name="present_approval_prompt",
    description=(
        "Present an interactive multi-step Approval / Clarification Question Card in LifeOS Copilot "
        "when asking the user structured single-choice, multiple-choice, or short-text questions."
    ),
    parameters_schema={
        "type": "object",
        "required": ["title", "questions"],
        "properties": {
            "title": {
                "type": "string",
                "maxLength": 160,
                "description": "Card title summarizing what the questions will configure.",
            },
            "subtitle": {
                "type": ["string", "null"],
                "maxLength": 240,
                "description": "Optional brief subtitle explaining why you are asking.",
            },
            "submit_label": {
                "type": ["string", "null"],
                "maxLength": 64,
                "description": "Submit button label, e.g. 'Continue with Choices'.",
            },
            "questions": {
                "type": "array",
                "minItems": 1,
                "maxItems": 4,
                "items": {
                    "type": "object",
                    "required": ["prompt", "type"],
                    "properties": {
                        "prompt": {"type": "string", "maxLength": 240},
                        "helper_text": {"type": ["string", "null"], "maxLength": 200},
                        "type": {
                            "type": "string",
                            "enum": ["single_choice", "multiple_choice", "text"],
                        },
                        "required": {"type": "boolean"},
                        "placeholder": {"type": ["string", "null"], "maxLength": 120},
                        "options": {
                            "type": "array",
                            "maxItems": 5,
                            "items": {
                                "type": "object",
                                "required": ["label"],
                                "properties": {
                                    "label": {"type": "string", "maxLength": 120},
                                    "description": {"type": ["string", "null"], "maxLength": 200},
                                },
                                "additionalProperties": False,
                            },
                        },
                    },
                    "additionalProperties": False,
                },
            },
        },
        "additionalProperties": False,
    },
)


def is_explicit_task_composer_request(text: str, *, has_active_draft: bool = False) -> bool:
    """Return True when the user clearly asks to create/draft a new task (not list/complete)."""
    if not text or not text.strip():
        return False
    if _TASK_COMPOSER_EXCLUDE_RE.search(text):
        return False
    if _TASK_COMPOSER_INTENT_RE.search(text):
        return True
    return has_active_draft and bool(re.search(r"\b(?:draft|title|priority|due)\b", text, re.IGNORECASE))


def is_recommendation_card_request(text: str) -> bool:
    """Return True when the user explicitly asks for recommendations or prioritization."""
    if not text or not text.strip():
        return False
    if is_explicit_task_composer_request(text) or is_approval_card_request(text):
        return False
    return bool(_RECOMMENDATION_INTENT_RE.search(text))


def is_approval_card_request(text: str) -> bool:
    """Return True when the user asks Copilot to ask questions or offer interactive choices."""
    if not text or not text.strip():
        return False
    if is_explicit_task_composer_request(text):
        return False
    return bool(_APPROVAL_INTENT_RE.search(text))


def execute_ui_card_tool(
    tool_call: AIToolCall,
    *,
    user_id: int,
) -> AIToolResult:
    """Validate and execute a non-mutating UI card presentation tool with trusted provenance."""
    args: Dict[str, Any] = dict(tool_call.arguments or {})
    if tool_call.name == "present_recommendation":
        try:
            raw_signals = args.get("signals") or []
            signals = [
                AIRecommendationSignalSchema(
                    id=f"sig-{idx + 1}",
                    label=str(item.get("label", "")).strip(),
                    value=(
                        str(item["value"]).strip()
                        if item.get("value") is not None and str(item["value"]).strip()
                        else None
                    ),
                )
                for idx, item in enumerate(raw_signals)
                if isinstance(item, dict) and str(item.get("label", "")).strip()
            ]
            raw_alts = args.get("alternatives") or []
            alternatives = [
                AIRecommendationAlternativeSchema(
                    id=f"alt-{idx + 1}",
                    title=str(item.get("title", "")).strip(),
                    summary=(
                        str(item["summary"]).strip()
                        if item.get("summary") is not None and str(item["summary"]).strip()
                        else None
                    ),
                )
                for idx, item in enumerate(raw_alts)
                if isinstance(item, dict) and str(item.get("title", "")).strip()
            ]
            rec = AIRecommendationResponse(
                id=f"rec-{uuid.uuid4().hex[:12]}",
                category=args.get("category") or "general",
                category_label=args.get("category_label"),
                title=str(args.get("title") or "").strip(),
                recommendation=str(args.get("recommendation") or "").strip(),
                rationale=args.get("rationale"),
                expected_impact=args.get("expected_impact"),
                confidence=args.get("confidence"),
                signals=signals,
                alternatives=alternatives,
                primary_action_label=args.get("primary_action_label") or "Apply Recommendation",
            )
        except (ValidationError, TypeError, ValueError) as exc:
            return mint_trusted_tool_result(
                user_id=user_id,
                source=ContextSource.GENERAL,
                tool_call_id=tool_call.id,
                tool_name=tool_call.name,
                content={"error": True, "error_code": "invalid_card_payload", "message": str(exc)},
                is_error=True,
            )

        payload = rec.model_dump(mode="json")
        res = mint_trusted_tool_result(
            user_id=user_id,
            source=ContextSource.GENERAL,
            tool_call_id=tool_call.id,
            tool_name=tool_call.name,
            content={"presented": True, "recommendation": payload},
            is_error=False,
        )
        object.__setattr__(res, "_recommendation", rec)
        return res

    if tool_call.name == "present_approval_prompt":
        try:
            raw_questions = args.get("questions") or []
            questions: List[AIApprovalQuestionSchema] = []
            for q_idx, q in enumerate(raw_questions):
                if not isinstance(q, dict):
                    continue
                q_type = q.get("type") or "single_choice"
                opts = [
                    AIApprovalOptionSchema(
                        id=f"q{q_idx + 1}-opt-{o_idx + 1}",
                        label=str(opt.get("label", "")).strip(),
                        description=(
                            str(opt["description"]).strip()
                            if opt.get("description") is not None and str(opt["description"]).strip()
                            else None
                        ),
                    )
                    for o_idx, opt in enumerate(q.get("options") or [])
                    if isinstance(opt, dict) and str(opt.get("label", "")).strip()
                ]
                if q_type in ("single_choice", "multiple_choice") and not opts:
                    opts = [
                        AIApprovalOptionSchema(id=f"q{q_idx + 1}-opt-1", label="Yes"),
                        AIApprovalOptionSchema(id=f"q{q_idx + 1}-opt-2", label="No"),
                    ]
                questions.append(
                    AIApprovalQuestionSchema(
                        id=f"q-{q_idx + 1}",
                        prompt=str(q.get("prompt") or "").strip(),
                        helper_text=q.get("helper_text"),
                        type=q_type,
                        required=bool(q.get("required", True)),
                        options=opts,
                        placeholder=q.get("placeholder"),
                    )
                )
            approval = AIApprovalPromptResponse(
                id=f"prompt-{uuid.uuid4().hex[:12]}",
                title=str(args.get("title") or "").strip(),
                subtitle=args.get("subtitle"),
                questions=questions,
                submit_label=args.get("submit_label") or "Submit Answers",
            )
        except (ValidationError, TypeError, ValueError) as exc:
            return mint_trusted_tool_result(
                user_id=user_id,
                source=ContextSource.GENERAL,
                tool_call_id=tool_call.id,
                tool_name=tool_call.name,
                content={"error": True, "error_code": "invalid_card_payload", "message": str(exc)},
                is_error=True,
            )

        payload = approval.model_dump(mode="json")
        res = mint_trusted_tool_result(
            user_id=user_id,
            source=ContextSource.GENERAL,
            tool_call_id=tool_call.id,
            tool_name=tool_call.name,
            content={"presented": True, "approval_prompt": payload},
            is_error=False,
        )
        object.__setattr__(res, "_approval_prompt", approval)
        return res

    return mint_trusted_tool_result(
        user_id=user_id,
        source=ContextSource.GENERAL,
        tool_call_id=tool_call.id,
        tool_name=tool_call.name,
        content={"error": True, "error_code": "unknown_ui_card_tool"},
        is_error=True,
    )
