"""💾 Roz ek backup: aura.db ki poori copy data/backups/ mein, aakhri 7 din ki.

⚠️ Default mein yeh isi laptop par hai: file kharab ho ya galti se mite toh bachayega, laptop kho jaaye toh nahi.
Doosri jagah chahiye toh .env mein BACKUP_DIR do (jaise pendrive). Voice note ki files ismein nahi hain.
"""
import os
import sqlite3
import time
from pathlib import Path

from db import DB_PATH

KEEP = 7


def folder() -> Path:
    return Path((os.getenv("BACKUP_DIR") or "").strip() or DB_PATH.parent / "backups")


def daily_backup() -> Path | None:
    """Aaj ka backup ban chuka ho toh None. sqlite ka backup() chalte server mein bhi sahi copy deta hai."""
    out = folder() / f"aura-{time.strftime('%Y-%m-%d')}.db"
    if out.exists():
        return None
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".tmp")
    src, dst = sqlite3.connect(DB_PATH), sqlite3.connect(tmp)
    try:
        src.backup(dst)
        ok = dst.execute("PRAGMA quick_check").fetchone()[0] == "ok"
    finally:
        src.close()
        dst.close()
    if not ok:
        tmp.unlink()
        raise RuntimeError("backup file sahi nahi bani")
    tmp.replace(out)
    for old in sorted(out.parent.glob("aura-????-??-??.db"))[:-KEEP]:
        old.unlink()
    return out
