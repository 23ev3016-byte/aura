"""📈 Mood history: din user ke time zone se, 3 group, sirf apna data."""
import time
import uuid
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

import clock
import main  # noqa: F401  (saari tables ban jaayein)
import db
import moodlog


@pytest.fixture()
def user(monkeypatch):
    with db._conn() as con:
        u = con.execute("INSERT INTO users (name, created_at) VALUES (?,?)", (f"m-{uuid.uuid4().hex[:6]}", time.time())).lastrowid
    t = db.set_user(u)
    fixed = datetime(2026, 12, 20, 21, 0, tzinfo=ZoneInfo("Asia/Kolkata"))
    monkeypatch.setattr(clock, "now", lambda: fixed)
    monkeypatch.setattr(moodlog, "now", lambda: fixed)
    yield u
    db.reset_user(t)


def ts(y, m, d, h, mi=0):
    return datetime(y, m, d, h, mi, tzinfo=ZoneInfo("Asia/Kolkata")).timestamp()


def add_play(u, mood, t):
    with db._conn() as con:
        con.execute("INSERT INTO plays (video_id, title, mood, started_at, user_id) VALUES ('v','t',?,?,?)", (mood, t, u))


def test_groups_and_days(user):
    add_play(user, "happy", ts(2026, 12, 20, 10))
    add_play(user, "sad", ts(2026, 12, 20, 11))
    add_play(user, "fear", ts(2026, 12, 19, 23, 30))  # IST mein 19 Dec
    add_play(user, "neutral", ts(2026, 12, 1, 10))     # 14 din se pehle → bahar
    h = moodlog.history(14)
    assert len(h["days"]) == 14 and h["days"][-1]["day"] == "2026-12-20"
    d20 = h["days"][-1]
    d19 = h["days"][-2]
    assert (d20["khush"], d20["shaant"], d20["bhaari"]) == (1, 0, 1)
    assert d19["bhaari"] == 1 and d19["day"] == "2026-12-19"
    assert h["total"] == 3 and h["heavy_days"] == 1


def test_other_users_not_counted(user):
    with db._conn() as con:
        other = con.execute("INSERT INTO users (name, created_at) VALUES ('o',?)", (time.time(),)).lastrowid
    add_play(other, "sad", ts(2026, 12, 20, 10))
    assert moodlog.history(7)["total"] == 0


def test_empty_is_fine(user):
    h = moodlog.history(7)
    assert h["total"] == 0 and h["top_mood"] is None and h["share"]["khush"] == 0
