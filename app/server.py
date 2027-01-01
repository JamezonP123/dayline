#!/usr/bin/env python3
"""Hourshelf: a self-hosted log of the hours you put into things. Python standard library + SQLite only.

  server.py                  run the server
  server.py reset-password   set a new password from the command line

Environment: HOURSHELF_HOST (0.0.0.0), HOURSHELF_PORT (8080), HOURSHELF_DATA (./data)
"""
import getpass
import hashlib
import hmac
import ipaddress
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import sys
import tempfile
import threading
import time
from contextlib import contextmanager
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

VERSION = "3.4.0"
STATIC = Path(__file__).resolve().parent / "static"
DATA = Path(os.environ.get("HOURSHELF_DATA", "data")).resolve()
DB_PATH = DATA / "hourshelf.db"
HOST = os.environ.get("HOURSHELF_HOST", "0.0.0.0")
PORT = int(os.environ.get("HOURSHELF_PORT", "8080"))

SESSION_SECONDS = 90 * 86400
MAX_BODY = 64 * 1024
MAX_TIME = 32503680000  # year 3000
DEFAULTS = {"week_start": 1, "theme": "auto", "seen_week": "",
            "timer_hours": 3, "timer_seen": 0}

SCHEMA = """
CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, client TEXT NOT NULL DEFAULT '',
  color INTEGER NOT NULL, rate REAL, archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY, description TEXT NOT NULL DEFAULT '',
  project_id INTEGER REFERENCES projects(id), start INTEGER NOT NULL, end INTEGER);
CREATE INDEX IF NOT EXISTS entries_start ON entries(start);
CREATE TABLE IF NOT EXISTS parts (
  id INTEGER PRIMARY KEY, activity_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL);
"""


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status, self.message = status, message


# ---------------------------------------------------------------- database

@contextmanager
def database():
    """One connection per request; the whole request is one write transaction."""
    con = sqlite3.connect(DB_PATH, timeout=15, isolation_level=None)
    con.row_factory = sqlite3.Row
    try:
        con.execute("PRAGMA foreign_keys=ON")
        con.execute("BEGIN IMMEDIATE")
        yield con
        con.execute("COMMIT")
    except BaseException:
        if con.in_transaction:
            con.execute("ROLLBACK")
        raise
    finally:
        con.close()


def init_db():
    DATA.mkdir(parents=True, exist_ok=True)
    os.umask(0o077)  # the database holds private data
    old = DATA / "dayline.db"  # its name before version 3
    if old.exists() and not DB_PATH.exists():
        for end in ("-wal", "-shm", ""):  # the main file goes last, so this can be picked up again if it's cut short
            part = Path(f"{old}{end}")
            if part.exists():
                part.rename(f"{DB_PATH}{end}")
    con = sqlite3.connect(DB_PATH)
    con.execute("PRAGMA journal_mode=WAL")
    con.executescript(SCHEMA)
    # Version 1 called activities "projects". The table keeps that name so its data carries over.
    have = {row[1] for row in con.execute("PRAGMA table_info(projects)")}
    for column in ("target_hours", "weekly_hours", "base_hours"):
        if column not in have:
            con.execute(f"ALTER TABLE projects ADD COLUMN {column} REAL")
    if "target_date" not in have:
        con.execute("ALTER TABLE projects ADD COLUMN target_date TEXT")
    if "part_id" not in {row[1] for row in con.execute("PRAGMA table_info(entries)")}:
        con.execute("ALTER TABLE entries ADD COLUMN part_id INTEGER REFERENCES parts(id) ON DELETE SET NULL")
    con.commit()
    con.close()


def get_config(db, key):
    row = db.execute("SELECT value FROM config WHERE key=?", (key,)).fetchone()
    return row["value"] if row else None


def set_config(db, key, value):
    db.execute("INSERT INTO config VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
               (key, value))


def get_settings(db):
    saved = json.loads(get_config(db, "settings") or "{}")
    return {key: saved.get(key, value) for key, value in DEFAULTS.items()}


# ---------------------------------------------------------------- passwords and sessions

def hash_password(password):
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"{salt.hex()}:{digest.hex()}"


def check_password(password, stored):
    salt, digest = stored.split(":")
    got = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1)
    return hmac.compare_digest(got.hex(), digest)


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def new_session(db):
    now = int(time.time())
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM sessions WHERE expires<?", (now,))
    db.execute("INSERT INTO sessions VALUES(?,?)", (token_hash(token), now + SESSION_SECONDS))
    return token


def is_open(db):
    """True when the owner has turned the password off."""
    return get_config(db, "open") == "1"


def is_home_address(value):
    """True for this machine, a home network or a Tailscale address."""
    try:
        ip = ipaddress.ip_address(value)
    except ValueError:
        return False
    return ip.is_private or ip in ipaddress.ip_network("100.64.0.0/10")


def is_home_name(host):
    """True for the kind of name used at home: an IP address, "hourshelf" or "hourshelf.local"."""
    host = re.sub(r":\d+$", "", host.lower())
    if is_home_address(host) or host == "localhost":
        return True
    return bool(re.fullmatch(r"[a-z][a-z0-9-]*(\.(local|lan|home|internal|home\.arpa))?", host))


class LoginGuard:
    """Slows password guessing: 10 failures in 5 minutes locks sign-in until they age out."""

    def __init__(self):
        self.failures, self.lock = [], threading.Lock()

    def attempt(self, password, stored):
        # The lock is held during hashing on purpose: one guess at a time.
        with self.lock:
            now = time.monotonic()
            self.failures = [t for t in self.failures if now - t < 300]
            if len(self.failures) >= 10:
                raise ApiError(429, "Too many wrong passwords. Wait five minutes, then try again.")
            if check_password(password, stored):
                self.failures.clear()
                return True
            self.failures.append(now)
            return False


guard = LoginGuard()


# ---------------------------------------------------------------- validation

def text(body, key, limit, default=""):
    value = body.get(key, default)
    if not isinstance(value, str):
        raise ApiError(400, f"{key} must be text.")
    value = value.strip()
    if len(value) > limit:
        raise ApiError(400, f"{key} can be at most {limit} characters.")
    return value


def number(value, name, low, high, integer=True):
    ok = isinstance(value, int) or (not integer and isinstance(value, float))
    if isinstance(value, bool) or not ok or not low <= value <= high:
        raise ApiError(400, f"{name} is out of range.")
    return value


def new_password(body):
    value = body.get("password")
    if not isinstance(value, str) or not 8 <= len(value) <= 200:
        raise ApiError(400, "Use a password of at least 8 characters.")
    return value


def activity_ref(db, body):
    pid = number(body.get("activity_id"), "Activity", 1, 2**53)
    if not db.execute("SELECT 1 FROM projects WHERE id=?", (pid,)).fetchone():
        raise ApiError(400, "That activity no longer exists.")
    return pid


def part_ref(db, body, activity_id):
    """A sub-category is optional, but it has to belong to the session's activity."""
    part = body.get("part_id")
    if part is None:
        return None
    number(part, "Sub-category", 1, 2**53)
    if not db.execute("SELECT 1 FROM parts WHERE id=? AND activity_id=?", (part, activity_id)).fetchone():
        raise ApiError(400, "That sub-category no longer exists.")
    return part


ENTRY = "id, description AS note, project_id AS activity_id, part_id, start, end"


def entry_row(db, item_id):
    row = db.execute(f"SELECT {ENTRY} FROM entries WHERE id=?", (item_id,)).fetchone()
    if not row:
        raise ApiError(404, "That session no longer exists. It may have been deleted on another device.")
    return dict(row)


def running(db):
    row = db.execute(f"SELECT {ENTRY} FROM entries WHERE end IS NULL").fetchone()
    return dict(row) if row else None


def stop_running(db, now):
    db.execute("UPDATE entries SET end=MAX(start+1,?) WHERE end IS NULL", (now,))


def find_activity(db, item_id):
    row = db.execute("SELECT * FROM projects WHERE id=?", (item_id,)).fetchone()
    if not row:
        raise ApiError(404, "That activity no longer exists. It may have been deleted on another device.")
    return dict(row)


# ---------------------------------------------------------------- API

def query_int(req, key):
    try:
        value = int(req.query[key][0])
    except (KeyError, ValueError):
        raise ApiError(400, f"{key} is missing or isn't a number.")
    if abs(value) >= 2**53:
        raise ApiError(400, f"{key} is out of range.")
    return value


def api_state(db, req):
    """`week` and `fortnight` are the browser's own starting moments, so its time zone decides."""
    span = {"week": query_int(req, "week"), "fortnight": query_int(req, "fortnight")}
    activities = db.execute("""SELECT p.id, p.name, p.color, p.archived, p.target_hours, p.target_date, p.weekly_hours,
          COALESCE(p.base_hours,0) AS base_hours, COUNT(e.id) AS sessions, MAX(e.start) AS last,
          COALESCE(SUM(e.end-e.start),0) AS logged,
          COALESCE(SUM(CASE WHEN e.start>=:week THEN e.end-e.start END),0) AS week,
          COALESCE(SUM(CASE WHEN e.start>=:fortnight THEN e.end-e.start END),0) AS fortnight
        FROM projects p LEFT JOIN entries e ON e.project_id=p.id AND e.end IS NOT NULL
        GROUP BY p.id ORDER BY p.name COLLATE NOCASE""", span)
    recent = db.execute(f"SELECT {ENTRY} FROM entries WHERE end IS NOT NULL ORDER BY start DESC, id DESC LIMIT 12")
    parts = {}
    for row in db.execute("SELECT id, activity_id, name FROM parts ORDER BY id"):
        parts.setdefault(row["activity_id"], []).append({"id": row["id"], "name": row["name"]})
    return {"now": time.time(), "version": VERSION, "open": is_open(db),
            "settings": get_settings(db), "running": running(db),
            "activities": [{**dict(r), "parts": parts.get(r["id"], [])} for r in activities], "recent": [dict(r) for r in recent]}


def api_entries(db, req):
    where, args = "", []
    for key, test in (("activity", "project_id=?"), ("from", "start>=?")):
        if key in req.query:
            where += f" AND {test}"
            args.append(query_int(req, key))
    rows = db.execute(f"SELECT {ENTRY} FROM entries WHERE end IS NOT NULL {where} ORDER BY start DESC, id DESC", args)
    return {"entries": [dict(r) for r in rows]}


def api_days(db, req):
    """When each session started, to the quarter hour. That's enough to tell the day in any time zone."""
    rows = db.execute("SELECT DISTINCT start/900*900 AS start FROM entries WHERE end IS NOT NULL ORDER BY start")
    return {"starts": [row["start"] for row in rows]}


def api_timer_start(db, req):
    pid = activity_ref(db, req.body)
    part = part_ref(db, req.body, pid)
    now = int(time.time())
    stop_running(db, now)
    db.execute("INSERT INTO entries(project_id,part_id,start) VALUES(?,?,?)", (pid, part, now))
    return {"running": running(db)}


def api_timer_stop(db, req):
    """Stops the timer now, or as if it had been stopped after `seconds`. It can get a note, too."""
    current, now = running(db), int(time.time())
    if current:
        end = now
        if "seconds" in req.body:
            longest = max(1, now - current["start"])
            if number(req.body["seconds"], "Time spent", 1, MAX_TIME) > longest:
                raise ApiError(400, "That's longer than the timer has been running.")
            end = current["start"] + req.body["seconds"]
        db.execute("UPDATE entries SET description=? WHERE id=?",
                   (text(req.body, "note", 1000, current["note"]), current["id"]))
        stop_running(db, end)
        current = entry_row(db, current["id"])
    return {"entry": current}


def entry_times(start, end):
    number(start, "Date", 0, MAX_TIME)
    number(end, "Time spent", 0, MAX_TIME)
    if not 0 < end - start <= 7 * 86400:
        raise ApiError(400, "Enter how much time you spent.")


def api_entry_create(db, req):
    start, end = req.body.get("start"), req.body.get("end")
    entry_times(start, end)
    pid = activity_ref(db, req.body)
    cur = db.execute("INSERT INTO entries(description,project_id,part_id,start,end) VALUES(?,?,?,?,?)",
                     (text(req.body, "note", 1000), pid, part_ref(db, req.body, pid), start, end))
    return {"entry": entry_row(db, cur.lastrowid)}


def api_entry_update(db, req, item_id):
    item = entry_row(db, item_id)
    if item["end"] is None:
        raise ApiError(409, "Stop the timer before editing this session.")
    if "note" in req.body:
        item["note"] = text(req.body, "note", 1000)
    if "activity_id" in req.body:
        activity = activity_ref(db, req.body)
        if activity != item["activity_id"]:
            item["activity_id"], item["part_id"] = activity, None
    if "part_id" in req.body:
        item["part_id"] = part_ref(db, req.body, item["activity_id"])
    if "start" in req.body or "end" in req.body:
        item["start"] = req.body.get("start", item["start"])
        item["end"] = req.body.get("end", item["end"])
        entry_times(item["start"], item["end"])
    db.execute("UPDATE entries SET description=:note,project_id=:activity_id,part_id=:part_id,"
               "start=:start,end=:end WHERE id=:id", item)
    return {"entry": item}


def api_entry_delete(db, req, item_id):
    entry_row(db, item_id)
    db.execute("DELETE FROM entries WHERE id=?", (item_id,))
    return {}


def activity_fields(body, item):
    if "name" in body:
        item["name"] = text(body, "name", 80)
    if not item.get("name"):
        raise ApiError(400, "Give the activity a name.")
    if "color" in body:
        item["color"] = number(body["color"], "Color", 1, 8)
    for key, label, high in (("target_hours", "Total goal", 1_000_000), ("weekly_hours", "Weekly goal", 168),
                             ("base_hours", "Hours already put in", 1_000_000)):
        if key in body:
            item[key] = None if body[key] is None else number(body[key], label, 0, high, integer=False)
    if "target_date" in body:
        value = body["target_date"]
        try:
            # Checked by hand first: some Python versions accept other ways of writing a date.
            ok = value is None or (re.fullmatch(r"\d{4}-\d{2}-\d{2}", value) and date.fromisoformat(value))
        except (TypeError, ValueError):
            ok = False
        if not ok:
            raise ApiError(400, "Finish by must be a date.")
        item["target_date"] = value
    if "archived" in body:
        item["archived"] = 1 if body["archived"] else 0
    return item


def save_parts(db, body, activity_id):
    """Makes the sub-categories match the list sent. Sessions in a removed one keep their time."""
    if "parts" not in body:
        return
    wanted, names = body["parts"], set()
    if not isinstance(wanted, list) or len(wanted) > 30 or not all(isinstance(p, dict) for p in wanted):
        raise ApiError(400, "An activity can have up to 30 sub-categories.")
    have = {row["id"] for row in db.execute("SELECT id FROM parts WHERE activity_id=?", (activity_id,))}
    keep = []
    for part in wanted:
        name = text(part, "name", 60)
        if not name:
            raise ApiError(400, "Give each sub-category a name.")
        if name.casefold() in names:
            raise ApiError(400, f"There are two sub-categories called {name}.")
        names.add(name.casefold())
        if part.get("id") is not None and part["id"] not in have:
            raise ApiError(400, "One of these sub-categories was removed on another device. Close this and try again.")
        keep.append((part.get("id"), name))
    for part_id in have - {part_id for part_id, _ in keep}:
        db.execute("DELETE FROM parts WHERE id=?", (part_id,))
    for part_id, name in keep:
        if part_id is None:
            db.execute("INSERT INTO parts(activity_id,name) VALUES(?,?)", (activity_id, name))
        else:
            db.execute("UPDATE parts SET name=? WHERE id=?", (name, part_id))


def api_activity_create(db, req):
    item = activity_fields(req.body, {"color": 1, "target_hours": None, "target_date": None, "weekly_hours": None,
                                      "base_hours": None, "archived": 0})
    cur = db.execute("INSERT INTO projects(name,color,target_hours,target_date,weekly_hours,base_hours,archived)"
                     " VALUES(:name,:color,:target_hours,:target_date,:weekly_hours,:base_hours,:archived)", item)
    activity_id = cur.lastrowid
    save_parts(db, req.body, activity_id)
    return {"id": activity_id}


def api_activity_update(db, req, item_id):
    item = activity_fields(req.body, find_activity(db, item_id))
    db.execute("UPDATE projects SET name=:name,color=:color,target_hours=:target_hours,target_date=:target_date,"
               "weekly_hours=:weekly_hours,base_hours=:base_hours,archived=:archived WHERE id=:id", item)
    save_parts(db, req.body, item_id)
    return {"id": item_id}


def api_activity_delete(db, req, item_id):
    find_activity(db, item_id)
    count = db.execute("SELECT COUNT(*) FROM entries WHERE project_id=?", (item_id,)).fetchone()[0]
    if count and req.body.get("sessions") != count:  # the browser must confirm the exact number
        raise ApiError(409, f"This would also delete {count} logged sessions.")
    db.execute("DELETE FROM entries WHERE project_id=?", (item_id,))
    db.execute("DELETE FROM projects WHERE id=?", (item_id,))
    return {}


def api_settings(db, req):
    s, b = get_settings(db), req.body
    for key, allowed in (("week_start", (0, 1, 6)), ("theme", ("auto", "light", "dark")),
                         ("timer_hours", (0, 2, 3, 4, 6, 8))):
        if key in b:
            if b[key] not in allowed:
                raise ApiError(400, f"{key} isn't one of the choices.")
            s[key] = b[key]
    if "seen_week" in b:  # the newest weekly summary that has been opened, so every device knows
        if not isinstance(b["seen_week"], str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", b["seen_week"]):
            raise ApiError(400, "seen_week must be a date.")
        s["seen_week"] = b["seen_week"]
    if "timer_seen" in b:  # when someone last said the timer should keep going
        s["timer_seen"] = number(b["timer_seen"], "timer_seen", 0, MAX_TIME)
    set_config(db, "settings", json.dumps(s))
    return {"settings": s}


def api_password(db, req):
    current = req.body.get("current")
    if not isinstance(current, str) or not guard.attempt(current, get_config(db, "password")):
        raise ApiError(403, "The current password is wrong.")
    set_config(db, "password", hash_password(new_password(req.body)))
    db.execute("DELETE FROM sessions")  # signs out every other device
    req.set_cookie(new_session(db))
    return {}


def api_access(db, req):
    """Turns the password on or off. Both directions need the current one."""
    ask = req.body.get("ask_password")
    if not isinstance(ask, bool):
        raise ApiError(400, "Choose whether to ask for the password.")
    current = req.body.get("current")
    if not isinstance(current, str) or not guard.attempt(current, get_config(db, "password")):
        raise ApiError(403, "The current password is wrong.")
    set_config(db, "open", "0" if ask else "1")
    if not req.signed_in(db):
        req.set_cookie(new_session(db))  # so turning it back on doesn't lock this device out
    return {}


def api_logout(db, req):
    db.execute("DELETE FROM sessions WHERE token_hash=?", (token_hash(req.token()),))
    req.set_cookie("", 0)
    return {}


def api_setup(db, req):
    if get_config(db, "password"):
        raise ApiError(409, "Hourshelf is already set up. Sign in instead.")
    set_config(db, "password", hash_password(new_password(req.body)))
    req.set_cookie(new_session(db))
    return {}


def api_status(db, req):
    return {"setup": bool(get_config(db, "password")), "authed": req.authed(db)}


ROUTES = [(m, re.compile(p), f) for m, p, f in [
    ("GET", r"/api/state", api_state),
    ("GET", r"/api/entries", api_entries),
    ("GET", r"/api/days", api_days),
    ("POST", r"/api/entries", api_entry_create),
    ("PATCH", r"/api/entries/(\d{1,15})", api_entry_update),
    ("DELETE", r"/api/entries/(\d{1,15})", api_entry_delete),
    ("POST", r"/api/timer/start", api_timer_start),
    ("POST", r"/api/timer/stop", api_timer_stop),
    ("POST", r"/api/activities", api_activity_create),
    ("PATCH", r"/api/activities/(\d{1,15})", api_activity_update),
    ("DELETE", r"/api/activities/(\d{1,15})", api_activity_delete),
    ("PATCH", r"/api/settings", api_settings),
    ("POST", r"/api/password", api_password),
    ("POST", r"/api/access", api_access),
    ("POST", r"/api/logout", api_logout),
]]
PUBLIC = {("GET", "/api/status"): api_status, ("POST", "/api/setup"): api_setup}


# ---------------------------------------------------------------- HTTP

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "Hourshelf"
    sys_version = ""
    timeout = 60

    def log_message(self, fmt, *args):
        pass

    def token(self):
        match = re.search(r"(?:^|;\s*)(?:hourshelf|dayline)=([\w-]+)", self.headers.get("Cookie", ""))
        return match.group(1) if match else ""

    def authed(self, db):
        return self.signed_in(db) or (is_open(db) and self.from_home())

    def from_home(self):
        """With the password off, only visits that look like the home network get straight in.

        Checking the name blocks other websites that point their own address at this server.
        Checking the sender and proxy headers keeps the password on if it's put on the internet.
        """
        proxied = any(self.headers.get(h) for h in ("X-Forwarded-For", "X-Forwarded-Proto", "Forwarded", "Via"))
        return (not proxied and is_home_address(self.client_address[0])
                and is_home_name(self.headers.get("Host", "")))

    def signed_in(self, db):
        return bool(db.execute("SELECT 1 FROM sessions WHERE token_hash=? AND expires>?",
                               (token_hash(self.token()), int(time.time()))).fetchone())

    def set_cookie(self, token, age=SESSION_SECONDS):
        secure = "; Secure" if self.headers.get("X-Forwarded-Proto") == "https" else ""
        self.cookie = f"hourshelf={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={age}{secure}"

    def send(self, status, body, ctype="application/json", extra=()):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                         "object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
        if self.cookie:
            self.send_header("Set-Cookie", self.cookie)
        for key, value in extra:
            self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_json(self, status, data):
        self.send(status, json.dumps(data).encode(), extra=[("Cache-Control", "no-store")])

    def read_body(self):
        if self.headers.get("Transfer-Encoding"):
            self.close_connection = True
            raise ApiError(411, "Send a Content-Length.")
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = -1
        if not 0 <= length <= MAX_BODY:
            self.close_connection = True
            raise ApiError(413, "That request is too large.")
        raw = self.rfile.read(length)
        if self.command in ("GET", "HEAD"):
            return {}
        # Requiring JSON means another website can't submit a plain form to this API.
        if not self.headers.get("Content-Type", "").startswith("application/json"):
            raise ApiError(415, "Send JSON.")
        try:
            body = json.loads(raw or b"{}")
        except ValueError:
            raise ApiError(400, "That isn't valid JSON.")
        if not isinstance(body, dict):
            raise ApiError(400, "Send a JSON object.")
        return body

    def handle_request(self):
        self.cookie = None
        try:
            url = urlsplit(self.path)
            self.query = parse_qs(url.query)
            self.body = self.read_body()
            if url.path == "/healthz":
                with database() as db:
                    db.execute("SELECT 1 FROM config LIMIT 1")
                return self.send_json(200, {"ok": True, "version": VERSION})
            if url.path.startswith("/api/"):
                return self.api(url.path)
            if self.command not in ("GET", "HEAD"):
                raise ApiError(405, "Not allowed.")
            self.static(url.path)
        except ApiError as err:
            self.cookie = None
            self.send_json(err.status, {"error": err.message})
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            self.close_connection = True
        except Exception as err:
            print(f"Error on {self.command} {self.path.split('?')[0]}: {err!r}", file=sys.stderr, flush=True)
            self.close_connection = True
            self.cookie = None
            self.send_json(500, {"error": "The server hit a problem. Check its log for details."})

    do_GET = do_HEAD = do_POST = do_PATCH = do_DELETE = handle_request

    def api(self, path):
        method = "GET" if self.command == "HEAD" else self.command
        if (method, path) == ("POST", "/api/login"):
            return self.login()
        if (method, path) == ("GET", "/api/backup"):
            return self.backup()
        if (method, path) in PUBLIC:
            with database() as db:
                result = PUBLIC[method, path](db, self)
            return self.send_json(200, result)
        with database() as db:
            if not self.authed(db):
                raise ApiError(401, "Sign in to continue.")
            for verb, pattern, func in ROUTES:
                match = pattern.fullmatch(path)
                if verb == method and match:
                    result = func(db, self, *map(int, match.groups()))
                    break
            else:
                raise ApiError(404, "Not found.")
        self.send_json(200, result)

    def login(self):
        with database() as db:
            stored = get_config(db, "password")
        if not stored:
            raise ApiError(409, "Create a password first.")
        password = self.body.get("password")
        if not isinstance(password, str) or not guard.attempt(password[:1000], stored):
            raise ApiError(401, "That password is wrong.")
        with database() as db:
            self.set_cookie(new_session(db))
        self.send_json(200, {})

    def backup(self):
        with database() as db:
            if not self.authed(db):
                raise ApiError(401, "Sign in to continue.")
            signed_in = self.signed_in(db)
        with tempfile.TemporaryDirectory(dir=DATA) as folder:
            path = Path(folder) / "backup.db"
            source, copy = sqlite3.connect(DB_PATH), sqlite3.connect(path)
            try:
                source.backup(copy)
                copy.execute("DELETE FROM sessions")
                if not signed_in:  # don't hand the scrambled password to a visitor
                    copy.execute("DELETE FROM config WHERE key IN ('password','open')")
                copy.commit()
                copy.execute("PRAGMA journal_mode=DELETE")
                copy.execute("VACUUM")
            finally:
                source.close()
                copy.close()
            data = path.read_bytes()
        name = time.strftime("hourshelf-backup-%Y-%m-%d.db")
        self.send(200, data, "application/vnd.sqlite3", [
            ("Content-Disposition", f'attachment; filename="{name}"'), ("Cache-Control", "no-store")])

    def static(self, path):
        name = "index.html" if path == "/" else path.lstrip("/")
        files = {str(p.relative_to(STATIC)): p for p in STATIC.rglob("*") if p.is_file()}
        if name not in files:  # an exact match against real files, so no path tricks
            raise ApiError(404, "Not found.")
        data = files[name].read_bytes()
        etag = f'"{hashlib.sha256(data).hexdigest()[:20]}"'
        cache = [("ETag", etag), ("Cache-Control", "no-cache")]
        if self.headers.get("If-None-Match") == etag:
            return self.send(304, b"", extra=cache)
        ctype = {".js": "text/javascript", ".woff2": "font/woff2",
                 ".webmanifest": "application/manifest+json"}.get(
            Path(name).suffix) or mimetypes.guess_type(name)[0] or "application/octet-stream"
        if ctype.startswith("text/"):
            ctype += "; charset=utf-8"
        self.send(200, data, ctype, cache)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 64

    def handle_error(self, request, client_address):
        pass  # dropped connections


def reset_password():
    password = getpass.getpass("New password (at least 8 characters): ")
    if len(password) < 8:
        sys.exit("That password is too short. Nothing was changed.")
    if getpass.getpass("Type it again: ") != password:
        sys.exit("The two passwords don't match. Nothing was changed.")
    with database() as db:
        set_config(db, "password", hash_password(password))
        db.execute("DELETE FROM sessions")
    print("Password changed. Every device has been signed out.")


def main():
    init_db()
    if sys.argv[1:] == ["reset-password"]:
        return reset_password()
    if sys.argv[1:]:
        sys.exit(__doc__)
    print(f"Hourshelf {VERSION} on http://{HOST}:{PORT}, data in {DATA}", flush=True)
    try:
        Server((HOST, PORT), Handler).serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
