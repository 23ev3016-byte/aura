"""🌍 Bhasha + 🎙️ kahani wali aawaz. Network nahi."""
import asyncio

import pytest

import brain
import clock
import consent
import home
import journey
import lang
import live
import music
import tts
from test_companion import new_user


def test_auto_changes_nothing():
    with new_user():
        assert lang.code() == "auto" and lang.note() == ""
        assert lang.in_lang("happy bollywood songs") == "happy bollywood songs"
        assert "English" in lang.writing()


def test_telugu_user_gets_telugu_everywhere(monkeypatch):
    with new_user():
        clock.save_settings({"lang": "te"})
        assert lang.in_lang("soft sad hindi songs arijit singh") == "soft sad telugu songs"
        assert all("hindi" not in s["query"] and "bollywood" not in s["query"] for s in journey.plan("sad", "happy")["steps"])
        assert "Telugu" in live.make_config(live.LIVE_MODELS[0]).system_instruction
        seen = []
        monkeypatch.setattr(home, "generate_json", lambda p, *a, **k: seen.append(p) or {"title": "t", "text": "క" * 400})
        assert home.make_story("sad")["source"] == "ai" and "Telugu" in seen[0]
        with new_user():
            assert lang.code() == "auto"  # sirf uska


def test_mood_search_uses_language(monkeypatch):
    with new_user():
        clock.save_settings({"lang": "ml"})
        monkeypatch.setattr(music, "YOUTUBE_API_KEY", "x")
        monkeypatch.setitem(music.CACHE, "song:happy malayalam songs", (music.time.time(), [{"videoId": "m"}]))
        assert asyncio.run(music.search_songs("happy"))[0] == [{"videoId": "m"}]


def test_change_by_voice_and_bad_values():
    with new_user():
        assert consent.action("language", "Malayalam") == {"action": "language", "value": "ml"}
        assert clock.get_settings()["lang"] == "ml"
        assert consent.action("language", "klingon") is None
        for bad in ({"lang": "xx"}, {"story_voice": "Nobody"}, {"voice": ""}):
            with pytest.raises(ValueError):
                clock.save_settings(bad)


def test_story_voice_only_for_stories():
    with new_user():
        assert tts.pick_voice("story") == "Sulafat"  # kuch nahi chuna → Aura ki hi aawaz
        clock.save_settings({"story_voice": "Gacrux"})
        assert tts.pick_voice("story") == tts.pick_voice("courage") == "Gacrux"
        assert tts.pick_voice() == tts.pick_voice("know") == "Sulafat"
        clock.save_settings({"story_voice": ""})
        assert tts.pick_voice("story") == "Sulafat"


def test_chat_prompt_has_language(monkeypatch):
    got = {}

    def post(url, **k):
        got.update(k["json"])
        raise RuntimeError("bas prompt dekhna tha")
    with new_user():
        clock.save_settings({"lang": "ta"})
        monkeypatch.setattr(brain.httpx, "post", post)
        with pytest.raises(RuntimeError):
            brain._call("gemini-x", "hi", "", "")
        assert "Tamil" in str(got)
