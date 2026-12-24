"""🎨 Fun inputs: doodle / photo (OCR) / air-writing ko Gemini Vision se samjho + 📃 imported playlist."""
import base64
import quota
import json
import os
import re
import time
from pathlib import Path

import httpx
from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from db import _conn, add_user_col, uid
from memory import log_play
from lang import song_word
from music import MusicError, pick_song

load_dotenv(Path(__file__).parent / ".env")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
MODELS = ["gemini-flash-latest", "gemini-3.6-flash", "gemini-3.5-flash-lite"]   # photo: gehri samajh (Hindi handwriting, lyrics)
FAST_MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest"]  # ⚡ doodle / hawa: chhota kaam
MAX_IMAGE_BYTES = 6 * 1024 * 1024

router = APIRouter()

PROMPTS = {
    "doodle": (
        "The user drew this doodle in a music app to show how they feel or what they want. Describe briefly what "
        "is drawn and what mood/vibe it suggests. kind = 'doodle'. chat_text = a first-person message for the "
        "music assistant, e.g. '(I drew a doodle: a rainy window and a small sad face. Mood: lonely, quiet.)'. "
        "song_query = a short YouTube search for Hindi/Bollywood songs that fit the doodle's mood."
    ),
    "airwrite": (
        "This image shows letters the user wrote in the AIR with a finger (webcam fingertip trail, white strokes, "
        "may be shaky, joined or slanted). Read the word(s) — English or Hindi (Devanagari or Roman). kind = "
        "'airwrite', text = what you read (best guess). chat_text = exactly the text they wrote, as their message. "
        "song_query = a short YouTube search for songs that fit what they wrote (a mood, artist, song, vibe; default "
        "Hindi/Bollywood), or empty if it has nothing to do with music or mood."
    ),
    "photo": (
        "The user shared a photo/screenshot in a music app. Decide what it is:\n"
        "- 'lyrics': song lyrics → fill song_title and artist if you can identify the song (best guess), "
        "text = a few lines you can read.\n"
        "- 'playlist': a list of songs (playlist screenshot, notes) → songs = every song you can read "
        "(title + artist if visible), max 50.\n"
        "- 'text': any other writing (diary page, shayari, notes, a message, a poem by the user) → text = the "
        "full text you read (Hindi/English/any script, keep the original script). "
        "chat_text = '(I am showing you something I wrote/read: \"<short version>\")' so the assistant can "
        "respond to it like a friend.\n"
        "- 'other': a normal photo with no real text → describe its mood; chat_text = '(I shared a photo: ...)'.\n"
        "Never invent text you cannot read."
    ),
}

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "kind": {"type": "STRING", "enum": ["doodle", "airwrite", "lyrics", "playlist", "text", "other"]},
        "description": {"type": "STRING"},
        "text": {"type": "STRING"},
        "song_title": {"type": "STRING"},
        "artist": {"type": "STRING"},
        "songs": {
            "type": "ARRAY",
            "items": {"type": "OBJECT", "properties": {"title": {"type": "STRING"}, "artist": {"type": "STRING"}},
                      "required": ["title"]},
        },
        "chat_text": {"type": "STRING"},
        "song_query": {"type": "STRING"},
        "mood": {"type": "STRING", "enum": ["happy", "neutral", "sad", "surprise", "angry", "fear"]},
    },
    "required": ["kind", "chat_text", "song_query"],  # song_query zaroori → gaana turant (khaali ho sakta hai)
}


def init_fun() -> None:
    with _conn() as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS imported_songs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                artist TEXT,
                added_at REAL NOT NULL,
                play_count INTEGER NOT NULL DEFAULT 0
            )"""
        )
        add_user_col(con, "imported_songs")  # 👤 har user ki apni list


def _vision(mode: str, mime: str, data_b64: str) -> dict:
    last = None
    for model in (MODELS if mode == "photo" else FAST_MODELS):
        try:
            r = httpx.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                headers={"x-goog-api-key": GEMINI_API_KEY},
                json={
                    "contents": [{"role": "user", "parts": [
                        {"inline_data": {"mime_type": mime, "data": data_b64}},
                        {"text": PROMPTS[mode]},
                    ]}],
                    "generationConfig": {"responseMimeType": "application/json", "responseSchema": SCHEMA,
                                         "temperature": 0.3},
                },
                timeout=45,
            )
            r.raise_for_status()
            out = json.loads(r.json()["candidates"][0]["content"]["parts"][0]["text"])
            out["model"] = model
            return out
        except Exception as e:
            last = e
            print(f"[fun] {model} fail: {type(e).__name__}: {e}")
    raise HTTPException(502, f"Gemini Vision is not responding: {last}")


def save_imported(songs: list[dict]) -> int:
    """Playlist ke gaane (duplicate chhod ke) apni list mein."""
    with _conn() as con:
        have = {(r["title"].lower(), (r["artist"] or "").lower())
                for r in con.execute("SELECT title, artist FROM imported_songs WHERE user_id=?", (uid(),))}
        added = 0
        for s in songs[:50]:
            title = (s.get("title") or "").strip()
            artist = (s.get("artist") or "").strip() or None
            if not title or (title.lower(), (artist or "").lower()) in have:
                continue
            con.execute("INSERT INTO imported_songs (title, artist, added_at, user_id) VALUES (?,?,?,?)",
                        (title, artist, time.time(), uid()))
            have.add((title.lower(), (artist or "").lower()))
            added += 1
    return added


class VisionIn(BaseModel):
    image: str          # data URL: "data:image/png;base64,...."
    mode: str = "photo"  # doodle / photo / airwrite


@router.post("/api/fun/vision")
async def api_vision(body: VisionIn):
    if body.mode not in PROMPTS:
        raise HTTPException(400, "Invalid mode")
    m = re.match(r"data:(image/[\w.+-]+);base64,(.+)", body.image, re.S)
    if not m:
        raise HTTPException(400, "Image data URL chahiye")
    mime, data = m.group(1), m.group(2)
    if len(base64.b64decode(data, validate=False)) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "Image is larger than 6 MB")
    quota.require("vision")
    t0 = time.perf_counter()
    out = await run_in_threadpool(_vision, body.mode, mime, data)
    kind = out.get("kind")
    print(f"[fun] 🎨 {body.mode} → {kind} ({time.perf_counter() - t0:.1f}s, {out.get('model')}): "
          f"{(out.get('text') or out.get('description') or '')[:80]} | 🎵 {out.get('song_query') or '-'}")
    if kind == "lyrics" and out.get("song_title"):
        who = f" by {out['artist']}" if out.get("artist") else ""
        out["chat_text"] = (f"(I'm showing you the lyrics of '{out['song_title']}'{who}. "
                            f"Please play exactly this song.)")
    if kind == "playlist":
        out["added"] = save_imported(out.get("songs") or [])
        out["chat_text"] = ""   # gaane list mein; Aura se baat ki zaroorat nahi
    return out


# ---------- ⚡ Turant gaana (emoji / rang / gesture) — Aura ka jawab saath-saath aata hai ----------

class QuickIn(BaseModel):
    query: str
    mood: str = "neutral"
    context: str | None = None


LANG_WORDS = ("hindi", "bollywood", "punjabi", "english", "tamil", "telugu", "bhojpuri", "marathi", "bengali",
              "gujarati", "haryanvi", "urdu", "kannada", "malayalam", "instrumental", "bhajan", "ghazal", "lofi")


def with_language(query: str) -> str:
    """'angry mood songs' → 'angry mood songs hindi' (warna YouTube Tamil/English de deta hai)."""
    q = query.strip()
    return q if any(w in q.lower() for w in LANG_WORDS) else f"{q} {song_word()}"


@router.post("/api/fun/quick-song")
async def api_quick_song(body: QuickIn):
    body.query = with_language(body.query)
    try:
        song = await pick_song(body.query, body.mood)
    except MusicError as e:
        raise HTTPException(e.status, e.message)
    if not song:
        raise HTTPException(404, "Song not found")
    play_id = log_play(song, body.mood, body.query, "fun", body.context)
    print(f"[fun] ⚡ {body.query} → {song['title']}")
    return {"song": song, "play_id": play_id}


# ---------- 📃 Imported playlist ----------

@router.get("/api/fun/playlist")
def api_playlist():
    with _conn() as con:
        rows = con.execute("SELECT * FROM imported_songs WHERE user_id=? ORDER BY added_at DESC, id", (uid(),)).fetchall()
    return {"songs": [dict(r) for r in rows]}


@router.post("/api/fun/playlist/{sid}/play")
async def api_playlist_play(sid: int):
    with _conn() as con:
        r = con.execute("SELECT * FROM imported_songs WHERE id=? AND user_id=?", (sid, uid())).fetchone()
    if not r:
        raise HTTPException(404, "Song not in the list")
    q = " ".join(x for x in [r["title"], r["artist"], "song"] if x)
    try:
        song = await pick_song(q, "neutral", exact=True)  # 🎯 list ka wahi gaana
    except MusicError as e:
        raise HTTPException(e.status, e.message)
    if not song:
        raise HTTPException(404, "Not found on YouTube")
    with _conn() as con:
        con.execute("UPDATE imported_songs SET play_count = play_count + 1 WHERE id=? AND user_id=?", (sid, uid()))
    play_id = log_play(song, None, q, "playlist", None)
    return {"song": song, "play_id": play_id, "query": q}


@router.delete("/api/fun/playlist/{sid}")
def api_playlist_delete(sid: int):
    with _conn() as con:
        con.execute("DELETE FROM imported_songs WHERE id=? AND user_id=?", (sid, uid()))
    return {"ok": True}


@router.delete("/api/fun/playlist")
def api_playlist_clear():
    with _conn() as con:
        n = con.execute("DELETE FROM imported_songs WHERE user_id=?", (uid(),)).rowcount
    return {"deleted": n}


init_fun()
