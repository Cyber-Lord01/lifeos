"""Timezone-aware date and relative-range utilities backed by stdlib `zoneinfo`."""

from calendar import monthrange
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
import re
from typing import Final, Optional, Union
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.services.exceptions import DomainValidationError

DEFAULT_TIMEZONE: Final[str] = "UTC"
MAX_RELATIVE_DAY_SPAN: Final[int] = 366

_BLOCKED_SYSTEM_ZONES: Final[frozenset[str]] = frozenset(
    {"localtime", "posixrules", "factory"}
)

_ISO_DATE_RE: Final[re.Pattern[str]] = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_ISO_DATETIME_RE: Final[re.Pattern[str]] = re.compile(
    r"^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})?$"
)
_NEXT_N_DAYS_RE: Final[re.Pattern[str]] = re.compile(
    r"^(?:next|upcoming) (\d+) days?$"
)
_PAST_N_DAYS_RE: Final[re.Pattern[str]] = re.compile(
    r"^(?:last|past) (\d+) days?$"
)
_CLOCK_12H_RE: Final[re.Pattern[str]] = re.compile(
    r"^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])\.?m\.?$",
    re.IGNORECASE,
)
_CLOCK_24H_RE: Final[re.Pattern[str]] = re.compile(
    r"^(\d{1,2}):(\d{2})(?::(\d{2}))?$"
)

_WEEKDAY_MAP: Final[dict[str, int]] = {
    "monday": 0,
    "mon": 0,
    "tuesday": 1,
    "tue": 1,
    "wednesday": 2,
    "wed": 2,
    "thursday": 3,
    "thu": 3,
    "friday": 4,
    "fri": 4,
    "saturday": 5,
    "sat": 5,
    "sunday": 6,
    "sun": 6,
}


@dataclass(frozen=True, slots=True)
class DueDateBound:
    """Normalized naive local wall-clock boundary compatible with `Task.due_date`."""

    dt: datetime
    exclusive: bool
    inclusive_max: datetime


@dataclass(frozen=True, slots=True)
class DateRangeResolution:
    """Resolved calendar and explicit naive task boundaries for a relative or ISO date query."""

    expression: str
    timezone: str
    local_today: str
    start_date: str
    end_date: str
    due_from_bound: DueDateBound
    due_to_bound: DueDateBound


def normalize_timezone_name(tz_name: Optional[str]) -> str:
    """Validate an IANA timezone name or fall back explicitly to `"UTC"`.

    OS implicit local timezones (such as `"localtime"` or `"posixrules"`) are
    rejected so server host timezone settings never leak into user queries.
    """
    if tz_name is None:
        return DEFAULT_TIMEZONE
    if not isinstance(tz_name, str):
        raise DomainValidationError("timezone must be a string", field="timezone")

    cleaned = tz_name.strip()
    if not cleaned:
        return DEFAULT_TIMEZONE
    if cleaned.upper() == "UTC":
        return DEFAULT_TIMEZONE

    if (
        cleaned.lower() in _BLOCKED_SYSTEM_ZONES
        or cleaned.startswith("/")
        or ".." in cleaned
        or "\\" in cleaned
        or any(ch.isspace() for ch in cleaned)
    ):
        raise DomainValidationError(
            f"Unsupported or invalid IANA timezone '{cleaned}'",
            field="timezone",
        )

    try:
        ZoneInfo(cleaned)
    except (ZoneInfoNotFoundError, KeyError, ValueError) as exc:
        raise DomainValidationError(
            f"Unsupported or invalid IANA timezone '{cleaned}'",
            field="timezone",
        ) from exc
    return cleaned


def is_valid_timezone(tz_name: str) -> bool:
    """Return True when `tz_name` is a non-empty supported IANA timezone name."""
    if not isinstance(tz_name, str) or not tz_name.strip():
        return False
    try:
        normalize_timezone_name(tz_name)
        return True
    except DomainValidationError:
        return False


def resolve_timezone(tz_name: Optional[str] = None) -> ZoneInfo:
    """Resolve `tz_name` to a `ZoneInfo`, falling back explicitly to `"UTC"`."""
    return ZoneInfo(normalize_timezone_name(tz_name))


def _normalize_utc(reference_utc: Optional[datetime]) -> datetime:
    if reference_utc is None:
        return datetime.now(timezone.utc)
    if not isinstance(reference_utc, datetime):
        raise DomainValidationError(
            "reference_utc must be a datetime instance",
            field="reference_utc",
        )
    if reference_utc.tzinfo is None or reference_utc.utcoffset() is None:
        return reference_utc.replace(tzinfo=timezone.utc)
    return reference_utc.astimezone(timezone.utc)


def get_local_now(
    tz_name: Optional[str] = None,
    *,
    reference_utc: Optional[datetime] = None,
) -> datetime:
    """Return the current (or reference) timezone-aware `datetime` in `tz_name`."""
    tz = resolve_timezone(tz_name)
    return _normalize_utc(reference_utc).astimezone(tz)


def get_local_today(
    tz_name: Optional[str] = None,
    *,
    reference_utc: Optional[datetime] = None,
) -> date:
    """Return the local calendar `date` in `tz_name` (`UTC` when unset)."""
    return get_local_now(tz_name, reference_utc=reference_utc).date()


def parse_iso_date(value: str, *, field: str = "date") -> date:
    """Strictly parse a `YYYY-MM-DD` date string or raise `DomainValidationError`."""
    if not isinstance(value, str):
        raise DomainValidationError(f"{field} must be a YYYY-MM-DD string", field=field)
    cleaned = value.strip()
    if not _ISO_DATE_RE.match(cleaned):
        raise DomainValidationError(
            f"{field} must use strict YYYY-MM-DD format",
            field=field,
        )
    try:
        return date.fromisoformat(cleaned)
    except ValueError as exc:
        raise DomainValidationError(
            f"{field} is not a valid calendar date: '{cleaned}'",
            field=field,
        ) from exc


def to_local_naive_datetime(
    dt: datetime,
    tz_name: Optional[str] = None,
) -> datetime:
    """Convert an aware `datetime` to naive local wall clock; keep naive datetimes as-is.

    Preserves LifeOS's existing naive `Task.due_date` storage convention while
    ensuring timezone-aware timestamps convert into the user's explicit IANA
    timezone (defaulting to `"UTC"`).
    """
    tz = resolve_timezone(tz_name)
    if not isinstance(dt, datetime):
        raise DomainValidationError("Expected a datetime value", field="due_date")
    if dt.tzinfo is None or dt.utcoffset() is None:
        return dt
    return dt.astimezone(tz).replace(tzinfo=None)


def parse_task_due_bound(
    value: Union[str, date, datetime, DueDateBound],
    *,
    is_upper_bound: bool,
    tz_name: Optional[str] = None,
    field: str,
) -> DueDateBound:
    """Normalize a task due-date lower or upper filter into naive wall-clock bounds.

    Date-only (`date` or `YYYY-MM-DD`) lower bounds resolve to `00:00:00`
    inclusive; date-only upper bounds resolve to an exclusive midnight ceiling on
    the following day so all times on the target date are included. Explicit
    `DueDateBound` inputs preserve their `exclusive` flag unchanged.
    """
    tz = resolve_timezone(tz_name)

    if isinstance(value, DueDateBound):
        return value

    if isinstance(value, datetime):
        local_naive = to_local_naive_datetime(value, tz_name)
        return DueDateBound(dt=local_naive, exclusive=False, inclusive_max=local_naive)

    if isinstance(value, date):
        if is_upper_bound:
            next_day = datetime.combine(value + timedelta(days=1), time.min)
            return DueDateBound(
                dt=next_day,
                exclusive=True,
                inclusive_max=datetime.combine(value, time.max),
            )
        start_day = datetime.combine(value, time.min)
        return DueDateBound(dt=start_day, exclusive=False, inclusive_max=start_day)

    if isinstance(value, str):
        cleaned = value.strip()
        if _ISO_DATE_RE.match(cleaned):
            parsed_date = parse_iso_date(cleaned, field=field)
            return parse_task_due_bound(
                parsed_date,
                is_upper_bound=is_upper_bound,
                tz_name=tz.key,
                field=field,
            )
        if _ISO_DATETIME_RE.match(cleaned):
            try:
                parsed_dt = datetime.fromisoformat(cleaned)
            except ValueError as exc:
                raise DomainValidationError(
                    f"{field} is not a valid ISO datetime: '{cleaned}'",
                    field=field,
                ) from exc
            local_naive = to_local_naive_datetime(parsed_dt, tz.key)
            return DueDateBound(dt=local_naive, exclusive=False, inclusive_max=local_naive)

    raise DomainValidationError(
        f"{field} must be a YYYY-MM-DD date or ISO-8601 datetime",
        field=field,
    )


def date_range_to_task_bounds(
    start_date_str: str,
    end_date_str: str,
) -> tuple[DueDateBound, DueDateBound]:
    """Convert inclusive `YYYY-MM-DD` start/end dates into explicit `[start, next_day)` bounds."""
    start_d = parse_iso_date(start_date_str, field="start_date")
    end_d = parse_iso_date(end_date_str, field="end_date")
    if start_d > end_d:
        raise DomainValidationError(
            "start_date cannot be after end_date",
            field="start_date",
        )
    start_dt = datetime.combine(start_d, time.min)
    next_day_dt = datetime.combine(end_d + timedelta(days=1), time.min)
    return (
        DueDateBound(dt=start_dt, exclusive=False, inclusive_max=start_dt),
        DueDateBound(
            dt=next_day_dt,
            exclusive=True,
            inclusive_max=datetime.combine(end_d, time.max),
        ),
    )


def resolve_date_expression(
    expression: str,
    *,
    tz_name: Optional[str] = None,
    reference_utc: Optional[datetime] = None,
) -> DateRangeResolution:
    """Resolve an ISO date or relative phrase (`today`, `this week`, `next Monday`, etc.)

    Relative calculations always evaluate against the current (or supplied) UTC
    instant converted into `tz_name` (defaulting explicitly to `"UTC"`).
    """
    if not isinstance(expression, str) or not expression.strip():
        raise DomainValidationError(
            "date_expression must be a non-empty string",
            field="date_expression",
        )

    canonical_tz = normalize_timezone_name(tz_name)
    local_today = get_local_today(canonical_tz, reference_utc=reference_utc)
    raw_trimmed = expression.strip()

    if _ISO_DATE_RE.match(raw_trimmed):
        exact = parse_iso_date(raw_trimmed, field="date_expression")
        start_d, end_d = exact, exact
    else:
        normalized = re.sub(r"[\s_-]+", " ", raw_trimmed.lower()).strip()
        start_d, end_d = _resolve_normalized_relative_tokens(normalized, local_today)

    from_bound, to_bound = date_range_to_task_bounds(
        start_d.isoformat(),
        end_d.isoformat(),
    )
    return DateRangeResolution(
        expression=raw_trimmed,
        timezone=canonical_tz,
        local_today=local_today.isoformat(),
        start_date=start_d.isoformat(),
        end_date=end_d.isoformat(),
        due_from_bound=from_bound,
        due_to_bound=to_bound,
    )


def _resolve_normalized_relative_tokens(
    normalized: str,
    local_today: date,
) -> tuple[date, date]:
    if normalized == "today":
        return local_today, local_today
    if normalized == "tomorrow":
        target = local_today + timedelta(days=1)
        return target, target
    if normalized == "yesterday":
        target = local_today - timedelta(days=1)
        return target, target

    week_start = local_today - timedelta(days=local_today.weekday())
    if normalized == "this week":
        return week_start, week_start + timedelta(days=6)
    if normalized == "next week":
        next_start = week_start + timedelta(days=7)
        return next_start, next_start + timedelta(days=6)
    if normalized == "last week":
        prev_start = week_start - timedelta(days=7)
        return prev_start, prev_start + timedelta(days=6)
    if normalized == "this month":
        _, last_dom = monthrange(local_today.year, local_today.month)
        return local_today.replace(day=1), local_today.replace(day=last_dom)

    next_n_match = _NEXT_N_DAYS_RE.match(normalized)
    if next_n_match:
        days = int(next_n_match.group(1))
        if days < 1 or days > MAX_RELATIVE_DAY_SPAN:
            raise DomainValidationError(
                f"Relative day span must be between 1 and {MAX_RELATIVE_DAY_SPAN} days",
                field="date_expression",
            )
        return local_today, local_today + timedelta(days=days - 1)

    past_n_match = _PAST_N_DAYS_RE.match(normalized)
    if past_n_match:
        days = int(past_n_match.group(1))
        if days < 1 or days > MAX_RELATIVE_DAY_SPAN:
            raise DomainValidationError(
                f"Relative day span must be between 1 and {MAX_RELATIVE_DAY_SPAN} days",
                field="date_expression",
            )
        return local_today - timedelta(days=days - 1), local_today

    if normalized.startswith("next "):
        day_token = normalized[5:].strip()
        if day_token in _WEEKDAY_MAP:
            target_wd = _WEEKDAY_MAP[day_token]
            # "next <weekday>" always advances strictly 1..7 days to the future occurrence.
            delta = (target_wd - local_today.weekday()) % 7 or 7
            target = local_today + timedelta(days=delta)
            return target, target

    bare_day = normalized[5:].strip() if normalized.startswith("this ") else normalized
    if bare_day in _WEEKDAY_MAP:
        target_wd = _WEEKDAY_MAP[bare_day]
        delta = (target_wd - local_today.weekday()) % 7
        target = local_today + timedelta(days=delta)
        return target, target

    raise DomainValidationError(
        f"Unsupported date expression '{normalized}'",
        field="date_expression",
    )


def parse_clock_time_sort_key(time_str: Optional[str]) -> tuple[int, int, str]:
    """Convert display start times (e.g. `'9:00 AM'`, `'14:00'`) into chronological sort keys."""
    if not isinstance(time_str, str):
        return (1, 0, "")

    cleaned = time_str.strip()
    if not cleaned:
        return (1, 0, "")
    cleaned_lower = cleaned.lower()

    m12 = _CLOCK_12H_RE.match(cleaned)
    if m12:
        hour = int(m12.group(1))
        minute = int(m12.group(2))
        second = int(m12.group(3) or 0)
        meridiem = m12.group(4).lower()
        if 1 <= hour <= 12 and 0 <= minute <= 59 and 0 <= second <= 59:
            hour24 = 0 if hour == 12 else hour
            if meridiem == "p":
                hour24 += 12
            return (0, hour24 * 3600 + minute * 60 + second, "")

    m24 = _CLOCK_24H_RE.match(cleaned)
    if m24:
        hour = int(m24.group(1))
        minute = int(m24.group(2))
        second = int(m24.group(3) or 0)
        if 0 <= hour <= 23 and 0 <= minute <= 59 and 0 <= second <= 59:
            return (0, hour * 3600 + minute * 60 + second, "")

    return (1, 0, cleaned_lower)
