"""🔊 Aura ki aawaz (chat box / emoji / DJ lines / briefing / Home Mode).

Pehle Sarvam AI (bulbul:v3, Indian lehja) agar SARVAM_API_KEY hai → fail / credit khatam → Gemini TTS → browser.
Live baatcheet ki aawaz Gemini Live ki hi hai (yahan se nahi).
"""
import hashlib
import re
import time
import quota
import io
import os
import wave
from base64 import b64decode
from collections import OrderedDict
from pathlib import Path

import httpx
from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response
from pydantic import BaseModel

from gemini import hedged

load_dotenv(Path(__file__).parent / ".env")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
# Live API ki default aawaz "Puck" hai → wahi yahan, taaki har jagah ek hi Aura lage (.env mein AURA_VOICE se badlo)
VOICE = os.getenv("AURA_VOICE", "Puck")
# 🌍 Kisi bhi bhasha mein: jo text hai usi bhasha/lehje mein (pehle "Hinglish" fix tha → Tamil bhi Hinglish lehje mein)
STYLE = ("warm, natural and friendly, like a close friend; speak in the same language and natural accent as the text "
         "; not like a news reader")
# 🇮🇳 Sarvam AI (bulbul:v3). Key na ho → seedha Gemini.
SARVAM_API_KEY = os.getenv("SARVAM_API_KEY", "").strip()
SARVAM_SPEAKER = os.getenv("SARVAM_SPEAKER", "priya").strip() or "priya"
SARVAM_SKIP_SEC = 10 * 60  # fail hua (credit khatam / down) → itni der seedha Gemini
_sarvam_failed_at = 0.0
# Lipi → Sarvam bhasha code
SCRIPT_LANG = [
    (re.compile(r"[\u0900-\u097F]"), "hi-IN"), (re.compile(r"[\u0980-\u09FF]"), "bn-IN"),
    (re.compile(r"[\u0A00-\u0A7F]"), "pa-IN"), (re.compile(r"[\u0A80-\u0AFF]"), "gu-IN"),
    (re.compile(r"[\u0B00-\u0B7F]"), "od-IN"), (re.compile(r"[\u0B80-\u0BFF]"), "ta-IN"),
    (re.compile(r"[\u0C00-\u0C7F]"), "te-IN"), (re.compile(r"[\u0C80-\u0CFF]"), "kn-IN"),
    (re.compile(r"[\u0D00-\u0D7F]"), "ml-IN"),
]
# Roman lipi mein Hindi (Hinglish) pehchaanne ke aam shabd → hi-IN lehja; warna en-IN
HINGLISH = re.compile(r"\b(hai|hain|hoon|nahi|kya|kaise|kaisa|kaisi|aaj|kal|chalo|tum|tumhe|tumhara|aap|mera|meri|"
                      r"main|mein|ka|ki|ke|ko|se|aur|bhi|thoda|bahut|accha|achha|gaana|gaane|suno|sunte|yaar|beta|"
                      r"mummy|papa|ghar|pyaar|pyaara|dil|abhi|raha|rahi|rahe|wala|wali)\b", re.I)


def sarvam_lang(text: str) -> str | None:
    for rx, code in SCRIPT_LANG:
        if rx.search(text):
            return code
    if re.search(r"[^\x00-\x7F\u2010-\u203F\u00A0-\u00FF\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F]", text):
        return None  # koi aur lipi (Urdu, Japanese...) → Sarvam nahi, Gemini
    return "hi-IN" if len(HINGLISH.findall(text)) >= 2 else "en-IN"


def _sarvam(text: str) -> bytes | None:
    """Sarvam se WAV; na ho sake toh None (Gemini sambhaal lega)."""
    global _sarvam_failed_at
    if not SARVAM_API_KEY or time.time() - _sarvam_failed_at < SARVAM_SKIP_SEC:
        return None
    lang = sarvam_lang(text)
    if not lang:
        return None
    try:
        r = httpx.post("https://api.sarvam.ai/text-to-speech", timeout=15,
                       headers={"api-subscription-key": SARVAM_API_KEY},
                       json={"text": text, "target_language_code": lang, "model": "bulbul:v3",
                             "speaker": SARVAM_SPEAKER})
        r.raise_for_status()
        audio = b64decode(r.json()["audios"][0])
        if audio[:4] != b"RIFF":
            raise ValueError("not a WAV")
        return audio
    except Exception as e:
        _sarvam_failed_at = time.time()
        detail = getattr(getattr(e, "response", None), "text", "")[:200]
        print(f"[tts] sarvam fail → Gemini ({SARVAM_SKIP_SEC // 60} min): {type(e).__name__}: {detail or e}")
        return None


# 3.8 Flash-Lite TTS: baatcheet ke liye tez; baaki backup
MODELS = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview"]
MAX_CHARS = 1200
CACHE_SIZE = 60

router = APIRouter()
_cache: OrderedDict[str, bytes] = OrderedDict()


def _wav(pcm: bytes, rate: int = 24000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return buf.getvalue()


def _body(model: str, text: str) -> dict:
    if model.startswith("gemini-3.8"):
        # 3.8: voiceConfig.voice + speech_metadata.style
        return {
            "contents": [{"role": "user", "parts": [{"text": text, "speech_metadata": {"style": STYLE}}]}],
            "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"voice": VOICE}}},
        }
    # Purane preview: style prompt mein, voice prebuiltVoiceConfig mein
    return {
        "contents": [{"role": "user", "parts": [{"text": f"Say in a {STYLE} voice: {text}"}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": VOICE}}},
        },
    }


def synth(text: str) -> bytes:
    key = hashlib.sha1(f"{VOICE}|{SARVAM_SPEAKER}|{text}".encode()).hexdigest()
    if key in _cache:
        _cache.move_to_end(key)
        return _cache[key]
    audio = _sarvam(text)
    if audio:
        _remember(key, audio)
        return audio

    def call(model: str) -> bytes:
        r = httpx.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            headers={"x-goog-api-key": GEMINI_API_KEY},
            json=_body(model, text),
            timeout=15,
        )
        r.raise_for_status()
        part = r.json()["candidates"][0]["content"]["parts"][0]["inlineData"]
        raw = b64decode(part["data"])
        # 3.8 seedha WAV deta hai; purana model bina header ka PCM → WAV banao
        return raw if raw[:4] == b"RIFF" else _wav(raw)

    try:
        # ⚡ 4 sec mein na aaye toh backup model bhi saath mein (browser 8 sec baad apni aawaz par chala jaata hai)
        audio, _ = hedged(call, MODELS, hedge_after=4.0, deadline=16)
    except Exception as e:
        detail = getattr(getattr(e, "response", None), "text", "")[:200]
        print(f"[tts] fail: {type(e).__name__}: {detail or e}")
        raise HTTPException(502, f"TTS failed: {type(e).__name__}")
    _remember(key, audio)
    return audio


def _remember(key: str, audio: bytes) -> None:
    _cache[key] = audio
    if len(_cache) > CACHE_SIZE:
        _cache.popitem(last=False)


class TtsIn(BaseModel):
    text: str


@router.post("/api/tts")
async def api_tts(body: TtsIn):
    text = body.text.strip()[:MAX_CHARS]
    if not text:
        raise HTTPException(400, "Empty text")
    quota.require("tts")
    audio = await run_in_threadpool(synth, text)
    return Response(content=audio, media_type="audio/wav")
