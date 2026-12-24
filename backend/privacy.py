"""🔒 Privacy controls (Hard Rule 4): apna saara data dekho / download karo, aur "sab bhool jao".

Sirf abhi wale user ka data (uid). Audio files download mein nahi aati (sirf unki jaankari).
"""
import time

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

import quota
from db import OWNER_ID, _conn, uid
from users import public_user
from voicenotes import VOICE_DIR
from wake_voice import model_path

router = APIRouter()

# Kaunsi table export mein, kaunse column chhod ke (embedding = numbers ka dher, file = server ka andar ka naam)
EXPORT = {
    "facts": "id, category, content, due_date, checked_in_at, created_at, updated_at",
    "sessions": "id, source, started_at, ended_at, summary, mood, topics",
    "chat_buffer": "role, text, at",
    "plays": "video_id, title, channel, mood, query, source, context, started_at, listened_sec, completed, kind, liked",
    "liked_songs": "video_id, title, channel, liked_at",
    "user_artists": "name, added_at",
    "contacts": "name, relation, phone, remind_days, last_contact_at, created_at",
    "voice_notes": "id, from_name, occasion, transcript, is_ai, sent_at, created_at, play_count",
    "imported_songs": "title, artist, added_at, play_count",
    "daily_runs": "day, kind, at",
    "voice_consent": "person, given_by, method, note, given_at, enabled, revoked_at",
    "user_settings": "*",
    "reminders": "text, at, repeat, created_at",
    "messages": "app, sender, text, at",
    "wake_voice": "trained_at, positives, negatives, pos_pass, base_pass, neg_false, enabled",
}


def export_all() -> dict:
    u = uid()
    out: dict = {"exported_at": time.strftime("%Y-%m-%d %H:%M:%S"), "account": public_user(u)}
    with _conn() as con:
        for table, cols in EXPORT.items():
            out[table] = [dict(r) for r in con.execute(f"SELECT {cols} FROM {table} WHERE user_id=?", (u,))]
    return out


def forget_all() -> dict:
    """🧹 Yaadein + baatcheet + gaanon ki history mitao. Contacts aur voice notes 'Apne log' tab mein alag se."""
    u = uid()
    counts = {}
    with _conn() as con:
        ids = [r[0] for r in con.execute("SELECT id FROM sessions WHERE user_id=?", (u,))]
        if ids:
            con.executemany("DELETE FROM sessions_fts WHERE rowid=?", [(i,) for i in ids])
        for table in ("facts", "sessions", "chat_buffer", "plays", "liked_songs", "user_artists", "daily_recs", "messages", "reminders"):
            counts[table] = con.execute(f"DELETE FROM {table} WHERE user_id=?", (u,)).rowcount
    print(f"[privacy] 🧹 user #{u} ne sab bhula diya: {counts}")
    return counts


def delete_account() -> dict:
    """🗑️ Poora account: har table ki har row (jisme user_id hai) + voice note files + wake model.
    Owner ka user row bachta hai (local mode usi se chalta hai), baaki users ka row bhi jaata hai."""
    u = uid()
    counts = {}
    with _conn() as con:
        files = [r[0] for r in con.execute("SELECT file FROM voice_notes WHERE user_id=?", (u,))]
        ids = [r[0] for r in con.execute("SELECT id FROM sessions WHERE user_id=?", (u,))]
        if ids:
            con.executemany("DELETE FROM sessions_fts WHERE rowid=?", [(i,) for i in ids])
        tables = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")]
        for t in tables:
            cols = [c[1] for c in con.execute(f"PRAGMA table_info({t})")]
            if "user_id" in cols:
                n = con.execute(f"DELETE FROM {t} WHERE user_id=?", (u,)).rowcount
                if n:
                    counts[t] = n
        if u != OWNER_ID:
            con.execute("DELETE FROM users WHERE id=?", (u,))
        else:
            con.execute("UPDATE users SET recovery_hash=NULL WHERE id=?", (u,))
    for f in files:
        (VOICE_DIR / f).unlink(missing_ok=True)
    model_path(u).unlink(missing_ok=True)
    print(f"[privacy] 🗑️ user #{u} ka account delete: {counts}")
    return counts


@router.post("/api/privacy/delete-account")
def api_delete_account(confirm: str = ""):
    if confirm != "delete":  # galti se ek click mein sab na mite
        raise HTTPException(400, 'Pakka karne ke liye ?confirm=delete bhejo')
    return {"ok": True, "deleted": delete_account()}


@router.get("/api/usage")
def api_usage():
    """Aaj kitna use hua (limits sirf naye users par; owner = None)."""
    return quota.summary()


@router.get("/api/privacy/export")
def api_export():
    data = export_all()
    name = f"aura-data-{time.strftime('%Y%m%d')}.json"
    return JSONResponse(data, headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.post("/api/privacy/forget-all")
def api_forget_all(confirm: str = ""):
    if confirm != "haan":  # galti se ek click mein sab na mite
        raise HTTPException(400, 'Pakka karne ke liye ?confirm=haan bhejo')
    return {"ok": True, "deleted": forget_all()}
