import asyncio
import os
import time
import wave
from pathlib import Path

from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv(Path(__file__).parent / ".env")
KEY = os.getenv("GEMINI_API_KEY")

MODELS = ["gemini-3.8-live", "gemini-3.1-flash-live-preview", "gemini-2.5-flash-native-audio-latest"]
VERSIONS = ["v1beta", "v1alpha"]


async def try_combo(model: str, version: str):
    client = genai.Client(api_key=KEY, http_options={"api_version": version})
    config = types.LiveConnectConfig(
        response_modalities=["AUDIO"],
        output_audio_transcription=types.AudioTranscriptionConfig(),
    )
    async with client.aio.live.connect(model=model, config=config) as session:
        t0 = time.time()
        await session.send_realtime_input(text="Namaste! Ek line mein apna parichay do, Hinglish mein.")
        audio, first, text = bytearray(), None, ""
        async for r in session.receive():
            sc = r.server_content
            if sc and sc.model_turn:
                for p in sc.model_turn.parts:
                    if p.inline_data:
                        if first is None:
                            first = time.time() - t0
                        audio.extend(p.inline_data.data)
            if sc and sc.output_transcription and sc.output_transcription.text:
                text += sc.output_transcription.text
            if sc and sc.turn_complete:
                break
    return audio, first, text


async def main():
    for model in MODELS:
        for version in VERSIONS:
            try:
                audio, first, text = await asyncio.wait_for(try_combo(model, version), timeout=30)
                fname = f"live_{model}_{version}.wav"
                with wave.open(fname, "wb") as w:
                    w.setnchannels(1)
                    w.setsampwidth(2)
                    w.setframerate(24000)
                    w.writeframes(bytes(audio))
                print(f"✅ {model} | {version} | ⚡ {round(first or -1, 2)}s | 📝 {text[:80]}")
            except Exception as e:
                print(f"❌ {model} | {version} | {type(e).__name__}: {str(e)[:90]}")


asyncio.run(main())