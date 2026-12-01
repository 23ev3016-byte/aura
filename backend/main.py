import html
import os
import time
from pathlib import Path

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

# .env se secret key padho (GitHub par nahi jaati)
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

# Cache: ek hi mood ke liye baar-baar YouTube ko call na karein (daily limit bachao)
CACHE: dict[str, tuple[float, list[dict]]] = {}
CACHE_TTL = 6 * 60 * 60  # 6 ghante


@app.get("/api/health")
def health():
    return {"status": "ok", "message": "Hello from Aura backend 🎵"}


@app.get("/api/songs")
async def songs(mood: str = "neutral"):
    mood = mood.lower()
    if mood not in MOOD_QUERIES:
        raise HTTPException(400, f"Unknown mood: {mood}")
    if not YOUTUBE_API_KEY:
        raise HTTPException(500, "YOUTUBE_API_KEY .env mein nahi mili")

    cached = CACHE.get(mood)
    if cached and time.time() - cached[0] < CACHE_TTL:
        return {"mood": mood, "cached": True, "songs": cached[1]}

    params = {
        "part": "snippet",
        "q": MOOD_QUERIES[mood],
        "type": "video",
        "videoCategoryId": "10",      # 10 = Music
        "videoEmbeddable": "true",    # sirf wahi jo app mein baj sakein
        "maxResults": 15,
        "key": YOUTUBE_API_KEY,
    }
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.get("https://www.googleapis.com/youtube/v3/search", params=params)
    if r.status_code != 200:
        raise HTTPException(502, f"YouTube API error: {r.text[:200]}")

    result = [
        {
            "videoId": it["id"]["videoId"],
            "title": html.unescape(it["snippet"]["title"]),
            "channel": it["snippet"]["channelTitle"],
            "thumbnail": it["snippet"]["thumbnails"]["medium"]["url"],
        }
        for it in r.json().get("items", [])
    ]
    CACHE[mood] = (time.time(), result)
    return {"mood": mood, "cached": False, "songs": result}