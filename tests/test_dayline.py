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


class DaylineTest(unittest.TestCase):
    def setUp(self):
        """Start a real server with an empty database before each test."""
        self.folder = tempfile.TemporaryDirectory()
        self.cookie = ""
        self.server = subprocess.Popen(
            [sys.executable, "app/server.py"],
            env={**os.environ, "DAYLINE_DATA": self.folder.name, "DAYLINE_PORT": "8099"},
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

    def call(self, method, path, body=None):
        """Send a request. Returns the status code and the reply."""
        request = urllib.request.Request(
            URL + path,
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Content-Type": "application/json", "Cookie": self.cookie},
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


if __name__ == "__main__":
    unittest.main()