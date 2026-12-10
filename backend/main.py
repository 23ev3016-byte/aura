import html
import os
import re
import time
from pathlib import Path

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from brain import think
from live import router as live_router
from memory import router as memory_router
from stt import transcribe_bytes
from wake import router as wake_router

# .env se secret keys padho (GitHub par nahi jaati)
load_dotenv(Path(__file__).parent / ".env")
YOUTUBE_API_KEY = os.getenv("YOUTUBE_API_KEY")

app = FastAPI(title="Aura API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Har mood ke liye YouTube search query
MOOD_QUERIES = {
    "happy": "happy bollywood songs",
    "neutral": "lofi hindi chill songs",
    "sad": "sad hindi songs",
    "surprise": "party bollywood dance songs",
    "angry": "calm relaxing hindi songs",
    "fear": "soothing peaceful music",
    "disgust": "feel good bollywood songs",
    "contempt": "chill hindi indie songs",
}

# Cache: ek hi search baar-baar YouTube ko na bhejein (daily limit bachao)
CACHE: dict[str, tuple[float, list[dict]]] = {}
CACHE_TTL = 6 * 60 * 60  # 6 ghante

BAD_WORDS = ("jukebox", "non-stop", "nonstop", "mashup", "playlist", "full album", "hours")


def iso_to_seconds(d: str) -> int:
    # "PT4M13S" → 253
    m = re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", d)
    if not m:
        return 0
    h, mi, s = (int(x) if x else 0 for x in m.groups())
    return h * 3600 + mi * 60 + s


@app.get("/api/health")
def health():
    return {"status": "ok", "message": "Hello from Aura backend 🎵"}


@app.get("/api/songs")
async def songs(mood: str = "neutral", q: str | None = None):
    mood = mood.lower()
    if not q and mood not in MOOD_QUERIES:
        raise HTTPException(400, f"Unknown mood: {mood}")
    if not YOUTUBE_API_KEY:
        raise HTTPException(500, "YOUTUBE_API_KEY .env mein nahi mili")

    query = q.strip() if q else MOOD_QUERIES[mood]
    key = query.lower()
    cached = CACHE.get(key)
    if cached and time.time() - cached[0] < CACHE_TTL:
        return {"mood": mood, "cached": True, "songs": cached[1]}

    async with httpx.AsyncClient(timeout=10) as client:
        # 1) Search (100 units)
        r = await client.get(
            "https://www.googleapis.com/youtube/v3/search",
            params={
                "part": "snippet",
                "q": query,
                "type": "video",
                "videoCategoryId": "10",
                "videoEmbeddable": "true",
                "maxResults": 25,
                "key": YOUTUBE_API_KEY,
            },
        )
        if r.status_code != 200:
            raise HTTPException(502, f"YouTube search error: {r.text[:200]}")
        items = r.json().get("items", [])
        ids = [it["id"]["videoId"] for it in items]
        if not ids:
            return {"mood": mood, "cached": False, "songs": []}

        # 2) Duration nikaalo (sirf 1 unit)
        v = await client.get(
            "https://www.googleapis.com/youtube/v3/videos",
            params={"part": "contentDetails", "id": ",".join(ids), "key": YOUTUBE_API_KEY},
        )
        if v.status_code != 200:
            raise HTTPException(502, f"YouTube videos error: {v.text[:200]}")
        durations = {
            x["id"]: iso_to_seconds(x["contentDetails"]["duration"])
            for x in v.json().get("items", [])
        }

    result = []
    for it in items:
        vid = it["id"]["videoId"]
        title = html.unescape(it["snippet"]["title"])
        secs = durations.get(vid, 0)
        if not (120 <= secs <= 480):  # 2–8 min
            continue
        if any(w in title.lower() for w in BAD_WORDS):
            continue
        result.append({
            "videoId": vid,
            "title": title,
            "channel": it["snippet"]["channelTitle"],
            "thumbnail": it["snippet"]["thumbnails"]["medium"]["url"],
            "duration": secs,
        })

    CACHE[key] = (time.time(), result)
    return {"mood": mood, "cached": False, "songs": result}


@app.post("/api/transcribe")
async def transcribe(audio: UploadFile = File(...)):
    data = await audio.read()
    if not data:
        raise HTTPException(400, "Khaali audio")
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(413, "Audio 10 MB se bada hai")
    # Whisper heavy hai, isliye alag thread mein chalao (server atke nahi)
    return await run_in_threadpool(transcribe_bytes, data, audio.filename or "audio.webm")


class ChatIn(BaseModel):
    text: str
    face_mood: str | None = None


@app.post("/api/chat")
async def chat(body: ChatIn):
    if not body.text.strip():
        raise HTTPException(400, "Khaali text")
    try:
        return await run_in_threadpool(think, body.text, body.face_mood)
    except httpx.HTTPStatusError as e:
        raise HTTPException(502, f"Gemini error: {e.response.text[:300]}")


# 🎙️ Aura Live (WebSocket bridge) + 🗣️ wake word
app.include_router(live_router)
app.include_router(wake_router)
app.include_router(memory_router)  # 🧠 Memory page API
