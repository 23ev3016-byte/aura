"""🎤 Ga ke dhoondo: kaisi bhi aawaz mein gaane ka tukda → gaana.

Whisper bol likhta hai (~0.6 s) → Groq gpt-oss bol se gaana pehchaanta hai (~1 s). Pakka na ho → Gemini (seedha audio sunta hai), phir internet.
Sirf gungunana (bina bol): free cheezein yeh nahi pehchaantin (23 Dec 2026 naapa), isliye user se 3-4 shabd maangte hain.
Recording kahin save nahi hoti.
"""
import base64
import json
import os
from concurrent.futures import ThreadPoolExecutor

import httpx

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool

import quota
import stt
import websearch
from gemini import API, FAST_MODELS, generate_json, hedged
from music import MusicError, best_match, search_songs

router = APIRouter()
_pool = ThreadPoolExecutor(4, thread_name_prefix="sing")
CERTAIN = 80  # itna pakka → Gemini ka intezaar nahi
SURE = 60  # itna pakka ho tabhi apne aap baje, warna user chune
GUESS = {"type": "OBJECT", "properties": {"title": {"type": "STRING"}, "artist": {"type": "STRING"}, "sure": {"type": "INTEGER"}},
         "required": ["title", "artist", "sure"]}
SCHEMA = {"type": "OBJECT", "properties": {"words": {"type": "STRING"}, "guesses": {"type": "ARRAY", "items": GUESS}},
          "required": ["words", "guesses"]}
ASK = (
    "Someone is singing or humming part of a song, maybe badly, off-key or with wrong words, to find out which song it is. "
    "Most likely Hindi / Bollywood, Punjabi, Bhojpuri or English. Listen to the words first, then the tune.\n"
    "words: the words you hear, short, as sung (empty if only humming).\n"
    "guesses: up to 3 REAL songs, best first. title = the song's own name, artist = original singer, "
    "sure = 0-100, honest: above 80 only if the words clearly match that song's lyrics; a tune alone is at most 50. "
    "If there is no singing or you can't tell, return an empty list. Never invent a song."
)


def _listen(wav: bytes) -> dict:
    def call(model: str) -> dict:
        r = httpx.post(f"{API}/{model}:generateContent", headers={"x-goog-api-key": os.getenv("GEMINI_API_KEY") or ""}, timeout=20,
                       json={"contents": [{"role": "user", "parts": [
                           {"inline_data": {"mime_type": "audio/wav", "data": base64.b64encode(wav).decode()}}, {"text": ASK}]}],
                           "generationConfig": {"responseMimeType": "application/json", "responseSchema": SCHEMA, "temperature": 0.2}})
        r.raise_for_status()
        return json.loads(r.json()["candidates"][0]["content"]["parts"][0]["text"])
    try:
        return hedged(call, FAST_MODELS[:2], hedge_after=4, deadline=14)[0]
    except Exception as e:
        print(f"[sing] gemini fail: {type(e).__name__}: {str(e)[:100]}")
        return {}


def _words(wav: bytes) -> str:
    try:
        return stt._groq(wav, "sing.wav")["text"] if stt.GROQ_API_KEY else ""
    except Exception as e:
        print(f"[sing] whisper fail: {type(e).__name__}")
        return ""


def _clean(guesses) -> list[dict]:
    out, seen = [], set()
    for g in guesses if isinstance(guesses, list) else []:
        t = str(g.get("title") or "").strip()[:80] if isinstance(g, dict) else ""
        if t and t.lower() not in seen:
            seen.add(t.lower())
            out.append({"title": t, "artist": str(g.get("artist") or "").strip()[:60], "sure": max(0, min(100, int(g.get("sure") or 0)))})
    return sorted(out, key=lambda g: -g["sure"])[:3]


def _know(words: str) -> list[dict]:
    """Bol → gaana, model ki apni yaad se (internet nahi)."""
    if len(words.split()) < 3:
        return []
    try:
        r = httpx.post("https://api.groq.com/openai/v1/chat/completions", timeout=8,
                       headers={"Authorization": f"Bearer {os.getenv('GROQ_API_KEY', '')}"},
                       json={"model": "openai/gpt-oss-120b", "temperature": 0, "reasoning_effort": "low", "max_completion_tokens": 700,
                             "response_format": {"type": "json_object"}, "messages": [{"role": "user", "content": (
                                 "A speech-to-text tool wrote down someone singing part of a song. The script or spelling may be wrong (Hindi written "
                                 "in Urdu letters, misheard words). Which REAL song is it? Most likely Hindi / Bollywood, Punjabi, Bhojpuri or English.\n"
                                 'Answer JSON: {"guesses": [{"title", "artist", "sure"}]}, best first, max 3. title and artist in English letters. '
                                 "sure = 0-100, honest: above 80 only if you clearly recognise these words from that song's lyrics. "
                                 "If it is ordinary talk and not a lyric you know, return an empty list. Never invent a song.\nHEARD: " + words[:300])}]})
        r.raise_for_status()
        return _clean(json.loads(r.json()["choices"][0]["message"]["content"]).get("guesses"))
    except Exception as e:
        print(f"[sing] groq fail: {type(e).__name__}: {str(e)[:80]}")
        return []


def _from_words(words: str) -> list[dict]:
    """Bol se: internet par dhoondho, phir jawab se naam nikaalo."""
    if len(words.split()) < 4 or not quota.take("web"):
        return []
    found = websearch.ask(f'Which song has these lyrics (typed from bad singing, words may be wrong): "{words[:200]}"? Give song title and singer.', "english")
    if not found:
        return []
    out = generate_json("From this web answer list the songs it names as matching the lyrics (best first, max 3). sure = 0-100: how well the "
                        f"answer supports it. Empty list if it found none.\nLYRICS HEARD: {words[:200]}\nWEB ANSWER: {found['answer'][:1500]}",
                        SCHEMA, temperature=0)
    return _clean((out or {}).get("guesses"))


def identify(wav: bytes) -> dict:
    listening = _pool.submit(_listen, wav)
    text = _words(wav)
    guesses = _know(text)
    how = "words"
    if not guesses or guesses[0]["sure"] < CERTAIN:
        heard = listening.result()
        guesses, how = _clean([*guesses, *_clean(heard.get("guesses"))]), "audio"
        text = text if len(text.split()) > 2 else str(heard.get("words") or "").strip()
        if not guesses or guesses[0]["sure"] < SURE:
            guesses, how = _clean([*_from_words(text), *guesses]), "web"
    print(f"[sing] {how}: {len(guesses)} andaze, sabse pakka {guesses[0]['sure'] if guesses else 0}")
    return {"words": text[:200] if len(text.split()) > 1 else "", "guesses": guesses}


@router.post("/api/sing")
async def api_sing(audio: UploadFile = File(...)):
    wav = await audio.read()
    if len(wav) < 16000 or len(wav) > 2 * 1024 * 1024 or wav[:4] != b"RIFF":
        raise HTTPException(400, "Sing for a few seconds and try again.")
    quota.require("sing")
    out = await run_in_threadpool(identify, wav)
    out["song"] = None
    if out["guesses"]:
        g = out["guesses"][0]
        q = f"{g['title']} {g['artist']}".strip()
        try:
            songs, _ = await search_songs(q=q, kind="find")
            out["song"] = best_match(songs, q)
        except (MusicError, httpx.HTTPError) as e:
            print(f"[sing] youtube: {e}")
            out["note"] = getattr(e, "message", "Can't reach YouTube right now.")
    out["sure"] = bool(out["song"]) and out["guesses"][0]["sure"] >= SURE
    return out
