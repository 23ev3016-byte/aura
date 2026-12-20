"""🌅 Morning / 🌙 Night mode: briefing ka data (mausam, khabrein, plan) + Do-not-disturb + din mein ek baar."""
import asyncio
import random
import time
import xml.etree.ElementTree as ET

import httpx
from fastapi import APIRouter

from db import _conn, uid
from memory import call_note, checkin_note, due_calls, due_checkins, list_facts
from users import account_name
from voicenotes import new_notes, new_notes_note

router = APIRouter()

MORNING_HOURS = (5, 11)    # 5:00 se 10:59 tak "subah"
NIGHT_FROM, NIGHT_UNTIL = 22, 3   # 10 PM se raat 2:59 tak "raat" (12 ke baad bhi pichli raat hi ginegi)
QUIET_FROM, QUIET_UNTIL = 23, 6   # 🔕 Do-not-disturb: 11 PM – 6 AM
NEWS_URL = "https://news.google.com/rss?hl=hi&gl=IN&ceid=IN:hi"   # Google News, Hindi, India
NEWS_TTL = 30 * 60
SLEEP_TIMER_MIN = 30

_news_cache: dict = {"at": 0.0, "items": []}

# Open-Meteo weather codes → seedhe shabd
WEATHER = {
    0: "clear sky", 1: "mostly clear", 2: "partly cloudy", 3: "cloudy", 45: "fog", 48: "fog",
    51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 61: "light rain", 63: "rain", 65: "heavy rain",
    71: "light snow", 73: "snow", 75: "heavy snow", 80: "rain showers", 81: "rain showers", 82: "heavy showers",
    95: "thunderstorm", 96: "thunderstorm with hail", 99: "thunderstorm with hail",
}


def init_daily() -> None:
    with _conn() as con:
        con.execute(
            "CREATE TABLE IF NOT EXISTS daily_runs (user_id INTEGER NOT NULL DEFAULT 1, day TEXT, kind TEXT, at REAL,"
            " PRIMARY KEY (user_id, day, kind))"
        )
        # 👤 Purani table (bina user_id, key = day+kind) → nayi table mein copy (purane runs owner ke)
        cols = {r["name"] for r in con.execute("PRAGMA table_info(daily_runs)")}
        if "user_id" not in cols:
            con.execute("ALTER TABLE daily_runs RENAME TO daily_runs_old")
            con.execute(
                "CREATE TABLE daily_runs (user_id INTEGER NOT NULL DEFAULT 1, day TEXT, kind TEXT, at REAL,"
                " PRIMARY KEY (user_id, day, kind))"
            )
            con.execute("INSERT INTO daily_runs (user_id, day, kind, at) SELECT 1, day, kind, at FROM daily_runs_old")
            con.execute("DROP TABLE daily_runs_old")


# ---------- ⏰ Waqt ----------

def quiet_hours() -> bool:
    """🔕 Raat 11 se subah 6: call / voice-note ki announcements chup (subah briefing mein bataayenge)."""
    h = time.localtime().tm_hour
    return h >= QUIET_FROM or h < QUIET_UNTIL


def _day(offset_days: int = 0) -> str:
    return time.strftime("%Y-%m-%d", time.localtime(time.time() + offset_days * 86400))


def _run_day(kind: str) -> str:
    # Raat 12:30 baje ki "night" pichle din ki raat hai
    if kind == "night" and time.localtime().tm_hour < NIGHT_UNTIL:
        return _day(-1)
    return _day()


def current_slot() -> str | None:
    h = time.localtime().tm_hour
    if MORNING_HOURS[0] <= h < MORNING_HOURS[1]:
        return "morning"
    if h >= NIGHT_FROM or h < NIGHT_UNTIL:
        return "night"
    return None


def is_done(kind: str) -> bool:
    with _conn() as con:
        return con.execute(
            "SELECT 1 FROM daily_runs WHERE user_id=? AND day=? AND kind=?", (uid(), _run_day(kind), kind)
        ).fetchone() is not None


def mark_done(kind: str) -> None:
    with _conn() as con:
        con.execute("INSERT OR IGNORE INTO daily_runs (user_id, day, kind, at) VALUES (?,?,?,?)",
                    (uid(), _run_day(kind), kind, time.time()))


# ---------- 📰 Khabrein ----------

async def get_news(n: int = 6) -> list[str]:
    if time.time() - _news_cache["at"] < NEWS_TTL and _news_cache["items"]:
        return _news_cache["items"][:n]
    try:
        async with httpx.AsyncClient(timeout=8, follow_redirects=True) as c:
            r = await c.get(NEWS_URL, headers={"User-Agent": "Mozilla/5.0 (Aura)"})
            r.raise_for_status()
        root = ET.fromstring(r.content)
        items = []
        for it in root.iter("item"):
            title = (it.findtext("title") or "").strip()
            if not title:
                continue
            head, _, source = title.rpartition(" - ")   # "Khabar - Dainik Jagran" → khabar + source
            items.append(f"{head or title} ({source})" if head else title)
        _news_cache.update(at=time.time(), items=items)
        return items[:n]
    except Exception as e:
        print(f"[daily] news fail: {type(e).__name__}: {e}")
        return _news_cache["items"][:n]


# ---------- 🌦️ Mausam ----------

async def get_weather(lat: float | None, lon: float | None, which: str) -> str | None:
    """which = 'today' (subah) ya 'tomorrow' (raat)."""
    if lat is None or lon is None:
        return None
    params = {
        "latitude": lat, "longitude": lon, "timezone": "auto", "forecast_days": 2,
        "current": "temperature_2m,apparent_temperature,weather_code",
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    }
    try:
        async with httpx.AsyncClient(timeout=8) as c:
            r = await c.get("https://api.open-meteo.com/v1/forecast", params=params)
            r.raise_for_status()
        j = r.json()
        d, i = j["daily"], (0 if which == "today" else 1)
        day = (f"{'today' if which == 'today' else ''}{': ' if which == 'today' else ''}{WEATHER.get(d['weather_code'][i], 'mixed weather')}, "
               f"{round(d['temperature_2m_min'][i])}–{round(d['temperature_2m_max'][i])}°C, "
               f"rain chance {d['precipitation_probability_max'][i] or 0}%")
        if which == "today":
            cur = j["current"]
            return (f"right now {round(cur['temperature_2m'])}°C (feels {round(cur['apparent_temperature'])}°C), "
                    f"{WEATHER.get(cur['weather_code'], 'mixed weather')}; " + day)
        return day
    except Exception as e:
        print(f"[daily] weather fail: {type(e).__name__}: {e}")
        return None


# ---------- 📅 Plan ----------

def events_between(start: str, end: str) -> list[dict]:
    evs = [f for f in list_facts()
           if f["category"] == "events" and f.get("due_date") and start <= f["due_date"] <= end]
    return sorted(evs, key=lambda f: f["due_date"])


def pick_clip(occasion: str) -> dict | None:
    """Subah/raat wali clip: jo sabse kam suni gayi (asli note ho toh wahi pehle, warna AI)."""
    with _conn() as con:
        rows = [dict(r) for r in con.execute(
            "SELECT * FROM voice_notes WHERE user_id=? AND occasion=? ORDER BY is_ai, play_count", (uid(), occasion)).fetchall()]
    if not rows:
        return None
    least = min(r["play_count"] for r in rows if r["is_ai"] == rows[0]["is_ai"])
    pool = [r for r in rows if r["is_ai"] == rows[0]["is_ai"] and r["play_count"] == least]
    return random.choice(pool)


def _clip_line(clip: dict | None, label: str) -> str:
    if not clip:
        return ""
    who = f"{clip['from_name']} ki AI aawaz" if clip.get("is_ai") else f"{clip['from_name']} ka voice note"
    tag = " (AI voice — NOT a real recording, say so clearly)" if clip.get("is_ai") else " (real voice note)"
    return f"call play_voice_note with id {clip['id']} — {label} from {who}{tag}. Introduce it in one short line first."


# ---------- 🗒️ Briefing (Aura ke liye system note) ----------

async def briefing_note(kind: str, lat: float | None, lon: float | None) -> dict:
    """Do hisse: note1 abhi (baat), note2 baad mein (clip/gaana) — warna Aura saare tools pehle hi chala deti hai.
    after_turns: user itni baar bole tab note2. marks: jo bata diya unki ids."""
    quiet = quiet_hours()
    due = due_checkins()
    calls = [] if (kind == "night" and quiet) else due_calls()
    fresh = [] if (kind == "night" and quiet) else new_notes()
    marks = {"checkins": [c["id"] for c in due], "calls": [c["id"] for c in calls], "notes": [n["id"] for n in fresh]}
    extras = "\n".join(x for x in [
        checkin_note(due) if due else "", call_note(calls) if calls else "", new_notes_note(fresh) if fresh else ""] if x)

    if kind == "morning":
        news, weather = await asyncio.gather(get_news(6), get_weather(lat, lon, "today"))
        today, soon = _day(), _day(3)
        evs = events_between(today, soon)
        clip = pick_clip("morning")
        plan = "\n".join(f"  - {e['content']} (date: {e['due_date']}{', TODAY' if e['due_date'] == today else ''})"
                         for e in evs) or "  (nothing saved for the next few days)"
        first = [
            "Greet the user by name with a warm good morning (one line).",
            (f"Weather {weather}. Say it in ONE simple line + one practical tip (jacket, umbrella, water)."
             if weather else "Weather is unavailable (location not shared) — skip it silently."),
            "Today's plan — events coming up:\n" + plan +
            "\n  Mention today's/near events in one or two lines (encourage if it's something big like an interview/exam).",
            ("Reminders (one short line each, these were held during the night):\n" + extras) if extras else "",
            ("News — pick the 3 most important headlines below and say each in ONE short simple line "
             "(Hindi/Hinglish, like a friend telling you, not a news anchor). Then ask if they want more.\n  "
             + "\n  ".join(news)) if news else "News is unavailable right now — skip it.",
        ]
        second = [
            "If the user asked for more news, give 2-3 more in short lines first.",
            _clip_line(clip, "a good-morning message"),
            "Then call play_song with a fresh, upbeat Hindi morning song query (mood happy), e.g. 'fresh morning hindi songs'.",
        ]
        head = "MORNING BRIEFING — the user just tapped 'Good morning'."
        after_turns = 1
    else:
        tomorrow = _day(1) if time.localtime().tm_hour >= NIGHT_UNTIL else _day()
        weather = await get_weather(lat, lon, "tomorrow" if tomorrow != _day() else "today")
        evs = events_between(tomorrow, _day(3))
        clip = pick_clip("night")
        plan = "\n".join(f"  - {e['content']} (date: {e['due_date']}{', TOMORROW' if e['due_date'] == tomorrow else ''})"
                         for e in evs) or "  (nothing saved)"
        first = [
            "Greet them softly for the night (one line).",
            "Day recap: ask warmly how their day went (ONE question), then LISTEN. React like a close friend; "
            "ask at most one follow-up. If they share something lasting (an outcome, a plan), call remember.",
            ("Also: " + extras) if extras else "",
        ]
        second = [
            "Now gently move on from the recap: tomorrow's plan:\n" + plan + "\n  Mention it in one or two lines.",
            f"Tomorrow's weather: {weather} — one line." if weather else "",
            "Ask if they want sleep music, and WAIT for the answer. Only if they say yes: "
            + (_clip_line(clip, "a good-night message") + " Then " if clip else "")
            + "call play_song with a calm sleep query (soft hindi lofi / sleep songs, mood neutral) and "
            f"call music_control with action sleep_timer and level {SLEEP_TIMER_MIN} (minutes; use their number if they say one). "
            "Tell them the music will stop by itself.",
            "End with a soft good night. Keep your voice calm and slow.",
        ]
        head = "NIGHT MODE — the user just tapped 'Good night'."
        after_turns = 2

    def fmt(items: list[str]) -> str:
        return "\n".join(f"{n}) {x}" for n, x in enumerate([x for x in items if x], 1))

    note1 = (f"[System note, not from the user: {head} PART 1 — do ONLY this now, warm and short, like a friend on a "
             f"call. Never read lists or numbers aloud like a robot. Do NOT call play_song or play_voice_note yet; "
             f"part 2 comes later.\n{fmt(first)}]")
    note2 = (f"[System note, not from the user: {head.split(' —')[0]} PART 2 — continue naturally from the conversation "
             f"(don't greet again):\n{fmt(second)}]")
    return {"note1": note1, "note2": note2, "after_turns": after_turns, "marks": marks}


# ---------- API ----------

@router.get("/api/daily/status")
def api_status():
    slot = current_slot()
    return {
        "slot": slot,
        "suggest": slot if slot and not is_done(slot) else None,   # card dikhana hai?
        "quiet": quiet_hours(),
        "night_theme": time.localtime().tm_hour >= NIGHT_FROM or time.localtime().tm_hour < QUIET_UNTIL,
    }


def user_name() -> str | None:
    """Yaadon mein se naam: 'User's name is Manas' → Manas."""
    import re
    for f in list_facts():
        if f["category"] != "profile":
            continue
        m = re.search(r"(?:name is|named|called|naam)\s+([A-Z][a-zA-Z]+)", f["content"])
        if m:
            return m.group(1)
    return None


@router.get("/api/daily/home")
def api_home():
    """🏠 Home dashboard: naam, aane wale events, aaj kitne gaane, favourites."""
    from memory import favourite_songs
    start = time.mktime(time.strptime(_day(), "%Y-%m-%d"))
    with _conn() as con:
        today_plays = con.execute(
            "SELECT COUNT(*) FROM plays WHERE user_id=? AND started_at >= ?", (uid(), start)
        ).fetchone()[0]
    favs = favourite_songs(30)
    return {
        "name": user_name() or account_name(),  # yaadon wala naam, warna Google account ka
        "events": [{"content": e["content"], "date": e["due_date"]} for e in events_between(_day(), _day(7))],
        "plays_today": today_plays,
        "favourites": len(favs),
        "top_favourite": favs[0]["title"] if favs else None,
        "slot": current_slot(),
    }


@router.post("/api/daily/{kind}/skip")
def api_skip(kind: str):
    """Card par 'Abhi nahi' → aaj dobara mat dikhao."""
    if kind in ("morning", "night"):
        mark_done(kind)
    return {"ok": True}


init_daily()
