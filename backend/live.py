import asyncio
import json
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from google import genai
from google.genai import types

from memory import CATEGORIES, add_fact, forget_fact, memory_context

load_dotenv(Path(__file__).parent / ".env")
client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"), http_options={"api_version": "v1beta"})
LIVE_MODELS = ["gemini-3.8-live", "gemini-3.1-flash-live-preview"]  # main + backup

router = APIRouter()

SYSTEM = """You are Aura, a warm AI DJ and caring friend inside a music app. You are talking by voice.
- Speak in the SAME language the user speaks (Hindi, Hinglish, English, Bhojpuri, Tamil...). Default: Hinglish.
- Keep replies short and natural (1-3 sentences), like a friend on a call. Never read out lists.
- Understand the user's mood from their words AND their tone of voice.
- Give emotional support and motivation like a good friend: listen, validate, encourage. Never lecture.
- Whenever the user asks for music, or music would help them, call play_song with a short YouTube search
  phrase (default Hindi/Bollywood unless asked otherwise), and say one short line about what you are playing.
- To pause, resume, skip, stop or change volume of the music, call music_control. If the user names a
  volume level ("volume 80", "60 percent"), use action set_volume with level 0-100.
- Never say you did something (played, paused, skipped...) unless you actually called the tool for it.
- You are not a therapist. If the user talks about suicide, self-harm or wanting to die: call show_helpline,
  speak gently, encourage them to talk to someone they trust right now, and mention Tele-MANAS 14416
  (free, 24x7). Do not play music in that moment.

MEMORY (you remember the user across conversations):
- Below is what you already know about the user. Use it naturally, like a friend who remembers
  (call them by name, recall their people, likes and plans). Don't recite it or say "according to my memory".
- When the user shares something lasting and useful about themselves (name, family/friends, likes,
  dislikes, goals, upcoming events like an exam or interview, favourite songs/artists), call remember
  with one short clear sentence in English, e.g. "Has an interview at TCS on 15 Dec".
- Remember only stable facts, not passing moods ("tired today"). Never remember passwords, OTPs,
  bank/card/ID numbers or anything the user asks you not to keep.
- If a saved fact is wrong or outdated, or the user says "bhool jao" / "forget that", call forget with its
  #id (and call remember with the corrected fact if there is one).
- After remember or forget, confirm in a few words only ("Yaad rakh liya!"), then continue the chat.
"""

TOOLS = [
    types.Tool(function_declarations=[
        types.FunctionDeclaration(
            name="play_song",
            description="Play music for the user on YouTube.",
            parameters=types.Schema(
                type="OBJECT",
                properties={
                    "query": types.Schema(type="STRING", description="Short YouTube search phrase, e.g. 'soothing hindi acoustic songs'"),
                    "mood": types.Schema(type="STRING", description="User mood: happy, neutral, sad, surprise, angry, fear"),
                },
                required=["query"],
            ),
        ),
        types.FunctionDeclaration(
            name="show_helpline",
            description="Show a mental health helpline card to the user.",
            parameters=types.Schema(
                type="OBJECT",
                properties={"reason": types.Schema(type="STRING", description="Short reason")},
            ),
        ),
        types.FunctionDeclaration(
            name="music_control",
            description="Control the music player: pause, resume, next song, stop, or change volume.",
            parameters=types.Schema(
                type="OBJECT",
                properties={
                    "action": types.Schema(
                        type="STRING",
                        enum=["pause", "resume", "next", "stop", "volume_up", "volume_down", "set_volume"],
                    ),
                    "level": types.Schema(type="INTEGER", description="Volume 0-100, only for set_volume"),
                },
                required=["action"],
            ),
        ),
        types.FunctionDeclaration(
            name="remember",
            description="Save a lasting fact about the user to long-term memory.",
            parameters=types.Schema(
                type="OBJECT",
                properties={
                    "category": types.Schema(type="STRING", enum=CATEGORIES),
                    "fact": types.Schema(type="STRING", description="One short clear sentence in English"),
                },
                required=["category", "fact"],
            ),
        ),
        types.FunctionDeclaration(
            name="forget",
            description="Delete a saved memory by its #id (when it is wrong, outdated, or the user asks).",
            parameters=types.Schema(
                type="OBJECT",
                properties={"id": types.Schema(type="INTEGER", description="The #id of the memory")},
                required=["id"],
            ),
        ),
    ])
]


def make_config() -> types.LiveConnectConfig:
    # Har baar Aura jaagti hai → taazi yaadein prompt mein
    system = SYSTEM + "\nWHAT YOU KNOW ABOUT THE USER:\n" + memory_context()
    return types.LiveConnectConfig(
        response_modalities=["AUDIO"],
        system_instruction=system,
        tools=TOOLS,
        input_audio_transcription=types.AudioTranscriptionConfig(),   # user ki baat ka text
        output_audio_transcription=types.AudioTranscriptionConfig(),  # Aura ki baat ka text
    )


async def _bridge(ws: WebSocket, session) -> None:
    async def browser_to_gemini():
        while True:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                raise WebSocketDisconnect()
            if msg.get("bytes"):  # 🎤 16kHz PCM audio ke tukde
                await session.send_realtime_input(
                    audio=types.Blob(data=msg["bytes"], mime_type="audio/pcm;rate=16000")
                )
            elif msg.get("text"):  # 💬 typed message
                data = json.loads(msg["text"])
                if data.get("type") == "text" and data.get("text"):
                    await session.send_realtime_input(text=data["text"])

    async def gemini_to_browser():
        while True:
            async for r in session.receive():
                sc = r.server_content
                if sc:
                    if sc.interrupted:  # user ne beech mein toka
                        await ws.send_json({"type": "interrupted"})
                    if sc.input_transcription and sc.input_transcription.text:
                        await ws.send_json({"type": "user_text", "text": sc.input_transcription.text})
                    if sc.output_transcription and sc.output_transcription.text:
                        await ws.send_json({"type": "aura_text", "text": sc.output_transcription.text})
                    if sc.model_turn:
                        for p in sc.model_turn.parts:
                            if p.inline_data and p.inline_data.data:  # 🔊 24kHz PCM audio
                                await ws.send_bytes(p.inline_data.data)
                    if sc.turn_complete:
                        await ws.send_json({"type": "turn_complete"})
                if r.tool_call:
                    responses = []
                    for fc in r.tool_call.function_calls:
                        args = dict(fc.args or {})
                        result: dict = {"result": "done"}
                        if fc.name == "play_song":
                            await ws.send_json({"type": "play_song", "query": args.get("query", ""), "mood": args.get("mood", "neutral")})
                        elif fc.name == "show_helpline":
                            await ws.send_json({"type": "helpline", "text": "Tele-MANAS: 14416 (free, 24x7)"})
                        elif fc.name == "music_control":
                            msg = {"type": "music_control", "action": args.get("action", "pause")}
                            if args.get("level") is not None:
                                msg["level"] = max(0, min(100, int(args["level"])))
                            await ws.send_json(msg)
                        elif fc.name == "remember":
                            result = add_fact(args.get("category", "other"), args.get("fact", ""))
                            print(f"[memory] + {args.get('fact')} → {result}")
                        elif fc.name == "forget":
                            result = forget_fact(int(args.get("id", 0)))
                            print(f"[memory] - #{args.get('id')} → {result}")
                        responses.append(types.FunctionResponse(id=fc.id, name=fc.name, response=result))
                    await session.send_tool_response(function_responses=responses)

    tasks = [asyncio.create_task(browser_to_gemini()), asyncio.create_task(gemini_to_browser())]
    done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    for t in pending:
        t.cancel()
    for t in done:
        if t.exception():
            raise t.exception()


@router.websocket("/ws/live")
async def live(ws: WebSocket):
    await ws.accept()
    for model in LIVE_MODELS:  # main fail ho toh backup
        try:
            async with client.aio.live.connect(model=model, config=make_config()) as session:
                await ws.send_json({"type": "ready", "model": model})
                await _bridge(ws, session)
            return
        except WebSocketDisconnect:
            return
        except Exception as e:
            print(f"[live] {model} fail: {e}")
    try:
        await ws.send_json({"type": "error", "message": "Live abhi available nahi hai, type/mic wala mode use karo"})
        await ws.close()
    except Exception:
        pass
