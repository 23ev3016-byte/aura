"""ONNX model(s) ko FER+ test set (PrivateTest) par jaancho — browser jaisa input.

  python evaluate.py                       → abhi wala model (emotion-ferplus-8.onnx)
  python evaluate.py path/to/model.onnx    → koi bhi model, same input contract:
                                             [1,1,64,64] float32 grayscale 0..255 → 8 logits
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort

from common import HERE, load, report, resize64

DEFAULT = HERE.parent.parent / "frontend" / "public" / "models" / "emotion-ferplus-8.onnx"


def run(path: Path, x: np.ndarray) -> np.ndarray:
    s = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    name = s.get_inputs()[0].name
    batch = s.get_inputs()[0].shape[0]
    bs = 256 if not isinstance(batch, int) else batch
    out = []
    for i in range(0, len(x), bs):
        out.append(s.run(None, {name: x[i : i + bs, None]})[0].reshape(-1, 8))
    return np.concatenate(out)


def main() -> int:
    paths = [Path(p) for p in sys.argv[1:]] or [DEFAULT]
    imgs, votes = load(2)
    x = resize64(imgs)
    results = {}
    for p in paths:
        logits = run(p, x)
        results[p.name] = report(logits, votes, p.name)
        # 🪞 ulta (mirror) chehra: achha model dono taraf same bole
        flip = run(p, x[:, :, ::-1].copy())
        same = float((flip.argmax(1) == logits.argmax(1)).mean())
        print(f"   mirror consistency {same:.1%}")
        results[p.name]["mirror_consistency"] = same
    print(json.dumps({k: {"accuracy": round(v["accuracy"], 4)} for k, v in results.items()}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
