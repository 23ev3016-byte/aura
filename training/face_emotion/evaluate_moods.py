"""3 mood (bright / calm / low) aur "normal chehra" calibration ki jaanch, FER+ photos par.

  python evaluate_moods.py     → saare faisle validation set par, aakhri number test set par

Calibration ki asli jaanch ke liye ek hi insaan ki kai photos chahiye (FER+ mein nahi hain). Isliye do cheezein naapte hain:
  nuksaan : kisi AUR ka normal chehra baseline ban jaaye (sabse buri haalat) toh accuracy kitni girti hai
  fayda   : jo shaant chehre "low" padhe gaye, unmein se kitne apni hi baseline se theek hote (upar ki seema)
"""

from __future__ import annotations

import numpy as np

from common import HERE, load, resize64
from evaluate import run

MODEL = HERE.parent.parent / "frontend" / "public" / "models" / "aura-emotion-v1.int8.onnx"
GROUPS = {"bright": [1, 2], "calm": [0], "low": [3, 4, 5, 6, 7]}  # common.EMOTIONS ke index


def grouped(p: np.ndarray) -> np.ndarray:
    return np.stack([p[:, ix].sum(1) for ix in GROUPS.values()], 1)


def softmax(z: np.ndarray) -> np.ndarray:
    e = np.exp(z - z.max(1, keepdims=True))
    return e / e.sum(1, keepdims=True)


def score(name: str, pred: np.ndarray, truth: np.ndarray) -> float:
    rec = "  ".join(f"{g} {(pred[truth == i] == i).mean():.1%}" for i, g in enumerate(GROUPS))
    acc = float((pred == truth).mean())
    print(f"{name:<34} accuracy {acc:.1%}   {rec}")
    return acc


def shift(rest: np.ndarray, ref: np.ndarray, cap: float) -> np.ndarray:
    """Is insaan ka normal chehra, aam normal chehre se kitna alag padha jaata hai (calm ke mukable, seema ke andar)."""
    d = (rest - rest[:, 1:2]) - (ref - ref[1])
    return np.clip(d, -cap, cap)


def main() -> None:
    data = {}
    for split, name in ((1, "val"), (2, "test")):
        imgs, votes = load(split)
        z = run(MODEL, resize64(imgs))
        data[name] = (z, np.log(grouped(softmax(z)) + 1e-4), grouped(votes.astype(float)).argmax(1))
    first = {i: g for g, ix in enumerate(GROUPS.values()) for i in ix}
    for name, (z, lp, y) in data.items():
        score(f"{name}: top of 8", np.array([first[i] for i in z.argmax(1)]), y)
        score(f"{name}: sum of groups", lp.argmax(1), y)

    # Calm ko thoda sahara: jodne par 5 "low" emotions milke shaant chehre ko bhi low bana dete hain
    _, lp, y = data["val"]
    grid = np.arange(0, 1.51, 0.1)
    bias = float(grid[np.argmax([(np.argmax(lp + [0, b, 0], 1) == y).mean() for b in grid])])
    print(f"calm bias (val par chuna): {bias:.1f}")
    for name, (z, lp, y) in data.items():
        lp += [0, bias, 0]
        score(f"{name}: sum + calm bias", lp.argmax(1), y)

    _, lp, y = data["val"]
    ref = np.median(lp[y == 1], axis=0)
    print("ref (normal chehra, bias ke saath, bright/calm/low):", ref.round(3).tolist())
    rng = np.random.default_rng(0)
    for name in ("val", "test"):
        _, lp, y = data[name]
        base = (lp.argmax(1) == y).mean()
        calm = np.flatnonzero(y == 1)
        wrong = calm[lp[calm].argmax(1) == 2]
        for cap in (0.5, 1.0, 1.5, 2.0, 3.0):
            other = lp[rng.choice(calm, (20, len(y)))]
            hurt = np.mean([(np.argmax(lp - shift(o, ref, cap), 1) == y).mean() for o in other])
            fixed = (np.argmax(lp[wrong] - shift(lp[wrong], ref, cap), 1) == 1).mean()
            print(f"{name} cap {cap}: galat baseline {hurt - base:+.1%}   low->calm theek {fixed:.0%} (n={len(wrong)})")


if __name__ == "__main__":
    main()
