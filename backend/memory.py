import sqlite3
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException

# 🔒 Personal data: ye file GitHub par nahi jaati (.gitignore mein data/)
DB_PATH = Path(__file__).parent / "data" / "aura.db"

CATEGORIES = ["profile", "people", "likes", "dislikes", "goals", "events", "other"]
CATEGORY_LABEL = {
    "profile": "About the user",
    "people": "User's people (family, friends)",
    "likes": "Likes",
    "dislikes": "Dislikes",
    "goals": "Goals / dreams",
    "events": "Upcoming or important events",
    "other": "Other",
}
MAX_IN_PROMPT = 80  # prompt mein zyada se zyada itni yaadein (sabse nayi pehle)

router = APIRouter()


def _conn() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    return con


def init_db() -> None:
    with _conn() as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS facts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at REAL NOT NULL,
                updated_at REAL NOT NULL
            )"""
        )


def add_fact(category: str, content: str) -> dict:
    category = category if category in CATEGORIES else "other"
    content = " ".join((content or "").split())  # faltu spaces hatao
    if not content:
        return {"ok": False, "error": "empty memory"}
    now = time.time()
    with _conn() as con:
        # Same baat dobara save na ho
        row = con.execute(
            "SELECT id FROM facts WHERE lower(content) = lower(?)", (content,)
        ).fetchone()
        if row:
            con.execute("UPDATE facts SET updated_at=? WHERE id=?", (now, row["id"]))
            return {"ok": True, "id": row["id"], "duplicate": True}
        cur = con.execute(
            "INSERT INTO facts (category, content, created_at, updated_at) VALUES (?,?,?,?)",
            (category, content, now, now),
        )
        return {"ok": True, "id": cur.lastrowid, "duplicate": False}


def forget_fact(fact_id: int) -> dict:
    with _conn() as con:
        cur = con.execute("DELETE FROM facts WHERE id=?", (fact_id,))
    return {"ok": cur.rowcount > 0, "id": fact_id}


def list_facts() -> list[dict]:
    with _conn() as con:
        rows = con.execute(
            "SELECT id, category, content, created_at, updated_at FROM facts ORDER BY updated_at DESC"
        ).fetchall()
    return [dict(r) for r in rows]


def memory_context() -> str:
    """Aura ke system prompt ke liye: category-wise yaadein (har line ke saath #id)."""
    facts = list_facts()[:MAX_IN_PROMPT]
    if not facts:
        return "(Nothing saved yet. Get to know the user naturally, over time.)"
    lines = []
    for cat in CATEGORIES:
        items = [f for f in facts if f["category"] == cat]
        if not items:
            continue
        lines.append(f"{CATEGORY_LABEL[cat]}:")
        lines.extend(f"  [#{f['id']}] {f['content']}" for f in items)
    return "\n".join(lines)


# ---------- API (Memory page ke liye) ----------

@router.get("/api/memory")
def api_list():
    return {"facts": list_facts()}


@router.delete("/api/memory/{fact_id}")
def api_delete(fact_id: int):
    res = forget_fact(fact_id)
    if not res["ok"]:
        raise HTTPException(404, "Ye yaad nahi mili")
    return res


init_db()
