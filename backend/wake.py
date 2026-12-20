import os
from pathlib import Path

import numpy as np
from dotenv import load_dotenv
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from openwakeword.model import Model

# .env yahin padho (main.py ise .env load hone se pehle import karta hai)
BASE = Path(__file__).parent
load_dotenv(BASE / ".env")

# "hey_jarvis" = ready-made model | "models/hey_aura.onnx" = apna model
_raw = os.getenv("WAKE_MODEL", "hey_jarvis")
WAKE_MODEL: str | None = _raw
if _raw.endswith(".onnx"):
    _path = Path(_raw) if Path(_raw).is_absolute() else BASE / _raw
    # File na mile toh poora backend crash na ho: sirf wake word band (Live ka "Abhi jagao" button chalta rahe)
    WAKE_MODEL = str(_path) if _path.exists() else None
    if WAKE_MODEL is None:
        print(f"⚠️ Wake model nahi mila: {_path} → wake word band, baaki sab chalega")

THRESHOLD = float(os.getenv("WAKE_THRESHOLD", "0.5"))
CHUNK = 1280            # 80 ms @ 16 kHz (openWakeWord ka frame size)
LEVEL_EVERY = 12        # ~1 sec mein ek baar score UI ko bhejo
COOLDOWN_FRAMES = 25    # wake ke baad ~2 sec tak dobara trigger nahi
# 🖥️ Har sunne wala user server ka CPU leta hai (lagataar audio). Public link par ek saath kitne.
MAX_STREAMS = int(os.getenv("MAX_WAKE_STREAMS", "6") or 6)
_active = 0

print(f"🗣️ Wake model: {WAKE_MODEL} | threshold {THRESHOLD}")

router = APIRouter()


@router.websocket("/ws/wake")
async def wake(ws: WebSocket):
    global _active
    await ws.accept()
    if _active >= MAX_STREAMS:
        await ws.send_json({"type": "error", "message": "Abhi bahut log \"Hey Aura\" use kar rahe hain. ⚡ Abhi jagao button dabao."})
        await ws.close()
        return
    _active += 1
    try:
        await _wake(ws)
    finally:
        _active -= 1


async def _wake(ws: WebSocket):
    if WAKE_MODEL is None:
        await ws.send_json({"type": "error", "message": "Wake word model nahi mila (backend .env mein WAKE_MODEL dekho)"})
        await ws.close()
        return
    # Har connection ka apna model (andar audio ka state hota hai)
    try:
        model = Model(wakeword_models=[WAKE_MODEL], inference_framework="onnx")
    except Exception as e:
        print(f"[wake] model load fail: {type(e).__name__}: {e}")
        await ws.send_json({"type": "error", "message": "Wake word model load nahi hua"})
        await ws.close()
        return
    name = list(model.models.keys())[0]
    # 🎯 User ne apni aawaz sikhayi hai (aur chalu hai) → base model + uski "personal parchi" dono
    from db import uid
    from wake_voice import Decider, load_personal
    personal = load_personal(uid())
    decider = Decider(THRESHOLD, personal)
    await ws.send_json({"type": "ready", "model": name, "personal": personal is not None})

    buf = np.zeros(0, dtype=np.int16)
    cooldown = 0
    frames = 0
    level = 0.0
    try:
        while True:
            data = await ws.receive_bytes()  # 🎤 16kHz PCM tukde
            buf = np.concatenate([buf, np.frombuffer(data, dtype=np.int16)])
            while len(buf) >= CHUNK:
                frame, buf = buf[:CHUNK], buf[CHUNK:]
                base = float(model.predict(frame)[name])
                feats = model.preprocessor.get_features(model.model_inputs[name])[0] if personal is not None else None
                woke, score = decider.step(base, feats)
                level = max(level, score)
                frames += 1
                if frames % LEVEL_EVERY == 0:
                    await ws.send_json({"type": "level", "score": round(level, 3)})
                    level = 0.0
                if cooldown > 0:
                    cooldown -= 1
                    continue
                if woke:
                    await ws.send_json({"type": "wake", "score": round(score, 3)})
                    cooldown = COOLDOWN_FRAMES
                    model.reset()
                    decider.reset()
    except WebSocketDisconnect:
        pass