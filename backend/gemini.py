"""🤖 Gemini se ek JSON jawab — ek hi jagah (models ek-ek karke try, sab fail → None)."""
import json
import os
from pathlib import Path

import httpx
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")
API = "https://generativelanguage.googleapis.com/v1beta/models"
FAST_MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest"]


def generate_json(prompt: str, schema: dict, models: list[str] | None = None, temperature: float = 0.7,
                  timeout: float = 25) -> dict | None:
    for model in models or FAST_MODELS:
        try:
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
        except Exception as e:
            print(f"[gemini] {model} fail: {type(e).__name__}: {str(e)[:120]}")
    return None
