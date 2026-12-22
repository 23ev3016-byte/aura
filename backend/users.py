"""👤 Login + har request par "ye kaun hai".

Teen mode:
- local  (GOOGLE_CLIENT_ID aur ACCESS_CODE khaali): sirf ek user (owner), koi login nahi — laptop par pehle jaisa.
- code   (ACCESS_CODE set, Google nahi): internet par khola ho (tunnel) toh ek secret code se hi andar.
  Sirf owner ka account. Galat code 5 baar → 15 min ke liye lock (us IP ke liye).
- PUBLIC_SIGNUP=1 (code ya google mode ke saath): link wala koi bhi naam daal ke apna naya Aura banaye
  (naya user, apna alag data). Ek IP se din mein SIGNUP_PER_IP (5) account, kul MAX_USERS (200) tak.
  Bina Google ke account = us phone/browser ka token; token gaya toh account wapas nahi milta.
- google (GOOGLE_CLIENT_ID set): "Sign in with Google" → backend Google se token check karta hai →
  apna signed token (30 din) deta hai. Har request ke saath ye token aata hai.

Token = "user_id.expiry.signature". Signature SECRET_KEY se banta hai, isliye koi user_id badal ke
kisi aur ka data nahi khol sakta (signature mel nahi khayega).
"""
import base64
import hashlib
import hmac
import os
import secrets
import time
from pathlib import Path
from urllib.parse import parse_qs

import httpx
from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from starlette.responses import JSONResponse
from starlette.websockets import WebSocketClose

from db import DB_PATH, OWNER_ID, _conn, reset_user, set_user, uid

load_dotenv(Path(__file__).parent / ".env")
TOKEN_DAYS = 30
GOOGLE_ISSUERS = ("accounts.google.com", "https://accounts.google.com")
# Bina login ke khulne wale raaste
PUBLIC_PATHS = {"/api/health", "/api/auth/config", "/api/auth/google", "/api/auth/code", "/api/auth/guest", "/api/auth/recover",
                "/api/messages/hook"}  # phone apni alag key se aata hai
GUEST_TOKEN_DAYS = 365  # bina Google ke account: token hi chaabi hai, isliye lamba
CODE_MAX_FAILS = 5
CODE_LOCK_SEC = 15 * 60

router = APIRouter()


def google_client_id() -> str:
    return (os.getenv("GOOGLE_CLIENT_ID") or "").strip()


def access_code() -> str:
    return (os.getenv("ACCESS_CODE") or "").strip()


def _env_int(name: str, default: int) -> int:
    v = (os.getenv(name) or "").strip()
    return int(v) if v.isdigit() else default


def signup_open() -> bool:
    return auth_mode() != "local" and (os.getenv("PUBLIC_SIGNUP") or "").strip() in ("1", "true", "yes")


def auth_mode() -> str:
    if google_client_id():
        return "google"
    return "code" if access_code() else "local"


def _secret() -> bytes:
    """SECRET_KEY .env se; na ho toh ek baar bana ke data/ mein rakh lo (restart par bhi wahi)."""
    env = (os.getenv("SECRET_KEY") or "").strip()
    if env:
        return env.encode()
    path = DB_PATH.parent / "secret.key"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(secrets.token_urlsafe(48))
    return path.read_text().strip().encode()


def _sign(payload: str) -> str:
    mac = hmac.new(_secret(), payload.encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(mac).decode().rstrip("=")


def make_token(user_id: int, days: int = TOKEN_DAYS) -> str:
    payload = f"{user_id}.{int(time.time() + days * 86400)}"
    return f"{payload}.{_sign(payload)}"


def _user_exists(user_id: int) -> bool:
    with _conn() as con:
        return con.execute("SELECT 1 FROM users WHERE id=?", (user_id,)).fetchone() is not None


def verify_token(token: str | None) -> int | None:
    try:
        user_s, exp_s, sig = (token or "").split(".")
        if not hmac.compare_digest(sig, _sign(f"{user_s}.{exp_s}")):
            return None
        if int(exp_s) < time.time():
            return None
        user_id = int(user_s)
    except ValueError:
        return None
    return user_id if _user_exists(user_id) else None


def resolve_user(token: str | None) -> int | None:
    if auth_mode() == "local":
        return OWNER_ID
    return verify_token(token)


def public_user(user_id: int) -> dict:
    with _conn() as con:
        r = con.execute("SELECT id, email, name, picture FROM users WHERE id=?", (user_id,)).fetchone()
    return dict(r) if r else {"id": user_id}


def account_name() -> str | None:
    """Google wala pehla naam ("Manas Kumar" → "Manas"), agar login se aaya ho."""
    with _conn() as con:
        r = con.execute("SELECT name FROM users WHERE id=?", (uid(),)).fetchone()
    name = (r["name"] or "").strip() if r else ""
    return name.split()[0] if name else None


# ---------- Google login ----------

def _verify_google(credential: str) -> dict:
    """Google ka ID token Google se hi check karwao (aud = hamara client id, email verified)."""
    r = httpx.get("https://oauth2.googleapis.com/tokeninfo", params={"id_token": credential}, timeout=10)
    if r.status_code != 200:
        raise HTTPException(401, "Couldn't verify Google login, please try again")
    claims = r.json()
    if claims.get("aud") != google_client_id() or claims.get("iss") not in GOOGLE_ISSUERS:
        raise HTTPException(401, "This login is not for this app")
    if str(claims.get("email_verified")).lower() != "true":
        raise HTTPException(401, "Google email is not verified")
    return claims


def login_google_user(claims: dict) -> int:
    """Google account → hamara user (pehli baar ho toh naya). OWNER_EMAIL wala account purana data paata hai."""
    sub = claims["sub"]
    email = (claims.get("email") or "").lower()
    owner_email = (os.getenv("OWNER_EMAIL") or "").strip().lower()
    now = time.time()
    with _conn() as con:
        row = con.execute("SELECT id FROM users WHERE google_sub=?", (sub,)).fetchone()
        if row:
            user_id = row["id"]
        else:
            owner = con.execute("SELECT google_sub FROM users WHERE id=?", (OWNER_ID,)).fetchone()
            if owner_email and email == owner_email and owner and owner["google_sub"] is None:
                user_id = OWNER_ID  # 👑 multi-user se pehle ka saara data isi account ka
                con.execute("UPDATE users SET google_sub=? WHERE id=?", (sub, OWNER_ID))
            else:
                user_id = con.execute(
                    "INSERT INTO users (google_sub, email, name, picture, created_at) VALUES (?,?,?,?,?)",
                    (sub, email, claims.get("name"), claims.get("picture"), now),
                ).lastrowid
        con.execute(
            "UPDATE users SET email=?, name=?, picture=?, last_login_at=? WHERE id=?",
            (email, claims.get("name"), claims.get("picture"), now, user_id),
        )
    return user_id


class GoogleIn(BaseModel):
    credential: str


@router.get("/api/auth/config")
def api_config():
    return {"mode": auth_mode(), "client_id": google_client_id() or None, "signup": signup_open(),
            "code_login": auth_mode() == "code"}


@router.post("/api/auth/google")
def api_google(body: GoogleIn):
    if auth_mode() != "google":
        raise HTTPException(400, "Google login is off (no GOOGLE_CLIENT_ID in backend .env)")
    user_id = login_google_user(_verify_google(body.credential))
    print(f"[auth] 👤 login: user #{user_id}")
    return {"token": make_token(user_id), "user": public_user(user_id)}


class CodeIn(BaseModel):
    code: str


_fails: dict[str, list[float]] = {}  # IP → galat koshishon ka time


def _client_ip(request: Request) -> str:
    # Cloudflare tunnel asli IP is header mein deta hai. Doosre raaste (ngrok / apna server) par yeh header koi bhi
    # nakli bhej sakta hai → wahan uvicorn ka X-Forwarded-For wala IP
    host = (request.headers.get("host") or "").split(":")[0]
    cf = request.headers.get("cf-connecting-ip") if host.endswith(".trycloudflare.com") else None
    return cf or (request.client.host if request.client else "?")


def _tries_left(ip: str) -> None:
    """5 galat code → 15 min band."""
    now = time.time()
    recent = _fails[ip] = [t for t in _fails.get(ip, []) if now - t < CODE_LOCK_SEC]
    if len(recent) >= CODE_MAX_FAILS:
        wait = int((CODE_LOCK_SEC - (now - recent[0])) / 60) + 1
        raise HTTPException(429, f"Too many wrong tries. Try again in {wait} min.")


def _wrong_code(ip: str) -> HTTPException:
    _fails.setdefault(ip, []).append(time.time())
    print(f"[auth] ❌ galat code ({len(_fails[ip])}/{CODE_MAX_FAILS})")
    return HTTPException(403, "Wrong code")


@router.post("/api/auth/code")
def api_code(body: CodeIn, request: Request):
    if auth_mode() != "code":
        raise HTTPException(400, "Code login is off")
    ip = _client_ip(request)
    _tries_left(ip)
    if not hmac.compare_digest(body.code.strip().encode(), access_code().encode()):
        raise _wrong_code(ip)
    _fails.pop(ip, None)
    print("[auth] 🔑 code login: owner")
    return {"token": make_token(OWNER_ID), "user": public_user(OWNER_ID)}


# ---------- 🔑 Recovery code: phone badla / browser saaf hua → wahi Aura wapas ----------

_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # I, L, O, 0, 1 nahi (padhne mein gadbad)


def _code_hash(code: str) -> str:
    return hashlib.sha256("".join(c for c in code.upper() if c.isalnum()).encode()).hexdigest()


@router.post("/api/auth/recovery")
def api_new_recovery():
    """Naya code (purana band). Sirf ek baar dikhta hai; hum hash rakhte hain. 16 random akshar = andaza lagana namumkin."""
    raw = "".join(secrets.choice(_ALPHABET) for _ in range(16))
    with _conn() as con:
        con.execute("UPDATE users SET recovery_hash=? WHERE id=?", (_code_hash(raw), uid()))
    return {"code": "-".join(raw[i:i + 4] for i in range(0, 16, 4))}


@router.post("/api/auth/recover")
def api_recover(body: CodeIn, request: Request):
    ip = _client_ip(request)
    _tries_left(ip)
    with _conn() as con:
        r = con.execute("SELECT id FROM users WHERE recovery_hash=?", (_code_hash(body.code),)).fetchone()
    if not r:
        raise _wrong_code(ip)
    _fails.pop(ip, None)
    print(f"[auth] 🔑 recovery: user #{r['id']}")
    return {"token": make_token(r["id"], GUEST_TOKEN_DAYS), "user": public_user(r["id"])}


class GuestIn(BaseModel):
    name: str
    agree: bool = False
    adult: bool = False  # 18+ (18 se kam ke liye maa-baap ki verified haan chahiye, jo hum abhi nahi lete)


_signups: dict[str, list[float]] = {}  # IP → naye account kab bane


@router.post("/api/auth/guest")
def api_guest(body: GuestIn, request: Request):
    """🌱 Naya Aura: naam + privacy ki haan → naya user, apna alag data."""
    if not signup_open():
        raise HTTPException(400, "New sign-ups are closed right now")
    name = " ".join(body.name.split())[:40]
    if not name:
        raise HTTPException(400, "Apna naam likho")
    if not body.agree:
        raise HTTPException(400, "Please read the privacy note and tick the box first")
    if not body.adult:
        raise HTTPException(400, "Aura is only for people who are 18 or older right now")
    ip = _client_ip(request)
    now = time.time()
    recent = [t for t in _signups.get(ip, []) if now - t < 86400]
    if len(recent) >= _env_int("SIGNUP_PER_IP", 5):
        raise HTTPException(429, "Too many accounts from this network today. Try tomorrow.")
    with _conn() as con:
        total = con.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        if total >= _env_int("MAX_USERS", 200):
            raise HTTPException(503, "Aura is full right now (too many users). Try again later.")
        user_id = con.execute(
            "INSERT INTO users (name, created_at, last_login_at) VALUES (?,?,?)", (name, now, now)
        ).lastrowid
    _signups[ip] = recent + [now]
    # Aura ko naam yaad rahe (prompts yaadon se naam padhte hain)
    from memory import add_fact

    t = set_user(user_id)
    try:
        add_fact("profile", f"User's name is {name[:1].upper() + name[1:]}")
    finally:
        reset_user(t)
    print(f"[auth] 🌱 naya user #{user_id}")
    return {"token": make_token(user_id, GUEST_TOKEN_DAYS), "user": public_user(user_id)}


@router.get("/api/auth/me")
def api_me():
    return {"mode": auth_mode(), "user": public_user(uid())}


# ---------- Middleware: har request / WebSocket par user set karo ----------

def _token_from(scope: dict) -> str | None:
    for k, v in scope.get("headers") or []:
        if k == b"authorization":
            auth = v.decode("latin-1")
            if auth.lower().startswith("bearer "):
                return auth[7:].strip()
    # <audio src> aur WebSocket header nahi bhej sakte → ?token=
    q = parse_qs((scope.get("query_string") or b"").decode())
    return (q.get("token") or [None])[0]


class AuthMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        kind = scope["type"]
        if kind not in ("http", "websocket"):
            return await self.app(scope, receive, send)
        path = scope.get("path", "")
        if kind == "http" and (scope.get("method") == "OPTIONS" or path in PUBLIC_PATHS or not path.startswith("/api")):
            return await self.app(scope, receive, send)
        user_id = resolve_user(_token_from(scope))
        if user_id is None:
            if kind == "http":
                return await JSONResponse({"detail": "Login karo"}, status_code=401)(scope, receive, send)
            return await WebSocketClose(code=4401)(scope, receive, send)
        token = set_user(user_id)
        try:
            await self.app(scope, receive, send)
        finally:
            reset_user(token)
