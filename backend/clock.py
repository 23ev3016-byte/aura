"""⏰ Har user ka apna waqt + routine settings.

Server kahin bhi chale (deploy par aksar UTC), "subah 7 baje" user ke shehar ke hisaab se hona chahiye.
Isliye har user ka time zone (browser batata hai) + subah/raat ka time + DND yahan save hota hai.
"""
import re
import time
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
    "story_voice": "",    # 📖 kahani / hausla sunane wali aawaz ("" = wahi jo Aura ki hai)
    "lang": "auto",        # 🌍 lang.py
    "dnd_until": 0,        # 🔕 "abhi disturb mat karo": is epoch time tak (0 = band)
}
DND_FOREVER = 9_999_999_999  # jab tak user khud band na kare
# 🎙️ Gemini Live ki saari 30 aawazein (24 Dec 2026: har ek se awaaz aayi). Naam aur label: frontend/src/lib/voices.ts
VOICES = ("Sulafat", "Achernar", "Aoede", "Kore", "Puck", "Zephyr", "Charon", "Fenrir", "Leda", "Orus", "Callirrhoe", "Autonoe",
          "Enceladus", "Iapetus", "Umbriel", "Algieba", "Despina", "Erinome", "Algenib", "Rasalgethi", "Laomedeia", "Alnilam",
          "Schedar", "Gacrux", "Pulcherrima", "Achird", "Zubenelgenubi", "Vindemiatrix", "Sadachbia", "Sadaltager")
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
        for col in ("story_voice", "lang"):
            if col not in {r["name"] for r in con.execute("PRAGMA table_info(user_settings)")}:
                con.execute(f"ALTER TABLE user_settings ADD COLUMN {col} TEXT")
        if "dnd_until" not in {r["name"] for r in con.execute("PRAGMA table_info(user_settings)")}:
            con.execute("ALTER TABLE user_settings ADD COLUMN dnd_until REAL")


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
        if k == "story_voice" and v and v not in VOICES:
            raise ValueError("Unknown voice")
        if k == "lang":
            import lang
            if v != "auto" and v not in lang.LANGS:
                raise ValueError("Unknown language")
        if k == "tz" and not valid_tz(v):
            raise ValueError(f"Time zone samajh nahi aaya: {v}")
        s[k] = bool(v) if k == "auto_start" else v
    with _conn() as con:
        con.execute(
            """INSERT INTO user_settings (user_id, tz, morning_time, night_time, auto_start, quiet_from, quiet_until, voice, dnd_until, story_voice, lang)
               VALUES (?,?,?,?,?,?,?,?,?,?,?)
               ON CONFLICT(user_id) DO UPDATE SET tz=excluded.tz, morning_time=excluded.morning_time,
                 night_time=excluded.night_time, auto_start=excluded.auto_start,
                 quiet_from=excluded.quiet_from, quiet_until=excluded.quiet_until, voice=excluded.voice,
                 dnd_until=excluded.dnd_until,
                 story_voice=excluded.story_voice, lang=excluded.lang""",
            (uid(), s["tz"], s["morning_time"], s["night_time"], int(s["auto_start"]), s["quiet_from"], s["quiet_until"], s["voice"], s["dnd_until"], s["story_voice"], s["lang"]),
        )
    return s


# ---------- 🔕 Do Not Disturb (class, meeting) ----------

def set_dnd(minutes: int) -> int:
    """0 = band · -1 = jab tak khud band na karo · warna itne minute (24 ghante tak). Lautata hai: kab tak (epoch)."""
    until = 0 if minutes == 0 else DND_FOREVER if minutes < 0 else int(time.time() + min(minutes, 1440) * 60)
    save_settings({"dnd_until": until})
    return until


def dnd_until() -> int:
    u = int(get_settings()["dnd_until"] or 0)
    return u if u > time.time() else 0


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
