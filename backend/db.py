"""🗄️ Database ka darwaza + "abhi kaun sa user hai".

Har request (ya WebSocket) shuru hote hi users.py ka middleware user ki id yahan set karta hai (set_user).
Baaki saari files bas uid() bulati hain — har function mein user_id pass nahi karna padta.
(Jaise school mein har class ka apna register: teacher bas "meri class" bolta hai, register apne aap sahi khulta hai.)
"""
import contextvars
import os
import sqlite3
import time
from pathlib import Path

# 🔒 Personal data: data/ GitHub par nahi jaata. Tests apna alag DB AURA_DB se dete hain.
DB_PATH = Path(os.getenv("AURA_DB") or Path(__file__).parent / "data" / "aura.db")
OWNER_ID = 1  # pehla user (multi-user se pehle ka saara data isi ka)

_current: contextvars.ContextVar[int | None] = contextvars.ContextVar("aura_user", default=None)


def _conn() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    return con


def uid() -> int:
    """Abhi wala user. Set nahi hai toh galti zor se dikhe (chupchaap kisi aur ka data na khule)."""
    u = _current.get()
    if u is None:
        raise RuntimeError("Koi user set nahi hai (uid). Request middleware se aani chahiye, ya set_user() bulao.")
    return u


def set_user(user_id: int) -> contextvars.Token:
    return _current.set(user_id)


def reset_user(token: contextvars.Token) -> None:
    _current.reset(token)


def add_user_col(con: sqlite3.Connection, table: str) -> None:
    """Purani table mein user_id column (purana data OWNER_ID ka) + index."""
    cols = {r["name"] for r in con.execute(f"PRAGMA table_info({table})")}
    if "user_id" not in cols:
        con.execute(f"ALTER TABLE {table} ADD COLUMN user_id INTEGER NOT NULL DEFAULT {OWNER_ID}")
    con.execute(f"CREATE INDEX IF NOT EXISTS idx_{table}_user ON {table}(user_id)")


def init_users() -> None:
    with _conn() as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                google_sub TEXT UNIQUE,
                email TEXT,
                name TEXT,
                picture TEXT,
                created_at REAL NOT NULL,
                last_login_at REAL
            )"""
        )
        if "recovery_hash" not in {r["name"] for r in con.execute("PRAGMA table_info(users)")}:
            con.execute("ALTER TABLE users ADD COLUMN recovery_hash TEXT")  # 🔑 naye phone par wahi account
        # Owner hamesha maujood (local mode isi se chalta hai)
        con.execute("INSERT OR IGNORE INTO users (id, name, created_at) VALUES (?, ?, ?)", (OWNER_ID, None, time.time()))


init_users()
