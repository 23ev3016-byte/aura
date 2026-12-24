"""🎵 YouTube se gaane dhoondhna aur chunna (main.py aur live.py dono yahi use karte hain)."""
import asyncio
import html
import json
import quota
import os
import random
import re
import time
from pathlib import Path

import httpx
from dotenv import load_dotenv

import taste
from lang import in_lang
from db import _conn
from likes import liked_songs
from memory import favourite_songs, recent_video_ids

load_dotenv(Path(__file__).parent / ".env")
YOUTUBE_API_KEY = os.getenv("YOUTUBE_API_KEY")

# Har mood ke liye YouTube search query
MOOD_QUERIES = {
    "happy": "happy bollywood songs",
    "neutral": "lofi hindi chill songs",
    "sad": "soothing comforting hindi songs",  # low = udaas / pareshan / gussa: teeno par chale. Sad gaane maango toh milenge
    "surprise": "party bollywood dance songs",
    "angry": "calm relaxing hindi songs",
    "fear": "soothing peaceful music",
    "disgust": "feel good bollywood songs",
    "contempt": "chill hindi indie songs",
}

# Cache: ek hi search baar-baar YouTube ko na bhejein (daily limit bachao)
CACHE: dict[str, tuple[float, list[dict]]] = {}
CACHE_TTL = 6 * 60 * 60  # 6 ghante
KEEP_SEC = 7 * 86400  # taiyaar (fix) list: 7 din, database mein, sab users ki saanjhi


def init_music() -> None:
    with _conn() as con:
        con.execute("CREATE TABLE IF NOT EXISTS search_cache (key TEXT PRIMARY KEY, at REAL NOT NULL, data TEXT NOT NULL)")


def _saved(key: str, stale: bool = False) -> list[dict] | None:
    with _conn() as con:
        r = con.execute("SELECT at, data FROM search_cache WHERE key=?", (key,)).fetchone()
    return json.loads(r["data"]) if r and (stale or time.time() - r["at"] < KEEP_SEC) else None


def peek(query: str, kind: str = "song") -> list[dict] | None:
    """Pehle se rakhi list (YouTube ko poochhe bina)."""
    key = f"{kind}:{query.strip().lower()}"
    hit = CACHE.get(key)
    return hit[1] if hit and time.time() - hit[0] < CACHE_TTL else _saved(key)

BAD_WORDS = ("jukebox", "non-stop", "nonstop", "mashup", "playlist", "full album", "hours")
# Kahani / podcast: lambi videos chahiye, aur "music" category nahi
MEDIA_KINDS = {
    "song": {"min": 120, "max": 480, "category": "10"},       # 2–8 min
    "story": {"min": 180, "max": 3600, "category": None},     # 3–60 min
    "podcast": {"min": 300, "max": 5400, "category": None},   # 5–90 min
    "find": {"min": 45, "max": 3600, "category": "10"},       # 🔍 user ne khud dhoondha: qawwali / jukebox bhi chalega
}
AVOID_RECENT = 15  # pichle itne gaane dobara na bajein (jab tak doosra option ho)


class MusicError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def iso_to_seconds(d: str) -> int:
    # "PT4M13S" → 253
    m = re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", d)
    if not m:
        return 0
    h, mi, s = (int(x) if x else 0 for x in m.groups())
    return h * 3600 + mi * 60 + s


async def search_songs(mood: str = "neutral", q: str | None = None, kind: str = "song",
                       keep: bool = False) -> tuple[list[dict], bool]:
    """keep = fix shabd (kisi ki apni search nahi) → 7 din database mein. YouTube search → (videos, cached?). Gaane: 2–8 min · kahani: 3–60 min · podcast: 5–90 min."""
    spec = MEDIA_KINDS.get(kind, MEDIA_KINDS["song"])
    mood = (mood or "neutral").lower()
    if not q and mood not in MOOD_QUERIES:
        raise MusicError(400, f"Unknown mood: {mood}")
    if not YOUTUBE_API_KEY:
        raise MusicError(500, "YOUTUBE_API_KEY .env mein nahi mili")

    query = q.strip() if q else in_lang(MOOD_QUERIES[mood])
    key = f"{kind}:{query.lower()}"
    ready = peek(query, kind)
    if ready is not None:
        return ready, True
    try:
        result = await _ask_youtube(query, kind, spec)
    except (MusicError, httpx.HTTPError):
        old = _saved(key, stale=True)  # limit khatam / internet nahi → purani list hi sahi
        if old:
            return old, True
        raise
    CACHE[key] = (time.time(), result)
    if result and (keep or not q):
        with _conn() as con:
            con.execute("INSERT OR REPLACE INTO search_cache VALUES (?,?,?)", (key, time.time(), json.dumps(result, ensure_ascii=False)))
    return result, False


async def _ask_youtube(query: str, kind: str, spec: dict) -> list[dict]:
    if not quota.take("youtube"):
        raise MusicError(429, quota.message("youtube"))

    async with httpx.AsyncClient(timeout=10) as client:
        # 1) Search (100 units)
        params = {
            "part": "snippet",
            "q": query,
            "type": "video",
            "videoEmbeddable": "true",
            "maxResults": 25,
            "key": YOUTUBE_API_KEY,
        }
        if spec["category"]:
            params["videoCategoryId"] = spec["category"]
        r = await client.get("https://www.googleapis.com/youtube/v3/search", params=params)
        if r.status_code != 200:
            print(f"[music] YouTube search {r.status_code}: {r.text[:200]}")
            if r.status_code in (403, 429) and "quota" in r.text.lower():
                raise MusicError(429, "Today's YouTube search limit is used up. Your liked and recent songs still play.")
            raise MusicError(502, "Song search isn't working right now. Try again in a moment.")
        items = r.json().get("items", [])
        ids = [it["id"]["videoId"] for it in items]
        if not ids:
            return []

        # 2) Duration nikaalo (sirf 1 unit)
        v = await client.get(
            "https://www.googleapis.com/youtube/v3/videos",
            params={"part": "contentDetails", "id": ",".join(ids), "key": YOUTUBE_API_KEY},
        )
        if v.status_code != 200:
            raise MusicError(502, f"YouTube videos error: {v.text[:200]}")
        durations = {
            x["id"]: iso_to_seconds(x["contentDetails"]["duration"])
            for x in v.json().get("items", [])
        }

    result = []
    for it in items:
        vid = it["id"]["videoId"]
        title = html.unescape(it["snippet"]["title"])
        secs = durations.get(vid, 0)
        if not (spec["min"] <= secs <= spec["max"]):
            continue
        if kind == "song" and any(w in title.lower() for w in BAD_WORDS):
            continue
        result.append({
            "videoId": vid,
            "title": title,
            "channel": html.unescape(it["snippet"]["channelTitle"]),
            "thumbnail": it["snippet"]["thumbnails"]["medium"]["url"],
            "duration": secs,
            "kind": "song" if kind == "find" else kind,
        })

    return result


INFO_MAX = 20 * 60  # isse lamba = jukebox, gaana nahi


def _embed_card(vid: str, title: str, channel: str, secs: int | None) -> dict:
    return {"videoId": vid, "title": title, "channel": channel, "duration": secs, "kind": "song",
            "thumbnail": f"https://i.ytimg.com/vi/{vid}/mqdefault.jpg"}


async def songs_info(ids: list[str]) -> list[dict]:
    """▶ YouTube ke chune agle gaanon ke naam, usi order mein. 50 gaane = 1 unit (search = 100).
    Quota khatam → pehle 5 ke naam oEmbed se (bina key, bina quota)."""
    ids = [i for i in dict.fromkeys(ids) if re.fullmatch(r"[\w-]{11}", i)][:50]
    if not ids:
        return []
    async with httpx.AsyncClient(timeout=8) as client:
        try:
            r = await client.get("https://www.googleapis.com/youtube/v3/videos",
                                 params={"part": "snippet,contentDetails,status", "id": ",".join(ids), "key": YOUTUBE_API_KEY or ""})
            found = {x["id"]: x for x in r.json().get("items", [])} if r.status_code == 200 else None
        except (httpx.HTTPError, ValueError):
            found = None
        if found is not None:
            out = []
            for i in ids:
                x = found.get(i)
                secs = iso_to_seconds(x["contentDetails"].get("duration", "")) if x else 0
                if x and x["status"].get("embeddable") and 0 < secs <= INFO_MAX:
                    out.append(_embed_card(i, x["snippet"]["title"], x["snippet"]["channelTitle"], secs))
            return out

        async def name(i: str) -> dict | None:
            try:
                r = await client.get("https://www.youtube.com/oembed", params={"url": f"https://www.youtube.com/watch?v={i}", "format": "json"})
                return _embed_card(i, r.json()["title"], r.json()["author_name"], None) if r.status_code == 200 else None
            except (httpx.HTTPError, ValueError, KeyError):
                return None
        return [s for s in await asyncio.gather(*(name(i) for i in ids[:5])) if s]


def _fresh_first(songs: list[dict]) -> dict | None:
    """Haal hi mein na baja ho aisa gaana chuno; sab baj chuke hon toh koi bhi."""
    if not songs:
        return None
    recent = set(recent_video_ids(AVOID_RECENT))
    fresh = [s for s in songs if s["videoId"] not in recent]
    pool = fresh or songs
    return random.choices(pool, taste.weights(pool))[0]  # 🎧 pasand ke singer thode zyada


async def pick_media(kind: str, query: str) -> dict | None:
    """📖 Kahani / 🎧 podcast YouTube se (lambi videos)."""
    items, _ = await search_songs("neutral", query, kind=kind if kind in MEDIA_KINDS else "story")
    return _fresh_first(items)


def _words(s: str) -> list[str]:
    return [w for w in re.findall(r"[a-z0-9\u0900-\u097f]+", s.lower()) if len(w) > 1]


def best_match(songs: list[dict], query: str) -> dict | None:
    """🎯 "Kesariya bajao" → wahi gaana: query ke sabse zyada shabd title mein; barabar ho toh YouTube ka order.
    Cover / remix / lofi / slowed tabhi jab maanga ho."""
    if not songs:
        return None
    want = _words(query)
    extra = {"cover", "remix", "lofi", "slowed", "reverb", "karaoke", "instrumental", "8d", "mashup", "reaction"}
    def score(i_s):
        i, s = i_s
        title = set(_words(s["title"]))
        hit = sum(1 for w in want if w in title)
        unwanted = sum(1 for w in extra if w in title and w not in want)
        return (hit - 2 * unwanted, -i)
    return max(enumerate(songs), key=score)[1]


async def pick_song(query: str, mood: str = "neutral", favourites: bool = False, exact: bool = False,
                    for_me: bool = False) -> dict | None:
    """Ek gaana chuno. favourites=True → user ki history se; exact=True → wahi naam wala gaana; warna random."""
    if for_me:  # "kuch bhi bajao" → aaj ke chune hue, uski pasand se
        song = _fresh_first((await taste.recommend())["songs"])
        if song:
            return song
        favourites = True
    if favourites:
        song = _fresh_first(favourite_songs(20))
        if song:
            return song
        # Abhi koi favourite nahi → search par wapas
    songs, _ = await search_songs(mood, query or None)
    if exact and query:
        return best_match(songs, query)  # 🎯 jo maanga wahi (haal mein baja ho tab bhi)
    return _fresh_first(songs)


async def then_play(song: dict, favourites: bool, for_me: bool) -> list[dict]:
    """"Mere favourite bajao" → ek gaana nahi, poori playlist: is gaane ke baad kya-kya (naya order har baar)."""
    if favourites:
        rest = liked_songs(200)
        if len(rest) < 5:
            rest = favourite_songs(30)
    elif for_me:
        rest = (await taste.recommend())["songs"]
    else:
        return []
    rest = [s for s in rest if s["videoId"] != song["videoId"]]
    random.shuffle(rest)
    return rest[:50]


init_music()
