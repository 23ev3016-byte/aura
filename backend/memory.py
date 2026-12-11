import re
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
        # Step 4: events ki date + "kaisa gaya?" kab poocha (purani table mein naye column)
        cols = {r["name"] for r in con.execute("PRAGMA table_info(facts)")}
        if "due_date" not in cols:
            con.execute("ALTER TABLE facts ADD COLUMN due_date TEXT")
        if "checked_in_at" not in cols:
            con.execute("ALTER TABLE facts ADD COLUMN checked_in_at REAL")
        # Purani events ki date unke text se nikaalo ("... on 12 Dec" → 2026-12-12)
        for r in con.execute("SELECT id, content, created_at FROM facts WHERE category='events' AND due_date IS NULL").fetchall():
            d = date_from_text(r["content"], r["created_at"])
            if d:
                con.execute("UPDATE facts SET due_date=? WHERE id=?", (d, r["id"]))


_MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}


def date_from_text(text: str, ref_ts: float) -> str | None:
    """'on 12 Dec' / '12th December' → 'YYYY-MM-DD' (saal: yaad banne ke waqt ke hisaab se)."""
    m = re.search(r"\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*", text.lower())
    if not m:
        m2 = re.search(r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b", text.lower())
        if not m2:
            return None
        day, mon = int(m2.group(2)), _MONTHS[m2.group(1)]
    else:
        day, mon = int(m.group(1)), _MONTHS[m.group(2)]
    ref = time.localtime(ref_ts)
    year = ref.tm_year + (1 if mon < ref.tm_mon - 6 else 0)  # Dec mein "5 Jan" → agla saal
    try:
        return time.strftime("%Y-%m-%d", time.strptime(f"{year}-{mon}-{day}", "%Y-%m-%d"))
    except ValueError:
        return None


def _valid_date(d: str | None) -> str | None:
    if not d:
        return None
    try:
        return time.strftime("%Y-%m-%d", time.strptime(d.strip()[:10], "%Y-%m-%d"))
    except ValueError:
        return None


def _when(ts: float) -> str:
    # 1796919000 → "10 Dec, 09:52 PM"
    return time.strftime("%d %b, %I:%M %p", time.localtime(ts))


# ---------- 🧠 Facts (yaadein) ----------

def add_fact(category: str, content: str, due_date: str | None = None) -> dict:
    category = category if category in CATEGORIES else "other"
    content = " ".join((content or "").split())  # faltu spaces hatao
    if not content:
        return {"ok": False, "error": "empty memory"}
    now = time.time()
    due = _valid_date(due_date) or (date_from_text(content, now) if category == "events" else None)
    with _conn() as con:
        # Same baat dobara save na ho
        row = con.execute(
            "SELECT id FROM facts WHERE lower(content) = lower(?)", (content,)
        ).fetchone()
        if row:
            con.execute("UPDATE facts SET updated_at=? WHERE id=?", (now, row["id"]))
            return {"ok": True, "id": row["id"], "duplicate": True}
        cur = con.execute(
            "INSERT INTO facts (category, content, created_at, updated_at, due_date) VALUES (?,?,?,?,?)",
            (category, content, now, now, due),
        )
        return {"ok": True, "id": cur.lastrowid, "duplicate": False}


def forget_fact(fact_id: int) -> dict:
    with _conn() as con:
        cur = con.execute("DELETE FROM facts WHERE id=?", (fact_id,))
    return {"ok": cur.rowcount > 0, "id": fact_id}


def list_facts() -> list[dict]:
    with _conn() as con:
        rows = con.execute(
            "SELECT id, category, content, created_at, updated_at, due_date, checked_in_at FROM facts ORDER BY updated_at DESC"
        ).fetchall()
    return [dict(r) for r in rows]


def now_text() -> str:
    # "Friday, 11 December 2026, 08:40 PM" → Aura ko aaj ka din/waqt pata rahe
    return time.strftime("%A, %d %B %Y, %I:%M %p")


def due_checkins() -> list[dict]:
    """Jin events ki date aa chuki hai aur jinke baare mein abhi tak poocha nahi."""
    # Event wale din subah hi "kaisa gaya?" poochna galat hoga → us din shaam 6 baje ke baad, ya agle din se
    now = time.localtime()
    today = time.strftime("%Y-%m-%d", now)
    op = "<=" if now.tm_hour >= 18 else "<"
    with _conn() as con:
        rows = con.execute(
            f"""SELECT id, content, due_date FROM facts
               WHERE category='events' AND due_date IS NOT NULL AND due_date {op} ? AND checked_in_at IS NULL
               ORDER BY due_date""",
            (today,),
        ).fetchall()
    return [dict(r) for r in rows]


def mark_checked_in(fact_ids: list[int]) -> None:
    if not fact_ids:
        return
    with _conn() as con:
        con.executemany("UPDATE facts SET checked_in_at=? WHERE id=?", [(time.time(), i) for i in fact_ids])


def checkin_note(items: list[dict]) -> str:
    lines = "\n".join(f"  [#{c['id']}] {c['content']} (date: {c['due_date']})" for c in items)
    return (
        "DUE CHECK-INS (these events have happened; you haven't asked about them yet):\n" + lines +
        "\nAsk the user warmly how it went, in one short line. When they tell you, call forget on the old"
        " event #id and remember the outcome (category 'other' or 'goals'), e.g. 'Gave TCS interview on 12 Dec, felt good'."
    )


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
        lines.extend(
            f"  [#{f['id']}] {f['content']}" + (f" (date: {f['due_date']})" if f.get("due_date") else "")
            for f in items
        )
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
