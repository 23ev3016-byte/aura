"""Step 8.3: trained model → browser ke liye ONNX file.

Browser wala contract wahi rehta hai (emotionModel.ts mein sirf file ka naam badlega):
  input  [N,1,64,64] float32 grayscale 0..255
  output [N,8] logits, order = neutral, happy, surprise, sad, angry, disgust, fear, contempt

Model ke andar do chhoti cheezein (dono sirf val set par tay hoti hain, test set ko chhua nahi jaata):
  - mirror average: chehra aur uska ulta (mirror) dono dekh ke average (val par fayda ho tabhi)
  - class bias: kam aane wali emotions (sad, fear...) ko thoda sa boost, agar isse
    val par macro-recall badhe aur accuracy 0.5 point se zyada na gire

  python export.py runs/resnet18_v1/best.pt  →  runs/resnet18_v1/aura-emotion.onnx (+ int8 copy)
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch
import torch.nn as nn

from common import EMOTIONS, load, resize64
from train import AuraEmotionNet


class Deploy(nn.Module):
    def __init__(self, net: nn.Module, mirror: bool, bias: list[float]):
        super().__init__()
        self.net = net
        self.mirror = mirror
        self.register_buffer("bias", torch.tensor(bias, dtype=torch.float32))

    def forward(self, x):
        y = self.net(x)
        if self.mirror:
            y = 0.5 * (y + self.net(torch.flip(x, dims=[3])))
        return y + self.bias


def scores(logits: np.ndarray, truth: np.ndarray) -> tuple[float, float]:
    pred = logits.argmax(1)
    acc = float((pred == truth).mean())
    rec = [float((pred[truth == i] == i).mean()) for i in range(len(EMOTIONS)) if (truth == i).any()]
    return acc, float(np.mean(rec))


def tune_bias(logits: np.ndarray, truth: np.ndarray) -> list[float]:
    """Coordinate search, sirf val par. Accuracy 0.5 point se zyada na gire."""
    base_acc, _ = scores(logits, truth)
    b = np.zeros(len(EMOTIONS), dtype=np.float32)
    grid = np.arange(0.0, 1.51, 0.25)
    for _ in range(2):
        for c in range(1, len(EMOTIONS)):  # neutral (0) ko boost nahi
            best_v, best_m = b[c], -1.0
            for v in grid:
                t = b.copy()
                t[c] = v
                acc, macro = scores(logits + t, truth)
                if acc >= base_acc - 0.005 and macro > best_m + 1e-9:
                    best_v, best_m = v, macro
            b[c] = best_v
    return b.round(2).tolist()


@torch.no_grad()
def main() -> int:
    ck_path = Path(sys.argv[1])
    out_dir = ck_path.parent
    torch.set_num_threads(1)
    net = AuraEmotionNet(pretrained=False)
    net.load_state_dict(torch.load(ck_path, weights_only=False)["model"])
    net.eval()

    va_img, va_votes = load(1)
    xva = torch.from_numpy(resize64(va_img)).unsqueeze(1)
    truth = va_votes.argmax(1)
    plain = torch.cat([net(xva[i : i + 256]) for i in range(0, len(xva), 256)]).numpy()
    flip = torch.cat([net(xva[i : i + 256].flip(3)) for i in range(0, len(xva), 256)]).numpy()
    acc_p, mac_p = scores(plain, truth)
    acc_m, mac_m = scores(0.5 * (plain + flip), truth)
    mirror = acc_m > acc_p
    base = 0.5 * (plain + flip) if mirror else plain
    bias = tune_bias(base, truth)
    acc_b, mac_b = scores(base + np.array(bias), truth)
    info = {
        "val_plain": [acc_p, mac_p], "val_mirror": [acc_m, mac_m], "mirror": mirror,
        "bias": dict(zip(EMOTIONS, bias)), "val_final": [acc_b, mac_b],
    }
    print(json.dumps(info, indent=1))

    model = Deploy(net, mirror, bias).eval()
    onnx_path = out_dir / "aura-emotion.onnx"
    dummy = torch.zeros(1, 1, 64, 64)
    torch.onnx.export(
        model, (dummy,), str(onnx_path), input_names=["gray64"], output_names=["logits"],
        dynamic_axes={"gray64": {0: "n"}, "logits": {0: "n"}}, opset_version=17, dynamo=False,
    )
    # ✅ parity: ONNX aur PyTorch ek jaisa bolein
    s = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    x = xva[:64].numpy()
    diff = float(np.abs(s.run(None, {"gray64": x})[0] - model(xva[:64]).numpy()).max())
    print(f"ONNX vs torch max diff {diff:.2e}")
    assert diff < 1e-3

    # 🗜️ int8 copy (chhoti file, phone par jaldi download). Accuracy evaluate.py se jaancho.
    from onnxruntime.quantization import CalibrationDataReader, QuantFormat, QuantType, quantize_static
    from onnxruntime.quantization.shape_inference import quant_pre_process

    class Calib(CalibrationDataReader):
        def __init__(self):
            tr_img, _ = load(0)
            rng = np.random.default_rng(0)
            pick = resize64(tr_img[rng.choice(len(tr_img), 300, replace=False)])
            self.it = iter([{"gray64": p[None, None]} for p in pick])

        def get_next(self):
            return next(self.it, None)

    pre = out_dir / "aura-emotion.pre.onnx"
    quant_pre_process(str(onnx_path), str(pre))
    q_path = out_dir / "aura-emotion.int8.onnx"
    quantize_static(str(pre), str(q_path), Calib(), quant_format=QuantFormat.QDQ,
                    activation_type=QuantType.QUInt8, weight_type=QuantType.QInt8, per_channel=True)
    pre.unlink(missing_ok=True)
    info["files_mb"] = {p.name: round(p.stat().st_size / 1e6, 1) for p in (onnx_path, q_path)}
    (out_dir / "export.json").write_text(json.dumps(info, indent=1), encoding="utf-8")
    print(info["files_mb"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
