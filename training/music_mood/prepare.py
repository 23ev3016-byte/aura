"""DEAM (Creative Commons audio, MediaEval) → har gaane ka log-mel + valence/arousal label.

Chalao (training/music_mood mein):  ..\\.venv\\Scripts\\python prepare.py
Pehle data/ mein DEAM_audio.zip aur DEAM_Annotations.zip (README dekho).
Nikalta hai: data/mels.npz (float16 log-mel, har gaana alag) + data/labels.csv
"""
from __future__ import annotations

import io
import sys
import time
import zipfile
from math import gcd
from pathlib import Path

import numpy as np
import pandas as pd
import soundfile as sf
from scipy.signal import resample_poly

from features import SR, log_mel

DATA = Path(__file__).parent / "data"


def labels() -> pd.DataFrame:
    z = zipfile.ZipFile(DATA / "DEAM_Annotations.zip")
    base = "annotations/annotations averaged per song/song_level/"
    parts = []
    for f in ("static_annotations_averaged_songs_1_2000.csv", "static_annotations_averaged_songs_2000_2058.csv"):
        d = pd.read_csv(io.BytesIO(z.read(base + f)), skipinitialspace=True)
        d.columns = [c.strip() for c in d.columns]
        parts.append(d[["song_id", "valence_mean", "arousal_mean"]])
    out = pd.concat(parts).drop_duplicates("song_id").reset_index(drop=True)
    out["song_id"] = out["song_id"].astype(int)
    return out


def load_audio(raw: bytes) -> np.ndarray:
    x, sr = sf.read(io.BytesIO(raw), dtype="float32", always_2d=True)
    x = x.mean(axis=1)  # mono
    if sr != SR:
        g = gcd(int(sr), SR)
        x = resample_poly(x, SR // g, int(sr) // g).astype(np.float32)
    return x


def main():
    lab = labels()
    z = zipfile.ZipFile(DATA / "DEAM_audio.zip")
    names = {int(Path(n).stem): n for n in z.namelist() if n.lower().endswith(".mp3") and Path(n).stem.isdigit()}
    print(f"labels {len(lab)}, mp3 {len(names)}")
    mels, keep, t0 = {}, [], time.time()
    for i, row in lab.iterrows():
        sid = int(row.song_id)
        if sid not in names:
            continue
        try:
            spec = log_mel(load_audio(z.read(names[sid])))
        except Exception as e:  # toota hua mp3 → chhod do
            print(f"skip {sid}: {type(e).__name__}: {e}")
            continue
        mels[str(sid)] = spec.astype(np.float16)
        keep.append(row)
        if len(keep) % 100 == 0:
            print(f"{len(keep)} gaane, {time.time() - t0:.0f}s", flush=True)
    np.savez_compressed(DATA / "mels.npz", **mels)
    pd.DataFrame(keep).to_csv(DATA / "labels.csv", index=False)
    print(f"done: {len(keep)} gaane → data/mels.npz, data/labels.csv ({time.time() - t0:.0f}s)")


if __name__ == "__main__":
    sys.exit(main())
