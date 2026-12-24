import io
import os
import time
from pathlib import Path

import httpx
from dotenv import load_dotenv
from fastapi import HTTPException

load_dotenv(Path(__file__).parent / ".env")
GROQ_API_KEY = os.getenv("GROQ_API_KEY")
GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"

# Backup: laptop par chhota model (internet/Groq fail ho tab). Chhote cloud server par LOCAL_STT=0 (RAM bachao)
LOCAL_STT = os.getenv("LOCAL_STT", "1").strip() != "0"
_local = None


def get_local_model():
    global _local
    if _local is None:
        from faster_whisper import WhisperModel  # bhaari hai, isliye zaroorat par hi

        _local = WhisperModel("small", device="cpu", compute_type="int8")
    return _local


# Whisper turbo khud pehchaane to Telugu / Malayalam ko Tamil lipi mein likh deta hai (24 Dec 2026 naapa: 0% sahi).
# User ne bhasha chuni ho to wahi batao: Telugu 89%, Malayalam 68% sahi.
HINTS = {"te", "ml", "ta", "kn", "bn", "mr", "gu", "pa", "as", "ur"}
SOUTH = {"tamil", "telugu", "kannada", "malayalam"}  # aapas mein ulajhte hain


def _groq(data: bytes, filename: str, language: str = "", model: str = "whisper-large-v3-turbo") -> dict:
    # Main: Groq cloud par large-v3-turbo (fast + sahi)
    r = httpx.post(
        GROQ_URL,
        headers={"Authorization": f"Bearer {GROQ_API_KEY}"},
        files={"file": (filename, data)},
        data={
            "model": model,
            "response_format": "verbose_json",
            "temperature": "0",
            **({"language": language} if language else {}),
        },
        timeout=20,
    )
    r.raise_for_status()
    j = r.json()
    return {"text": j.get("text", "").strip(), "language": (j.get("language") or "").lower()}


def _local_transcribe(data: bytes) -> dict:
    if not LOCAL_STT:
        raise HTTPException(503, "Couldn't understand the audio right now. Please try again or type it.")
    segments, info = get_local_model().transcribe(io.BytesIO(data), beam_size=5, vad_filter=True)
    text = " ".join(s.text.strip() for s in segments).strip()
    return {"text": text, "language": info.language}


def transcribe_bytes(data: bytes, filename: str = "audio.webm") -> dict:
    t0 = time.time()
    if GROQ_API_KEY:
        try:
            import lang
            hint = lang.code()
            out = _groq(data, filename, hint if hint in HINTS else "")
            if hint == "auto" and out["language"] in SOUTH:
                out = _groq(data, filename, model="whisper-large-v3")  # bada model Tamil / Telugu ko alag pehchaanta hai
            out["source"] = "groq"
        except Exception as e:
            print(f"[stt] Groq fail hua, local use kar rahe hain: {e}")
            out = _local_transcribe(data)
            out["source"] = "local"
    else:
        out = _local_transcribe(data)
        out["source"] = "local"
    out["seconds"] = round(time.time() - t0, 1)
    return out