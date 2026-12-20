"""📞📖 Alexa jaisi commands: "Mummy ko call karo" → call, "Mummy ka message padho" → asli shabd.
Chalao:  cd backend  →  .venv\\Scripts\\python -m pytest -q
(Koi Gemini call nahi hoti.)
"""
import time
import uuid

import pytest

import brain
import db
import voicenotes


@pytest.fixture()
def user():
    with db._conn() as con:
        u = con.execute("INSERT INTO users (name, created_at) VALUES (?,?)", (f"cmd-{uuid.uuid4().hex[:6]}", time.time())).lastrowid
    t = db.set_user(u)
    yield u
    db.reset_user(t)


def add_note(u, transcript, is_ai=0):
    with db._conn() as con:
        return con.execute(
            "INSERT INTO voice_notes (from_name, occasion, file, transcript, created_at, is_ai, user_id)"
            " VALUES ('Mummy','anytime','x.webm',?,?,?,?)", (transcript, time.time(), is_ai, u)).lastrowid


def test_read_aloud_uses_exact_words(user):
    nid = add_note(user, "Beta  khana time pe khana,\n main tumse pyaar karti hoon")
    n = voicenotes.usable_note(nid)
    assert voicenotes.read_aloud_text(n) == 'Mummy ka message: "Beta khana time pe khana, main tumse pyaar karti hoon"'


def test_read_aloud_says_ai_clip(user):
    n = {"from_name": "Mummy", "transcript": "Hausla rakho", "is_ai": 1}
    assert "AI aawaz" in voicenotes.read_aloud_text(n)


def test_read_aloud_empty_transcript():
    assert voicenotes.read_aloud_text({"from_name": "Papa", "transcript": "  "}) is None


def test_chat_read_voice_note_puts_real_words(user):
    nid = add_note(user, "Exam ke liye all the best")
    out = {"reply": "Lo, padh deti hoon", "read_voice_note": nid, "play_music": True}
    brain._apply_contacts(out)
    assert out["reply"] == 'Mummy ka message: "Exam ke liye all the best"'
    assert out["play_music"] is False
    with db._conn() as con:
        assert con.execute("SELECT play_count FROM voice_notes WHERE id=?", (nid,)).fetchone()[0] == 1


def test_chat_read_other_users_note_refused(user):
    with db._conn() as con:
        other = con.execute("INSERT INTO users (name, created_at) VALUES ('x',?)", (time.time(),)).lastrowid
    nid = add_note(other, "secret")
    out = {"reply": "..", "read_voice_note": nid}
    brain._apply_contacts(out)
    assert "secret" not in out["reply"]


def test_chat_call_known_contact(user):
    with db._conn() as con:
        con.execute("INSERT INTO contacts (name, relation, phone, created_at, user_id) VALUES ('Maa','Mother','+911234567890',?,?)",
                    (time.time(), user))
    out = {"reply": "Mummy ko call laga rahi hoon", "call_contact": "Mummy", "play_music": True}
    brain._apply_contacts(out)
    assert out["call"]["phone"] == "+911234567890"
    assert out["play_music"] is False


def test_chat_call_unknown_contact_is_honest(user):
    out = {"reply": "Chachu ko call laga rahi hoon", "call_contact": "Chachu"}
    brain._apply_contacts(out)
    assert "call" not in out
    assert "number mere paas nahi" in out["reply"]


@pytest.mark.parametrize("said", ["Mummy", "mummy ko", "Maa", "mom", "मम्मी", "Mother", "meri mummy ko call karo"])
def test_relation_words_find_mother(user, said):
    import memory

    with db._conn() as con:
        con.execute("INSERT INTO contacts (name, relation, phone, created_at, user_id) VALUES ('Sunita','Mother','1',?,?)",
                    (time.time(), user))
    assert memory.find_contact(said)["name"] == "Sunita"


def test_mama_is_not_mother(user):
    import memory

    with db._conn() as con:
        con.execute("INSERT INTO contacts (name, relation, phone, created_at, user_id) VALUES ('Sunita','Mother','1',?,?)",
                    (time.time(), user))
    assert memory.find_contact("mama") is None


def test_name_still_works(user):
    import memory

    with db._conn() as con:
        con.execute("INSERT INTO contacts (name, relation, phone, created_at, user_id) VALUES ('Puneet','Friend','2',?,?)",
                    (time.time(), user))
    assert memory.find_contact("Puneet ko call karo")["name"] == "Puneet"
