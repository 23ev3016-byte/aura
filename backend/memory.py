import sqlite3
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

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
MAX_IN_PROMPT = 80     # prompt mein zyada se zyada itni yaadein (sabse nayi pehle)
COMPLETE_RATIO = 0.8   # gaane ka itna hissa suna → "poora suna" maana jaayega
SKIP_SECONDS = 30      # isse kam suna → "skip kiya"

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
        # 🎵 Har baja hua gaana: kab, kis mood mein, kis baat ke dauraan, kitna suna
        con.execute(
            """CREATE TABLE IF NOT EXISTS plays (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                video_id TEXT NOT NULL,
                title TEXT NOT NULL,
                channel TEXT,
                thumbnail TEXT,
                duration INTEGER,
                mood TEXT,
                query TEXT,
                source TEXT,
                context TEXT,
                started_at REAL NOT NULL,
                listened_sec INTEGER,
                completed INTEGER
            )"""
        )
        con.execute("CREATE INDEX IF NOT EXISTS idx_plays_video ON plays(video_id)")


def _when(ts: float) -> str:
    # 1796919000 → "10 Dec, 09:52 PM"
    return time.strftime("%d %b, %I:%M %p", time.localtime(ts))


# ---------- 🧠 Facts (yaadein) ----------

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


# ---------- 🎵 Plays (gaanon ki yaadein) ----------

def log_play(song: dict, mood: str | None, query: str | None, source: str, context: str | None) -> int:
    with _conn() as con:
        cur = con.execute(
            """INSERT INTO plays (video_id, title, channel, thumbnail, duration, mood, query, source,
                                  context, started_at) VALUES (?,?,?,?,?,?,?,?,?,?)""",
            (
                song["videoId"], song["title"], song.get("channel"), song.get("thumbnail"),
                song.get("duration"), mood, query, source, (context or "")[:300] or None, time.time(),
            ),
        )
        return cur.lastrowid


def finish_play(play_id: int, listened_sec: float, ended: bool) -> dict:
    with _conn() as con:
        row = con.execute("SELECT duration FROM plays WHERE id=?", (play_id,)).fetchone()
        if not row:
            return {"ok": False}
        dur = row["duration"] or 0
        completed = ended or (dur > 0 and listened_sec >= COMPLETE_RATIO * dur)
        con.execute(
            "UPDATE plays SET listened_sec=?, completed=? WHERE id=?",
            (int(listened_sec), 1 if completed else 0, play_id),
        )
    return {"ok": True, "completed": completed}


def recent_video_ids(n: int) -> list[str]:
    with _conn() as con:
        rows = con.execute(
            "SELECT video_id FROM plays ORDER BY started_at DESC LIMIT ?", (n,)
        ).fetchall()
    return [r["video_id"] for r in rows]


def favourite_songs(n: int) -> list[dict]:
    """Jo gaane sabse zyada baar POORE sune gaye (skip wale nahi)."""
    with _conn() as con:
        rows = con.execute(
            """SELECT video_id, title, channel, thumbnail, duration,
                      SUM(completed = 1) AS full_listens, MAX(started_at) AS last_at
               FROM plays GROUP BY video_id
               HAVING full_listens >= 1
               ORDER BY full_listens DESC, last_at DESC LIMIT ?""",
            (n,),
        ).fetchall()
    return [
        {"videoId": r["video_id"], "title": r["title"], "channel": r["channel"],
         "thumbnail": r["thumbnail"], "duration": r["duration"], "fullListens": r["full_listens"]}
        for r in rows
    ]


def song_history(video_id: str, exclude_play_id: int | None = None) -> str:
    """Aura ke liye: is gaane ki purani yaadein (Music-Memory link)."""
    with _conn() as con:
        rows = con.execute(
            """SELECT started_at, mood, context, completed FROM plays
               WHERE video_id=? AND id != ? ORDER BY started_at DESC""",
            (video_id, exclude_play_id or -1),
        ).fetchall()
    if not rows:
        return "First time playing this song for the user."
    full = sum(1 for r in rows if r["completed"] == 1)
    last = rows[0]
    text = f"Played {len(rows)} time(s) before ({full} listened fully). Last time: {_when(last['started_at'])}"
    if last["mood"]:
        text += f", mood was {last['mood']}"
    text += "."
    # Sabse haal ka "yaadgaar pal": jab gaana bajte waqt user ne kuch kaha tha
    moment = next((r for r in rows if r["context"]), None)
    if moment:
        text += f' On {_when(moment["started_at"])} the user had said: "{moment["context"]}".'
    return text


def music_context() -> str:
    favs = favourite_songs(8)
    with _conn() as con:
        recent = con.execute(
            "SELECT title, mood, started_at FROM plays ORDER BY started_at DESC LIMIT 5"
        ).fetchall()
    lines = []
    if favs:
        lines.append("Favourite songs (listened fully most often):")
        lines.extend(f"  - {f['title']} ({f['fullListens']}x)" for f in favs)
    if recent:
        lines.append("Recently played:")
        lines.extend(f"  - {r['title']} ({r['mood'] or '-'}, {_when(r['started_at'])})" for r in recent)
    return "\n".join(lines) or "(No songs played yet.)"


def memory_context() -> str:
    """Aura ke system prompt ke liye: category-wise yaadein (har line ke saath #id) + gaane."""
    facts = list_facts()[:MAX_IN_PROMPT]
    lines = []
    for cat in CATEGORIES:
        items = [f for f in facts if f["category"] == cat]
        if not items:
            continue
        lines.append(f"{CATEGORY_LABEL[cat]}:")
        lines.extend(f"  [#{f['id']}] {f['content']}" for f in items)
    if not lines:
        lines.append("(Nothing saved yet. Get to know the user naturally, over time.)")
    lines.append("")
    lines.append(music_context())
    return "\n".join(lines)


# ---------- API (Memory page + frontend ke liye) ----------

class PlayIn(BaseModel):
    videoId: str
    title: str
    channel: str | None = None
    thumbnail: str | None = None
    duration: int | None = None
    mood: str | None = None
    query: str | None = None
    source: str = "face"  # face / chat / live


class FinishIn(BaseModel):
    listened: float
    ended: bool = False


@router.get("/api/memory")
def api_list():
    return {"facts": list_facts()}


@router.delete("/api/memory/{fact_id}")
def api_delete(fact_id: int):
    res = forget_fact(fact_id)
    if not res["ok"]:
        raise HTTPException(404, "Ye yaad nahi mili")
    return res


@router.post("/api/plays")
def api_log_play(body: PlayIn):
    song = {"videoId": body.videoId, "title": body.title, "channel": body.channel,
            "thumbnail": body.thumbnail, "duration": body.duration}
    return {"id": log_play(song, body.mood, body.query, body.source, None)}


@router.post("/api/plays/{play_id}/finish")
def api_finish_play(play_id: int, body: FinishIn):
    res = finish_play(play_id, body.listened, body.ended)
    if not res["ok"]:
        raise HTTPException(404, "Ye play nahi mila")
    return res


@router.get("/api/plays/favourites")
def api_favourites():
    return {"songs": favourite_songs(20)}


init_db()
