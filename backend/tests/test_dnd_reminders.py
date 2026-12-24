"""🔕 Do Not Disturb + ⏰ reminders. Network nahi."""
import time
from datetime import timedelta

import brain
import clock
import consent
import daily
import live
import reminders
from test_companion import new_user


def test_dnd_on_off_and_expiry(monkeypatch):
    with new_user():
        assert clock.dnd_until() == 0
        assert 3500 < clock.set_dnd(60) - time.time() <= 3600
        s = daily.api_status()
        assert s["quiet"] and s["dnd_until"] and s["auto"] is None
        with new_user():
            assert clock.dnd_until() == 0  # sirf mera
        now = time.time()
        monkeypatch.setattr(clock.time, "time", lambda: now + 3700)
        assert clock.dnd_until() == 0


def test_dnd_does_not_dim_the_screen(monkeypatch):
    with new_user():
        noon = clock.now().replace(hour=12, minute=0)
        monkeypatch.setattr(clock, "now", lambda: noon)
        clock.set_dnd(-1)
        s = daily.api_status()
        assert s["quiet"] and not s["night_theme"]


def test_dnd_by_voice():
    with new_user():
        a = consent.action("dnd_on", "45")
        assert a["action"] == "dnd_on" and 2600 < a["until"] - time.time() <= 2700
        assert consent.action("dnd_on", "0")["until"] == clock.DND_FOREVER
        assert consent.action("dnd_off", "")["until"] == 0 and clock.dnd_until() == 0


def _t(**kw):
    return (clock.now() + timedelta(**kw)).strftime("%Y-%m-%d %H:%M")


def test_reminder_add_done_delete_private():
    with new_user():
        r = reminders.add_spoken("Dawai leni hai", _t(days=1), None)
        assert r["ok"] and r["when"].startswith("tomorrow")
        assert "Dawai" in reminders.context()
        with new_user():
            assert reminders.upcoming() == [] and not reminders.delete(r["id"])
        assert reminders.done(r["id"], r["at"]) and reminders.upcoming() == []


def test_reminder_bad_time():
    with new_user():
        assert "error" in reminders.add_spoken("x", _t(hours=-2))
        assert "error" in reminders.add_spoken("x", "kal subah")
        assert "error" in reminders.add_spoken("", _t(hours=2))
        assert reminders.add_spoken("chai", None, None, 10)["ok"]


def test_daily_reminder_moves_once_even_if_two_devices_ring():
    with new_user():
        r = reminders.add_spoken("Paani", _t(hours=1), "daily")
        reminders.done(r["id"], r["at"])
        reminders.done(r["id"], r["at"])
        assert abs(reminders.upcoming()[0]["at"] - r["at"] - 86400) < 3700
        alarms = reminders.api_alarms()["alarms"]
        assert 6 <= len(alarms) <= 7 and alarms == sorted(alarms, key=lambda a: a["at"])


def test_weekdays_skip_weekend():
    with new_user():
        r = reminders.add_spoken("Class", _t(hours=1), "weekdays")
        at = r["at"]
        for _ in range(8):
            assert clock.datetime.fromtimestamp(at, reminders._tz()).weekday() < 5
            at = reminders._next(at, "weekdays")


def test_chat_reminder_puts_real_time_in_reply():
    with new_user():
        out = {"reply": "Done!", "play_music": True, "play_favourites": False, "reminder": {"text": "Call Maa", "in_minutes": 30}}
        brain._apply_reminder(out)
        assert out["reminders_changed"] and "Call Maa: to" in out["reply"] and not out["play_music"]
        out = {"reply": "Sure", "reminder": {"text": "Call Maa"}}
        brain._apply_reminder(out)
        assert out["reply"] == "When should I remind you?"


def test_live_has_the_tools():
    names = {f.name for f in live.TOOLS[0].function_declarations}
    assert {"set_reminder", "cancel_reminder"} <= names


def test_har_roz_is_daily_even_if_the_model_forgets():
    with new_user():
        for said, want in (("har roz 7 baje paani", "daily"), ("kal 7 baje dawai", "none")):
            out = {"reply": "ok", "reminder": {"text": said, "in_minutes": 60, "repeat": "none"}}
            brain._apply_reminder(out, said)
        assert sorted(r["repeat"] for r in reminders.upcoming()) == ["daily", "none"]
