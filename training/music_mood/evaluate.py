"""Test set (15% gaane, training/tuning mein kabhi nahi dekhe) pe imaandar naap.

  python evaluate.py [--name cnn_v1] [--onnx runs/cnn_v1/aura-music-mood.onnx]

Batata hai: R² (valence, arousal), 3-level vibe accuracy (dheema/udaas, shaant, tez/khush), ulti galti %,
aur "sabse aam level bolo" wala baseline. Ek 10-sec tukda (browser bhi itna hi sunta hai) aur poora gaana.
Vibe ki asli label: (valence+arousal)/2 ke train-set tertiles. Prediction ke cut points: features.VIBE_CUTS (val se).
"""
from __future__ import annotations

import argparse
import json

import numpy as np
import torch

from features import to_mood
from train import RUNS, AuraMusicMoodNet, crops, load_data, r2, split

LEVELS = ["sad", "calm", "happy"]


def report(name, y, p, truth):
    rv, ra = r2(y, p)
    pt = np.array([LEVELS.index(to_mood(float(a), float(b))) for a, b in p])
    acc = float((pt == truth).mean())
    rec = {LEVELS[k]: round(float((pt[truth == k] == k).mean()), 3) for k in range(3)}
    opp = float((np.abs(pt - truth) == 2).mean())
    print(f"{name}: R² valence {rv:.3f} arousal {ra:.3f} | vibe acc {acc:.1%} | recall {rec} | ulti galti {opp:.1%}")
    return dict(r2_valence=float(rv), r2_arousal=float(ra), vibe_acc=acc, recall=rec, opposite_end=opp)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", default="cnn_v1")
    ap.add_argument("--onnx", default="")
    a = ap.parse_args()
    _, specs, y = load_data()
    tr, _, te = split(len(specs))
    s = y.mean(1)
    t1, t2 = np.quantile(s[tr], [1 / 3, 2 / 3])
    truth = np.where(s[te] < t1, 0, np.where(s[te] < t2, 1, 2))
    base = max(float((truth == k).mean()) for k in range(3))
    out = {"n_test": len(te), "truth_cuts": [float(t1), float(t2)], "baseline_majority": base}
    print(f"test gaane {len(te)} | baseline (sabse aam level): {base:.1%}")

    if a.onnx:
        import onnxruntime as ort

        sess = ort.InferenceSession(a.onnx)
        f = lambda xb: sess.run(None, {"mel": xb.astype(np.float32)})[0]  # noqa: E731
    else:
        model = AuraMusicMoodNet()
        model.load_state_dict(torch.load(RUNS / a.name / "best.pt"))
        model.eval()
        f = lambda xb: model(torch.from_numpy(xb)).detach().numpy()  # noqa: E731

    full = np.stack([f(np.stack(crops(specs[i], 8, None))).mean(0) for i in te])
    one = np.stack([f(np.stack(crops(specs[i], 1, None)[:1]))[0] for i in te])
    mid = np.stack([f(np.stack([crops(specs[i], 3, None)[1]]))[0] for i in te])
    out["one_10s_middle"] = report("ek 10s tukda (beech)", y[te], mid, truth)
    out["one_10s_start"] = report("ek 10s tukda (shuru)", y[te], one, truth)
    out["full_song_8_crops"] = report("poora gaana (8 tukde)", y[te], full, truth)
    (RUNS / a.name / f"test_{'onnx' if a.onnx else 'torch'}.json").write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
