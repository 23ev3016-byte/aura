"""🎙️ Home Mode B2: ghar walon ke voice notes — upload/record, Aura samjhe (transcript), sahi waqt par sunaye."""
import re
import time
import uuid
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from memory import _conn
from stt import transcribe_bytes

VOICE_DIR = Path(__file__).parent / "data" / "voice"  # 🔒 data/ GitHub par nahi jaata
MAX_BYTES = 15 * 1024 * 1024
# Mood ke hisaab se: Aura user ka mood dekh ke sahi note chunti hai
OCCASIONS = {
    "sad": "when the user feels low or sad",
    "motivation": "when the user needs motivation / feels like giving up / before an exam or big day",
    "stress": "when the user is stressed, anxious or overwhelmed",
    "homesick": "when the user misses home or feels lonely",
    "celebrate": "when the user is happy or celebrating a win",
    "morning": "in the morning",
    "night": "at night before sleep",
    "anytime": "any time it fits",
}
OLD_OCCASION = {"exam": "motivation"}  # purani category ka naya naam
# Groq ko .opus naam pasand nahi → asal mein ye ogg container hi hai
EXT_FIX = {".opus": ".ogg", ".oga": ".ogg"}
MIME = {".ogg": "audio/ogg", ".webm": "audio/webm", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav", ".aac": "audio/aac"}

router = APIRouter()


def init_voice() -> None:
    VOICE_DIR.mkdir(parents=True, exist_ok=True)
    with _conn() as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS voice_notes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                from_name TEXT NOT NULL,
                occasion TEXT NOT NULL,
                file TEXT NOT NULL,
                transcript TEXT,
                created_at REAL NOT NULL,
                play_count INTEGER NOT NULL DEFAULT 0,
                last_played_at REAL
            )"""
        )
        cols = {r["name"] for r in con.execute("PRAGMA table_info(voice_notes)")}
        if "sent_at" not in cols:  # 🔔 kab bheja (WhatsApp file ke naam se)
            con.execute("ALTER TABLE voice_notes ADD COLUMN sent_at REAL")
        if "announced_at" not in cols:  # Aura ne "naya note aaya" bata diya?
            con.execute("ALTER TABLE voice_notes ADD COLUMN announced_at REAL")
        con.execute("UPDATE voice_notes SET occasion='motivation' WHERE occasion='exam'")


def sent_time_from_name(filename: str) -> float | None:
    """WhatsApp file ke naam mein date hoti hai → kab bheja:
    phone: 'PTT-20261211-WA0012.opus' | laptop: 'WhatsApp Ptt 2026-12-11 at 21.30.12.ogg' → 11 Dec 2026"""
    m = re.search(r"(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})", filename or "")
    if not m:
        return None
    try:
        return time.mktime(time.strptime("".join(m.groups()), "%Y%m%d"))
    except ValueError:
        return None


def _when(ts: float | None) -> str:
    return time.strftime("%d %b", time.localtime(ts)) if ts else "recently"


def list_notes() -> list[dict]:
    with _conn() as con:
        rows = con.execute("SELECT * FROM voice_notes ORDER BY created_at DESC").fetchall()
    return [dict(r) for r in rows]


def get_note(nid: int) -> dict | None:
    with _conn() as con:
        r = con.execute("SELECT * FROM voice_notes WHERE id=?", (nid,)).fetchone()
    return dict(r) if r else None


def mark_played(nid: int) -> None:
    with _conn() as con:
        con.execute(
            "UPDATE voice_notes SET play_count = play_count + 1, last_played_at=? WHERE id=?", (time.time(), nid)
        )


def public_note(n: dict) -> dict:
    return {"id": n["id"], "from": n["from_name"], "occasion": n["occasion"]}


def new_notes() -> list[dict]:
    """Jo notes kabhi suna nahi gaya aur Aura ne abhi tak bataya bhi nahi."""
    with _conn() as con:
        rows = con.execute(
            "SELECT * FROM voice_notes WHERE play_count = 0 AND announced_at IS NULL ORDER BY created_at"
        ).fetchall()
    return [dict(r) for r in rows]


def mark_announced(ids: list[int]) -> None:
    if ids:
        with _conn() as con:
            con.executemany("UPDATE voice_notes SET announced_at=? WHERE id=?", [(time.time(), i) for i in ids])


def new_notes_note(items: list[dict]) -> str:
    lines = "\n".join(f"  [note #{n['id']}] from {n['from_name']}, sent {_when(n.get('sent_at') or n['created_at'])}"
                      for n in items)
    return (
        "NEW VOICE NOTES (the user hasn't heard these yet):\n" + lines +
        "\nTell the user like a notification, e.g. 'Mummy ne 11 Dec ko ek naya voice note bheja hai, sunoge?'."
        " If they say yes, call play_voice_note."
    )


def voicenotes_context() -> str:
    """Aura ke prompt ke liye: kiska note, kab ke liye, kya kehta hai."""
    notes = list_notes()
    if not notes:
        return ""
    lines = []
    for n in notes[:20]:
        said = (n["transcript"] or "").strip()
        said = (said[:140] + "…") if len(said) > 140 else said
        played = f", played {n['play_count']}x" if n["play_count"] else ", NEW (never heard)"
        lines.append(f'  [note #{n["id"]}] from {n["from_name"]}, sent {_when(n.get("sent_at") or n["created_at"])},'
                     f' best {OCCASIONS.get(n["occasion"], "any time")}{played}: "{said or "(no transcript)"}"')
    return (
        "VOICE NOTES FROM THE USER'S FAMILY/FRIENDS (real recordings of their voices):\n" + "\n".join(lines) +
        "\nThese are mood-lifters. Read the user's mood (words + tone): when it matches a note (low → 'sad',"
        " needs a push → 'motivation', anxious → 'stress', missing home → 'homesick', happy → 'celebrate'), first ASK warmly, e.g. 'Mummy ne tumhare liye kuch kaha tha, sunoge?'. Only if they say yes,"
        " call play_voice_note with its id. Offer at most once per conversation unless the user asks. Never make up"
        " what a note says; you only know the transcript above."
    )


# ---------- API ----------

@router.post("/api/voice-notes")
async def upload(audio: UploadFile = File(...), from_name: str = Form(...), occasion: str = Form("anytime")):
    data = await audio.read()
    if not data:
        raise HTTPException(400, "Khaali audio")
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "Voice note 15 MB se bada hai")
    if not from_name.strip():
        raise HTTPException(400, "Kiska note hai, ye batao")
    ext = Path(audio.filename or "note.webm").suffix.lower() or ".webm"
    ext = EXT_FIX.get(ext, ext)
    if ext not in MIME:
        raise HTTPException(400, f"Ye format nahi chalega ({ext}). .ogg / .opus / .mp3 / .m4a / .webm / .wav bhejo")
    occasion = OLD_OCCASION.get(occasion, occasion)
    occasion = occasion if occasion in OCCASIONS else "anytime"
    sent_at = sent_time_from_name(audio.filename or "") or time.time()
    VOICE_DIR.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}{ext}"
    (VOICE_DIR / name).write_bytes(data)

    # Aura ko pata ho ki note mein kya kaha gaya hai
    try:
        stt = await run_in_threadpool(transcribe_bytes, data, f"note{ext}")
        transcript = stt.get("text", "")
    except Exception as e:
        print(f"[voice] transcript fail: {e}")
        transcript = ""
    with _conn() as con:
        cur = con.execute(
            "INSERT INTO voice_notes (from_name, occasion, file, transcript, created_at, sent_at) VALUES (?,?,?,?,?,?)",
            (from_name.strip(), occasion, name, transcript, time.time(), sent_at),
        )
    print(f"[voice] 🎙️ #{cur.lastrowid} {from_name} ({occasion}): {transcript[:80]}")
    return {"id": cur.lastrowid, "transcript": transcript}


@router.get("/api/voice-notes")
def api_list():
    return {"notes": [{k: v for k, v in n.items() if k != "file"} for n in list_notes()]}


@router.get("/api/voice-notes/{nid}/audio")
def api_audio(nid: int):
    n = get_note(nid)
    if not n or not (VOICE_DIR / n["file"]).exists():
        raise HTTPException(404, "Note nahi mila")
    path = VOICE_DIR / n["file"]
    return FileResponse(path, media_type=MIME.get(path.suffix, "audio/ogg"))


@router.post("/api/voice-notes/{nid}/played")
def api_played(nid: int):
    mark_played(nid)
    return {"ok": True}


@router.delete("/api/voice-notes/{nid}")
def api_delete(nid: int):
    n = get_note(nid)
    if not n:
        raise HTTPException(404, "Note nahi mila")
    (VOICE_DIR / n["file"]).unlink(missing_ok=True)
    with _conn() as con:
        con.execute("DELETE FROM voice_notes WHERE id=?", (nid,))
    return {"ok": True}


init_voice()
