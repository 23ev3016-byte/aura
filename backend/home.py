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
from daily import user_name
from db import uid
from users import account_name
from gemini import generate_json
from voicenotes import public_note, usable_notes

router = APIRouter()

MOODS = {"homesick", "sad", "lonely", "stressed", "tired", "okay", "happy"}
# Wikipedia ka niyam: User-Agent mein ek link / contact. 🔒 Apne aap koi personal detail nahi;
# chaho toh .env mein WIKI_CONTACT = apne repo ka link.
WIKI_UA = f"AuraHomeMode/1.0 ({os.getenv('WIKI_CONTACT') or 'self-hosted; +https://www.mediawiki.org/wiki/API:Etiquette'})"
WIKI_CACHE_SEC = 6 * 3600
_wiki_cache: dict[str, tuple[float, list[dict]]] = {}
# 💛 Home Mode udaas / akele user ke liye hai → maut, hinsa, jung, haadse wali ghatnaayein nahi
DARK = re.compile(
    r"\b(kill\w*|murder\w*|dead|death\w*|died|dies|die|massacre\w*|bomb\w*|attack\w*|war|wars|warfare|"
    r"terror\w*|assassin\w*|suicide\w*|execut\w*|genocide|shot|shoot\w*|crash\w*|disaster\w*|earthquake\w*|"
    r"tsunami|flood\w*|famine|disappear\w*|abduct\w*|kidnap\w*|rape\w*|abuse\w*|hostage\w*|explosion\w*|"
    r"fatal\w*|casualt\w*|victim\w*|invasion|invade\w*|coup|riot\w*|hanged|lynch\w*|slave\w*|holocaust|"
    r"nazi\w*|battle\w*|military|troops|sank|sinking|wreck\w*|fire|burn\w*|plague|epidemic|pandemic|"
    r"prison\w*|convict\w*|sentenced|arrest\w*|stolen|steal\w*|crime\w*|criminal\w*)\b", re.I)


def gentle(ev: dict) -> bool:
    return not DARK.search(f"{ev['text']} {ev['extract']}")


_seen: dict[int, list[str]] = {}  # user → haal mein dikhaye gaye tathya (repeat na ho)

# ---------- Offline (Gemini / net na ho) ----------
OFFLINE_STORIES = [
    {"title": "Chhat wala diya",
     "text": "Riya ko naye shehar mein teen hafte ho gaye the. Hostel ki chhat par woh roz shaam baithti, aur saamne wali "
             "building ki ek khidki mein ek diya jalta dikhta. Ek din usne socha, shayad wahan bhi koi apne ghar se door hai. "
             "Agli shaam usne bhi apni khidki par ek chhota sa bulb laga diya. Teesre din saamne wali khidki se kisi ne haath "
             "hilaaya. Na naam pata tha, na aawaaz suni thi, par us raat Riya ko pehli baar laga ki shehar itna ajnabi nahi hai. "
             "Kabhi kabhi apnapan ek chhoti si roshni se shuru hota hai, jo hum khud jalaate hain."},
    {"title": "Maa ki dabba wali chitthi",
     "text": "Aman ne exam ke pehle raat ghar se aaya purana tiffin khola, jo kab se almaari mein pada tha. Andar ek "
             "chhota sa kaagaz tha, jo usne pehle kabhi dhyaan se nahi dekha. Usme bas likha tha: 'Khana time pe khana. Aur "
             "yaad rakhna, tum jitna sochte ho usse zyada mazboot ho.' Aman der tak us kaagaz ko dekhta raha. Phir usne "
             "kitaab kholi, aur pehli baar dar ki jagah ek ajeeb si himmat mehsoos hui. Ghar door ho sakta hai, par ghar ki "
             "baatein saath chalti hain."},
]
OFFLINE_QUOTES = [
    "Naya shehar abhi tumhe jaanta nahi, par ek din tumhari galiyan tumhe pehchaanengi. Bas chalte raho.",
    "Akela hona kamzor hona nahi hai. Tum apne liye ek nayi duniya bana rahe ho, aur woh himmat ka kaam hai.",
    "Aaj bas ek chhota kadam kaafi hai. Kal ka bojh aaj mat uthao.",
    "Ghar ki yaad aana matlab tumhare paas koi aisa hai jo tumhe yaad karta hai. Kitni pyaari baat hai na.",
    "Thak gaye ho toh ruk jao, haar mat maano. Saans lo, phir chalenge.",
    "Jo log tumse pyaar karte hain, woh tumhari jeet ka intezaar kar rahe hain. Aur tum wahan pahunchoge.",
]
# Pakke tathya (aam taur par maane hue), source ke saath
OFFLINE_FACTS = [
    {"title": "Octopus ke teen dil", "text": "Octopus ke teen dil hote hain: do gill ke liye aur ek baaki shareer ke liye. "
     "Aur uska khoon neela hota hai, kyunki usme copper wala protein hota hai.", "source": "Smithsonian Ocean"},
    {"title": "Venus ka lamba din", "text": "Venus grah par ek din, yaani apni dhuri par ek chakkar, lagbhag 243 Earth din "
     "ka hota hai, jabki Sooraj ka ek chakkar sirf lagbhag 225 din mein. Yaani wahan din, saal se lamba hai!", "source": "NASA"},
    {"title": "Kela ek berry hai", "text": "Botany ke hisaab se kela ek berry hai, par strawberry berry nahi hai. "
     "Naam aur science hamesha ek jaise nahi chalte.", "source": "Encyclopaedia Britannica"},
    {"title": "Chandrayaan-3", "text": "23 August 2023 ko Bharat ke Chandrayaan-3 ne chaand ke south pole ke paas safal "
     "landing ki. Is ilaake mein utarne wala Bharat duniya ka pehla desh bana.", "source": "ISRO"},
    {"title": "Bijli ki garmi", "text": "Aasmaan ki bijli ki ek chamak lagbhag 30,000 degree Celsius tak garam ho sakti hai, "
     "jo Sooraj ki satah se kai guna zyada hai.", "source": "NOAA National Weather Service"},
]


def _mood(m: str | None) -> str:
    return m if m in MOODS else "homesick"


def _first_name() -> str:
    return user_name() or account_name() or ""


# ---------- Kahani ----------
STORY_SCHEMA = {"type": "OBJECT", "properties": {"title": {"type": "STRING"}, "text": {"type": "STRING"}},
                "required": ["title", "text"]}


def make_story(mood: str) -> dict:
    name = _first_name()
    prompt = (
        "Write a short ORIGINAL story (180-260 words) in warm, simple Hinglish (Hindi in Roman letters mixed with"
        " easy English), to be read aloud. The listener is a young person living away from home in a new city,"
        f" feeling {mood}. Make it gentle and hopeful, with a small real-life moment (hostel, train, chai, a call"
        " from home, a new friend). No preaching, no moral lecture at the end, no famous people, no violence."
        + (f" You may use the listener's first name '{name}' once if it fits, but the main character is someone else." if name else "")
        + " Return JSON with a short title and the story text."
    )
    out = generate_json(prompt, STORY_SCHEMA, temperature=0.9)
    if out and len(out.get("text", "").split()) >= 60:
        return {"title": out.get("title", "").strip() or "Ek kahani", "text": out["text"].strip(), "source": "ai"}
    return {**random.choice(OFFLINE_STORIES), "source": "offline"}


# ---------- Hausla ----------
QUOTE_SCHEMA = {"type": "OBJECT", "properties": {"text": {"type": "STRING"}}, "required": ["text"]}


def make_quote(mood: str) -> dict:
    name = _first_name()
    prompt = (
        "Write ONE short original motivational line (max 30 words) in warm Hinglish for someone living away from"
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
        "Retell this historical fact in simple, friendly Hinglish (Hindi in Roman letters + easy English) in 3-4"
        " short sentences, to be read aloud to a curious young listener. Start with 'Aaj ke din'."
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
    return {"title": out.get("title", "").strip() or f"Aaj ke din, {ev['year']}", "text": out["text"].strip()}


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
        return {"title": f"Aaj ke din, {ev['year']}", "text": f"Aaj ke din, {date_label} {ev['year']} ko: {ev['text']}",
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
