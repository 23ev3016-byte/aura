"""📈 Mood history: pichle N din mein mood kaisa raha (graph ke liye).

Naya data save nahi hota — jo pehle se hai wahi ginte hain:
- plays.mood    : har gaana kis mood mein chala (camera / baat / Live se)
- sessions.mood : har baatcheet ki summary ka mood

8 emotions graph mein bahut ho jaate, isliye 3 group:
  khush  = happy, surprise
  shaant = neutral
  bhaari = sad, angry, fear, disgust, contempt
Din = user ke apne shehar ka din (clock.py ka time zone).
"""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter

from clock import get_settings, now
from db import _conn, uid

router = APIRouter()

GROUP = {
    "happy": "khush", "surprise": "khush",
    "neutral": "shaant",
    "sad": "bhaari", "angry": "bhaari", "fear": "bhaari", "disgust": "bhaari", "contempt": "bhaari",
}
GROUPS = ["khush", "shaant", "bhaari"]


def history(days: int = 14) -> dict:
    days = max(1, min(90, days))
    tz = ZoneInfo(get_settings()["tz"])
    end = now()
    first = (end - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    keys = [(first + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(days)]
    per_day = {k: {g: 0 for g in GROUPS} for k in keys}
    moods: dict[str, int] = {}
    u = uid()
    with _conn() as con:
        rows = con.execute(
            "SELECT mood, started_at AS t FROM plays WHERE user_id=? AND started_at>=? AND mood IS NOT NULL"
            " UNION ALL SELECT mood, started_at AS t FROM sessions WHERE user_id=? AND started_at>=? AND mood IS NOT NULL",
            (u, first.timestamp(), u, first.timestamp()),
        ).fetchall()
    for r in rows:
        m = (r["mood"] or "").strip().lower()
        g = GROUP.get(m)
        if not g:
            continue
        day = datetime.fromtimestamp(r["t"], tz).strftime("%Y-%m-%d")
        if day in per_day:
            per_day[day][g] += 1
            moods[m] = moods.get(m, 0) + 1
    out_days = [{"day": k, **per_day[k], "total": sum(per_day[k].values())} for k in keys]
    total = sum(d["total"] for d in out_days)
    active = [d for d in out_days if d["total"]]
    heavy_days = sum(1 for d in active if d["bhaari"] > d["khush"] + d["shaant"])
    return {
        "days": out_days,
        "total": total,
        "active_days": len(active),
        "heavy_days": heavy_days,  # jin dino 'bhaari' baaki sab se zyada
        "top_mood": max(moods, key=moods.get) if moods else None,
        "share": {g: (sum(d[g] for d in out_days) / total if total else 0) for g in GROUPS},
    }


@router.get("/api/mood/history")
def api_history(days: int = 14):
    return history(days)
