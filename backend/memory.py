import re
import time

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

# 🔒 Personal data: data/aura.db GitHub par nahi jaata. Har query sirf abhi wale user (uid) ki.
import clock
from db import _conn, add_user_col, uid

CATEGORIES = ["profile", "people", "likes", "dislikes", "goals", "events", "stories", "other"]
CATEGORY_LABEL = {
    "profile": "About the user",
    "people": "User's people (family, friends)",
    "likes": "Likes",
    "dislikes": "Dislikes",
    "goals": "Goals / dreams",
    "events": "Upcoming or important events",
    "stories": "Going on with people in their life (told to you in confidence)",
    "other": "Other",
}
MAX_IN_PROMPT = 80     # prompt mein zyada se zyada itni yaadein (sabse nayi pehle)
COMPLETE_RATIO = 0.8   # gaane ka itna hissa suna → "poora suna" maana jaayega
SKIP_SECONDS = 30      # isse kam suna → "skip kiya"

router = APIRouter()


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
        play_cols = {r["name"] for r in con.execute("PRAGMA table_info(plays)")}
        if "kind" not in play_cols:
            con.execute("ALTER TABLE plays ADD COLUMN kind TEXT DEFAULT 'song'")  # song / story / podcast
        if "liked" not in play_cols:
            con.execute("ALTER TABLE plays ADD COLUMN liked INTEGER DEFAULT 0")  # 👍 gesture / button
        # 🏠 Apne log: phone number sirf yahan (laptop par), Gemini ko kabhi nahi jaata
        con.execute(
            """CREATE TABLE IF NOT EXISTS contacts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                relation TEXT,
                phone TEXT NOT NULL,
                remind_days INTEGER NOT NULL DEFAULT 4,
                last_contact_at REAL,
                reminded_at REAL,
                created_at REAL NOT NULL
            )"""
        )
        # Step 4: events ki date + "kaisa gaya?" kab poocha (purani table mein naye column)
        cols = {r["name"] for r in con.execute("PRAGMA table_info(facts)")}
        if "due_date" not in cols:
            con.execute("ALTER TABLE facts ADD COLUMN due_date TEXT")
        if "checked_in_at" not in cols:
            con.execute("ALTER TABLE facts ADD COLUMN checked_in_at REAL")
        # 👤 Multi-user: har yaad / gaana / contact kisi ek user ka
        for t in ("facts", "plays", "contacts"):
            add_user_col(con, t)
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
            "SELECT id FROM facts WHERE user_id=? AND lower(content) = lower(?)", (uid(), content)
        ).fetchone()
        if row:
            con.execute("UPDATE facts SET updated_at=? WHERE id=?", (now, row["id"]))
            return {"ok": True, "id": row["id"], "duplicate": True}
        cur = con.execute(
            "INSERT INTO facts (category, content, created_at, updated_at, due_date, user_id) VALUES (?,?,?,?,?,?)",
            (category, content, now, now, due, uid()),
        )
        return {"ok": True, "id": cur.lastrowid, "duplicate": False}


def update_fact(fact_id: int, content: str, category: str | None = None, due_date: str | None = None) -> dict:
    """✏️ Memory page se yaad sudhaaro (text / category / date). Date badli → "kaisa gaya?" phir se poochha jaayega."""
    content = " ".join((content or "").split())
    if not content:
        return {"ok": False, "error": "Khaali yaad nahi ho sakti"}
    with _conn() as con:
        row = con.execute("SELECT category, due_date FROM facts WHERE id=? AND user_id=?", (fact_id, uid())).fetchone()
        if not row:
            return {"ok": False, "error": "Memory not found"}
        cat = category if category in CATEGORIES else row["category"]
        due = _valid_date(due_date) if due_date is not None else row["due_date"]
        if cat != "events":
            due = None
        reset = due != row["due_date"]
        con.execute(
            "UPDATE facts SET content=?, category=?, due_date=?, updated_at=?"
            + (", checked_in_at=NULL" if reset else "") + " WHERE id=? AND user_id=?",
            (content, cat, due, time.time(), fact_id, uid()),
        )
    return {"ok": True, "id": fact_id}


def forget_fact(fact_id: int) -> dict:
    with _conn() as con:
        cur = con.execute("DELETE FROM facts WHERE id=? AND user_id=?", (fact_id, uid()))
    return {"ok": cur.rowcount > 0, "id": fact_id}


def list_facts() -> list[dict]:
    with _conn() as con:
        rows = con.execute(
            "SELECT id, category, content, created_at, updated_at, due_date, checked_in_at FROM facts"
            " WHERE user_id=? ORDER BY updated_at DESC", (uid(),)
        ).fetchall()
    return [dict(r) for r in rows]


def now_text() -> str:
    # "Friday, 11 December 2026, 08:40 PM" → Aura ko aaj ka din/waqt pata rahe
    return clock.now().strftime("%A, %d %B %Y, %I:%M %p")  # user ke shehar ka waqt


def due_checkins() -> list[dict]:
    """Jin events ki date aa chuki hai aur jinke baare mein abhi tak poocha nahi."""
    # Event wale din subah hi "kaisa gaya?" poochna galat hoga → us din shaam 6 baje ke baad, ya agle din se
    now = clock.now()
    today = now.strftime("%Y-%m-%d")
    op = "<=" if now.hour >= 18 else "<"
    with _conn() as con:
        rows = con.execute(
            f"""SELECT id, content, due_date FROM facts
               WHERE user_id=? AND category='events' AND due_date IS NOT NULL AND due_date {op} ?
                 AND checked_in_at IS NULL
               ORDER BY due_date""",
            (uid(), today),
        ).fetchall()
    return [dict(r) for r in rows]


def mark_checked_in(fact_ids: list[int]) -> None:
    if not fact_ids:
        return
    with _conn() as con:
        u = uid()
        con.executemany("UPDATE facts SET checked_in_at=? WHERE id=? AND user_id=?", [(time.time(), i, u) for i in fact_ids])


def checkin_note(items: list[dict]) -> str:
    lines = "\n".join(f"  [#{c['id']}] {c['content']} (date: {c['due_date']})" for c in items)
    return (
        "DUE CHECK-INS (these events have happened; you haven't asked about them yet):\n" + lines +
        "\nAsk the user warmly how it went, in one short line. When they tell you, call forget on the old"
        " event #id and remember the outcome (category 'other' or 'goals'), e.g. 'Gave TCS interview on 12 Dec, felt good'."
    )


# ---------- 🏠 Apne log (contacts) ----------

def _days_ago(ts: float | None) -> str:
    if not ts:
        return "no contact logged yet"
    d = int((time.time() - ts) // 86400)
    return "today" if d == 0 else ("yesterday" if d == 1 else f"{d} days ago")


def list_contacts() -> list[dict]:
    with _conn() as con:
        rows = con.execute("SELECT * FROM contacts WHERE user_id=? ORDER BY name", (uid(),)).fetchall()
    return [dict(r) for r in rows]


def add_contact(name: str, relation: str | None, phone: str, remind_days: int = 4) -> dict:
    digits = re.sub(r"[^\d+]", "", phone or "")
    if not name.strip() or len(re.sub(r"\D", "", digits)) < 10:
        return {"ok": False, "error": "Naam aur sahi phone number (10+ digits) chahiye"}
    if not digits.startswith("+"):
        digits = "+91" + digits[-10:]  # India default
    with _conn() as con:
        cur = con.execute(
            "INSERT INTO contacts (name, relation, phone, remind_days, created_at, user_id) VALUES (?,?,?,?,?,?)",
            (name.strip(), (relation or "").strip() or None, digits, max(1, int(remind_days)), time.time(), uid()),
        )
    return {"ok": True, "id": cur.lastrowid}


def delete_contact(cid: int) -> bool:
    with _conn() as con:
        return con.execute("DELETE FROM contacts WHERE id=? AND user_id=?", (cid, uid())).rowcount > 0


def mark_contacted(cid: int) -> bool:
    with _conn() as con:
        return con.execute(
            "UPDATE contacts SET last_contact_at=? WHERE id=? AND user_id=?", (time.time(), cid, uid())
        ).rowcount > 0


# 👪 Ek hi rishte ke kai naam: "Mummy ko call karo" → jo contact "Maa" ya rishta "Mother" se save hai
# (mama = mamaji / maternal uncle, isliye maa wale group mein nahi)
_RELATION_GROUPS = {
    "mother": ["mother", "mom", "mummy", "mumma", "mummi", "mammi", "maa", "ma", "amma", "ammi", "mata", "mataji",
               "maiya", "aai", "माँ", "मां", "मम्मी", "अम्मी", "माता"],
    "father": ["father", "dad", "daddy", "papa", "pappa", "papaji", "pitaji", "abbu", "abba", "baba", "bauji",
               "पापा", "पिताजी", "अब्बू", "बाबा"],
    "brother": ["brother", "bro", "bhai", "bhaiya", "bhaiyya", "bhaisahab", "भाई", "भैया"],
    "sister": ["sister", "sis", "didi", "behen", "bahen", "behan", "दीदी", "बहन"],
    "grandmother": ["grandmother", "grandma", "dadi", "nani", "दादी", "नानी"],
    "grandfather": ["grandfather", "grandpa", "dada", "nana", "दादा", "नाना"],
    "wife": ["wife", "patni", "biwi", "पत्नी"],
    "husband": ["husband", "pati", "पति"],
}
_CANON = {w: g for g, ws in _RELATION_GROUPS.items() for w in ws}
_FILLER = {"ko", "se", "ka", "ki", "ke", "ji", "call", "karo", "kar", "do", "lagao", "phone", "meri", "mere", "my",
           "को", "से", "जी"}


def _canon(text: str) -> str:
    words = [w for w in (text or "").lower().replace(",", " ").split() if w not in _FILLER]
    one = " ".join(words)
    return _CANON.get(one, one)


def find_contact(name: str) -> dict | None:
    """'mummy' / 'Mummy ko' / 'maa' / 'puneet' → contact (naam ya rishte se; maa = mummy = mother)."""
    q = _canon(name)
    if not q:
        return None
    best = None
    for c in list_contacts():
        keys = [_canon(c["name"])] + ([_canon(c["relation"])] if c.get("relation") else [])
        if any(k == q for k in keys):
            return c
        if len(q) >= 3 and any(len(k) >= 3 and (k in q or q in k) for k in keys):
            best = best or c
    return best


def public_contact(c: dict) -> dict:
    """Browser ke liye (number ke saath, kyunki button wahin dabega)."""
    return {"id": c["id"], "name": c["name"], "relation": c.get("relation"), "phone": c["phone"]}


def contacts_context() -> str:
    """Aura ke prompt ke liye: naam + rishta + aakhri baat. Phone number NAHI."""
    cs = list_contacts()
    if not cs:
        return ""
    lines = [f"  - {c['name']}" + (f" ({c['relation']})" if c.get("relation") else "")
             + f": last talked {_days_ago(c.get('last_contact_at'))}" for c in cs]
    return "USER'S PEOPLE YOU CAN HELP THEM CALL:\n" + "\n".join(lines)


def due_calls() -> list[dict]:
    """Jinse 'remind_days' se zyada din baat nahi hui, aur aaj abhi tak yaad nahi dilaya."""
    now = time.time()
    today_start = clock.day_start_ts()
    out = []
    for c in list_contacts():
        since = c.get("last_contact_at") or c["created_at"]
        if now - since >= c["remind_days"] * 86400 and (c.get("reminded_at") or 0) < today_start:
            out.append(c)
    return out


def mark_reminded(ids: list[int]) -> None:
    if ids:
        with _conn() as con:
            u = uid()
            con.executemany("UPDATE contacts SET reminded_at=? WHERE id=? AND user_id=?", [(time.time(), i, u) for i in ids])


def call_note(items: list[dict]) -> str:
    lines = "\n".join(
        f"  - {c['name']}" + (f" ({c['relation']})" if c.get("relation") else "")
        + f": last talked {_days_ago(c.get('last_contact_at'))}" for c in items
    )
    return (
        "CALL REMINDERS (the user hasn't talked to these people for a while):\n" + lines +
        "\nGently suggest calling one of them, in one short caring line (not pushy). If they agree, use call_contact."
    )


# ---------- 🎵 Plays (gaanon ki yaadein) ----------

def log_play(song: dict, mood: str | None, query: str | None, source: str, context: str | None) -> int:
    with _conn() as con:
        cur = con.execute(
            """INSERT INTO plays (video_id, title, channel, thumbnail, duration, mood, query, source,
                                  context, started_at, kind, user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                song["videoId"], song["title"], song.get("channel"), song.get("thumbnail"),
                song.get("duration"), mood, query, source, (context or "")[:300] or None, time.time(),
                song.get("kind") or "song", uid(),
            ),
        )
        return cur.lastrowid


def finish_play(play_id: int, listened_sec: float, ended: bool) -> dict:
    with _conn() as con:
        row = con.execute("SELECT duration FROM plays WHERE id=? AND user_id=?", (play_id, uid())).fetchone()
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
            "SELECT video_id FROM plays WHERE user_id=? ORDER BY started_at DESC LIMIT ?", (uid(), n)
        ).fetchall()
    return [r["video_id"] for r in rows]


def favourite_songs(n: int) -> list[dict]:
    """👍 Like kiye gaane + jo sabse zyada baar POORE sune gaye (skip wale nahi)."""
    with _conn() as con:
        rows = con.execute(
            """SELECT video_id, title, channel, thumbnail, duration,
                      SUM(IFNULL(completed, 0) = 1) AS full_listens, MAX(IFNULL(liked, 0)) AS is_liked,
                      MAX(started_at) AS last_at
               FROM plays WHERE user_id=? AND IFNULL(kind, 'song') = 'song' GROUP BY video_id
               HAVING full_listens >= 1 OR is_liked = 1
               ORDER BY is_liked DESC, full_listens DESC, last_at DESC LIMIT ?""",
            (uid(), n),
        ).fetchall()
    return [
        {"videoId": r["video_id"], "title": r["title"], "channel": r["channel"],
         "thumbnail": r["thumbnail"], "duration": r["duration"], "fullListens": r["full_listens"],
         "liked": bool(r["is_liked"])}
        for r in rows
    ]


def recent_songs(n: int) -> list[dict]:
    """🕘 Haal mein baje gaane (har gaana ek baar, naya pehle)."""
    with _conn() as con:
        rows = con.execute(
            """SELECT video_id, title, channel, thumbnail, duration, MAX(started_at) AS last_at, MAX(IFNULL(liked, 0)) AS liked
               FROM plays WHERE user_id=? AND IFNULL(kind, 'song') = 'song'
               GROUP BY video_id ORDER BY last_at DESC LIMIT ?""",
            (uid(), n),
        ).fetchall()
    return [{"videoId": r["video_id"], "title": r["title"], "channel": r["channel"], "thumbnail": r["thumbnail"],
             "duration": r["duration"], "liked": bool(r["liked"])} for r in rows]


def song_history(video_id: str, exclude_play_id: int | None = None) -> str:
    """Aura ke liye: is gaane ki purani yaadein (Music-Memory link)."""
    with _conn() as con:
        rows = con.execute(
            """SELECT started_at, mood, context, completed FROM plays
               WHERE user_id=? AND video_id=? AND id != ? ORDER BY started_at DESC""",
            (uid(), video_id, exclude_play_id or -1),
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
            "SELECT title, mood, started_at FROM plays WHERE user_id=? ORDER BY started_at DESC LIMIT 5", (uid(),)
        ).fetchall()
    lines = []
    if favs:
        lines.append("Favourite songs (listened fully most often):")
        lines.extend(f"  - {f['title']} ({f['fullListens']}x" + (", 👍 liked" if f["liked"] else "") + ")" for f in favs)
    if recent:
        lines.append("Recently played:")
        lines.extend(f"  - {r['title']} ({r['mood'] or '-'}, {_when(r['started_at'])})" for r in recent)
    import taste  # yahan, kyunki taste ko db pehle chahiye
    if t := taste.summary():
        lines.append(t)
    return "\n".join(lines) or "(No songs played yet.)"


def person_notes(name: str, n: int = 25) -> list[str]:
    """👤 Ek insaan ke baare mein sab yaadein (80 wali seema ke bahar wali bhi)."""
    q = _canon(name)
    c = find_contact(name) if q else None
    names = {x for x in (q, (name or "").strip().lower(), c["name"].lower() if c else "", (c.get("relation") or "").lower() if c else "") if len(x) >= 3}
    return [f"[#{f['id']}] {f['content']} (saved {_when(f['created_at'])})" for f in list_facts()
            if any(re.search(rf"(?<!\w){re.escape(x)}(?!\w)", f["content"].lower()) for x in names)][:n]


def find_facts(query: str, n: int = 8) -> list[str]:
    """🔎 Sab yaadon mein shabd se dhoondho (80 wali seema ke bahar wali bhi)."""
    words = {w for w in re.findall(r"\w{4,}", (query or "").lower())}
    hits = [(sum(w in f["content"].lower() for w in words), f) for f in list_facts()]
    return [f"Saved fact: {f['content']}" for k, f in sorted(hits, key=lambda x: -x[0]) if k][:n]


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


class FactIn(BaseModel):
    content: str
    category: str = "other"
    due_date: str | None = None


@router.post("/api/memory")
def api_add(body: FactIn):
    """✍️ Khud se yaad jodo (Memory page)."""
    res = add_fact(body.category, body.content, body.due_date)
    if not res["ok"]:
        raise HTTPException(400, res["error"])
    return res


class FactEdit(BaseModel):
    content: str
    category: str | None = None
    due_date: str | None = None  # "" = date hatao


@router.patch("/api/memory/{fact_id}")
def api_edit(fact_id: int, body: FactEdit):
    res = update_fact(fact_id, body.content, body.category, body.due_date)
    if not res["ok"]:
        raise HTTPException(404 if "not found" in res["error"] else 400, res["error"])
    return res


@router.delete("/api/memory/{fact_id}")
def api_delete(fact_id: int):
    res = forget_fact(fact_id)
    if not res["ok"]:
        raise HTTPException(404, "Memory not found")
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
        raise HTTPException(404, "Play not found")
    return res


class ContactIn(BaseModel):
    name: str
    relation: str | None = None
    phone: str
    remind_days: int = 4


@router.get("/api/contacts")
def api_contacts():
    cs = list_contacts()
    for c in cs:
        c["last_talked"] = _days_ago(c.get("last_contact_at"))
    return {"contacts": cs}


@router.post("/api/contacts")
def api_add_contact(body: ContactIn):
    res = add_contact(body.name, body.relation, body.phone, body.remind_days)
    if not res["ok"]:
        raise HTTPException(400, res["error"])
    return res


@router.delete("/api/contacts/{cid}")
def api_delete_contact(cid: int):
    if not delete_contact(cid):
        raise HTTPException(404, "Contact not found")
    return {"ok": True}


@router.post("/api/contacts/{cid}/called")
def api_called(cid: int):
    # Call/WhatsApp button dabaya → aakhri baat ka time update
    if not mark_contacted(cid):
        raise HTTPException(404, "Contact not found")
    return {"ok": True}


def like_play(play_id: int) -> dict | None:
    """👍 Ye gaana pasand aaya → favourites mein (title wapas, taaki screen par dikha sakein)."""
    with _conn() as con:
        con.execute("UPDATE plays SET liked=1 WHERE id=? AND user_id=?", (play_id, uid()))
        r = con.execute("SELECT title FROM plays WHERE id=? AND user_id=?", (play_id, uid())).fetchone()
    return dict(r) if r else None


@router.post("/api/plays/{play_id}/like")
def api_like(play_id: int):
    r = like_play(play_id)
    if not r:
        raise HTTPException(404, "Song not found")
    print(f"[music] 👍 liked: {r['title']}")
    return {"ok": True, "title": r["title"]}


@router.get("/api/plays/recent")
def api_recent(limit: int = 30):
    return {"songs": recent_songs(max(1, min(limit, 100)))}


@router.get("/api/plays/favourites")
def api_favourites():
    return {"songs": favourite_songs(20)}


init_db()
