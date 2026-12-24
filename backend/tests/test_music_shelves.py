"""❤️ Liked · 🎤 artists · 😊 moods · 🎁 recommend. Network nahi (YouTube nakli)."""
import asyncio
import time

import pytest
from fastapi import HTTPException

import clock
import consent
import likes
import memory
import moods
import music
import privacy
import taste
from test_companion import new_user


def song(n, title, channel="T-Series"):
    return {"videoId": f"video{n:04d}", "title": title, "channel": channel, "thumbnail": "https://i/x.jpg", "duration": 200}


@pytest.fixture
def yt(monkeypatch):
    """Har search ginta hai; q → gaane."""
    calls = []

    async def ask(query, kind, spec):
        calls.append(query)
        return [song(100 * len(calls) + i, f"{query} number {i}") for i in range(6)]
    monkeypatch.setattr(music, "YOUTUBE_API_KEY", "x")
    monkeypatch.setattr(music, "_ask_youtube", ask)
    music.CACHE.clear()
    with music._conn() as con:
        con.execute("DELETE FROM search_cache")
    return calls


def test_like_unlike_and_history_clear():
    with new_user():
        pid = memory.log_play(song(1, "Kesariya"), None, None, "picked", None)
        memory.like_play(pid)
        likes.set_like(song(2, "Never played"), True)
        likes.set_like(song(2, "Never played"), True)  # dobara = ek hi baar
        assert [s["title"] for s in likes.liked_songs()] == ["Never played", "Kesariya"]
        assert memory.recent_songs(5)[0]["liked"] is True
        assert taste.api_forget()["ok"] and len(likes.liked_songs()) == 2  # history gayi, playlist nahi
        likes.set_like(song(1, ""), False)
        likes.init_likes()  # server restart: hataya hua wapas na aaye
        assert [s["title"] for s in likes.liked_songs()] == ["Never played"]
        assert privacy.export_all()["liked_songs"]
        with new_user():
            assert likes.liked_songs() == []
        privacy.forget_all()
        assert likes.liked_songs() == []


def test_old_likes_move_once():
    with new_user() as u:
        pid = memory.log_play(song(3, "Purana"), None, None, "chat", None)
        with memory._conn() as con:
            con.execute("UPDATE plays SET liked=1 WHERE id=?", (pid,))
        likes.init_likes()
        assert [s["title"] for s in likes.liked_songs()] == ["Purana"] and u


def test_favourites_plays_whole_playlist():
    with new_user():
        for i in range(8):
            likes.set_like(song(i, f"Song {i}"), True)
        first = asyncio.run(music.pick_song("", favourites=True))
        rest = asyncio.run(music.then_play(first, True, False))
        assert len(rest) == 7 and first["videoId"] not in {s["videoId"] for s in rest}
        assert asyncio.run(music.then_play(first, False, False)) == []


def test_artist_points_and_pick():
    with new_user():
        for i in range(3):
            memory.finish_play(memory.log_play(song(i, f"Gaana {i} | Arijit Singh"), None, None, "chat", None), 200, True)
        memory.finish_play(memory.log_play(song(9, "Beat | Badshah"), None, None, "chat", None), 5, False)
        taste.pick_artist("shreya ghoshal", True)
        a = taste.api_artists()
        assert [(x["name"], x["picked"], x["points"]) for x in a["mine"]] == [("Shreya Ghoshal", True, 50), ("Arijit Singh", False, 30)]
        assert "Badshah" in a["suggest"] and "Arijit Singh" not in a["suggest"]
        assert "Shreya Ghoshal" in taste.summary() and "Shreya Ghoshal (0" not in taste.summary()
        taste.pick_artist("SHREYA GHOSHAL", False)
        assert [x["name"] for x in taste.api_artists()["mine"]] == ["Arijit Singh"]


def test_artist_limit(monkeypatch):
    monkeypatch.setattr(taste, "MAX_ARTISTS", 1)
    with new_user():
        taste.pick_artist("KK", True)
        with pytest.raises(HTTPException):
            taste.api_pick_artist(taste.ArtistIn(name="Papon"))


def test_recommend_from_picks_and_memory(yt):
    with new_user():
        assert asyncio.run(taste.recommend())["songs"] == [] and not yt
        memory.add_fact("likes", "Loves listening to ghazals and songs by Jagjit Singh")
        memory.add_fact("dislikes", "Can't stand Badshah")
        taste.pick_artist("Badshah", True)
        out = asyncio.run(taste.recommend())
        assert out["songs"] and len(yt) == 2 and not any("Badshah" in q for q in yt)
        assert set(out["why"]) == {"you told me you like ghazal", "you told me you like Jagjit Singh"}
        asyncio.run(taste.recommend())
        assert len(yt) == 2
        taste.pick_artist("Papon", True)  # pasand badli → aaj hi naye
        asyncio.run(taste.recommend())
        got = taste._sources(taste.profile(), taste.from_memory())
        assert got[0]["why"] == "you picked Papon"


def test_likes_that_are_not_music_do_not_become_genres():
    with new_user():
        memory.add_fact("likes", "Likes rock climbing and punjabi food")
        assert taste.from_memory()["genres"] == []


def test_mood_page_and_saved_lists(yt):
    with new_user():
        page = moods.api_mood("happy")
        assert len(page["lists"]) == 4 and len(page["artists"]) == 6 and not yt  # page kholne se search nahi
        got = asyncio.run(moods.api_list("happy", 0))
        assert got["query"] == "happy hindi songs" and len(got["songs"]) == 6
        music.CACHE.clear()  # server restart
        with new_user():  # doosra user, wahi list
            asyncio.run(moods.api_list("happy", 0))
            assert yt == ["happy hindi songs"]
            assert moods.api_mood("happy")["lists"][0]["covers"]
            clock.save_settings({"lang": "te"})
            assert moods.api_mood("happy")["artists"][0]["name"] in taste.POPULAR["telugu"]
            assert asyncio.run(moods.api_list("happy", 0))["query"] == "happy telugu songs"
        for bad in (("nope", 0), ("happy", 9)):
            with pytest.raises(HTTPException):
                asyncio.run(moods.api_list(*bad))


def test_old_list_when_youtube_limit_is_over(yt, monkeypatch):
    with new_user():
        asyncio.run(moods.api_list("chill", 0))
        music.CACHE.clear()
        with music._conn() as con:
            con.execute("UPDATE search_cache SET at=?", (time.time() - 30 * 86400,))

        async def over(*a):
            raise music.MusicError(429, "limit")
        monkeypatch.setattr(music, "_ask_youtube", over)
        assert len(asyncio.run(moods.api_list("chill", 0))["songs"]) == 6
        with pytest.raises(HTTPException) as e:
            asyncio.run(moods.api_list("chill", 1))
        assert e.value.status_code == 429


def test_personal_searches_are_not_saved(yt):
    with new_user():
        asyncio.run(music.search_songs(q="mera private shabd"))
        with music._conn() as con:
            assert con.execute("SELECT COUNT(*) FROM search_cache").fetchone()[0] == 0


def test_your_songs_for_this_mood():
    with new_user():
        memory.finish_play(memory.log_play(song(1, "Mera gaana"), "sad", None, "face", None), 200, True)
        memory.finish_play(memory.log_play(song(2, "Badal diya"), "sad", None, "face", None), 4, False)
        assert [s["title"] for s in moods.api_mood("comfort")["yours"]] == ["Mera gaana"]
        assert moods.api_mood("happy")["yours"] == []


def test_every_mood_is_complete():
    for k, m in moods.MOODS.items():
        assert len(m["lists"]) == 4 and moods.HINDI_ARTISTS[k] and len(m["bg"]) == 2
        assert k in consent.SCREENS_HELP


def test_pick_artist_by_voice():
    with new_user():
        assert consent.action("pick_artist", "arijit singh") == {"action": "pick_artist", "value": "Arijit Singh"}
        assert taste.picked_artists() == ["Arijit Singh"]
        consent.action("drop_artist", "Arijit Singh")
        assert taste.picked_artists() == []


def test_playlists_skip_remixes_but_lofi_lists_keep_them(monkeypatch):
    async def search(q=None, keep=False):
        return [song(i, t) for i, t in enumerate(["A (DJ Remix)", "B slowed + reverb", "C", "D", "E", "F", "G"])], False
    monkeypatch.setattr(moods, "search_songs", search)
    with new_user():
        assert [s["title"] for s in asyncio.run(moods.api_list("happy", 0))["songs"]] == ["C", "D", "E", "F", "G"]
        assert len(asyncio.run(moods.api_list("chill", 0))["songs"]) == 7
