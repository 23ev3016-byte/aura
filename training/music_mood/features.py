"""🎵 Music mood ke features: log-mel spectrogram. Yahi hisaab browser mein bhi hota hai
(frontend/src/lib/melFeatures.ts) — dono ek jaise rehne chahiye, test (fixture) isse pakadta hai.

16 kHz mono → STFT (n_fft 1024, hop 512, periodic Hann, centering nahi) → power → 64 mel (HTK, 50–8000 Hz,
bina normalization ke triangle) → 10·log10(max(x, 1e-10)). Model ko 10 sec ka tukda (311 frames) jaata hai,
aur har tukda apne hi mean/std se normalize hota hai (mic ki awaaz tez/dheemi ho toh farak na pade).
"""
from __future__ import annotations

import numpy as np

SR = 16000
N_FFT = 1024
HOP = 512
N_MELS = 64
FMIN = 50.0
FMAX = 8000.0
CLIP_SEC = 10
CLIP_FRAMES = 1 + (SR * CLIP_SEC - N_FFT) // HOP  # 311


def hz_to_mel(f):
    return 2595.0 * np.log10(1.0 + np.asarray(f, dtype=np.float64) / 700.0)


def mel_to_hz(m):
    return 700.0 * (10.0 ** (np.asarray(m, dtype=np.float64) / 2595.0) - 1.0)


def mel_filterbank() -> np.ndarray:
    """[N_MELS, N_FFT//2+1] triangle filters."""
    bins = N_FFT // 2 + 1
    freqs = np.arange(bins) * SR / N_FFT
    pts = mel_to_hz(np.linspace(hz_to_mel(FMIN), hz_to_mel(FMAX), N_MELS + 2))
    fb = np.zeros((N_MELS, bins), dtype=np.float64)
    for m in range(N_MELS):
        lo, c, hi = pts[m], pts[m + 1], pts[m + 2]
        up = (freqs - lo) / (c - lo)
        down = (hi - freqs) / (hi - c)
        fb[m] = np.maximum(0.0, np.minimum(up, down))
    return fb


_FB = mel_filterbank()
_WIN = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(N_FFT) / N_FFT)  # periodic Hann


def log_mel(x: np.ndarray) -> np.ndarray:
    """Mono float waveform (16 kHz) → [N_MELS, frames] dB."""
    x = np.asarray(x, dtype=np.float64)
    if len(x) < N_FFT:
        x = np.pad(x, (0, N_FFT - len(x)))
    n = 1 + (len(x) - N_FFT) // HOP
    idx = np.arange(N_FFT)[None, :] + HOP * np.arange(n)[:, None]
    frames = x[idx] * _WIN
    power = np.abs(np.fft.rfft(frames, n=N_FFT, axis=1)) ** 2  # [n, bins]
    mel = power @ _FB.T  # [n, mels]
    return (10.0 * np.log10(np.maximum(mel, 1e-10))).T.astype(np.float32)


def normalize(spec: np.ndarray) -> np.ndarray:
    """Har tukda apne mean/std se (mic ki tez/dheemi awaaz ka farak hata do)."""
    m = spec.mean()
    s = spec.std()
    return ((spec - m) / max(s, 1e-3)).astype(np.float32)


# Valence/arousal (-1..1, yaani (DEAM 1..9 − 5)/4) → gaane ka "vibe", 3 level.
# Imaandar wajah: DEAM pe model valence aur arousal ko alag-alag nahi seekh paaya (dono output 0.999 correlated,
# andar ke features se valence−arousal ka R² 0.04). Isliye 4 kone (calm/tense) nahi, sirf ek dhuri:
# dheema/udaas ↔ shaant ↔ tez/khush. Cut points model ki prediction pe, VAL set se tay (test ko chhua nahi):
# val pe asli tertiles (train labels ke 1/3, 2/3) jitne gaane har level mein the, utne hi prediction mein.
VIBE_CUTS = (-0.212, 0.131)


def to_mood(valence: float, arousal: float) -> str:
    """→ "sad" (dheema/udaas) / "calm" (shaant) / "happy" (tez/khush)."""
    s = (valence + arousal) / 2
    return "sad" if s < VIBE_CUTS[0] else "calm" if s < VIBE_CUTS[1] else "happy"
