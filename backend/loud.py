"""🔊 Aura ki aawaz gaane jitni tez. Gemini ki aawaz ke jhatke (peak) pehle se poore volume par hote hain, par bolna
~3 dB dheema: seedha volume badhao toh aawaz phat-ti hai. Isliye limiter: sab kuch GAIN guna, sirf jhatkon par kam.

Ek Loud() = ek baatcheet: 24 kHz 16-bit mono PCM tukde aate hain, utne hi bade wapas jaate hain (koi deri nahi).
"""
import io
import wave

import numpy as np

GAIN = 3.0     # +9.5 dB; jhatkon ki wajah se asal fayda +5 se +7 dB (naapa hua)
CEILING = 0.93
BLOCK = 120    # 5 ms
RISE = 1.06    # jhatke ke baad volume dheere wapas (~100 ms), warna aawaz kaampti hai


class Loud:
    def __init__(self) -> None:
        self._gain = GAIN
        self._carry = b""

    def __call__(self, pcm: bytes) -> bytes:
        pcm = self._carry + pcm
        cut = len(pcm) // 2 * 2
        self._carry = pcm[cut:]  # tukda aadhe sample par kata ho toh
        x = np.frombuffer(pcm[:cut], dtype="<i2").astype(np.float32) / 32768
        if not x.size:
            return b""
        edges = np.arange(0, x.size, BLOCK)
        need = np.minimum(GAIN, CEILING / np.maximum(np.maximum.reduceat(np.abs(x), edges), 1e-4))
        # Har block ke ant ka gain: is block aur agle, dono ke liye surakshit
        ends = np.minimum(need, np.append(need[1:], GAIN))
        points = [self._gain]
        for g in ends.tolist():
            points.append(min(g, points[-1] * RISE))
        self._gain = points[-1]
        y = x * np.interp(np.arange(x.size), np.append(edges, x.size), points)
        # Tukde ke pehle 5 ms mein achanak jhatka: naram mod, seedha kat nahi
        over = np.abs(y) > CEILING
        y[over] = np.sign(y[over]) * (CEILING + (1 - CEILING) * np.tanh((np.abs(y[over]) - CEILING) / (1 - CEILING)))
        return (y * 32767).astype("<i2").tobytes()


def loud_wav(audio: bytes) -> bytes:
    """Poori WAV file. Samajh na aaye (mp3, stereo...) toh jaisi thi waisi."""
    try:
        with wave.open(io.BytesIO(audio)) as r:
            p = r.getparams()
            if p.sampwidth != 2 or p.nchannels != 1:
                return audio
            pcm = r.readframes(p.nframes)
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(p.framerate)
            w.writeframes(Loud()(pcm))
        return buf.getvalue()
    except (wave.Error, EOFError):
        return audio
