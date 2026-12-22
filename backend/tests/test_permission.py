"""🎵 Bina permission gaana nahi + 🔍 search + 🕘 recent + 🗣️ screen kholna. Network nahi."""
import asyncio

import pytest
from fastapi.testclient import TestClient

import brain
import consent
import db
import live
import main
import memory
import music
import users
from test_companion import new_user


def reply(**kw):
    return {"reply": "Wah, mast mood hai!", "language": "hinglish", "mood": "happy", "song_query": "party songs",
            "play_music": True, "play_favourites": False, "crisis": False, **kw}


def think(monkeypatch, out, **kw):
    monkeypatch.setattr(brain, "hedged", lambda *a, **k: (dict(out), "fake"))
    with new_user():
        return brain.think("aaj party wala mood hai", **kw)


def test_mood_talk_does_not_start_music(monkeypatch):
    for bad in ("my_idea", "none", None):
        out = think(monkeypatch, reply(music_permission=bad), typed=True)
        assert out["play_music"] is False and out["reply"].endswith("Gaana laga doon?")


def test_party_journey_and_favourites_need_permission_too(monkeypatch):
    out = think(monkeypatch, reply(play_music=False, play_favourites=True, open_party=True, journey_goal="happy",
                                   music_permission="my_idea", reply="Kaun aa raha hai?"))
    assert not (out["play_favourites"] or out["open_party"] or out["journey_goal"])
    assert out["reply"] == "Kaun aa raha hai?"  # Aura pehle se kuch poochh rahi hai → doosra sawaal nahi


def test_asking_or_saying_yes_plays(monkeypatch):
    for ok in consent.ASKED:
        assert think(monkeypatch, reply(music_permission=ok))["play_music"] is True
    assert think(monkeypatch, reply(music_permission="my_idea"), fast=True)["play_music"] is True  # emoji / doodle


def test_open_screen_from_chat(monkeypatch):
    out = think(monkeypatch, reply(open_screen="search", screen_query="Arijit Singh", music_permission="user_asked"))
    assert out["screen"] == {"screen": "search", "query": "Arijit Singh"} and out["play_music"] is False
    assert "screen" not in think(monkeypatch, reply(open_screen="bank", music_permission="none", play_music=False))


@pytest.mark.parametrize("heard, permission, ok", [
    ({"current": "", "last": ""}, "user_asked", False),  # user ne kuch bola hi nahi
    ({"current": "party mood hai", "last": ""}, "my_idea", False),
    ({"current": "gaana bajao", "last": ""}, "user_asked", True),
    ({"current": "haan", "last": "party mood"}, "user_said_yes", True),
    ({"current": "", "last": "", "briefing": True}, None, True),
])
def test_live_guard(heard, permission, ok):
    assert live._may_play(heard, {"permission": permission}) is ok


def test_every_music_tool_asks_for_permission():
    decl = {f.name: f for f in live.TOOLS[0].function_declarations}
    for name in live.NEEDS_PERMISSION:
        assert "permission" in decl[name].parameters.required


def client_for(u):
    return TestClient(main.app), {"Authorization": f"Bearer {users.make_token(u)}"}


def test_search_and_recent(monkeypatch):
    async def fake(mood="neutral", q=None, kind="song"):
        assert (q, kind) == ("tum hi ho", "find")
        return [{"videoId": "a", "title": "Tum Hi Ho"}], False
    monkeypatch.setattr(main, "search_songs", fake)
    with new_user() as u:
        for v in ("a", "b", "a"):
            memory.log_play({"videoId": v, "title": v.upper(), "channel": "c", "thumbnail": "t", "duration": 200}, None, "q", "search", None)
        with new_user() as other:
            pass
    c, h = client_for(u)
    assert c.get("/api/search", params={"q": "  tum   hi ho "}, headers=h).json()["songs"][0]["videoId"] == "a"
    assert c.get("/api/search", params={"q": " "}, headers=h).status_code == 400
    assert [s["videoId"] for s in c.get("/api/plays/recent", headers=h).json()["songs"]] == ["a", "b"]
    assert c.get("/api/plays/recent", headers=client_for(other)[1]).json()["songs"] == []


def test_youtube_quota_message_is_friendly(monkeypatch):
    class Fake:
        def __init__(self, *a, **k): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def get(self, *a, **k):
            return type("R", (), {"status_code": 403, "text": '{"reason": "quotaExceeded"}'})()
    monkeypatch.setattr(music.httpx, "AsyncClient", Fake)
    monkeypatch.setattr(music, "YOUTUBE_API_KEY", "x")
    with new_user(), pytest.raises(music.MusicError) as e:
        asyncio.run(music.search_songs(q="koi naya gaana xyz", kind="find"))
    assert e.value.status == 429 and "liked and recent" in e.value.message
