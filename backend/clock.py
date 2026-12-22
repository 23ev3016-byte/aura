"""⏰ Har user ka apna waqt + routine settings.

Server kahin bhi chale (deploy par aksar UTC), "subah 7 baje" user ke shehar ke hisaab se hona chahiye.
Isliye har user ka time zone (browser batata hai) + subah/raat ka time + DND yahan save hota hai.
"""
import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from db import _conn, uid

DEFAULTS = {
    "tz": "Asia/Kolkata",
    "morning_time": "07:00",
    "night_time": "22:30",
    "auto_start": False,   # mic apne aap khulna = privacy → user khud on kare
    "quiet_from": "23:00",
    "quiet_until": "06:00",
    "voice": "Sulafat",
}
# 🎙️ Gemini Live ki aawazein (23 Dec 2026 dono Live model par chala kar dekhi)
VOICES = ("Sulafat", "Achernar", "Aoede", "Kore", "Puck")
TIME_KEYS = ("morning_time", "night_time", "quiet_from", "quiet_until")


def init_settings() -> None:
    with _conn() as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS user_settings (
                user_id INTEGER PRIMARY KEY,
                tz TEXT,
                morning_time TEXT,
                night_time TEXT,
                auto_start INTEGER,
                quiet_from TEXT,
                quiet_until TEXT
            )"""
        )
        if "voice" not in {r["name"] for r in con.execute("PRAGMA table_info(user_settings)")}:
            con.execute("ALTER TABLE user_settings ADD COLUMN voice TEXT")


def valid_tz(tz: str | None) -> bool:
    if not tz:
        return False
    try:
        ZoneInfo(tz)
        return True
    except (ZoneInfoNotFoundError, ValueError):
        return False


def _valid_hhmm(v: str | None) -> bool:
    m = re.fullmatch(r"(\d{2}):(\d{2})", v or "")
    return bool(m) and int(m.group(1)) < 24 and int(m.group(2)) < 60


def get_settings() -> dict:
    with _conn() as con:
        r = con.execute("SELECT * FROM user_settings WHERE user_id=?", (uid(),)).fetchone()
    out = dict(DEFAULTS)
    if r:
        for k in DEFAULTS:
            if r[k] is not None:
                out[k] = bool(r[k]) if k == "auto_start" else r[k]
    return out


def save_settings(changes: dict) -> dict:
    """Sirf sahi values save (galat time / time zone chupchaap chhod nahi — error)."""
    s = get_settings()
    for k, v in changes.items():
        if v is None or k not in DEFAULTS:
            continue
        if k in TIME_KEYS and not _valid_hhmm(v):
            raise ValueError(f"{k}: time HH:MM mein chahiye (jaise 07:30)")
        if k == "voice" and v not in VOICES:
            raise ValueError("Unknown voice")
        if k == "tz" and not valid_tz(v):
            raise ValueError(f"Time zone samajh nahi aaya: {v}")
        s[k] = bool(v) if k == "auto_start" else v
    with _conn() as con:
        con.execute(
            """INSERT INTO user_settings (user_id, tz, morning_time, night_time, auto_start, quiet_from, quiet_until, voice)
               VALUES (?,?,?,?,?,?,?,?)
               ON CONFLICT(user_id) DO UPDATE SET tz=excluded.tz, morning_time=excluded.morning_time,
                 night_time=excluded.night_time, auto_start=excluded.auto_start,
                 quiet_from=excluded.quiet_from, quiet_until=excluded.quiet_until, voice=excluded.voice""",
            (uid(), s["tz"], s["morning_time"], s["night_time"], int(s["auto_start"]), s["quiet_from"], s["quiet_until"], s["voice"]),
        )
    return s


# ---------- Abhi ka waqt (user ke shehar mein) ----------

def now() -> datetime:
    """Tests ise badal (monkeypatch) ke koi bhi waqt bana sakte hain."""
    return datetime.now(ZoneInfo(get_settings()["tz"]))


def today(offset_days: int = 0) -> str:
    return (now() + timedelta(days=offset_days)).strftime("%Y-%m-%d")


def day_start_ts() -> float:
    """Aaj raat 12 baje (user ke shehar mein) ka epoch time."""
    n = now()
    return n.replace(hour=0, minute=0, second=0, microsecond=0).timestamp()


def minutes(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def now_minutes() -> int:
    n = now()
    return n.hour * 60 + n.minute


def in_window(t: int, start: int, end: int) -> bool:
    """Raat 12 ke paar jaane wali window bhi (jaise 23:00 → 06:00)."""
    start, end = start % 1440, end % 1440
    return start <= t < end if start <= end else (t >= start or t < end)


init_settings()
