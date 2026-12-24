"""⏰ Reminders: "kal 8 baje dawai yaad dilana". Waqt par web app card dikhati hai, Android app band ho tab bhi notification aata hai.

Waqt user ke shehar ka (clock.py), database mein epoch. Phone apne alarm khud lagata hai (/api/reminders/alarms),
isliye us waqt internet na ho tab bhi yaad dilayega.
"""
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import clock
from db import _conn, uid

router = APIRouter()
REPEATS = ("none", "daily", "weekdays", "weekly")
MAX_OPEN = 50
MISSED_SEC = 12 * 3600  # itni der purana bhi "reh gaya" bata do
AHEAD_DAYS = 7          # phone itne din ke alarm pehle se laga leta hai


def init_reminders() -> None:
    with _conn() as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS reminders (
                id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, text TEXT NOT NULL,
                at REAL NOT NULL, repeat TEXT NOT NULL DEFAULT 'none', created_at REAL NOT NULL)""")
        con.execute("CREATE INDEX IF NOT EXISTS idx_reminders_user ON reminders(user_id, at)")


def _tz() -> ZoneInfo:
    return ZoneInfo(clock.get_settings()["tz"])


def _next(at: float, repeat: str) -> float:
    """Agli baari, usi ghadi ke time par (user ke shehar mein)."""
    d = datetime.fromtimestamp(at, _tz())
    d += timedelta(days=7 if repeat == "weekly" else 1)
    while repeat == "weekdays" and d.weekday() > 4:
        d += timedelta(days=1)
    return d.timestamp()


def spoken_time(at: float) -> str:
    d = datetime.fromtimestamp(at, _tz())
    days = (d.date() - clock.now().date()).days
    day = {0: "today", 1: "tomorrow"}.get(days, f"{d.strftime('%a')} {d.day} {d.strftime('%b')}")
    return f"{day} {d.strftime('%I:%M %p').lstrip('0')}"


def add(text: str, at: float, repeat: str = "none") -> dict:
    text, repeat = " ".join((text or "").split())[:200], repeat if repeat in REPEATS else "none"
    if not text:
        return {"error": "What should I remind you about?"}
    if repeat == "weekdays" and datetime.fromtimestamp(at, _tz()).weekday() > 4:
        at = _next(at, repeat)
    while repeat != "none" and at <= time.time():
        at = _next(at, repeat)
    if at <= time.time() - 30:
        return {"error": "That time has already passed. Ask for a new time."}
    if at > time.time() + 366 * 86400:
        return {"error": "That is more than a year away."}
    with _conn() as con:
        if con.execute("SELECT COUNT(*) FROM reminders WHERE user_id=?", (uid(),)).fetchone()[0] >= MAX_OPEN:
            return {"error": f"You already have {MAX_OPEN} reminders. Delete a few first."}
        same = con.execute("SELECT id FROM reminders WHERE user_id=? AND text=? AND at=?", (uid(), text, at)).fetchone()
        rid = same["id"] if same else con.execute(
            "INSERT INTO reminders (user_id, text, at, repeat, created_at) VALUES (?,?,?,?,?)",
            (uid(), text, at, repeat, time.time())).lastrowid
    return {"ok": True, "id": rid, "text": text, "at": at, "repeat": repeat, "when": spoken_time(at)}


def add_spoken(text: str, when: str | None, repeat: str | None = None, in_minutes=None) -> dict:
    """Gemini se: when = "2026-12-25 08:00" (user ke shehar ka waqt) ya in_minutes = 10."""
    try:
        if in_minutes and int(in_minutes) > 0:
            at = time.time() + int(in_minutes) * 60
        else:
            at = datetime.strptime((when or "").replace("T", " ").strip()[:16], "%Y-%m-%d %H:%M").replace(tzinfo=_tz()).timestamp()
    except (ValueError, TypeError, OverflowError):
        return {"error": "No clear time. Ask when to remind them."}
    return add(text, at, repeat or "none")


def upcoming() -> list[dict]:
    with _conn() as con:
        con.execute("DELETE FROM reminders WHERE user_id=? AND repeat='none' AND at<?", (uid(), time.time() - MISSED_SEC))
        rows = [dict(r) for r in con.execute("SELECT id, text, at, repeat FROM reminders WHERE user_id=? ORDER BY at", (uid(),))]
        for r in rows:  # roz wala bahut purana ho gaya (app band thi) → agli baari par le aao
            if r["repeat"] != "none" and r["at"] < time.time() - MISSED_SEC:
                while r["at"] < time.time():
                    r["at"] = _next(r["at"], r["repeat"])
                con.execute("UPDATE reminders SET at=? WHERE id=?", (r["at"], r["id"]))
    return sorted(rows, key=lambda r: r["at"])


def done(rid: int, at: float | None = None) -> bool:
    """Yaad dila diya. at = kis waqt wala: phone aur laptop dono bolein toh roz wala ek hi baar aage badhe."""
    with _conn() as con:
        r = con.execute("SELECT * FROM reminders WHERE id=? AND user_id=?", (rid, uid())).fetchone()
        if not r:
            return False
        if at is not None and abs(r["at"] - at) > 1:
            return True
        if r["repeat"] == "none":
            con.execute("DELETE FROM reminders WHERE id=?", (rid,))
        else:
            n = _next(r["at"], r["repeat"])
            while n <= time.time():
                n = _next(n, r["repeat"])
            con.execute("UPDATE reminders SET at=? WHERE id=?", (n, rid))
    return True


def delete(rid: int) -> bool:
    with _conn() as con:
        return con.execute("DELETE FROM reminders WHERE id=? AND user_id=?", (rid, uid())).rowcount > 0


def context() -> str:
    """Aura ke prompt ke liye."""
    rows = upcoming()[:15]
    if not rows:
        return "REMINDERS: none set."
    return "REMINDERS (id, time, text):\n" + "\n".join(
        f"  [#{r['id']}] {spoken_time(r['at'])}{'' if r['repeat'] == 'none' else ' (' + r['repeat'] + ')'}: {r['text']}" for r in rows)


class ReminderIn(BaseModel):
    text: str
    when: str | None = None  # "2026-12-25T08:00", user ke shehar ka waqt
    in_minutes: int | None = None
    repeat: str = "none"


class DoneIn(BaseModel):
    at: float | None = None


@router.get("/api/reminders")
def api_list():
    return {"reminders": upcoming()}


@router.post("/api/reminders")
def api_add(body: ReminderIn):
    r = add_spoken(body.text, body.when, body.repeat, body.in_minutes)
    if "error" in r:
        raise HTTPException(400, r["error"])
    return r


@router.post("/api/reminders/{rid}/done")
def api_done(rid: int, body: DoneIn):
    return {"ok": done(rid, body.at)}


@router.delete("/api/reminders/{rid}")
def api_delete(rid: int):
    if not delete(rid):
        raise HTTPException(404, "Reminder not found")
    return {"ok": True}


@router.get("/api/reminders/alarms")
def api_alarms():
    """📱 Phone ke alarm: roz wale agle 7 din ke liye khol ke."""
    out, end = [], time.time() + AHEAD_DAYS * 86400
    for r in upcoming():
        at = r["at"]
        while at < end or at == r["at"]:
            if at > time.time():
                out.append({"id": r["id"], "text": r["text"], "at": int(at)})
            if r["repeat"] == "none":
                break
            at = _next(at, r["repeat"])
    return {"alarms": sorted(out, key=lambda a: a["at"])[:100]}


init_reminders()
