"""Step 8.1: data taiyaar karo (FER2013 photos + FER+ labels).

- FER2013: 35,887 chehre, 48x48 grayscale (ICML 2013 challenge, research use).
- FER+ (Microsoft, MIT license): har photo ko 10 logon ne label kiya, 10 khaane:
  neutral, happiness, surprise, sadness, anger, disgust, fear, contempt, unknown, NF.

Output: data/ferplus.npz
  images  uint8  [N, 48, 48]
  votes   float32 [N, 8]   (8 emotions ke vote, Aura ke EMOTIONS order mein)
  split   uint8  [N]       0 = train, 1 = val (PublicTest), 2 = test (PrivateTest)

Chalao:  training/.venv/Scripts/python.exe training/face_emotion/prepare.py
"""

from __future__ import annotations

import io
import sys
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
FER_URL = "https://huggingface.co/datasets/chitradrishti/fer2013/resolve/main/fer2013.csv.zip"
FERPLUS_URL = "https://raw.githubusercontent.com/microsoft/FERPlus/master/fer2013new.csv"

# FER+ ke pehle 8 khaane = Aura ke EMOTIONS (emotionModel.ts) ka order
FERPLUS_COLS = ["neutral", "happiness", "surprise", "sadness", "anger", "disgust", "fear", "contempt"]
# FER2013 ke apne labels (0..6), sirf alignment check ke liye
FER_TO_PLUS = {0: 4, 1: 5, 2: 6, 3: 1, 4: 3, 5: 2, 6: 0}  # angry, disgust, fear, happy, sad, surprise, neutral


def fetch(url: str, dest: Path) -> Path:
    if dest.exists():
        return dest
    print("⬇️ ", url)
    req = urllib.request.Request(url, headers={"User-Agent": "aura-training/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        dest.write_bytes(r.read())
    return dest


def main() -> int:
    DATA.mkdir(parents=True, exist_ok=True)
    zpath = fetch(FER_URL, DATA / "fer2013.csv.zip")
    ppath = fetch(FERPLUS_URL, DATA / "fer2013new.csv")

    with zipfile.ZipFile(zpath) as z:
        name = next(n for n in z.namelist() if n.endswith(".csv") and not n.startswith("__MACOSX"))
        fer = pd.read_csv(io.BytesIO(z.read(name)))
    plus = pd.read_csv(ppath)
    print(f"FER2013 rows {len(fer)}, FER+ rows {len(plus)}")
    assert len(fer) == len(plus) == 35887, "row count galat: yeh original FER2013 nahi"
    assert (fer["Usage"].values == plus["Usage"].values).all(), "Usage column match nahi"

    votes_all = plus[FERPLUS_COLS].to_numpy(np.float32)
    unknown_nf = plus[["unknown", "NF"]].to_numpy(np.float32).sum(1)

    # ✅ Alignment check: FER+ ka majority label aur FER2013 ka purana label zyada-tar milne chahiye.
    has = votes_all.sum(1) > 0
    maj = votes_all.argmax(1)
    old = fer["emotion"].map(FER_TO_PLUS).to_numpy()
    agree = float((maj[has] == old[has]).mean())
    print(f"FER+ majority vs FER2013 label agreement: {agree:.1%}")
    assert agree > 0.6, "labels sahi row se jude nahi lagte"

    # Rakho sirf: chehra hai (NF kam), aur kam se kam aadhe vote 8 emotions mein
    keep = has & (votes_all.sum(1) >= unknown_nf) & plus["Image name"].notna().to_numpy()
    imgs = np.stack([np.array(p.split(), dtype=np.uint8).reshape(48, 48) for p in fer["pixels"]])
    split = fer["Usage"].map({"Training": 0, "PublicTest": 1, "PrivateTest": 2}).to_numpy(np.uint8)

    imgs, votes, split = imgs[keep], votes_all[keep], split[keep]
    out = DATA / "ferplus.npz"
    np.savez_compressed(out, images=imgs, votes=votes, split=split)
    for s, n in [(0, "train"), (1, "val"), (2, "test")]:
        m = split == s
        dist = np.bincount(votes[m].argmax(1), minlength=8)
        print(f"{n:5s} {m.sum():6d}  majority per class {dict(zip(FERPLUS_COLS, dist.tolist()))}")
    print("💾", out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
