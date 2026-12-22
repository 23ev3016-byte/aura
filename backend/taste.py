"""🎧 Pasand: kaunsa gaana / singer kitni baar suna, kya skip kiya → waise hi gaane aage.

Like dabana zaroori nahi: poora sunna bhi ek "haan" hai, 30 sec se pehle badalna ek "na".
Singer ka naam: pehle jaane-maane naam title mein, phir background mein Gemini se (sirf gaane ka title jaata hai, user ka naam nahi).
"""
import json
import random
import re
import time

from fastapi import APIRouter

import clock
from db import _conn, uid
from gemini import generate_json

router = APIRouter()
SKIP_SEC = 30        # itne se pehle badla = pasand nahi aaya
HALF_LIFE_DAYS = 45  # purani pasand dheere-dheere halki
LABEL_EVERY_SEC = 600
_labelled_at = 0.0

KNOWN = """Arijit Singh|Shreya Ghoshal|Atif Aslam|Jubin Nautiyal|Neha Kakkar|Sonu Nigam|Kishore Kumar|Lata Mangeshkar|Mohammed Rafi|
Asha Bhosle|Mukesh|Kumar Sanu|Alka Yagnik|Udit Narayan|KK|Mohit Chauhan|A.R. Rahman|Pritam|Anirudh Ravichander|Badshah|Yo Yo Honey Singh|
Diljit Dosanjh|AP Dhillon|Karan Aujla|Sidhu Moose Wala|Shubh|Guru Randhawa|B Praak|Jaani|Darshan Raval|Armaan Malik|Amaal Mallik|Vishal Mishra|
Sachet Tandon|Parampara Tandon|Stebin Ben|Anuv Jain|Prateek Kuhad|Aditya Rikhari|Faheem Abdullah|The Local Train|Zaeden|Mitraz|King|MC Stan|
Raftaar|Divine|Emiway Bantai|Seedhe Maut|Krsna|Ritviz|Nucleya|Sunidhi Chauhan|Shankar Mahadevan|Kailash Kher|Rahat Fateh Ali Khan|
Nusrat Fateh Ali Khan|Jagjit Singh|Ghulam Ali|Papon|Ankit Tiwari|Javed Ali|Benny Dayal|Vishal Dadlani|Neeti Mohan|Monali Thakur|Tulsi Kumar|
Asees Kaur|Jonita Gandhi|Dhvani Bhanushali|Akhil Sachdeva|Himesh Reshammiya|Hariharan|S.P. Balasubrahmanyam|K.J. Yesudas|Sid Sriram|
Pawan Singh|Khesari Lal Yadav|Shilpi Raj|Taylor Swift|Ed Sheeran|The Weeknd|Justin Bieber|Billie Eilish|Drake|Eminem|Coldplay|
Imagine Dragons|Bruno Mars|Adele|Dua Lipa|Ariana Grande|BTS|BLACKPINK|Post Malone|Lana Del Rey|Charlie Puth|Shawn Mendes|Sabrina Carpenter|
Hansraj Raghuwanshi|Anuradha Paudwal|Gulshan Kumar""".replace("\n", "").split("|")
_SHORT = {"KK", "King", "Shubh", "Divine", "Drake", "Jaani", "Mukesh", "BTS", "Adele", "Krsna"}  # aam shabd: poora hissa ho tabhi


def init_taste() -> None:
    with _conn() as con:
        # Gaane ki jaankari sab users ki saanjhi (isme kisi user ka kuch nahi)
        con.execute("CREATE TABLE IF NOT EXISTS song_meta (video_id TEXT PRIMARY KEY, artists TEXT NOT NULL)")
        con.execute("CREATE TABLE IF NOT EXISTS daily_recs (user_id INTEGER PRIMARY KEY, day TEXT NOT NULL, data TEXT NOT NULL)")


def guess_artists(title: str, channel: str | None) -> list[str]:
    """Title / channel se singer (bina internet)."""
    m = re.fullmatch(r"(.+?) - Topic", (channel or "").strip())
    if m:
        return [m.group(1)]
    parts = [p.strip().lower() for p in re.split(r"[|,&()\[\]•:]|\s[-–—x]\s|\bft\.?|\bfeat\.?", f"{title} | {channel or ''}", flags=re.I)]
    text = f"{title} {channel or ''}".lower()
    out = []
    for a in KNOWN:
        low = a.lower()
        if (low in parts) if a in _SHORT else re.search(rf"(?<!\w){re.escape(low)}(?!\w)", text):
            out.append(a)
    return out[:3]


def core_title(title: str) -> str:
    """"Kesariya - Brahmastra | Arijit (Lyrics)" → "kesariya" (frontend/src/lib/queue.ts jaisa)."""
    for p in re.split(r"\s[-–—]\s|[:|()\[\]{}/]", title.lower()):
        p = re.sub(r"\b(official|full|video|song|lyrics?|lyrical|audio|hd|4k)\b", "", p)
        p = " ".join(p.split())
        if p:
            return p
    return title.lower().strip()


def _known_meta(ids: list[str]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    with _conn() as con:
        for i in range(0, len(ids), 500):
            part = ids[i:i + 500]
            for r in con.execute(f"SELECT * FROM song_meta WHERE video_id IN ({','.join('?' * len(part))})", part):
                out[r["video_id"]] = json.loads(r["artists"])
    return out


def _play_score(r, now: float) -> float:
    """Ek baar ka sunna: poora = +1, aadha = +0.5, turant badla = -0.7. Purana ho toh halka."""
    heard = r["listened_sec"]
    if r["completed"]:
        s = 1.0
    elif heard is None:
        s = 0.2  # app band ho gayi: pata nahi
    elif heard < SKIP_SEC:
        s = -0.7
    else:
        s = min(0.8, heard / (r["duration"] or 240))
    return s * 0.5 ** ((now - r["started_at"]) / 86400 / HALF_LIFE_DAYS)


def profile() -> dict:
    """{songs: {video_id: {...}}, artists: {naam: {plays, score}}}"""
    now = time.time()
    with _conn() as con:
        rows = con.execute(
            """SELECT video_id, title, channel, thumbnail, duration, listened_sec, completed, liked, started_at FROM plays
               WHERE user_id=? AND IFNULL(kind, 'song')='song' ORDER BY started_at DESC LIMIT 2000""", (uid(),)).fetchall()
    meta = _known_meta(list({r["video_id"] for r in rows}))
    songs: dict[str, dict] = {}
    for r in rows:
        s = songs.setdefault(r["video_id"], {
            "videoId": r["video_id"], "title": r["title"], "channel": r["channel"], "thumbnail": r["thumbnail"],
            "duration": r["duration"], "plays": 0, "score": 0.0, "liked": False, "last_at": r["started_at"],
            "artists": meta[r["video_id"]] if r["video_id"] in meta else guess_artists(r["title"], r["channel"])})
        s["plays"] += 1
        s["score"] += _play_score(r, now)
        s["liked"] = s["liked"] or bool(r["liked"])
    artists: dict[str, dict] = {}
    for s in songs.values():
        if s["liked"]:
            s["score"] = max(s["score"], 0) + 2
        for a in s["artists"]:
            x = artists.setdefault(a, {"plays": 0, "score": 0.0})
            x["plays"] += s["plays"]
            x["score"] += s["score"]
    return {"songs": songs, "artists": artists}


def top_artists(p: dict, n: int = 5) -> list[dict]:
    good = [{"name": a, **v} for a, v in p["artists"].items() if v["score"] > 0.5]
    return sorted(good, key=lambda x: -x["score"])[:n]


def weights(songs: list[dict]) -> list[float]:
    """Har gaane ka vazan: pasand ka singer zyada, baar-baar skip kiya hua kam. Naya gaana 1 (naya bhi milta rahe)."""
    p = profile()
    best = max((v["score"] for v in p["artists"].values()), default=0)
    out = []
    for s in songs:
        w = 1.0
        for a in guess_artists(s["title"], s.get("channel")):
            sc = p["artists"].get(a, {}).get("score", 0)
            w = max(w, 1 + 3 * sc / best) if sc > 0 and best > 0 else min(w, 0.5) if sc < -1 else w
        mine = p["songs"].get(s["videoId"])
        if mine and mine["score"] < -0.3:
            w = 0.1
        out.append(round(w, 2))
    return out


def summary() -> str:
    """Aura ke prompt ke liye."""
    p = profile()
    top = top_artists(p)
    lines = []
    if top:
        lines.append("Singers they play most: " + ", ".join(f"{a['name']} ({a['plays']} plays)" for a in top)
                     + ". Use these for vague music requests; the counts are real, you may mention them.")
    most = sorted((s for s in p["songs"].values() if s["plays"] > 1 and s["score"] > 0), key=lambda s: -s["plays"])[:5]
    if most:
        lines.append("Songs they repeat: " + ", ".join(f"{core_title(s['title'])} ({s['plays']}x)" for s in most))
    skipped = [core_title(s["title"]) for s in p["songs"].values() if s["score"] < -0.6][:5]
    if skipped:
        lines.append("Songs they skipped: " + ", ".join(skipped))
    return "\n".join(lines)


async def recommend() -> dict:
    """🎁 Aaj ke chune hue gaane. Din mein ek baar banta hai (YouTube ki limit bachane ke liye zyada se zyada 2 search)."""
    from music import MusicError, search_songs
    day = clock.now().strftime("%Y-%m-%d")
    with _conn() as con:
        r = con.execute("SELECT day, data FROM daily_recs WHERE user_id=?", (uid(),)).fetchone()
    if r and r["day"] == day:
        return json.loads(r["data"])
    p = profile()
    top = top_artists(p, 6)
    if not top:
        return {"songs": [], "artists": []}
    rnd = random.Random(f"{uid()}:{day}")
    first = rnd.choices(top, [a["score"] for a in top])[0]
    rest = [a for a in top if a is not first]
    chosen = [first] + (rnd.choices(rest, [a["score"] for a in rest]) if rest else [])
    old = time.time() - 3 * 86400
    seen = {core_title(s["title"]) for s in p["songs"].values() if s["last_at"] > old or s["score"] < -0.3}
    lists, names = [], []
    for a in chosen:
        try:
            found, _ = await search_songs(q=f"{a['name']} best songs")
        except MusicError:
            continue
        except Exception as e:  # internet nahi
            print(f"[taste] search fail: {type(e).__name__}")
            continue
        fresh = []
        for s in found:
            c = core_title(s["title"])
            if c not in seen:
                seen.add(c)
                fresh.append(s)
        if fresh:
            names.append(a["name"])
            lists.append(fresh[:8])
    again = sorted((s for s in p["songs"].values() if s["score"] > 0.8 and s["last_at"] < old), key=lambda s: -s["score"])[:4]
    songs = [s for i in range(8) for one in lists for s in one[i:i + 1]]
    for i, s in enumerate(again):  # beech-beech mein purani pasand
        songs.insert(min(len(songs), 2 + 3 * i), {k: s[k] for k in ("videoId", "title", "channel", "thumbnail", "duration")})
    out = {"songs": songs, "artists": names}
    if lists:
        with _conn() as con:
            con.execute("INSERT OR REPLACE INTO daily_recs VALUES (?,?,?)", (uid(), day, json.dumps(out, ensure_ascii=False)))
    return out


SCHEMA = {"type": "ARRAY", "items": {"type": "OBJECT", "properties": {
    "n": {"type": "INTEGER"}, "singers": {"type": "ARRAY", "items": {"type": "STRING"}}}, "required": ["n", "singers"]}}


def label_songs() -> int:
    """Background: jin gaanon ke singer nahi pata, unke naam ek hi baar mein poochho."""
    global _labelled_at
    if time.time() - _labelled_at < LABEL_EVERY_SEC:
        return 0
    _labelled_at = time.time()
    with _conn() as con:
        rows = con.execute(
            """SELECT video_id, title, channel FROM plays WHERE IFNULL(kind, 'song')='song'
               AND video_id NOT IN (SELECT video_id FROM song_meta) GROUP BY video_id LIMIT 40""").fetchall()
    if not rows:
        return 0
    listing = "\n".join(f"{i}. {r['title']} [{r['channel']}]" for i, r in enumerate(rows))
    out = generate_json("For each YouTube music video below, give its SINGERS or band (max 3, common English spelling). Not actors, "
                        "lyricists, labels or channels. If you are not sure, give an empty list.\n" + listing, SCHEMA, temperature=0)
    got = {x["n"]: [str(a).strip()[:60] for a in x.get("singers") or [] if str(a).strip()][:3] for x in out or [] if isinstance(x, dict) and "n" in x}
    with _conn() as con:
        for i, r in enumerate(rows):
            if i in got:
                names = got[i] or guess_artists(r["title"], r["channel"])
                con.execute("INSERT OR REPLACE INTO song_meta VALUES (?,?)", (r["video_id"], json.dumps(names, ensure_ascii=False)))
    return len(got)


@router.get("/api/taste")
def api_taste():
    p = profile()
    most = sorted((s for s in p["songs"].values() if s["score"] > 0), key=lambda s: (-s["plays"], -s["score"]))[:5]
    keep = ("videoId", "title", "channel", "thumbnail", "duration", "plays", "liked")
    return {"artists": [{"name": a["name"], "plays": a["plays"]} for a in top_artists(p)],
            "songs": [{k: s[k] for k in keep} for s in most], "total": sum(s["plays"] for s in p["songs"].values())}


@router.delete("/api/taste")
def api_forget():
    """Sunne ki history mitao (favourites bhi isi se bante hain)."""
    with _conn() as con:
        n = con.execute("DELETE FROM plays WHERE user_id=?", (uid(),)).rowcount
        con.execute("DELETE FROM daily_recs WHERE user_id=?", (uid(),))
    return {"ok": True, "deleted": n}


@router.get("/api/recommend")
async def api_recommend():
    return await recommend()


init_taste()
