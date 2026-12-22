"""🎯 "Kesariya bajao" → wahi gaana (random nahi, cover nahi); 💬 chat box ka typed mode."""
import asyncio

import brain
import main
import music
import users
from fastapi.testclient import TestClient

client = TestClient(main.app)
H = {"Authorization": f"Bearer {users.make_token(1)}"}

S = lambda t, v: {"videoId": v, "title": t, "channel": "x", "thumbnail": ""}  # noqa: E731
RESULTS = [
    S("Kesariya - Lofi Remix | Slowed Reverb", "lofi"),
    S("Arijit Singh Top 10 Songs Jukebox", "jukebox"),
    S("Kesariya Cover by Some Singer", "cover"),
    S("Kesariya - Brahmastra | Ranbir Kapoor | Alia Bhatt | Pritam | Arijit Singh | Amitabh B", "official"),
]


def test_best_match_prefers_the_real_song():
    assert music.best_match(RESULTS, "Kesariya Arijit Singh")["videoId"] == "official"


def test_remix_only_when_asked():
    assert music.best_match(RESULTS, "Kesariya lofi slowed reverb")["videoId"] == "lofi"


def test_pick_song_exact_ignores_random_and_recent(monkeypatch):
    async def fake_search(mood, q=None, kind="song"):
        return RESULTS, True

    monkeypatch.setattr(music, "search_songs", fake_search)
    monkeypatch.setattr(music, "recent_video_ids", lambda n: ["official"])  # haal mein baja tha
    for _ in range(5):
        song = asyncio.run(music.pick_song("Kesariya Arijit Singh", exact=True))
        assert song["videoId"] == "official"


def test_typed_mode_reaches_prompt_and_exact_flag_reaches_music(monkeypatch):
    seen = {}

    def fake_call(model, user_msg, past, checkins, typed=False, history=None):
        seen["typed"] = typed
        return {"reply": "Playing it!", "language": "english", "mood": "happy", "song_query": "Kesariya Arijit Singh",
                "exact_song": True, "play_music": True, "music_permission": "user_asked", "play_favourites": False, "crisis": False}

    async def fake_pick(query, mood="neutral", favourites=False, exact=False, for_me=False):
        seen["exact"] = exact
        return RESULTS[3]

    monkeypatch.setattr(brain, "_call", fake_call)
    monkeypatch.setattr(main, "pick_song", fake_pick)
    monkeypatch.setattr(main, "log_play", lambda *a, **k: 1)
    out = client.post("/api/chat", json={"text": "play Kesariya", "typed": True}, headers=H).json()
    assert seen == {"typed": True, "exact": True} and out["song"]["videoId"] == "official"
    client.post("/api/chat", json={"text": "hello"}, headers=H)
    assert seen["typed"] is False  # mic / fun inputs: purana chhota bolne wala mode
