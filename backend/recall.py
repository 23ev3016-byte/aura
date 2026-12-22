"""🧠 Memory Step 3: purani baatcheet ke summaries + hybrid search (meaning + keyword).

Baatcheet khatam → Gemini se 2-3 line ka summary → embedding (meaning ka vector) → SQLite.
Search → (1) embedding se cosine similarity + (2) SQLite FTS5 keyword search → dono ko RRF se milao.
"""
import json
import os
import re
import sqlite3
import threading
import time
import traceback
from pathlib import Path

import httpx
import numpy as np
from dotenv import load_dotenv

import clock
from db import _conn, add_user_col, reset_user, set_user, uid
from memory import _when

load_dotenv(Path(__file__).parent / ".env")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
API = "https://generativelanguage.googleapis.com/v1beta/models"

EMBED_MODELS = ["gemini-embedding-2", "gemini-embedding-001"]  # naya + backup
EMBED_DIM = 768
# Summary ek aasan kaam hai → tez "lite" model pehle (flash-latest ab dheema thinking model hai)
SUMMARY_MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.6-flash"]
MIN_TRANSCRIPT_CHARS = 60   # isse chhoti baatcheet ka summary nahi
RRF_K = 60                  # Reciprocal Rank Fusion ka standard constant

SUMMARY_PROMPT = """Summarize this conversation between a user and Aura (an AI music friend) for Aura's long-term memory.
Write 1-3 short sentences in English, third person ("The user..."). Keep what matters later: what the user
felt, what happened in their life, plans, worries, wins, people mentioned, and music that was played.
Skip small talk. Include concrete details (names, exams, dates) when given.
Be strictly factual: write ONLY what was actually said. Never guess outcomes or invent events
(e.g. don't say an exam/interview "went well" or "is finished" unless the user said so).
Turn relative dates ("kal", "parso", "next week") into real dates using today's date below.
The mic sometimes picks up background speech (TV, roommates, other people). "User" lines that are
unrelated fragments not addressed to Aura are background noise: ignore them completely.

Conversation:
"""
SUMMARY_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "summary": {"type": "STRING"},
        "mood": {"type": "STRING"},
        "topics": {"type": "ARRAY", "items": {"type": "STRING"}},
        "worth_saving": {"type": "BOOLEAN"},
    },
    "required": ["summary", "mood", "topics", "worth_saving"],
}


def init_recall() -> None:
    with _conn() as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source TEXT,
                started_at REAL NOT NULL,
                ended_at REAL NOT NULL,
                summary TEXT NOT NULL,
                mood TEXT,
                topics TEXT,
                embedding BLOB
            )"""
        )
        add_user_col(con, "sessions")  # 👤 har baatcheet kisi ek user ki
        # 💬 Chat box ki chalu baatcheet (summary banne tak). Database mein → server restart par bhi nahi khoti
        con.execute(
            """CREATE TABLE IF NOT EXISTS chat_buffer (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                role TEXT NOT NULL,
                text TEXT NOT NULL,
                at REAL NOT NULL
            )"""
        )
        con.execute("CREATE INDEX IF NOT EXISTS idx_chat_buffer_user ON chat_buffer(user_id)")
        try:
            # Keyword search ke liye full-text index (rowid = session id)
            con.execute("CREATE VIRTUAL TABLE IF NOT EXISTS sessions_fts USING fts5(summary, topics)")
        except sqlite3.OperationalError as e:
            print(f"[recall] FTS5 nahi mila, sirf meaning search chalega: {e}")


# ---------- Gemini calls ----------

def embed(text: str) -> np.ndarray | None:
    """Text → unit-length vector (cosine = dot product)."""
    for model in EMBED_MODELS:
        try:
            r = httpx.post(
                f"{API}/{model}:embedContent",
                headers={"x-goog-api-key": GEMINI_API_KEY},
                json={"content": {"parts": [{"text": text[:6000]}]}, "outputDimensionality": EMBED_DIM},
                timeout=20,
            )
            r.raise_for_status()
            v = np.asarray(r.json()["embedding"]["values"], dtype=np.float32)
            n = float(np.linalg.norm(v))
            return v / n if n else None
        except Exception as e:
            print(f"[recall] embed {model} fail: {type(e).__name__}: {str(e)[:150]}")
    return None


def summarize(transcript: str) -> dict | None:
    today = clock.now().strftime("%A, %d %B %Y")  # user ke shehar ki aaj ki date
    prompt = f"Today's date: {today}\n\n" + SUMMARY_PROMPT + transcript[:12000]
    for model in SUMMARY_MODELS:
        try:
            r = httpx.post(
                f"{API}/{model}:generateContent",
                headers={"x-goog-api-key": GEMINI_API_KEY},
                json={
                    "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                    "generationConfig": {
                        "responseMimeType": "application/json",
                        "responseSchema": SUMMARY_SCHEMA,
                        "temperature": 0.3,
                    },
                },
                timeout=25,
            )
            r.raise_for_status()
            return json.loads(r.json()["candidates"][0]["content"]["parts"][0]["text"])
        except Exception as e:
            print(f"[recall] summary {model} fail: {type(e).__name__}: {str(e)[:150]}")
    return None


# ---------- Save ----------

def save_session(lines: list[tuple[str, str]], started_at: float, source: str, user_id: int) -> bool:
    """lines = [("user", "..."), ("aura", "...")]. Background thread mein chalta hai, isliye user_id
    seedha milta hai (thread ko request ka user apne aap nahi pata).
    True = kaam ho gaya (save hua ya jaan-boojh ke chhoda) · False = Gemini fail, baad mein dobara try karo.
    Yahan ki koi bhi galti chupchaap na reh jaaye, isliye poora traceback print hota hai."""
    token = set_user(user_id)
    try:
        return _save_session(lines, started_at, source)
    except Exception:
        print("[recall] ❌ summary save fail:")
        traceback.print_exc()
        return False
    finally:
        reset_user(token)


def _save_session(lines: list[tuple[str, str]], started_at: float, source: str) -> bool:
    lines = [(who, t.strip()) for who, t in lines if t and t.strip()]
    print(f"[recall] ⏳ {source} baatcheet ({len(lines)} lines) ka summary ban raha hai...")
    if not any(who == "user" for who, _ in lines):
        print("[recall] skip: user ne kuch nahi kaha")
        return True
    transcript = "\n".join(f"{'User' if who == 'user' else 'Aura'}: {t}" for who, t in lines)
    if len(transcript) < MIN_TRANSCRIPT_CHARS:
        print("[recall] skip: baatcheet bahut chhoti thi")
        return True
    out = summarize(transcript)
    if out is None:
        print("[recall] ⚠️ summary nahi bani (Gemini fail) → baad mein dobara")
        return False
    if not out.get("worth_saving") or not out.get("summary", "").strip():
        print("[recall] summary skip (kuch khaas nahi tha)")
        return True
    summary = out["summary"].strip()
    topics = ", ".join(t.strip() for t in out.get("topics", []) if t.strip())
    vec = embed(f"{summary}\nTopics: {topics}")
    with _conn() as con:
        cur = con.execute(
            """INSERT INTO sessions (source, started_at, ended_at, summary, mood, topics, embedding, user_id)
               VALUES (?,?,?,?,?,?,?,?)""",
            (source, started_at, time.time(), summary, out.get("mood"), topics,
             vec.astype(np.float32).tobytes() if vec is not None else None, uid()),
        )
        try:
            con.execute(
                "INSERT INTO sessions_fts (rowid, summary, topics) VALUES (?,?,?)",
                (cur.lastrowid, summary, topics),
            )
        except sqlite3.OperationalError:
            pass
    print(f"[recall] 💾 #{cur.lastrowid} {summary}")
    return True


# ---------- Read ----------

def _fmt(r: sqlite3.Row) -> str:
    return f"[{_when(r['started_at'])}] {r['summary']}"


def recent_sessions(n: int = 3) -> list[str]:
    with _conn() as con:
        rows = con.execute(
            "SELECT started_at, summary FROM sessions WHERE user_id=? ORDER BY started_at DESC LIMIT ?", (uid(), n)
        ).fetchall()
    return [_fmt(r) for r in reversed(rows)]  # purana → naya


def _fts_query(q: str) -> str:
    words = re.findall(r"\w+", q.lower())
    return " OR ".join(f'"{w}"' for w in words if len(w) > 1)


def search_sessions(query: str, k: int = 3) -> list[str]:
    """Hybrid search: meaning (embeddings) + keyword (FTS5), Reciprocal Rank Fusion se mila ke."""
    query = (query or "").strip()
    if not query:
        return []
    scores: dict[int, float] = {}
    u = uid()
    with _conn() as con:
        # 1) Meaning se
        # ⚡ Pehle dekho kuch hai bhi; khaali ho toh embedding call (~0.5–1 s) mat karo
        rows = con.execute(
            "SELECT id, embedding FROM sessions WHERE user_id=? AND embedding IS NOT NULL", (u,)
        ).fetchall()
        qv = embed(query) if rows else None
        if qv is not None:
            if rows:
                ids = [r["id"] for r in rows]
                mat = np.vstack([np.frombuffer(r["embedding"], dtype=np.float32) for r in rows])
                sims = mat @ qv
                for rank, i in enumerate(np.argsort(-sims)[:10]):
                    if sims[i] > 0.35:  # bilkul be-matlab results nahi
                        scores[ids[i]] = scores.get(ids[i], 0) + 1 / (RRF_K + rank + 1)
        # 2) Keyword se
        fq = _fts_query(query)
        if fq:
            try:
                rows = con.execute(
                    """SELECT sessions_fts.rowid AS rowid FROM sessions_fts
                       JOIN sessions s ON s.id = sessions_fts.rowid
                       WHERE sessions_fts MATCH ? AND s.user_id = ?
                       ORDER BY bm25(sessions_fts) LIMIT 10""",
                    (fq, u),
                ).fetchall()
                for rank, r in enumerate(rows):
                    scores[r["rowid"]] = scores.get(r["rowid"], 0) + 1 / (RRF_K + rank + 1)
            except sqlite3.OperationalError:
                pass
        if not scores:
            return []
        best = sorted(scores, key=scores.get, reverse=True)[:k]
        rows = con.execute(
            f"SELECT id, started_at, summary FROM sessions WHERE user_id=? AND id IN ({','.join('?' * len(best))})",
            [u, *best],
        ).fetchall()
    by_id = {r["id"]: r for r in rows}
    return [_fmt(by_id[i]) for i in best if i in by_id]


def list_sessions() -> list[dict]:
    with _conn() as con:
        rows = con.execute(
            "SELECT id, source, started_at, ended_at, summary, mood, topics FROM sessions"
            " WHERE user_id=? ORDER BY started_at DESC", (uid(),)
        ).fetchall()
    return [dict(r) for r in rows]


def delete_session(sid: int) -> bool:
    with _conn() as con:
        cur = con.execute("DELETE FROM sessions WHERE id=? AND user_id=?", (sid, uid()))
        if cur.rowcount:  # sirf apni baatcheet ka index hatao
            try:
                con.execute("DELETE FROM sessions_fts WHERE rowid=?", (sid,))
            except sqlite3.OperationalError:
                pass
    return cur.rowcount > 0


# ---------- Chat box (Live ke bina) ki "baatcheet" ----------
# Chat box har message alag bhejta hai, isliye hum khud jodte hain:
# 10 min chup → pichli baatcheet ka summary; lambi baatcheet (24+ lines) → sirf purana hissa, taazi 12 lines bachi rehti hain. Har user ka apna buffer (chat_buffer table).
# Summary bane tabhi buffer khaali hota hai: Gemini fail ho toh lines bachi rehti hain, agli baar dobara try.
CHAT_GAP_SEC = 10 * 60
CHAT_MAX_LINES = 24
CHAT_KEEP_LINES = 12  # 💬 itni taazi lines chalti baatcheet ke liye (Gemini ko har message ke saath jaati hain)
HISTORY_CHARS = 1000  # ek purani line itni hi lambi bhejo
GIVE_UP_SEC = 2 * 86400  # 2 din tak summary na bane toh chhod do (buffer hamesha na bhare)
_locks: dict[int, threading.Lock] = {}
_locks_guard = threading.Lock()


def _lock(user_id: int) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(user_id, threading.Lock())


def chat_add(user_text: str, aura_reply: str) -> int | None:
    """Naya chat message buffer mein. Pichli baatcheet poori ho chuki ho (10 min chup / 24 lines) toh
    uski aakhri line ki id wapas → caller usko background mein flush_chat() se summary banwaye."""
    now = time.time()
    u = uid()
    with _conn() as con:
        last = con.execute(
            "SELECT MAX(id) AS id, MAX(at) AS at, COUNT(*) AS n FROM chat_buffer WHERE user_id=?", (u,)
        ).fetchone()
        done_upto = None
        if last["n"] and now - last["at"] > CHAT_GAP_SEC:
            done_upto = last["id"]
        elif last["n"] >= CHAT_MAX_LINES:
            # Baat abhi chal rahi hai → sirf purana hissa summary mein, taazi lines yaad rahein
            done_upto = con.execute(
                "SELECT id FROM chat_buffer WHERE user_id=? ORDER BY id DESC LIMIT 1 OFFSET ?", (u, CHAT_KEEP_LINES)
            ).fetchone()["id"]
        con.executemany(
            "INSERT INTO chat_buffer (user_id, role, text, at) VALUES (?,?,?,?)",
            [(u, "user", user_text, now), (u, "aura", aura_reply, now)],
        )
    return done_upto


def chat_history(n: int = CHAT_KEEP_LINES) -> list[tuple[str, str]]:
    """Abhi chal rahi baatcheet ki aakhri n lines (purana → naya). 10 min se chup → nayi baat, khaali list."""
    with _conn() as con:
        rows = con.execute(
            "SELECT role, text, at FROM chat_buffer WHERE user_id=? ORDER BY id DESC LIMIT ?", (uid(), n)
        ).fetchall()
    if not rows or time.time() - rows[0]["at"] > CHAT_GAP_SEC:
        return []
    return [(r["role"], (r["text"] or "")[:HISTORY_CHARS]) for r in reversed(rows)]


def flush_chat(user_id: int, upto_id: int | None = None) -> bool:
    """Is user ki buffer wali baatcheet (upto_id tak) ka summary → sessions. True = buffer khaali hua."""
    with _lock(user_id):  # ek hi baatcheet ka do baar summary na bane
        with _conn() as con:
            rows = con.execute(
                "SELECT id, role, text, at FROM chat_buffer WHERE user_id=? AND id <= ? ORDER BY id",
                (user_id, upto_id if upto_id is not None else 2**62),
            ).fetchall()
        if not rows:
            return True
        ok = save_session([(r["role"], r["text"]) for r in rows], rows[0]["at"], "chat", user_id)
        if not ok and time.time() - rows[0]["at"] < GIVE_UP_SEC:
            return False  # lines bachi rahengi, agli baar dobara
        with _conn() as con:
            con.execute("DELETE FROM chat_buffer WHERE user_id=? AND id <= ?", (user_id, rows[-1]["id"]))
        return True


def flush_idle_chats() -> int:
    """Background (har 2 min + server start par): jo chat 10 min se chup hai uska summary.
    Pehle summary tabhi banti thi jab agla message aaye — ab chup ho jaane par bhi yaad ban jaati hai."""
    with _conn() as con:
        idle = con.execute(
            "SELECT user_id, MAX(id) AS upto FROM chat_buffer GROUP BY user_id HAVING MAX(at) < ?",
            (time.time() - CHAT_GAP_SEC,),
        ).fetchall()
    return sum(1 for r in idle if flush_chat(r["user_id"], r["upto"]))


init_recall()
