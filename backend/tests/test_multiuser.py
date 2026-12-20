"""👤 Step 1.6: ek user doosre ka data na dekh paaye + login/token + purane DB ka migration.
Chalao:  cd backend  →  .venv\\Scripts\\python -m pytest -q
(Koi Gemini / YouTube / Groq call nahi hoti.)
"""
import asyncio
import sqlite3
import time
import uuid
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient
from starlette.concurrency import run_in_threadpool
from starlette.websockets import WebSocketDisconnect

import daily
import db
import fun
import main
import memory
import recall
import users
import voicenotes

client = TestClient(main.app)


def make_user(name: str) -> int:
    with db._conn() as con:
        return con.execute(
            "INSERT INTO users (google_sub, email, name, created_at) VALUES (?,?,?,?)",
            (f"sub-{name}-{uuid.uuid4().hex}", f"{name}@example.com", name, time.time()),
        ).lastrowid


def auth(user_id: int) -> dict:
    return {"Authorization": f"Bearer {users.make_token(user_id)}"}


@contextmanager
def as_user(user_id: int):
    t = db.set_user(user_id)
    try:
        yield
    finally:
        db.reset_user(t)


@pytest.fixture(scope="module")
def ab():
    return make_user("asha"), make_user("bunty")


# ---------- Login / token ----------

def test_health_is_public():
    assert client.get("/api/health").status_code == 200


def test_api_needs_login():
    assert client.get("/api/memory").status_code == 401


def test_bad_tokens_rejected(ab):
    a, _ = ab
    good = users.make_token(a)
    user_s, exp_s, sig = good.split(".")
    for bad in [
        "garbage",
        f"{user_s}.{exp_s}.{sig[:-2]}xx",          # signature badla
        f"9999.{exp_s}.{sig}",                       # user_id badla
        users.make_token(a, days=-1),                # expired
        users.make_token(987654),                    # user hi nahi hai
    ]:
        r = client.get("/api/memory", headers={"Authorization": f"Bearer {bad}"})
        assert r.status_code == 401, bad


def test_token_in_query_for_audio_and_ws(ab):
    a, _ = ab
    assert client.get(f"/api/memory?token={users.make_token(a)}").status_code == 200


def test_me(ab):
    a, _ = ab
    r = client.get("/api/auth/me", headers=auth(a))
    assert r.json()["user"]["name"] == "asha"


def test_websocket_needs_login():
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/wake") as ws:
            ws.receive_json()


def test_user_reaches_threadpool(ab):
    """brain.think / transcribe thread mein chalte hain → wahan bhi sahi user hona chahiye."""
    a, _ = ab

    async def run():
        with as_user(a):
            return await run_in_threadpool(db.uid)

    assert asyncio.run(run()) == a


def test_no_user_fails_loudly():
    with pytest.raises(RuntimeError):
        memory.list_facts()


# ---------- Ek user ka data doosre ko na dikhe ----------

def test_facts_isolated(ab):
    a, b = ab
    with as_user(a):
        fid = memory.add_fact("profile", "Asha ko chai pasand hai")["id"]
    assert any(f["id"] == fid for f in client.get("/api/memory", headers=auth(a)).json()["facts"])
    assert not any(f["id"] == fid for f in client.get("/api/memory", headers=auth(b)).json()["facts"])
    assert client.delete(f"/api/memory/{fid}", headers=auth(b)).status_code == 404
    with as_user(a):
        assert any(f["id"] == fid for f in memory.list_facts())
        assert "chai" in memory.memory_context()
    with as_user(b):
        assert "chai" not in memory.memory_context()


def test_same_fact_text_for_two_users(ab):
    a, b = ab
    with as_user(a):
        r1 = memory.add_fact("likes", "Likes lofi")
    with as_user(b):
        r2 = memory.add_fact("likes", "Likes lofi")
    assert r1["id"] != r2["id"] and not r2["duplicate"]


def test_contacts_isolated(ab):
    a, b = ab
    r = client.post("/api/contacts", headers=auth(a), json={"name": "Mummy", "relation": "mother", "phone": "9876543210"})
    cid = r.json()["id"]
    assert client.get("/api/contacts", headers=auth(b)).json()["contacts"] == []
    assert client.delete(f"/api/contacts/{cid}", headers=auth(b)).status_code == 404
    assert client.post(f"/api/contacts/{cid}/called", headers=auth(b)).status_code == 404
    with as_user(b):
        assert memory.find_contact("mummy") is None
    with as_user(a):
        assert memory.find_contact("mummy")["id"] == cid


def test_plays_isolated(ab):
    a, b = ab
    song = {"videoId": "vid123", "title": "Asha ka gaana", "channel": "c", "thumbnail": "t", "duration": 200}
    pid = client.post("/api/plays", headers=auth(a), json=song).json()["id"]
    assert client.post(f"/api/plays/{pid}/like", headers=auth(b)).status_code == 404
    assert client.post(f"/api/plays/{pid}/finish", headers=auth(b), json={"listened": 200, "ended": True}).status_code == 404
    assert client.post(f"/api/plays/{pid}/like", headers=auth(a)).status_code == 200
    assert client.get("/api/plays/favourites", headers=auth(b)).json()["songs"] == []
    assert client.get("/api/plays/favourites", headers=auth(a)).json()["songs"][0]["videoId"] == "vid123"
    with as_user(b):
        assert "vid123" not in memory.recent_video_ids(10)
        assert memory.song_history("vid123").startswith("First time")


def test_sessions_isolated(ab, monkeypatch):
    a, b = ab
    monkeypatch.setattr(recall, "embed", lambda text: None)  # Gemini call nahi
    with db._conn() as con:
        sid = con.execute(
            "INSERT INTO sessions (source, started_at, ended_at, summary, topics, user_id) VALUES (?,?,?,?,?,?)",
            ("chat", time.time(), time.time(), "The user was nervous about the TCS interview.", "interview", a),
        ).lastrowid
        con.execute("INSERT INTO sessions_fts (rowid, summary, topics) VALUES (?,?,?)",
                    (sid, "The user was nervous about the TCS interview.", "interview"))
    assert client.get("/api/sessions", headers=auth(b)).json()["sessions"] == []
    assert client.delete(f"/api/sessions/{sid}", headers=auth(b)).status_code == 404
    with as_user(b):
        assert recall.search_sessions("interview") == []
        assert recall.recent_sessions(3) == []
    with as_user(a):
        assert len(recall.search_sessions("interview")) == 1


def test_voice_notes_isolated(ab):
    a, b = ab
    with db._conn() as con:
        nid = con.execute(
            "INSERT INTO voice_notes (from_name, occasion, file, transcript, created_at, user_id) VALUES (?,?,?,?,?,?)",
            ("Mummy", "sad", "missing.ogg", "beta khana kha lena", time.time(), a),
        ).lastrowid
    assert client.get("/api/voice-notes", headers=auth(b)).json()["notes"] == []
    assert client.get(f"/api/voice-notes/{nid}/audio", headers=auth(b)).status_code == 404
    assert client.delete(f"/api/voice-notes/{nid}", headers=auth(b)).status_code == 404
    with as_user(b):
        assert voicenotes.new_notes() == []
    with as_user(a):
        assert [n["id"] for n in voicenotes.new_notes()] == [nid]


def test_playlist_isolated(ab):
    a, b = ab
    with as_user(a):
        assert fun.save_imported([{"title": "Tum Hi Ho", "artist": "Arijit"}]) == 1
    assert client.get("/api/fun/playlist", headers=auth(b)).json()["songs"] == []
    client.delete("/api/fun/playlist", headers=auth(b))
    assert len(client.get("/api/fun/playlist", headers=auth(a)).json()["songs"]) == 1


def test_daily_runs_isolated(ab):
    a, b = ab
    with as_user(a):
        daily.mark_done("morning")
        assert daily.is_done("morning")
    with as_user(b):
        assert not daily.is_done("morning")


def test_chat_buffers_separate(ab):
    a, b = ab
    with as_user(a):
        recall.chat_add("hi from asha", "hello asha")
    with as_user(b):
        recall.chat_add("hi from bunty", "hello bunty")
    with db._conn() as con:
        first = {u: con.execute("SELECT text FROM chat_buffer WHERE user_id=? ORDER BY id", (u,)).fetchone()[0]
                 for u in (a, b)}
    assert first == {a: "hi from asha", b: "hi from bunty"}


# ---------- Google login (Google ka jawab mock) ----------

def test_google_login_owner_and_new_user(monkeypatch):
    def fake_verify(credential):
        return {"owner": {"sub": "g-owner", "email": "owner@example.com", "name": "Manas K"},
                "other": {"sub": "g-other", "email": "friend@example.com", "name": "Friend"}}[credential]
    monkeypatch.setattr(users, "_verify_google", fake_verify)

    r = client.post("/api/auth/google", json={"credential": "owner"})
    assert r.status_code == 200 and r.json()["user"]["id"] == db.OWNER_ID  # purana data isi ka
    again = client.post("/api/auth/google", json={"credential": "owner"}).json()["user"]["id"]
    assert again == db.OWNER_ID

    other = client.post("/api/auth/google", json={"credential": "other"}).json()
    assert other["user"]["id"] != db.OWNER_ID
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {other['token']}"})
    assert me.json()["user"]["email"] == "friend@example.com"


def test_google_token_wrong_audience_rejected(monkeypatch):
    class R:
        status_code = 200

        @staticmethod
        def json():
            return {"aud": "someone-else", "iss": "accounts.google.com", "email_verified": "true", "sub": "x"}
    monkeypatch.setattr(users.httpx, "get", lambda *a, **k: R())
    assert client.post("/api/auth/google", json={"credential": "x"}).status_code == 401


# ---------- Local mode (laptop, bina login) ----------

def test_local_mode_works_without_login(monkeypatch):
    monkeypatch.delenv("GOOGLE_CLIENT_ID")
    assert client.get("/api/auth/config").json()["mode"] == "local"
    assert client.get("/api/memory").status_code == 200
    assert client.get("/api/auth/me").json()["user"]["id"] == db.OWNER_ID


# ---------- Purane (single-user) DB ka migration ----------

def test_old_database_migrates_to_owner(tmp_path, monkeypatch):
    old = tmp_path / "old.db"
    con = sqlite3.connect(old)
    con.executescript("""
        CREATE TABLE facts (id INTEGER PRIMARY KEY, category TEXT, content TEXT, created_at REAL, updated_at REAL);
        INSERT INTO facts VALUES (1, 'profile', 'Name is Manas', 0, 0);
        CREATE TABLE daily_runs (day TEXT, kind TEXT, at REAL, PRIMARY KEY (day, kind));
        INSERT INTO daily_runs VALUES ('2026-12-12', 'morning', 0);
        CREATE TABLE imported_songs (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, artist TEXT,
                                     added_at REAL NOT NULL, play_count INTEGER NOT NULL DEFAULT 0);
        INSERT INTO imported_songs (title, added_at) VALUES ('Old song', 0);
    """)
    con.commit()
    con.close()
    monkeypatch.setattr(db, "DB_PATH", old)
    db.init_users()
    memory.init_db()
    recall.init_recall()
    voicenotes.init_voice()
    fun.init_fun()
    daily.init_daily()
    with db._conn() as c:
        assert c.execute("SELECT user_id FROM facts WHERE id=1").fetchone()[0] == db.OWNER_ID
        assert c.execute("SELECT user_id, day FROM daily_runs").fetchone()[:] == (db.OWNER_ID, "2026-12-12")
        assert c.execute("SELECT user_id FROM imported_songs").fetchone()[0] == db.OWNER_ID
    with as_user(db.OWNER_ID):
        assert [f["content"] for f in memory.list_facts()] == ["Name is Manas"]
