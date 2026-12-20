"""Shared helpers: data load, scoring. (Aura ke EMOTIONS order = FER+ order)"""

from __future__ import annotations

from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
RUNS = HERE / "runs"
EMOTIONS = ["neutral", "happy", "surprise", "sad", "angry", "disgust", "fear", "contempt"]
SIZE = 64  # browser model ko 64x64 grayscale (0..255) deta hai


def load(split: int):
    d = np.load(DATA / "ferplus.npz")
    m = d["split"] == split
    return d["images"][m], d["votes"][m]


def resize64(imgs: np.ndarray) -> np.ndarray:
    """48x48 → 64x64 bilinear, float32 0..255 (browser canvas jaisa)."""
    from PIL import Image

    return np.stack(
        [np.asarray(Image.fromarray(i).resize((SIZE, SIZE), Image.BILINEAR), dtype=np.float32) for i in imgs]
    )


def report(logits: np.ndarray, votes: np.ndarray, name: str) -> dict:
    """Majority-vote accuracy (FER+ ka standard) + har emotion ka recall."""
    pred = logits.argmax(1)
    truth = votes.argmax(1)
    acc = float((pred == truth).mean())
    rec = {}
    for i, e in enumerate(EMOTIONS):
        m = truth == i
        rec[e] = float((pred[m] == i).mean()) if m.any() else float("nan")
    macro = float(np.nanmean(list(rec.values())))
    print(f"{name}: accuracy {acc:.2%}  macro-recall {macro:.2%}")
    print("   " + "  ".join(f"{e} {v:.0%}" for e, v in rec.items()))
    return {"accuracy": acc, "macro_recall": macro, "recall": rec}
