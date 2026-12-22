"""🌍 Public link: koi bhi apna Aura banaye — par apna hi data dekhe, limits mein rahe, aur khud ko poora mita sake.
Chalao:  cd backend  →  .venv\\Scripts\\python -m pytest -q
(Koi Gemini / YouTube / Groq call nahi hoti.)
"""
import asyncio

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import db
import main
import memory
import music
import privacy
import quota
import users
import voicenotes
import wake_voice

client = TestClient(main.app)


@pytest.fixture(autouse=True)
def public_mode(monkeypatch):
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    monkeypatch.setenv("ACCESS_CODE", "owner-code")
    monkeypatch.setenv("PUBLIC_SIGNUP", "1")
    users._signups.clear()
    users._fails.clear()
    yield


def signup(name="Riya", ip="9.9.9.9"):
    r = client.post("/api/auth/guest", json={"name": name, "agree": True, "adult": True}, headers={"host": "x.trycloudflare.com", "cf-connecting-ip": ip})
    assert r.status_code == 200, r.text
    return r.json()["user"]["id"], {"Authorization": f"Bearer {r.json()['token']}"}


def test_config_shows_signup():
    cfg = client.get("/api/auth/config").json()
    assert cfg == {"mode": "code", "client_id": None, "signup": True, "code_login": True}


def test_signup_off_by_default(monkeypatch):
    monkeypatch.delenv("PUBLIC_SIGNUP")
    assert client.post("/api/auth/guest", json={"name": "X", "agree": True, "adult": True}).status_code == 400


def test_signup_needs_name_and_privacy_yes():
    assert client.post("/api/auth/guest", json={"name": "  ", "agree": True, "adult": True}).status_code == 400
    assert client.post("/api/auth/guest", json={"name": "Riya", "agree": False}).status_code == 400


def test_new_user_is_separate_from_owner():
    with db._conn() as con:
        con.execute("INSERT INTO facts (category, content, created_at, updated_at, user_id) VALUES"
                    " ('people','Owner secret: best friend Puneet',1,1,?)", (db.OWNER_ID,))
    new_id, h = signup("riya")
    assert new_id != db.OWNER_ID
    facts = client.get("/api/memory", headers=h).json()
    text = str(facts)
    assert "Puneet" not in text
    assert "Riya" in text  # naam yaad hai (bada akshar)
    assert client.get("/api/auth/me", headers=h).json()["user"]["name"] == "riya"


def test_signup_limit_per_ip(monkeypatch):
    monkeypatch.setenv("SIGNUP_PER_IP", "2")
    signup("a", ip="5.5.5.5")
    signup("b", ip="5.5.5.5")
    r = client.post("/api/auth/guest", json={"name": "c", "agree": True, "adult": True}, headers={"host": "x.trycloudflare.com", "cf-connecting-ip": "5.5.5.5"})
    assert r.status_code == 429
    signup("d", ip="6.6.6.6")  # doosra network chalega


def test_max_users(monkeypatch):
    with db._conn() as con:
        total = con.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    monkeypatch.setenv("MAX_USERS", str(total))
    r = client.post("/api/auth/guest", json={"name": "z", "agree": True, "adult": True})
    assert r.status_code == 503


def test_chat_limit(monkeypatch):
    monkeypatch.setenv("QUOTA_CHAT", "2")
    monkeypatch.setattr(main, "think", lambda *a, **k: {"reply": "hi", "play_music": False, "song_query": "",
                                                        "mood": "neutral", "language": "hinglish"})
    _, h = signup("c1")
    assert client.post("/api/chat", json={"text": "hello", "no_music": True}, headers=h).status_code == 200
    assert client.post("/api/chat", json={"text": "hello", "no_music": True}, headers=h).status_code == 200
    r = client.post("/api/chat", json={"text": "hello", "no_music": True}, headers=h)
    assert r.status_code == 429 and "limit" in r.json()["detail"]


def test_crisis_still_gets_helpline_after_limit(monkeypatch):
    monkeypatch.setenv("QUOTA_CHAT", "0")
    _, h = signup("c2")
    r = client.post("/api/chat", json={"text": "mujhe mar jaana hai"}, headers=h)
    assert r.status_code == 200
    j = r.json()
    assert j["crisis"] is True and "14416" in j["helpline"] and j["play_music"] is False


def test_owner_has_no_limit(monkeypatch):
    monkeypatch.setenv("QUOTA_TTS", "0")
    t = db.set_user(db.OWNER_ID)
    try:
        assert quota.take("tts") is True
    finally:
        db.reset_user(t)


def test_youtube_limit_counts_only_new_searches(monkeypatch):
    monkeypatch.setenv("QUOTA_YOUTUBE", "1")
    monkeypatch.setattr(music, "YOUTUBE_API_KEY", "k")
    calls = []

    class R:
        status_code = 200

        def __init__(self, data):
            self._d = data

        def json(self):
            return self._d

    class C:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, params=None):
            calls.append(url)
            if "search" in url:
                return R({"items": [{"id": {"videoId": "v1"}, "snippet": {"title": "Song", "channelTitle": "c",
                                                                          "thumbnails": {"medium": {"url": "u"}}}}]})
            return R({"items": [{"id": "v1", "contentDetails": {"duration": "PT3M"}}]})

    monkeypatch.setattr(music.httpx, "AsyncClient", C)
    uid_new, _ = signup("yt")
    t = db.set_user(uid_new)
    try:
        asyncio.run(music.search_songs(q="unique query one"))
        asyncio.run(music.search_songs(q="unique query one"))  # cache → ginti nahi
        with pytest.raises(music.MusicError) as e:
            asyncio.run(music.search_songs(q="unique query two"))
        assert e.value.status == 429
    finally:
        db.reset_user(t)
    assert len([c for c in calls if "search" in c]) == 1


def test_live_limit(monkeypatch):
    monkeypatch.setenv("QUOTA_LIVE", "0")
    _, h = signup("lv")
    token = h["Authorization"].split()[1]
    with client.websocket_connect(f"/ws/live?token={token}") as ws:
        msg = ws.receive_json()
        assert msg["type"] == "error" and "limit" in msg["message"]
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()


def test_usage_endpoint():
    _, h = signup("us")
    u = client.get("/api/usage", headers=h).json()
    assert u["chat"]["limit"] == quota.limit("chat") and u["chat"]["used"] == 0


def test_delete_account_removes_everything(tmp_path, monkeypatch):
    monkeypatch.setattr(privacy, "VOICE_DIR", tmp_path)
    monkeypatch.setattr(wake_voice, "WAKE_DIR", tmp_path)
    new_id, h = signup("del")
    (tmp_path / "note1.webm").write_bytes(b"x")
    wake_voice.model_path(new_id).write_bytes(b"m")
    t = db.set_user(new_id)
    try:
        memory.add_fact("likes", "Likes rain")
        with db._conn() as con:
            con.execute("INSERT INTO contacts (name, relation, phone, created_at, user_id) VALUES ('Maa','Mother','1',1,?)",
                        (new_id,))
            con.execute("INSERT INTO voice_notes (from_name, occasion, file, created_at, user_id) VALUES ('Maa','anytime','note1.webm',1,?)",
                        (new_id,))
        quota.take("chat")
    finally:
        db.reset_user(t)
    assert client.post("/api/privacy/delete-account", headers=h).status_code == 400  # confirm chahiye
    r = client.post("/api/privacy/delete-account?confirm=delete", headers=h)
    assert r.status_code == 200
    with db._conn() as con:
        tables = [x[0] for x in con.execute("SELECT name FROM sqlite_master WHERE type='table'")]
        for tb in tables:
            if "user_id" in [c[1] for c in con.execute(f"PRAGMA table_info({tb})")]:
                assert con.execute(f"SELECT COUNT(*) FROM {tb} WHERE user_id=?", (new_id,)).fetchone()[0] == 0, tb
        assert con.execute("SELECT COUNT(*) FROM users WHERE id=?", (new_id,)).fetchone()[0] == 0
    assert not (tmp_path / "note1.webm").exists()
    assert not wake_voice.model_path(new_id).exists()
    # token ab kaam nahi karta (user hi nahi raha)
    assert client.get("/api/memory", headers=h).status_code == 401


def test_owner_delete_keeps_owner_row(monkeypatch, tmp_path):
    monkeypatch.setattr(privacy, "VOICE_DIR", tmp_path)
    t = db.set_user(db.OWNER_ID)
    try:
        privacy.delete_account()
    finally:
        db.reset_user(t)
    with db._conn() as con:
        assert con.execute("SELECT COUNT(*) FROM users WHERE id=?", (db.OWNER_ID,)).fetchone()[0] == 1


def test_voicenotes_dir_is_same_object():
    # privacy VOICE_DIR = voicenotes VOICE_DIR (galat folder se delete na ho)
    assert privacy.VOICE_DIR == voicenotes.VOICE_DIR


@pytest.mark.parametrize("text", ["mujhe mar jaana hai", "mujhe mar jana hai", "main mar jaunga", "zinda nahi rehna",
                                  "jeene ka koi matlab nahi", "मुझे मर जाना है"])
def test_common_hinglish_crisis_phrases(text):
    from safety import looks_like_crisis

    assert looks_like_crisis(text)


@pytest.mark.parametrize("text", ["marketing class hai", "gaana bajao", "mujhe maar daala is garmi ne"])
def test_no_false_alarm(text):
    from safety import looks_like_crisis

    assert not looks_like_crisis(text)


def test_wake_streams_limited(monkeypatch):
    import wake

    monkeypatch.setattr(wake, "MAX_STREAMS", 0)
    _, h = signup("wk")
    token = h["Authorization"].split()[1]
    with client.websocket_connect(f"/ws/wake?token={token}") as ws:
        msg = ws.receive_json()
        assert msg["type"] == "error" and "Abhi jagao" in msg["message"]
    assert wake._active == 0
