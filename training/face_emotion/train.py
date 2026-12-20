"""Step 8.2: Aura ka apna face-emotion model train karo (CPU par chal jaata hai).

Model: ResNet-18 (ImageNet weights se shuru) → 8 emotions.
Labels: FER+ ke 10 logon ke vote ka distribution (sirf ek "sahi" jawab nahi),
        kyunki chehre aksar mile-jule hote hain (thoda sad + thoda neutral).
Input contract (browser jaisa): [N,1,64,64] grayscale 0..255 → 8 logits.

  python train.py                 → poori training (~6 min/epoch on a laptop i3)
  python train.py --quick         → 2 min ka pipeline check (chhota data)
  python train.py --resume        → ruki hui training wahin se

Best model (val accuracy ke hisaab se): runs/<name>/best.pt
"""

from __future__ import annotations

import argparse
import json
import math
import time

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
import torchvision

from common import EMOTIONS, RUNS, SIZE, load, resize64


class AuraEmotionNet(nn.Module):
    """Grayscale 0..255 andar, logits bahar. Normalisation model ke andar hi hai,
    taaki browser ka code (emotionModel.ts) badalna na pade."""

    def __init__(self, pretrained: bool = True):
        super().__init__()
        w = torchvision.models.ResNet18_Weights.IMAGENET1K_V1 if pretrained else None
        net = torchvision.models.resnet18(weights=w)
        # 3-channel pehli layer → 1-channel (teen rangon ke weights jod ke)
        conv = net.conv1
        net.conv1 = nn.Conv2d(1, 64, 7, 2, 3, bias=False)
        with torch.no_grad():
            net.conv1.weight.copy_(conv.weight.sum(1, keepdim=True))
        net.fc = nn.Linear(net.fc.in_features, len(EMOTIONS))
        self.net = net
        # ImageNet ka grayscale mean/std (0.299R+0.587G+0.114B)
        self.register_buffer("mean", torch.tensor(0.449 * 255))
        self.register_buffer("std", torch.tensor(0.226 * 255))

    def forward(self, x):
        return self.net((x - self.mean) / self.std)


def augment(x: torch.Tensor, g: torch.Generator) -> torch.Tensor:
    """Batch par ek saath: ghumao, chhota-bada, khiskao, ulta (mirror), roshni badlo, thoda chhupao.
    Webcam ke crop kabhi tight, kabhi dheele, kabhi tedhe hote hain — model ko sab dikhe."""
    n = x.shape[0]
    r = lambda lo, hi: torch.empty(n).uniform_(lo, hi, generator=g)  # noqa: E731
    ang = r(-15, 15) * math.pi / 180
    sc = r(0.85, 1.15)
    flip = torch.where(torch.rand(n, generator=g) < 0.5, -1.0, 1.0)
    tx, ty = r(-0.1, 0.1), r(-0.1, 0.1)
    cos, sin = torch.cos(ang) / sc, torch.sin(ang) / sc
    theta = torch.stack(
        [torch.stack([cos * flip, -sin, tx], 1), torch.stack([sin * flip, cos, ty], 1)], 1
    )
    grid = F.affine_grid(theta, list(x.shape), align_corners=False)
    x = F.grid_sample(x, grid, mode="bilinear", padding_mode="border", align_corners=False)
    # roshni / contrast / gamma
    mean = x.mean((1, 2, 3), keepdim=True)
    x = (x - mean) * r(0.7, 1.3).view(-1, 1, 1, 1) + mean + r(-30, 30).view(-1, 1, 1, 1)
    x = x.clamp(0, 255)
    gamma = r(0.75, 1.33).view(-1, 1, 1, 1)
    x = 255 * (x / 255) ** gamma
    # random erasing: chehre ka chhota hissa chhupao (haath, chashma, baal)
    for i in torch.nonzero(torch.rand(n, generator=g) < 0.4).flatten().tolist():
        h = int(torch.randint(10, 28, (1,), generator=g))
        w = int(torch.randint(10, 28, (1,), generator=g))
        y0 = int(torch.randint(0, SIZE - h, (1,), generator=g))
        x0 = int(torch.randint(0, SIZE - w, (1,), generator=g))
        x[i, :, y0 : y0 + h, x0 : x0 + w] = float(torch.randint(0, 256, (1,), generator=g))
    return x


def soft_targets(votes: np.ndarray) -> torch.Tensor:
    v = torch.from_numpy(votes)
    return v / v.sum(1, keepdim=True)


@torch.no_grad()
def predict(model: nn.Module, x: torch.Tensor, bs: int = 512) -> torch.Tensor:
    model.eval()
    return torch.cat([model(x[i : i + bs]) for i in range(0, len(x), bs)])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", default="resnet18_v1")
    ap.add_argument("--epochs", type=int, default=20)
    ap.add_argument("--bs", type=int, default=64)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--wd", type=float, default=0.05)
    ap.add_argument("--threads", type=int, default=6)
    ap.add_argument("--quick", action="store_true")
    ap.add_argument("--resume", action="store_true")
    a = ap.parse_args()
    torch.set_num_threads(a.threads)
    torch.manual_seed(0)
    g = torch.Generator().manual_seed(0)

    out = RUNS / (a.name + ("_quick" if a.quick else ""))
    out.mkdir(parents=True, exist_ok=True)
    log = open(out / "log.txt", "a", encoding="utf-8")

    def say(msg: str):
        print(msg, flush=True)
        log.write(msg + "\n")
        log.flush()

    tr_img, tr_votes = load(0)
    va_img, va_votes = load(1)
    if a.quick:
        tr_img, tr_votes, va_img, va_votes = tr_img[:3000], tr_votes[:3000], va_img[:800], va_votes[:800]
        a.epochs = 2
    xtr = torch.from_numpy(resize64(tr_img)).unsqueeze(1)
    ytr = soft_targets(tr_votes)
    xva = torch.from_numpy(resize64(va_img)).unsqueeze(1)
    yva = torch.from_numpy(va_votes.argmax(1))

    model = AuraEmotionNet()
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=a.wd)
    steps_per_epoch = math.ceil(len(xtr) / a.bs)
    total = steps_per_epoch * a.epochs
    warm = steps_per_epoch  # 1 epoch warmup, phir cosine
    sched = torch.optim.lr_scheduler.LambdaLR(
        opt,
        lambda s: (s + 1) / warm if s < warm else 0.5 * (1 + math.cos(math.pi * (s - warm) / max(1, total - warm))),
    )
    start, best = 0, 0.0
    if a.resume and (out / "last.pt").exists():
        ck = torch.load(out / "last.pt", weights_only=False)
        model.load_state_dict(ck["model"])
        opt.load_state_dict(ck["opt"])
        sched.load_state_dict(ck["sched"])
        g.set_state(ck["gen"])
        start, best = ck["epoch"] + 1, ck["best"]
        say(f"↩️ resume from epoch {start}")
    say(f"train {len(xtr)}  val {len(xva)}  epochs {a.epochs}  args {vars(a)}")

    for ep in range(start, a.epochs):
        model.train()
        t0 = time.time()
        perm = torch.randperm(len(xtr), generator=g)
        run_loss = 0.0
        for k in range(steps_per_epoch):
            idx = perm[k * a.bs : (k + 1) * a.bs]
            xb = augment(xtr[idx].clone(), g)
            loss = -(ytr[idx] * F.log_softmax(model(xb), 1)).sum(1).mean()
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            sched.step()
            run_loss += loss.item()
            if k % 100 == 0:
                print(f"  ep{ep} {k}/{steps_per_epoch} loss {run_loss / (k + 1):.3f}", flush=True)
        logits = predict(model, xva)
        acc = float((logits.argmax(1) == yva).float().mean())
        flip_logits = predict(model, xva.flip(3))
        acc_tta = float(((logits + flip_logits).argmax(1) == yva).float().mean())
        is_best = acc > best
        best = max(best, acc)
        say(
            f"epoch {ep + 1}/{a.epochs}  loss {run_loss / steps_per_epoch:.3f}  val {acc:.2%}"
            f"  val+mirror {acc_tta:.2%}  {'⭐' if is_best else ''}  {time.time() - t0:.0f}s"
        )
        if is_best:
            torch.save({"model": model.state_dict(), "epoch": ep, "val": acc, "val_tta": acc_tta}, out / "best.pt")
        torch.save(
            {"model": model.state_dict(), "opt": opt.state_dict(), "sched": sched.state_dict(),
             "gen": g.get_state(), "epoch": ep, "best": best},
            out / "last.pt",
        )
    (out / "summary.json").write_text(json.dumps({"best_val": best, "epochs": a.epochs}), encoding="utf-8")
    say(f"✅ done. best val {best:.2%}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
