"""Tests apna alag (temporary) database use karte hain — asli data/aura.db ko kabhi nahi chhoote."""
import os
import sys
import tempfile
from pathlib import Path

# ⚠️ Ye sab backend modules import hone se PEHLE set hona chahiye
_tmp = Path(tempfile.mkdtemp(prefix="aura-test-"))
os.environ["AURA_DB"] = str(_tmp / "test.db")
os.environ["GOOGLE_CLIENT_ID"] = "test-client-id"
os.environ["SECRET_KEY"] = "test-secret"
os.environ["OWNER_EMAIL"] = "owner@example.com"

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
