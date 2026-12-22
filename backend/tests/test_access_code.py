"""🔑 Live (tunnel) ke liye: ACCESS_CODE mode — code ke bina kuch nahi khulta, galat code par lock.
Chalao:  cd backend  →  .venv\\Scripts\\python -m pytest -q
"""
import pytest
from fastapi.testclient import TestClient

import db
import main
import users

client = TestClient(main.app)


@pytest.fixture(autouse=True)
def code_mode(monkeypatch):
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    monkeypatch.setenv("ACCESS_CODE", "sahi-code-123")
    users._fails.clear()
    yield
    users._fails.clear()


def test_mode_is_code():
    assert client.get("/api/auth/config").json()["mode"] == "code"


def test_nothing_opens_without_code():
    assert client.get("/api/memory").status_code == 401
    assert client.get("/api/auth/me").status_code == 401


def test_right_code_gives_owner_token():
    r = client.post("/api/auth/code", json={"code": " sahi-code-123 "})
    assert r.status_code == 200
    token = r.json()["token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200 and me.json()["user"]["id"] == db.OWNER_ID
    assert client.get("/api/memory", headers={"Authorization": f"Bearer {token}"}).status_code == 200


def test_wrong_code_rejected_and_locks_after_5():
    for _ in range(users.CODE_MAX_FAILS):
        assert client.post("/api/auth/code", json={"code": "galat"}).status_code == 403
    # ab sahi code bhi nahi chalega (lock), taaki koi andaaze se na khol sake
    r = client.post("/api/auth/code", json={"code": "sahi-code-123"})
    assert r.status_code == 429


def test_lock_is_per_ip():
    h1, h2 = {"host": "x.trycloudflare.com", "cf-connecting-ip": "1.1.1.1"}, {"cf-connecting-ip": "2.2.2.2"}
    for _ in range(users.CODE_MAX_FAILS):
        client.post("/api/auth/code", json={"code": "galat"}, headers=h1)
    assert client.post("/api/auth/code", json={"code": "sahi-code-123"}, headers=h1).status_code == 429
    assert client.post("/api/auth/code", json={"code": "sahi-code-123"}, headers=h2).status_code == 200


def test_code_login_off_in_local_mode(monkeypatch):
    monkeypatch.delenv("ACCESS_CODE")
    assert client.post("/api/auth/code", json={"code": "x"}).status_code == 400


def test_google_mode_wins_over_code(monkeypatch):
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client-id")
    assert users.auth_mode() == "google"
    assert client.post("/api/auth/code", json={"code": "sahi-code-123"}).status_code == 400
