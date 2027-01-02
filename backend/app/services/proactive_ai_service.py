"""Evidence-based proactive intelligence service for LifeOS Copilot.

Computes real, database-backed observations, recommendations, and action suggestions
strictly scoped to `user_id` and gated by persisted AI privacy permissions
(especially `allow_finance_context`, which defaults to False).
"""

from datetime import datetime, timedelta, timezone
from typing import List, Optional

from sqlalchemy.orm import Session

from app.models.calendar_event import CalendarEvent
from app.models.finance import FinanceBill, FinanceTransaction
from app.models.task import Task
from app.schemas.ai import ProactiveInsightItem, ProactiveInsightsResponse
from app.schemas.ai_calendar import parse_calendar_event_clock_minutes
from app.services.ai_permission_service import resolve_effective_privacy_permissions
from app.services.time_utils import get_local_now
from app.services.user_preference_service import get_effective_user_timezone


def compute_proactive_insights(
    db: Session,
    user_id: int,
    *,
    reference_utc: Optional[datetime] = None,
) -> ProactiveInsightsResponse:
    """Inspect owned LifeOS records and return concise, evidence-based proactive insights."""
    effective_tz = get_effective_user_timezone(db, user_id)
    local_now = get_local_now(effective_tz, reference_utc=reference_utc)
    local_naive_now = local_now.replace(tzinfo=None)
    today_iso = local_now.date().isoformat()
    tomorrow_iso = (local_now.date() + timedelta(days=1)).isoformat()

    perms = resolve_effective_privacy_permissions(db, user_id)
    insights: List[ProactiveInsightItem] = []

    if perms.allow_tasks_context:
        pending_tasks = (
            db.query(Task)
            .filter(Task.user_id == user_id, Task.is_completed.is_(False))
            .order_by(Task.due_date.asc().nullslast())
            .limit(80)
            .all()
        )
        overdue = [
            t
            for t in pending_tasks
            if t.due_date is not None and t.due_date.replace(tzinfo=None) < local_naive_now
        ]
        if overdue:
            sample_title = overdue[0].title
            insights.append(
                ProactiveInsightItem(
                    id="overdue-tasks",
                    kind="action_suggestion",
                    category="tasks",
                    title=f"{len(overdue)} overdue task{'s' if len(overdue) != 1 else ''}",
                    summary=f"Starting with \"{sample_title}\". I can reschedule or help prioritize them.",
                    suggested_prompt="Review my overdue tasks and propose a realistic schedule for them.",
                    evidence_count=len(overdue),
                    severity="urgent" if len(overdue) >= 3 else "attention",
                )
            )

        incomplete_routines = [t for t in pending_tasks if getattr(t, "is_routine", False)]
        if incomplete_routines:
            insights.append(
                ProactiveInsightItem(
                    id="incomplete-routines",
                    kind="observation",
                    category="routines",
                    title=f"{len(incomplete_routines)} routine{'s' if len(incomplete_routines) != 1 else ''} remaining",
                    summary=f"\"{incomplete_routines[0].title}\" is still open today.",
                    suggested_prompt="Show my remaining routines for today.",
                    evidence_count=len(incomplete_routines),
                    severity="info",
                )
            )

    if perms.allow_calendar_context:
        upcoming_events = (
            db.query(CalendarEvent)
            .filter(
                CalendarEvent.user_id == user_id,
                CalendarEvent.date >= today_iso,
                CalendarEvent.date <= tomorrow_iso,
            )
            .order_by(CalendarEvent.date.asc(), CalendarEvent.start_time.asc())
            .limit(40)
            .all()
        )
        # Detect same-day overlaps
        conflicts: List[tuple[CalendarEvent, CalendarEvent]] = []
        by_date: dict[str, List[CalendarEvent]] = {}
        for ev in upcoming_events:
            by_date.setdefault(ev.date, []).append(ev)
        for day_events in by_date.values():
            parsed_spans: List[tuple[int, int, CalendarEvent]] = []
            for ev in day_events:
                try:
                    start_m = parse_calendar_event_clock_minutes(ev.start_time)
                    end_m = parse_calendar_event_clock_minutes(ev.end_time)
                    if end_m > start_m:
                        parsed_spans.append((start_m, end_m, ev))
                except Exception:
                    continue
            parsed_spans.sort(key=lambda item: item[0])
            for idx in range(len(parsed_spans) - 1):
                _, end_a, ev_a = parsed_spans[idx]
                start_b, _, ev_b = parsed_spans[idx + 1]
                if start_b < end_a:
                    conflicts.append((ev_a, ev_b))

        if conflicts:
            ev_a, ev_b = conflicts[0]
            insights.append(
                ProactiveInsightItem(
                    id="calendar-conflicts",
                    kind="recommendation",
                    category="calendar",
                    title=f"{len(conflicts)} scheduling conflict{'s' if len(conflicts) != 1 else ''}",
                    summary=f"\"{ev_a.title}\" overlaps with \"{ev_b.title}\" on {ev_a.date}.",
                    suggested_prompt=f"Resolve the calendar conflict between {ev_a.title} and {ev_b.title}.",
                    evidence_count=len(conflicts),
                    severity="attention",
                )
            )
        elif upcoming_events:
            next_ev = upcoming_events[0]
            insights.append(
                ProactiveInsightItem(
                    id="upcoming-schedule",
                    kind="observation",
                    category="calendar",
                    title=f"{len(upcoming_events)} event{'s' if len(upcoming_events) != 1 else ''} in the next 48h",
                    summary=f"Next up: \"{next_ev.title}\" at {next_ev.start_time} ({next_ev.date}).",
                    suggested_prompt="Summarize my schedule for today and tomorrow.",
                    evidence_count=len(upcoming_events),
                    severity="info",
                )
            )

    # Strictly gated by opt-in allow_finance_context (defaults to False)
    if perms.allow_finance_context:
        unpaid_bills = (
            db.query(FinanceBill)
            .filter(FinanceBill.user_id == user_id)
            .limit(20)
            .all()
        )
        due_soon = [b for b in unpaid_bills if not getattr(b, "is_paid", False)]
        if due_soon:
            total_due = round(sum(b.amount_cents for b in due_soon) / 100.0, 2)
            currency = due_soon[0].currency or "USD"
            insights.append(
                ProactiveInsightItem(
                    id="upcoming-bills",
                    kind="observation",
                    category="finance",
                    title=f"{len(due_soon)} unpaid bill{'s' if len(due_soon) != 1 else ''}",
                    summary=f"{currency} {total_due:,.2f} pending, including {due_soon[0].merchant}.",
                    suggested_prompt="Review my upcoming bills and monthly spending pace.",
                    evidence_count=len(due_soon),
                    severity="attention" if any(b.is_due_tomorrow for b in due_soon) else "info",
                )
            )
        else:
            txns = (
                db.query(FinanceTransaction)
                .filter(
                    FinanceTransaction.user_id == user_id,
                    FinanceTransaction.transaction_type == "debit",
                )
                .order_by(FinanceTransaction.created_at.desc())
                .limit(20)
                .all()
            )
            if txns:
                total_spent = round(sum(t.amount_cents for t in txns) / 100.0, 2)
                currency = txns[0].currency or "USD"
                insights.append(
                    ProactiveInsightItem(
                        id="spending-snapshot",
                        kind="observation",
                        category="finance",
                        title="Spending overview ready",
                        summary=f"Recent recorded outflow: {currency} {total_spent:,.2f} across {len(txns)} entries.",
                        suggested_prompt="Review my spending breakdown and top categories.",
                        evidence_count=len(txns),
                        severity="info",
                    )
                )

    return ProactiveInsightsResponse(
        generated_at=datetime.now(timezone.utc),
        timezone=effective_tz,
        insights=insights[:4],
    )
