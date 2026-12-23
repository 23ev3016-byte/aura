import pytest
from fastapi import HTTPException

import stt


def _groq_down(*_):
    raise RuntimeError("503")


def test_cloud_server_par_bhaari_model_load_nahi_hota(monkeypatch):
    monkeypatch.setattr(stt, "GROQ_API_KEY", "x")
    monkeypatch.setattr(stt, "_groq", _groq_down)
    monkeypatch.setattr(stt, "LOCAL_STT", False)
    monkeypatch.setattr(stt, "get_local_model", lambda: pytest.fail("model load hua"))
    with pytest.raises(HTTPException) as e:
        stt.transcribe_bytes(b"x")
    assert e.value.status_code == 503


def test_laptop_par_backup_model_chalta_rahe(monkeypatch):
    monkeypatch.setattr(stt, "GROQ_API_KEY", "x")
    monkeypatch.setattr(stt, "_groq", _groq_down)
    monkeypatch.setattr(stt, "LOCAL_STT", True)
    monkeypatch.setattr(stt, "_local_transcribe", lambda d: {"text": "haan", "language": "hi"})
    assert stt.transcribe_bytes(b"x")["source"] == "local"
