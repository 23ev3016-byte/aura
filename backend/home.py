"""🏠 Home Mode: naye shehar mein akela lage toh — apno ki aawaz, kahani, hausla, kuch naya jaano, ghar call.

Privacy: Gemini ko sirf user ka pehla naam + mood jaata hai (yaadein / contacts / numbers nahi).
World knowledge: Wikipedia ke "aaj ke din" wale asli tathya (source ke saath); Gemini sirf unhe
aasaan Hinglish mein dobara likhta hai. Net / Gemini na ho toh offline wali list.
"""
import os
import quota
import random
import re
import time

import httpx
from fastapi import APIRouter
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

import clock
import lang
from daily import user_name
from db import uid
from users import account_name
from gemini import generate_json
from safety import DARK
from voicenotes import public_note, usable_notes

router = APIRouter()

MOODS = {"homesick", "sad", "lonely", "stressed", "tired", "okay", "happy"}
# Wikipedia ka niyam: User-Agent mein ek link / contact. 🔒 Apne aap koi personal detail nahi;
# chaho toh .env mein WIKI_CONTACT = apne repo ka link.
WIKI_UA = f"AuraHomeMode/1.0 ({os.getenv('WIKI_CONTACT') or 'self-hosted; +https://www.mediawiki.org/wiki/API:Etiquette'})"
WIKI_CACHE_SEC = 6 * 3600
_wiki_cache: dict[str, tuple[float, list[dict]]] = {}
# 💛 Home Mode udaas / akele user ke liye hai → maut, hinsa, jung, haadse wali ghatnaayein nahi (DARK: safety.py)


def gentle(ev: dict) -> bool:
    return not DARK.search(f"{ev['text']} {ev['extract']}")


_seen: dict[int, list[str]] = {}  # user → haal mein dikhaye gaye tathya (repeat na ho)

# ---------- Offline (Gemini / net na ho) ----------
OFFLINE_STORIES = [
    {"title": "The lamp on the roof",
     "text": "Riya had been in the new city for three weeks. Every evening she sat on the hostel roof, and in a window "
             "across the street a small lamp was always lit. One day she thought, maybe someone there is far from home too. "
             "The next evening she put a little bulb in her own window. On the third day, someone in that window waved. "
             "She didn't know their name or their voice, but that night, for the first time, the city didn't feel so strange. "
             "Sometimes belonging starts with a small light we switch on ourselves."},
    {"title": "The note in the lunch box",
     "text": "The night before his exam, Aman opened an old tiffin from home that had been sitting in his cupboard. "
             "Inside was a tiny note he had never really noticed. It just said: 'Eat on time. And remember, you are "
             "stronger than you think.' Aman looked at it for a long time. Then he opened his book, and instead of fear "
             "he felt a quiet kind of courage. Home can be far away, but the words of home travel with you."},
]
OFFLINE_QUOTES = [
    "This city doesn't know you yet, but one day its streets will. Just keep walking.",
    "Being alone isn't being weak. You're building a new world for yourself, and that takes courage.",
    "One small step today is enough. Don't carry tomorrow's weight today.",
    "Missing home means someone out there misses you too. That's a lovely thing.",
    "If you're tired, rest. Don't quit. Breathe, then we go again.",
    "The people who love you are waiting for your win. And you'll get there.",
]
# Well-established facts, with source
OFFLINE_FACTS = [
    {"title": "An octopus has three hearts", "text": "An octopus has three hearts: two for the gills and one for the rest "
     "of the body. Its blood is blue, because it uses a copper-based protein.", "source": "Smithsonian Ocean"},
    {"title": "Venus has a long day", "text": "One day on Venus, one spin on its axis, takes about 243 Earth days, while "
     "one trip around the Sun takes only about 225. So a day there is longer than a year!", "source": "NASA"},
    {"title": "A banana is a berry", "text": "In botany, a banana is a berry, but a strawberry is not. "
     "Names and science don't always agree.", "source": "Encyclopaedia Britannica"},
    {"title": "Chandrayaan-3", "text": "On 23 August 2023, India's Chandrayaan-3 landed near the Moon's south pole. "
     "India became the first country to land in that region.", "source": "ISRO"},
    {"title": "Lightning is hot", "text": "A single lightning bolt can heat the air to about 30,000 degrees Celsius, "
     "several times hotter than the surface of the Sun.", "source": "NOAA National Weather Service"},
]


def _mood(m: str | None) -> str:
    return m if m in MOODS else "homesick"


def _first_name() -> str:
    return user_name() or account_name() or ""


# ---------- Kahani ----------
STORY_SCHEMA = {"type": "OBJECT", "properties": {"title": {"type": "STRING"}, "text": {"type": "STRING"}},
                "required": ["title", "text"]}


STORY_SEEDS = [
    "a night train with an empty seat", "a tea stall that never closes", "a wrong phone number that keeps calling", "a hostel roof in the "
    "first rain", "a bus conductor who remembers everyone", "a letter found in a second-hand book", "a power cut in an apartment block",
    "a street dog who follows someone home", "an old radio in a repair shop", "a neighbour's cooking that smells like home",
    "a lost umbrella", "a library at closing time", "a kite stuck on a balcony", "the last bench of a classroom", "a small-town railway platform",
]


def make_story(mood: str) -> dict:
    name = _first_name()
    prompt = (
        f"Write a short ORIGINAL audio story (220-320 words) in {lang.writing()}. A great storyteller will perform it aloud, so write"
        " for the ear. The listener is a young person living away from home in a new city,"
        f" feeling {mood}. Setting: {random.choice(STORY_SEEDS)}. Set in India with Indian names. First line: something is already happening, so they want to know"
        " what comes next. Real people with names who SPEAK (at least 4 short lines of dialogue), one or two sounds or smells, a small"
        " mystery or worry that turns, and a quiet, hopeful last line that lingers. Short sentences, short paragraphs with a blank line between them, '...' where the voice should wait."
        " No preaching, no moral at the end, no famous people, no violence. It is fiction: don't claim it really happened."
        + (f" You may use the listener's first name '{name}' once if it fits, but the main character is someone else." if name else "")
        + " Return JSON with a short title and the story text."
    )
    out = generate_json(prompt, STORY_SCHEMA, temperature=0.9)
    if out and len(out.get("text", "")) >= 350:
        return {"title": out.get("title", "").strip() or "A story", "text": out["text"].strip(), "source": "ai"}
    return {**random.choice(OFFLINE_STORIES), "source": "offline"}


# ---------- Hausla ----------
QUOTE_SCHEMA = {"type": "OBJECT", "properties": {"text": {"type": "STRING"}}, "required": ["text"]}


def make_quote(mood: str) -> dict:
    name = _first_name()
    prompt = (
        f"Write ONE short original motivational line (max 30 words) in {lang.writing()} for someone living away from"
        f" home in a new city, feeling {mood}. Like a caring elder sibling, not a poster. Do NOT quote or name any"
        " famous person and don't use quotation marks."
        + (f" You may address them as '{name}'." if name else "")
    )
    out = generate_json(prompt, QUOTE_SCHEMA, temperature=1.0)
    text = (out or {}).get("text", "").strip().strip('"“”')
    if text and len(text.split()) <= 45:
        return {"text": text, "source": "ai"}
    return {"text": random.choice(OFFLINE_QUOTES), "source": "offline"}


# ---------- Kuch naya jaano (Wikipedia: aaj ke din) ----------
def _on_this_day(mm: str, dd: str) -> list[dict]:
    key = f"{mm}/{dd}"
    hit = _wiki_cache.get(key)
    if hit and time.time() - hit[0] < WIKI_CACHE_SEC:
        return hit[1]
    r = httpx.get(f"https://en.wikipedia.org/api/rest_v1/feed/onthisday/selected/{mm}/{dd}",
                  headers={"User-Agent": WIKI_UA, "Accept": "application/json"}, timeout=10)
    r.raise_for_status()
    events = []
    for e in r.json().get("selected", []):
        text, year = (e.get("text") or "").strip(), e.get("year")
        if not text or not isinstance(year, int):
            continue
        page = (e.get("pages") or [{}])[0]
        url = ((page.get("content_urls") or {}).get("desktop") or {}).get("page") or "https://en.wikipedia.org"
        extract = (page.get("extract") or "").strip()
        events.append({"year": year, "text": text, "extract": extract[:600], "url": url})
    _wiki_cache[key] = (time.time(), events)
    return events


KNOW_SCHEMA = {"type": "OBJECT", "properties": {"title": {"type": "STRING"}, "text": {"type": "STRING"}},
               "required": ["title", "text"]}


def _retell(ev: dict, date_label: str) -> dict | None:
    """Gemini sirf diye gaye tathya ko Hinglish mein bolega; saal galat/gayab ho toh reject."""
    prompt = (
        f"Retell this historical fact in {lang.writing()}, in 3-4"
        " short sentences, to be read aloud to a curious young listener. Start with 'On this day' (in that language)."
        " Write every number and year in digits like 1947."
        " Use ONLY the facts given below. Do not add any new names, numbers, dates, places or claims."
        f" Keep the year {ev['year']} exactly. Give a short title too.\n\n"
        f"DATE: {date_label}, {ev['year']}\nFACT: {ev['text']}\nBACKGROUND (only for clarity): {ev['extract']}"
    )
    out = generate_json(prompt, KNOW_SCHEMA, temperature=0.4)
    if not out or str(ev["year"]) not in out.get("text", ""):
        return None
    new_nums = set(re.findall(r"\d{3,}", out["text"])) - set(re.findall(r"\d{3,}", f"{ev['year']} {ev['text']} {ev['extract']}"))
    if new_nums:  # 🚫 Gemini ne apni taraf se koi number joda
        return None
    return {"title": out.get("title", "").strip() or f"On this day, {ev['year']}", "text": out["text"].strip()}


def make_knowledge() -> dict:
    now = clock.now()
    mm, dd = now.strftime("%m"), now.strftime("%d")
    date_label = now.strftime("%d %B")
    seen = _seen.setdefault(uid(), [])
    try:
        events = _on_this_day(mm, dd)
    except Exception as e:
        print(f"[home] wikipedia fail: {type(e).__name__}: {str(e)[:120]}")
        events = []
    events = [e for e in events if gentle(e)]
    fresh = [e for e in events if e["text"] not in seen] or events
    if fresh:
        ev = random.choice(fresh)
        seen.append(ev["text"])
        del seen[:-15]
        told = _retell(ev, date_label)
        base = {"source": "Wikipedia", "source_url": ev["url"], "year": ev["year"], "original": ev["text"]}
        if told:
            return {**told, **base, "retold": True}
        # Gemini nahi → asli English line hi (galat Hinglish se behtar)
        return {"title": f"On this day, {ev['year']}", "text": f"On this day, {date_label} {ev['year']}: {ev['text']}",
                **base, "retold": False}
    f = random.choice(OFFLINE_FACTS)
    return {**f, "source_url": None, "year": None, "original": None, "retold": False, "offline": True}


# ---------- Apno ki aawaz ----------
HOME_OCCASIONS = {"homesick": 0, "sad": 1, "anytime": 2, "stress": 3, "motivation": 4}


def pick_home_note(skip: int | None = None) -> dict | None:
    """Ghar ki yaad mein: homesick → sad → anytime... ; asli note pehle, AI baad mein (sirf ijaazat wali); kam suna pehle."""
    notes = [n for n in usable_notes() if n["id"] != skip and n["occasion"] in HOME_OCCASIONS]
    if not notes:
        notes = [n for n in usable_notes() if n["id"] != skip]
    if not notes:
        return None
    notes.sort(key=lambda n: (bool(n.get("is_ai")), HOME_OCCASIONS.get(n["occasion"], 9), n["play_count"],
                              random.random()))
    n = notes[0]
    return {**public_note(n), "transcript": (n.get("transcript") or "")[:300]}


# ---------- API ----------
class MoodIn(BaseModel):
    mood: str | None = None


@router.post("/api/home/story")
async def api_story(body: MoodIn):
    quota.require("home")
    return await run_in_threadpool(make_story, _mood(body.mood))


@router.post("/api/home/quote")
async def api_quote(body: MoodIn):
    quota.require("home")
    return await run_in_threadpool(make_quote, _mood(body.mood))


@router.post("/api/home/knowledge")
async def api_knowledge():
    quota.require("home")
    return await run_in_threadpool(make_knowledge)


@router.get("/api/home/voice-note")
def api_voice_note(skip: int | None = None):
    return {"note": pick_home_note(skip)}
