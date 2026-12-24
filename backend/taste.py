"""🎧 Pasand: kaunsa gaana / singer kitni baar suna, kya skip kiya → waise hi gaane aage.

Like dabana zaroori nahi: poora sunna bhi ek "haan" hai, 30 sec se pehle badalna ek "na".
Singer ka naam: pehle jaane-maane naam title mein, phir background mein Gemini se (sirf gaane ka title jaata hai, user ka naam nahi).
"""
import json
import random
import re
import time

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import clock
import lang
import likes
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
Hansraj Raghuwanshi|Anuradha Paudwal|Gulshan Kumar|Lucky Ali|Anup Jalota|Hariprasad Chaurasia|Anoushka Shankar""".replace("\n", "").split("|")
# 🌍 Har bhasha ke jaane-maane (chunne ke liye dikhte hain; YouTube search ka shabd → naam)
POPULAR: dict[str, list[str]] = {
    "hindi": ["Arijit Singh", "Shreya Ghoshal", "Atif Aslam", "Pritam", "A.R. Rahman", "KK", "Jubin Nautiyal", "Neha Kakkar", "Badshah",
              "Anuv Jain", "Kishore Kumar", "Lata Mangeshkar", "Sonu Nigam", "Diljit Dosanjh", "Darshan Raval", "Vishal Mishra"],
    "english": ["Taylor Swift", "Ed Sheeran", "The Weeknd", "Coldplay", "Adele", "Bruno Mars", "Billie Eilish", "Dua Lipa", "Imagine Dragons",
                "Lana Del Rey", "Justin Bieber", "Eminem"],
    "telugu": ["Sid Sriram", "S.P. Balasubrahmanyam", "Devi Sri Prasad", "Thaman S", "Anurag Kulkarni", "Mangli", "Ram Miriyala", "Haricharan",
               "Geetha Madhuri", "Chinmayi", "Ramana Gogula", "K.S. Chithra"],
    "tamil": ["Anirudh Ravichander", "A.R. Rahman", "Ilaiyaraaja", "Yuvan Shankar Raja", "Harris Jayaraj", "Sid Sriram", "Santhosh Narayanan",
              "Pradeep Kumar", "Chinmayi", "S.P. Balasubrahmanyam", "Hiphop Tamizha", "G.V. Prakash"],
    "malayalam": ["K.J. Yesudas", "K.S. Chithra", "Vineeth Sreenivasan", "Sithara Krishnakumar", "Hesham Abdul Wahab", "Sushin Shyam",
                  "M.G. Sreekumar", "Shahabaz Aman", "Job Kurian", "Vidhu Prathap", "Sujatha Mohan", "Dabzee"],
    "kannada": ["Vijay Prakash", "Sonu Nigam", "Rajesh Krishnan", "Dr. Rajkumar", "Arjun Janya", "Sanjith Hegde", "Raghu Dixit", "Chandan Shetty",
                "Shreya Ghoshal", "Anuradha Bhat"],
    "bengali": ["Anupam Roy", "Arijit Singh", "Rupam Islam", "Nachiketa", "Anjan Dutt", "Hemanta Mukherjee", "Iman Chakraborty", "Shreya Ghoshal",
                "Kishore Kumar", "Somlata"],
    "marathi": ["Ajay-Atul", "Avadhoot Gupte", "Swapnil Bandodkar", "Vaishali Samant", "Adarsh Shinde", "Suresh Wadkar", "Bela Shende", "Asha Bhosle"],
    "gujarati": ["Kirtidan Gadhvi", "Geeta Rabari", "Kinjal Dave", "Falguni Pathak", "Aditya Gadhvi", "Jignesh Kaviraj", "Osman Mir", "Parthiv Gohil"],
    "punjabi": ["Diljit Dosanjh", "AP Dhillon", "Karan Aujla", "Sidhu Moose Wala", "Shubh", "Amrinder Gill", "Ammy Virk", "Satinder Sartaaj",
                "Gurdas Maan", "Jasmine Sandlas"],
    "odia": ["Human Sagar", "Akshaya Mohanty", "Ira Mohanty", "Swayam Padhi", "Sona Mohapatra"],
    "assamese": ["Zubeen Garg", "Papon", "Bhupen Hazarika", "Joi Barua", "Kalpana Patowary"],
    "bhojpuri": ["Pawan Singh", "Khesari Lal Yadav", "Shilpi Raj", "Manoj Tiwari", "Sharda Sinha", "Dinesh Lal Yadav", "Kalpana Patowary"],
    "urdu": ["Atif Aslam", "Rahat Fateh Ali Khan", "Nusrat Fateh Ali Khan", "Ghulam Ali", "Abida Parveen", "Mehdi Hassan", "Ali Zafar", "Hasan Raheem"],
}
KNOWN = list(dict.fromkeys(KNOWN + [a for names in POPULAR.values() for a in names]))
PICK_SCORE = 5  # khud chuna hua singer = 5 poore gaanon ke barabar, aur purana nahi hota
MAX_ARTISTS = 50
_SHORT = {"KK", "King", "Shubh", "Divine", "Drake", "Jaani", "Mukesh", "BTS", "Adele", "Krsna"}  # aam shabd: poora hissa ho tabhi


def init_taste() -> None:
    with _conn() as con:
        # Gaane ki jaankari sab users ki saanjhi (isme kisi user ka kuch nahi)
        con.execute("CREATE TABLE IF NOT EXISTS song_meta (video_id TEXT PRIMARY KEY, artists TEXT NOT NULL)")
        con.execute("CREATE TABLE IF NOT EXISTS daily_recs (user_id INTEGER PRIMARY KEY, day TEXT NOT NULL, data TEXT NOT NULL)")
        con.execute("CREATE TABLE IF NOT EXISTS user_artists (user_id INTEGER NOT NULL, name TEXT NOT NULL, added_at REAL NOT NULL, PRIMARY KEY (user_id, name))")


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


# ---------- 🎤 Chune hue singer ----------

def picked_artists() -> list[str]:
    with _conn() as con:
        return [r["name"] for r in con.execute("SELECT name FROM user_artists WHERE user_id=? ORDER BY added_at DESC", (uid(),))]


def proper_name(name: str) -> str:
    """'arijit singh' → 'Arijit Singh' (jaane-maane naam ki sahi spelling), warna jaisa likha."""
    n = " ".join((name or "").split())[:60]
    return next((a for a in KNOWN if a.lower() == n.lower()), n.title() if n.islower() else n)


def pick_artist(name: str, on: bool) -> str:
    n = proper_name(name)
    with _conn() as con:
        if on:
            if con.execute("SELECT COUNT(*) FROM user_artists WHERE user_id=?", (uid(),)).fetchone()[0] >= MAX_ARTISTS:
                raise ValueError(f"You can pick up to {MAX_ARTISTS} artists.")
            con.execute("INSERT OR IGNORE INTO user_artists VALUES (?,?,?)", (uid(), n, time.time()))
        else:
            con.execute("DELETE FROM user_artists WHERE user_id=? AND name=? COLLATE NOCASE", (uid(), n))
    return n


# Yaadon ke shabd → YouTube par kya dhoondein
GENRES = {
    "ghazal": "best ghazals", "sufi": "best sufi songs", "qawwali": "best qawwali songs", "rap": "best {L} rap songs", "hip hop": "best {L} hip hop songs",
    "lofi": "lofi {L} songs", "lo-fi": "lofi {L} songs", "classical": "indian classical songs", "bhajan": "peaceful bhajan songs",
    "devotional": "peaceful {L} devotional songs", "rock": "best {L} rock songs", "90s": "90s {L} hit songs", "old songs": "old {L} classic songs",
    "retro": "old {L} classic songs", "k-pop": "best kpop songs", "kpop": "best kpop songs", "indie": "best {L} indie songs", "jazz": "best jazz songs",
    "edm": "best edm songs", "folk": "best {L} folk songs", "instrumental": "beautiful instrumental music", "punjabi": "best punjabi songs",
    "romantic": "best romantic {L} songs",
}


def from_memory() -> dict:
    """🧠 Aura ki yaadon se: jo singer / tarah ke gaane user ne khud bataye ("likes"), aur jo pasand nahi ("dislikes")."""
    from memory import list_facts
    out: dict = {"artists": [], "genres": [], "never": set()}
    for f in list_facts():
        text = f["content"].lower()
        names = [a for a in KNOWN if a not in _SHORT and re.search(rf"(?<!\w){re.escape(a.lower())}(?!\w)", text)]
        if f["category"] == "dislikes":
            out["never"].update(names)
        elif f["category"] == "likes":
            out["artists"] += [a for a in names if a not in out["artists"]]
            if re.search(r"song|music|listen|gaan|gana|sing", text):
                out["genres"] += [g for g in GENRES if re.search(rf"(?<!\w){re.escape(g)}s?(?!\w)", text) and g not in out["genres"]]
    out["artists"] = [a for a in out["artists"] if a not in out["never"]]
    return out


def profile() -> dict:
    """{songs: {video_id: {...}}, artists: {naam: {plays, score}}}"""
    now = time.time()
    with _conn() as con:
        rows = con.execute(
            """SELECT video_id, title, channel, thumbnail, duration, listened_sec, completed, started_at FROM plays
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
    for l in likes.liked_songs():  # bina bajaye like kiya ho tab bhi pasand hai
        s = songs.setdefault(l["videoId"], {**likes.as_song({"video_id": l["videoId"], **l}), "plays": 0, "score": 0.0, "last_at": 0.0,
                                            "artists": guess_artists(l["title"], l["channel"])})
        s["liked"] = True
    artists: dict[str, dict] = {}
    for s in songs.values():
        if s["liked"]:
            s["score"] = max(s["score"], 0) + 2
        for a in s["artists"]:
            x = artists.setdefault(a, {"plays": 0, "score": 0.0})
            x["plays"] += s["plays"]
            x["score"] += s["score"]
    for a in picked_artists():
        x = artists.setdefault(a, {"plays": 0, "score": 0.0})
        x["score"] = max(x["score"], 0) + PICK_SCORE
        x["picked"] = True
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
    mine = picked_artists()
    if mine:
        lines.append("Artists they chose as their favourites: " + ", ".join(mine[:12]))
    top = [a for a in top if a["plays"]]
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


def _taste_key(day: str) -> str:
    """Naya din, nayi bhasha ya singer ki pasand badli → naye gaane."""
    return f"{day}|{lang.song_word()}|{','.join(sorted(picked_artists()))}"


def _sources(p: dict, hints: dict) -> list[dict]:
    """Kahan se gaane laayein: {name, query, why, weight}. Wajah hamesha sach: suna / chuna / bataya."""
    out = []
    for a in top_artists(p, 8):
        if a["name"] in hints["never"]:
            continue
        why = f"you picked {a['name']}" if a.get("picked") else f"you play {a['name']}"
        out.append({"name": a["name"], "query": f"{a['name']} best songs", "why": why, "weight": a["score"]})
    have = {x["name"] for x in out}
    base = max((x["weight"] for x in out), default=2)
    out += [{"name": a, "query": f"{a} best songs", "why": f"you told me you like {a}", "weight": base / 2} for a in hints["artists"] if a not in have]
    out += [{"name": g, "query": GENRES[g].replace("{L}", lang.song_word()), "why": f"you told me you like {g}", "weight": base / 2} for g in hints["genres"]]
    return out


async def recommend() -> dict:
    """🎁 Aaj ke chune hue gaane: jo suna + jo singer chune + jo Aura ko bataya. Din mein ek baar banta hai
    (YouTube ki limit bachane ke liye zyada se zyada 2 search). why = "Because ..." mein dikhane ki wajah."""
    from music import MusicError, search_songs
    day = clock.now().strftime("%Y-%m-%d")
    key = _taste_key(day)
    with _conn() as con:
        r = con.execute("SELECT day, data FROM daily_recs WHERE user_id=?", (uid(),)).fetchone()
    if r and r["day"] == key:
        return json.loads(r["data"])
    p, hints = profile(), from_memory()
    src = _sources(p, hints)
    if not src:
        return {"songs": [], "artists": [], "why": []}
    rnd = random.Random(f"{uid()}:{key}")
    first = rnd.choices(src, [a["weight"] for a in src])[0]
    rest = [a for a in src if a is not first]
    chosen = [first] + (rnd.choices(rest, [a["weight"] for a in rest]) if rest else [])
    old = time.time() - 3 * 86400
    seen = {core_title(s["title"]) for s in p["songs"].values() if s["last_at"] > old or s["score"] < -0.3}
    lists, used, net_down = [], [], False  # net atka → aadhi list din bhar ke liye mat rakho
    for a in chosen:
        try:
            found, _ = await search_songs(q=a["query"], keep=True)
        except MusicError:
            continue
        except Exception as e:  # internet nahi
            print(f"[taste] search fail: {type(e).__name__}")
            net_down = True
            continue
        fresh = []
        for s in found:
            c = core_title(s["title"])
            if c not in seen and not set(guess_artists(s["title"], s.get("channel"))) & hints["never"]:
                seen.add(c)
                fresh.append(s)
        if fresh:
            used.append(a)
            lists.append(fresh[:8])
    again = sorted((s for s in p["songs"].values() if s["score"] > 0.8 and s["last_at"] < old), key=lambda s: -s["score"])[:4]
    songs = [s for i in range(8) for one in lists for s in one[i:i + 1]]
    for i, s in enumerate(again):  # beech-beech mein purani pasand
        songs.insert(min(len(songs), 2 + 3 * i), {k: s[k] for k in ("videoId", "title", "channel", "thumbnail", "duration")})
    out = {"songs": songs, "artists": [a["name"] for a in used], "why": [a["why"] for a in used]}
    if lists and not net_down:
        with _conn() as con:
            con.execute("INSERT OR REPLACE INTO daily_recs VALUES (?,?,?)", (uid(), key, json.dumps(out, ensure_ascii=False)))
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
    """Sunne ki history mitao. ❤️ playlist aur chune hue singer rehte hain."""
    with _conn() as con:
        n = con.execute("DELETE FROM plays WHERE user_id=?", (uid(),)).rowcount
        con.execute("DELETE FROM daily_recs WHERE user_id=?", (uid(),))
    return {"ok": True, "deleted": n}


# ---------- 🎤 Artists page ----------

class ArtistIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    on: bool = True


@router.get("/api/artists")
def api_artists():
    """Points: poora suna +10, like +20, 30 sec se pehle badla -7 (purane dheere-dheere kam), khud chuna +50."""
    p = profile()
    mine = [{"name": a, "picked": bool(v.get("picked")), "plays": v["plays"], "points": round(v["score"] * 10)}
            for a, v in p["artists"].items() if v.get("picked") or v["score"] > 0.05]
    mine.sort(key=lambda a: -a["points"])
    have = {a["name"] for a in mine}
    return {"mine": mine[:30], "suggest": [a for a in POPULAR.get(lang.song_word(), POPULAR["hindi"]) if a not in have]}


@router.put("/api/artists")
def api_pick_artist(body: ArtistIn):
    try:
        return {"ok": True, "name": pick_artist(body.name, body.on), "on": body.on}
    except ValueError as e:
        raise HTTPException(400, str(e))


@router.get("/api/artists/songs")
async def api_artist_songs(name: str):
    from music import MusicError, search_songs
    n = proper_name(name)
    if len(n) < 2:
        raise HTTPException(400, "Which artist?")
    p = profile()
    yours = sorted((s for s in p["songs"].values() if n in s["artists"] and s["score"] > 0), key=lambda s: -s["score"])[:10]
    keep = ("videoId", "title", "channel", "thumbnail", "duration")
    out = {"name": n, "picked": n in picked_artists(), "yours": [{k: s[k] for k in keep} for s in yours], "songs": [], "error": ""}
    try:
        out["songs"], _ = await search_songs(q=f"{n} best songs", keep=n in KNOWN)  # apna likha naam sab ki saanjhi list mein nahi
    except MusicError as e:
        out["error"] = e.message
    return out


@router.get("/api/recommend")
async def api_recommend():
    return await recommend()


init_taste()
