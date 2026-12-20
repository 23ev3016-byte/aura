"""🔒 Privacy controls (Hard Rule 4): apna saara data dekho / download karo, aur "sab bhool jao".

Sirf abhi wale user ka data (uid). Audio files download mein nahi aati (sirf unki jaankari).
"""
import time

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

from db import _conn, uid
from users import public_user

router = APIRouter()

# Kaunsi table export mein, kaunse column chhod ke (embedding = numbers ka dher, file = server ka andar ka naam)
EXPORT = {
    "facts": "id, category, content, due_date, checked_in_at, created_at, updated_at",
    "sessions": "id, source, started_at, ended_at, summary, mood, topics",
    "chat_buffer": "role, text, at",
    "plays": "video_id, title, channel, mood, query, source, context, started_at, listened_sec, completed, kind, liked",
    "contacts": "name, relation, phone, remind_days, last_contact_at, created_at",
    "voice_notes": "id, from_name, occasion, transcript, is_ai, sent_at, created_at, play_count",
    "imported_songs": "title, artist, added_at, play_count",
    "daily_runs": "day, kind, at",
    "voice_consent": "person, given_by, method, note, given_at, enabled, revoked_at",
    "user_settings": "*",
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
        for table in ("facts", "sessions", "chat_buffer", "plays"):
            counts[table] = con.execute(f"DELETE FROM {table} WHERE user_id=?", (u,)).rowcount
    print(f"[privacy] 🧹 user #{u} ne sab bhula diya: {counts}")
    return counts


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
