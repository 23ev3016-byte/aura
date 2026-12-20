"""Trained music-mood model → browser ke liye ONNX.

Contract (frontend/src/lib/musicMood.ts):
  input  "mel"  [N, 64, 311] float32 log-mel dB (melFeatures.ts / features.py)
  output "va"   [N, 2] valence, arousal (-1..1)

Model chhota hai (~1–2 MB float32), isliye int8 ki zaroorat nahi.

  python export.py [--name cnn_v1]  →  runs/<name>/aura-music-mood.onnx
"""
from __future__ import annotations

import argparse
import json

import numpy as np
import onnxruntime as ort
import torch

from features import CLIP_FRAMES, N_MELS
from train import RUNS, AuraMusicMoodNet, crops, load_data, split


@torch.no_grad()
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", default="cnn_v1")
    a = ap.parse_args()
    run = RUNS / a.name
    model = AuraMusicMoodNet()
    model.load_state_dict(torch.load(run / "best.pt"))
    model.eval()
    path = run / "aura-music-mood.onnx"
    torch.onnx.export(
        model, (torch.zeros(1, N_MELS, CLIP_FRAMES),), str(path), input_names=["mel"], output_names=["va"],
        dynamic_axes={"mel": {0: "n"}, "va": {0: "n"}}, opset_version=17, dynamo=False,
    )
    _, specs, _ = load_data()
    _, va, _ = split(len(specs))
    x = np.stack([crops(specs[i], 1, None)[0] for i in va[:32]]).astype(np.float32)
    s = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    diff = float(np.abs(s.run(None, {"mel": x})[0] - model(torch.from_numpy(x)).numpy()).max())
    print(f"ONNX vs torch max diff {diff:.2e}")
    assert diff < 1e-3
    info = {"file_mb": round(path.stat().st_size / 1e6, 2), "onnx_vs_torch_max_diff": diff}
    (run / "export.json").write_text(json.dumps(info, indent=1))
    print(info)


if __name__ == "__main__":
    main()
