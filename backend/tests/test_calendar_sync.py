import sys
from pathlib import Path
import unittest

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from main import app
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db


class TestCalendarEventsSyncAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.test_engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.TestingSessionLocal = sessionmaker(
            autocommit=False,
            autoflush=False,
            bind=cls.test_engine,
        )

    def setUp(self):
        Base.metadata.create_all(bind=self.test_engine)

        def override_get_db():
            db = self.TestingSessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

        self.headers_a = self._register_and_login(
            "cal_a@example.com", "Calendar Alpha", "PasswordA123!"
        )
        self.headers_b = self._register_and_login(
            "cal_b@example.com", "Calendar Beta", "PasswordB123!"
        )

    def tearDown(self):
        Base.metadata.drop_all(bind=self.test_engine)
        app.dependency_overrides.clear()

    def _register_and_login(self, email: str, full_name: str, password: str) -> dict:
        self.client.post(
            "/api/v1/auth/register",
            json={"email": email, "full_name": full_name, "password": password},
        )
        login = self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": password},
        )
        token = login.json()["access_token"]
        return {"Authorization": f"Bearer {token}"}

    def test_unauthenticated_calendar_routes_return_401(self):
        routes = [
            ("get", "/api/v1/calendar/events/", None),
            (
                "post",
                "/api/v1/calendar/events/",
                {
                    "title": "Blocked",
                    "date": "2024-10-24",
                    "start_time": "9:00 AM",
                    "end_time": "10:00 AM",
                },
            ),
            (
                "post",
                "/api/v1/calendar/events/sync",
                {"events": [], "deleted_client_ids": []},
            ),
            ("get", "/api/v1/calendar/events/by-client-id/e-1", None),
            (
                "patch",
                "/api/v1/calendar/events/by-client-id/e-1",
                {"title": "Blocked"},
            ),
            ("delete", "/api/v1/calendar/events/by-client-id/e-1", None),
            ("get", "/api/v1/calendar/events/1", None),
            ("patch", "/api/v1/calendar/events/1", {"title": "Blocked"}),
            ("delete", "/api/v1/calendar/events/1", None),
        ]
        for method, path, payload in routes:
            fn = getattr(self.client, method)
            resp = fn(path, json=payload) if payload is not None else fn(path)
            self.assertEqual(resp.status_code, 401, f"{method.upper()} {path} should require auth")

    def test_create_event_extended_fields_and_date_validation(self):
        bad_resp = self.client.post(
            "/api/v1/calendar/events/",
            json={
                "client_id": "e-invalid-date",
                "title": "Invalid Date",
                "date": "2024-02-31",
                "start_time": "9:00 AM",
                "end_time": "10:00 AM",
            },
            headers=self.headers_a,
        )
        self.assertEqual(bad_resp.status_code, 422)

        payload = {
            "client_id": "event-rich-1",
            "title": "Design Sprint Review",
            "calendar_title": "Design Sprint Review: Mobile App",
            "description": "Focus review session",
            "date": "2024-10-24",
            "start_time": "11:30 AM",
            "end_time": "12:30 PM",
            "display_start_time": "11:30",
            "display_end_time": "12:30 PM",
            "duration_minutes": 60,
            "category": "product",
            "tag_label": "Product",
            "location": "Meet / Studio A",
            "room_label": "Room 402 · Hybrid Meet",
            "header_right_label": "Design Lab",
            "footer_left_label": "Meet / Studio A",
            "footer_right_label": "Focus Mode On",
            "has_video_call": True,
            "video_provider": "Zoom",
            "attendees": ["Marcus L.", "Elena V."],
            "attendee_avatars": ["https://example.com/a1.png"],
            "extra_attendees_count": 2,
            "is_deep_work": True,
            "focus_mode_on": True,
            "is_tennis_habit": False,
        }
        create_resp = self.client.post(
            "/api/v1/calendar/events/", json=payload, headers=self.headers_a
        )
        self.assertEqual(create_resp.status_code, 201)
        data = create_resp.json()
        self.assertEqual(data["client_id"], "event-rich-1")
        self.assertEqual(data["room_label"], "Room 402 · Hybrid Meet")
        self.assertEqual(data["attendees"], ["Marcus L.", "Elena V."])
        self.assertEqual(data["extra_attendees_count"], 2)
        self.assertTrue(data["is_deep_work"])
        self.assertTrue(data["focus_mode_on"])

    def test_post_upsert_idempotency_prevents_duplicates(self):
        client_id = "event-idempotent-1"
        r1 = self.client.post(
            "/api/v1/calendar/events/",
            json={
                "client_id": client_id,
                "title": "Initial Title",
                "date": "2024-10-24",
                "start_time": "9:00 AM",
                "end_time": "10:00 AM",
                "category": "work",
            },
            headers=self.headers_a,
        )
        self.assertEqual(r1.status_code, 201)
        row_id = r1.json()["id"]

        r2 = self.client.post(
            "/api/v1/calendar/events/",
            json={
                "client_id": client_id,
                "title": "Updated Title Via Upsert",
                "date": "2024-10-24",
                "start_time": "9:30 AM",
                "end_time": "10:30 AM",
                "category": "product",
            },
            headers=self.headers_a,
        )
        self.assertEqual(r2.status_code, 201)
        self.assertEqual(r2.json()["id"], row_id)
        self.assertEqual(r2.json()["title"], "Updated Title Via Upsert")

        listed = self.client.get("/api/v1/calendar/events/", headers=self.headers_a).json()
        self.assertEqual(len(listed), 1)
        self.assertEqual(listed[0]["category"], "product")

    def test_date_and_category_query_filters_and_client_id_crud(self):
        self.client.post(
            "/api/v1/calendar/events/",
            json={
                "client_id": "e-oct24",
                "title": "Oct 24 Work",
                "date": "2024-10-24",
                "start_time": "9:00 AM",
                "end_time": "10:00 AM",
                "category": "work",
            },
            headers=self.headers_a,
        )
        self.client.post(
            "/api/v1/calendar/events/",
            json={
                "client_id": "e-oct26",
                "title": "Oct 26 Health",
                "date": "2024-10-26",
                "start_time": "8:30 AM",
                "end_time": "10:00 AM",
                "category": "health",
            },
            headers=self.headers_a,
        )

        exact = self.client.get(
            "/api/v1/calendar/events/?date=2024-10-24", headers=self.headers_a
        ).json()
        self.assertEqual([e["client_id"] for e in exact], ["e-oct24"])

        range_health = self.client.get(
            "/api/v1/calendar/events/?start_date=2024-10-24&end_date=2024-10-31&category=health",
            headers=self.headers_a,
        ).json()
        self.assertEqual([e["client_id"] for e in range_health], ["e-oct26"])

        patched = self.client.patch(
            "/api/v1/calendar/events/by-client-id/e-oct24",
            json={"location": "Boardroom", "focus_mode_on": True},
            headers=self.headers_a,
        )
        self.assertEqual(patched.status_code, 200)
        self.assertEqual(patched.json()["location"], "Boardroom")
        self.assertTrue(patched.json()["focus_mode_on"])

        deleted = self.client.delete(
            "/api/v1/calendar/events/by-client-id/e-oct24",
            headers=self.headers_a,
        )
        self.assertEqual(deleted.status_code, 200)
        missing = self.client.get(
            "/api/v1/calendar/events/by-client-id/e-oct24",
            headers=self.headers_a,
        )
        self.assertEqual(missing.status_code, 404)

    def test_bulk_sync_upsert_and_tombstones_idempotent(self):
        self.client.post(
            "/api/v1/calendar/events/",
            json={
                "client_id": "e-to-delete",
                "title": "Old Meeting",
                "date": "2024-10-24",
                "start_time": "10:00 AM",
                "end_time": "11:00 AM",
            },
            headers=self.headers_a,
        )

        sync_payload = {
            "events": [
                {
                    "client_id": "e-new-1",
                    "title": "Synced Session",
                    "date": "2024-10-25",
                    "start_time": "2:00 PM",
                    "end_time": "3:00 PM",
                    "category": "finance",
                },
                {
                    "client_id": "e-to-delete",
                    "title": "Should Remain Deleted",
                    "date": "2024-10-24",
                    "start_time": "10:00 AM",
                    "end_time": "11:00 AM",
                },
            ],
            "deleted_client_ids": ["e-to-delete", "e-nonexistent"],
        }
        r1 = self.client.post(
            "/api/v1/calendar/events/sync", json=sync_payload, headers=self.headers_a
        )
        self.assertEqual(r1.status_code, 200)
        self.assertEqual([e["client_id"] for e in r1.json()["events"]], ["e-new-1"])
        self.assertEqual(
            set(r1.json()["deleted_client_ids"]), {"e-to-delete", "e-nonexistent"}
        )

        r2 = self.client.post(
            "/api/v1/calendar/events/sync", json=sync_payload, headers=self.headers_a
        )
        self.assertEqual(r2.status_code, 200)
        self.assertEqual([e["client_id"] for e in r2.json()["events"]], ["e-new-1"])

    def test_multi_user_isolation_and_shared_client_ids(self):
        shared_cid = "e-1"
        ev_a = self.client.post(
            "/api/v1/calendar/events/",
            json={
                "client_id": shared_cid,
                "title": "User A Event",
                "date": "2024-10-24",
                "start_time": "9:00 AM",
                "end_time": "10:00 AM",
            },
            headers=self.headers_a,
        ).json()
        ev_b = self.client.post(
            "/api/v1/calendar/events/",
            json={
                "client_id": shared_cid,
                "title": "User B Event",
                "date": "2024-10-24",
                "start_time": "4:00 PM",
                "end_time": "5:00 PM",
            },
            headers=self.headers_b,
        ).json()

        self.assertNotEqual(ev_a["id"], ev_b["id"])
        self.assertEqual(ev_a["client_id"], ev_b["client_id"])

        # User B cannot read, modify, or delete User A's numeric ID
        self.assertEqual(
            self.client.get(
                f"/api/v1/calendar/events/{ev_a['id']}", headers=self.headers_b
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/v1/calendar/events/{ev_a['id']}",
                json={"title": "Hijacked"},
                headers=self.headers_b,
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.delete(
                f"/api/v1/calendar/events/{ev_a['id']}", headers=self.headers_b
            ).status_code,
            404,
        )

        # User B's client_id lookup stays scoped to User B's own record
        got_b = self.client.get(
            f"/api/v1/calendar/events/by-client-id/{shared_cid}",
            headers=self.headers_b,
        ).json()
        self.assertEqual(got_b["title"], "User B Event")
