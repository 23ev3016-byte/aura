"""❤️ Liked songs: user ki apni playlist. Sirf dil dabaya hua gaana, sabse naya upar.

Alag table isliye: sunne ki history mitane par bhi playlist rahe, aur bina bajaye bhi like ho sake.
"""
import time

from fastapi import APIRouter
from pydantic import BaseModel, Field

from db import _conn, uid

router = APIRouter()
COLS = "video_id, title, channel, thumbnail, duration"


def init_likes() -> None:
    with _conn() as con:
        con.execute("""CREATE TABLE IF NOT EXISTS liked_songs (
            user_id INTEGER NOT NULL, video_id TEXT NOT NULL, title TEXT NOT NULL, channel TEXT, thumbnail TEXT,
            duration INTEGER, liked_at REAL NOT NULL, PRIMARY KEY (user_id, video_id))""")
        # Pehle like plays table mein tha. Unlike karne par wahan bhi 0 hota hai, isliye har start par chalana theek hai
        if con.execute("SELECT 1 FROM sqlite_master WHERE name='plays'").fetchone() and \
                "liked" in {r["name"] for r in con.execute("PRAGMA table_info(plays)")}:
            con.execute(f"INSERT OR IGNORE INTO liked_songs SELECT user_id, {COLS}, MAX(started_at) FROM plays "
                        "WHERE liked=1 AND user_id IS NOT NULL GROUP BY user_id, video_id")


def as_song(r) -> dict:
    return {"videoId": r["video_id"], "title": r["title"], "channel": r["channel"], "thumbnail": r["thumbnail"], "duration": r["duration"]}


def liked_songs(n: int = 500) -> list[dict]:
    with _conn() as con:
        rows = con.execute(f"SELECT {COLS} FROM liked_songs WHERE user_id=? ORDER BY liked_at DESC LIMIT ?", (uid(), n)).fetchall()
    return [{**as_song(r), "liked": True} for r in rows]


def liked_ids() -> set[str]:
    with _conn() as con:
        return {r[0] for r in con.execute("SELECT video_id FROM liked_songs WHERE user_id=?", (uid(),))}


def set_like(song: dict, on: bool) -> None:
    with _conn() as con:
        if on:
            con.execute("INSERT OR IGNORE INTO liked_songs VALUES (?,?,?,?,?,?,?)",
                        (uid(), song["videoId"], song.get("title") or "Song", song.get("channel"), song.get("thumbnail"), song.get("duration"), time.time()))
        else:
            con.execute("DELETE FROM liked_songs WHERE user_id=? AND video_id=?", (uid(), song["videoId"]))
            con.execute("UPDATE plays SET liked=0 WHERE user_id=? AND video_id=?", (uid(), song["videoId"]))


class LikeIn(BaseModel):
    videoId: str = Field(min_length=5, max_length=20, pattern=r"^[\w-]+$")
    title: str = Field("", max_length=200)
    channel: str | None = Field(None, max_length=120)
    thumbnail: str | None = Field(None, max_length=300, pattern=r"^https://")
    duration: int | None = None
    on: bool = True


@router.get("/api/likes")
def api_likes():
    return {"songs": liked_songs()}


@router.put("/api/likes")
def api_like(body: LikeIn):
    set_like(body.model_dump(), body.on)
    return {"ok": True, "on": body.on, "title": body.title}
