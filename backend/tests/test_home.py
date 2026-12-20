"""🏠 Step 4: Home Mode — AI aawaz ki ijaazat (consent), on/off switch, Home ke liye note chunna,
kahani / hausla / Wikipedia wala "kuch naya jaano" (Gemini + Wikipedia nakli — koi network call nahi)."""
import io
import time
import uuid
import zipfile
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient

import brain
import daily
import db
import home
import main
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


def add_note(user_id: int, who: str, occasion: str, is_ai: bool = False, plays: int = 0, text: str = "") -> int:
    fname = f"test_{uuid.uuid4().hex}.wav"
    (voicenotes.VOICE_DIR / fname).write_bytes(b"RIFF0000WAVE")
    with db._conn() as con:
        return con.execute(
            """INSERT INTO voice_notes (from_name, occasion, file, transcript, created_at, play_count, is_ai, user_id)
               VALUES (?,?,?,?,?,?,?,?)""",
            (who, occasion, fname, text, time.time(), plays, int(is_ai), user_id)).lastrowid


def give_consent(user_id: int, person: str = "Mummy"):
    r = client.post("/api/voice-consent", headers=auth(user_id),
                    json={"person": person, "given_by": person, "method": "phone", "confirm": True})
    assert r.status_code == 200, r.text


def ai_zip() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("morning_01.wav", b"RIFF0000WAVE")
        z.writestr("lines.json", '{"morning": ["Uth jao beta"]}')
    return buf.getvalue()


# ---------- 🤝 Consent ----------

def test_import_ai_needs_consent():
    u = make_user("imp")
    r = client.post("/api/voice-notes/import-ai", headers=auth(u), data={"from_name": "Mummy"},
                    files={"zip": ("v.zip", ai_zip(), "application/zip")})
    assert r.status_code == 403
    give_consent(u)
    r = client.post("/api/voice-notes/import-ai", headers=auth(u), data={"from_name": "mummy "},
                    files={"zip": ("v.zip", ai_zip(), "application/zip")})
    assert r.status_code == 200 and r.json()["added"] == 1


def test_consent_needs_confirm_and_method():
    u = make_user("conf")
    base = {"person": "Papa", "given_by": "Papa", "method": "phone"}
    assert client.post("/api/voice-consent", headers=auth(u), json=base).status_code == 400  # confirm nahi
    assert client.post("/api/voice-consent", headers=auth(u),
                       json={**base, "method": "guess", "confirm": True}).status_code == 400
    assert client.post("/api/voice-consent", headers=auth(u), json={**base, "confirm": True}).status_code == 200
    assert client.post("/api/voice-consent", headers=auth(u), json={**base, "confirm": True}).status_code == 409


def test_ai_clip_unused_without_consent():
    u = make_user("nocon")
    ai = add_note(u, "Mummy", "morning", is_ai=True, text="AI wali line")
    with as_user(u):
        assert "AI wali line" not in voicenotes.voicenotes_context()
        assert voicenotes.usable_note(ai) is None
        assert daily.pick_clip("morning") is None
        assert home.pick_home_note() is None
    assert client.get(f"/api/voice-notes/{ai}/audio", headers=auth(u)).status_code == 403


def test_switch_off_keeps_clips_but_stops_use():
    u = make_user("switch")
    ai = add_note(u, "Mummy", "morning", is_ai=True, text="AI wali line")
    give_consent(u)
    with as_user(u):
        assert "AI wali line" in voicenotes.voicenotes_context()
        assert daily.pick_clip("morning")["id"] == ai
    assert client.get(f"/api/voice-notes/{ai}/audio", headers=auth(u)).status_code == 200
    assert client.patch("/api/voice-consent/Mummy", headers=auth(u), json={"enabled": False}).status_code == 200
    with as_user(u):
        assert "AI wali line" not in voicenotes.voicenotes_context()
        assert daily.pick_clip("morning") is None
        assert voicenotes.get_note(ai) is not None  # clip bachi hai
    assert client.get(f"/api/voice-notes/{ai}/audio", headers=auth(u)).status_code == 403
    people = client.get("/api/voice-consent", headers=auth(u)).json()["people"]
    assert people[0]["clips"] == 1 and people[0]["in_use"] is False


def test_revoke_deletes_that_persons_ai_clips_only():
    u = make_user("revoke")
    ai_m = add_note(u, "Mummy", "night", is_ai=True)
    ai_p = add_note(u, "Papa", "night", is_ai=True)
    real = add_note(u, "Mummy", "night")
    give_consent(u, "Mummy")
    give_consent(u, "Papa")
    r = client.delete("/api/voice-consent/mummy", headers=auth(u))
    assert r.json()["deleted"] == 1
    with as_user(u):
        assert voicenotes.get_note(ai_m) is None
        assert voicenotes.get_note(ai_p) is not None
        assert voicenotes.get_note(real) is not None  # asli recording kabhi nahi hatti
        assert voicenotes.active_consent("Mummy") is None
    # Phir se AI import ke liye nayi ijaazat chahiye
    r = client.post("/api/voice-notes/import-ai", headers=auth(u), data={"from_name": "Mummy"},
                    files={"zip": ("v.zip", ai_zip(), "application/zip")})
    assert r.status_code == 403


def test_consent_is_per_user():
    a, b = make_user("ca"), make_user("cb")
    give_consent(a)
    add_note(b, "Mummy", "morning", is_ai=True)
    with as_user(b):
        assert voicenotes.ai_allowed("Mummy") is False
    assert client.get("/api/voice-consent", headers=auth(b)).json()["people"][0]["consent"] is None


def test_live_and_chat_play_only_usable(monkeypatch):
    u = make_user("play")
    ai = add_note(u, "Mummy", "sad", is_ai=True)
    with as_user(u):
        out = {"play_voice_note": ai}
        brain._apply_contacts(out)
        assert "voice_note" not in out
        out = {"open_home_mode": True}
        brain._apply_contacts(out)
        assert out.get("open_home") is True and "open_home_mode" not in out


# ---------- 🎙️ Home ke liye note ----------

def test_home_note_prefers_real_homesick_least_played():
    u = make_user("pick")
    add_note(u, "Mummy", "homesick", is_ai=True)
    add_note(u, "Papa", "celebrate")
    add_note(u, "Mummy", "sad", plays=0)
    best = add_note(u, "Mummy", "homesick", plays=1)
    add_note(u, "Didi", "homesick", plays=3)
    give_consent(u)
    with as_user(u):
        assert home.pick_home_note()["id"] == best
        assert home.pick_home_note(skip=best)["occasion"] == "homesick"
    r = client.get("/api/home/voice-note", headers=auth(u)).json()
    assert r["note"]["id"] == best and r["note"]["ai"] is False


def test_home_note_none_when_empty():
    u = make_user("empty")
    assert client.get("/api/home/voice-note", headers=auth(u)).json() == {"note": None}


# ---------- 📖 💪 🌍 ----------

EVENTS = [{"year": 1903, "text": "The Wright brothers make the first powered flight.", "extract": "", "url": "https://en.wikipedia.org/wiki/Wright_Flyer"}]


@pytest.fixture
def wiki(monkeypatch):
    monkeypatch.setattr(home, "_on_this_day", lambda mm, dd: EVENTS)


def test_knowledge_retold_keeps_year(monkeypatch, wiki):
    monkeypatch.setattr(home, "generate_json", lambda *a, **k: {"title": "Pehli udaan",
                        "text": "Aaj ke din 1903 mein Wright brothers ne pehli powered flight bhari."})
    u = make_user("know")
    r = client.post("/api/home/knowledge", headers=auth(u)).json()
    assert r["retold"] is True and r["source"] == "Wikipedia" and r["source_url"].startswith("https://en.wikipedia.org")
    assert "1903" in r["text"]


def test_knowledge_rejects_made_up_numbers(monkeypatch, wiki):
    monkeypatch.setattr(home, "generate_json", lambda *a, **k: {"title": "x",
                        "text": "Aaj ke din 1903 mein 12000 log flight dekhne aaye."})
    u = make_user("know2")
    r = client.post("/api/home/knowledge", headers=auth(u)).json()
    assert r["retold"] is False and r["text"].endswith(EVENTS[0]["text"])  # asli English line


def test_knowledge_offline_when_wikipedia_down(monkeypatch):
    def boom(mm, dd):
        raise OSError("no internet")
    monkeypatch.setattr(home, "_on_this_day", boom)
    u = make_user("know3")
    r = client.post("/api/home/knowledge", headers=auth(u)).json()
    assert r.get("offline") is True and r["source"]


def test_story_and_quote_fallback_without_gemini(monkeypatch):
    monkeypatch.setattr(home, "generate_json", lambda *a, **k: None)
    u = make_user("story")
    s = client.post("/api/home/story", headers=auth(u), json={"mood": "homesick"}).json()
    q = client.post("/api/home/quote", headers=auth(u), json={"mood": "weird-mood"}).json()
    assert s["source"] == "offline" and len(s["text"].split()) > 60
    assert q["source"] == "offline" and q["text"] in home.OFFLINE_QUOTES


def test_quote_from_ai_strips_quotes(monkeypatch):
    monkeypatch.setattr(home, "generate_json", lambda *a, **k: {"text": '"Tum kar loge, ek kadam roz."'})
    u = make_user("quote")
    q = client.post("/api/home/quote", headers=auth(u), json={}).json()
    assert q == {"text": "Tum kar loge, ek kadam roz.", "source": "ai"}


def test_home_needs_login():
    assert client.post("/api/home/quote", json={}).status_code == 401
    assert client.get("/api/voice-consent").status_code == 401


def test_export_includes_consent():
    u = make_user("exp")
    give_consent(u)
    data = client.get("/api/privacy/export", headers=auth(u)).json()
    assert data["voice_consent"][0]["person"] == "Mummy"


def test_knowledge_skips_dark_events(monkeypatch):
    dark = {"year": 1984, "text": "A girl disappeared from her home; her body was found in 2019.", "extract": "", "url": "u"}
    war = {"year": 1995, "text": "Peacekeeping began after the war ended.", "extract": "", "url": "u"}
    monkeypatch.setattr(home, "_on_this_day", lambda mm, dd: [dark, war])
    u = make_user("dark")
    r = client.post("/api/home/knowledge", headers=auth(u)).json()
    assert r.get("offline") is True  # sirf bhaari khabrein → offline wala halka tathya
    monkeypatch.setattr(home, "_on_this_day", lambda mm, dd: [dark, EVENTS[0]])
    monkeypatch.setattr(home, "generate_json", lambda *a, **k: None)
    r = client.post("/api/home/knowledge", headers=auth(u)).json()
    assert r["year"] == 1903
