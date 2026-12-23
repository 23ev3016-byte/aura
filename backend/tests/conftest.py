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
# Asli .env ki live/public settings tests mein na ghusein (load_dotenv pehle se set keys nahi badalta)
for _k in ("ACCESS_CODE", "PUBLIC_SIGNUP", "SIGNUP_PER_IP", "MAX_USERS", "SARVAM_API_KEY"):
    os.environ[_k] = ""

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

# ⚠️ Files bhi alag: pehle ek test ne asli data/wake/u1.pkl (owner ki sikhayi "Hey Aura" aawaz) mita di thi
import voicenotes  # noqa: E402
import wake_voice  # noqa: E402

wake_voice.WAKE_DIR = _tmp / "wake"
voicenotes.VOICE_DIR = _tmp / "voice"
for _d in (wake_voice.WAKE_DIR, voicenotes.VOICE_DIR):
    _d.mkdir()
