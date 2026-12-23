"""🎯 "Hey Aura" ko apni aawaz / lehja (accent) sikhao — chhota personal detector, base model ke saath.

Example: naya chowkidaar "Hey Aura" pehchanta hai, par tumhara lehja kabhi nahi suna. Poori nayi training nahi —
tum 8 baar "Hey Aura" aur thodi normal baatein suna do; usse ek chhoti "personal parchi" banti hai.
  Jaagna = base model bole (score >= WAKE_THRESHOLD)  YA  personal parchi pakka bole (lagaataar PATIENCE frames >= V_THRESHOLD)
Isse ghar wale bhi base model se jaga sakte hain; tumhara alag lehja personal parchi pakadti hai.

Kaise: openWakeWord ke audio embeddings (16 x 96 numbers har 80ms) par logistic regression (openwakeword ka
custom verifier wala trainer). Laptop par ~2 sec mein train.

Sach / seemayein (20 Dec 2026, TTS se bani alag-alag aawazon par, leave-one-out): base 4/8 pakde, base + personal 5/8;
galat jaagna 0/5 baaton + 0/3 noise. Asli fayda tumhari apni aawaz par bolke dekho. Bahut alag lehja ho toh poora
model naye data par dobara train karna (Colab, GPU) behtar rahega — ye wahan tak nahi jaata.

🔒 Privacy: recordings sirf training ke dauraan memory mein; disk par sirf chhota model (numbers) + ginti.
"""
import base64
import io
import pickle
import time
import wave
from pathlib import Path

import numpy as np
from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from openwakeword.custom_verifier_model import train_verifier_model
from openwakeword.model import Model
from pydantic import BaseModel

from db import _conn, uid

WAKE_DIR = Path(__file__).parent / "data" / "wake"  # 🔒 data/ GitHub par nahi jaata
RATE = 16000
CHUNK = 1280
POS_MIN, POS_MAX = 5, 15
NEG_MIN, NEG_MAX = 3, 10
TOP_FRAMES = 3       # har "Hey Aura" clip se sabse pakke 3 frames
V_THRESHOLD = 0.6    # personal parchi kitni pakki ho (leave-one-out mein 0.6 sabse achha, bina galat jaage)
PATIENCE = 2         # lagaataar itne frames (160ms) — ek jhatke se na jaage
NOISE_LEVELS = (300, 1500, 5000)  # training mein apne aap shor wale "nahi" examples

router = APIRouter()


def init_wake_voice() -> None:
    WAKE_DIR.mkdir(parents=True, exist_ok=True)
    with _conn() as con:
        con.execute(
            """CREATE TABLE IF NOT EXISTS wake_voice (
                user_id INTEGER PRIMARY KEY,
                trained_at REAL NOT NULL,
                positives INTEGER NOT NULL,
                negatives INTEGER NOT NULL,
                pos_pass INTEGER NOT NULL,
                base_pass INTEGER NOT NULL,
                neg_false INTEGER NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1
            )"""
        )


def model_path(user_id: int) -> Path:
    return WAKE_DIR / f"u{user_id}.pkl"


def status(user_id: int | None = None) -> dict | None:
    u = uid() if user_id is None else user_id
    with _conn() as con:
        r = con.execute("SELECT * FROM wake_voice WHERE user_id=?", (u,)).fetchone()
    if not r or not model_path(u).exists():
        return None
    d = dict(r)
    d["enabled"] = bool(d["enabled"])
    return d


def load_personal(user_id: int):
    """ws/wake ke liye: personal detector agar bana hai aur chalu hai, warna None."""
    s = status(user_id)
    if not s or not s["enabled"]:
        return None
    try:
        with open(model_path(user_id), "rb") as f:
            return pickle.load(f)
    except Exception as e:
        print(f"[wake] personal model load fail: {type(e).__name__}: {e}")
        return None


class Decider:
    """Har 80ms frame: base score + personal score → jaago? (wake.py aur jaanch dono yahi use karte hain)"""

    def __init__(self, threshold: float, personal=None):
        self.threshold = threshold
        self.personal = personal
        self.run = 0

    def reset(self) -> None:
        self.run = 0

    def step(self, base: float, features: np.ndarray | None) -> tuple[bool, float]:
        """features: (16, 96). Lautata hai (jaago?, dikhane wala score)."""
        v = 0.0
        if self.personal is not None and features is not None:
            v = float(self.personal.predict_proba(features[None, ...])[0][-1])
            self.run = self.run + 1 if v >= V_THRESHOLD else 0
        personal_ok = self.run >= PATIENCE
        return base >= self.threshold or personal_ok, max(base, v if personal_ok else min(v, self.threshold - 0.01))


def read_wav(data: bytes, min_sec: float, max_sec: float) -> np.ndarray:
    """16 kHz, mono, 16-bit WAV (browser yahi banata hai) → int16 samples."""
    try:
        with wave.open(io.BytesIO(data)) as w:
            if w.getnchannels() != 1 or w.getsampwidth() != 2 or w.getframerate() != RATE:
                raise ValueError("16 kHz mono 16-bit WAV chahiye")
            pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
    except (wave.Error, EOFError) as e:
        raise ValueError(f"WAV nahi padh paaye: {e}")
    sec = len(pcm) / RATE
    if not min_sec <= sec <= max_sec:
        raise ValueError(f"Recording {sec:.1f}s ki hai ({min_sec}-{max_sec}s honi chahiye)")
    if np.abs(pcm.astype(np.int32)).max(initial=0) < 300:
        raise ValueError("Recording mein aawaz hi nahi aayi (mic check karo)")
    return pcm


def _stream(oww: Model, name: str, pcm: np.ndarray) -> tuple[list[float], list[np.ndarray]]:
    """Live jaisa: 80ms ke tukde → har tukde ka score + features. Aage-peeche 1 sec chuppi (poori window bhare)."""
    oww.reset()
    pad = np.zeros(RATE, dtype=np.int16)
    dat = np.concatenate([pad, pcm, pad])
    scores, feats = [], []
    for i in range(0, len(dat) - CHUNK + 1, CHUNK):
        scores.append(float(oww.predict(dat[i:i + CHUNK])[name]))
        feats.append(oww.preprocessor.get_features(oww.model_inputs[name])[0])
    return scores, feats


def _base(wake_model: str) -> tuple[Model, str]:
    oww = Model(wakeword_models=[wake_model], inference_framework="onnx")
    return oww, list(oww.models.keys())[0]


def _noise() -> list[np.ndarray]:
    rng = np.random.default_rng(0)
    return [np.clip(rng.normal(0, s, RATE * 3), -32768, 32767).astype(np.int16) for s in NOISE_LEVELS]


def train(wake_model: str, positives: list[np.ndarray], negatives: list[np.ndarray]) -> tuple[object, list[float]]:
    oww, name = _base(wake_model)
    X, y, base_max = [], [], []
    for pcm in positives:
        scores, feats = _stream(oww, name, pcm)
        base_max.append(max(scores))
        for i in np.argsort(scores)[-TOP_FRAMES:]:
            X.append(feats[i])
            y.append(1)
    for pcm in negatives + _noise():
        _, feats = _stream(oww, name, pcm)
        X.extend(feats[::2])
        y.extend([0] * len(feats[::2]))
    return train_verifier_model(np.stack(X), np.array(y)), base_max


def fires(oww: Model, name: str, decider: Decider, pcm: np.ndarray) -> bool:
    decider.reset()
    scores, feats = _stream(oww, name, pcm)
    return any(decider.step(s, f)[0] for s, f in zip(scores, feats))


def evaluate(wake_model: str, clf, threshold: float, positives: list[np.ndarray],
             negatives: list[np.ndarray]) -> tuple[int, int, int]:
    """(personal ke saath pakde, sirf base ne pakde, galat jaage). Training wali recordings par —
    asli se thoda achha dikhega; isliye UI kehta hai 'ab bolke try karo'."""
    oww, name = _base(wake_model)
    d = Decider(threshold, clf)
    base = Decider(threshold)
    return (sum(fires(oww, name, d, p) for p in positives), sum(fires(oww, name, base, p) for p in positives),
            sum(fires(oww, name, d, n) for n in negatives))


@router.get("/api/wake/voice")
def api_status():
    return {"voice": status()}


@router.post("/api/wake/voice")
async def api_train(positives: list[UploadFile] = File(...), negatives: list[UploadFile] = File(...)):
    from wake import THRESHOLD, WAKE_MODEL  # wake.py .env padhta hai
    if WAKE_MODEL is None:
        raise HTTPException(503, "Wake word model not found (check WAKE_MODEL in backend .env)")
    if not POS_MIN <= len(positives) <= POS_MAX:
        raise HTTPException(400, f"Record 'Hey Aura' {POS_MIN}-{POS_MAX} times")
    if not NEG_MIN <= len(negatives) <= NEG_MAX:
        raise HTTPException(400, f"{NEG_MIN}-{NEG_MAX} normal baaton wali recordings chahiye")
    try:
        pos = [read_wav(await f.read(), 0.5, 4.0) for f in positives]
        neg = [read_wav(await f.read(), 1.0, 12.0) for f in negatives]
    except ValueError as e:
        raise HTTPException(400, str(e))
    u = uid()
    t0 = time.perf_counter()
    clf, base_max = await run_in_threadpool(train, WAKE_MODEL, pos, neg)
    pos_pass, base_pass, neg_false = await run_in_threadpool(evaluate, WAKE_MODEL, clf, THRESHOLD, pos, neg)
    WAKE_DIR.mkdir(parents=True, exist_ok=True)
    with open(model_path(u), "wb") as f:
        pickle.dump(clf, f)
    with _conn() as con:
        con.execute(
            """INSERT OR REPLACE INTO wake_voice
               (user_id, trained_at, positives, negatives, pos_pass, base_pass, neg_false, enabled)
               VALUES (?,?,?,?,?,?,?,1)""",
            (u, time.time(), len(pos), len(neg), pos_pass, base_pass, neg_false))
    print(f"[wake] 🎯 user {u}: personal model {len(pos)}+/{len(neg)}- in {time.perf_counter() - t0:.1f}s, "
          f"pakde {pos_pass}/{len(pos)} (base {base_pass}), galat {neg_false}/{len(neg)}")
    return {"voice": status(), "base_scores": [round(s, 3) for s in base_max]}


def weights(user_id: int) -> tuple[np.ndarray, float] | None:
    """🌙 Phone ke andar wale "Hey Aura" ke liye: poora personal model = 1536 number + 1 (scaler bhi inhi mein mila diya)."""
    clf = load_personal(user_id)
    if clf is None:
        return None
    scale, lr = clf[-2], clf[-1]
    w = lr.coef_[0] / scale.scale_
    return w.astype("<f4"), float(lr.intercept_[0] - (w * scale.mean_).sum())


@router.get("/api/wake/voice/weights")
def api_weights():
    got = weights(uid())
    return {"w": base64.b64encode(got[0].tobytes()).decode(), "b": got[1]} if got else {"w": None}


class Switch(BaseModel):
    enabled: bool


@router.patch("/api/wake/voice")
def api_switch(body: Switch):
    with _conn() as con:
        n = con.execute("UPDATE wake_voice SET enabled=? WHERE user_id=?", (int(body.enabled), uid())).rowcount
    if not n:
        raise HTTPException(404, "No personal wake model yet")
    return {"voice": status()}


@router.delete("/api/wake/voice")
def api_delete():
    u = uid()
    model_path(u).unlink(missing_ok=True)
    with _conn() as con:
        con.execute("DELETE FROM wake_voice WHERE user_id=?", (u,))
    return {"ok": True}


init_wake_voice()
