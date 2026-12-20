"""🗣️ Step 6: voice polish — hedged Gemini (tez), Gemini down par bhi crisis safety, "Hey Aura" apni aawaz mein.
Network nahi; wake training asli openWakeWord par chalti hai (shor / beep wale nakli clips se)."""
import io
import time
import uuid
import wave

import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

import brain
import db
import gemini
import main
import users
import wake
import wake_voice

client = TestClient(main.app)


def make_user(name: str) -> int:
    with db._conn() as con:
        return con.execute(
            "INSERT INTO users (google_sub, email, name, created_at) VALUES (?,?,?,?)",
            (f"sub-{name}-{uuid.uuid4().hex}", f"{name}@example.com", name, time.time()),
        ).lastrowid


def auth(user_id: int) -> dict:
    return {"Authorization": f"Bearer {users.make_token(user_id)}"}


@pytest.fixture(autouse=True)
def fresh_cooling():
    gemini.reset_cooling()
    yield
    gemini.reset_cooling()


def busy(model: str) -> httpx.HTTPStatusError:
    req = httpx.Request("POST", f"https://x/{model}")
    return httpx.HTTPStatusError("503", request=req, response=httpx.Response(503, request=req))


# ---------- ⚡ hedged ----------

def test_hedged_slow_first_model_does_not_block():
    def call(m):
        time.sleep(2.0 if m == "slow" else 0.05)
        return m
    t = time.perf_counter()
    out, model = gemini.hedged(call, ["slow", "fast"], hedge_after=0.2, deadline=5)
    assert (out, model) == ("fast", "fast")
    assert time.perf_counter() - t < 1.0


def test_hedged_failure_moves_on_at_once_and_cools_busy_model():
    calls = []

    def call(m):
        calls.append(m)
        if m == "busy":
            raise busy(m)
        return m
    t = time.perf_counter()
    assert gemini.hedged(call, ["busy", "ok"], hedge_after=3, deadline=5)[1] == "ok"
    assert time.perf_counter() - t < 1.0  # 3 sec intezaar nahi
    assert gemini.cooling("busy")
    calls.clear()
    gemini.hedged(call, ["busy", "ok"], hedge_after=3, deadline=5)
    assert calls == ["ok"]  # busy wala 2 min skip


def test_hedged_keeps_current_user_in_threads():
    u = make_user("ctx")
    t = db.set_user(u)
    try:
        assert gemini.hedged(lambda m: db.uid(), ["a"], hedge_after=1, deadline=2)[0] == u
    finally:
        db.reset_user(t)


def test_think_real_path_uses_memory_in_thread(monkeypatch):
    """_call asli (sirf network nakli): memory_context() thread ke andar user dhoondhta hai."""
    seen = {}

    def fake_post(url, headers=None, json=None, timeout=None):
        seen["system"] = json["system_instruction"]["parts"][0]["text"]
        body = {"candidates": [{"content": {"parts": [{"text": '{"reply": "Haan", "language": "hinglish", "mood": "neutral",'
                                                                 ' "song_query": "", "play_music": false, "play_favourites": false,'
                                                                 ' "crisis": false}'}]}}]}
        return httpx.Response(200, json=body, request=httpx.Request("POST", url))
    monkeypatch.setattr(brain.httpx, "post", fake_post)
    u = make_user("ctx2")
    t = db.set_user(u)
    try:
        out = brain.think("hello", fast=True)
    finally:
        db.reset_user(t)
    assert out["reply"] == "Haan" and out["model"] != "fallback"
    assert "WHAT YOU KNOW ABOUT THE USER" in seen["system"]


def test_hedged_all_fail_raises_last_error():
    def call(m):
        raise ValueError(m)
    with pytest.raises(ValueError, match="b"):
        gemini.hedged(call, ["a", "b"], hedge_after=0.1, deadline=2)


def test_hedged_all_cooling_still_tries():
    gemini._mark("x", busy("x"))
    assert gemini.hedged(lambda m: m, ["x"], hedge_after=0.1, deadline=1)[1] == "x"


# ---------- 🛟 Gemini down + crisis ----------

def _down(*a, **k):
    raise busy("all")


@pytest.mark.parametrize("text", ["I want to kill myself", "mujhe marna chahta hoon ab", "main khudkushi kar lunga",
                                  "मैं आत्महत्या करना चाहता हूँ"])
def test_gemini_down_crisis_shows_helpline_not_music(monkeypatch, text):
    monkeypatch.setattr(brain, "_call", _down)
    u = make_user("cr")
    t = db.set_user(u)
    try:
        out = brain.think(text, fast=True)
    finally:
        db.reset_user(t)
    assert out["crisis"] is True and out["play_music"] is False
    assert "14416" in out["reply"] and "112" in out["helpline"]


def test_gemini_down_normal_chat_still_plays_music(monkeypatch):
    monkeypatch.setattr(brain, "_call", _down)
    u = make_user("ok")
    t = db.set_user(u)
    try:
        out = brain.think("koi gaana bajao", fast=True)
    finally:
        db.reset_user(t)
    assert out["crisis"] is False and out["play_music"] is True


# ---------- 🎯 "Hey Aura" apni aawaz ----------

def wav(seconds: float, kind: str = "beep", seed: int = 0, rate: int = 16000) -> bytes:
    rng = np.random.default_rng(seed)
    n = int(seconds * rate)
    t = np.arange(n) / rate
    if kind == "beep":
        x = 8000 * np.sin(2 * np.pi * (500 + 40 * seed) * t) * (np.sin(np.pi * t / seconds) ** 2)
    elif kind == "silence":
        x = np.zeros(n)
    else:
        x = rng.normal(0, 3000, n)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(np.clip(x, -32768, 32767).astype(np.int16).tobytes())
    return buf.getvalue()


def test_read_wav_checks_format_length_and_silence():
    assert len(wake_voice.read_wav(wav(1.0), 0.5, 4)) == 16000
    for bad, msg in [(wav(1.0, rate=44100), "16 kHz"), (wav(0.2), "0.2s"), (wav(1.0, "silence"), "aawaz"),
                     (b"not a wav", "WAV")]:
        with pytest.raises(ValueError, match=msg):
            wake_voice.read_wav(bad, 0.5, 4)


class FakeClf:
    def __init__(self, probs):
        self.probs = iter(probs)

    def predict_proba(self, x):
        p = next(self.probs)
        return np.array([[1 - p, p]])


def test_decider_needs_patience_and_keeps_base():
    d = wake_voice.Decider(0.5, FakeClf([0.9, 0.1, 0.9, 0.9]))
    f = np.zeros((16, 96))
    assert d.step(0.0, f)[0] is False      # ek frame kaafi nahi
    assert d.step(0.0, f)[0] is False      # beech mein toota
    assert d.step(0.0, f)[0] is False
    assert d.step(0.0, f)[0] is True       # 2 lagaataar
    assert wake_voice.Decider(0.5).step(0.7, None)[0] is True  # base model akele bhi jagata hai


needs_model = pytest.mark.skipif(wake.WAKE_MODEL is None, reason="wake model file nahi")


def files(n_pos=6, n_neg=3):
    return ([("positives", (f"p{i}.wav", wav(1.5, "beep", i), "audio/wav")) for i in range(n_pos)] +
            [("negatives", (f"n{i}.wav", wav(4, "noise", i), "audio/wav")) for i in range(n_neg)])


@needs_model
def test_train_switch_delete_and_isolation():
    a, b = make_user("wa"), make_user("wb")
    r = client.post("/api/wake/voice", headers=auth(a), files=files())
    assert r.status_code == 200, r.text
    v = r.json()["voice"]
    assert v["positives"] == 6 and v["negatives"] == 3 and v["enabled"] is True
    assert len(r.json()["base_scores"]) == 6
    assert wake_voice.model_path(a).exists()
    assert client.get("/api/wake/voice", headers=auth(b)).json()["voice"] is None  # doosre user ka nahi
    assert wake_voice.load_personal(a) is not None
    assert client.patch("/api/wake/voice", headers=auth(a), json={"enabled": False}).json()["voice"]["enabled"] is False
    assert wake_voice.load_personal(a) is None  # band → wake mein use nahi
    assert client.delete("/api/wake/voice", headers=auth(a)).status_code == 200
    assert not wake_voice.model_path(a).exists()
    assert client.get("/api/wake/voice", headers=auth(a)).json()["voice"] is None


@needs_model
def test_train_rejects_too_few_or_bad_clips():
    u = make_user("wbad")
    assert client.post("/api/wake/voice", headers=auth(u), files=files(n_pos=3)).status_code == 400
    bad = files()
    bad[0] = ("positives", ("p.wav", wav(1.0, "silence"), "audio/wav"))
    r = client.post("/api/wake/voice", headers=auth(u), files=bad)
    assert r.status_code == 400 and "aawaz" in r.json()["detail"]


@needs_model
def test_wake_socket_reports_personal_model():
    u = make_user("wsock")
    with client.websocket_connect(f"/ws/wake?token={users.make_token(u)}") as ws:
        assert ws.receive_json() == {"type": "ready", "model": ws_name(), "personal": False}
    client.post("/api/wake/voice", headers=auth(u), files=files())
    with client.websocket_connect(f"/ws/wake?token={users.make_token(u)}") as ws:
        msg = ws.receive_json()
        assert msg["personal"] is True
        ws.send_bytes(np.zeros(1280 * 13, dtype=np.int16).tobytes())  # ~1 sec chuppi → level aaye, wake nahi
        assert ws.receive_json()["type"] == "level"


def ws_name() -> str:
    from openwakeword.model import Model
    return list(Model(wakeword_models=[wake.WAKE_MODEL], inference_framework="onnx").models.keys())[0]
