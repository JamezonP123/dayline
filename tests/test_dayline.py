import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

URL = "http://127.0.0.1:8099"


class HourshelfTest(unittest.TestCase):
    def setUp(self):
        """Start a real server with an empty database before each test."""
        self.folder = tempfile.TemporaryDirectory()
        self.cookie = ""
        self.server = subprocess.Popen(
            [sys.executable, "app/server.py"],
            env={**os.environ, "HOURSHELF_DATA": self.folder.name, "HOURSHELF_PORT": "8099"},
            stdout=subprocess.DEVNULL,
        )
        for _ in range(50):
            try:
                urllib.request.urlopen(URL + "/healthz")
                return
            except OSError:
                time.sleep(0.1)
        self.fail("The server didn't start")

    def tearDown(self):
        self.server.terminate()
        self.server.wait()
        self.folder.cleanup()

    def call(self, method, path, body=None, headers=None):
        """Send a request. Returns the status code and the reply."""
        request = urllib.request.Request(
            URL + path,
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Content-Type": "application/json", "Cookie": self.cookie, **(headers or {})},
        )
        try:
            reply = urllib.request.urlopen(request)
        except urllib.error.HTTPError as error:
            reply = error
        with reply:
            if reply.headers.get("Set-Cookie"):
                self.cookie = reply.headers["Set-Cookie"].split(";")[0]
            return reply.status, json.loads(reply.read())

    def sign_in(self):
        self.call("POST", "/api/setup", {"password": "test password"})

    def test_logging_30_minutes_adds_30_minutes(self):
        self.sign_in()
        _, guitar = self.call("POST", "/api/activities", {"name": "Guitar"})
        status, _ = self.call(
            "POST", "/api/entries", {"activity_id": guitar["id"], "start": 1000, "end": 2800}
        )
        self.assertEqual(status, 200)
        _, state = self.call("GET", "/api/state?week=0&fortnight=0")
        self.assertEqual(state["activities"][0]["logged"], 30 * 60)

    def test_strangers_cannot_read_anything(self):
        status, _ = self.call("GET", "/api/state?week=0&fortnight=0")
        self.assertEqual(status, 401)

    def test_zero_minutes_is_refused(self):
        self.sign_in()
        _, guitar = self.call("POST", "/api/activities", {"name": "Guitar"})
        status, _ = self.call(
            "POST", "/api/entries", {"activity_id": guitar["id"], "start": 1000, "end": 1000}
        )
        self.assertEqual(status, 400)

    def test_sessions_can_be_listed_from_a_date(self):
        self.sign_in()
        _, guitar = self.call("POST", "/api/activities", {"name": "Guitar"})
        for start in (1000, 9000):
            self.call("POST", "/api/entries", {"activity_id": guitar["id"], "start": start, "end": start + 60})
        _, reply = self.call("GET", "/api/entries?from=5000")
        self.assertEqual([e["start"] for e in reply["entries"]], [9000])

    def test_a_goal_can_have_a_finish_date(self):
        self.sign_in()
        goal = {"name": "Guitar", "target_hours": 100, "target_date": "2027-05-12"}
        status, guitar = self.call("POST", "/api/activities", goal)
        self.assertEqual(status, 200)
        _, state = self.call("GET", "/api/state?week=0&fortnight=0")
        self.assertEqual(state["activities"][0]["target_date"], "2027-05-12")
        for bad in ("2027-02-30", "soon", 5):
            status, _ = self.call("PATCH", f"/api/activities/{guitar['id']}", {"target_date": bad})
            self.assertEqual(status, 400)
        status, _ = self.call("PATCH", f"/api/activities/{guitar['id']}", {"target_date": None})
        self.assertEqual(status, 200)

    def test_sub_categories(self):
        self.sign_in()
        _, japanese = self.call("POST", "/api/activities", {"name": "Japanese", "parts": [{"name": "Reading"}, {"name": "Listening"}]})
        _, guitar = self.call("POST", "/api/activities", {"name": "Guitar"})
        state = lambda: {a["name"]: a for a in self.call("GET", "/api/state?week=0&fortnight=0")[1]["activities"]}
        reading, listening = state()["Japanese"]["parts"]
        session = {"activity_id": japanese["id"], "part_id": reading["id"], "start": 1000, "end": 2800}
        status, reply = self.call("POST", "/api/entries", session)
        self.assertEqual((status, reply["entry"]["part_id"]), (200, reading["id"]))
        # One activity can't use another's sub-category, and moving a session clears it.
        self.assertEqual(self.call("POST", "/api/entries", {**session, "activity_id": guitar["id"]})[0], 400)
        entry = f"/api/entries/{reply['entry']['id']}"
        self.assertIsNone(self.call("PATCH", entry, {"activity_id": guitar["id"]})[1]["entry"]["part_id"])
        self.call("PATCH", entry, {"activity_id": japanese["id"], "part_id": reading["id"]})
        # Two with the same name are refused, and nothing changes.
        path = f"/api/activities/{japanese['id']}"
        self.assertEqual(self.call("PATCH", path, {"parts": [{"name": "Kanji"}, {"name": "kanji"}]})[0], 400)
        self.assertEqual(len(state()["Japanese"]["parts"]), 2)
        # Removing one keeps the time that was logged in it.
        self.assertEqual(self.call("PATCH", path, {"parts": [{"id": listening["id"], "name": "Podcasts"}]})[0], 200)
        self.assertEqual([p["name"] for p in state()["Japanese"]["parts"]], ["Podcasts"])
        self.assertEqual(state()["Japanese"]["logged"], 1800)
        self.assertIsNone(self.call("GET", "/api/entries")[1]["entries"][0]["part_id"])
        self.assertEqual(self.call("DELETE", path, {"sessions": 1})[0], 200)

    def test_opening_a_weekly_summary_is_remembered(self):
        self.sign_in()
        self.assertEqual(self.call("PATCH", "/api/settings", {"seen_week": "2026-12-21"})[0], 200)
        self.assertEqual(self.call("PATCH", "/api/settings", {"seen_week": "last week"})[0], 400)
        self.call("PATCH", "/api/settings", {"theme": "dark"})
        _, state = self.call("GET", "/api/state?week=0&fortnight=0")
        self.assertEqual(state["settings"]["seen_week"], "2026-12-21")

    def test_a_forgotten_timer_can_be_logged_with_less_time(self):
        self.sign_in()
        _, guitar = self.call("POST", "/api/activities", {"name": "Guitar"})
        self.call("POST", "/api/timer/start", {"activity_id": guitar["id"]})
        time.sleep(3)
        # It can't be longer than the timer ran, and a refusal leaves it running.
        self.assertEqual(self.call("POST", "/api/timer/stop", {"seconds": 9000})[0], 400)
        self.assertEqual(self.call("POST", "/api/timer/stop", {"seconds": 0})[0], 400)
        self.assertIsNotNone(self.call("GET", "/api/state?week=0&fortnight=0")[1]["running"])
        status, reply = self.call("POST", "/api/timer/stop", {"seconds": 1, "note": "Scales"})
        self.assertEqual(status, 200)
        self.assertEqual((reply["entry"]["end"] - reply["entry"]["start"], reply["entry"]["note"]), (1, "Scales"))

    def test_when_to_check_on_a_timer_is_a_setting(self):
        self.sign_in()
        self.assertEqual(self.call("PATCH", "/api/settings", {"timer_hours": 6, "timer_seen": 1000})[0], 200)
        self.assertEqual(self.call("PATCH", "/api/settings", {"timer_hours": 5})[0], 400)
        self.assertEqual(self.call("PATCH", "/api/settings", {"timer_seen": "now"})[0], 400)

    def test_days_with_sessions_are_listed(self):
        self.sign_in()
        self.assertEqual(self.call("GET", "/api/days")[1]["starts"], [])
        _, guitar = self.call("POST", "/api/activities", {"name": "Guitar"})
        for start in (90000, 90100, 1000):  # the first two are within the same quarter hour
            self.call("POST", "/api/entries", {"activity_id": guitar["id"], "start": start, "end": start + 60})
        self.call("POST", "/api/timer/start", {"activity_id": guitar["id"]})  # still running, so not counted
        self.assertEqual(self.call("GET", "/api/days")[1]["starts"], [900, 90000])

    def set_ask_password(self, ask, password="test password"):
        status, _ = self.call("POST", "/api/access", {"ask_password": ask, "current": password})
        return status

    def visit_signed_out(self, headers=None):
        """Open Hourshelf as someone who hasn't signed in."""
        cookie, self.cookie = self.cookie, ""
        status, _ = self.call("GET", "/api/state?week=0&fortnight=0", headers=headers)
        self.cookie = cookie
        return status

    def test_password_is_asked_for_until_it_is_turned_off(self):
        self.sign_in()
        self.assertEqual(self.visit_signed_out(), 401)
        self.assertEqual(self.set_ask_password(False), 200)
        self.assertEqual(self.visit_signed_out(), 200)
        self.assertEqual(self.set_ask_password(True), 200)
        self.assertEqual(self.visit_signed_out(), 401)

    def test_turning_it_off_needs_the_right_password(self):
        self.sign_in()
        self.assertEqual(self.set_ask_password(False, "wrong password"), 403)
        self.assertEqual(self.visit_signed_out(), 401)

    def test_visits_from_the_internet_still_need_the_password(self):
        self.sign_in()
        self.set_ask_password(False)
        self.assertEqual(self.visit_signed_out({"Host": "192.168.0.50:8080"}), 200)
        self.assertEqual(self.visit_signed_out({"Host": "hourshelf.example.com"}), 401)
        self.assertEqual(self.visit_signed_out({"Host": "8.8.8.8"}), 401)
        self.assertEqual(self.visit_signed_out({"X-Forwarded-For": "8.8.8.8"}), 401)


if __name__ == "__main__":
    unittest.main()