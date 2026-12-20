"""🤖 Gemini calls — ek jagah: JSON jawab + tez "hedged" try.

Hedged (example: auto ke liye ek aadmi bhejo; 4 sec mein na aaye toh doosra bhi bhejo, jo pehle aaye):
- pehla model shuru; jawab `hedge_after` sec mein na aaye ya fail ho → agla model bhi shuru
- jo pehle sahi jawab de, wahi; baaki ke jawab chhod do
- busy (429/5xx) ya timeout wala model `COOL_SEC` tak skip (har message par phir se intezaar na ho)
"""
import contextvars
import json
import os
import threading
import time
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from pathlib import Path
from typing import Callable, TypeVar

import httpx
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")
API = "https://generativelanguage.googleapis.com/v1beta/models"
FAST_MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest"]
COOL_SEC = 120

T = TypeVar("T")
_cool: dict[str, float] = {}
_lock = threading.Lock()
_pool = ThreadPoolExecutor(max_workers=8, thread_name_prefix="gemini")


def _busy_error(e: Exception) -> bool:
    if isinstance(e, httpx.HTTPStatusError):
        return e.response.status_code in (429, 500, 502, 503, 504)
    return isinstance(e, httpx.TimeoutException)


def cooling(model: str) -> bool:
    with _lock:
        return time.time() - _cool.get(model, 0) < COOL_SEC


def _mark(model: str, e: Exception) -> None:
    if _busy_error(e):
        with _lock:
            _cool[model] = time.time()


def reset_cooling() -> None:
    with _lock:
        _cool.clear()


def hedged(call: Callable[[str], T], models: list[str], hedge_after: float = 4.0,
           deadline: float = 30.0) -> tuple[T, str]:
    """call(model) har model par; pehla sahi jawab lautao (jawab, model). Sab fail → aakhri error."""
    order = [m for m in models if not cooling(m)] or list(models)  # sab thande? → phir bhi try
    queue = list(order)
    running: dict[Future, str] = {}
    last_err: Exception | None = None
    end = time.time() + deadline

    def launch() -> None:
        if queue:
            m = queue.pop(0)
            # 👤 contextvars (kaunsa user) thread mein bhi saath jaayein — warna uid() fail
            running[_pool.submit(contextvars.copy_context().run, call, m)] = m

    launch()
    while running and time.time() < end:
        done, _ = wait(list(running), timeout=min(hedge_after, max(0.05, end - time.time())),
                       return_when=FIRST_COMPLETED)
        if not done:
            launch()  # ⏱️ der ho rahi → agla bhi saath mein
            continue
        for f in done:
            m = running.pop(f)
            try:
                return f.result(), m
            except Exception as e:
                last_err = e
                _mark(m, e)
                print(f"[gemini] {m} fail: {type(e).__name__}: {str(e)[:120]}")
        if not running:
            launch()  # jo chal rahe the sab fail → turant agla
    if last_err:
        raise last_err
    raise TimeoutError("Gemini ne time par jawab nahi diya")


def _json_call(prompt: str, schema: dict, temperature: float, timeout: float) -> Callable[[str], dict]:
    def call(model: str) -> dict:
        r = httpx.post(
            f"{API}/{model}:generateContent",
            headers={"x-goog-api-key": os.getenv("GEMINI_API_KEY") or ""},
            json={"contents": [{"role": "user", "parts": [{"text": prompt}]}],
                  "generationConfig": {"responseMimeType": "application/json", "responseSchema": schema,
                                       "temperature": temperature}},
            timeout=timeout,
        )
        r.raise_for_status()
        return json.loads(r.json()["candidates"][0]["content"]["parts"][0]["text"])
    return call


def generate_json(prompt: str, schema: dict, models: list[str] | None = None, temperature: float = 0.7,
                  timeout: float = 25) -> dict | None:
    try:
        out, _ = hedged(_json_call(prompt, schema, temperature, timeout), models or FAST_MODELS,
                        hedge_after=6.0, deadline=timeout + 5)
        return out
    except Exception as e:
        print(f"[gemini] sab fail: {type(e).__name__}: {str(e)[:120]}")
        return None
