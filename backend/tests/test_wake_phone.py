"""🌙 Phone ke andar wala "Hey Aura": personal model ke number wahi jawab dein jo poora model deta hai."""
import pickle

import numpy as np
from openwakeword.custom_verifier_model import train_verifier_model

import pytest

import db
import live
import wake_voice


@pytest.fixture(autouse=True)
def as_user():
    tok = db.set_user(1)
    yield
    db.reset_user(tok)


def test_weights_match_the_full_model(tmp_path, monkeypatch):
    rng = np.random.default_rng(1)
    x = np.concatenate([rng.normal(0, 3, (40, 16, 96)), rng.normal(1, 2, (20, 16, 96))]).astype(np.float32)
    clf = train_verifier_model(x, np.array([0] * 40 + [1] * 20))
    monkeypatch.setattr(wake_voice, "load_personal", lambda u: pickle.loads(pickle.dumps(clf)))
    w, b = wake_voice.weights(1)
    assert w.shape == (1536,)
    mine = 1 / (1 + np.exp(-(x.reshape(len(x), -1) @ w + b)))
    assert np.allclose(mine, clf.predict_proba(x)[:, 1], atol=1e-4)


def test_no_personal_model(monkeypatch):
    monkeypatch.setattr(wake_voice, "load_personal", lambda u: None)
    assert wake_voice.api_weights() == {"w": None}


def test_aura_knows_the_app_is_closed():
    m = live.LIVE_MODELS[0]
    assert live.SCREEN_OFF in live.make_config(m, True).system_instruction
    assert live.SCREEN_OFF not in live.make_config(m).system_instruction
