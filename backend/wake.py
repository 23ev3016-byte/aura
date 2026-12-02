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
if _raw.endswith(".onnx"):
    _path = Path(_raw) if Path(_raw).is_absolute() else BASE / _raw
    if not _path.exists():
        raise FileNotFoundError(f"Wake model nahi mila: {_path}")
    WAKE_MODEL = str(_path)
else:
    WAKE_MODEL = _raw

THRESHOLD = float(os.getenv("WAKE_THRESHOLD", "0.5"))
CHUNK = 1280            # 80 ms @ 16 kHz (openWakeWord ka frame size)
LEVEL_EVERY = 12        # ~1 sec mein ek baar score UI ko bhejo
COOLDOWN_FRAMES = 25    # wake ke baad ~2 sec tak dobara trigger nahi

print(f"🗣️ Wake model: {WAKE_MODEL} | threshold {THRESHOLD}")

router = APIRouter()


@router.websocket("/ws/wake")
async def wake(ws: WebSocket):
    await ws.accept()
    # Har connection ka apna model (andar audio ka state hota hai)
    model = Model(wakeword_models=[WAKE_MODEL], inference_framework="onnx")
    name = list(model.models.keys())[0]
    await ws.send_json({"type": "ready", "model": name})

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
                score = float(model.predict(frame)[name])
                level = max(level, score)
                frames += 1
                if frames % LEVEL_EVERY == 0:
                    await ws.send_json({"type": "level", "score": round(level, 3)})
                    level = 0.0
                if cooldown > 0:
                    cooldown -= 1
                    continue
                if score >= THRESHOLD:
                    await ws.send_json({"type": "wake", "score": round(score, 3)})
                    cooldown = COOLDOWN_FRAMES
                    model.reset()
    except WebSocketDisconnect:
        pass