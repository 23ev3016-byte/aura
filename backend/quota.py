"""🎟️ Har user ki roz ki limit (public link ke liye).

Sab users owner ki API keys (Gemini, Groq, YouTube) se chalte hain. Koi ek user poora quota na kha jaaye,
isliye har mehnge kaam ki roz ki ginti. Owner (user #1) par koi limit nahi.

Limit badalni ho toh .env: QUOTA_CHAT=300, QUOTA_YOUTUBE=10 ... (0 = band, khaali = default)
Din = UTC din (raat 5:30 IST par naya din).
"""
import os
import time

from fastapi import HTTPException

from db import OWNER_ID, _conn, uid

DEFAULTS = {
    "chat": 150,     # /api/chat (Gemini)
    "stt": 150,      # mic → text (Groq)
    "tts": 120,      # Aura ki aawaz (Gemini TTS)
    "live": 30,      # Aura Live sessions (Gemini Live)
    "vision": 30,    # photo / doodle / air-writing (Gemini Vision)
    "home": 60,      # Home Mode kahani / hausla / jaankari
    "sing": 15,      # 🎤 ga ke gaana dhoondhna (Gemini + Groq + YouTube)
    "web": 20,       # 🔎 internet search (Groq; poore app ka ~200/din)
    "inbox": 500,    # 📩 phone se aaye message
    "youtube": 25,   # nayi YouTube search (cache se aaye toh ginti nahi) — poore app ka quota ~100/din
}
NAMES = {
    "chat": "chat", "stt": "voice input", "tts": "Aura's voice", "live": "Aura Live",
    "vision": "photo / doodle", "home": "Home Mode", "youtube": "new song search", "web": "web search", "sing": "singing search", "inbox": "messages",
}


def _init():
    with _conn() as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS usage (
                user_id INTEGER NOT NULL,
                day TEXT NOT NULL,
                kind TEXT NOT NULL,
                n INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (user_id, day, kind)
            )"""
        )


_init()


def limit(kind: str) -> int:
    v = (os.getenv(f"QUOTA_{kind.upper()}") or "").strip()
    return int(v) if v.isdigit() else DEFAULTS[kind]


def _day() -> str:
    return time.strftime("%Y-%m-%d", time.gmtime())


def used(kind: str, user_id: int | None = None) -> int:
    u = uid() if user_id is None else user_id
    with _conn() as con:
        r = con.execute("SELECT n FROM usage WHERE user_id=? AND day=? AND kind=?", (u, _day(), kind)).fetchone()
    return r[0] if r else 0


def take(kind: str) -> bool:
    """Ek ginti lo. False = aaj ki limit khatam (tab ginti nahi badhti)."""
    u = uid()
    if u == OWNER_ID:
        return True
    lim = limit(kind)
    with _conn() as con:
        r = con.execute("SELECT n FROM usage WHERE user_id=? AND day=? AND kind=?", (u, _day(), kind)).fetchone()
        n = r[0] if r else 0
        if n >= lim:
            return False
        con.execute(
            "INSERT INTO usage (user_id, day, kind, n) VALUES (?,?,?,1)"
            " ON CONFLICT(user_id, day, kind) DO UPDATE SET n = n + 1",
            (u, _day(), kind),
        )
    return True


def message(kind: str) -> str:
    return (f"Today's limit is used up ({NAMES.get(kind, kind)}: {limit(kind)}/day). "
            "It resets tomorrow 💜 Everything else still works.")


def require(kind: str) -> None:
    """HTTP endpoint ke liye: limit khatam → 429 saaf message ke saath."""
    if not take(kind):
        raise HTTPException(429, message(kind))


def summary() -> dict:
    u = uid()
    return {k: {"used": used(k, u), "limit": None if u == OWNER_ID else limit(k)} for k in DEFAULTS}
