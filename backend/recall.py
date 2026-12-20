"""🧠 Memory Step 3: purani baatcheet ke summaries + hybrid search (meaning + keyword).

Baatcheet khatam → Gemini se 2-3 line ka summary → embedding (meaning ka vector) → SQLite.
Search → (1) embedding se cosine similarity + (2) SQLite FTS5 keyword search → dono ko RRF se milao.
"""
import json
import os
import re
import sqlite3
import time
import traceback
from pathlib import Path

import httpx
import numpy as np
from dotenv import load_dotenv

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
    today = time.strftime("%A, %d %B %Y")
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

def save_session(lines: list[tuple[str, str]], started_at: float, source: str, user_id: int) -> None:
    """lines = [("user", "..."), ("aura", "...")]. Background thread mein chalta hai, isliye user_id
    seedha milta hai (thread ko request ka user apne aap nahi pata).
    Yahan ki koi bhi galti chupchaap na reh jaaye, isliye poora traceback print hota hai."""
    token = set_user(user_id)
    try:
        _save_session(lines, started_at, source)
    except Exception:
        print("[recall] ❌ summary save fail:")
        traceback.print_exc()
    finally:
        reset_user(token)


def _save_session(lines: list[tuple[str, str]], started_at: float, source: str) -> None:
    lines = [(who, t.strip()) for who, t in lines if t and t.strip()]
    print(f"[recall] ⏳ {source} baatcheet ({len(lines)} lines) ka summary ban raha hai...")
    if not any(who == "user" for who, _ in lines):
        print("[recall] skip: user ne kuch nahi kaha")
        return
    transcript = "\n".join(f"{'User' if who == 'user' else 'Aura'}: {t}" for who, t in lines)
    if len(transcript) < MIN_TRANSCRIPT_CHARS:
        print("[recall] skip: baatcheet bahut chhoti thi")
        return
    out = summarize(transcript)
    if not out or not out.get("worth_saving") or not out.get("summary", "").strip():
        print("[recall] summary skip (kuch khaas nahi tha)")
        return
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
        qv = embed(query)
        if qv is not None:
            rows = con.execute(
                "SELECT id, embedding FROM sessions WHERE user_id=? AND embedding IS NOT NULL", (u,)
            ).fetchall()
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
# 10 min chup ya 12 lines → pichli baatcheet ka summary. Har user ka apna buffer.
CHAT_GAP_SEC = 10 * 60
CHAT_MAX_LINES = 12
_chats: dict[int, dict] = {}


def chat_add(user_text: str, aura_reply: str) -> tuple[list, float] | None:
    """Naya chat message jodo. Agar pichli baatcheet poori ho gayi, use (lines, started) wapas do."""
    now = time.time()
    done = None
    _chat = _chats.setdefault(uid(), {"lines": [], "started": 0.0, "last": 0.0})
    if _chat["lines"] and (now - _chat["last"] > CHAT_GAP_SEC or len(_chat["lines"]) >= CHAT_MAX_LINES):
        done = (_chat["lines"], _chat["started"])
        _chat["lines"], _chat["started"] = [], now
    if not _chat["lines"]:
        _chat["started"] = now
    _chat["lines"].extend([("user", user_text), ("aura", aura_reply)])
    _chat["last"] = now
    return done


init_recall()
