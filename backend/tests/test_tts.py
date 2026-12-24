"""🔊 TTS: Sarvam pehle, fail ho toh Gemini; bhasha lipi se. Koi asli network call nahi."""
from base64 import b64encode

import httpx
import pytest

import tts

WAV = b"RIFF" + b"\x00" * 40


class Resp:
    def __init__(self, code, data):
        self.status_code, self._data = code, data
        self.text = str(data)

    def json(self):
        return self._data

    def raise_for_status(self):
        if self.status_code >= 400:
            raise httpx.HTTPStatusError("err", request=None, response=self)


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    monkeypatch.setattr(tts, "SARVAM_API_KEY", "test-key")
    monkeypatch.setattr(tts, "pick_voice", lambda style="": "Kore")
    monkeypatch.setattr(tts, "_sarvam_failed_at", 0.0)
    tts._cache.clear()


@pytest.mark.parametrize("text,lang", [
    ("Hi Manas! Now playing a calm song for you.", "en-IN"),
    ("Arre Manas, aaj ka din kaisa raha? Chalo gaana sunte hain.", "hi-IN"),
    ("नमस्ते मानस, मैं यहीं हूँ।", "hi-IN"),
    ("வணக்கம், எப்படி இருக்கீங்க?", "ta-IN"),
    ("Good night 🌙 sleep well 💜", "en-IN"),
    ("آپ کیسے ہیں", None),  # Urdu → Sarvam nahi, Gemini
])
def test_language_from_script(text, lang):
    assert tts.sarvam_lang(text) == lang


def test_sarvam_first(monkeypatch):
    sent = {}

    def post(url, **kw):
        sent.update(url=url, **kw)
        return Resp(200, {"audios": [b64encode(WAV).decode()]})

    monkeypatch.setattr(tts.httpx, "post", post)
    assert tts.synth("Hello there, how was your day?") == WAV
    assert "sarvam" in sent["url"] and sent["json"]["model"] == "bulbul:v3"
    assert sent["json"]["target_language_code"] == "en-IN"


def test_falls_back_to_gemini_and_skips_sarvam_for_a_while(monkeypatch):
    calls = []

    def post(url, **kw):
        calls.append(url)
        if "sarvam" in url:
            return Resp(403, {"error": "credits exhausted"})
        return Resp(200, {"candidates": [{"content": {"parts": [{"inlineData": {"data": b64encode(WAV).decode()}}]}}]})

    monkeypatch.setattr(tts.httpx, "post", post)
    assert tts.synth("First line") == WAV
    assert any("sarvam" in u for u in calls) and any("generativelanguage" in u for u in calls)
    calls.clear()
    assert tts.synth("Second line") == WAV
    assert not any("sarvam" in u for u in calls)  # 10 min tak Sarvam skip


def test_no_key_goes_straight_to_gemini(monkeypatch):
    monkeypatch.setattr(tts, "SARVAM_API_KEY", "")
    calls = []

    def post(url, **kw):
        calls.append(url)
        return Resp(200, {"candidates": [{"content": {"parts": [{"inlineData": {"data": b64encode(WAV).decode()}}]}}]})

    monkeypatch.setattr(tts.httpx, "post", post)
    tts.synth("Hello")
    assert calls and not any("sarvam" in u for u in calls)


def test_story_style_skips_sarvam_and_directs_gemini(monkeypatch):
    urls, bodies = [], []

    def post(url, **kw):
        urls.append(url)
        bodies.append(kw["json"])
        return Resp(200, {"candidates": [{"content": {"parts": [{"inlineData": {"data": b64encode(WAV).decode()}}]}}]})
    monkeypatch.setattr(tts.httpx, "post", post)
    assert tts.synth("Once upon a time", "story") == WAV
    assert urls and all("sarvam" not in u for u in urls)
    assert "storyteller" in str(bodies[0]) and "Kore" in str(bodies[0])
