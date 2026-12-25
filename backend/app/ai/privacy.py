import json
import logging
import math
import re
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

from app.ai.errors import (
    PrivacyPolicyBlockedError,
    sanitize_error_message,
)
from app.ai.provenance import verify_tool_message_provenance
from app.ai.providers.base import BaseLLMProvider
from app.ai.types import (
    AIMessage,
    AIToolCall,
    ClassificationCertainty,
    ContextItem,
    ContextSource,
    FreeTextPrivacyAssessment,
    PrivacyEvaluationResult,
    PrivacyLevel,
    UserPrivacyPermissions,
)
from app.core.config import Settings
from app.schemas.ai_task import is_valid_propose_due_date_value

logger = logging.getLogger("lifeos.ai.privacy")

SOURCE_SENSITIVITY_MAP: Dict[ContextSource, PrivacyLevel] = {
    ContextSource.GENERAL: PrivacyLevel.GENERAL,
    ContextSource.USER_MESSAGE: PrivacyLevel.GENERAL,
    ContextSource.TASKS: PrivacyLevel.PERSONAL,
    ContextSource.TASKS_WRITE: PrivacyLevel.PERSONAL,
    ContextSource.CALENDAR: PrivacyLevel.PERSONAL,
    ContextSource.CALENDAR_WRITE: PrivacyLevel.PERSONAL,
    ContextSource.HABITS: PrivacyLevel.PERSONAL,
    ContextSource.PREFERENCES: PrivacyLevel.PERSONAL,
    ContextSource.FINANCE_TRANSACTIONS: PrivacyLevel.SENSITIVE,
    ContextSource.FINANCE_BILLS: PrivacyLevel.SENSITIVE,
    ContextSource.FINANCE_SUBSCRIPTIONS: PrivacyLevel.SENSITIVE,
    ContextSource.FINANCE_BUDGETS: PrivacyLevel.SENSITIVE,
    ContextSource.PRIVATE_NOTES: PrivacyLevel.SENSITIVE,
}

API_SCOPE_TO_SOURCE: Dict[str, ContextSource] = {
    "general": ContextSource.GENERAL,
    "tasks": ContextSource.TASKS,
    "calendar": ContextSource.CALENDAR,
    "habits": ContextSource.HABITS,
    "preferences": ContextSource.PREFERENCES,
    "finance": ContextSource.FINANCE_TRANSACTIONS,
}

FINANCE_CONTEXT_SOURCES = frozenset(
    {
        ContextSource.FINANCE_TRANSACTIONS,
        ContextSource.FINANCE_BILLS,
        ContextSource.FINANCE_SUBSCRIPTIONS,
        ContextSource.FINANCE_BUDGETS,
    }
)

STRICT_MINIMIZED_SENSITIVE_SOURCES = frozenset(
    {
        *FINANCE_CONTEXT_SOURCES,
        ContextSource.PRIVATE_NOTES,
    }
)

SOURCE_PERMISSION_MAP: Dict[ContextSource, str] = {
    ContextSource.GENERAL: "allow_general_context",
    ContextSource.TASKS: "allow_tasks_context",
    ContextSource.TASKS_WRITE: "allow_tasks_write",
    ContextSource.CALENDAR: "allow_calendar_context",
    ContextSource.CALENDAR_WRITE: "allow_calendar_write",
    ContextSource.HABITS: "allow_habits_context",
    ContextSource.PREFERENCES: "allow_preferences_context",
    ContextSource.FINANCE_TRANSACTIONS: "allow_finance_context",
    ContextSource.FINANCE_BILLS: "allow_finance_context",
    ContextSource.FINANCE_SUBSCRIPTIONS: "allow_finance_context",
    ContextSource.FINANCE_BUDGETS: "allow_finance_context",
    ContextSource.PRIVATE_NOTES: "allow_private_notes",
}

_TASKS_FREE_TEXT_SIGNALS = frozenset({"personal_tasks_reference"})
_CALENDAR_FREE_TEXT_SIGNALS = frozenset({"personal_calendar_reference"})
_PERSONAL_FREE_TEXT_SIGNALS = frozenset(
    {
        "personal_identity_or_contact_pii",
        "personal_health_or_private_context",
        "uncertain_numeric_personal_identifier",
    }
)
_SENSITIVE_FINANCIAL_SIGNALS = frozenset(
    {
        "explicit_secret_or_payment_pattern",
        "uncertain_high_entropy_token",
        "tabular_financial_records",
        "account_or_reference_identifier",
        "financial_disclosure_signals",
        "ambiguous_monetary_amount",
        "uncertain_financial_context",
        "declared_scope:finance",
    }
)
_PRIVATE_NOTES_SIGNALS = frozenset({"private_notes_disclosure_signals"})

RAW_PRIVATE_NOTES_METADATA_KEYS = frozenset(
    {
        "raw_notes",
        "contains_raw_notes",
        "note_body",
        "full_text",
        "raw_content",
    }
)
RAW_FINANCIAL_ONLY_METADATA_KEYS = frozenset(
    {
        "amount",
        "amount_cents",
        "transaction_type",
        "linked_bill_id",
        "bank_account",
        "account_number",
        "routing_number",
        "iban",
        "card_number",
        "raw_transactions",
        "raw_bills",
        "raw_subscriptions",
        "raw_budgets",
        "raw_records",
        "contains_raw_records",
        "due_date",
        "merchant",
        "payee",
        "billing_cycle",
        "balance",
        "salary",
        "income",
        "ssn",
        "tax_id",
    }
)
RAW_SENSITIVE_METADATA_KEYS = (
    RAW_FINANCIAL_ONLY_METADATA_KEYS | RAW_PRIVATE_NOTES_METADATA_KEYS
)

# Backwards-compatible alias kept for callers/tests referencing the constant
RAW_FINANCIAL_METADATA_KEYS = RAW_SENSITIVE_METADATA_KEYS

_CARD_PATTERN = re.compile(
    r"(?<![A-Za-z_]-)(?<!\bevent )(?<!\btask )\b(?:\d[ -]*?){13,19}\b(?![-][A-Za-z])",
    re.IGNORECASE,
)
_IBAN_PATTERN = re.compile(r"\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b")
_SSN_PATTERN = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")
_BEARER_PATTERN = re.compile(r"Bearer\s+[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE)
_JWT_PATTERN = re.compile(r"\beyJ[A-Za-z0-9_\-]{6,}\.[A-Za-z0-9_\-]{6,}\.[A-Za-z0-9_\-]{6,}\b")
_SECRET_PREFIX_PATTERN = re.compile(
    r"(?<![A-Za-z0-9])(?:gsk_|sk-or-v1-|sk-or-|sk-proj-|sk-|AIza|xai-|hf_)[A-Za-z0-9_\-]{6,}"
)
_EMAIL_PATTERN = re.compile(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b")
_ISO_DATE_PATTERN = re.compile(r"^\d{4}[-/]\d{1,2}[-/]\d{1,2}$")
_PHONE_PATTERN = re.compile(
    r"(?<!\d)(?:\+\d{1,3}[\s.\-]?)?(?:\(\d{2,4}\)[\s.\-]?\d{3,4}[\s.\-]?\d{3,4}|\d{3,4}[\s.\-]\d{3,4}[\s.\-]\d{3,4}|\+\d{8,15})(?!\d)"
)
_STREET_ADDRESS_PATTERN = re.compile(
    r"\b\d{1,5}\s+[A-Za-z0-9.'\-]+(?:\s+[A-Za-z0-9.'\-]+){0,3}\s+"
    r"(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|way|parkway|pkwy)\b"
    r"(?:,?\s*(?:apt|apartment|suite|ste|unit|#)\s*[A-Za-z0-9\-]+)?",
    re.IGNORECASE,
)

_CURRENCY_AMOUNT_PATTERN = re.compile(
    r"(?:[$€£¥₹]\s*\d[\d,]*(?:\.\d{1,2})?(?:[km])?|\b\d[\d,]*(?:\.\d{1,2})?\s*(?:usd|eur|gbp|cad|aud|chf|dollars?|euros?|pounds?)\b|[+\-]\s*\d[\d,]*\.\d{2}\b|\b\d{1,3}(?:,\d{3})+\.\d{2}\b|\b\d+\.\d{2}\b)",
    re.IGNORECASE,
)
_ACCOUNT_NUMBER_PATTERN = re.compile(
    r"\b(?:account|acct|routing|card|checking|savings|invoice|inv|iban|swift|pin|ending\s+in|last\s+4|member\s+id|employee\s+id)\b[\s#:=\-]*(?:no\.?|number|#)?[\s#:=\-]*\d{3,19}\b",
    re.IGNORECASE,
)
_DATE_TOKEN_PATTERN = re.compile(
    r"\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}(?:/\d{2,4})?)\b"
)
_WORD_PATTERN = re.compile(r"[a-z0-9']+")

_FIRST_PERSON_WORDS = frozenset({"i", "my", "mine", "me", "we", "our", "ours", "i'm", "i've", "i'd"})
_FIRST_PERSON_PHRASES = (
    "my ",
    "our ",
    "i have ",
    "i earn",
    "i make",
    "i made",
    "i paid",
    "i pay",
    "i spent",
    "i spend",
    "i owe",
    "i live",
    "i work",
    "i'm ",
    "i've ",
    "here is my",
    "check my",
    "analyze my",
    "review my",
    "summarize my",
)
_EDUCATIONAL_PREFIXES = (
    "what is ",
    "what are ",
    "explain ",
    "define ",
    "how does ",
    "why does ",
    "tell me about ",
    "describe ",
)

_STRONG_FINANCIAL_WORDS = frozenset(
    {
        "checking",
        "savings",
        "balance",
        "balances",
        "overdraft",
        "salary",
        "salaries",
        "income",
        "paycheck",
        "paychecks",
        "payroll",
        "wage",
        "wages",
        "routing",
        "iban",
        "swift",
        "mortgage",
        "loan",
        "loans",
        "debt",
        "debts",
        "401k",
        "ira",
        "brokerage",
        "credit",
        "debit",
        "fico",
        "reimbursement",
        "pension",
        "alimony",
        "invoice",
        "invoices",
        "ledger",
        "statement",
        "venmo",
        "zelle",
        "paypal",
        "cashapp",
        "autopay",
        "w2",
        "1099",
        "ein",
        "tax",
        "taxes",
    }
)
_STRONG_FINANCIAL_PHRASES = (
    "bank account",
    "checking account",
    "savings account",
    "account balance",
    "account number",
    "routing number",
    "direct deposit",
    "credit card",
    "debit card",
    "credit score",
    "net worth",
    "tax return",
    "auto-pay",
    "cash app",
)
_TRANSACTION_FINANCIAL_WORDS = frozenset(
    {
        "spent",
        "spend",
        "spending",
        "paid",
        "pay",
        "payment",
        "payments",
        "expense",
        "expenses",
        "transaction",
        "transactions",
        "charged",
        "debited",
        "credited",
        "deposited",
        "deposit",
        "withdrew",
        "withdrawal",
        "transferred",
        "transfer",
        "refund",
        "merchant",
        "receipt",
        "bill",
        "bills",
        "rent",
        "utilities",
        "utility",
        "subscription",
        "subscriptions",
        "owe",
        "owed",
        "owes",
        "bonus",
        "stipend",
        "dividend",
    }
)
_TRANSACTION_FINANCIAL_PHRASES = (
    "amount due",
    "total due",
    "balance due",
    "minimum due",
    "payment due",
    "past due",
)
_TRANSACTION_FINANCIAL_PHRASE_PATTERN = re.compile(
    r"\b(?:"
    + "|".join(
        r"[\s\-]+".join(re.escape(part) for part in phrase.split())
        for phrase in _TRANSACTION_FINANCIAL_PHRASES
    )
    + r")\b",
    re.IGNORECASE,
)
_GENERAL_FINANCE_CONCEPT_WORDS = frozenset(
    {
        "budget",
        "budgeting",
        "interest",
        "investing",
        "investment",
        "inflation",
        "apr",
        "retirement",
        "compounding",
        "finance",
    }
)
_PERSONAL_IDENTITY_PHRASES = (
    "my name is",
    "i live at",
    "my address",
    "my birthday",
    "date of birth",
    "born on",
    "my employer",
    "my manager",
    "i work at",
    "my appointment",
    "my meeting",
    "my schedule",
    "my calendar",
    "my tasks",
    "my to-do",
    "my todo",
    "my husband",
    "my wife",
    "my partner",
    "my son",
    "my daughter",
    "my prescription",
    "my medication",
    "my doctor",
    "my therapist",
    "my diagnosis",
    "my passport",
)
_APPOINTMENT_DOMAIN_HEALTH_WORDS = frozenset(
    {
        "dentist",
        "therapist",
        "therapy",
        "clinic",
    }
)
_STRICT_MEDICAL_OR_LEGAL_WORDS = frozenset(
    {
        "diagnosis",
        "diagnosed",
        "prescription",
        "medication",
        "hospital",
        "symptom",
        "symptoms",
        "passport",
        "visa",
        "lawsuit",
        "divorce",
    }
)
_PERSONAL_MEDICAL_OR_LEGAL_WORDS = (
    _APPOINTMENT_DOMAIN_HEALTH_WORDS | _STRICT_MEDICAL_OR_LEGAL_WORDS
)
_TRUSTED_APPOINTMENT_IDENTITY_PHRASES = frozenset(
    {
        "my doctor",
        "my therapist",
    }
)
_STRICT_AMBIGUOUS_PERSONAL_REF_PHRASES = (
    "personal info",
    "personal details",
    "private note",
    "confidential",
)
_WORKFLOW_REVIEW_PHRASES = (
    "status review",
    "pending review",
)
_AMBIGUOUS_PERSONAL_REF_PHRASES = (
    *_STRICT_AMBIGUOUS_PERSONAL_REF_PHRASES,
    *_WORKFLOW_REVIEW_PHRASES,
)
_TRUSTED_TOOL_SOURCES = frozenset({ContextSource.TASKS, ContextSource.CALENDAR})
_TRUSTED_TASKS_ALLOWED_RAW_KEYS = frozenset({"due_date"})

# Narrowly scoped Option A allowlist: productivity-module phrases only (no finance)
_PRODUCTIVITY_TASKS_PHRASES = (
    "my tasks",
    "my to-do",
    "my todo",
)
_PRODUCTIVITY_CALENDAR_PHRASES = (
    "my appointment",
    "my meeting",
    "my schedule",
    "my calendar",
)
_PRODUCTIVITY_MODULE_CAPABILITY_PHRASES = (
    *_PRODUCTIVITY_CALENDAR_PHRASES,
    *_PRODUCTIVITY_TASKS_PHRASES,
)
_NON_MODULE_PERSONAL_IDENTITY_PHRASES = tuple(
    phrase
    for phrase in _PERSONAL_IDENTITY_PHRASES
    if phrase not in _PRODUCTIVITY_MODULE_CAPABILITY_PHRASES
)
_CAPABILITY_INQUIRY_PREFIXES = (
    "can you ",
    "could you ",
    "would you ",
    "are you able to ",
    "will you be able to ",
    "do you have access to ",
    "do you have permission to ",
    "are you allowed to ",
    "can lifeos ",
    "could lifeos ",
    "does lifeos ",
    "is lifeos able to ",
    "is the assistant able to ",
    "can the ai ",
    "can the assistant ",
    "what can you ",
)
_CAPABILITY_INQUIRY_VERBS = frozenset(
    {
        "access",
        "manage",
        "reschedule",
        "schedule",
        "create",
        "edit",
        "complete",
        "update",
        "delete",
        "organize",
        "automate",
        "modify",
        "add",
        "sync",
        "connect",
        "integrate",
    }
)
_CAPABILITY_DISALLOWED_LOOKUP_WORDS = frozenset(
    {
        "check",
        "read",
        "show",
        "display",
        "tell",
        "summarize",
        "review",
        "analyze",
        "analyse",
        "inspect",
        "fetch",
        "retrieve",
        "extract",
        "find",
        "lookup",
        "search",
        "open",
        "see",
        "view",
    }
)
_CAPABILITY_DISALLOWED_LIST_PATTERN = re.compile(
    r"(?<!to-do\s)(?<!todo\s)(?<!task\s)\blist\b"
)
_CAPABILITY_ALLOWED_MY_NOUNS = frozenset(
    {
        "calendar",
        "calendars",
        "appointment",
        "appointments",
        "meeting",
        "meetings",
        "schedule",
        "schedules",
        "tasks",
        "to-do",
        "to-dos",
        "todo",
        "todos",
    }
)
_CAPABILITY_NON_MODULE_FIRST_PERSON_WORDS = frozenset(
    {"i", "i'm", "i've", "i'd", "we", "our", "ours", "mine"}
)
_CAPABILITY_DATE_TIME_NUMBER_WORDS = frozenset(
    {
        "today",
        "tomorrow",
        "tonight",
        "yesterday",
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
        "january",
        "february",
        "april",
        "june",
        "july",
        "august",
        "september",
        "october",
        "november",
        "december",
        "weekend",
        "noon",
        "midnight",
        "morning",
        "afternoon",
        "evening",
        "am",
        "pm",
        "o'clock",
        "oclock",
        "one",
        "two",
        "three",
        "four",
        "five",
        "six",
        "seven",
        "eight",
        "nine",
        "ten",
        "eleven",
        "twelve",
        "thirteen",
        "fourteen",
        "fifteen",
        "sixteen",
        "seventeen",
        "eighteen",
        "nineteen",
        "twenty",
        "thirty",
        "forty",
        "fifty",
        "hundred",
        "thousand",
        "first",
        "second",
        "third",
        "fourth",
        "fifth",
    }
)
_CAPABILITY_PRIVATE_CONTEXT_WORDS = frozenset(
    {
        "doctor",
        "dr",
        "physician",
        "psychiatrist",
        "counselor",
        "medical",
        "health",
        "illness",
        "surgery",
        "lawyer",
        "attorney",
        "legal",
        "court",
        "employer",
        "boss",
        "wife",
        "husband",
        "partner",
        "spouse",
        "son",
        "daughter",
        "birthday",
        "dob",
        "address",
        "ssn",
        "password",
        "secret",
        "token",
    }
)
_CAPABILITY_ALLOWED_PROPER_WORDS = frozenset(
    {
        "lifeos",
        "ai",
        "i",
        "calendar",
        "calendars",
        "appointment",
        "appointments",
        "meeting",
        "meetings",
        "schedule",
        "schedules",
        "tasks",
        "to-do",
        "todo",
    }
)
_CAPABILITY_MY_FOLLOWING_TOKEN_PATTERN = re.compile(r"\bmy\b(?:\s+([a-z0-9\-']+))?")
_CAPABILITY_AMBIGUOUS_MONTH_PATTERN = re.compile(
    r"\b(?:in|on|during|before|after|by|until|since|this|next|last|every)\s+(?:march|may)\b"
)
_CAPABILITY_RELATIVE_PERIOD_PATTERN = re.compile(r"\b(?:this|next|last)\s+(?:week|month|year)\b")


_HIGH_ENTROPY_SUBTOKEN_PATTERN = re.compile(r"[A-Za-z0-9_\-+]{24,}={0,2}")


def _is_high_entropy_token(token: str) -> bool:
    """
    Detect unprefixed secret-like tokens without falsely matching normal prose words,
    compact JSON punctuation wrappers, or CamelCase test markers.
    """
    stripped = token.strip(".,;:!?\"'()[]{}<>")
    if len(stripped) < 24:
        return False
    if "/" in stripped or "\\" in stripped or " " in stripped:
        return False
    has_upper = any(c.isupper() for c in stripped)
    has_lower = any(c.islower() for c in stripped)
    has_digit = any(c.isdigit() for c in stripped)
    if not (has_upper and has_lower and has_digit):
        return False
    if _ISO_DATE_PATTERN.match(stripped):
        return False
    return True


def _redact_phone_match(match: re.Match[str]) -> str:
    candidate = match.group(0).strip()
    if _ISO_DATE_PATTERN.match(candidate):
        return candidate
    digits_only = "".join(ch for ch in candidate if ch.isdigit())
    if len(digits_only) < 7 or len(digits_only) > 15:
        return candidate
    return "[REDACTED_PHONE]"


def redact_sensitive_text(text: str) -> Tuple[str, int, bool]:
    """
    Scrub obvious secret tokens, credentials, and payment/contact PII patterns from text.
    Returns (sanitized_text, redaction_count, detected_sensitive_pattern).
    """
    if not text:
        return "", 0, False

    count = 0
    detected_sensitive = False
    sanitized = text

    for pattern, replacement, marks_sensitive in (
        (_CARD_PATTERN, "[REDACTED_CARD]", True),
        (_IBAN_PATTERN, "[REDACTED_IBAN]", True),
        (_SSN_PATTERN, "[REDACTED_ID]", True),
        (_BEARER_PATTERN, "Bearer [REDACTED]", True),
        (_JWT_PATTERN, "[REDACTED_JWT]", True),
        (_SECRET_PREFIX_PATTERN, "[REDACTED_KEY]", True),
        (_EMAIL_PATTERN, "[REDACTED_EMAIL]", False),
    ):
        sanitized, hits = pattern.subn(replacement, sanitized)
        if hits > 0:
            count += hits
            if marks_sensitive:
                detected_sensitive = True

    # Redact structured credential headers / URL secret params if present in free text
    before_err_scrub = sanitized
    after_err_scrub = sanitize_error_message(sanitized)
    if after_err_scrub != before_err_scrub and "[REDACTED" in after_err_scrub:
        sanitized = after_err_scrub
        count += 1
        detected_sensitive = True

    # Phone number scrubbing (skipping ISO dates)
    phone_hits = 0

    def _phone_sub(m: re.Match[str]) -> str:
        nonlocal phone_hits
        res = _redact_phone_match(m)
        if res == "[REDACTED_PHONE]":
            phone_hits += 1
        return res

    sanitized = _PHONE_PATTERN.sub(_phone_sub, sanitized)
    count += phone_hits

    # Unprefixed high-entropy secret tokens (preserve URLs/paths and avoid matching compact JSON syntax as one token)
    tokens = sanitized.split(" ")
    rebuilt: List[str] = []
    for tok in tokens:
        if "/" in tok or "\\" in tok:
            rebuilt.append(tok)
            continue

        def _sub_high_entropy(match: re.Match[str]) -> str:
            nonlocal count, detected_sensitive
            candidate = match.group(0)
            if _is_high_entropy_token(candidate):
                count += 1
                detected_sensitive = True
                return "[REDACTED_SECRET]"
            return candidate

        rebuilt.append(_HIGH_ENTROPY_SUBTOKEN_PATTERN.sub(_sub_high_entropy, tok))
    sanitized = " ".join(rebuilt)

    return sanitized, count, detected_sensitive


def _has_tabular_financial_records(text: str) -> bool:
    """
    Detect CSV/semicolon/newline financial ledger rows, even without currency symbols.
    """
    segments = [seg.strip() for seg in re.split(r"[\n;|]+", text) if seg.strip()]
    ledger_like_segments = 0
    for seg in segments:
        has_date = bool(_DATE_TOKEN_PATTERN.search(seg))
        has_amount = bool(_CURRENCY_AMOUNT_PATTERN.search(seg)) or bool(
            re.search(r"(?:^|\s)[+\-]?\d[\d,]*(?:\.\d{2})\b", seg)
        )
        seg_lower = seg.lower()
        words = _WORD_PATTERN.findall(seg_lower)
        has_financial_word = any(
            w in _STRONG_FINANCIAL_WORDS or w in _TRANSACTION_FINANCIAL_WORDS for w in words
        ) or bool(_TRANSACTION_FINANCIAL_PHRASE_PATTERN.search(seg_lower))
        if (has_date and has_amount) or (has_amount and len(words) >= 1 and (has_financial_word or len(segments) >= 2)):
            ledger_like_segments += 1
    return ledger_like_segments >= 2 or any(
        bool(_DATE_TOKEN_PATTERN.search(seg)) and bool(_CURRENCY_AMOUNT_PATTERN.search(seg))
        for seg in segments
    )


def _is_educational_finance_concept(lowered: str, words: Set[str]) -> bool:
    starts_educational = any(lowered.startswith(prefix) for prefix in _EDUCATIONAL_PREFIXES)
    has_concept_term = bool(words & _GENERAL_FINANCE_CONCEPT_WORDS)
    has_strong_account_term = bool(words & _STRONG_FINANCIAL_WORDS) or any(
        phrase in lowered for phrase in _STRONG_FINANCIAL_PHRASES
    )
    has_tx_term = bool(words & _TRANSACTION_FINANCIAL_WORDS) or bool(
        _TRANSACTION_FINANCIAL_PHRASE_PATTERN.search(lowered)
    )
    has_first_person = bool(words & _FIRST_PERSON_WORDS) or any(
        phrase in lowered for phrase in _FIRST_PERSON_PHRASES
    )
    return (
        starts_educational
        and has_concept_term
        and not has_strong_account_term
        and not has_tx_term
        and not has_first_person
    )


def _is_general_app_capability_inquiry(
    *,
    text: str,
    lowered: str,
    words: Set[str],
    has_disqualifying_signals: bool,
) -> bool:
    """
    Identify narrowly framed capability questions about LifeOS productivity modules
    (calendar, appointment, meeting, schedule, tasks, to-do, todo) with zero PII,
    zero dates/times/numbers, zero lookup requests, and zero financial/private context.
    """
    if has_disqualifying_signals or not lowered:
        return False
    if len(lowered) > 180 or len(words) > 28:
        return False
    if any(ch.isdigit() for ch in text):
        return False
    if any(ch in text for ch in ("\n", "\r", "\t", ":", ";", "|", "/", "\\", "@", "#")):
        return False

    body_before_end = lowered[:-1] if lowered.endswith(("?", ".")) else lowered
    if any(ch in body_before_end for ch in ("?", ".", "!")):
        return False

    if not any(lowered.startswith(prefix) for prefix in _CAPABILITY_INQUIRY_PREFIXES):
        return False
    if not (words & _CAPABILITY_INQUIRY_VERBS):
        return False
    if words & _CAPABILITY_DISALLOWED_LOOKUP_WORDS or _CAPABILITY_DISALLOWED_LIST_PATTERN.search(lowered):
        return False
    if words & _CAPABILITY_NON_MODULE_FIRST_PERSON_WORDS:
        return False
    if words & _CAPABILITY_DATE_TIME_NUMBER_WORDS:
        return False
    if words & _CAPABILITY_PRIVATE_CONTEXT_WORDS:
        return False
    if _CAPABILITY_AMBIGUOUS_MONTH_PATTERN.search(lowered) or _CAPABILITY_RELATIVE_PERIOD_PATTERN.search(
        lowered
    ):
        return False

    # Every "my ..." reference in the question must name an approved productivity module.
    my_matches = list(_CAPABILITY_MY_FOLLOWING_TOKEN_PATTERN.finditer(lowered))
    if not my_matches:
        return False
    for match in my_matches:
        if match.group(1) not in _CAPABILITY_ALLOWED_MY_NOUNS:
            return False

    # Reject mixed-case proper nouns (people, clinics, companies, streets) mid-sentence.
    if not text.isupper():
        raw_tokens = text.strip().split()
        for tok in raw_tokens[1:]:
            clean = tok.strip(".,!?;:\"'()[]{}")
            if (
                len(clean) >= 2
                and clean[0].isupper()
                and any(ch.islower() for ch in clean[1:])
                and clean.lower() not in _CAPABILITY_ALLOWED_PROPER_WORDS
            ):
                return False

    return True


def _trusted_allowed_raw_keys(
    trusted_domain_source: Optional[ContextSource],
) -> frozenset[str]:
    if trusted_domain_source == ContextSource.TASKS:
        return _TRUSTED_TASKS_ALLOWED_RAW_KEYS
    return frozenset()


def _trusted_domain_signal(trusted_domain_source: ContextSource) -> str:
    if trusted_domain_source == ContextSource.TASKS:
        return "personal_tasks_reference"
    return "personal_calendar_reference"


def assess_free_text(
    text: str,
    *,
    trusted_domain_source: Optional[ContextSource] = None,
) -> FreeTextPrivacyAssessment:
    """
    Conservative multi-signal classifier for unstructured chat/note text.
    Combines pattern redaction, lexical/contextual ownership analysis,
    monetary/account structure checks, and fail-safe uncertainty escalation.

    When `trusted_domain_source` is supplied strictly from cryptographically verified
    backend Task/Calendar tool provenance, routine scheduling phrases and chore amounts
    stay scoped to the authorized domain while preserving all secret, PII, financial
    record/account, and private-note protections.

    Limitation: Automated deterministic checks cannot guarantee catching every
    possible sensitive or personal disclosure expressed in arbitrary phrasing.
    """
    if (
        trusted_domain_source is not None
        and trusted_domain_source not in _TRUSTED_TOOL_SOURCES
    ):
        trusted_domain_source = None

    if not text or not text.strip():
        return FreeTextPrivacyAssessment(
            level=PrivacyLevel.GENERAL,
            certainty=ClassificationCertainty.CONFIRMED,
            detection_signals=[],
            redactions_applied=0,
            sanitized_text="",
        )

    sanitized_text, redactions, explicit_secret_or_payment = redact_sensitive_text(text)
    lowered = text.lower().strip()
    words = set(_WORD_PATTERN.findall(lowered))
    signals: List[str] = []
    is_trusted_domain_tool = trusted_domain_source in _TRUSTED_TOOL_SOURCES

    has_email = bool(_EMAIL_PATTERN.search(text))
    has_phone = "[REDACTED_PHONE]" in sanitized_text
    has_address = bool(_STREET_ADDRESS_PATTERN.search(text))
    has_account_id = bool(_ACCOUNT_NUMBER_PATTERN.search(text))
    has_currency_or_decimal = bool(_CURRENCY_AMOUNT_PATTERN.search(text))
    has_tabular_ledger = _has_tabular_financial_records(text)
    has_first_person = bool(words & _FIRST_PERSON_WORDS) or any(
        phrase in lowered for phrase in _FIRST_PERSON_PHRASES
    )
    has_strong_fin = bool(words & _STRONG_FINANCIAL_WORDS) or any(
        phrase in lowered for phrase in _STRONG_FINANCIAL_PHRASES
    )
    has_tx_fin = bool(words & _TRANSACTION_FINANCIAL_WORDS) or bool(
        _TRANSACTION_FINANCIAL_PHRASE_PATTERN.search(lowered)
    )
    has_general_fin_concept = bool(words & _GENERAL_FINANCE_CONCEPT_WORDS)
    strict_identity_phrases = (
        tuple(
            phrase
            for phrase in _NON_MODULE_PERSONAL_IDENTITY_PHRASES
            if phrase not in _TRUSTED_APPOINTMENT_IDENTITY_PHRASES
        )
        if is_trusted_domain_tool
        else _NON_MODULE_PERSONAL_IDENTITY_PHRASES
    )
    has_non_module_personal_phrase = any(
        phrase in lowered for phrase in strict_identity_phrases
    )
    has_trusted_appointment_identity = is_trusted_domain_tool and any(
        phrase in lowered for phrase in _TRUSTED_APPOINTMENT_IDENTITY_PHRASES
    )
    has_tasks_module_phrase = any(
        phrase in lowered for phrase in _PRODUCTIVITY_TASKS_PHRASES
    )
    has_calendar_module_phrase = any(
        phrase in lowered for phrase in _PRODUCTIVITY_CALENDAR_PHRASES
    )
    has_strict_medical_legal = bool(words & _STRICT_MEDICAL_OR_LEGAL_WORDS)
    has_appointment_health = bool(words & _APPOINTMENT_DOMAIN_HEALTH_WORDS)
    has_medical_legal = (
        has_strict_medical_legal
        if is_trusted_domain_tool
        else (has_strict_medical_legal or has_appointment_health)
    )
    ambiguous_phrases = (
        _STRICT_AMBIGUOUS_PERSONAL_REF_PHRASES
        if is_trusted_domain_tool
        else _AMBIGUOUS_PERSONAL_REF_PHRASES
    )
    has_ambiguous_personal = any(phrase in lowered for phrase in ambiguous_phrases)
    has_explicit_private_note_phrase = is_trusted_domain_tool and ("private note" in lowered)
    is_general_capability_inquiry = (
        False
        if is_trusted_domain_tool
        else _is_general_app_capability_inquiry(
            text=text,
            lowered=lowered,
            words=words,
            has_disqualifying_signals=bool(
                explicit_secret_or_payment
                or has_email
                or has_phone
                or has_address
                or has_account_id
                or has_currency_or_decimal
                or has_tabular_ledger
                or has_strong_fin
                or has_tx_fin
                or has_general_fin_concept
                or has_non_module_personal_phrase
                or has_medical_legal
                or has_ambiguous_personal
            ),
        )
    )
    has_personal_identity_phrase = has_non_module_personal_phrase

    level = PrivacyLevel.GENERAL
    confirmed_sensitive = False
    confirmed_personal = False
    uncertain_hit = False
    has_numeric_figure = has_currency_or_decimal or bool(re.search(r"\b\d[\d,]*\b", text))

    # 1. Explicit secrets, payment cards, IBANs, SSNs, JWTs, high-entropy tokens
    if explicit_secret_or_payment:
        level = PrivacyLevel.SENSITIVE
        if "[REDACTED_SECRET]" in sanitized_text and not (
            _CARD_PATTERN.search(text)
            or _IBAN_PATTERN.search(text)
            or _SSN_PATTERN.search(text)
            or _BEARER_PATTERN.search(text)
            or _JWT_PATTERN.search(text)
            or _SECRET_PREFIX_PATTERN.search(text)
        ):
            uncertain_hit = True
            signals.append("uncertain_high_entropy_token")
        else:
            confirmed_sensitive = True
            signals.append("explicit_secret_or_payment_pattern")

    # 2. Tabular ledger rows or explicit account details
    if has_tabular_ledger:
        level = PrivacyLevel.SENSITIVE
        confirmed_sensitive = True
        signals.append("tabular_financial_records")

    if has_account_id:
        level = PrivacyLevel.SENSITIVE
        if has_first_person:
            confirmed_sensitive = True
        else:
            uncertain_hit = True
        signals.append("account_or_reference_identifier")

    # 2b. Explicit private note markers inside validated domain items stay Level 3 restricted
    if has_explicit_private_note_phrase:
        level = PrivacyLevel.SENSITIVE
        confirmed_sensitive = True
        signals.append("private_notes_disclosure_signals")

    # 3. Lexical + ownership + numeric financial classification
    if is_trusted_domain_tool:
        # Routine imperative/domain chores (e.g. "Pay $50 rent", "Project deadline") stay
        # in the authorized Task/Calendar domain, while strong financial terms with
        # ownership/numbers/account IDs or first-person monetary disclosures still escalate strictly to Level 3 Finance.
        if (has_strong_fin and (has_first_person or has_numeric_figure or has_account_id)) or (
            has_first_person and (has_tx_fin or has_currency_or_decimal)
        ):
            level = PrivacyLevel.SENSITIVE
            confirmed_sensitive = True
            signals.append("financial_disclosure_signals")
    else:
        if (has_strong_fin or has_tx_fin) and (has_first_person or has_numeric_figure or has_account_id):
            level = PrivacyLevel.SENSITIVE
            if has_first_person and (has_numeric_figure or has_account_id or has_tabular_ledger):
                confirmed_sensitive = True
            else:
                uncertain_hit = True
            signals.append("financial_disclosure_signals")
        elif has_currency_or_decimal and not _is_educational_finance_concept(lowered, words):
            # Currency or decimal money amounts outside abstract definitions -> fail safely as Level 3 uncertain
            if level < PrivacyLevel.SENSITIVE:
                level = PrivacyLevel.SENSITIVE
            uncertain_hit = True
            signals.append("ambiguous_monetary_amount")
        elif (has_strong_fin or has_tx_fin or has_general_fin_concept) and not _is_educational_finance_concept(
            lowered, words
        ):
            # Routine Task/Calendar planning phrasing mentioning general topic words like "budget"
            # (without account IDs, currency amounts, ledgers, secrets, or strong/tx finance terms)
            # must not trigger false-positive Level 3 blocking.
            is_task_or_calendar_planning = bool(
                has_tasks_module_phrase
                or has_calendar_module_phrase
                or (
                    (words & {"task", "tasks", "todo", "calendar", "event", "meeting", "appointment"})
                    and (words & {"create", "add", "make", "draft", "plan", "schedule", "reschedule", "tomorrow", "today", "priority"})
                )
            )
            if (
                not has_strong_fin
                and not has_tx_fin
                and not has_currency_or_decimal
                and is_task_or_calendar_planning
            ):
                pass
            else:
                # Financial vocabulary outside pure conceptual questions -> fail safely as uncertain
                if level < PrivacyLevel.SENSITIVE:
                    level = PrivacyLevel.SENSITIVE
                uncertain_hit = True
                signals.append("uncertain_financial_context")

    # 4. Personal identity, contact info, health, private life disclosures & module queries
    if has_email or has_phone or has_address or has_personal_identity_phrase:
        if level < PrivacyLevel.PERSONAL:
            level = PrivacyLevel.PERSONAL
        confirmed_personal = True
        signals.append("personal_identity_or_contact_pii")
    elif has_medical_legal or (has_ambiguous_personal and not has_explicit_private_note_phrase):
        if level < PrivacyLevel.PERSONAL:
            level = PrivacyLevel.PERSONAL
        if has_first_person and has_medical_legal:
            confirmed_personal = True
        else:
            uncertain_hit = True
        signals.append("personal_health_or_private_context")

    if is_trusted_domain_tool and trusted_domain_source is not None:
        if (
            has_tasks_module_phrase
            or has_calendar_module_phrase
            or has_appointment_health
            or has_trusted_appointment_identity
        ):
            if level < PrivacyLevel.PERSONAL:
                level = PrivacyLevel.PERSONAL
            confirmed_personal = True
            domain_signal = _trusted_domain_signal(trusted_domain_source)
            if domain_signal not in signals:
                signals.append(domain_signal)
    elif not is_general_capability_inquiry:
        if has_tasks_module_phrase:
            if level < PrivacyLevel.PERSONAL:
                level = PrivacyLevel.PERSONAL
            confirmed_personal = True
            signals.append("personal_tasks_reference")
        if has_calendar_module_phrase:
            if level < PrivacyLevel.PERSONAL:
                level = PrivacyLevel.PERSONAL
            confirmed_personal = True
            signals.append("personal_calendar_reference")

    # 5. Any ambiguous numeric/ref combination paired with personal keywords fails safely
    has_standalone_numbers = bool(re.search(r"\b\d{4,}\b", text))
    if is_trusted_domain_tool:
        if has_standalone_numbers and any(k in words for k in ("pin", "dob", "ssn", "passport")):
            if level < PrivacyLevel.PERSONAL:
                level = PrivacyLevel.PERSONAL
            uncertain_hit = True
            signals.append("uncertain_numeric_personal_identifier")
    elif level == PrivacyLevel.GENERAL and has_standalone_numbers and (
        has_first_person or any(k in words for k in ("ref", "id", "details", "info", "pin", "code", "dob"))
    ):
        level = PrivacyLevel.PERSONAL
        uncertain_hit = True
        signals.append("uncertain_numeric_personal_identifier")

    if confirmed_sensitive or (level == PrivacyLevel.PERSONAL and confirmed_personal) or not uncertain_hit:
        certainty = ClassificationCertainty.CONFIRMED
    else:
        certainty = ClassificationCertainty.UNCERTAIN

    return FreeTextPrivacyAssessment(
        level=level,
        certainty=certainty,
        detection_signals=signals,
        redactions_applied=redactions,
        sanitized_text=sanitized_text,
    )


_METADATA_CAMEL_ACRONYM_PATTERN = re.compile(r"([A-Z]+)([A-Z][a-z])")
_METADATA_CAMEL_BOUNDARY_PATTERN = re.compile(r"([a-z0-9])([A-Z])")
_METADATA_SEPARATOR_PATTERN = re.compile(r"[\s\-_.:/]+")
_TOOL_QUOTED_KEY_PATTERN = re.compile(r"""["']([A-Za-z0-9_.\-/ ]{1,64})["']\s*:""")
_TOOL_KV_KEY_PATTERN = re.compile(
    r"(?:^|[\s,{(\[;&|])([A-Za-z_][A-Za-z0-9_.\-]{1,63})\s*[:=]"
)
_TOOL_COMPOUND_TOKEN_PATTERN = re.compile(r"\b[A-Za-z][A-Za-z0-9_\-]{2,63}\b")
_TRUSTED_AI_ACTION_CLIENT_ID_PATTERN = re.compile(
    r"^ai-act_[A-Za-z0-9_\-]{16,64}$",
)
_DOMAIN_CLIENT_ID_TOKEN_PATTERN = re.compile(
    r"^(?:(?:event|task)[-_]\d{10,14}(?:[-_][A-Za-z0-9]{1,16})?|ai-act_[A-Za-z0-9_\-]{16,64})$",
    re.IGNORECASE,
)


def _normalize_metadata_key(key: Any) -> str:
    raw = str(key).strip()
    snake = _METADATA_CAMEL_ACRONYM_PATTERN.sub(r"\1_\2", raw)
    snake = _METADATA_CAMEL_BOUNDARY_PATTERN.sub(r"\1_\2", snake)
    return _METADATA_SEPARATOR_PATTERN.sub("_", snake).strip("_").lower()


def _collect_raw_sensitive_metadata_categories(
    value: Any,
    *,
    allowed_domain_keys: frozenset[str] = frozenset(),
) -> Tuple[bool, bool]:
    """
    Recursively inspect metadata/payload containers for raw financial or private-note fields.
    Normalizes camelCase, PascalCase, kebab-case, and spaced keys to snake_case.
    Returns (has_financial_metadata, has_private_notes_metadata).
    """
    has_financial = False
    has_private_notes = False
    if isinstance(value, dict):
        for key, nested in value.items():
            if isinstance(key, str) and key in allowed_domain_keys:
                pass
            else:
                normalized_key = _normalize_metadata_key(key)
                if normalized_key in RAW_FINANCIAL_ONLY_METADATA_KEYS:
                    has_financial = True
                if normalized_key in RAW_PRIVATE_NOTES_METADATA_KEYS:
                    has_private_notes = True
            nested_fin, nested_notes = _collect_raw_sensitive_metadata_categories(
                nested,
                allowed_domain_keys=allowed_domain_keys,
            )
            has_financial = has_financial or nested_fin
            has_private_notes = has_private_notes or nested_notes
            if has_financial and has_private_notes:
                return True, True
    elif isinstance(value, (list, tuple, set)):
        for item in value:
            nested_fin, nested_notes = _collect_raw_sensitive_metadata_categories(
                item,
                allowed_domain_keys=allowed_domain_keys,
            )
            has_financial = has_financial or nested_fin
            has_private_notes = has_private_notes or nested_notes
            if has_financial and has_private_notes:
                return True, True
    return has_financial, has_private_notes


def _has_raw_financial_metadata(value: Any) -> bool:
    """
    Recursively inspect metadata containers for raw financial or private-note fields.
    """
    has_financial, has_private_notes = _collect_raw_sensitive_metadata_categories(value)
    return has_financial or has_private_notes


def _validate_minimized_sensitive_item(item: ContextItem, assessment: FreeTextPrivacyAssessment) -> None:
    """
    Enforce uniform minimization rules across ALL Level 3 finance sources and PRIVATE_NOTES.
    """
    if item.contains_raw_financial_records or _has_raw_financial_metadata(item.metadata):
        raise PrivacyPolicyBlockedError(
            f"Raw financial or private-note metadata in '{item.source.value}' cannot be transmitted to external AI providers."
        )

    if item.source in STRICT_MINIMIZED_SENSITIVE_SOURCES:
        if item.metadata.get("is_minimized_aggregate") is not True:
            raise PrivacyPolicyBlockedError(
                f"Context source '{item.source.value}' must be explicitly minimized (is_minimized_aggregate=True); unminimized records are forbidden."
            )

        forbidden_content_signals = {
            "explicit_secret_or_payment_pattern",
            "uncertain_high_entropy_token",
            "tabular_financial_records",
            "account_or_reference_identifier",
        }
        if set(assessment.detection_signals) & forbidden_content_signals:
            raise PrivacyPolicyBlockedError(
                f"Context source '{item.source.value}' appears to contain unminimized account, credential, or record-level data."
            )


def safe_ai_log_fields(
    *,
    request_id: str,
    user_id: int,
    provider: str,
    model: str,
    privacy_level: PrivacyLevel,
    sources: Sequence[ContextSource],
    status: str,
    error_code: Optional[str] = None,
    error_type: Optional[str] = None,
    classification_certainty: Optional[ClassificationCertainty] = None,
    ephemeral_mode: Optional[bool] = None,
    latency_ms: Optional[int] = None,
    total_tokens: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Build strictly non-sensitive structured telemetry fields.
    NEVER includes prompts, responses, API keys, JWTs, auth headers, or raw user data.
    """
    payload: Dict[str, Any] = {
        "request_id": request_id,
        "user_id": user_id,
        "provider": provider,
        "model": model,
        "privacy_level": int(privacy_level),
        "sources": [s.value for s in sources],
        "status": status,
    }
    if error_code:
        payload["error_code"] = error_code
    if error_type:
        payload["error_type"] = error_type
    if classification_certainty is not None:
        payload["classification_certainty"] = classification_certainty.value
    if ephemeral_mode is not None:
        payload["ephemeral_mode"] = ephemeral_mode
    if latency_ms is not None:
        payload["latency_ms"] = latency_ms
    if total_tokens is not None:
        payload["total_tokens"] = total_tokens
    return payload


class _PrivacyScanState:
    def __init__(self) -> None:
        self.effective_level: PrivacyLevel = PrivacyLevel.GENERAL
        self.certainty: ClassificationCertainty = ClassificationCertainty.CONFIRMED
        self.signals: List[str] = []
        self.total_redactions: int = 0

    def record_assessment(
        self,
        assessment: FreeTextPrivacyAssessment,
        *,
        record_redactions: bool = True,
    ) -> None:
        if record_redactions:
            self.total_redactions += assessment.redactions_applied
        if assessment.level > self.effective_level:
            self.effective_level = assessment.level
        if assessment.certainty == ClassificationCertainty.UNCERTAIN:
            self.certainty = ClassificationCertainty.UNCERTAIN
        for sig in assessment.detection_signals:
            if sig not in self.signals:
                self.signals.append(sig)

    def record_raw_metadata_key(self, key: Any) -> None:
        normalized_key = _normalize_metadata_key(key)
        if normalized_key in RAW_FINANCIAL_ONLY_METADATA_KEYS:
            if self.effective_level < PrivacyLevel.SENSITIVE:
                self.effective_level = PrivacyLevel.SENSITIVE
            if "financial_disclosure_signals" not in self.signals:
                self.signals.append("financial_disclosure_signals")
        if normalized_key in RAW_PRIVATE_NOTES_METADATA_KEYS:
            if self.effective_level < PrivacyLevel.SENSITIVE:
                self.effective_level = PrivacyLevel.SENSITIVE
            if "private_notes_disclosure_signals" not in self.signals:
                self.signals.append("private_notes_disclosure_signals")

    def record_raw_metadata_categories(
        self,
        container: Any,
        *,
        allowed_domain_keys: frozenset[str] = frozenset(),
    ) -> None:
        has_fin, has_notes = _collect_raw_sensitive_metadata_categories(
            container,
            allowed_domain_keys=allowed_domain_keys,
        )
        if has_fin:
            if self.effective_level < PrivacyLevel.SENSITIVE:
                self.effective_level = PrivacyLevel.SENSITIVE
            if "financial_disclosure_signals" not in self.signals:
                self.signals.append("financial_disclosure_signals")
        if has_notes:
            if self.effective_level < PrivacyLevel.SENSITIVE:
                self.effective_level = PrivacyLevel.SENSITIVE
            if "private_notes_disclosure_signals" not in self.signals:
                self.signals.append("private_notes_disclosure_signals")


def _sanitize_non_finite_floats(val: Any) -> Any:
    if isinstance(val, float):
        return val if math.isfinite(val) else None
    if isinstance(val, dict):
        return {k: _sanitize_non_finite_floats(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_sanitize_non_finite_floats(item) for item in val]
    return val


def _parse_tool_json_for_inspection(
    content: str,
) -> Tuple[Any, List[Tuple[str, Any]], bool]:
    if not content.lstrip().startswith(("{", "[")):
        return None, [], False
    overwritten_pairs: List[Tuple[str, Any]] = []

    def _collecting_pairs_hook(pairs: List[Tuple[str, Any]]) -> Dict[str, Any]:
        obj: Dict[str, Any] = {}
        for key, val in pairs:
            if key in obj:
                overwritten_pairs.append((key, obj[key]))
            obj[key] = val
        return obj

    try:
        candidate = json.loads(content, object_pairs_hook=_collecting_pairs_hook)
        if isinstance(candidate, (dict, list)):
            return candidate, overwritten_pairs, True
    except (ValueError, TypeError):
        return None, [], False
    return None, [], False


def _scan_unstructured_tool_text_for_metadata(
    text: str,
    state: _PrivacyScanState,
    *,
    trusted_tool_source: Optional[ContextSource] = None,
) -> None:
    for match in _TOOL_QUOTED_KEY_PATTERN.finditer(text):
        state.record_raw_metadata_key(match.group(1))
    for match in _TOOL_KV_KEY_PATTERN.finditer(text):
        state.record_raw_metadata_key(match.group(1))
    for match in _TOOL_COMPOUND_TOKEN_PATTERN.finditer(text):
        tok = match.group(0)
        if _DOMAIN_CLIENT_ID_TOKEN_PATTERN.match(tok):
            continue
        has_sep = "_" in tok or "-" in tok
        has_camel = any(c.islower() for c in tok) and any(c.isupper() for c in tok[1:])
        if not (has_sep or has_camel):
            continue
        state.record_raw_metadata_key(tok)
        spaced = _METADATA_CAMEL_ACRONYM_PATTERN.sub(r"\1 \2", tok)
        spaced = _METADATA_CAMEL_BOUNDARY_PATTERN.sub(r"\1 \2", spaced)
        spaced = _METADATA_SEPARATOR_PATTERN.sub(" ", spaced).strip()
        if spaced and spaced != tok:
            state.record_assessment(
                assess_free_text(spaced, trusted_domain_source=trusted_tool_source),
                record_redactions=False,
            )


def _inspect_dict_key(
    key: Any,
    state: _PrivacyScanState,
    *,
    trusted_tool_source: Optional[ContextSource] = None,
) -> Tuple[Any, int]:
    if not isinstance(key, str):
        return key, 0
    out_key = key
    local_redactions = 0
    allowed_raw_keys = _trusted_allowed_raw_keys(trusted_tool_source)
    if key in allowed_raw_keys:
        return key, 0
    key_assessment = assess_free_text(key, trusted_domain_source=trusted_tool_source)
    state.record_assessment(key_assessment)
    if key_assessment.redactions_applied > 0:
        out_key = key_assessment.sanitized_text or "[REDACTED_KEY]"
        local_redactions += key_assessment.redactions_applied
    spaced_key = _METADATA_CAMEL_ACRONYM_PATTERN.sub(r"\1 \2", key)
    spaced_key = _METADATA_CAMEL_BOUNDARY_PATTERN.sub(r"\1 \2", spaced_key)
    spaced_key = _METADATA_SEPARATOR_PATTERN.sub(" ", spaced_key).strip()
    if spaced_key and spaced_key != key:
        spaced_assessment = assess_free_text(
            spaced_key,
            trusted_domain_source=trusted_tool_source,
        )
        # Record level/certainty/signals only (do not double-count redactions or alter key shape)
        state.record_assessment(spaced_assessment, record_redactions=False)
    return out_key, local_redactions


def _inspect_and_sanitize_container(
    val: Any,
    state: _PrivacyScanState,
    *,
    in_tool_context: bool = True,
    depth: int = 0,
    trusted_tool_source: Optional[ContextSource] = None,
    allow_trusted_client_id: bool = False,
) -> Tuple[Any, int]:
    allowed_raw_keys = _trusted_allowed_raw_keys(trusted_tool_source)
    if isinstance(val, str):
        if in_tool_context and depth < 4:
            nested_json, nested_overwritten, nested_ok = _parse_tool_json_for_inspection(val)
            if nested_ok:
                state.record_raw_metadata_categories(
                    nested_json,
                    allowed_domain_keys=allowed_raw_keys,
                )
                for dup_k, dup_v in nested_overwritten:
                    if not (isinstance(dup_k, str) and dup_k in allowed_raw_keys):
                        state.record_raw_metadata_key(dup_k)
                    state.record_raw_metadata_categories(
                        dup_v,
                        allowed_domain_keys=allowed_raw_keys,
                    )
                sanitized_nested, nested_redactions = _inspect_and_sanitize_container(
                    nested_json,
                    state,
                    in_tool_context=True,
                    depth=depth + 1,
                    trusted_tool_source=trusted_tool_source,
                    allow_trusted_client_id=allow_trusted_client_id,
                )
                extra_nested_redactions = 0
                for dup_k, dup_v in nested_overwritten:
                    _, k_red = _inspect_dict_key(
                        dup_k,
                        state,
                        trusted_tool_source=trusted_tool_source,
                    )
                    _, v_red = _inspect_and_sanitize_container(
                        dup_v,
                        state,
                        in_tool_context=True,
                        depth=depth + 1,
                        trusted_tool_source=trusted_tool_source,
                    )
                    extra_nested_redactions += k_red + v_red
                total_nested_redactions = nested_redactions + extra_nested_redactions
                if total_nested_redactions > 0:
                    safe_nested = _sanitize_non_finite_floats(sanitized_nested)
                    return (
                        json.dumps(
                            safe_nested,
                            separators=(",", ":"),
                            sort_keys=True,
                            allow_nan=False,
                        ),
                        total_nested_redactions,
                    )
                return val, 0
        val_assessment = assess_free_text(
            val,
            trusted_domain_source=trusted_tool_source,
        )
        state.record_assessment(val_assessment)
        if in_tool_context:
            _scan_unstructured_tool_text_for_metadata(
                val,
                state,
                trusted_tool_source=trusted_tool_source,
            )
        return val_assessment.sanitized_text, val_assessment.redactions_applied
    if isinstance(val, dict):
        sanitized_dict: Dict[str, Any] = {}
        local_redactions = 0
        for k, v in val.items():
            out_k, key_redactions = _inspect_dict_key(
                k,
                state,
                trusted_tool_source=trusted_tool_source,
            )
            local_redactions += key_redactions
            if (
                (
                    allow_trusted_client_id
                    or trusted_tool_source
                    in (_TRUSTED_TOOL_SOURCES | {ContextSource.TASKS_WRITE, ContextSource.CALENDAR_WRITE})
                )
                and k == "client_id"
                and isinstance(v, str)
                and _TRUSTED_AI_ACTION_CLIENT_ID_PATTERN.match(v)
            ):
                sanitized_v, v_redactions = v, 0
            else:
                sanitized_v, v_redactions = _inspect_and_sanitize_container(
                    v,
                    state,
                    in_tool_context=in_tool_context,
                    depth=depth,
                    trusted_tool_source=trusted_tool_source,
                    allow_trusted_client_id=allow_trusted_client_id,
                )
            local_redactions += v_redactions
            if isinstance(out_k, str) and out_k in sanitized_dict:
                suffix = 2
                while f"{out_k}_{suffix}" in sanitized_dict:
                    suffix += 1
                out_k = f"{out_k}_{suffix}"
            sanitized_dict[out_k] = sanitized_v
        return sanitized_dict, local_redactions
    if isinstance(val, list):
        sanitized_list: List[Any] = []
        local_redactions = 0
        for item in val:
            sanitized_item, item_redactions = _inspect_and_sanitize_container(
                item,
                state,
                in_tool_context=in_tool_context,
                depth=depth,
                trusted_tool_source=trusted_tool_source,
                allow_trusted_client_id=allow_trusted_client_id,
            )
            local_redactions += item_redactions
            sanitized_list.append(sanitized_item)
        return sanitized_list, local_redactions
    return val, 0


def _inspect_task_proposal_dict_with_schema_due_date(
    payload: Dict[str, Any],
    state: _PrivacyScanState,
    *,
    depth: int,
    allow_schema_due_date: bool,
    allow_trusted_client_id: bool = False,
) -> Tuple[Dict[str, Any], int]:
    """
    Inspect a task proposal dict while scoping the `TASKS_WRITE` `due_date`
    exemption strictly to a top-level `due_date` key whose value conforms to
    `ProposeCreateTaskArgs.due_date`. Nested or invalid `due_date` fields
    receive zero raw-metadata exemption.
    """
    if (
        not allow_schema_due_date
        or "due_date" not in payload
        or not is_valid_propose_due_date_value(payload["due_date"])
    ):
        state.record_raw_metadata_categories(payload, allowed_domain_keys=frozenset())
        sanitized, redactions = _inspect_and_sanitize_container(
            payload,
            state,
            in_tool_context=True,
            depth=depth,
            trusted_tool_source=None,
            allow_trusted_client_id=allow_trusted_client_id,
        )
        return sanitized, redactions

    due_val = payload["due_date"]
    remainder = {k: v for k, v in payload.items() if k != "due_date"}
    state.record_raw_metadata_categories(remainder, allowed_domain_keys=frozenset())
    sanitized_remainder, total_redactions = _inspect_and_sanitize_container(
        remainder,
        state,
        in_tool_context=True,
        depth=depth,
        trusted_tool_source=None,
        allow_trusted_client_id=allow_trusted_client_id,
    )
    if isinstance(due_val, str):
        sanitized_due, due_redactions = _inspect_and_sanitize_container(
            due_val,
            state,
            in_tool_context=True,
            depth=depth,
            trusted_tool_source=None,
        )
        total_redactions += due_redactions
    else:
        sanitized_due = due_val

    rebuilt: Dict[str, Any] = {}
    for key in payload:
        if key == "due_date":
            rebuilt["due_date"] = sanitized_due
        elif key in sanitized_remainder:
            rebuilt[key] = sanitized_remainder[key]
    for rk, rv in sanitized_remainder.items():
        if rk not in rebuilt:
            rebuilt[rk] = rv
    return rebuilt, total_redactions


def _sanitize_message_with_state(
    msg: AIMessage,
    state: _PrivacyScanState,
    *,
    trusted_tool_source: Optional[ContextSource] = None,
    verified_write_call_ids: Optional[Set[str]] = None,
) -> AIMessage:
    effective_trusted_source = (
        trusted_tool_source if msg.role == "tool" else None
    )
    allowed_raw_keys = _trusted_allowed_raw_keys(effective_trusted_source)
    sanitized_content: Optional[str] = None
    if msg.content is not None:
        parsed_tool_json, overwritten_pairs, parsed_json_ok = (
            _parse_tool_json_for_inspection(msg.content)
            if msg.role == "tool"
            else (None, [], False)
        )
        if parsed_json_ok:
            proposal_key = next(
                (
                    candidate_key
                    for candidate_key in ("proposed_task", "proposed_completion", "task_composer")
                    if isinstance(parsed_tool_json, dict)
                    and isinstance(parsed_tool_json.get(candidate_key), dict)
                ),
                None,
            )
            if (
                effective_trusted_source == ContextSource.TASKS_WRITE
                and isinstance(parsed_tool_json, dict)
                and proposal_key is not None
            ):
                shadowed_proposal_keys = any(
                    dup_k in {proposal_key, "due_date"}
                    for dup_k, _ in overwritten_pairs
                )
                top_remainder = {
                    k: v for k, v in parsed_tool_json.items() if k != proposal_key
                }
                state.record_raw_metadata_categories(
                    top_remainder,
                    allowed_domain_keys=frozenset(),
                )
                sanitized_top, top_redactions = _inspect_and_sanitize_container(
                    top_remainder,
                    state,
                    in_tool_context=True,
                    depth=1,
                    trusted_tool_source=None,
                    allow_trusted_client_id=True,
                )
                sanitized_proposal, prop_redactions = _inspect_task_proposal_dict_with_schema_due_date(
                    parsed_tool_json[proposal_key],
                    state,
                    depth=1,
                    allow_schema_due_date=not shadowed_proposal_keys,
                    allow_trusted_client_id=True,
                )
                sanitized_obj: Dict[str, Any] = {}
                for key in parsed_tool_json:
                    if key == proposal_key:
                        sanitized_obj[proposal_key] = sanitized_proposal
                    elif key in sanitized_top:
                        sanitized_obj[key] = sanitized_top[key]
                for rk, rv in sanitized_top.items():
                    if rk not in sanitized_obj:
                        sanitized_obj[rk] = rv
                obj_redactions = top_redactions + prop_redactions
                container_scan_source: Optional[ContextSource] = None
                dup_allowed_raw_keys: frozenset[str] = frozenset()
            else:
                state.record_raw_metadata_categories(
                    parsed_tool_json,
                    allowed_domain_keys=allowed_raw_keys,
                )
                sanitized_obj, obj_redactions = _inspect_and_sanitize_container(
                    parsed_tool_json,
                    state,
                    in_tool_context=True,
                    depth=1,
                    trusted_tool_source=effective_trusted_source,
                )
                container_scan_source = effective_trusted_source
                dup_allowed_raw_keys = allowed_raw_keys

            for dup_k, dup_v in overwritten_pairs:
                if not (isinstance(dup_k, str) and dup_k in dup_allowed_raw_keys):
                    state.record_raw_metadata_key(dup_k)
                state.record_raw_metadata_categories(
                    dup_v,
                    allowed_domain_keys=dup_allowed_raw_keys,
                )
            extra_redactions = 0
            for dup_k, dup_v in overwritten_pairs:
                _, k_red = _inspect_dict_key(
                    dup_k,
                    state,
                    trusted_tool_source=container_scan_source,
                )
                _, v_red = _inspect_and_sanitize_container(
                    dup_v,
                    state,
                    in_tool_context=True,
                    depth=1,
                    trusted_tool_source=container_scan_source,
                )
                extra_redactions += k_red + v_red
            if obj_redactions > 0 or extra_redactions > 0:
                safe_obj = _sanitize_non_finite_floats(sanitized_obj)
                sanitized_content = json.dumps(
                    safe_obj,
                    separators=(",", ":"),
                    sort_keys=True,
                    allow_nan=False,
                )
            else:
                sanitized_content = msg.content
        else:
            msg_assessment = assess_free_text(
                msg.content,
                trusted_domain_source=effective_trusted_source,
            )
            state.record_assessment(msg_assessment)
            if msg.role == "tool":
                _scan_unstructured_tool_text_for_metadata(
                    msg.content,
                    state,
                    trusted_tool_source=effective_trusted_source,
                )
            sanitized_content = msg_assessment.sanitized_text

    sanitized_tool_calls: List[AIToolCall] = []
    verified_write_ids = verified_write_call_ids or set()
    for tc in msg.tool_calls:
        is_verified_task_proposal_call = (
            msg.role == "assistant"
            and tc.name in ("propose_create_task", "prepare_task_composer")
            and tc.id in verified_write_ids
        )
        if is_verified_task_proposal_call and isinstance(tc.arguments, dict):
            sanitized_args, _ = _inspect_task_proposal_dict_with_schema_due_date(
                tc.arguments,
                state,
                depth=1,
                allow_schema_due_date=True,
            )
        else:
            state.record_raw_metadata_categories(
                tc.arguments,
                allowed_domain_keys=frozenset(),
            )
            sanitized_args, _ = _inspect_and_sanitize_container(
                tc.arguments,
                state,
                in_tool_context=True,
                depth=1,
                trusted_tool_source=None,
            )
        sanitized_tool_calls.append(
            AIToolCall(
                id=tc.id,
                name=tc.name,
                arguments=sanitized_args,
            )
        )

    return AIMessage(
        role=msg.role,
        content=sanitized_content,
        name=msg.name,
        tool_calls=sanitized_tool_calls,
        tool_call_id=msg.tool_call_id,
    )


class PrivacyEngine:
    """
    Server-side Privacy & Context Management Layer.
    - Classifies context strictly from backend sources and multi-signal content checks.
    - Ignores/rejects any client attempts to declare or downgrade privacy levels.
    - Fails safely when message classification is uncertain.
    - Enforces ephemeral mode, Level 2 user permission, and Level 3 verified ZDR gates.
    - Enforces uniform minimization across finance categories and private notes.
    """

    def analyze_inputs(
        self,
        *,
        requested_scopes: Iterable[str] = (),
        context_items: Sequence[ContextItem] = (),
        messages: Sequence[AIMessage] = (),
        expected_user_id: Optional[int] = None,
    ) -> Tuple[
        PrivacyLevel,
        ClassificationCertainty,
        List[str],
        List[ContextSource],
        int,
        List[AIMessage],
        List[str],
    ]:
        state = _PrivacyScanState()
        sources: List[ContextSource] = [ContextSource.USER_MESSAGE]
        sanitized_messages: List[AIMessage] = []
        sanitized_context_notes: List[str] = []

        # 1. Classify requested API context scopes deterministically on backend
        for scope in requested_scopes:
            normalized = str(scope).strip().lower()
            mapped_source = API_SCOPE_TO_SOURCE.get(normalized)
            if mapped_source is None:
                raise PrivacyPolicyBlockedError(
                    f"Unsupported or unverified context scope '{scope}' cannot be authorized."
                )
            if mapped_source not in sources:
                sources.append(mapped_source)
            scope_level = SOURCE_SENSITIVITY_MAP[mapped_source]
            if scope_level > state.effective_level:
                state.effective_level = scope_level
                state.signals.append(f"declared_scope:{normalized}")

        # 2. Classify server-retrieved domain context items strictly by actual origin
        for item in context_items:
            if item.source not in sources:
                sources.append(item.source)

            item_level = SOURCE_SENSITIVITY_MAP.get(item.source, PrivacyLevel.SENSITIVE)
            if item_level > state.effective_level:
                state.effective_level = item_level

            item_assessment = assess_free_text(item.summary_text)
            _validate_minimized_sensitive_item(item, item_assessment)
            state.record_assessment(item_assessment)

            if item_assessment.sanitized_text:
                sanitized_context_notes.append(item_assessment.sanitized_text)

        # 3. Inspect and redact outbound messages (validating internal provenance when present)
        pending_calls_by_id: Dict[str, AIToolCall] = {}
        msg_list = list(messages)
        for idx, msg in enumerate(msg_list):
            trusted_tool_source: Optional[ContextSource] = None
            verified_write_call_ids: Set[str] = set()
            if msg.role == "assistant" and msg.tool_calls:
                verify_tool_message_provenance(
                    msg,
                    expected_user_id=expected_user_id,
                )
                pending_calls_by_id = {tc.id: tc for tc in msg.tool_calls}
                for next_msg in msg_list[idx + 1 :]:
                    if next_msg.role != "tool":
                        break
                    call_id = next_msg.tool_call_id
                    matched_call = pending_calls_by_id.get(call_id) if call_id else None
                    if (
                        matched_call is not None
                        and matched_call.name
                        in (
                            "prepare_task_composer",
                            "propose_create_task",
                            "propose_complete_task",
                            "propose_create_calendar_event",
                            "propose_update_calendar_event",
                            "propose_delete_calendar_event",
                        )
                    ):
                        prov_follow = verify_tool_message_provenance(
                            next_msg,
                            expected_user_id=expected_user_id,
                            pending_calls=pending_calls_by_id,
                        )
                        if (
                            prov_follow is not None
                            and prov_follow.source
                            in (ContextSource.TASKS_WRITE, ContextSource.CALENDAR_WRITE)
                            and call_id is not None
                        ):
                            verified_write_call_ids.add(call_id)
            elif msg.role == "tool":
                prov = verify_tool_message_provenance(
                    msg,
                    expected_user_id=expected_user_id,
                    pending_calls=pending_calls_by_id,
                )
                if prov is not None:
                    trusted_tool_source = prov.source
                    if trusted_tool_source not in sources:
                        sources.append(trusted_tool_source)
                    prov_level = SOURCE_SENSITIVITY_MAP.get(
                        trusted_tool_source, PrivacyLevel.SENSITIVE
                    )
                    if prov_level > state.effective_level:
                        state.effective_level = prov_level
            else:
                pending_calls_by_id = {}
                verify_tool_message_provenance(
                    msg,
                    expected_user_id=expected_user_id,
                )

            sanitized_messages.append(
                _sanitize_message_with_state(
                    msg,
                    state,
                    trusted_tool_source=trusted_tool_source,
                    verified_write_call_ids=verified_write_call_ids,
                )
            )

        return (
            state.effective_level,
            state.certainty,
            state.signals,
            sources,
            state.total_redactions,
            sanitized_messages,
            sanitized_context_notes,
        )

    def classify_sources(
        self,
        *,
        requested_scopes: Iterable[str] = (),
        context_items: Sequence[ContextItem] = (),
        messages: Sequence[AIMessage] = (),
        expected_user_id: Optional[int] = None,
    ) -> Tuple[PrivacyLevel, List[ContextSource], int, List[AIMessage], List[str]]:
        (
            effective_level,
            _certainty,
            _signals,
            sources,
            total_redactions,
            sanitized_messages,
            sanitized_context_notes,
        ) = self.analyze_inputs(
            requested_scopes=requested_scopes,
            context_items=context_items,
            messages=messages,
            expected_user_id=expected_user_id,
        )
        return (
            effective_level,
            sources,
            total_redactions,
            sanitized_messages,
            sanitized_context_notes,
        )

    def _enforce_source_and_signal_permissions(
        self,
        *,
        provider_id: str,
        permissions: UserPrivacyPermissions,
        effective_level: PrivacyLevel,
        certainty: ClassificationCertainty,
        signals: Sequence[str],
        sources: Sequence[ContextSource],
        has_context_items: bool,
    ) -> PrivacyLevel:
        """
        Enforce strict per-category least-privilege permissions without domain conflation.
        """
        if permissions.ephemeral_mode:
            if has_context_items or any(
                s not in (ContextSource.USER_MESSAGE, ContextSource.GENERAL) for s in sources
            ):
                raise PrivacyPolicyBlockedError(
                    "Ephemeral mode prohibits attaching personal or financial LifeOS context.",
                    provider=provider_id,
                )
            if effective_level > PrivacyLevel.GENERAL or certainty == ClassificationCertainty.UNCERTAIN:
                raise PrivacyPolicyBlockedError(
                    "Ephemeral mode permits only confirmed general prompts and blocks potentially sensitive or personal text.",
                    provider=provider_id,
                )

        if not permissions.allow_general_context and (
            ContextSource.GENERAL in sources or effective_level == PrivacyLevel.GENERAL
        ):
            raise PrivacyPolicyBlockedError(
                "General AI chat context is disabled for this session.",
                provider=provider_id,
            )

        for src in sources:
            if src == ContextSource.USER_MESSAGE:
                continue
            perm_field = SOURCE_PERMISSION_MAP.get(src)
            if perm_field is None or not getattr(permissions, perm_field, False):
                if src == ContextSource.PRIVATE_NOTES:
                    raise PrivacyPolicyBlockedError(
                        "Private notes context is blocked by default and requires explicit private-notes consent and minimization.",
                        provider=provider_id,
                    )
                if src in FINANCE_CONTEXT_SOURCES:
                    raise PrivacyPolicyBlockedError(
                        "Level 3 sensitive financial context or credentials are blocked by default and require explicit user consent and verified ZDR eligibility.",
                        provider=provider_id,
                    )
                raise PrivacyPolicyBlockedError(
                    f"Context source '{src.value}' requires explicit server-verified permission ('{perm_field}').",
                    provider=provider_id,
                )

        signal_set = set(signals)

        if signal_set & _TASKS_FREE_TEXT_SIGNALS and not permissions.allow_tasks_context:
            raise PrivacyPolicyBlockedError(
                "Tasks references require explicit tasks context permission.",
                provider=provider_id,
            )
        if signal_set & _CALENDAR_FREE_TEXT_SIGNALS and not permissions.allow_calendar_context:
            raise PrivacyPolicyBlockedError(
                "Calendar references require explicit calendar context permission.",
                provider=provider_id,
            )

        has_personal_free_text = bool(signal_set & _PERSONAL_FREE_TEXT_SIGNALS)
        has_financial_signals = any(
            s != ContextSource.PRIVATE_NOTES and s in FINANCE_CONTEXT_SOURCES for s in sources
        ) or bool(signal_set & _SENSITIVE_FINANCIAL_SIGNALS)
        has_private_notes_signals = (
            ContextSource.PRIVATE_NOTES in sources
            or bool(signal_set & _PRIVATE_NOTES_SIGNALS)
        )

        if certainty == ClassificationCertainty.UNCERTAIN:
            if effective_level < PrivacyLevel.PERSONAL:
                effective_level = PrivacyLevel.PERSONAL
            if effective_level >= PrivacyLevel.SENSITIVE and not (
                permissions.allow_finance_context
                or (
                    has_private_notes_signals
                    and not has_financial_signals
                    and permissions.allow_private_notes
                )
            ):
                raise PrivacyPolicyBlockedError(
                    "Message classification was uncertain regarding sensitive or financial data and was blocked fail-safely.",
                    provider=provider_id,
                )
            if (
                has_personal_free_text or effective_level == PrivacyLevel.PERSONAL
            ) and not permissions.allow_personal_context:
                raise PrivacyPolicyBlockedError(
                    "Message classification was uncertain regarding personal data and was blocked fail-safely.",
                    provider=provider_id,
                )

        if has_personal_free_text and not permissions.allow_personal_context:
            raise PrivacyPolicyBlockedError(
                "Personal context or detected personal information requires explicit server-verified user permission.",
                provider=provider_id,
            )

        if has_financial_signals and not permissions.allow_finance_context:
            raise PrivacyPolicyBlockedError(
                "Level 3 sensitive financial context or credentials are blocked by default and require explicit user consent and verified ZDR eligibility.",
                provider=provider_id,
            )

        if has_private_notes_signals and not permissions.allow_private_notes:
            raise PrivacyPolicyBlockedError(
                "Private notes context is blocked by default and requires explicit private-notes consent and minimization.",
                provider=provider_id,
            )

        if effective_level >= PrivacyLevel.PERSONAL:
            has_domain_level2_authorization = any(
                s not in (ContextSource.GENERAL, ContextSource.USER_MESSAGE)
                and SOURCE_SENSITIVITY_MAP.get(s) == PrivacyLevel.PERSONAL
                and getattr(permissions, SOURCE_PERMISSION_MAP[s], False)
                for s in sources
            ) or bool(
                (signal_set & _TASKS_FREE_TEXT_SIGNALS and permissions.allow_tasks_context)
                or (signal_set & _CALENDAR_FREE_TEXT_SIGNALS and permissions.allow_calendar_context)
            )
            if (
                effective_level == PrivacyLevel.PERSONAL
                and not has_domain_level2_authorization
                and not permissions.allow_personal_context
            ):
                raise PrivacyPolicyBlockedError(
                    "Personal context or detected personal information requires explicit server-verified user permission.",
                    provider=provider_id,
                )

        if effective_level >= PrivacyLevel.SENSITIVE and not (
            permissions.allow_finance_context or permissions.allow_private_notes
        ):
            raise PrivacyPolicyBlockedError(
                "Level 3 sensitive context is blocked by default.",
                provider=provider_id,
            )

        return effective_level

    def evaluate_request(
        self,
        *,
        provider: BaseLLMProvider,
        app_settings: Settings,
        permissions: UserPrivacyPermissions,
        messages: Sequence[AIMessage],
        requested_scopes: Iterable[str] = (),
        context_items: Sequence[ContextItem] = (),
        baseline_provider: Optional[BaseLLMProvider] = None,
        user_id: Optional[int] = None,
    ) -> PrivacyEvaluationResult:
        """
        Classify context, fail safely on uncertain free-text classification,
        enforce ephemeral mode, enforce granular category permissions, prevent
        privacy-weakening provider switches, and verify provider eligibility.
        """
        (
            effective_level,
            certainty,
            signals,
            sources,
            redactions,
            sanitized_messages,
            sanitized_notes,
        ) = self.analyze_inputs(
            requested_scopes=requested_scopes,
            context_items=context_items,
            messages=messages,
            expected_user_id=user_id,
        )

        effective_level = self._enforce_source_and_signal_permissions(
            provider_id=provider.provider_id,
            permissions=permissions,
            effective_level=effective_level,
            certainty=certainty,
            signals=signals,
            sources=sources,
            has_context_items=bool(context_items),
        )

        # Prevent switching away from default provider to a less privacy-protective provider
        if baseline_provider is not None and baseline_provider.provider_id != provider.provider_id:
            baseline_profile = baseline_provider.build_privacy_profile(app_settings)
            selected_profile = provider.build_privacy_profile(app_settings)
            if (
                baseline_profile.trains_on_data_under_current_tier is False
                and selected_profile.trains_on_data_under_current_tier is not False
            ):
                raise PrivacyPolicyBlockedError(
                    f"Switching from '{baseline_provider.provider_id}' to '{provider.provider_id}' is blocked because it weakens data-training privacy protections.",
                    provider=provider.provider_id,
                )
            if selected_profile.max_allowed_privacy_level < baseline_profile.max_allowed_privacy_level:
                raise PrivacyPolicyBlockedError(
                    f"Switching from '{baseline_provider.provider_id}' to '{provider.provider_id}' is blocked because '{provider.provider_id}' has a stricter privacy ceiling.",
                    provider=provider.provider_id,
                )
            if baseline_profile.provider_account_zdr_verified and not selected_profile.provider_account_zdr_verified:
                raise PrivacyPolicyBlockedError(
                    f"Switching from verified ZDR provider '{baseline_provider.provider_id}' to unverified '{provider.provider_id}' is blocked.",
                    provider=provider.provider_id,
                )
            if (
                baseline_profile.trains_on_data_under_current_tier is False
                and baseline_profile.configured_zdr_flag
                and not selected_profile.configured_zdr_flag
            ):
                raise PrivacyPolicyBlockedError(
                    f"Switching from '{baseline_provider.provider_id}' to '{provider.provider_id}' is blocked because it drops configured ZDR constraints.",
                    provider=provider.provider_id,
                )

        # Provider eligibility check (no silent downgrade across tiers or providers)
        profile = provider.validate_privacy(
            effective_level,
            app_settings,
            ephemeral_mode=permissions.ephemeral_mode,
        )

        persist_conversation = not permissions.ephemeral_mode
        summary = (
            f"level={int(effective_level)} ({effective_level.name}), "
            f"certainty={certainty.value}, "
            f"ephemeral={permissions.ephemeral_mode}, "
            f"provider={provider.provider_id}, "
            f"zdr_state={profile.zdr_verification_state.value}, "
            f"redactions={redactions}"
        )

        return PrivacyEvaluationResult(
            effective_privacy_level=effective_level,
            classification_certainty=certainty,
            detection_signals=signals,
            ephemeral_mode=permissions.ephemeral_mode,
            persist_conversation=persist_conversation,
            sources_evaluated=sources,
            redactions_applied=redactions,
            sanitized_messages=sanitized_messages,
            sanitized_context_notes=sanitized_notes,
            policy_summary=summary,
        )
