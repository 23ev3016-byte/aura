"""🎙️ Home Mode B2: ghar walon ke voice notes — upload/record, Aura samjhe (transcript), sahi waqt par sunaye."""
import io
import json
import re
import time
import uuid
import zipfile
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from db import _conn, add_user_col, uid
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
        if "is_ai" not in cols:  # 🤖 AI se bani aawaz (asli recording nahi)
            con.execute("ALTER TABLE voice_notes ADD COLUMN is_ai INTEGER NOT NULL DEFAULT 0")
        con.execute("UPDATE voice_notes SET occasion='motivation' WHERE occasion='exam'")
        add_user_col(con, "voice_notes")  # 👤 har note kisi ek user ke liye
        # 🤝 Hard Rule 3: kisi ki AI aawaz sirf uski ijaazat ke record ke saath, aur user kabhi bhi band kar sake
        con.execute(
            """CREATE TABLE IF NOT EXISTS voice_consent (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                person TEXT NOT NULL,
                person_key TEXT NOT NULL,
                given_by TEXT NOT NULL,
                method TEXT NOT NULL,
                note TEXT,
                given_at REAL NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                revoked_at REAL
            )"""
        )
        con.execute("CREATE INDEX IF NOT EXISTS idx_voice_consent_user ON voice_consent(user_id, person_key)")


# ---------- 🤝 AI aawaz ki ijaazat (consent) ----------
CONSENT_METHODS = {
    "in_person": "said yes in person",
    "phone": "said yes on a call",
    "message": "said yes by message / WhatsApp",
    "recorded": "recorded their own consent",
}


def person_key(name: str) -> str:
    return " ".join((name or "").lower().split())


def active_consent(person: str) -> dict | None:
    """Is insaan ki abhi chalu ijaazat (wapas nahi li gayi). enabled=0 ho sakti hai (user ne switch band kiya)."""
    with _conn() as con:
        r = con.execute(
            "SELECT * FROM voice_consent WHERE user_id=? AND person_key=? AND revoked_at IS NULL ORDER BY id DESC LIMIT 1",
            (uid(), person_key(person))).fetchone()
    return dict(r) if r else None


def ai_allowed(person: str) -> bool:
    c = active_consent(person)
    return bool(c and c["enabled"])


def usable(n: dict | None) -> bool:
    """Asli note hamesha; AI clip sirf ijaazat + switch on ho tab."""
    return bool(n) and (not n.get("is_ai") or ai_allowed(n["from_name"]))


def usable_note(nid: int) -> dict | None:
    n = get_note(nid)
    return n if usable(n) else None


def usable_notes() -> list[dict]:
    notes = list_notes()
    ok = {p: ai_allowed(p) for p in {n["from_name"] for n in notes if n.get("is_ai")}}
    return [n for n in notes if not n.get("is_ai") or ok[n["from_name"]]]


def consent_overview() -> list[dict]:
    """Har insaan jiski AI clips hain ya ijaazat record hai: kitni clips, ijaazat kisne/kaise/kab, switch."""
    with _conn() as con:
        clips = con.execute("SELECT from_name, COUNT(*) FROM voice_notes WHERE user_id=? AND is_ai=1 GROUP BY from_name",
                            (uid(),)).fetchall()
        cons = con.execute("SELECT * FROM voice_consent WHERE user_id=? AND revoked_at IS NULL ORDER BY id",
                           (uid(),)).fetchall()
    people: dict[str, dict] = {}
    for name, count in clips:
        people.setdefault(person_key(name), {"person": name, "clips": 0, "consent": None})["clips"] += count
    for c in cons:
        p = people.setdefault(c["person_key"], {"person": c["person"], "clips": 0, "consent": None})
        p["consent"] = {"given_by": c["given_by"], "method": c["method"], "note": c["note"] or "",
                        "given_at": c["given_at"], "enabled": bool(c["enabled"])}
    for p in people.values():
        p["in_use"] = bool(p["consent"] and p["consent"]["enabled"])
    return sorted(people.values(), key=lambda p: p["person"].lower())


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
        rows = con.execute("SELECT * FROM voice_notes WHERE user_id=? ORDER BY created_at DESC", (uid(),)).fetchall()
    return [dict(r) for r in rows]


def get_note(nid: int) -> dict | None:
    with _conn() as con:
        r = con.execute("SELECT * FROM voice_notes WHERE id=? AND user_id=?", (nid, uid())).fetchone()
    return dict(r) if r else None


def mark_played(nid: int) -> None:
    with _conn() as con:
        con.execute(
            "UPDATE voice_notes SET play_count = play_count + 1, last_played_at=? WHERE id=? AND user_id=?",
            (time.time(), nid, uid()),
        )


def public_note(n: dict) -> dict:
    return {"id": n["id"], "from": n["from_name"], "occasion": n["occasion"], "ai": bool(n.get("is_ai"))}


def new_notes() -> list[dict]:
    """Jo notes kabhi suna nahi gaya aur Aura ne abhi tak bataya bhi nahi."""
    with _conn() as con:
        rows = con.execute(
            "SELECT * FROM voice_notes WHERE user_id=? AND play_count = 0 AND announced_at IS NULL AND is_ai = 0"
            " ORDER BY created_at", (uid(),)
        ).fetchall()
    return [dict(r) for r in rows]


def mark_announced(ids: list[int]) -> None:
    if ids:
        with _conn() as con:
            u = uid()
            con.executemany("UPDATE voice_notes SET announced_at=? WHERE id=? AND user_id=?", [(time.time(), i, u) for i in ids])


def read_aloud_text(n: dict) -> str | None:
    """📖 "Padho": note ka asli likha hua (transcript) — Aura shabd-ba-shabd bolti hai, apni taraf se kuch nahi."""
    said = " ".join((n.get("transcript") or "").split())
    if not said:
        return None
    ai = " (ye AI aawaz wala clip hai, asli recording nahi)" if n.get("is_ai") else ""
    return f'{n["from_name"]} ka message{ai}: "{said}"'


def new_notes_note(items: list[dict]) -> str:
    lines = "\n".join(f"  [note #{n['id']}] from {n['from_name']}, sent {_when(n.get('sent_at') or n['created_at'])}"
                      for n in items)
    return (
        "NEW VOICE NOTES (the user hasn't heard these yet):\n" + lines +
        "\nTell the user like a notification, naming the family member, e.g. 'Aapke parivaar se Mummy ka ek naya"
        " message aaya hai (11 Dec ka). Sunoge, ya main padh ke sunaun?'. If they want to hear it ('sunao', 'haan',"
        " 'play') → play_voice_note with mode play. If they want it read ('padho', 'padh ke sunao', 'kya likha hai')"
        " → play_voice_note with mode read."
    )


def voicenotes_context() -> str:
    """Aura ke prompt ke liye: kiska note, kab ke liye, kya kehta hai."""
    notes = usable_notes()
    if not notes:
        return ""
    real = [n for n in notes if not n.get("is_ai")]
    ai = [n for n in notes if n.get("is_ai")]
    lines = []
    for n in real[:20]:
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
        " what a note says; you only know the transcript above. The user can also ask any time: 'Mummy ka message"
        " sunao' (mode play: the real recording) or 'Mummy ka message padho' (mode read: you read the exact words)."
        " For a person with several notes, pick the newest unless they say which."
    ) + (_ai_context(ai) if ai else "")


def _ai_context(ai: list[dict]) -> str:
    by = {}
    for n in ai:
        by.setdefault((n["from_name"], n["occasion"]), []).append(n)
    lines = []
    for (who, occ), items in by.items():
        sample = " | ".join(f'#{n["id"]}: "{(n["transcript"] or "")[:60]}"' for n in items[:6])
        lines.append(f"  {who} — {OCCASIONS.get(occ, 'any time')}: {sample}")
    return (
        "\n\nAI VOICE CLIPS (generated with AI to sound like the user's family member; that person's consent is"
        " recorded in the app; NOT real recordings):\n" + "\n".join(lines) +
        "\nYou may sometimes play one that fits the mood, but ALWAYS say clearly it's the AI voice, e.g."
        " 'Mummy ki AI aawaz mein tumhare liye ek baat...'. Never claim the person actually sent or said it."
        " Use play_voice_note with its id. Don't overuse (at most once per conversation)."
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
            "INSERT INTO voice_notes (from_name, occasion, file, transcript, created_at, sent_at, user_id)"
            " VALUES (?,?,?,?,?,?,?)",
            (from_name.strip(), occasion, name, transcript, time.time(), sent_at, uid()),
        )
    print(f"[voice] 🎙️ #{cur.lastrowid} {from_name} ({occasion}): {transcript[:80]}")
    return {"id": cur.lastrowid, "transcript": transcript}


@router.post("/api/voice-notes/import-ai")
async def import_ai(zipfile_: UploadFile = File(..., alias="zip"), from_name: str = Form(...)):
    """🤖 Colab se bani AI aawaz ki zip (morning_01.wav ... + lines.json) → voice notes (is_ai=1).
    Hard Rule 3: us insaan ki ijaazat pehle record honi chahiye."""
    who = from_name.strip() or "Mummy"
    if not active_consent(who):
        raise HTTPException(403, f"Pehle {who} ki ijaazat record karo (🤝 Ijaazat), phir AI aawaz import hogi.")
    data = await zipfile_.read()
    if len(data) > 200 * 1024 * 1024:
        raise HTTPException(413, "Zip 200 MB se badi hai")
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise HTTPException(400, "Ye zip file nahi hai")
    texts: dict[str, str] = {}
    if "lines.json" in z.namelist():
        lines = json.loads(z.read("lines.json").decode("utf-8"))
        for occ, arr in lines.items():
            for i, t in enumerate(arr, 1):
                texts[f"{occ}_{i:02d}"] = t
    VOICE_DIR.mkdir(parents=True, exist_ok=True)
    added = 0
    now = time.time()
    with _conn() as con:
        for name in z.namelist():
            stem, ext = Path(name).stem, Path(name).suffix.lower()
            if ext != ".wav":
                continue
            occ = stem.rsplit("_", 1)[0]
            occ = occ if occ in OCCASIONS else "anytime"
            fname = f"ai_{uuid.uuid4().hex}.wav"
            (VOICE_DIR / fname).write_bytes(z.read(name))
            con.execute(
                """INSERT INTO voice_notes (from_name, occasion, file, transcript, created_at, sent_at, is_ai, user_id)
                   VALUES (?,?,?,?,?,?,1,?)""",
                (who, occ, fname, texts.get(stem, ""), now, now, uid()),
            )
            added += 1
    print(f"[voice] 🤖 {added} AI clips import ({from_name})")
    return {"added": added}


@router.get("/api/voice-notes")
def api_list():
    return {"notes": [{k: v for k, v in n.items() if k != "file"} for n in list_notes()]}


@router.get("/api/voice-notes/{nid}/audio")
def api_audio(nid: int):
    n = get_note(nid)
    if not n or not (VOICE_DIR / n["file"]).exists():
        raise HTTPException(404, "Note nahi mila")
    if not usable(n):
        raise HTTPException(403, f"{n['from_name']} ki AI aawaz band hai (ijaazat nahi / switch off)")
    path = VOICE_DIR / n["file"]
    return FileResponse(path, media_type=MIME.get(path.suffix, "audio/ogg"))


@router.post("/api/voice-notes/{nid}/played")
def api_played(nid: int):
    mark_played(nid)
    return {"ok": True}


class ConsentIn(BaseModel):
    person: str
    given_by: str
    method: str
    note: str = ""
    confirm: bool = False


class ConsentSwitch(BaseModel):
    enabled: bool


@router.get("/api/voice-consent")
def api_consent_list():
    return {"people": consent_overview(), "methods": CONSENT_METHODS}


@router.post("/api/voice-consent")
def api_consent_add(body: ConsentIn):
    person, given_by = body.person.strip(), body.given_by.strip()
    if not body.confirm:
        raise HTTPException(400, "Confirm karo ki is insaan ne sach mein haan kaha hai")
    if not person or not given_by or len(person) > 60 or len(given_by) > 60:
        raise HTTPException(400, "Naam aur 'kisne ijaazat di' dono chahiye")
    if body.method not in CONSENT_METHODS:
        raise HTTPException(400, "Ijaazat ka tareeka chuno")
    if active_consent(person):
        raise HTTPException(409, f"{person} ki ijaazat pehle se record hai")
    with _conn() as con:
        con.execute(
            "INSERT INTO voice_consent (user_id, person, person_key, given_by, method, note, given_at) VALUES (?,?,?,?,?,?,?)",
            (uid(), person, person_key(person), given_by, body.method, body.note.strip()[:300], time.time()))
    print(f"[voice] 🤝 consent: {person} (by {given_by}, {body.method})")
    return {"ok": True}


@router.patch("/api/voice-consent/{person}")
def api_consent_switch(person: str, body: ConsentSwitch):
    """On/off switch: band karne par clips bachi rehti hain par Aura unhe kahin use nahi karti."""
    c = active_consent(person)
    if not c:
        raise HTTPException(404, "Is naam ki ijaazat record nahi hai")
    with _conn() as con:
        con.execute("UPDATE voice_consent SET enabled=? WHERE id=? AND user_id=?", (int(body.enabled), c["id"], uid()))
    return {"ok": True, "enabled": body.enabled}


@router.delete("/api/voice-consent/{person}")
def api_consent_revoke(person: str):
    """Ijaazat wapas: record 'revoked' + us insaan ki saari AI clips (files + DB) delete."""
    key = person_key(person)
    with _conn() as con:
        con.execute("UPDATE voice_consent SET revoked_at=?, enabled=0 WHERE user_id=? AND person_key=? AND revoked_at IS NULL",
                    (time.time(), uid(), key))
        rows = [r for r in con.execute("SELECT id, from_name, file FROM voice_notes WHERE user_id=? AND is_ai=1",
                                       (uid(),)).fetchall() if person_key(r["from_name"]) == key]
        for r in rows:
            (VOICE_DIR / r["file"]).unlink(missing_ok=True)
            con.execute("DELETE FROM voice_notes WHERE id=? AND user_id=?", (r["id"], uid()))
    print(f"[voice] 🚫 consent revoked: {person}, {len(rows)} AI clips delete")
    return {"ok": True, "deleted": len(rows)}


@router.delete("/api/voice-notes/ai")
def api_delete_ai():
    """🗑️ Ek click: saari AI aawaz wali clips (files + DB) hata do."""
    with _conn() as con:
        rows = con.execute("SELECT file FROM voice_notes WHERE is_ai = 1 AND user_id=?", (uid(),)).fetchall()
        for r in rows:
            (VOICE_DIR / r[0]).unlink(missing_ok=True)
        con.execute("DELETE FROM voice_notes WHERE is_ai = 1 AND user_id=?", (uid(),))
    print(f"[voice] 🗑️ {len(rows)} AI clips delete")
    return {"deleted": len(rows)}


@router.delete("/api/voice-notes/{nid}")
def api_delete(nid: int):
    n = get_note(nid)
    if not n:
        raise HTTPException(404, "Note nahi mila")
    (VOICE_DIR / n["file"]).unlink(missing_ok=True)
    with _conn() as con:
        con.execute("DELETE FROM voice_notes WHERE id=? AND user_id=?", (nid, uid()))
    return {"ok": True}


init_voice()
