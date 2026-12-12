"""🔊 Aura ki aawaz (chat box / emoji / DJ lines): Gemini TTS — Live wali aawaz, robotic browser voice nahi."""
import hashlib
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

load_dotenv(Path(__file__).parent / ".env")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
# Live API ki default aawaz "Puck" hai → wahi yahan, taaki har jagah ek hi Aura lage (.env mein AURA_VOICE se badlo)
VOICE = os.getenv("AURA_VOICE", "Puck")
STYLE = "warm, natural and friendly, like a close friend talking in Hinglish; not like a news reader"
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
    key = hashlib.sha1(f"{VOICE}|{text}".encode()).hexdigest()
    if key in _cache:
        _cache.move_to_end(key)
        return _cache[key]
    last = None
    for model in MODELS:
        try:
            r = httpx.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                headers={"x-goog-api-key": GEMINI_API_KEY},
                json=_body(model, text),
                timeout=30,
            )
            r.raise_for_status()
            part = r.json()["candidates"][0]["content"]["parts"][0]["inlineData"]
            raw = b64decode(part["data"])
            # 3.8 seedha WAV deta hai; purana model bina header ka PCM → WAV banao
            audio = raw if raw[:4] == b"RIFF" else _wav(raw)
            _cache[key] = audio
            if len(_cache) > CACHE_SIZE:
                _cache.popitem(last=False)
            return audio
        except Exception as e:
            last = e
            detail = getattr(getattr(e, "response", None), "text", "")[:200]
            print(f"[tts] {model} fail: {type(e).__name__}: {detail or e}")
    raise HTTPException(502, f"TTS abhi nahi chala: {last}")


class TtsIn(BaseModel):
    text: str


@router.post("/api/tts")
async def api_tts(body: TtsIn):
    text = body.text.strip()[:MAX_CHARS]
    if not text:
        raise HTTPException(400, "Khaali text")
    audio = await run_in_threadpool(synth, text)
    return Response(content=audio, media_type="audio/wav")
