"""🎧 Pasand yaad rakhna, 🎤 ga ke dhoondhna, 🎛️ bol ke app chalana. Network nahi."""
import asyncio

import pytest

import brain
import consent
import home
import memory
import music
import sing
import taste
from test_companion import new_user


def song(i, title, channel="T-Series"):
    return {"videoId": f"v{i}", "title": title, "channel": channel, "thumbnail": "t", "duration": 240}


def play(i, title, times=1, heard=240, ended=True):
    for _ in range(times):
        memory.finish_play(memory.log_play(song(i, title), None, None, "picked", None), heard, ended)


def test_artist_names_from_titles():
    assert taste.guess_artists("Kesariya - Brahmastra | Ranbir | Pritam | Arijit Singh", "Sony Music") == ["Arijit Singh", "Pritam"]
    assert taste.guess_artists("Husn", "Anuv Jain - Topic") == ["Anuv Jain"]
    assert taste.guess_artists("The Lion King song", "Disney") == []  # "King" singer nahi


def test_plays_count_without_a_like_and_skips_count_against():
    with new_user():
        play(1, "Tum Hi Ho | Arijit Singh", times=3)
        play(2, "Kala Chashma | Badshah", times=3, heard=8, ended=False)
        p = taste.profile()
        assert p["songs"]["v1"]["plays"] == 3 and not p["songs"]["v1"]["liked"]
        assert [a["name"] for a in taste.top_artists(p)] == ["Arijit Singh"]
        w = taste.weights([song(9, "Channa Mereya | Arijit Singh"), song(8, "Something new"), song(2, "Kala Chashma | Badshah")])
        assert w[0] > w[1] > w[2]
        assert "Arijit Singh (3 plays)" in memory.memory_context()


def test_taste_is_private_and_can_be_erased():
    with new_user():
        play(1, "Tum Hi Ho | Arijit Singh")
        with new_user():
            assert taste.summary() == ""
        assert taste.api_forget()["deleted"] == 1
        assert taste.summary() == ""


def test_recommend_searches_once_a_day(monkeypatch):
    calls = []

    async def search(mood="neutral", q=None, kind="song", keep=False):
        calls.append(q)
        return [song(50, "Tum Hi Ho (Lofi)"), song(51, "Khairiyat | Arijit Singh"), song(52, "KHAIRIYAT - lyrics"), song(53, "Zaalima")], False
    monkeypatch.setattr(music, "search_songs", search)
    with new_user():
        assert asyncio.run(taste.recommend())["songs"] == [] and not calls  # kuch suna hi nahi → search bhi nahi
        play(1, "Tum Hi Ho | Arijit Singh", times=2)
        out = asyncio.run(taste.recommend())
        assert out["artists"] == ["Arijit Singh"]
        titles = [taste.core_title(s["title"]) for s in out["songs"]]
        assert titles.count("khairiyat") == 1 and "tum hi ho" not in titles  # abhi suna hua dobara nahi
        asyncio.run(taste.recommend())
        assert len(calls) == 1
        got = asyncio.run(music.pick_song("", for_me=True))
        assert got["videoId"] in {s["videoId"] for s in out["songs"]}


def test_sing_uses_words_first(monkeypatch):
    monkeypatch.setattr(sing, "_words", lambda w: "kyunki tum hi ho")
    monkeypatch.setattr(sing, "_know", lambda t: [{"title": "Tum Hi Ho", "artist": "Arijit Singh", "sure": 95}])
    monkeypatch.setattr(sing, "_listen", lambda w: {})
    monkeypatch.setattr(sing, "_from_words", lambda t: pytest.fail("internet ki zaroorat nahi thi"))
    assert sing.identify(b"x")["guesses"][0]["title"] == "Tum Hi Ho"




def test_sing_api(monkeypatch):
    async def search(mood="neutral", q=None, kind="song", keep=False):
        return [song(1, "Tum Hi Ho cover"), song(2, "Tum Hi Ho - Arijit Singh")], False
    monkeypatch.setattr(sing, "search_songs", search)
    wav = b"RIFF" + b"\0" * 40000
    up = type("U", (), {})
    async def run(sure):
        monkeypatch.setattr(sing, "identify", lambda w: {"words": "", "guesses": [{"title": "Tum Hi Ho", "artist": "Arijit Singh", "sure": sure}] if sure else []})
        u = up()
        async def read():
            return wav
        u.read = read
        return await sing.api_sing(u)
    with new_user():
        r = asyncio.run(run(90))
        assert r["sure"] and r["song"]["videoId"] == "v2"
        assert not asyncio.run(run(40))["sure"]  # pakka nahi → user chunega
        assert asyncio.run(run(0))["song"] is None


def test_app_actions():
    with new_user():
        assert consent.action("theme", "Neon") == {"action": "theme", "value": "neon"}
        assert consent.action("theme", "polka") is None and consent.action("delete_account", "") is None
        assert consent.action("voice", "lively") == {"action": "voice", "value": "Puck"}
        import clock
        assert clock.get_settings()["voice"] == "Puck"


def test_chat_action_and_this_day(monkeypatch):
    base = {"reply": "ok", "language": "hinglish", "mood": "happy", "song_query": "", "play_music": False, "music_permission": "none",
            "play_favourites": False, "crisis": False}
    monkeypatch.setattr(home, "make_knowledge", lambda: {"text": "On this day in 1903 they flew.", "source": "Wikipedia"})
    with new_user():
        monkeypatch.setattr(brain, "hedged", lambda *a, **k: ({**base, "app_action": "like_song"}, "f"))
        assert brain.think("yeh gaana pasand hai")["action"] == {"action": "like_song"}
        monkeypatch.setattr(brain, "hedged", lambda *a, **k: ({**base, "on_this_day": True}, "f"))
        assert "1903" in brain.think("aaj ke din kya hua tha")["reply"]


def test_old_facts_are_still_found():
    with new_user():
        memory.add_fact("people", "Cousin Bittoo lives in Ranchi")
        assert memory.find_facts("bittoo kahan rehta hai") == ["Saved fact: Cousin Bittoo lives in Ranchi"]
