"""Strict Pydantic schemas for interactive Copilot Recommendation and Approval cards."""

from typing import List, Literal, Optional
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator


class AIRecommendationSignalSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1, max_length=64)
    label: str = Field(..., min_length=1, max_length=120)
    value: Optional[str] = Field(default=None, max_length=120)


class AIRecommendationAlternativeSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=1, max_length=140)
    summary: Optional[str] = Field(default=None, max_length=240)
    action_label: Optional[str] = Field(default=None, max_length=64)


class AIRecommendationResponse(BaseModel):
    """Public response model matching frontend `parseBackendRecommendation`."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1, max_length=64)
    category: Literal["calendar", "finance", "tasks", "focus", "wellness", "general"] = "general"
    category_label: Optional[str] = Field(default=None, max_length=48)
    title: str = Field(..., min_length=1, max_length=160)
    recommendation: str = Field(..., min_length=1, max_length=600)
    rationale: Optional[str] = Field(default=None, max_length=400)
    expected_impact: Optional[str] = Field(default=None, max_length=240)
    confidence: Optional[int] = Field(default=None, ge=0, le=100)
    signals: List[AIRecommendationSignalSchema] = Field(default_factory=list, max_length=6)
    alternatives: List[AIRecommendationAlternativeSchema] = Field(default_factory=list, max_length=4)
    action_mode: Literal["accept", "configure"] = "accept"
    primary_action_label: Optional[str] = Field(default=None, max_length=64)
    secondary_action_label: Optional[str] = Field(default=None, max_length=64)
    reference_url: Optional[str] = Field(default=None, max_length=300)

    @field_validator("reference_url")
    @classmethod
    def _validate_safe_url(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        parsed = urlsplit(cleaned)
        if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
            return None
        return cleaned


class AIApprovalOptionSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1, max_length=64)
    label: str = Field(..., min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=200)


class AIApprovalQuestionSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1, max_length=64)
    prompt: str = Field(..., min_length=1, max_length=240)
    helper_text: Optional[str] = Field(default=None, max_length=200)
    type: Literal["single_choice", "multiple_choice", "text"] = "single_choice"
    required: bool = True
    options: List[AIApprovalOptionSchema] = Field(default_factory=list, max_length=6)
    placeholder: Optional[str] = Field(default=None, max_length=120)
    allow_custom_text: bool = False
    custom_text_label: Optional[str] = Field(default=None, max_length=80)
    custom_text_placeholder: Optional[str] = Field(default=None, max_length=120)


class AIApprovalPromptResponse(BaseModel):
    """Public response model matching frontend `parseBackendApprovalPrompt`."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=1, max_length=160)
    subtitle: Optional[str] = Field(default=None, max_length=240)
    questions: List[AIApprovalQuestionSchema] = Field(..., min_length=1, max_length=6)
    submit_label: Optional[str] = Field(default=None, max_length=64)
