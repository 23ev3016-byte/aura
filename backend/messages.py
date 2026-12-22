"""📩 WhatsApp ke message Aura tak (sirf user ki apni marzi se).

WhatsApp kisi web app ko message padhne nahi deta. Isliye do seedhe raaste:
1. Android: phone ki notification → MacroDroid jaisi app → POST /api/messages/hook (user ki apni gupt key ke saath).
2. Koi bhi phone: message paste karo, ya (Android, installed app) WhatsApp → Share → Aura.
Unofficial WhatsApp login (QR wale bot) jaan-boojh ke nahi: usse number ban ho sakta hai.

🔒 OTP / bank code wale message save hi nahi hote. 7 din baad sab apne aap mit jaata hai. Key ka sirf hash rakhte hain.
"""
import hashlib
import json
import re
import secrets
import time

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

import quota
from db import _conn, reset_user, set_user, uid
from friend import MESSAGE_RULE
from memory import _when, find_contact

KEEP_SEC = 7 * 86400
MAX_TEXT = 1500
MAX_BODY = 8 * 1024
SAME_SEC = 10 * 60  # WhatsApp ek hi notification baar-baar dikhata hai

SECRET = re.compile(r"\b(otp|one[- ]?time (pass(word|code)?|pin)|verification code|security code|cvv|upi pin|m?pin is|password)\b|ओटीपी", re.I)
# WhatsApp ki apni notifications, kisi insaan ka message nahi
NOISE = re.compile(r"^(\d+ (new )?messages?( from \d+ chats?)?|checking for new messages|whatsapp web.*|finished backup.*|"
                   r"backup (in progress|paused).*|(incoming|ongoing|missed) (voice|video) call.*|calling.*|ringing.*|this message was deleted)[.…]*$", re.I)
ASKS = re.compile(r"\b(whats ?app|messages?|msgs?|texted|replied|reply|likha|bheja)\b|मैसेज|मेसेज|व्हाट्सएप|संदेश", re.I)

router = APIRouter()


def init() -> None:
    with _conn() as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                app TEXT NOT NULL,
                sender TEXT NOT NULL,
                text TEXT NOT NULL,
                at REAL NOT NULL,
                announced_at REAL
            )"""
        )
        con.execute("CREATE INDEX IF NOT EXISTS idx_messages_user ON messages(user_id, at)")
        con.execute(
            """CREATE TABLE IF NOT EXISTS message_keys (
                user_id INTEGER PRIMARY KEY,
                key_hash TEXT NOT NULL UNIQUE,
                created_at REAL NOT NULL,
                last_used_at REAL
            )"""
        )


init()


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def new_key() -> str:
    key = secrets.token_urlsafe(24)
    with _conn() as con:
        con.execute("INSERT INTO message_keys (user_id, key_hash, created_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE "
                    "SET key_hash=excluded.key_hash, created_at=excluded.created_at, last_used_at=NULL", (uid(), _hash(key), time.time()))
    return key


def user_of(key: str) -> int | None:
    if len(key or "") < 20:
        return None
    with _conn() as con:
        r = con.execute("SELECT user_id FROM message_keys WHERE key_hash=?", (_hash(key),)).fetchone()
        if r:
            con.execute("UPDATE message_keys SET last_used_at=? WHERE user_id=?", (time.time(), r["user_id"]))
    return r["user_id"] if r else None


def add(sender: str, text: str, app: str = "whatsapp", announced: bool = False) -> dict:
    """Message save karo. {"ok", "skipped": otp / noise / same / empty}"""
    sender = re.sub(r"\s*\(\d+ (new )?messages?\)", "", " ".join((sender or "").split()), flags=re.I)[:80] or "Someone"
    text = (text or "").strip()[:MAX_TEXT]
    if not text:
        return {"ok": False, "skipped": "empty"}
    if SECRET.search(text):
        return {"ok": False, "skipped": "otp"}
    if NOISE.match(text) or sender.lower() in ("whatsapp", "you"):
        return {"ok": False, "skipped": "noise"}
    now = time.time()
    with _conn() as con:
        con.execute("DELETE FROM messages WHERE at < ?", (now - KEEP_SEC,))
        if con.execute("SELECT 1 FROM messages WHERE user_id=? AND sender=? AND text=? AND at>?",
                       (uid(), sender, text, now - SAME_SEC)).fetchone():
            return {"ok": False, "skipped": "same"}
        cur = con.execute("INSERT INTO messages (user_id, app, sender, text, at, announced_at) VALUES (?,?,?,?,?,?)",
                          (uid(), app[:20] or "whatsapp", sender, text, now, now if announced else None))
        return {"ok": True, "id": cur.lastrowid}


def recent(sender: str = "", n: int = 20) -> list[dict]:
    with _conn() as con:
        rows = [dict(r) for r in con.execute(
            "SELECT id, app, sender, text, at, announced_at FROM messages WHERE user_id=? AND at>? ORDER BY at DESC, id DESC LIMIT 200",
            (uid(), time.time() - KEEP_SEC))]
    q = (sender or "").strip().lower()
    if q and q not in ("all", "any", "everyone", "sab"):
        c = find_contact(q)  # "Mummy" → contact "Maa" ke naam se aaya message
        names = {q} | ({c["name"].lower()} if c else set())
        rows = [r for r in rows if any(x in r["sender"].lower() for x in names)]
    return rows[:n]


def unseen() -> list[dict]:
    return [m for m in reversed(recent(n=50)) if not m["announced_at"]]


def mark_seen(ids: list[int]) -> None:
    with _conn() as con:
        con.executemany("UPDATE messages SET announced_at=? WHERE id=? AND user_id=?", [(time.time(), i, uid()) for i in ids])


def as_text(items: list[dict]) -> str:
    """Prompt ke liye, purane se naya."""
    return "\n".join(f"  {_when(m['at'])} · {m['sender']}: {json.dumps(m['text'], ensure_ascii=False)}" for m in sorted(items, key=lambda m: m["at"]))


def context_for(said: str) -> str:
    """Chat: message ki baat ho rahi ho tabhi messages Gemini ko jaate hain, warna sirf ginti bhi nahi."""
    items = recent(n=40)
    if not items:
        return ""
    low = said.lower()
    about = [m for m in items if any(len(w) >= 3 and re.search(rf"\b{re.escape(w)}\b", low) for w in m["sender"].lower().split())]
    picked = about or (items if ASKS.search(said) else [])
    if not picked:
        return ""
    return f"RECENT MESSAGES THE USER RECEIVED (WhatsApp). {MESSAGE_RULE}\n{as_text(picked[:12])}"


def arrived_note(items: list[dict]) -> str:
    """🔔 Live: naya message aaya → Aura khud bataye."""
    return ("[System note, not from the user: new WhatsApp message(s) just came in. Tell the user now, like a friend sitting next to "
            "them: who wrote and what they said (short; read a short message word for word). Then, only if what you know about that person "
            "gives a real reason, add your hunch about what may be behind it. End with one short question (reply? call?). "
            f"{MESSAGE_RULE}\n{as_text(items)}]")


# ---------- API ----------

@router.post("/api/messages/hook")
async def hook(request: Request):
    """Phone se. Header X-Aura-Key. Body: pehli line = bhejne wala, baaki = message (ya JSON {sender, text})."""
    user = user_of(request.headers.get("x-aura-key", ""))
    if not user:
        raise HTTPException(401, "Wrong or old key. Make a new one in Aura: More, Messages.")
    raw = await request.body()
    if len(raw) > MAX_BODY:
        raise HTTPException(413, "Message is too long")
    body = raw.decode("utf-8", "replace")
    sender, _, text = body.strip().partition("\n")
    if body.lstrip().startswith("{"):
        try:
            j = json.loads(body)
            sender, text = str(j.get("sender") or ""), str(j.get("text") or "")
        except ValueError:
            pass
    token = set_user(user)
    try:
        quota.require("inbox")
        return add(sender, text, request.query_params.get("app") or "whatsapp")
    finally:
        reset_user(token)


@router.get("/api/messages")
def api_list():
    with _conn() as con:
        k = con.execute("SELECT created_at, last_used_at FROM message_keys WHERE user_id=?", (uid(),)).fetchone()
    return {"messages": recent(n=60), "unseen": [m["id"] for m in unseen()], "phone": dict(k) if k else None}


class PasteIn(BaseModel):
    text: str
    sender: str = ""


@router.post("/api/messages/paste")
def api_paste(body: PasteIn):
    r = add(body.sender, body.text, announced=True)
    if r.get("skipped") == "otp":
        raise HTTPException(400, "This looks like it has a code or password, so I didn't save it.")
    if not r["ok"] and r["skipped"] != "same":
        raise HTTPException(400, "Paste a message first")
    return r


class SeenIn(BaseModel):
    ids: list[int]


@router.post("/api/messages/seen")
def api_seen(body: SeenIn):
    mark_seen(body.ids[:200])
    return {"ok": True}


@router.post("/api/messages/key")
def api_key():
    return {"key": new_key()}


@router.delete("/api/messages/key")
def api_key_off():
    with _conn() as con:
        con.execute("DELETE FROM message_keys WHERE user_id=?", (uid(),))
    return {"ok": True}


@router.delete("/api/messages")
def api_clear():
    with _conn() as con:
        n = con.execute("DELETE FROM messages WHERE user_id=?", (uid(),)).rowcount
    return {"ok": True, "deleted": n}
