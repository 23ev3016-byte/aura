"""📰 Khabrein: Google News RSS (free, no key). Morning briefing, Aura Live, chat aur Home ka news card
sab yahin se lete hain.

- topic: top / india / world / sports / tech / business / entertainment / science / health,
  ya koi bhi shabd ("cricket", "ISRO") → Google News search.
- lang: "hi" (Hindi) ya "en" (English, India).
- gentle=True: maut, hinsa, haadse wali khabrein hata do (udaas user ke liye; keyword list, heuristic).
Har (topic, lang) 30 minute cache: Google ko baar-baar nahi pukarte.
"""
from __future__ import annotations

import time
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from urllib.parse import quote_plus

import httpx
from fastapi import APIRouter, Query

from safety import is_dark

router = APIRouter()

TTL = 30 * 60
BASE = "https://news.google.com/rss"
LANGS = {"hi": "hl=hi&gl=IN&ceid=IN:hi", "en": "hl=en-IN&gl=IN&ceid=IN:en"}
SECTIONS = {
    "india": "NATION", "world": "WORLD", "sports": "SPORTS", "tech": "TECHNOLOGY", "business": "BUSINESS",
    "entertainment": "ENTERTAINMENT", "science": "SCIENCE", "health": "HEALTH",
}
# Bolne / likhne mein aane wale shabd → section
ALIASES = {
    "top": "top", "aaj": "top", "today": "top", "headlines": "top", "latest": "top", "": "top", "khabar": "top",
    "news": "top", "taaza": "top",
    "india": "india", "bharat": "india", "desh": "india", "national": "india", "nation": "india", "भारत": "india",
    "world": "world", "duniya": "world", "international": "world", "videsh": "world", "दुनिया": "world",
    "sports": "sports", "sport": "sports", "khel": "sports", "खेल": "sports",
    "tech": "tech", "technology": "tech", "gadgets": "tech", "ai": "tech", "टेक": "tech",
    "business": "business", "market": "business", "share market": "business", "economy": "business",
    "vyapar": "business", "kaarobar": "business",
    "entertainment": "entertainment", "bollywood": "entertainment", "movies": "entertainment",
    "film": "entertainment", "films": "entertainment", "manoranjan": "entertainment",
    "science": "science", "vigyan": "science", "space": "science",
    "health": "health", "sehat": "health", "swasthya": "health", "fitness": "health",
}
LABELS = {
    "top": "Aaj ki badi khabrein", "india": "Desh", "world": "Duniya", "sports": "Khel", "tech": "Tech",
    "business": "Business", "entertainment": "Entertainment", "science": "Science", "health": "Sehat",
}

# Bhaari mood (moodlog ke "bhaari" jaise) → gentle khabrein
HEAVY = {"sad", "angry", "fear", "disgust", "contempt", "lonely", "anxious"}

_cache: dict[tuple[str, str], tuple[float, list[dict]]] = {}


def resolve(topic: str | None) -> str:
    """'cricket ki khabar' → 'cricket' (search), 'khel' → 'sports' (section)."""
    t = (topic or "").strip().lower()
    for w in (" ki khabar", " ki khabrein", " ki news", " news", " khabar", " khabrein", " ke baare mein"):
        if t.endswith(w):
            t = t[: -len(w)].strip()
    return ALIASES.get(t, t[:60])


def feed_url(topic: str, lang: str) -> str:
    q = LANGS.get(lang, LANGS["hi"])
    if topic == "top":
        return f"{BASE}?{q}"
    if topic in SECTIONS:
        return f"{BASE}/headlines/section/topic/{SECTIONS[topic]}?{q}"
    return f"{BASE}/search?q={quote_plus(topic)}+when:2d&{q}"


def parse(xml: bytes) -> list[dict]:
    items = []
    for it in ET.fromstring(xml).iter("item"):
        title = (it.findtext("title") or "").strip()
        if not title:
            continue
        head, _, source = title.rpartition(" - ")  # "Khabar - Dainik Jagran" → khabar + source
        src = (it.findtext("source") or source or "").strip()
        when = None
        try:
            when = parsedate_to_datetime(it.findtext("pubDate") or "").isoformat()
        except (TypeError, ValueError):
            pass
        items.append({"title": head or title, "source": src, "link": (it.findtext("link") or "").strip(), "published": when})
    return items


def is_gentle(item: dict) -> bool:
    return not is_dark(item["title"])


async def headlines(topic: str | None = "top", lang: str = "hi", n: int = 6, gentle: bool = False) -> list[dict]:
    """Taazi khabrein. Internet / Google fail → purana cache (ho toh), warna khaali list. Kabhi exception nahi."""
    t = resolve(topic)
    lang = lang if lang in LANGS else "hi"
    key = (t, lang)
    at, items = _cache.get(key, (0.0, []))
    if time.time() - at >= TTL or not items:
        try:
            async with httpx.AsyncClient(timeout=8, follow_redirects=True) as c:
                r = await c.get(feed_url(t, lang), headers={"User-Agent": "Mozilla/5.0 (Aura)"})
                r.raise_for_status()
            items = parse(r.content)
            _cache[key] = (time.time(), items)
            if len(_cache) > 200:  # free-text topics se cache phoole nahi
                _cache.pop(min(_cache, key=lambda k: _cache[k][0]))
        except Exception as e:
            print(f"[news] fail ({t}, {lang}): {type(e).__name__}: {e}")
    if gentle:
        items = [i for i in items if is_gentle(i)]
    # Ek hi khabar alag sources se → pehli hi rakho
    seen, out = set(), []
    for i in items:
        k = i["title"].lower()[:60]
        if k not in seen:
            seen.add(k)
            out.append(i)
    return out[:n]


def label(topic: str | None) -> str:
    t = resolve(topic)
    return LABELS.get(t, t.title())


def spoken(items: list[dict], topic: str | None = "top", k: int = 3) -> str:
    """Chat ke jawab ke liye: 'Khel ki khabrein: 1) ... 2) ...'. Sirf asli headlines, Gemini ka kuch nahi."""
    if not items:
        return "Abhi khabrein nahi mil paayi (internet ya Google News se dikkat). Thodi der baad poochho?"
    lines = " ".join(f"{n}) {i['title']}." for n, i in enumerate(items[:k], 1))
    return f"{label(topic)}: {lines} Aur sunoge?"


@router.get("/api/news")
async def api_news(topic: str = "top", lang: str = "hi", n: int = Query(8, ge=1, le=20), gentle: bool = False):
    items = await headlines(topic, lang, n, gentle)
    return {"topic": resolve(topic), "label": label(topic), "lang": lang, "items": items}
