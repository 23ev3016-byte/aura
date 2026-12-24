"""😊 Moods: har mood ka apna page: taiyaar playlists, us mood ke singer, aur user ke apne gaane.

Search ke shabd FIX hain, isliye ek list 7 din tak sab users ke kaam aati hai (YouTube ki limit bachti hai).
{L} = user ki bhasha (lang.py).
"""
import re

from fastapi import APIRouter, HTTPException

import lang
import taste
from db import _conn, uid
from likes import as_song
from music import MusicError, peek, search_songs

router = APIRouter()

# plays.mood ke naam (camera / baatcheet) → kaunse mood page mein "tumhare gaane"
MOODS: dict[str, dict] = {
    "happy": {"name": "Happy", "sub": "Good mood songs", "bg": ["#ff8a3d", "#ff4d8d"], "from": ("happy", "surprise"), "lists": [
        ("Feel-good hits", "happy {L} songs"), ("Fresh and new", "latest feel good {L} songs"),
        ("Sing along", "{L} sing along hit songs"), ("Golden smiles", "old happy {L} classic songs")]},
    "chill": {"name": "Chill", "sub": "Slow down a bit", "bg": ["#2f7bff", "#6ad1c9"], "from": ("neutral", "contempt"), "lists": [
        ("Lofi evening", "lofi {L} chill songs"), ("Acoustic", "acoustic unplugged {L} songs"),
        ("Rainy window", "{L} rain songs soft"), ("Indie finds", "{L} indie songs")]},
    "love": {"name": "Romance", "sub": "Love songs", "bg": ["#d6246e", "#7a2bd9"], "from": (), "lists": [
        ("Love right now", "latest romantic {L} songs"), ("Forever classics", "old romantic {L} songs"),
        ("Soft and close", "soft romantic {L} duet songs"), ("Long distance", "miss you {L} love songs")]},
    "comfort": {"name": "Comfort", "sub": "When it's heavy", "bg": ["#4b3fa8", "#8f6bd6"], "from": ("sad", "fear"), "lists": [
        ("Hold on", "soothing comforting {L} songs"), ("Let it out", "emotional sad {L} songs"),
        ("Tomorrow is new", "hopeful inspiring {L} songs"), ("Missing home", "{L} songs about mother and home")]},
    "calm": {"name": "Cool down", "sub": "Angry or tense", "bg": ["#0f766e", "#7dd3fc"], "from": ("angry", "disgust"), "lists": [
        ("Breathe", "calm relaxing {L} songs"), ("Flute and strings", "relaxing indian flute instrumental"),
        ("Sufi peace", "peaceful sufi {L} songs"), ("Let it burn", "{L} rock songs")]},
    "party": {"name": "Party", "sub": "Turn it up", "bg": ["#ff2e63", "#ff9f1c"], "from": (), "lists": [
        ("Dance floor", "{L} dance party songs"), ("Wedding night", "{L} wedding dance songs"),
        ("Bhangra", "punjabi bhangra party songs"), ("New bangers", "latest {L} dance songs")]},
    "focus": {"name": "Focus", "sub": "Study and work", "bg": ["#1e3a8a", "#22a06b"], "from": (), "lists": [
        ("No words", "instrumental focus music study"), ("Lofi study", "{L} lofi study music"),
        ("Piano", "calm piano music for studying"), ("Sitar and flute", "indian classical instrumental study music")]},
    "workout": {"name": "Workout", "sub": "Gym energy", "bg": ["#b91c1c", "#f97316"], "from": (), "lists": [
        ("Push harder", "gym motivation {L} songs"), ("Run", "{L} high energy running songs"),
        ("Rap power", "{L} rap motivational songs"), ("Punjabi pump", "punjabi gym songs")]},
    "sleep": {"name": "Sleep", "sub": "Soft and slow", "bg": ["#0f172a", "#6366f1"], "from": (), "lists": [
        ("Lullabies", "soft {L} lullaby songs"), ("Night lofi", "{L} sleep lofi songs"),
        ("Just rain", "soft rain piano sleep music"), ("Slow voices", "slow soft {L} night songs")]},
    "travel": {"name": "Road trip", "sub": "Windows down", "bg": ["#0369a1", "#facc15"], "from": (), "lists": [
        ("On the road", "{L} road trip travel songs"), ("Mountains", "{L} mountain travel songs"),
        ("With friends", "{L} friendship songs"), ("Night drive", "{L} night drive songs")]},
    "devotional": {"name": "Devotional", "sub": "Bhajan and calm", "bg": ["#c2410c", "#f2b84b"], "from": (), "lists": [
        ("Morning", "morning {L} bhajan devotional songs"), ("Peaceful", "peaceful {L} devotional songs"),
        ("Mantras", "peaceful mantra chanting short"), ("Sufi and qawwali", "sufi qawwali songs")]},
    "throwback": {"name": "Throwback", "sub": "Old is gold", "bg": ["#a16207", "#e0a11b"], "from": (), "lists": [
        ("The 90s", "90s {L} hit songs"), ("The 2000s", "2000s {L} hit songs"),
        ("Black and white", "1960s {L} classic songs"), ("Ghazals", "best ghazals {L}")]},
}
# Hindi: mood ke hisaab se. Baaki bhashaon mein us bhasha ke pasandida (taste.POPULAR)
HINDI_ARTISTS = {
    "happy": ["Neha Kakkar", "Pritam", "Vishal Dadlani", "Benny Dayal", "Shankar Mahadevan", "Kishore Kumar"],
    "chill": ["Anuv Jain", "Prateek Kuhad", "Aditya Rikhari", "Mohit Chauhan", "Ritviz", "The Local Train"],
    "love": ["Arijit Singh", "Shreya Ghoshal", "Atif Aslam", "Armaan Malik", "Darshan Raval", "Kumar Sanu"],
    "comfort": ["Arijit Singh", "KK", "Vishal Mishra", "Papon", "Jubin Nautiyal", "Lucky Ali"],
    "calm": ["A.R. Rahman", "Kailash Kher", "Rahat Fateh Ali Khan", "Papon", "Hariharan", "Mohit Chauhan"],
    "party": ["Badshah", "Yo Yo Honey Singh", "Neha Kakkar", "Diljit Dosanjh", "Guru Randhawa", "Pritam"],
    "focus": ["A.R. Rahman", "Ritviz", "Anoushka Shankar", "Hariprasad Chaurasia", "Prateek Kuhad", "Nucleya"],
    "workout": ["Raftaar", "Divine", "Badshah", "Karan Aujla", "MC Stan", "Sidhu Moose Wala"],
    "sleep": ["Shreya Ghoshal", "Lata Mangeshkar", "Prateek Kuhad", "Anuv Jain", "Papon", "Jagjit Singh"],
    "travel": ["The Local Train", "Mohit Chauhan", "A.R. Rahman", "Lucky Ali", "KK", "Pritam"],
    "devotional": ["Hansraj Raghuwanshi", "Anuradha Paudwal", "Jubin Nautiyal", "Gulshan Kumar", "Kailash Kher", "Anup Jalota"],
    "throwback": ["Kishore Kumar", "Lata Mangeshkar", "Mohammed Rafi", "Kumar Sanu", "Alka Yagnik", "Asha Bhosle"],
}


# Playlist mein asli gaane: remix / slowed / cover tabhi jab list hi waisi ho
JUNK = re.compile(r"\b(slowed|reverb|dj|remix|8d|cover|karaoke|status|ringtone|reaction|bass boosted|shorts|teaser|trailer|mix)\b", re.I)


def _query(template: str) -> str:
    return template.replace("{L}", lang.song_word())


def _artists(mood: str) -> list[dict]:
    pool = HINDI_ARTISTS[mood] if lang.song_word() == "hindi" else taste.POPULAR.get(lang.song_word(), [])
    score = {a: v["score"] for a, v in taste.profile()["artists"].items()}
    picked = set(taste.picked_artists())
    # Jo user ko pasand hain woh aage
    order = sorted(pool, key=lambda a: -(score.get(a, 0) if score.get(a, 0) > 0 else 0))
    return [{"name": a, "picked": a in picked} for a in order[:8]]


def _yours(moods: tuple) -> list[dict]:
    """User ne is mood mein jo poora suna / like kiya (baar-baar badla hua nahi)."""
    if not moods:
        return []
    with _conn() as con:
        rows = con.execute(
            f"""SELECT video_id, title, channel, thumbnail, MAX(duration) AS duration, SUM(IFNULL(completed, 0)) AS full FROM plays
                WHERE user_id=? AND IFNULL(kind, 'song')='song' AND mood IN ({','.join('?' * len(moods))})
                GROUP BY video_id HAVING full > 0 ORDER BY full DESC, MAX(started_at) DESC LIMIT 12""", (uid(), *moods)).fetchall()
    return [as_song(r) for r in rows]


@router.get("/api/moods")
def api_moods():
    return {"moods": [{"id": k, "name": m["name"], "sub": m["sub"], "bg": m["bg"]} for k, m in MOODS.items()]}


@router.get("/api/moods/{mood}")
def api_mood(mood: str):
    m = MOODS.get(mood)
    if not m:
        raise HTTPException(404, "Mood not found")
    lists = []
    for i, (name, q) in enumerate(m["lists"]):
        ready = peek(_query(q)) or []  # pehle se rakha hua ho to cover dikhao; nahi to search yahan nahi karte
        lists.append({"n": i, "name": name, "query": _query(q), "covers": [s["thumbnail"] for s in [x for x in ready if not JUNK.search(x["title"])][:4]]})
    return {"id": mood, "name": m["name"], "sub": m["sub"], "bg": m["bg"], "lists": lists, "artists": _artists(mood), "yours": _yours(m["from"])}


@router.get("/api/moods/{mood}/lists/{n}")
async def api_list(mood: str, n: int):
    m = MOODS.get(mood)
    if not m or not 0 <= n < len(m["lists"]):
        raise HTTPException(404, "Playlist not found")
    q = _query(m["lists"][n][1])
    try:
        songs, _ = await search_songs(q=q, keep=True)
    except MusicError as e:
        raise HTTPException(e.status, e.message)
    clean = [s for s in songs if not JUNK.search(s["title"])]
    songs = clean if len(clean) >= 5 and "lofi" not in q else songs
    # Pasand ke singer upar, baaki YouTube ke order mein; jo baar-baar badla woh hata do
    w = taste.weights(songs)
    ranked = [s for _, _, s in sorted((-x, i, s) for i, (x, s) in enumerate(zip(w, songs)) if x > 0.2)]
    return {"name": m["lists"][n][0], "query": q, "songs": ranked}
