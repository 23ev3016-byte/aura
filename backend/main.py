import asyncio
import logging
import os
import re
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path

# Logs mein emoji hain → file/server par cp1252 encoding se crash hota tha. Hamesha UTF-8.
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")


class _HideToken(logging.Filter):
    """🔒 WebSocket ka login token URL mein hota hai: log mein kabhi na likhe."""

    def filter(self, r: logging.LogRecord) -> bool:
        if isinstance(r.args, tuple):
            r.args = tuple(re.sub(r"token=[^&\s\"]+", "token=***", a) if isinstance(a, str) else a for a in r.args)
        return True


for _n in ("uvicorn.access", "uvicorn.error"):
    logging.getLogger(_n).addFilter(_HideToken())

import httpx
import sing
import likes
import moods
import taste
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from backup import daily_backup
from brain import think
from daily import router as daily_router
from fun import router as fun_router
from home import router as home_router
from messages import router as messages_router
from tts import router as tts_router
from users import AuthMiddleware
from users import router as users_router
from live import router as live_router
from memory import log_play
from memory import router as memory_router
from moodlog import router as mood_router
import journey
from journey import router as journey_router
import news
from news import router as news_router
from music import MusicError, pick_media, pick_song, search_songs, songs_info, then_play
import quota
from privacy import router as privacy_router
from safety import CRISIS_REPLY, HELPLINE, looks_like_crisis
from recall import delete_session, flush_idle_chats, list_sessions
from stt import transcribe_bytes
import reminders
from voicenotes import router as voice_router
from wake import router as wake_router
from wake_voice import router as wake_voice_router

# .env se secret keys padho (GitHub par nahi jaati)
load_dotenv(Path(__file__).parent / ".env")

FLUSH_EVERY_SEC = 120  # 🧠 har 2 min: jo chat 10 min se chup hai uski yaad (summary) banao


async def _flush_loop():
    while True:
        try:
            n = await asyncio.to_thread(flush_idle_chats)  # server start par bhi (purani bachi baatcheet)
            if n:
                print(f"[recall] 🧹 {n} chup baatcheet ki summary bani")
        except Exception as e:  # loop kabhi na ruke
            print(f"[recall] flush loop error: {type(e).__name__}: {e}")
        try:
            await asyncio.to_thread(taste.label_songs)
            saved = await asyncio.to_thread(daily_backup)
            if saved:
                print(f"[backup] 💾 {saved.name}")
        except Exception as e:
            print(f"[backup] ❌ {type(e).__name__}: {e}")
        await asyncio.sleep(FLUSH_EVERY_SEC)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = asyncio.create_task(_flush_loop())
    yield
    task.cancel()


app = FastAPI(title="Aura API", lifespan=lifespan)

# 👤 Har request par "ye kaun hai" (login token → user). CORS iske bahar hai (neeche add hua = bahar wala),
# taaki 401 jawab par bhi CORS headers lagein.
app.add_middleware(AuthMiddleware)

# Kaunse frontend address backend ko bula sakte hain (.env: ALLOWED_ORIGINS, comma se alag)
ALLOWED_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    return {"status": "ok", "message": "Hello from Aura backend 🎵"}


@app.get("/api/songs")
async def songs(mood: str = "neutral", q: str | None = None):
    # YouTube search ka asli kaam music.py mein hai (Live mode bhi wahi use karta hai)
    try:
        result, cached = await search_songs(mood, q)
    except MusicError as e:
        raise HTTPException(e.status, e.message)
    # fit = user ki pasand se kitna mel (player zyada fit wala zyada chunta hai)
    return {"mood": mood.lower(), "cached": cached, "songs": [{**s, "fit": w} for s, w in zip(result, taste.weights(result))]}


@app.get("/api/songs/info")
async def songs_named(ids: str):
    """▶ YouTube ne agla kya chuna (player se ids) → naam, singer, lambai."""
    return {"songs": await songs_info(ids[:700].split(","))}


@app.get("/api/search")
async def search(q: str):
    """🔍 User khud gaana dhoonde: YouTube ka order, kuch chhanta nahi. Enter par hi (har search = quota)."""
    q = " ".join(q.split())[:120]
    if len(q) < 2:
        raise HTTPException(400, "Type a song, artist or album")
    try:
        result, cached = await search_songs(q=q, kind="find")
    except MusicError as e:
        raise HTTPException(e.status, e.message)
    except httpx.HTTPError:
        raise HTTPException(502, "Can't reach YouTube right now. Check the internet.")
    return {"q": q, "cached": cached, "songs": result}


@app.post("/api/transcribe")
async def transcribe(audio: UploadFile = File(...)):
    data = await audio.read()
    if not data:
        raise HTTPException(400, "Khaali audio")
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(413, "Audio is larger than 10 MB")
    quota.require("stt")
    # Whisper heavy hai, isliye alag thread mein chalao (server atke nahi)
    return await run_in_threadpool(transcribe_bytes, data, audio.filename or "audio.webm")


class ChatIn(BaseModel):
    text: str
    face_mood: str | None = None
    fast: bool = False  # ⚡ emoji / rang / gesture jaise chhote inputs
    no_music: bool = False  # gaana pehle hi shuru ho chuka (⚡ quick-song) → sirf jawab
    typed: bool = False  # 💬 chat box: jawab padha jaata hai → ChatGPT jaisa poora jawab


@app.post("/api/chat")
async def chat(body: ChatIn):
    if not body.text.strip():
        raise HTTPException(400, "Empty text")
    if not quota.take("chat"):
        # Limit khatam ho tab bhi mushkil waqt mein helpline (Hard Rule 5)
        if looks_like_crisis(body.text):
            return {"reply": CRISIS_REPLY, "language": "hinglish", "mood": "sad", "song_query": "",
                    "play_music": False, "play_favourites": False, "crisis": True, "helpline": HELPLINE, "model": "fallback"}
        raise HTTPException(429, quota.message("chat"))
    try:
        t0 = time.perf_counter()
        out = await run_in_threadpool(think, body.text, body.face_mood, body.fast, body.typed)
        t_brain = time.perf_counter() - t0
    except httpx.HTTPStatusError as e:
        raise HTTPException(502, f"Gemini error: {e.response.text[:300]}")
    if out.get("crisis"):
        return out  # mushkil waqt mein gaana nahi ❤️
    if out.get("open_party"):
        out["play_music"] = out["play_favourites"] = False  # 🎉 party screen khud gaane chunegi
        return out
    goal = (out.pop("journey_goal", None) or "").strip()
    start = (out.pop("journey_start", None) or "").strip()
    if goal:
        # 🌈 Gaane player khud padaav-dar-padaav chalayega
        out["journey"] = journey.plan(start or out.get("mood") or body.face_mood, goal)
        out["play_music"] = out["play_favourites"] = False
        return out
    topic = (out.pop("news_topic", None) or "").strip()
    if topic:
        # 📰 Asli headlines, Gemini ki apni nahi. Bhaari mood → dukh wali khabrein hata do
        lang = "en" if (out.get("language") or "").lower().startswith("en") else "hi"
        items = await news.headlines(topic, lang, 6, gentle=(out.get("mood") or body.face_mood) in news.HEAVY)
        out["reply"] = news.spoken(items, topic)
        out["news"] = {"label": news.label(topic), "items": items}
        out["play_music"] = out["play_favourites"] = False
        return out
    if body.no_music:
        print(f"[chat] ⚡🧠 {t_brain:.1f}s ({out.get('model')}) · gaana pehle hi baj raha")
        return out
    if out.get("call") or out.get("voice_note") or out.get("open_home") or out.get("screen") or out.get("draft") or out.get("web") or out.get("action") or out.get("reminders_changed") or not (out.get("play_music") or out.get("play_favourites")):
        return out  # sirf baatcheet / call card → gaana mat badlo
    # Gaana backend chunta hai (Live jaisa) → tumhari baat ke saath database mein save
    t1 = time.perf_counter()
    try:
        kind = out.get("play_kind") or "song"
        if kind in ("story", "podcast"):
            song = await pick_media(kind, out.get("song_query", ""))  # 📖 / 🎧 lambi videos
        else:
            song = await pick_song(out.get("song_query", ""), out.get("mood", "neutral"), bool(out.get("play_favourites")),
                                   exact=bool(out.get("exact_song")), for_me=bool(out.get("for_me")))
    except MusicError as e:
        print(f"[music] {e.message}")
        song = None
    if song:
        out["song"] = song
        out["queue"] = await then_play(song, bool(out.get("play_favourites")), bool(out.get("for_me")))
        out["play_id"] = log_play(song, out.get("mood"), out.get("song_query"), "chat", body.text)
        print(f"[music] ▶ (chat) {song['title']}")
    print(f"[chat] {'⚡' if body.fast else ''}🧠 {t_brain:.1f}s ({out.get('model')}) · 🎵 {time.perf_counter() - t1:.1f}s")
    return out


@app.get("/api/sessions")
def sessions():
    # Purani baatcheet ke summaries (Memory page ke liye)
    return {"sessions": list_sessions()}


@app.delete("/api/sessions/{sid}")
def remove_session(sid: int):
    if not delete_session(sid):
        raise HTTPException(404, "Conversation not found")
    return {"ok": True}


# 🎙️ Aura Live (WebSocket bridge) + 🗣️ wake word + 🧠 memory
app.include_router(live_router)
app.include_router(wake_router)
app.include_router(wake_voice_router)  # 🎯 "Hey Aura" apni aawaz mein
app.include_router(memory_router)
app.include_router(mood_router)  # 📈 mood history graph
app.include_router(news_router)  # 📰 khabrein (Google News RSS)
app.include_router(journey_router)  # 🌈 mood safar
app.include_router(voice_router)  # 🎙️ family voice notes
app.include_router(daily_router)  # 🌅 morning / 🌙 night mode
app.include_router(home_router)  # 🏠 Home Mode: kahani / hausla / kuch naya jaano
app.include_router(fun_router)  # 🎨 doodle / photo / air-writing + imported playlist
app.include_router(messages_router)  # 📩 WhatsApp ke message (user ki marzi se)
app.include_router(tts_router)
app.include_router(likes.router)  # ❤️
app.include_router(moods.router)  # 😊 mood pages
app.include_router(taste.router)  # 🎧 pasand + aaj ke chune gaane
app.include_router(reminders.router)  # ⏰
app.include_router(sing.router)  # 🎤 ga ke dhoondo
app.include_router(users_router)  # 👤 login (Google) / local mode
app.include_router(privacy_router)  # 🔒 apna data download / sab bhool jao  # 🔊 Aura ki aawaz (Gemini TTS)

# 🌐 Ek hi address: frontend ka build (frontend/dist) bhi yahi backend de — tunnel/deploy ke liye.
# Pehle `npm run build:live` (frontend mein). dist na ho toh kuch nahi badalta (dev mein Vite chalta hai).
FRONTEND_DIST = Path(os.getenv("FRONTEND_DIST") or Path(__file__).resolve().parent.parent / "frontend" / "dist")
if FRONTEND_DIST.is_dir() and os.getenv("SERVE_FRONTEND", "1") != "0":
    from fastapi.staticfiles import StaticFiles

    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
