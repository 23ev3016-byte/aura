import io
import wave

import numpy as np

from loud import GAIN, Loud, loud_wav


def tone(level, n=24000):
    return (np.sin(np.arange(n) * 0.05) * level * 32767).astype("<i2")


def rms(b):
    return float(np.sqrt((np.frombuffer(b, "<i2").astype(float) ** 2).mean()))


def test_quiet_speech_gets_the_full_gain():
    x = tone(0.1).tobytes()
    assert abs(rms(Loud()(x)) / rms(x) - GAIN) < 0.02


def test_loud_peaks_stay_clean():
    y = np.frombuffer(Loud()(tone(0.99).tobytes()), "<i2")
    assert np.abs(y[240:]).max() <= 0.94 * 32768  # poora 32767 = phati hui aawaz


def test_same_length_with_odd_chunks():
    x, f = tone(0.3).tobytes(), Loud()
    assert len(b"".join(f(x[i:i + 777]) for i in range(0, len(x), 777))) == len(x)
    assert Loud()(b"") == b""


def test_no_clicks_between_chunks():
    x, f = np.concatenate([tone(0.1), tone(0.9), tone(0.1)]).tobytes(), Loud()
    y = np.frombuffer(b"".join(f(x[i:i + 960]) for i in range(0, len(x), 960)), "<i2").astype(float)
    assert np.abs(np.diff(y)).max() < 0.15 * 32768


def test_wav_keeps_its_rate_and_unknown_audio_is_untouched():
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(22050); w.writeframes(tone(0.1).tobytes())
    with wave.open(io.BytesIO(loud_wav(buf.getvalue()))) as r:
        assert r.getframerate() == 22050 and r.getnframes() == 24000
    assert loud_wav(b"ID3 mp3 data") == b"ID3 mp3 data"
