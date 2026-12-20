"""🧠 Step 2: Memory Engine — chat buffer (restart-proof), chup baatcheet ki summary, yaad jodna/sudhaarna,
apna data download, sab bhool jao. Gemini ki jagah nakli (mock) summary — koi network call nahi."""
import time
import uuid
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient

import db
import main
import memory
import recall
import users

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


def buffer(user_id: int) -> list[tuple[str, str]]:
    with db._conn() as con:
        return [(r["role"], r["text"]) for r in
                con.execute("SELECT role, text FROM chat_buffer WHERE user_id=? ORDER BY id", (user_id,))]


def sessions(user_id: int) -> list[str]:
    with db._conn() as con:
        return [r[0] for r in con.execute("SELECT summary FROM sessions WHERE user_id=?", (user_id,))]


@pytest.fixture
def fake_gemini(monkeypatch):
    """summary hamesha bane (ya state['fail'] = True par fail)."""
    state = {"fail": False}

    def summarize(transcript):
        if state["fail"]:
            return None
        return {"summary": "The user talked about exam stress.", "mood": "anxious", "topics": ["exam"],
                "worth_saving": True}
    monkeypatch.setattr(recall, "summarize", summarize)
    monkeypatch.setattr(recall, "embed", lambda text: None)
    return state


def age_buffer(user_id: int, seconds: float):
    with db._conn() as con:
        con.execute("UPDATE chat_buffer SET at = at - ? WHERE user_id=?", (seconds, user_id))


LONG = "Kal mera maths ka exam hai aur mujhe bahut tension ho rahi hai yaar"


# ---------- 💬 Chat buffer ----------

def test_chat_buffer_is_saved_in_database():
    u = make_user("chat1")
    with as_user(u):
        assert recall.chat_add("hello", "hi!") is None
    # "server restart" = memory saaf; buffer database mein hai, isliye bacha rehta hai
    assert buffer(u) == [("user", "hello"), ("aura", "hi!")]


def test_after_gap_previous_chat_is_handed_over():
    u = make_user("chat2")
    with as_user(u):
        recall.chat_add(LONG, "Tension mat lo, tum kar loge.")
    age_buffer(u, recall.CHAT_GAP_SEC + 5)
    with as_user(u):
        upto = recall.chat_add("naya din, naya mood", "wah!")
    assert upto is not None
    assert len(buffer(u)) == 4  # nayi lines bhi buffer mein; summary sirf upto tak ki banegi


def test_flush_saves_summary_and_empties_old_lines(fake_gemini):
    u = make_user("chat3")
    with as_user(u):
        recall.chat_add(LONG, "Tension mat lo, tum kar loge.")
    age_buffer(u, recall.CHAT_GAP_SEC + 5)
    with as_user(u):
        upto = recall.chat_add("naya din", "wah!")
    assert recall.flush_chat(u, upto) is True
    assert sessions(u) == ["The user talked about exam stress."]
    assert buffer(u) == [("user", "naya din"), ("aura", "wah!")]  # nayi baatcheet chalu


def test_gemini_failure_keeps_lines_for_retry(fake_gemini):
    u = make_user("chat4")
    with as_user(u):
        recall.chat_add(LONG, "Tension mat lo.")
    fake_gemini["fail"] = True
    assert recall.flush_chat(u) is False
    assert len(buffer(u)) == 2 and sessions(u) == []
    fake_gemini["fail"] = False
    assert recall.flush_chat(u) is True
    assert buffer(u) == [] and len(sessions(u)) == 1


def test_gives_up_after_two_days(fake_gemini):
    u = make_user("chat5")
    with as_user(u):
        recall.chat_add(LONG, "Tension mat lo.")
    age_buffer(u, recall.GIVE_UP_SEC + 60)
    fake_gemini["fail"] = True
    assert recall.flush_chat(u) is True
    assert buffer(u) == []


def test_idle_chats_are_flushed_without_next_message(fake_gemini):
    idle, active = make_user("idle"), make_user("active")
    for u in (idle, active):
        with as_user(u):
            recall.chat_add(LONG, "Tension mat lo.")
    age_buffer(idle, recall.CHAT_GAP_SEC + 5)
    recall.flush_idle_chats()
    assert buffer(idle) == [] and len(sessions(idle)) == 1
    assert len(buffer(active)) == 2 and sessions(active) == []  # abhi baat chal rahi hai


def test_short_chat_is_dropped_not_retried(fake_gemini):
    u = make_user("chat6")
    with as_user(u):
        recall.chat_add("hi", "hello")
    assert recall.flush_chat(u) is True
    assert buffer(u) == [] and sessions(u) == []


# ---------- ✍️ Yaad jodo / sudhaaro ----------

def test_add_fact_by_hand():
    u = make_user("fact1")
    r = client.post("/api/memory", headers=auth(u), json={"category": "likes", "content": "  Likes  Arijit songs "})
    assert r.status_code == 200
    assert client.get("/api/memory", headers=auth(u)).json()["facts"][0]["content"] == "Likes Arijit songs"
    assert client.post("/api/memory", headers=auth(u), json={"content": "   "}).status_code == 400


def test_edit_fact():
    u, other = make_user("fact2"), make_user("fact3")
    with as_user(u):
        fid = memory.add_fact("events", "TCS interview", "2026-12-15")["id"]
        memory.mark_checked_in([fid])
    # date badli → "kaisa gaya?" phir se poochhna hai
    r = client.patch(f"/api/memory/{fid}", headers=auth(u), json={"content": "TCS interview (shifted)", "due_date": "2026-12-22"})
    assert r.status_code == 200
    with as_user(u):
        f = next(x for x in memory.list_facts() if x["id"] == fid)
    assert (f["content"], f["due_date"], f["checked_in_at"]) == ("TCS interview (shifted)", "2026-12-22", None)
    # event se "likes" bana → date hat jaati hai
    client.patch(f"/api/memory/{fid}", headers=auth(u), json={"content": "Likes interviews", "category": "likes"})
    with as_user(u):
        f = next(x for x in memory.list_facts() if x["id"] == fid)
    assert (f["category"], f["due_date"]) == ("likes", None)
    # doosra user sudhaar nahi sakta
    assert client.patch(f"/api/memory/{fid}", headers=auth(other), json={"content": "hacked"}).status_code == 404


@pytest.mark.parametrize("text,ref,expected", [
    ("Has an interview at TCS on 15 Dec", "2026-12-10", "2026-12-15"),
    ("Exam on December 3rd", "2026-11-20", "2026-12-03"),
    ("Trip on 5 Jan", "2026-12-20", "2027-01-05"),       # Dec mein "5 Jan" = agla saal
    ("Likes chai", "2026-12-20", None),
    ("Party on 31 Feb", "2026-12-20", None),              # galat date
])
def test_date_from_text(text, ref, expected):
    ts = time.mktime(time.strptime(ref, "%Y-%m-%d"))
    assert memory.date_from_text(text, ts) == expected


# ---------- 🔒 Privacy ----------

def test_export_has_only_my_data(fake_gemini):
    me, other = make_user("exp1"), make_user("exp2")
    with as_user(me):
        memory.add_fact("profile", "Name is Riya")
        recall.chat_add(LONG, "Tension mat lo.")
    with as_user(other):
        memory.add_fact("profile", "Name is Kabir")
    r = client.get("/api/privacy/export", headers=auth(me))
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    data = r.json()
    assert [f["content"] for f in data["facts"]] == ["Name is Riya"]
    assert data["account"]["id"] == me and len(data["chat_buffer"]) == 2
    assert "Kabir" not in r.text and "embedding" not in r.text


def test_forget_all(fake_gemini):
    me, other = make_user("fg1"), make_user("fg2")
    with as_user(me):
        memory.add_fact("profile", "Name is Riya")
        memory.add_contact("Mummy", "mother", "9876543210")
        recall.chat_add(LONG, "Tension mat lo.")
        recall.flush_chat(me)
        recall.chat_add("abhi ki baat", "haan")
    with as_user(other):
        memory.add_fact("profile", "Name is Kabir")
    assert client.post("/api/privacy/forget-all", headers=auth(me)).status_code == 400  # confirm ke bina nahi
    r = client.post("/api/privacy/forget-all?confirm=haan", headers=auth(me))
    assert r.status_code == 200
    with as_user(me):
        assert memory.list_facts() == [] and recall.list_sessions() == [] and buffer(me) == []
        assert recall.search_sessions("exam") == []
        assert len(memory.list_contacts()) == 1  # contacts 'Apne log' mein, yahan nahi mitte
    with as_user(other):
        assert [f["content"] for f in memory.list_facts()] == ["Name is Kabir"]
