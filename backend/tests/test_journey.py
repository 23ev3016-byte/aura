"""🌈 Mood safar: raaste sahi, shabd samajh, chat se shuru.
Chalao:  cd backend  →  .venv\\Scripts\\python -m pytest -q   (koi Gemini / YouTube call nahi)
"""
import pytest
from fastapi.testclient import TestClient

import journey
import main
import users

client = TestClient(main.app)
H = {"Authorization": f"Bearer {users.make_token(1)}"}


def labels(p):
    return [s["label"] for s in p["steps"]]


@pytest.mark.parametrize("start,goal,want", [
    ("sad", "happy", ["Feel it", "Calm", "Hope", "Smile", "Joy"]),
    ("angry", "calm", ["Let it out", "Calm", "Sleep"]),
    ("neutral", "calm", ["Calm", "Sleep"]),
    ("happy", "happy", ["Smile", "Joy"]),
    ("udaas", "gym", ["Feel it", "Hope", "Energy"]),
    ("tension", "padhai", ["Unwind", "Calm", "Focus"]),
    ("kuch bhi", None, ["Calm", "Hope", "Smile", "Joy"]),
])
def test_paths(start, goal, want):
    assert labels(journey.plan(start, goal)) == want


def test_every_step_has_fixed_query_and_line():
    for st in journey.STAGES.values():
        assert st["query"] and st["say"] and st["mood"] in {"sad", "angry", "fear", "neutral", "happy"}


def test_no_step_twice_and_per_stage_clamped():
    for s in journey.FROM:
        for g in journey.TO:
            ks = [x["key"] for x in journey.plan(s, g)["steps"]]
            assert len(ks) == len(set(ks)) and len(ks) >= 2
    assert journey.plan("sad", "happy", 9)["per_stage"] == 3


def test_api():
    r = client.get("/api/journey?start=sad&goal=calm", headers=H).json()
    assert labels(r) == ["Feel it", "Calm", "Sleep"] and "from Feel it to Sleep" in r["intro"]
    assert client.get("/api/journey?per_stage=5", headers=H).status_code == 400


def test_chat_starts_journey_without_a_song(monkeypatch):
    monkeypatch.setattr(main, "think", lambda *a, **k: {
        "reply": "Chalo, dheere-dheere.", "play_music": True, "play_favourites": False, "song_query": "x",
        "mood": "sad", "language": "hinglish", "crisis": False, "journey_goal": "happy", "journey_start": ""})
    out = client.post("/api/chat", json={"text": "mood theek karo dheere dheere"}, headers=H).json()
    assert labels(out["journey"])[0] == "Feel it" and out["play_music"] is False and "song" not in out


def test_chat_opens_party_without_a_song(monkeypatch):
    monkeypatch.setattr(main, "think", lambda *a, **k: {
        "reply": "Party time!", "play_music": True, "play_favourites": False, "song_query": "x",
        "mood": "happy", "language": "hinglish", "crisis": False, "open_party": True})
    out = client.post("/api/chat", json={"text": "dosto ke saath party hai"}, headers=H).json()
    assert out["open_party"] is True and out["play_music"] is False and "song" not in out
