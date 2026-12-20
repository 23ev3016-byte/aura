"""🌅🌙 Step 3: Morning / Night — user ka apna waqt, settings, auto-start, DND, aur Live na chale toh fallback.
Waqt nakli (clock.now monkeypatch) — koi asli network call nahi."""
import time
import uuid
from contextlib import contextmanager
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

import clock
import daily
import db
import main
import memory
import users

client = TestClient(main.app)
IST = ZoneInfo("Asia/Kolkata")


def make_user(name: str) -> int:
    with db._conn() as con:
        return con.execute(
            "INSERT INTO users (google_sub, email, name, created_at) VALUES (?,?,?,?)",
            (f"sub-{name}-{uuid.uuid4().hex}", f"{name}@example.com", name, time.time()),
        ).lastrowid


def auth(user_id: int) -> dict:
    return {"Authorization": f"Bearer {users.make_token(user_id)}"}


@contextmanager
def as_user(user_id: int):
    t = db.set_user(user_id)
    try:
        yield
    finally:
        db.reset_user(t)


@pytest.fixture
def at(monkeypatch):
    """at("07:10") / at("01:30", day=21) → us waqt ka 'abhi'."""
    def set_time(hhmm: str, day: int = 20):
        h, m = map(int, hhmm.split(":"))
        monkeypatch.setattr(clock, "now", lambda: datetime(2026, 12, day, h, m, tzinfo=IST))
    return set_time


# ---------- ⚙️ Settings ----------

def test_settings_defaults_and_save():
    u = make_user("set1")
    assert client.get("/api/daily/settings", headers=auth(u)).json() == clock.DEFAULTS
    r = client.put("/api/daily/settings", headers=auth(u), json={"morning_time": "06:15", "auto_start": True})
    assert r.status_code == 200 and r.json()["morning_time"] == "06:15" and r.json()["auto_start"] is True
    assert client.get("/api/daily/settings", headers=auth(u)).json()["night_time"] == "22:30"  # baaki wahi


@pytest.mark.parametrize("body", [{"morning_time": "7am"}, {"night_time": "25:00"}, {"tz": "Mars/Base"}])
def test_bad_settings_rejected(body):
    u = make_user("set2")
    assert client.put("/api/daily/settings", headers=auth(u), json=body).status_code == 400


def test_settings_are_per_user():
    a, b = make_user("set3"), make_user("set4")
    client.put("/api/daily/settings", headers=auth(a), json={"morning_time": "05:00"})
    assert client.get("/api/daily/settings", headers=auth(b)).json()["morning_time"] == "07:00"


def test_browser_timezone_is_saved_and_used():
    u = make_user("tz1")
    client.get("/api/daily/status?tz=America/New_York", headers=auth(u))
    with as_user(u):
        assert clock.get_settings()["tz"] == "America/New_York"
        assert clock.now().utcoffset() != datetime.now(IST).utcoffset()
    client.get("/api/daily/status?tz=Not/AZone", headers=auth(u))  # galat tz chupchaap ignore
    with as_user(u):
        assert clock.get_settings()["tz"] == "America/New_York"


# ---------- ⏰ Slot, card, auto-start ----------

def status(u):
    return client.get("/api/daily/status", headers=auth(u)).json()


def test_morning_card_and_auto_start(at):
    u = make_user("slot1")
    at("07:10")
    s = status(u)
    assert (s["slot"], s["suggest"], s["auto"]) == ("morning", "morning", None)  # auto-start off by default
    client.put("/api/daily/settings", headers=auth(u), json={"auto_start": True})
    assert status(u)["auto"] == "morning"
    at("08:30")  # 1.5 ghante baad: card haan, apne aap shuru nahi
    s = status(u)
    assert (s["suggest"], s["auto"]) == ("morning", None)
    at("11:30")
    assert status(u)["slot"] is None
    at("15:00")
    assert status(u)["suggest"] is None


def test_custom_morning_time(at):
    u = make_user("slot2")
    client.put("/api/daily/settings", headers=auth(u), json={"morning_time": "09:00"})
    at("08:00")
    assert status(u)["slot"] is None
    at("09:05")
    assert status(u)["slot"] == "morning"


def test_night_after_midnight_counts_as_previous_night(at):
    u = make_user("slot3")
    at("22:45")
    assert status(u)["suggest"] == "night"
    at("01:30", day=21)
    assert status(u)["slot"] == "night"
    with as_user(u):
        daily.mark_done("night")  # 21 Dec raat 1:30 = 20 Dec ki raat
    at("23:00", day=20)
    assert status(u)["suggest"] is None
    at("04:00", day=21)
    assert status(u)["slot"] is None


def test_skip_hides_card_for_today(at):
    u = make_user("slot4")
    at("07:10")
    client.post("/api/daily/morning/skip", headers=auth(u))
    assert status(u)["suggest"] is None
    at("07:10", day=21)
    assert status(u)["suggest"] == "morning"  # agle din phir


def test_quiet_hours_and_night_theme(at):
    u = make_user("q1")
    at("23:30")
    s = status(u)
    assert s["quiet"] and s["night_theme"]
    at("12:00")
    s = status(u)
    assert not s["quiet"] and not s["night_theme"]
    client.put("/api/daily/settings", headers=auth(u), json={"quiet_from": "21:00", "quiet_until": "08:00"})
    at("07:30")
    assert status(u)["quiet"]


@pytest.mark.parametrize("t,start,end,inside", [
    (600, 540, 780, True), (500, 540, 780, False),          # 9:00–13:00
    (1400, 1380, 360, True), (100, 1380, 360, True), (400, 1380, 360, False),  # 23:00–06:00 (raat 12 ke paar)
])
def test_in_window(t, start, end, inside):
    assert clock.in_window(t, start, end) is inside


# ---------- 🛟 Fallback briefing (Live na chale) ----------

@pytest.fixture
def offline_world(monkeypatch):
    async def news(n=6):
        return ["Badi khabar ek (Source)", "Khabar do (Source)", "Khabar teen (Source)"]

    async def weather(lat, lon, which):
        return "clear sky, 12–24°C, rain chance 0%"
    monkeypatch.setattr(daily, "get_news", news)
    monkeypatch.setattr(daily, "get_weather", weather)


def test_fallback_template_when_gemini_down(at, offline_world, monkeypatch):
    monkeypatch.setattr(daily, "_ai_script", lambda d: None)
    u = make_user("fb1")
    at("07:10")
    with as_user(u):
        memory.add_fact("profile", "User's name is Riya")
        memory.add_fact("events", "Maths exam", "2026-12-20")
    r = client.post("/api/daily/morning/fallback", headers=auth(u), json={"lat": 28.6, "lon": 77.2})
    j = r.json()
    assert r.status_code == 200 and j["source"] == "template"
    assert "Riya" in j["say"] and "Maths exam" in j["say"] and "clear sky" in j["say"] and "Badi khabar ek" in j["say"]
    assert j["song_query"] and j["sleep_minutes"] == 0
    assert status(u)["suggest"] is None  # aaj ki morning ho gayi


def test_fallback_uses_ai_script_and_plays_clip(at, offline_world, monkeypatch):
    monkeypatch.setattr(daily, "_ai_script", lambda d: {"say": "Good night yaar!", "song_query": "sleep songs"})
    u = make_user("fb2")
    with db._conn() as con:
        nid = con.execute(
            "INSERT INTO voice_notes (from_name, occasion, file, transcript, created_at, user_id) VALUES (?,?,?,?,?,?)",
            ("Mummy", "night", "x.ogg", "so jao beta", time.time(), u),
        ).lastrowid
    at("22:45")
    j = client.post("/api/daily/night/fallback", headers=auth(u), json={}).json()
    assert (j["source"], j["say"], j["sleep_minutes"]) == ("ai", "Good night yaar!", 30)
    assert j["clip"]["id"] == nid
    with as_user(u):
        assert db._conn().execute("SELECT play_count FROM voice_notes WHERE id=?", (nid,)).fetchone()[0] == 1


def test_fallback_marks_checkins_and_reminders(at, offline_world, monkeypatch):
    monkeypatch.setattr(daily, "_ai_script", lambda d: None)
    u = make_user("fb3")
    with as_user(u):
        fid = memory.add_fact("events", "TCS interview", "2026-12-18")
        cid = memory.add_contact("Papa", "father", "9876543210", remind_days=1)["id"]
    with db._conn() as con:
        con.execute("UPDATE contacts SET created_at = created_at - 3*86400 WHERE id=?", (cid,))
    at("07:10")
    j = client.post("/api/daily/morning/fallback", headers=auth(u), json={}).json()
    assert "TCS interview" in j["say"] and "Papa" in j["say"]
    with as_user(u):
        assert memory.due_checkins() == []      # ek hi baar poochha
        assert memory.due_calls() == []         # aaj dobara reminder nahi


def test_template_never_empty():
    for kind in daily.KINDS:
        d = {"kind": kind, "name": None, "due": [], "calls": [], "fresh": [], "news": [], "events": [],
             "weather": None, "clip": None}
        out = daily.template_script(d)
        assert out["say"].strip() and out["song_query"].strip()


def test_fallback_bad_kind():
    u = make_user("fb4")
    assert client.post("/api/daily/lunch/fallback", headers=auth(u), json={}).status_code == 400
