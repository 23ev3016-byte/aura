"""🌅 Morning / 🌙 Night mode: briefing ka data (mausam, khabrein, plan) + Do-not-disturb + din mein ek baar.

Waqt hamesha user ke apne shehar ka (clock.py) — subah/raat ka time, auto-start aur DND user khud chunta hai.
Live na chale toh /fallback: wahi briefing likh ke (Gemini, warna bina AI ka template) → browser bolta hai.
"""
import asyncio
import json
import os
import random
import re
import time
import xml.etree.ElementTree as ET
from pathlib import Path

import httpx
from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

import clock
from db import _conn, uid
from memory import (call_note, checkin_note, due_calls, due_checkins, list_facts, mark_checked_in,
                    mark_reminded)
from users import account_name
from voicenotes import mark_announced, mark_played, new_notes, new_notes_note, public_note

load_dotenv(Path(__file__).parent / ".env")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest"]

router = APIRouter()

MORNING_WINDOW_MIN = 4 * 60   # subah ka time + 4 ghante tak "subah" (card dikhega)
NIGHT_UNTIL = "03:00"         # raat ka time se 3 AM tak "raat" (12 ke baad bhi pichli raat hi ginegi)
AUTO_START_MIN = 60           # apne aap shuru sirf pehle 1 ghante mein (11 baje app khola toh card, dhamaka nahi)
NEWS_URL = "https://news.google.com/rss?hl=hi&gl=IN&ceid=IN:hi"   # Google News, Hindi, India
NEWS_TTL = 30 * 60
SLEEP_TIMER_MIN = 30
KINDS = ("morning", "night")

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


# ---------- ⏰ Waqt (user ke shehar ka) ----------

def quiet_hours() -> bool:
    """🔕 DND (default 11 PM – 6 AM): call / voice-note ki announcements chup (subah briefing mein bataayenge)."""
    s = clock.get_settings()
    return clock.in_window(clock.now_minutes(), clock.minutes(s["quiet_from"]), clock.minutes(s["quiet_until"]))


def _day(offset_days: int = 0) -> str:
    return clock.today(offset_days)


def _after_midnight_night() -> bool:
    """Raat 12 se 3 baje tak: abhi bhi 'kal raat' chal rahi hai."""
    return clock.now_minutes() < clock.minutes(NIGHT_UNTIL)


def _run_day(kind: str) -> str:
    # Raat 12:30 baje ki "night" pichle din ki raat hai
    if kind == "night" and _after_midnight_night():
        return _day(-1)
    return _day()


def _windows() -> dict[str, tuple[int, int]]:
    s = clock.get_settings()
    m = clock.minutes(s["morning_time"])
    return {"morning": (m, m + MORNING_WINDOW_MIN), "night": (clock.minutes(s["night_time"]), clock.minutes(NIGHT_UNTIL))}


def current_slot() -> str | None:
    t = clock.now_minutes()
    for kind, (start, end) in _windows().items():
        if clock.in_window(t, start, end):
            return kind
    return None


def minutes_into_slot(kind: str) -> int:
    start = _windows()[kind][0]
    return (clock.now_minutes() - start) % 1440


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


# ---------- 🗒️ Briefing ka data (Live aur fallback dono yahi use karte hain) ----------

async def briefing_data(kind: str, lat: float | None, lon: float | None) -> dict:
    quiet = quiet_hours()
    due = due_checkins()
    calls = [] if (kind == "night" and quiet) else due_calls()
    fresh = [] if (kind == "night" and quiet) else new_notes()
    d = {"kind": kind, "due": due, "calls": calls, "fresh": fresh, "news": [], "name": user_name() or account_name()}
    if kind == "morning":
        d["news"], d["weather"] = await asyncio.gather(get_news(6), get_weather(lat, lon, "today"))
        d["focus_day"] = _day()
        d["events"] = events_between(_day(), _day(3))
    else:
        tomorrow = _day() if _after_midnight_night() else _day(1)
        d["weather"] = await get_weather(lat, lon, "today" if tomorrow == _day() else "tomorrow")
        d["focus_day"] = tomorrow
        d["events"] = events_between(tomorrow, _day(3))
    d["clip"] = pick_clip(kind)
    return d


def apply_marks(d: dict) -> None:
    """Jo bata diya (check-in, call reminder, naya note) → dobara na bataayein. Aur aaj ka mode 'ho gaya'."""
    mark_checked_in([c["id"] for c in d["due"]])
    mark_reminded([c["id"] for c in d["calls"]])
    mark_announced([n["id"] for n in d["fresh"]])
    mark_done(d["kind"])


async def briefing_note(kind: str, lat: float | None, lon: float | None) -> dict:
    """Live ke liye: do hisse — note1 abhi (baat), note2 baad mein (clip/gaana), warna Aura saare tools pehle hi
    chala deti hai. after_turns: user itni baar bole tab note2. data: apply_marks ke liye."""
    d = await briefing_data(kind, lat, lon)
    extras = "\n".join(x for x in [
        checkin_note(d["due"]) if d["due"] else "", call_note(d["calls"]) if d["calls"] else "",
        new_notes_note(d["fresh"]) if d["fresh"] else ""] if x)
    tag = "TODAY" if kind == "morning" else "TOMORROW"
    plan = "\n".join(f"  - {e['content']} (date: {e['due_date']}{', ' + tag if e['due_date'] == d['focus_day'] else ''})"
                     for e in d["events"]) or "  (nothing saved for the next few days)"
    weather, news, clip = d["weather"], d["news"], d["clip"]

    if kind == "morning":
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
        head = "MORNING BRIEFING — it is the user's morning briefing time."
        after_turns = 1
    else:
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
        head = "NIGHT MODE — it is the user's night routine time."
        after_turns = 2

    def fmt(items: list[str]) -> str:
        return "\n".join(f"{n}) {x}" for n, x in enumerate([x for x in items if x], 1))

    note1 = (f"[System note, not from the user: {head} PART 1 — do ONLY this now, warm and short, like a friend on a "
             f"call. Never read lists or numbers aloud like a robot. Do NOT call play_song or play_voice_note yet; "
             f"part 2 comes later.\n{fmt(first)}]")
    note2 = (f"[System note, not from the user: {head.split(' —')[0]} PART 2 — continue naturally from the conversation "
             f"(don't greet again):\n{fmt(second)}]")
    return {"note1": note1, "note2": note2, "after_turns": after_turns, "data": d}


# ---------- 🛟 Fallback: Live na chale toh bhi briefing (Hard Rule 1) ----------

SAY_SCHEMA = {
    "type": "OBJECT",
    "properties": {"say": {"type": "STRING"}, "song_query": {"type": "STRING"}},
    "required": ["say", "song_query"],
}


def _facts_for_prompt(d: dict) -> str:
    lines = [f"Kind: {d['kind']}", f"Today's date: {_day()}", f"User's name: {d['name'] or 'unknown'}"]
    if d.get("weather"):
        lines.append(f"Weather ({'today' if d['kind'] == 'morning' else 'tomorrow'}): {d['weather']}")
    if d["events"]:
        lines.append("Upcoming plan: " + "; ".join(f"{e['content']} ({e['due_date']})" for e in d["events"]))
    if d["news"]:
        lines.append("Headlines: " + " | ".join(d["news"][:5]))
    if d["due"]:
        lines.append("These events ALREADY HAPPENED (past, not today) — ask in one line how they went: "
                     + "; ".join(f"{c['content']} ({c['due_date']})" for c in d["due"]))
    if d["calls"]:
        lines.append("Gently suggest calling: " + ", ".join(c["name"] for c in d["calls"]))
    if d["fresh"]:
        lines.append("New voice notes from: " + ", ".join(n["from_name"] for n in d["fresh"]) + " (they are in the 'Apne log' tab)")
    if d["clip"]:
        who = d["clip"]["from_name"] + (" (AI voice, not a real recording — say so)" if d["clip"].get("is_ai") else "")
        lines.append(f"Right after you finish speaking, a {'good-morning' if d['kind'] == 'morning' else 'good-night'} "
                     f"clip from {who} plays, and THEN the music starts. Introduce the clip in your last line.")
    return "\n".join(lines)


def _ai_script(d: dict) -> dict | None:
    prompt = (
        "You are Aura, a warm AI friend. Live voice is down, so write what you will SAY out loud as one short "
        + ("morning briefing" if d["kind"] == "morning" else "night message")
        + " in natural Hinglish (Roman script), like a friend, not a news anchor. 60-110 words. No lists, no emojis. "
        + "Get dates right: compare every date with today's date. "
        + ("Mention the weather in one line, today's plan, and the 3 biggest headlines in one short line each. "
           if d["kind"] == "morning" else
           "Ask how their day went (they can reply in the chat box), mention tomorrow's plan and weather, and say "
           f"soft sleep music is starting and will stop by itself in {SLEEP_TIMER_MIN} minutes. ")
        + "Only use the facts below; skip anything missing. song_query = a short YouTube search for "
        + ("fresh upbeat Hindi morning songs." if d["kind"] == "morning" else "soft Hindi sleep / lofi songs.")
        + "\n\nFACTS:\n" + _facts_for_prompt(d)
    )
    for model in FALLBACK_MODELS:
        try:
            r = httpx.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                headers={"x-goog-api-key": GEMINI_API_KEY},
                json={"contents": [{"role": "user", "parts": [{"text": prompt}]}],
                      "generationConfig": {"responseMimeType": "application/json", "responseSchema": SAY_SCHEMA,
                                           "temperature": 0.7}},
                timeout=20,
            )
            r.raise_for_status()
            out = json.loads(r.json()["candidates"][0]["content"]["parts"][0]["text"])
            if out.get("say", "").strip():
                return out
        except Exception as e:
            print(f"[daily] fallback {model} fail: {type(e).__name__}: {str(e)[:120]}")
    return None


def template_script(d: dict) -> dict:
    """Gemini bhi na chale: bina AI ke seedhi lines — briefing kabhi khaali nahi jaati."""
    name = f" {d['name']}" if d["name"] else ""
    parts = []
    if d["kind"] == "morning":
        parts.append(f"Good morning{name}!")
        if d.get("weather"):
            parts.append(f"Mausam: {d['weather']}.")
        if d["events"]:
            parts.append("Aane wala plan: " + "; ".join(f"{e['content']} ({e['due_date']})" for e in d["events"]) + ".")
        if d["news"]:
            parts.append("Aaj ki khabrein: " + ". ".join(h.rsplit(" (", 1)[0] for h in d["news"][:3]) + ".")
    else:
        parts.append(f"Good night{name}! Aaj ka din kaisa gaya? Chat box mein batao, main sun rahi hoon.")
        if d["events"]:
            parts.append("Kal ka plan: " + "; ".join(f"{e['content']} ({e['due_date']})" for e in d["events"]) + ".")
        if d.get("weather"):
            parts.append(f"Kal ka mausam: {d['weather']}.")
    for c in d["due"]:
        parts.append(f"Aur haan, {c['content']} — kaisa raha?")
    for c in d["calls"]:
        parts.append(f"{c['name']} se kaafi din se baat nahi hui, ek call kar lo?")
    for n in d["fresh"]:
        parts.append(f"{n['from_name']} ka naya voice note aaya hai, Apne log tab mein suno.")
    if d["kind"] == "morning":
        parts.append("Chalo, ek fresh gaana sunte hain!")
        song = "fresh morning hindi songs"
    else:
        parts.append(f"Ab soft sleep music, {SLEEP_TIMER_MIN} minute mein apne aap band ho jaayega. Good night!")
        song = "soft hindi sleep lofi songs"
    return {"say": " ".join(parts), "song_query": song}


class FallbackIn(BaseModel):
    lat: float | None = None
    lon: float | None = None


@router.post("/api/daily/{kind}/fallback")
async def api_fallback(kind: str, body: FallbackIn):
    if kind not in KINDS:
        raise HTTPException(400, "kind = morning / night")
    d = await briefing_data(kind, body.lat, body.lon)
    script = await run_in_threadpool(_ai_script, d)
    source = "ai" if script else "template"
    script = script or template_script(d)
    apply_marks(d)
    clip = d["clip"]
    if clip:
        mark_played(clip["id"])
    print(f"[daily] 🛟 {kind} fallback ({source}): {script['say'][:80]}")
    return {
        "say": script["say"],
        "song_query": script.get("song_query") or template_script(d)["song_query"],
        "mood": "happy" if kind == "morning" else "neutral",
        "clip": public_note(clip) if clip else None,
        "sleep_minutes": SLEEP_TIMER_MIN if kind == "night" else 0,
        "source": source,
    }


# ---------- API ----------

@router.get("/api/daily/status")
def api_status(tz: str | None = None):
    """Har minute browser poochhta hai. tz = browser ka time zone (badla ho toh save)."""
    if clock.valid_tz(tz) and tz != clock.get_settings()["tz"]:
        clock.save_settings({"tz": tz})
    s = clock.get_settings()
    slot = current_slot()
    suggest = slot if slot and not is_done(slot) else None
    quiet = quiet_hours()
    return {
        "slot": slot,
        "suggest": suggest,   # card dikhana hai?
        # ⏰ abhi apne aap shuru karna hai? (sirf user ne on kiya ho + slot ka pehla ghanta)
        "auto": suggest if suggest and s["auto_start"] and minutes_into_slot(suggest) < AUTO_START_MIN else None,
        "quiet": quiet,
        "night_theme": slot == "night" or quiet,
        "settings": s,
    }


class SettingsIn(BaseModel):
    tz: str | None = None
    morning_time: str | None = None
    night_time: str | None = None
    auto_start: bool | None = None
    quiet_from: str | None = None
    quiet_until: str | None = None


@router.get("/api/daily/settings")
def api_get_settings():
    return clock.get_settings()


@router.put("/api/daily/settings")
def api_put_settings(body: SettingsIn):
    try:
        return clock.save_settings(body.model_dump())
    except ValueError as e:
        raise HTTPException(400, str(e))


def user_name() -> str | None:
    """Yaadon mein se naam: 'User's name is Manas' → Manas."""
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
    with _conn() as con:
        today_plays = con.execute(
            "SELECT COUNT(*) FROM plays WHERE user_id=? AND started_at >= ?", (uid(), clock.day_start_ts())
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
    if kind in KINDS:
        mark_done(kind)
    return {"ok": True}


init_daily()
