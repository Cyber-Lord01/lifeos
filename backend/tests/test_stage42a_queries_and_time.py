"""Stage 4.2A unit & regression tests for domain query extensions and timezone utilities."""

from datetime import date, datetime, timezone
from pathlib import Path
import sys
import unittest

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from main import app
from app.core.database import Base, get_db
from app.core.security import hash_password
from app.models.user import User
from app.schemas.calendar_event import CalendarEventCreate
from app.schemas.task import TaskCreate
from app.services import calendar_service, task_service
from app.services.exceptions import DomainValidationError
from app.services.query_utils import MAX_LIST_LIMIT
from app.services.time_utils import (
    get_local_now,
    get_local_today,
    is_valid_timezone,
    normalize_timezone_name,
    parse_clock_time_sort_key,
    resolve_date_expression,
    resolve_timezone,
    to_local_naive_datetime,
)


class TestStage42ATimezoneUtilities(unittest.TestCase):
    def test_timezone_validation_and_explicit_utc_fallback(self):
        self.assertEqual(normalize_timezone_name(None), "UTC")
        self.assertEqual(normalize_timezone_name(""), "UTC")
        self.assertEqual(normalize_timezone_name("   "), "UTC")
        self.assertEqual(normalize_timezone_name("utc"), "UTC")
        self.assertEqual(resolve_timezone(None).key, "UTC")

        for valid_tz in (
            "Africa/Lagos",
            "America/New_York",
            "Europe/London",
            "Asia/Tokyo",
            "Etc/UTC",
            "GMT",
        ):
            self.assertTrue(is_valid_timezone(valid_tz), f"Expected valid TZ: {valid_tz}")
            self.assertEqual(normalize_timezone_name(valid_tz), valid_tz)
            self.assertEqual(resolve_timezone(valid_tz).key, valid_tz)

        self.assertFalse(is_valid_timezone(""))
        for invalid_tz in (
            "localtime",
            "posixrules",
            "Factory",
            "factory",
            "Invalid/Timezone",
            "Mars/Olympus",
            "/etc/localtime",
            "../UTC",
        ):
            self.assertFalse(is_valid_timezone(invalid_tz), f"Should reject TZ: {invalid_tz}")
            with self.assertRaises(DomainValidationError):
                resolve_timezone(invalid_tz)

    def test_midnight_rollover_between_utc_and_africa_lagos(self):
        # 23:30 UTC on Friday 2026-11-13 is 00:30 WAT (Africa/Lagos, UTC+1) on Saturday 2026-11-14.
        ref_utc = datetime(2026, 11, 13, 23, 30, 0, tzinfo=timezone.utc)

        utc_now = get_local_now(None, reference_utc=ref_utc)
        lagos_now = get_local_now("Africa/Lagos", reference_utc=ref_utc)

        self.assertEqual(utc_now.date(), date(2026, 11, 13))
        self.assertEqual(lagos_now.date(), date(2026, 11, 14))
        self.assertEqual(get_local_today(None, reference_utc=ref_utc), date(2026, 11, 13))
        self.assertEqual(
            get_local_today("Africa/Lagos", reference_utc=ref_utc),
            date(2026, 11, 14),
        )

    def test_relative_date_expressions(self):
        # Reference: 2026-11-13 23:30Z -> UTC=2026-11-13 (Fri), Lagos=2026-11-14 (Sat)
        ref_utc = datetime(2026, 11, 13, 23, 30, 0, tzinfo=timezone.utc)

        lagos_today = resolve_date_expression("today", tz_name="Africa/Lagos", reference_utc=ref_utc)
        self.assertEqual((lagos_today.start_date, lagos_today.end_date), ("2026-11-14", "2026-11-14"))
        self.assertEqual(lagos_today.timezone, "Africa/Lagos")

        utc_today = resolve_date_expression("today", tz_name=None, reference_utc=ref_utc)
        self.assertEqual((utc_today.start_date, utc_today.end_date), ("2026-11-13", "2026-11-13"))
        self.assertEqual(utc_today.timezone, "UTC")

        tomorrow = resolve_date_expression("tomorrow", tz_name="Africa/Lagos", reference_utc=ref_utc)
        self.assertEqual((tomorrow.start_date, tomorrow.end_date), ("2026-11-15", "2026-11-15"))

        yesterday = resolve_date_expression("yesterday", tz_name="UTC", reference_utc=ref_utc)
        self.assertEqual((yesterday.start_date, yesterday.end_date), ("2026-11-12", "2026-11-12"))

        this_week = resolve_date_expression("this_week", tz_name="UTC", reference_utc=ref_utc)
        self.assertEqual((this_week.start_date, this_week.end_date), ("2026-11-09", "2026-11-15"))

        next_week = resolve_date_expression("next week", tz_name="UTC", reference_utc=ref_utc)
        self.assertEqual((next_week.start_date, next_week.end_date), ("2026-11-16", "2026-11-22"))

        last_week = resolve_date_expression("last week", tz_name="UTC", reference_utc=ref_utc)
        self.assertEqual((last_week.start_date, last_week.end_date), ("2026-11-02", "2026-11-08"))

        # From Friday 2026-11-13 in UTC, "next Monday" is 2026-11-16.
        next_mon_from_fri = resolve_date_expression("next Monday", tz_name="UTC", reference_utc=ref_utc)
        self.assertEqual(next_mon_from_fri.start_date, "2026-11-16")

        # When today IS Monday (2026-11-16), "next Monday" advances +7 days, "Monday" stays today.
        mon_ref = datetime(2026, 11, 16, 10, 0, 0, tzinfo=timezone.utc)
        self.assertEqual(
            resolve_date_expression("next Monday", tz_name="UTC", reference_utc=mon_ref).start_date,
            "2026-11-23",
        )
        self.assertEqual(
            resolve_date_expression("Monday", tz_name="UTC", reference_utc=mon_ref).start_date,
            "2026-11-16",
        )

        # Leap-year month bounds
        leap_ref = datetime(2024, 2, 10, 12, 0, 0, tzinfo=timezone.utc)
        this_month = resolve_date_expression("this month", tz_name="UTC", reference_utc=leap_ref)
        self.assertEqual((this_month.start_date, this_month.end_date), ("2024-02-01", "2024-02-29"))

        next_7 = resolve_date_expression("next 7 days", tz_name="UTC", reference_utc=ref_utc)
        self.assertEqual((next_7.start_date, next_7.end_date), ("2026-11-13", "2026-11-19"))

        exact = resolve_date_expression("2026-12-01", tz_name="Africa/Lagos", reference_utc=ref_utc)
        self.assertEqual((exact.start_date, exact.end_date), ("2026-12-01", "2026-12-01"))
        self.assertFalse(hasattr(exact, "task_due_to_exclusive"))
        self.assertEqual(exact.due_from_bound.dt, datetime(2026, 12, 1, 0, 0, 0))
        self.assertFalse(exact.due_from_bound.exclusive)
        self.assertEqual(exact.due_to_bound.dt, datetime(2026, 12, 2, 0, 0, 0))
        self.assertTrue(exact.due_to_bound.exclusive)

        # DST transitions (23h spring-forward & 25h fall-back) keep exact calendar dates
        ny_spring = datetime(2026, 3, 8, 5, 30, 0, tzinfo=timezone.utc)  # 00:30 EST
        self.assertEqual(
            resolve_date_expression("tomorrow", tz_name="America/New_York", reference_utc=ny_spring).start_date,
            "2026-03-09",
        )
        ny_fall_edt = datetime(2026, 11, 1, 5, 30, 0, tzinfo=timezone.utc)  # 01:30 EDT
        ny_fall_est = datetime(2026, 11, 1, 6, 30, 0, tzinfo=timezone.utc)  # 01:30 EST
        self.assertEqual(
            resolve_date_expression("tomorrow", tz_name="America/New_York", reference_utc=ny_fall_edt).start_date,
            "2026-11-02",
        )
        self.assertEqual(
            resolve_date_expression("tomorrow", tz_name="America/New_York", reference_utc=ny_fall_est).start_date,
            "2026-11-02",
        )

        for bad_expr in ("", "   ", "someday", "2026-02-30", "next 0 days", "next 500 days"):
            with self.assertRaises(DomainValidationError):
                resolve_date_expression(bad_expr, tz_name="UTC", reference_utc=ref_utc)

    def test_naive_task_due_date_conversion_preserves_naive_storage(self):
        naive = datetime(2026, 11, 15, 9, 30, 0)
        self.assertEqual(to_local_naive_datetime(naive, "Africa/Lagos"), naive)

        aware_utc = datetime(2026, 11, 14, 23, 30, 0, tzinfo=timezone.utc)
        self.assertEqual(
            to_local_naive_datetime(aware_utc, "Africa/Lagos"),
            datetime(2026, 11, 15, 0, 30, 0),
        )
        self.assertEqual(
            to_local_naive_datetime(aware_utc, None),
            datetime(2026, 11, 14, 23, 30, 0),
        )

    def test_clock_time_sort_keys(self):
        raw_times = [
            "2:00 PM",
            "10:00 AM",
            "9:00 AM",
            "12:00 PM",
            "12:00 AM",
            "07:30",
            "All day",
        ]
        ordered = sorted(raw_times, key=parse_clock_time_sort_key)
        self.assertEqual(
            ordered,
            ["12:00 AM", "07:30", "9:00 AM", "10:00 AM", "12:00 PM", "2:00 PM", "All day"],
        )


class TestStage42ADomainQueryExtensions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=cls.engine)

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()

    def setUp(self):
        Base.metadata.create_all(bind=self.engine)
        self.db = self.SessionLocal()
        self.user_a = self._create_user("q_alpha@example.com", "Query Alpha")
        self.user_b = self._create_user("q_beta@example.com", "Query Beta")

        def override_get_db():
            session = self.SessionLocal()
            try:
                yield session
            finally:
                session.close()

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

    def tearDown(self):
        self.db.close()
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=self.engine)

    def _create_user(self, email: str, full_name: str) -> User:
        user = User(
            email=email,
            full_name=full_name,
            hashed_password=hash_password("Password123!"),
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        return user

    def test_task_bounded_query_dates_timezone_search_escape_and_ordering(self):
        # Create tasks out of chronological and priority order
        t_completed_early = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(
                client_id="t-done",
                title="Completed early",
                priority="urgent",
                due_date=datetime(2026, 11, 14, 8, 0, 0),
                is_completed=True,
            ),
        )
        t_undated_high = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(
                client_id="t-undated-high",
                title="Undated urgent item",
                priority="urgent",
                due_date=None,
            ),
        )
        t_day14_low = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(
                client_id="t-14-low",
                title="100% Goal milestone",
                description="Review budget_v2 folder C:\\finance",
                category="Planning",
                project_tag="Q4_Launch",
                priority="low",
                due_date=datetime(2026, 11, 14, 23, 59, 0),
            ),
        )
        t_day14_high = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(
                client_id="t-14-high",
                title="Morning standup prep",
                priority="high",
                due_date=datetime(2026, 11, 14, 9, 0, 0),
                is_priority=True,
            ),
        )
        t_day15_midnight = task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(
                client_id="t-15-midnight",
                title="Next day start",
                priority="medium",
                due_date=datetime(2026, 11, 15, 0, 0, 0),
            ),
        )
        # Task owned by user_b must never appear in user_a queries
        task_service.upsert_task(
            self.db,
            self.user_b.id,
            TaskCreate(
                client_id="t-b-secret",
                title="100% Goal secret",
                priority="urgent",
                due_date=datetime(2026, 11, 14, 9, 0, 0),
            ),
        )

        # Unfiltered bounded deterministic order:
        # open dated asc -> open undated by priority -> completed last
        all_bounded = task_service.query_tasks_bounded(self.db, self.user_a.id)
        self.assertEqual(all_bounded.total_matched, 5)
        self.assertFalse(all_bounded.truncated)
        self.assertEqual(
            [t.client_id for t in all_bounded.items],
            ["t-14-high", "t-14-low", "t-15-midnight", "t-undated-high", "t-done"],
        )

        # Inclusive date-only range excludes 2026-11-15T00:00:00 and excludes NULL due_date
        day14_res = task_service.query_tasks_bounded(
            self.db,
            self.user_a.id,
            due_from="2026-11-14",
            due_to="2026-11-14",
            is_completed=False,
        )
        self.assertEqual([t.id for t in day14_res.items], [t_day14_high.id, t_day14_low.id])

        # Timezone-aware bounds convert to target timezone wall clock:
        # 2026-11-14T22:00:00Z..2026-11-14T23:30:00Z is:
        #   - in UTC:          2026-11-14 22:00..23:30 (matches only t-14-low at 23:59? wait: 23:59 > 23:30 -> 0!)
        #   - in Africa/Lagos: 2026-11-14 23:00..2026-11-15 00:30 (matches t-14-low AND t-15-midnight!)
        lagos_rollover = task_service.query_tasks_bounded(
            self.db,
            self.user_a.id,
            due_from="2026-11-14T22:00:00Z",
            due_to="2026-11-14T23:30:00Z",
            timezone_name="Africa/Lagos",
        )
        self.assertEqual(
            [t.id for t in lagos_rollover.items],
            [t_day14_low.id, t_day15_midnight.id],
        )

        utc_window = task_service.query_tasks_bounded(
            self.db,
            self.user_a.id,
            due_from="2026-11-14T22:00:00Z",
            due_to="2026-11-14T23:30:00Z",
            timezone_name=None,
        )
        self.assertEqual(utc_window.items, [])

        # LIKE wildcards (%, _, \) must be treated literally
        for literal_query in ("100%", "budget_v2", "C:\\finance", "Q4_Launch"):
            matched = task_service.query_tasks_bounded(
                self.db,
                self.user_a.id,
                search_query=literal_query,
            )
            self.assertEqual([t.id for t in matched.items], [t_day14_low.id])

        # Literal "%" should NOT match everything
        no_match = task_service.query_tasks_bounded(
            self.db,
            self.user_a.id,
            search_query="Morning%",
        )
        self.assertEqual(no_match.total_matched, 0)

        # Whitespace search is treated as unset
        self.assertEqual(
            task_service.query_tasks_bounded(self.db, self.user_a.id, search_query="   ").total_matched,
            5,
        )

        # Exclusive upper bound via DueDateBound AND date-only string must both
        # include 23:59:00 on 2026-11-14 and exclude exact midnight 2026-11-15T00:00:00
        resolved_day14 = resolve_date_expression("2026-11-14", tz_name="Africa/Lagos")
        via_bounds = task_service.query_tasks_bounded(
            self.db,
            self.user_a.id,
            due_from=resolved_day14.due_from_bound,
            due_to=resolved_day14.due_to_bound,
            is_completed=False,
        )
        self.assertEqual([t.id for t in via_bounds.items], [t_day14_high.id, t_day14_low.id])
        self.assertNotIn(t_day15_midnight.id, [t.id for t in via_bounds.items])

        # Boolean filter is_priority
        prio_only = task_service.query_tasks_bounded(
            self.db,
            self.user_a.id,
            is_priority=True,
        )
        self.assertEqual([t.id for t in prio_only.items], [t_day14_high.id])
        self.assertNotIn(t_completed_early.id, [t.id for t in day14_res.items])
        self.assertNotIn(t_undated_high.id, [t.id for t in day14_res.items])
        self.assertNotIn(t_day15_midnight.id, [t.id for t in day14_res.items])

        with self.assertRaises(DomainValidationError):
            task_service.query_tasks_bounded(
                self.db,
                self.user_a.id,
                timezone_name="Factory",
            )

    def test_task_bounded_limit_cap_and_validation_errors(self):
        # Bounded 25 vs 26 truncation boundary for Tasks
        for i in range(25):
            task_service.upsert_task(
                self.db,
                self.user_a.id,
                TaskCreate(
                    client_id=f"boundary-t-{i:02d}",
                    title=f"Boundary Task {i:02d}",
                    due_date=datetime(2026, 12, 10, 9, i, 0),
                ),
            )
        exact_25 = task_service.query_tasks_bounded(
            self.db,
            self.user_a.id,
            due_from="2026-12-10",
            due_to="2026-12-10",
        )
        self.assertEqual(len(exact_25.items), 25)
        self.assertEqual(exact_25.total_matched, 25)
        self.assertFalse(exact_25.truncated)

        task_service.upsert_task(
            self.db,
            self.user_a.id,
            TaskCreate(
                client_id="boundary-t-25",
                title="Boundary Task 25",
                due_date=datetime(2026, 12, 10, 9, 25, 0),
            ),
        )
        over_26 = task_service.query_tasks_bounded(
            self.db,
            self.user_a.id,
            due_from="2026-12-10",
            due_to="2026-12-10",
        )
        self.assertEqual(len(over_26.items), 25)
        self.assertEqual(over_26.total_matched, 26)
        self.assertTrue(over_26.truncated)

        # Bounded cap at 25 across >25 bulk tasks
        for i in range(30):
            task_service.upsert_task(
                self.db,
                self.user_a.id,
                TaskCreate(
                    client_id=f"bulk-t-{i:02d}",
                    title=f"Bulk Task {i:02d}",
                    due_date=datetime(2026, 11, 20, 9, i, 0),
                ),
            )

        default_res = task_service.query_tasks_bounded(
            self.db,
            self.user_a.id,
            due_from="2026-11-20",
            due_to="2026-11-20",
        )
        self.assertEqual(len(default_res.items), MAX_LIST_LIMIT)
        self.assertEqual(default_res.limit_applied, 25)
        self.assertEqual(default_res.total_matched, 30)
        self.assertTrue(default_res.truncated)

        capped_res = task_service.query_tasks_bounded(
            self.db,
            self.user_a.id,
            due_from="2026-11-20",
            due_to="2026-11-20",
            limit=100,
        )
        self.assertEqual(len(capped_res.items), 25)
        self.assertEqual(capped_res.limit_applied, 25)
        self.assertTrue(capped_res.truncated)

        small_res = task_service.query_tasks_bounded(
            self.db,
            self.user_a.id,
            due_from="2026-11-20",
            due_to="2026-11-20",
            limit=7,
        )
        self.assertEqual(len(small_res.items), 7)
        self.assertEqual(small_res.total_matched, 30)
        self.assertTrue(small_res.truncated)

        for bad_limit in (0, -3, True, False):
            with self.assertRaises(DomainValidationError):
                task_service.query_tasks_bounded(self.db, self.user_a.id, limit=bad_limit)

        # Inverted or invalid due bounds raise DomainValidationError
        with self.assertRaises(DomainValidationError):
            task_service.query_tasks_bounded(
                self.db,
                self.user_a.id,
                due_from="2026-11-25",
                due_to="2026-11-20",
            )
        with self.assertRaises(DomainValidationError):
            task_service.query_tasks_bounded(
                self.db,
                self.user_a.id,
                due_from="2026-02-30",
            )
        with self.assertRaises(DomainValidationError):
            task_service.query_tasks_bounded(
                self.db,
                self.user_a.id,
                timezone_name="localtime",
            )

    def test_calendar_bounded_query_chronological_sort_search_and_caps(self):
        # Insert same-day events intentionally out of chronological clock order
        specs = [
            ("ev-2pm", "Afternoon Sync", "2026-11-14", "2:00 PM", "3:00 PM", "work", False, "Room B", "Weekly_100% check"),
            ("ev-10am", "Product Spec", "2026-11-14", "10:00 AM", "11:00 AM", "product", True, "Zoom", "Spec v1"),
            ("ev-9am", "Standup", "2026-11-14", "9:00 AM", "9:30 AM", "work", False, "Studio A", "Daily"),
            ("ev-12pm", "Lunch Walk", "2026-11-14", "12:00 PM", "1:00 PM", "health", False, "Park", "Break"),
            ("ev-day15", "Tomorrow Deep Work", "2026-11-15", "8:00 AM", "10:00 AM", "work", True, "Home Office", "Focus\\Block"),
        ]
        for cid, title, dt, st, et, cat, deep, loc, desc in specs:
            calendar_service.upsert_calendar_event(
                self.db,
                self.user_a.id,
                CalendarEventCreate(
                    client_id=cid,
                    title=title,
                    date=dt,
                    start_time=st,
                    end_time=et,
                    category=cat,
                    is_deep_work=deep,
                    location=loc,
                    description=desc,
                ),
            )
        # Other user's event on same date must stay isolated
        calendar_service.upsert_calendar_event(
            self.db,
            self.user_b.id,
            CalendarEventCreate(
                client_id="ev-b",
                title="Afternoon Sync Beta",
                date="2026-11-14",
                start_time="1:00 PM",
                end_time="2:00 PM",
            ),
        )

        day14 = calendar_service.query_calendar_events_bounded(
            self.db,
            self.user_a.id,
            date="2026-11-14",
        )
        self.assertEqual(day14.total_matched, 4)
        self.assertFalse(day14.truncated)
        self.assertEqual(
            [e.client_id for e in day14.items],
            ["ev-9am", "ev-10am", "ev-12pm", "ev-2pm"],
        )

        # Search wildcard escaping + field filtering
        escaped_match = calendar_service.query_calendar_events_bounded(
            self.db,
            self.user_a.id,
            search_query="Weekly_100%",
        )
        self.assertEqual([e.client_id for e in escaped_match.items], ["ev-2pm"])

        backslash_match = calendar_service.query_calendar_events_bounded(
            self.db,
            self.user_a.id,
            search_query="Focus\\Block",
        )
        self.assertEqual([e.client_id for e in backslash_match.items], ["ev-day15"])

        deep_only = calendar_service.query_calendar_events_bounded(
            self.db,
            self.user_a.id,
            start_date="2026-11-14",
            end_date="2026-11-15",
            is_deep_work=True,
        )
        self.assertEqual([e.client_id for e in deep_only.items], ["ev-10am", "ev-day15"])

        # Strict date validation errors
        with self.assertRaises(DomainValidationError):
            calendar_service.query_calendar_events_bounded(
                self.db,
                self.user_a.id,
                start_date="2026-11-20",
                end_date="2026-11-14",
            )
        with self.assertRaises(DomainValidationError):
            calendar_service.query_calendar_events_bounded(
                self.db,
                self.user_a.id,
                date="2026-02-29",
            )

        # Calendar DB-level chronological ordering (mixed 12h/24h/fallback + id tie-break)
        mixed_specs = [
            ("mix-allday-1", "All Day Event One", "2026-11-18", "All day"),
            ("mix-1400", "Early Afternoon 24h", "2026-11-18", "14:00"),
            ("mix-0730", "Morning 24h", "2026-11-18", "07:30"),
            ("mix-bad", "Invalid Clock", "2026-11-18", "25:00"),
            ("mix-tbd", "Unscheduled", "2026-11-18", "TBD"),
            ("mix-9am-b", "Standup Tie B", "2026-11-18", "9:00 AM"),
            ("mix-12am", "Midnight Kickoff", "2026-11-18", "12:00 AM"),
            ("mix-allday-2", "All Day Event Two", "2026-11-18", "all day"),
            ("mix-9am-a", "Standup Tie A", "2026-11-18", "09:00 AM"),
            ("mix-day19", "Next Day Item", "2026-11-19", "6:00 AM"),
        ]
        for cid, title, dt, st in mixed_specs:
            calendar_service.upsert_calendar_event(
                self.db,
                self.user_a.id,
                CalendarEventCreate(
                    client_id=cid,
                    title=title,
                    date=dt,
                    start_time=st,
                    end_time="11:59 PM",
                ),
            )
        mixed_res = calendar_service.query_calendar_events_bounded(
            self.db,
            self.user_a.id,
            start_date="2026-11-18",
            end_date="2026-11-19",
        )
        self.assertEqual(
            [e.client_id for e in mixed_res.items],
            [
                "mix-12am",
                "mix-0730",
                "mix-9am-b",
                "mix-9am-a",
                "mix-1400",
                "mix-bad",
                "mix-allday-1",
                "mix-allday-2",
                "mix-tbd",
                "mix-day19",
            ],
        )

        # Multi-day DB limit respects requested limit and chronological cutoff
        limited_mixed = calendar_service.query_calendar_events_bounded(
            self.db,
            self.user_a.id,
            start_date="2026-11-18",
            end_date="2026-11-19",
            limit=5,
        )
        self.assertEqual(
            [e.client_id for e in limited_mixed.items],
            ["mix-12am", "mix-0730", "mix-9am-b", "mix-9am-a", "mix-1400"],
        )
        self.assertEqual(limited_mixed.total_matched, 10)
        self.assertTrue(limited_mixed.truncated)
        self.assertEqual(limited_mixed.limit_applied, 5)

        # Bounded 25 vs 26 truncation boundary for Calendar events (across distinct dates)
        for i in range(25):
            calendar_service.upsert_calendar_event(
                self.db,
                self.user_a.id,
                CalendarEventCreate(
                    client_id=f"boundary-ev-{i:02d}",
                    title=f"Boundary Event {i:02d}",
                    date=f"2026-12-{i + 1:02d}",
                    start_time="10:00 AM",
                    end_time="11:00 AM",
                ),
            )
        cal_25 = calendar_service.query_calendar_events_bounded(
            self.db,
            self.user_a.id,
            start_date="2026-12-01",
            end_date="2026-12-31",
        )
        self.assertEqual(len(cal_25.items), 25)
        self.assertEqual(cal_25.total_matched, 25)
        self.assertFalse(cal_25.truncated)

        calendar_service.upsert_calendar_event(
            self.db,
            self.user_a.id,
            CalendarEventCreate(
                client_id="boundary-ev-25",
                title="Boundary Event 25",
                date="2026-12-26",
                start_time="10:00 AM",
                end_time="11:00 AM",
            ),
        )
        cal_26 = calendar_service.query_calendar_events_bounded(
            self.db,
            self.user_a.id,
            start_date="2026-12-01",
            end_date="2026-12-31",
        )
        self.assertEqual(len(cal_26.items), 25)
        self.assertEqual(cal_26.total_matched, 26)
        self.assertTrue(cal_26.truncated)

        # Bounded cap at 25 across >25 same-day events
        for i in range(28):
            calendar_service.upsert_calendar_event(
                self.db,
                self.user_a.id,
                CalendarEventCreate(
                    client_id=f"bulk-ev-{i:02d}",
                    title=f"Bulk Event {i:02d}",
                    date="2027-01-01",
                    start_time=f"{(i % 12) + 1:02d}:00 AM" if i < 12 else f"{(i % 12) + 1:02d}:00 PM",
                    end_time="11:59 PM",
                ),
            )
        jan_res = calendar_service.query_calendar_events_bounded(
            self.db,
            self.user_a.id,
            date="2027-01-01",
            limit=50,
        )
        self.assertEqual(len(jan_res.items), 25)
        self.assertEqual(jan_res.total_matched, 28)
        self.assertTrue(jan_res.truncated)
        self.assertEqual(jan_res.limit_applied, 25)

    def test_existing_rest_endpoints_preserve_contract_and_ordering(self):
        self.client.post(
            "/api/v1/auth/register",
            json={
                "email": "rest42a@example.com",
                "full_name": "REST Compatibility",
                "password": "Password123!",
            },
        )
        token = self.client.post(
            "/api/v1/auth/login",
            json={"email": "rest42a@example.com", "password": "Password123!"},
        ).json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        t1 = self.client.post(
            "/api/v1/tasks/",
            json={"title": "First Completed", "is_completed": True, "due_date": "2026-11-10T09:00:00"},
            headers=headers,
        ).json()
        t2 = self.client.post(
            "/api/v1/tasks/",
            json={"title": "Second Urgent", "priority": "urgent", "due_date": "2026-11-12T09:00:00"},
            headers=headers,
        ).json()

        listed_tasks = self.client.get("/api/v1/tasks/", headers=headers)
        self.assertEqual(listed_tasks.status_code, 200)
        # REST list preserves id-ascending order
        self.assertEqual([t["id"] for t in listed_tasks.json()], [t1["id"], t2["id"]])

        e1 = self.client.post(
            "/api/v1/calendar/events/",
            json={
                "client_id": "rest-e1",
                "title": "Later Clock Same Day",
                "date": "2026-11-14",
                "start_time": "2:00 PM",
                "end_time": "3:00 PM",
            },
            headers=headers,
        ).json()
        e2 = self.client.post(
            "/api/v1/calendar/events/",
            json={
                "client_id": "rest-e2",
                "title": "Earlier Clock Same Day",
                "date": "2026-11-14",
                "start_time": "9:00 AM",
                "end_time": "10:00 AM",
            },
            headers=headers,
        ).json()
        listed_events = self.client.get(
            "/api/v1/calendar/events/?start_date=2026-11-14&end_date=2026-11-14",
            headers=headers,
        )
        self.assertEqual(listed_events.status_code, 200)
        self.assertEqual([e["id"] for e in listed_events.json()], [e1["id"], e2["id"]])


if __name__ == "__main__":
    unittest.main()
