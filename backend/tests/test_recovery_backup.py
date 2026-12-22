"""🔑 Recovery code (naya phone, wahi Aura) + 💾 roz ka backup."""
import sqlite3
import time

import backup
import db
import users
from test_public import client, public_mode, signup  # noqa: F401  (public_mode = autouse fixture)


def new_code(h):
    r = client.post("/api/auth/recovery", headers=h)
    assert r.status_code == 200
    return r.json()["code"]


def test_code_opens_the_same_account_even_typed_loosely():
    uid, h = signup("Riya")
    code = new_code(h)
    for typed in (code, code.lower().replace("-", " ")):
        r = client.post("/api/auth/recover", json={"code": typed})
        assert r.status_code == 200 and r.json()["user"]["id"] == uid
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {r.json()['token']}"}).json()["user"]["id"] == uid


def test_code_is_not_stored_and_new_code_kills_the_old():
    _, h = signup("Riya")
    old = new_code(h)
    with db._conn() as con:
        assert old not in str([tuple(r) for r in con.execute("SELECT * FROM users")])
    new = new_code(h)
    assert client.post("/api/auth/recover", json={"code": old}).status_code == 403
    assert client.post("/api/auth/recover", json={"code": new}).status_code == 200


def test_needs_login_and_locks_after_wrong_tries():
    assert client.post("/api/auth/recovery").status_code == 401
    for _ in range(users.CODE_MAX_FAILS):
        assert client.post("/api/auth/recover", json={"code": "AAAA-BBBB-CCCC-DDDD"}).status_code == 403
    assert client.post("/api/auth/recover", json={"code": "AAAA-BBBB-CCCC-DDDD"}).status_code == 429


def test_empty_code_never_matches():
    signup("NoCode")
    assert client.post("/api/auth/recover", json={"code": " - "}).status_code == 403


def test_deleted_account_cannot_come_back():
    _, h = signup("Riya")
    code = new_code(h)
    assert client.post("/api/privacy/delete-account?confirm=delete", headers=h).status_code == 200
    assert client.post("/api/auth/recover", json={"code": code}).status_code == 403


def test_signup_needs_18_plus():
    r = client.post("/api/auth/guest", json={"name": "Kid", "agree": True})
    assert r.status_code == 400 and "18" in r.json()["detail"]


def test_backup_once_a_day_keeps_seven(tmp_path, monkeypatch):
    monkeypatch.setenv("BACKUP_DIR", str(tmp_path))
    for d in range(1, 10):
        (tmp_path / f"aura-2020-01-0{d}.db").write_text("old")
    (tmp_path / "mine.db").write_text("kisi aur ki file")
    out = backup.daily_backup()
    assert out and out.name == f"aura-{time.strftime('%Y-%m-%d')}.db"
    con = sqlite3.connect(out)
    assert con.execute("SELECT COUNT(*) FROM users").fetchone()[0] >= 1
    con.close()
    assert backup.daily_backup() is None
    assert len(list(tmp_path.glob("aura-*.db"))) == 7 and (tmp_path / "mine.db").exists()
