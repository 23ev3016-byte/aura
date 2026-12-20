"""🎵 Aura ka apna music-mood model: 10 sec gaana sun ke valence (khush↔udaas) aur arousal (josh↔shaant) batao.

Data: DEAM (MediaEval, Creative Commons gaane) — prepare.py pehle chalao.
Model: chhota CNN, log-mel dB [N, 64, 311] andar → [N, 2] (valence, arousal, -1..1) bahar.
       Normalization (har tukda apne mean/std se) model ke andar hai, taaki browser bas dB bheje.

  python train.py            → poori training (laptop CPU, ~10–15 min)
  python train.py --quick    → 1 min ka pipeline check

Split gaane ke hisaab se hai (ek gaane ke tukde train aur test dono mein nahi jaate): 70% train / 15% val / 15% test.
Test set sirf evaluate.py mein, aakhri baar. Best model (val loss): runs/<name>/best.pt
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import pandas as pd
import torch
import torch.nn as nn
import torch.nn.functional as F

from features import CLIP_FRAMES, N_MELS

HERE = Path(__file__).parent
DATA = HERE / "data"
RUNS = HERE / "runs"


class AuraMusicMoodNet(nn.Module):
    def __init__(self, drop: float = 0.3):
        super().__init__()
        chans = [1, 16, 32, 64, 128]
        blocks = []
        for i in range(4):
            # pehla block (poori resolution) mein ek hi conv — CPU pe sabse mehnga hissa wahi hai
            for j in range(1 if i == 0 else 2):
                blocks += [
                    nn.Conv2d(chans[i] if j == 0 else chans[i + 1], chans[i + 1], 3, padding=1, bias=False),
                    nn.BatchNorm2d(chans[i + 1]),
                    nn.ReLU(inplace=True),
                ]
            blocks.append(nn.MaxPool2d(2))
        self.body = nn.Sequential(*blocks)
        self.head = nn.Sequential(nn.Dropout(drop), nn.Linear(chans[-1] * 2, 64), nn.ReLU(inplace=True), nn.Linear(64, 2))

    def forward(self, x):  # x: [N, 64, T] dB
        m = x.mean(dim=(1, 2), keepdim=True)
        s = x.std(dim=(1, 2), keepdim=True).clamp_min(1e-3)
        h = self.body(((x - m) / s).unsqueeze(1))  # [N, C, f, t]
        h = h.mean(dim=2)  # frequency pe average → [N, C, t]
        h = torch.cat([h.mean(dim=2), h.amax(dim=2)], dim=1)  # time pe mean + max
        return torch.tanh(self.head(h))


def load_data():
    lab = pd.read_csv(DATA / "labels.csv")
    z = np.load(DATA / "mels.npz")
    specs = [z[str(int(s))].astype(np.float32) for s in lab.song_id]
    y = np.stack([(lab.valence_mean.values - 5) / 4, (lab.arousal_mean.values - 5) / 4], 1).astype(np.float32)
    return lab, specs, y


def split(n: int, seed: int = 7):
    """Hamesha ek jaisa split (evaluate.py bhi yahi use karta hai)."""
    idx = np.random.default_rng(seed).permutation(n)
    a, b = int(n * 0.70), int(n * 0.85)
    return idx[:a], idx[a:b], idx[b:]


def crops(spec: np.ndarray, k: int, rng: np.random.Generator | None):
    """k tukde (CLIP_FRAMES lambe). rng=None → barabar doori pe (eval), warna random (train)."""
    T = spec.shape[1]
    if T < CLIP_FRAMES:
        spec = np.pad(spec, ((0, 0), (0, CLIP_FRAMES - T)), mode="edge")
        T = CLIP_FRAMES
    if rng is None:
        starts = np.linspace(0, T - CLIP_FRAMES, k).astype(int)
    else:
        starts = rng.integers(0, T - CLIP_FRAMES + 1, k)
    return [spec[:, s : s + CLIP_FRAMES] for s in starts]


def augment(x: torch.Tensor, g: torch.Generator) -> torch.Tensor:
    """Mic/phone jaisa farak: loudness, spectral tilt (chhota speaker = kam bass), thoda shor, SpecAugment."""
    n, F_, T = x.shape
    x = x + torch.empty(n, 1, 1).uniform_(-15, 15, generator=g)  # tez/dheema
    tilt = torch.empty(n, 1, 1).uniform_(-12, 6, generator=g) * (1 - torch.linspace(0, 1, F_).view(1, F_, 1))
    x = x + tilt  # bass kam/zyada
    noise_db = torch.empty(n, 1, 1).uniform_(-40, -10, generator=g) + x.amax(dim=(1, 2), keepdim=True)
    noisy = torch.rand(n, generator=g) < 0.5
    x = torch.where(noisy.view(n, 1, 1), 10 * torch.log10(10 ** (x / 10) + 10 ** (noise_db / 10)), x)  # room noise
    for i in range(n):
        f0 = int(torch.randint(0, F_ - 8, (1,), generator=g))
        x[i, f0 : f0 + int(torch.randint(0, 8, (1,), generator=g))] = x[i].mean()
        t0 = int(torch.randint(0, T - 40, (1,), generator=g))
        x[i, :, t0 : t0 + int(torch.randint(0, 40, (1,), generator=g))] = x[i].mean()
    return x


@torch.no_grad()
def predict_songs(model, specs, k: int = 8):
    """Har gaane ke k tukdon ka average."""
    model.eval()
    out = []
    for s in specs:
        xb = torch.from_numpy(np.stack(crops(s, k, None)))
        out.append(model(xb).mean(0).numpy())
    return np.stack(out)


def r2(y, p):
    return 1 - ((y - p) ** 2).sum(0) / ((y - y.mean(0)) ** 2).sum(0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--epochs", type=int, default=40)
    ap.add_argument("--crops", type=int, default=4, help="har epoch mein har gaane ke random tukde")
    ap.add_argument("--bs", type=int, default=32)
    ap.add_argument("--lr", type=float, default=2e-3)
    ap.add_argument("--name", default="cnn_v1")
    ap.add_argument("--threads", type=int, default=0)
    ap.add_argument("--quick", action="store_true")
    a = ap.parse_args()
    if a.threads:
        torch.set_num_threads(a.threads)
    torch.manual_seed(0)
    rng = np.random.default_rng(0)
    g = torch.Generator().manual_seed(0)

    lab, specs, y = load_data()
    tr, va, _ = split(len(specs))
    if a.quick:
        tr, va, a.epochs = tr[:120], va[:40], 2
    run = RUNS / a.name
    run.mkdir(parents=True, exist_ok=True)
    model = AuraMusicMoodNet()
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=1e-3)
    steps = a.epochs * ((len(tr) * a.crops + a.bs - 1) // a.bs)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=a.lr, total_steps=steps, pct_start=0.15)
    print(f"train {len(tr)} | val {len(va)} gaane | params {sum(p.numel() for p in model.parameters())/1e3:.0f}k", flush=True)
    best, log = 1e9, []
    for ep in range(1, a.epochs + 1):
        t0 = time.time()
        model.train()
        X = [c for i in tr for c in crops(specs[i], a.crops, rng)]
        Y = np.repeat(y[tr], a.crops, axis=0)
        order = rng.permutation(len(X))
        tot = 0.0
        for b in range(0, len(order), a.bs):
            j = order[b : b + a.bs]
            xb = augment(torch.from_numpy(np.stack([X[i] for i in j])), g)
            loss = F.mse_loss(model(xb), torch.from_numpy(Y[j]))
            opt.zero_grad()
            loss.backward()
            opt.step()
            sched.step()
            tot += loss.item() * len(j)
        pv = predict_songs(model, [specs[i] for i in va])
        vl = float(((pv - y[va]) ** 2).mean())
        rv, ra = r2(y[va], pv)
        row = dict(epoch=ep, train_mse=tot / len(order), val_mse=vl, val_r2_valence=float(rv), val_r2_arousal=float(ra), sec=time.time() - t0)
        log.append(row)
        flag = ""
        if vl < best:
            best = vl
            torch.save(model.state_dict(), run / "best.pt")
            flag = " *"
        print(f"ep {ep:2d} train {row['train_mse']:.4f} val {vl:.4f} R² val {rv:.2f} ar {ra:.2f} ({row['sec']:.0f}s){flag}", flush=True)
        (run / "log.json").write_text(json.dumps(log, indent=1))
    print(f"best val mse {best:.4f} → {run / 'best.pt'}")


if __name__ == "__main__":
    main()
