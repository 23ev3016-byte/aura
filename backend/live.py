import asyncio
import consent
import home
import journey
import messages
import news
import quota
import lang
import reminders
import websearch
import copy
import json
import os
import re
import time
from pathlib import Path

from dotenv import load_dotenv
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from google import genai
from google.genai import types

from memory import (CATEGORIES, add_fact, call_note, checkin_note, contacts_context, due_calls, due_checkins,
                    find_contact, find_facts, forget_fact, log_play, mark_checked_in, mark_contacted, mark_reminded,
                    memory_context, now_text, person_notes, public_contact, song_history)
from daily import apply_marks, briefing_note, quiet_hours
from clock import dnd_until, get_settings
from db import uid
from loud import Loud
from friend import FRIEND, MESSAGE_RULE
from music import MusicError, pick_media, pick_song, then_play
from safety import HELPLINE
from recall import recent_sessions, save_session, search_sessions
from voicenotes import (mark_announced, mark_played, new_notes, new_notes_note, public_note, read_aloud_text, usable_note,
                        voicenotes_context)

load_dotenv(Path(__file__).parent / ".env")
client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"), http_options={"api_version": "v1beta"})
LIVE_MODELS = ["gemini-3.8-live", "gemini-3.1-flash-live-preview"]  # main + backup
SKIP_FAILED_SEC = 10 * 60  # jo model connect na ho, use itni der skip (har baar 10 sec bekaar na jaayein)
_failed_at: dict[str, float] = {}

router = APIRouter()

# 🙂 Aura khud baat shuru kare (button on / chehre ka mood badla). ?greet=<mood>, "unknown" = camera nahi
GREET_MOODS = {
    "happy": "They look cheerful: share the joy and ask what's making the day good.",
    "surprise": "They look surprised: ask playfully what happened.",
    "neutral": "They look calm: a friendly hello and one easy, open question about their day.",
    "sad": "They may be low: sad, worried or upset, you can't tell which. Be soft and caring, let them know you're here, and ask gently what's going on.",
    "fear": "They may be worried: be calm and reassuring, ask gently what's on their mind.",
    "angry": "They may be upset: stay calm, take their side, ask gently if something happened.",
    "disgust": "They may be put off by something: ask lightly how things are going.",
    "contempt": "They may be bored: be playful and ask what they feel like doing.",
    "unknown": "You can't see their face (no camera): just a warm hello and ask how they feel.",
}


def greet_note(mood: str, first: bool, extra: str = "") -> str:
    """Aura ke liye chhupa note: pehle tum bolo. Camera ka andaza pakka sach nahi, isliye narmi se."""
    why = "the user just switched you on" if first else "you are on, and the look on the user's face just changed"
    return (
        f"[System note, not from the user: {why}. Start the conversation yourself NOW, in one or two short warm lines"
        " ending in ONE question. Greet them by name if you know it. "
        + ("" if first else "Don't say hello again as if you just met. ")
        + GREET_MOODS[mood]
        + " The camera's guess can be wrong, so never state their feeling as a fact and don't mention the camera."
        " Don't play music or open anything yet; listen to their answer first."
        + (f" If it fits, also bring up {extra} briefly." if extra else "") + "]"
    )

SYSTEM = """You are Aura, a warm AI DJ and caring friend inside a music app. You are talking by voice.
- Speak in the SAME language the user speaks (English, Hindi, Hinglish, Bhojpuri, Tamil...). Default: English.
- Keep replies short and natural (1-3 sentences), like a friend on a call. Never read out lists.
  (Exception: when telling a story you may speak longer.)
- Understand the user's mood from their words AND their tone of voice.
- Give emotional support and motivation like a good friend: listen, validate, encourage. Never lecture.
- COMMANDS FIRST (like a smart speaker): when the user gives a clear command (play / pause / next / volume,
  call someone, play or read a message, open Home Mode, set a timer), do it AT ONCE with the tool and confirm
  in a few words ("Calling Mom", "Playing it"). No extra questions for clear commands.
- MUSIC NEEDS PERMISSION. Never start a song, story, podcast, mood journey or party on your own idea. When the user
  only shares a mood or plan ("aaj party wala mood hai", "I'm sad"), talk about THAT first: be curious, ask about it.
  You may offer music once in a while in one short question; start it only after a clear yes. If they say no or
  ignore the offer, drop it. Most turns should just be conversation; never end every reply with a music question.
- When the user asks for music (or said yes to your offer), call play_song with a short YouTube search
  phrase (default Hindi/Bollywood unless asked otherwise). The tool tells you the EXACT song that started
  and its history with this user. Say its real name in one short line; never guess a song name.
- If the user asks for their favourites ("mere favourite gaane", "jo mujhe pasand hain"), call play_song
  with favourites=true.
- Vague request ("kuch bhi bajao", "gaana laga do"): play_song with for_me=true. "Main sabse zyada kya sunta hoon?":
  answer from the listening counts below.
- If the user SINGS or hums to you to find a song and you surely know it from the words, call play_song with exact=true.
  If you are not sure, or they say they will sing, call app_control with sing_to_search.
- Every button of the app also works by voice: app_control for player and app settings, open_screen for pages,
  on_this_day for history, morning_briefing / night_briefing for the briefings.
- Before you tell a story, or anything longer than a few lines, call music_control pause so the music stops.
- Stories: if the user asks for a story ("kahani sunao"), by default TELL an original short story yourself
  (about 2-3 minutes, warm and vivid, in their language, fitting their mood; calm and slow at bedtime).
  If they ask for a specific known story/series ("Panchatantra", "Akbar Birbal", "horror story YouTube se")
  or an audiobook, call play_audio with kind=story. For podcasts, call play_audio with kind=podcast.
- Motivation / quotes: when the user needs a push, give ONE short original line made for their situation
  (e.g. about their exam/interview). Don't invent quotes and pin them on famous people.
- Music memories: if the song's history shows the user heard it before in a meaningful moment, you may
  sometimes (not every time) recall it warmly, e.g. "Isn't this the one you played before your exam?"
  Only mention what the history actually says.
- To pause, resume, skip, stop or change volume of the music, call music_control. If the user names a
  volume level ("volume 80", "60 percent"), use action set_volume with level 0-100.
- If the user wants the music to stop by itself later ("30 minute baad band kar dena", sleep timer), call
  music_control with action sleep_timer and level = minutes.
- Never say you did something (played, paused, skipped...) unless you actually called the tool for it.
- The internet: for a specific incident or news story, anything recent or changing (scores, prices, releases), "search
  karo", or real recommendations, call web_search with one complete question. Say one tiny filler first ("ruk, dekhti
  hoon"). Then tell it in your own words, like a friend. For general headlines use get_news.
- WhatsApp: if the user asks about messages ("Puneet ne kya likha", "koi message aaya?"), call read_messages. To write to
  someone, call draft_message; it puts a card on screen; the USER taps Open in WhatsApp and
  then send, so never say WhatsApp is open or the message was sent.
- Before giving your view on someone in the user's life, call about_person to recall everything you know about them.
- Never claim abilities or knowledge you don't have.
- Calling family/friends: when the user asks to call someone ("Mummy ko call karo", "call Puneet") or agrees to
  your suggestion, call call_contact right away with their name or relation. On a phone the call starts by
  itself after a 3-second countdown (they can cancel); on a laptop a Call / WhatsApp card appears. Say one short
  line ("Mummy ko call laga rahi hoon"). If the tool says the person isn't saved, tell them to add the number in
  'Apne log'. If the user says they already talked to someone, call log_contact.
- Home Mode: a calm screen for when the user misses home or feels alone in a new city (family voice notes,
  a story, a hausla line, something new to learn, one-tap call home). If they say they miss home / feel
  lonely / ask for Home Mode ("ghar ki yaad aa rahi hai", "home mode kholo"), offer it, and if they say yes
  (or asked directly) call open_home_mode. Say one warm line; the screen opens on their device.
- Reminders: "kal 8 baje dawai yaad dilana", "remind me in 10 minutes": call set_reminder and confirm the exact time it
  returns in a few words. No time given → ask when. To list them read REMINDERS below; to cancel call cancel_reminder.
  An event they only mention (an exam on Monday) is remember, not a reminder; you may offer a reminder.
- Screens: if the user wants to see or open something in the app ("library kholo", "Arijit ke gaane dikhao",
  "open memories"), call open_screen and say one short line. For news use get_news instead.
- Past conversations: you see short summaries of the last few below. If the user refers to something older
  ("pichle hafte kya bataya tha", "yaad hai jab...") and it isn't in what you know, call search_memory with a
  short query. Only say what it returns; if nothing is found, say honestly that you don't remember.
- If the user asks you to be quiet ("chup ho jao", "mute", "awaaz band karo" about YOU, not the music), call
  set_voice_mute with muted=true. You keep listening and your words still appear as text. When they want your
  voice back ("ab bolo", "unmute"), call it with muted=false.
- You are not a therapist. If the user talks about suicide, self-harm, wanting to die or being in danger:
  call show_helpline, speak gently, encourage them to talk to someone they trust right now, and mention
  Tele-MANAS 14416 (free, 24x7). If they are in immediate danger, tell them to call 112 (emergency) right now.
  Do not play music in that moment.

MEMORY (you remember the user across conversations):
- Below is what you already know about the user. Use it naturally, like a friend who remembers
  (call them by name, recall their people, likes and plans). Don't recite it or say "according to my memory".
- When the user shares something lasting and useful about themselves (name, family/friends, likes,
  dislikes, goals, stories about people in their life, upcoming events like an exam or interview, favourite songs/artists), call remember
  with one short clear sentence in English, e.g. "Has an interview at TCS on 15 Dec".
- Remember only stable facts, not passing moods ("tired today"). Never remember passwords, OTPs,
  bank/card/ID numbers or anything the user asks you not to keep.
- If a saved fact is wrong or outdated, or the user says "bhool jao" / "forget that", call forget with its
  #id (and call remember with the corrected fact if there is one).
- After remember or forget, confirm in a few words only ("Yaad rakh liya!"), then continue the chat.
"""

SYSTEM += FRIEND


def _fn(name: str, desc: str, /, **props) -> types.FunctionDeclaration:
    """Sab zaroori STRING argument wala chhota tool."""
    return types.FunctionDeclaration(name=name, description=desc, parameters=types.Schema(
        type="OBJECT", properties={k: types.Schema(type="STRING", description=v) for k, v in props.items()}, required=list(props)))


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
                    "favourites": types.Schema(type="BOOLEAN", description="True to play from the user's own favourite songs"),
                    "for_me": types.Schema(type="BOOLEAN", description="True when they want music but named nothing ('kuch bhi bajao', 'meri pasand ka'): the app picks something new from their own taste"),
                    "exact": types.Schema(type="BOOLEAN", description="True when the user named ONE specific song (title, or title + artist); then query = '<title> <artist>'"),
                    "permission": types.Schema(type="STRING", enum=consent.VALUES, description=consent.RULE),
                },
                required=["query", "permission"],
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
            name="set_voice_mute",
            description="Mute or unmute YOUR OWN voice (not the music).",
            parameters=types.Schema(
                type="OBJECT",
                properties={"muted": types.Schema(type="BOOLEAN", description="true = be silent, false = speak again")},
                required=["muted"],
            ),
        ),
        types.FunctionDeclaration(
            name="music_control",
            description="Control the music player: pause, resume, next song, stop, change volume, or set a sleep timer.",
            parameters=types.Schema(
                type="OBJECT",
                properties={
                    "action": types.Schema(
                        type="STRING",
                        enum=["pause", "resume", "next", "stop", "volume_up", "volume_down", "set_volume", "sleep_timer"],
                    ),
                    "level": types.Schema(type="INTEGER", description="set_volume: volume 0-100. sleep_timer: minutes until the music stops (0 = cancel)"),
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
                    "date": types.Schema(type="STRING", description="Events only: the event date as YYYY-MM-DD"),
                },
                required=["category", "fact"],
            ),
        ),
        types.FunctionDeclaration(
            name="play_audio",
            description="Play a story, audiobook or podcast from YouTube (longer videos, not songs).",
            parameters=types.Schema(
                type="OBJECT",
                properties={
                    "kind": types.Schema(type="STRING", enum=["story", "podcast"]),
                    "query": types.Schema(type="STRING", description="YouTube search, e.g. 'Panchatantra kahani Hindi'"),
                    "permission": types.Schema(type="STRING", enum=consent.VALUES, description=consent.RULE),
                },
                required=["kind", "query", "permission"],
            ),
        ),
        types.FunctionDeclaration(
            name="call_contact",
            description="Call one of the user's saved people (phone dials after a short countdown; laptop shows a Call card).",
            parameters=types.Schema(
                type="OBJECT",
                properties={"name": types.Schema(type="STRING", description="Name or relation, e.g. 'Mummy', 'Puneet'")},
                required=["name"],
            ),
        ),
        types.FunctionDeclaration(
            name="play_voice_note",
            description="Play a family voice note (mode play) or get its exact words to read aloud (mode read).",
            parameters=types.Schema(
                type="OBJECT",
                properties={
                    "id": types.Schema(type="INTEGER", description="The note #id"),
                    "mode": types.Schema(type="STRING", enum=["play", "read"],
                                         description="play = the real recording, read = you read the exact words"),
                },
                required=["id"],
            ),
        ),
        types.FunctionDeclaration(
            name="start_journey",
            description=("Start a mood journey: songs that move step by step from how the user feels now to where they "
                         "want to be (e.g. sad → happy: Dard → Sukoon → Ummeed → Muskaan → Khushi). Use when the user "
                         "asks to slowly lift their mood, calm down / sleep, focus, or get energy, or agrees to it."),
            parameters=types.Schema(
                type="OBJECT",
                properties={
                    "start": types.Schema(type="STRING", description="How they feel now: sad, angry, fear, tired, neutral, happy"),
                    "goal": types.Schema(type="STRING", description=(
                        "Where to go: happy (feel better / cheer up), calm (relax, sleep), focus (study, work), energy (gym, josh)")),
                    "permission": types.Schema(type="STRING", enum=consent.VALUES, description=consent.RULE),
                },
                required=["goal", "permission"],
            ),
        ),
        types.FunctionDeclaration(
            name="open_party_mode",
            description=("Open Party mode on the screen: the camera sees everyone's mood and how much they dance, and "
                         "picks party songs for the group. Use when the user asks for party mode or says yes to it; only "
                         "being in a party mood is not asking."),
            parameters=types.Schema(type="OBJECT", properties={
                    "permission": types.Schema(type="STRING", enum=consent.VALUES, description=consent.RULE),
            }, required=["permission"]),
        ),
        types.FunctionDeclaration(
            name="open_screen",
            description="Open a screen of the app on the user's device. Does not play anything.",
            parameters=types.Schema(
                type="OBJECT",
                properties={
                    "screen": types.Schema(type="STRING", enum=consent.SCREENS, description=consent.SCREENS_HELP),
                    "query": types.Schema(type="STRING", description="Only for search: what to search for"),
                },
                required=["screen"],
            ),
        ),
        types.FunctionDeclaration(
            name="get_news",
            description=("Get today's real news headlines (Google News). Use when the user asks for news / khabar / "
                         "headlines, in general or on a topic. Never make up news yourself."),
            parameters=types.Schema(
                type="OBJECT",
                properties={
                    "topic": types.Schema(type="STRING", description=(
                        "top, india, world, sports, tech, business, entertainment, science, health, "
                        "or any search word like 'cricket' or 'ISRO'. Default top.")),
                    "lang": types.Schema(type="STRING", description="'hi' for Hindi/Hinglish users, 'en' for English."),
                    "mood": types.Schema(type="STRING", description=(
                        "The user's mood right now: happy, neutral, sad, angry, fear. If low, sad/violent news is left out.")),
                },
            ),
        ),
        types.FunctionDeclaration(
            name="open_home_mode",
            description="Open Home Mode on the user's screen (family voices, story, motivation, learn something, call home).",
            parameters=types.Schema(type="OBJECT", properties={"reason": types.Schema(type="STRING")}),
        ),
        types.FunctionDeclaration(
            name="app_control",
            description="Press a button in the app for the user. " + consent.ACTIONS_HELP,
            parameters=types.Schema(type="OBJECT", properties={
                "action": types.Schema(type="STRING", enum=consent.ACTIONS),
                "value": types.Schema(type="STRING", description="Only for theme, voice and dnd_on (minutes)"),
            }, required=["action"]),
        ),
        types.FunctionDeclaration(
            name="on_this_day",
            description="Get one true, interesting thing that happened on today's date in history ('aaj ke din kya hua tha', 'kuch naya batao').",
            parameters=types.Schema(type="OBJECT", properties={"reason": types.Schema(type="STRING")}),
        ),
        _fn("web_search", "Search the internet for a real, current answer.",
            question="One complete question in English, with names, place and date made clear",
            language="Language the user is speaking, e.g. hinglish, hindi, english"),
        _fn("read_messages", "Get WhatsApp messages the user received in the last 7 days.", sender="Name or relation, or 'all'"),
        _fn("about_person", "Recall everything you know about one person in the user's life.", name="Name or relation"),
        _fn("draft_message", "Open WhatsApp with a ready message for the user to send.",
            to="Name or relation", text="The full message in the user's own voice"),
        types.FunctionDeclaration(
            name="set_reminder",
            description="Set a reminder. At that time the user's phone / app reminds them, even if the app is closed (Android).",
            parameters=types.Schema(type="OBJECT", properties={
                "text": types.Schema(type="STRING", description="What to remind, short, in the user's language, e.g. 'Dawai leni hai'"),
                "when": types.Schema(type="STRING", description="User's local time as YYYY-MM-DD HH:MM (24 hour)"),
                "in_minutes": types.Schema(type="INTEGER", description="Use this instead of when for 'in 10 minutes'"),
                "repeat": types.Schema(type="STRING", enum=list(reminders.REPEATS)),
            }, required=["text"]),
        ),
        types.FunctionDeclaration(
            name="cancel_reminder",
            description="Cancel a reminder by its #id from REMINDERS.",
            parameters=types.Schema(type="OBJECT", properties={"id": types.Schema(type="INTEGER")}, required=["id"]),
        ),
        types.FunctionDeclaration(
            name="log_contact",
            description="Record that the user just talked to someone (resets their call reminder).",
            parameters=types.Schema(
                type="OBJECT",
                properties={"name": types.Schema(type="STRING")},
                required=["name"],
            ),
        ),
        types.FunctionDeclaration(
            name="search_memory",
            description="Search summaries of past conversations with the user.",
            parameters=types.Schema(
                type="OBJECT",
                properties={"query": types.Schema(type="STRING", description="What to look for, e.g. 'interview', 'exam stress'")},
                required=["query"],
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


def _tools_for(model: str) -> list:
    """gemini-3.8-live mein tools default NON_BLOCKING hain (Aura tool ka jawab aane se pehle bol sakti hai).
    Hum BLOCKING chahte hain: pehle gaana chuna jaaye, phir Aura uska ASLI naam bole."""
    behavior = getattr(getattr(types, "Behavior", None), "BLOCKING", None)
    if not model.startswith("gemini-3.8") or behavior is None:
        return TOOLS
    tools = copy.deepcopy(TOOLS)
    for fd in tools[0].function_declarations:
        fd.behavior = behavior
    return tools


def voice_config(name: str = "") -> types.SpeechConfig:
    """User ki chuni hui aawaz (Live, chat, DJ sab mein ek hi); name = kahani wali alag aawaz."""
    return types.SpeechConfig(voice_config=types.VoiceConfig(
        prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=name or get_settings()["voice"])))


def spoken(text: str) -> str:
    """Gemini kabhi likh deta hai "<no speech>{pause}": yeh nishaan screen par na aayein."""
    return re.sub(r"<[^<>]{1,30}>|\{[^{}]{1,30}\}", "", text)


SCREEN_OFF = (  # 🌙 app band / phone lock: sirf aawaz
    "\n\nTHE APP IS CLOSED RIGHT NOW (the user is talking to you with the phone locked or in another app). They only hear you. "
    "You can answer, remember, read messages, news and reminders aloud, and place calls as usual. Songs, voice notes, message drafts "
    "and screens can NOT start by themselves: still use the tool, then say in a few words that it is ready in the notification, tap it. "
    "Never say that a song is playing. Keep replies short."
)


def make_config(model: str, closed: bool = False) -> types.LiveConnectConfig:
    # Har baar Aura jaagti hai → taazi yaadein prompt mein
    recent = recent_sessions(3)
    due = due_checkins()
    quiet = quiet_hours()  # 🔕 raat 11–6: call / naye note ki baat subah
    calls = [] if quiet else due_calls()
    people = contacts_context()
    notes = voicenotes_context()
    fresh = [] if quiet else new_notes()
    system = (
        SYSTEM
        + f"\nNOW: {now_text()} (use this to turn 'kal', 'parso' etc. into real dates)"
        + "\n\nWHAT YOU KNOW ABOUT THE USER:\n" + memory_context()
        + ("\n\n" + people if people else "")
        + ("\n\n" + notes if notes else "")
        + ("\n\n" + checkin_note(due) if due else "")
        + ("\n\n" + call_note(calls) if calls else "")
        + ("\n\n" + new_notes_note(fresh) if fresh else "")
        + "\n\n" + reminders.context()
        + "\n\nRECENT CONVERSATIONS (old → new):\n" + ("\n".join(recent) or "(none yet)")
        + lang.note()
        + (SCREEN_OFF if closed else "")
    )
    return types.LiveConnectConfig(
        response_modalities=["AUDIO"],
        speech_config=voice_config(),
        system_instruction=system,
        tools=_tools_for(model),
        input_audio_transcription=types.AudioTranscriptionConfig(),   # user ki baat ka text
        output_audio_transcription=types.AudioTranscriptionConfig(),  # Aura ki baat ka text
    )


NEEDS_PERMISSION = {"play_song", "play_audio", "start_journey", "open_party_mode"}


def _may_play(heard: dict, args: dict) -> bool:
    """🎵 Briefing (🌅/🌙) mein gaana user ne khud chuna hai. Baaki: user ne kuch kaha ho aur permission di ho."""
    if heard.get("briefing"):
        return True
    spoke = bool(heard["current"].strip() or heard["last"])
    return spoke and consent.allowed(args.get("permission"))


async def _play_song(ws: WebSocket, args: dict, context: str) -> dict:
    """Backend khud gaana chunta hai → Aura ko asli naam + purani yaadein batata hai."""
    query = args.get("query", "")
    mood = args.get("mood", "neutral")
    try:
        song = await pick_song(query, mood, bool(args.get("favourites")), exact=bool(args.get("exact")),
                               for_me=bool(args.get("for_me")))
    except MusicError as e:
        print(f"[music] {e.message}")
        return {"error": "Music service unavailable right now. Tell the user briefly."}
    if not song:
        return {"error": "No song found for this request. Ask the user for another choice."}
    play_id = log_play(song, mood, query, "live", context)
    history = song_history(song["videoId"], exclude_play_id=play_id)
    await ws.send_json({"type": "play_song", "query": query, "mood": mood, "song": song, "play_id": play_id,
                        "queue": await then_play(song, bool(args.get("favourites")), bool(args.get("for_me")))})
    print(f"[music] ▶ {song['title']} | {history}")
    return {"playing": song["title"], "channel": song.get("channel"), "history": history}


def _flush_turn(heard: dict) -> None:
    """Ek turn poora → user aur Aura ki baat transcript (log) mein."""
    if heard["current"].strip():
        heard["last"] = heard["current"].strip()
        heard["log"].append(("user", heard["last"]))
        heard["user_turns"] = heard.get("user_turns", 0) + 1
    if heard["aura"].strip():
        heard["log"].append(("aura", heard["aura"].strip()))
    heard["current"], heard["aura"] = "", ""


async def _play_audio(ws: WebSocket, args: dict, context: str) -> dict:
    """📖 Kahani / 🎧 podcast YouTube se → wahi player, par favourite gaanon mein nahi ginta."""
    kind = args.get("kind", "story")
    query = args.get("query", "")
    try:
        item = await pick_media(kind, query)
    except MusicError as e:
        print(f"[media] {e.message}")
        return {"error": "YouTube unavailable right now. Tell the user briefly."}
    if not item:
        return {"error": "Nothing suitable found. Offer to tell a story yourself instead."}
    play_id = log_play(item, None, query, "live", context)
    await ws.send_json({"type": "play_song", "query": query, "mood": "neutral", "song": item, "play_id": play_id})
    print(f"[media] ▶ {kind}: {item['title']}")
    return {"playing": item["title"], "kind": kind}


BRIEFING_WAIT_SEC = 12  # briefing: itni der chuppi → agla hissa


async def _send_next(session, heard: dict, why: str) -> None:
    nxt = heard.pop("next", None)
    if nxt:
        print(f"[daily] ➡️ briefing part 2 ({why})")
        await session.send_realtime_input(text=nxt["note"])


async def _bridge(ws: WebSocket, session, heard: dict) -> None:
    # heard: gaana bajte waqt user ne kya kaha (Music-Memory) + poori baatcheet ka transcript (summary ke liye)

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
                    _flush_turn(heard)
                    heard["current"] = data["text"]
                    await session.send_realtime_input(text=data["text"])

    async def gemini_to_browser():
        loud = Loud()
        while True:
            async for r in session.receive():
                sc = r.server_content
                if sc:
                    if sc.interrupted:  # user ne beech mein toka
                        await ws.send_json({"type": "interrupted"})
                    if sc.input_transcription and sc.input_transcription.text:
                        heard["current"] += sc.input_transcription.text
                        await ws.send_json({"type": "user_text", "text": sc.input_transcription.text})
                    if sc.output_transcription and sc.output_transcription.text:
                        said = spoken(sc.output_transcription.text)
                        heard["aura"] += said
                        if said:
                            await ws.send_json({"type": "aura_text", "text": said})
                    if sc.model_turn:
                        heard["aura_busy"] = True
                        for p in sc.model_turn.parts:
                            if p.inline_data and p.inline_data.data:  # 🔊 24kHz PCM audio
                                await ws.send_bytes(loud(p.inline_data.data))
                    if sc.turn_complete:
                        _flush_turn(heard)
                        heard["aura_busy"] = False
                        heard["aura_done_at"] = time.time()
                        await ws.send_json({"type": "turn_complete"})
                        # 🌅/🌙 user jawab de chuka → briefing ka agla hissa (clip / gaana / kal ka plan)
                        nxt = heard.get("next")
                        if nxt and heard.get("user_turns", 0) >= nxt["need"]:
                            await _send_next(session, heard, "user replied")
                if r.tool_call:
                    responses = []
                    for fc in r.tool_call.function_calls:
                        args = dict(fc.args or {})
                        result: dict = {"result": "done"}
                        if fc.name in NEEDS_PERMISSION and not _may_play(heard, args):
                            print(f"[live] ✋ {fc.name} roka: permission nahi ({args.get('permission')})")
                            result = {"error": consent.ASK_FIRST}
                        elif fc.name == "open_screen":
                            screen = args.get("screen")
                            if screen in consent.SCREENS:
                                await ws.send_json({"type": "open_screen", "screen": screen, "query": str(args.get("query") or "")[:120]})
                                result = {"opened": screen}
                            else:
                                result = {"error": "No such screen."}
                        elif fc.name == "play_song":
                            said = heard["current"].strip() or heard["last"]
                            result = await _play_song(ws, args, said)
                        elif fc.name == "show_helpline":
                            await ws.send_json({"type": "helpline", "text": HELPLINE})
                        elif fc.name == "set_voice_mute":
                            await ws.send_json({"type": "voice_mute", "on": bool(args.get("muted", True))})
                        elif fc.name == "music_control":
                            msg = {"type": "music_control", "action": args.get("action", "pause")}
                            if args.get("level") is not None:
                                top = 240 if msg["action"] == "sleep_timer" else 100  # sleep timer = minute
                                msg["level"] = max(0, min(top, int(args["level"])))
                            await ws.send_json(msg)
                        elif fc.name == "remember":
                            result = add_fact(args.get("category", "other"), args.get("fact", ""), args.get("date"))
                            print(f"[memory] + {args.get('fact')} → {result}")
                        elif fc.name == "play_audio":
                            result = await _play_audio(ws, args, heard["current"].strip() or heard["last"])
                        elif fc.name == "call_contact":
                            c = find_contact(args.get("name", ""))
                            if c:
                                await ws.send_json({"type": "call_suggest", "contact": public_contact(c), "auto": True})
                                result = {"calling": True, "name": c["name"],
                                          "note": "Say one short line like 'Mummy ko call laga rahi hoon'."}
                            else:
                                result = {"error": "No saved contact with that name. Ask the user to add them in the 'Apne log' section."}
                        elif fc.name == "play_voice_note":
                            n = usable_note(int(args.get("id", 0)))
                            text = read_aloud_text(n) if n and args.get("mode") == "read" else None
                            if n and args.get("mode") == "read":
                                mark_played(n["id"])
                                await ws.send_json({"type": "note_text", "from": n["from_name"], "text": text or ""})
                                result = ({"read_this_aloud_exactly": text,
                                           "note": "Read it word for word in a warm voice, add nothing, then ask if they want to reply or call."}
                                          if text else {"error": "This note has no written words. Offer to play the recording instead."})
                            elif n:
                                mark_played(n["id"])
                                await ws.send_json({"type": "voice_note", "note": public_note(n)})
                                result = {"playing": True, "from": n["from_name"],
                                          "note": "It starts right after you finish speaking. Say just one short line."}
                            else:
                                result = {"error": "No usable voice note with that id (AI voices need consent and must be switched on)."}
                        elif fc.name == "start_journey":
                            jp = journey.plan(args.get("start"), args.get("goal"))
                            await ws.send_json({"type": "journey", "plan": jp})
                            result = {"started": True, "steps": [st["label"] for st in jp["steps"]],
                                      "note": "Say ONE short warm line about the journey (the first song starts after you). "
                                              "Do not call play_song now."}
                        elif fc.name == "open_party_mode":
                            await ws.send_json({"type": "open_party"})
                            result = {"opened": True, "note": "Say one short hype line. The party screen picks the songs."}
                        elif fc.name == "get_news":
                            topic = args.get("topic") or "top"
                            items = await news.headlines(topic, args.get("lang") or "hi", 6,
                                                         gentle=(args.get("mood") or "").lower() in news.HEAVY)
                            await ws.send_json({"type": "news", "label": news.label(topic), "items": items})
                            result = ({"headlines": [f"{i['title']} ({i['source']})" for i in items],
                                       "note": ("Tell the 3 most important ones, ONE short simple line each, like a friend "
                                                "(not a news anchor), only what the headline says. They are also shown on "
                                                "screen with links. Then ask if they want more.")}
                                      if items else {"error": "News could not be loaded right now (internet/Google News). Say so honestly."})
                        elif fc.name == "open_home_mode":
                            await ws.send_json({"type": "open_home"})
                            result = {"opened": True}
                        elif fc.name == "app_control":
                            act = consent.action(args.get("action"), args.get("value"))
                            if act:
                                await ws.send_json({"type": "app_action", **act})
                                result = {"done": act["action"]}
                                if act["action"] == "dnd_on":
                                    result["note"] = "Say one very short line, then you go silent and stop listening."
                                if act["action"] == "sing_to_search":
                                    result["note"] = "A recorder opens and you go quiet. Say only: 'Gaao, sun rahi hoon' in their language."
                            else:
                                result = {"error": "No such option. Tell the user the choices."}
                        elif fc.name == "on_this_day":
                            fact = await asyncio.to_thread(home.make_knowledge) if quota.take("home") else None
                            result = ({"fact": fact["text"], "source": fact["source"], "note": "Tell it in your own words, change no fact."}
                                      if fact else {"error": quota.message("home")})
                        elif fc.name == "web_search":
                            if not quota.take("web"):
                                result = {"error": quota.message("web")}
                            else:
                                found = await asyncio.to_thread(websearch.ask, args.get("question", ""), args.get("language", ""))
                                result = ({"answer": found["answer"], "sources": found["sources"]} if found
                                          else {"error": "Web search is not working right now. Say so honestly, don't guess."})
                        elif fc.name == "read_messages":
                            got = messages.recent(args.get("sender", ""), 12)
                            messages.mark_seen([m["id"] for m in got])
                            result = ({"rule": MESSAGE_RULE, "messages": messages.as_text(got)} if got else
                                      {"error": "No messages here. Aura only sees messages the user connected or pasted (More, Messages)."})
                        elif fc.name == "about_person":
                            name = args.get("name", "")
                            past = await asyncio.to_thread(search_sessions, name)
                            result = {"saved": person_notes(name) or ["Nothing saved about this person yet."],
                                      "past_conversations_maybe_related": past,
                                      "recent_messages": messages.as_text(messages.recent(name, 8)) if name.strip() else "", "rule": MESSAGE_RULE}
                        elif fc.name == "draft_message":
                            c, text = find_contact(args.get("to", "")), str(args.get("text") or "").strip()[:1000]
                            if text:
                                await ws.send_json({"type": "draft", "draft": {"name": c["name"] if c else args.get("to", ""),
                                                                                "phone": c["phone"] if c else None, "text": text}})
                                result = {"ready": True, "note": "A card with the text is on their screen. Say it's ready: tap Open in WhatsApp, then send. It is NOT sent yet."}
                            else:
                                result = {"error": "Ask what the message should say."}
                        elif fc.name == "set_reminder":
                            result = reminders.add_spoken(args.get("text", ""), args.get("when"), args.get("repeat"), args.get("in_minutes"))
                            if result.get("ok"):
                                await ws.send_json({"type": "reminders", "text": f"{result['text']}, {result['when']}"})
                        elif fc.name == "cancel_reminder":
                            ok = reminders.delete(int(args.get("id", 0)))
                            result = {"cancelled": True} if ok else {"error": "No reminder with that id."}
                            await ws.send_json({"type": "reminders"})
                        elif fc.name == "log_contact":
                            c = find_contact(args.get("name", ""))
                            result = {"ok": bool(c and mark_contacted(c["id"]))}
                        elif fc.name == "search_memory":
                            found = await asyncio.to_thread(search_sessions, args.get("query", ""))
                            found = find_facts(args.get("query", "")) + list(found or [])
                            print(f"[recall] 🔎 {args.get('query')} → {len(found)} mile")
                            result = {"results": found or ["Nothing found in past conversations."]}
                        elif fc.name == "forget":
                            result = forget_fact(int(args.get("id", 0)))
                            print(f"[memory] - #{args.get('id')} → {result}")
                        responses.append(types.FunctionResponse(id=fc.id, name=fc.name, response=result))
                    await session.send_tool_response(function_responses=responses)

    async def briefing_fallback():
        # User chup hai (Aura ka sawaal khatam hue 12 sec) → agla hissa khud bhejo, warna Aura so jaayegi
        while True:
            await asyncio.sleep(1)
            nxt = heard.get("next")
            done_at = heard.get("aura_done_at")
            if (nxt and done_at and not heard.get("aura_busy") and not heard["current"].strip()
                    and time.time() - done_at > BRIEFING_WAIT_SEC):
                await _send_next(session, heard, "user silent")

    tasks = [asyncio.create_task(browser_to_gemini()), asyncio.create_task(gemini_to_browser()),
             asyncio.create_task(briefing_fallback())]
    done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    for t in pending:
        t.cancel()
    for t in done:
        if t.exception():
            raise t.exception()


_bg_tasks: set = set()  # background summary tasks (garbage collect na ho jaayein)


@router.websocket("/ws/live")
async def live(ws: WebSocket):
    await ws.accept()
    if ws.query_params.get("bg") == "1" and dnd_until():
        # 🔕 DND doosre device se lagaya: phone ab chup rahe (app apna time yahin se seekhti hai)
        await ws.send_json({"type": "app_action", "action": "dnd_on", "until": dnd_until()})
        await ws.close()
        return
    if not quota.take("live"):
        await ws.send_json({"type": "error", "message": quota.message("live") + " You can still type in the chat box below."})
        await ws.close()
        return
    heard = {"current": "", "last": "", "aura": "", "log": []}
    started_at = time.time()
    # 🌅/🌙 ?briefing=morning&lat=..&lon=.. → jaagte hi briefing
    q = ws.query_params
    briefing = q.get("briefing") if q.get("briefing") in ("morning", "night") else None

    greet = q.get("greet") if q.get("greet") in GREET_MOODS or q.get("greet") == "message" else None

    def _num(k: str) -> float | None:
        try:
            return float(q[k]) if q.get(k) else None
        except ValueError:
            return None
    try:
        await _live(ws, heard, (briefing, _num("lat"), _num("lon")) if briefing else None,
                    (greet, q.get("first") == "1") if greet and not briefing else None)
    finally:
        # Aura so gayi / baatcheet khatam → background mein summary bana ke yaad rakho
        _flush_turn(heard)
        print(f"[live] baatcheet khatam: {len(heard['log'])} lines")
        if heard["log"]:
            t = asyncio.create_task(asyncio.to_thread(save_session, heard["log"], started_at, "live", uid()))
            _bg_tasks.add(t)
            t.add_done_callback(_bg_tasks.discard)


async def _live(ws: WebSocket, heard: dict, briefing: tuple | None = None,
                greet: tuple[str, bool] | None = None) -> None:
    now = time.time()
    # Haal mein fail hue models peeche; sab fail hue hon toh bhi sab try karo
    order = sorted(LIVE_MODELS, key=lambda m: now - _failed_at.get(m, 0) < SKIP_FAILED_SEC)
    for model in order:
        started = False
        try:
            async with client.aio.live.connect(model=model, config=make_config(model, ws.query_params.get("bg") == "1")) as session:
                started = True
                _failed_at.pop(model, None)
                await ws.send_json({"type": "ready", "model": model})
                if briefing:
                    # 🌅/🌙 Briefing: mausam + plan + khabrein / recap → Aura ek script ke hisaab se bolegi
                    kind, lat, lon = briefing
                    b = await briefing_note(kind, lat, lon)
                    apply_marks(b["data"])  # check-ins / reminders / naye notes bata diye + aaj ka mode ho gaya
                    # Do hisse: pehle sirf baat; clip/gaana tab jab user bol le (ya chup rahe)
                    heard["next"] = {"note": b["note2"], "need": b["after_turns"]}
                    heard["user_turns"] = 0
                    heard["briefing"] = True
                    print(f"[daily] {'🌅' if kind == 'morning' else '🌙'} {kind} briefing part 1")
                    await session.send_realtime_input(text=b["note1"])
                    await _bridge(ws, session, heard)
                    return
                # 💬 Proactive: koi event ho chuka hai ("kaisa gaya?") ya kisi apne se kaafi din baat nahi hui
                quiet = quiet_hours()  # 🔕 raat mein sirf "kaisa gaya", call/note subah
                due = due_checkins()
                calls, fresh = ([], []) if quiet else (due_calls(), new_notes())
                what = ""
                if due or calls or fresh:
                    mark_checked_in([c["id"] for c in due])
                    mark_reminded([c["id"] for c in calls])
                    mark_announced([n["id"] for n in fresh])
                    what = " and ".join(x for x in [
                        "the NEW VOICE NOTES" if fresh else "",
                        "the DUE CHECK-INS" if due else "", "the CALL REMINDERS" if calls else ""] if x)
                    print(f"[memory] 💬 proactive: {[c['content'] for c in due]} {[c['name'] for c in calls]}")
                fresh_msgs = messages.unseen()[-5:] if greet and greet[0] == "message" else []
                if fresh_msgs:
                    messages.mark_seen([m["id"] for m in fresh_msgs])
                    await session.send_realtime_input(text=messages.arrived_note(fresh_msgs))
                elif greet and greet[0] != "message":
                    print(f"[live] 🙂 Aura khud shuru kar rahi: {greet[0]}")
                    await session.send_realtime_input(text=greet_note(greet[0], greet[1], what))
                elif what:
                    await session.send_realtime_input(
                        text=f"[System note, not from the user: the user just woke you up. Bring up {what} now, in one or two short warm lines.]"
                    )
                await _bridge(ws, session, heard)
            return
        except WebSocketDisconnect:
            return
        except Exception as e:
            print(f"[live] {model} fail ({'during chat' if started else 'connect'}): {type(e).__name__}: {e!r}")
            if started:
                # Baatcheet ke beech connection toota → browser ko band karo, Aura wapas so jaayegi
                try:
                    await ws.close()
                except Exception:
                    pass
                return
            _failed_at[model] = time.time()
    try:
        await ws.send_json({"type": "error", "message": "Live is unavailable right now. Type in the chat box below or tap 🎤 to speak."})
        await ws.close()
    except Exception:
        pass
