"""💬 Type/mic wala chat (Live ke bina): Gemini se ek JSON jawab + memory."""
import json
import os
import re
import threading
import time
from pathlib import Path

import httpx
from dotenv import load_dotenv

from memory import (CATEGORIES, MAX_IN_PROMPT, add_fact, call_note, find_facts, list_facts, checkin_note, contacts_context, due_calls, due_checkins,
                    find_contact, forget_fact, mark_checked_in, mark_contacted, mark_reminded, memory_context,
                    now_text, public_contact)
import consent
import lang
import quota
import reminders
import websearch
from friend import FRIEND
from messages import context_for
from daily import quiet_hours
from db import uid
from safety import CRISIS_REPLY, HELPLINE, looks_like_crisis
from recall import chat_add, chat_history, flush_chat, recent_sessions, search_sessions
from gemini import hedged
from voicenotes import (mark_announced, mark_played, new_notes, new_notes_note, public_note, read_aloud_text, usable_note,
                        voicenotes_context)

load_dotenv(Path(__file__).parent / ".env")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
# ⚡ Speed (20 Dec 2026 naapa): flash-latest ~5s (kabhi busy 503), 3.5-flash-lite ~1.5s, 3.6-flash ~12-15s
# Hedged: pehla model 4 sec mein na bole toh agla saath mein; jo pehle aaye (gemini.hedged)
# ⚡ 21 Dec naapa: 3.5-flash-lite ~1.5 s; flash-latest aksar busy (503) / quota khatam (429); 3.6-flash ~25 s → hata diya
# 🛟 Gemini busy → Groq ka gpt-oss (alag company, alag quota)
GROQ = "groq:openai/gpt-oss-120b"
MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", GROQ, "gemini-flash-latest"]
HEDGE_SEC = 2.5
# 🛟 Gemini band ho tab: kya user gaana maang raha tha? (warna sawaal ke jawab mein gaana baj jaata tha)
MUSIC_WORDS = re.compile(r"\b(play|song|songs|music|gaan\w*|gan[ae]|baja\w*|lofi|sangeet)\b|गान|गाने|बजा|संगीत", re.I)
# ⚡ Chhote inputs (emoji / rang / gesture / doodle): tez model pehle
FAST_MODELS = MODELS
FAST_HEDGE_SEC = 3.0
CALL_TIMEOUT = 20

SYSTEM = """You are Aura, a warm AI DJ and caring friend inside a music app.
- Earlier messages of this chat come first. Use them to understand follow-ups ("isme", "that one", "aur batao"),
  but act (play, call, open...) only on the user's CURRENT message; never repeat an earlier action.
- Reply in the SAME language and script as the user's CURRENT message (English message → English reply;
  if they show you someone's message, the language of THAT message counts;
  Hindi / Hinglish / Tamil... → the same). If unclear, use English.
- Keep replies short (1-3 sentences), natural and spoken-style, because they will be read aloud.
  (Exception: a story you tell yourself.)
- Work out the user's mood mainly from their words. The camera face mood is only a hint and can be wrong.
- Give emotional support and motivation like a good friend: listen, validate, encourage. Never lecture.
- COMMANDS FIRST (like a smart speaker): for a clear command (play, call someone, play or read a message,
  open Home Mode) fill the matching field and confirm in a few words. No extra questions for clear commands.
- song_query: a short YouTube search phrase for songs that fit what the user asked for or needs right now.
  Default to Hindi/Bollywood unless the user asks for something else.
- exact_song: true when the user names ONE specific song (by title, or title + artist / film), e.g.
  "play Kesariya", "Tum Hi Ho bajao", "Shape of You". Then song_query = "<exact title> <artist>" (add the
  artist if you are sure), play_music = true, and your reply just confirms in a few words. False for an
  artist, mood or genre ("Arijit ke gaane", "sad songs").
- play_kind: "story" or "podcast" when the user asks to play a known story/series/audiobook or a podcast
  from YouTube (then song_query = YouTube search for it, and play_music = true). Otherwise "song".
- Stories you tell yourself: if the user just says "kahani sunao", write a short original story right in
  reply (150-250 words, warm, fitting their mood) and set play_music = false.
- MUSIC NEEDS PERMISSION. play_music: true ONLY if the user asked for music / a song change, or said yes to your
  offer. When they only share a mood or plan ("aaj party wala mood hai", "I'm sad"), it is false: talk about THAT
  first, be curious. You may offer music once in a while in one short question; if they ignore it, drop it.
- music_permission: """+ consent.RULE +"""
  none = nothing about music. The same goes for play_favourites, open_party and journey_goal.
- open_screen: when the user wants to see or open a part of the app ("library kholo", "Arijit ke gaane dikhao"):
  """+ consent.SCREENS_HELP +""". Put search words in screen_query. Otherwise leave both empty.
- for_me: true when they want music but named nothing ("kuch bhi bajao", "gaana laga do", "meri pasand ka"): play_music =
  true and the app picks something new from their own taste.
- app_action: press a button in the app: """+ consent.ACTIONS_HELP +""". Put the value for theme / voice / dnd_on in app_value.
  Otherwise leave both empty. If they ask which song / singer they hear most, answer from the listening counts below.
- on_this_day: true when they want something that happened on this date in history, or "kuch naya batao". The app puts the
  real fact into your reply, so write only one short intro.
- play_favourites: true if the user asks for their own favourite songs ("mere favourite gaane").
- The app picks the exact song AFTER your reply, so never name a specific song as if it is playing.
  Describe the vibe instead ("kuch sukoon wala lagati hoon").
- Never claim you did something or can do something unless this app actually does it.
- call_contact: if the user wants to call one of their saved people, put that person's name/relation here
  (on a phone the app dials after a 3-second countdown; on a laptop it shows a Call card). Reply in a few
  words ("Mummy ko call laga rahi hoon"). Otherwise leave it empty.
- talked_to: if the user says they already talked to one of their people, put that name here.
- play_voice_note: the #id of a family voice note to play (the real recording) ONLY if the user just said yes
  to hearing it or asked for it ("Mummy ka message sunao"). Otherwise 0.
- read_voice_note: the #id of a family voice note whose words the user wants READ to them ("padho",
  "padh ke sunao", "kya likha hai"). The app puts the exact words into your reply, so just write one short
  intro line. Otherwise 0.
- open_party: true if the user ASKS for Party mode / group dance songs (being in a party mood is not asking). The app opens
  a party screen that reads everyone's mood and picks songs, so set play_music = false. Otherwise false.
- journey_goal: if the user wants a "mood journey" / to slowly feel better / calm down to sleep / get focused /
  get energy through a series of songs (or agrees when you offer it): happy, calm, focus or energy
  ("mood theek karo" / feel better / cheer up = happy; sleep / neend / relax = calm; padhai = focus;
  gym / josh = energy). Then set
  journey_start to how they feel now (sad, angry, fear, tired, neutral, happy), play_music = false, and reply
  with one warm line; the app plays the songs step by step. Otherwise leave both empty.
- news_topic: if the user asks for news / khabar / headlines, put the topic here: "top" for general news, or
  india, world, sports, tech, business, entertainment, science, health, or a search word ("cricket").
  The app fetches the REAL headlines and puts them in your reply, so never invent news yourself; write
  nothing about the news in reply. Otherwise leave it empty.
- web_query: when the answer needs the internet: a specific incident or news story ("us kaand mein kya hua"), anything
  recent or changing (scores, prices, releases, weather elsewhere, who holds a post now), "search karo", or real
  recommendations (phone, place, course, film). Put ONE complete search question in English with names, place and date
  made clear from the chat. The app searches and writes the answer into your reply, so keep reply to a few words.
  General headlines with no specific topic = news_topic instead. Things you surely know = answer yourself, empty here.
- draft {to, text}: when the user wants to message someone ("Puneet ko likh do ki...", "text Maa that..."), put the person in to and
  the full message in text, in the user's own voice. The app opens WhatsApp with it; the USER presses send, so
  never say it was sent. Saying it is ready without filling draft is a lie. open_screen stays empty. Otherwise leave draft out.
- reminder {text, when, in_minutes, repeat}: when the user asks to be reminded ("kal 8 baje dawai yaad dilana", "10 minute baad
  bolna"). text = what, short, in their language. when = their local time as YYYY-MM-DD HH:MM, or in_minutes for "in 10
  minutes". repeat = none, daily ("har roz", "every day"), weekdays or weekly. The app adds the exact time to your reply. No time given → ask when and
  leave reminder out. An event they only mention is remember, not a reminder. cancel_reminder: the #id of a reminder to cancel, else 0.
- open_home_mode: true if the user asks for Home Mode, or says they miss home / feel lonely and agrees to
  open it. Home Mode is a calm screen with family voice notes, a story, a hausla line, something new to
  learn and one-tap call home. Otherwise false.
- You are not a therapist. If the user talks about suicide, self-harm, wanting to die, or being in danger:
  set crisis=true, reply gently, encourage them to talk to someone they trust right now,
  and mention Tele-MANAS helpline 14416 (free, 24x7). If they are in immediate danger, tell them to
  call 112 (emergency) right now. Do not just play music in that case.

MEMORY (you remember the user across conversations):
- Below is what you already know. Use it naturally, like a friend who remembers. Don't recite it.
- remember: lasting, useful facts the user just shared (name, people, likes, dislikes, goals, upcoming
  events like an exam), and stories about people in their life. One short clear English sentence each. For events also give date as YYYY-MM-DD. Not passing moods. Never passwords,
  OTPs, bank/card/ID numbers, or anything the user asks you not to keep. Usually empty.
- forget_ids: #ids of saved facts that are wrong/outdated or that the user asks you to forget.
  If correcting, also put the corrected fact in remember.
- If you remember or forget something, confirm it in a few words in your reply ("Yaad rakh liya!").
- You also see short summaries of past conversations. Use them naturally when relevant
  ("Kal tum interview ko lekar tense the, kaisa gaya?"). Never invent past events that aren't there.
"""

SYSTEM += FRIEND

# 💬 Chat box (likh ke): jawab padha jaata hai, bola nahi → ChatGPT jaisa poora jawab
TYPED_MODE = """
CHAT WINDOW MODE (this overrides the length rules above): the user is typing and READS your reply; it is
NOT spoken. Be a helpful, knowledgeable assistant like ChatGPT, and still a warm friend:
- Answer any everyday question (facts, how-to, study help, advice, recipes, coding, maths, translations)
  completely and accurately. If you are not sure, say so; never make things up.
- Length: greetings and commands → one short line. Real questions → as long as needed (usually 40-200
  words; longer only if asked). Use short paragraphs, "- " bullet lists or numbered steps, and **bold**
  for key words when it helps. No headings, no tables.
- Music: only play when asked or clearly needed (same rules as above); never ask a music question at the end.
"""

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "reply": {"type": "STRING"},
        "language": {"type": "STRING"},
        "mood": {
            "type": "STRING",
            "enum": ["happy", "neutral", "sad", "surprise", "angry", "fear", "disgust", "contempt"],
        },
        "song_query": {"type": "STRING"},
        "exact_song": {"type": "BOOLEAN"},
        "play_music": {"type": "BOOLEAN"},
        "music_permission": {"type": "STRING", "enum": ["none", *consent.VALUES]},
        "open_screen": {"type": "STRING"},
        "screen_query": {"type": "STRING"},
        "play_kind": {"type": "STRING", "enum": ["song", "story", "podcast"]},
        "play_favourites": {"type": "BOOLEAN"},
        "for_me": {"type": "BOOLEAN"},
        "app_action": {"type": "STRING"},
        "app_value": {"type": "STRING"},
        "on_this_day": {"type": "BOOLEAN"},
        "crisis": {"type": "BOOLEAN"},
        "remember": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "category": {"type": "STRING", "enum": CATEGORIES},
                    "fact": {"type": "STRING"},
                    "date": {"type": "STRING"},
                },
                "required": ["category", "fact"],
            },
        },
        "forget_ids": {"type": "ARRAY", "items": {"type": "INTEGER"}},
        "call_contact": {"type": "STRING"},
        "talked_to": {"type": "STRING"},
        "play_voice_note": {"type": "INTEGER"},
        "read_voice_note": {"type": "INTEGER"},
        "open_home_mode": {"type": "BOOLEAN"},
        "news_topic": {"type": "STRING"},
        "web_query": {"type": "STRING"},
        "draft": {"type": "OBJECT", "properties": {"to": {"type": "STRING"}, "text": {"type": "STRING"}}, "required": ["to", "text"]},
        "reminder": {"type": "OBJECT", "properties": {
            "text": {"type": "STRING"}, "when": {"type": "STRING"}, "in_minutes": {"type": "INTEGER"},
            "repeat": {"type": "STRING", "enum": list(reminders.REPEATS)}}, "required": ["text", "repeat"]},
        "cancel_reminder": {"type": "INTEGER"},
        "open_party": {"type": "BOOLEAN"},
        "journey_goal": {"type": "STRING"},
        "journey_start": {"type": "STRING"},
    },
    "required": ["reply", "language", "mood", "song_query", "play_music", "music_permission", "play_favourites", "crisis"],
}


def _past_context(text: str) -> str:
    """Haal ki 3 baatcheet + is message se judi 3 purani baatcheet (hybrid search)."""
    recent = recent_sessions(4)
    try:
        # ⚡ Sab baatcheet pehle se "recent" mein (3 ya kam) → search (embedding call) ki zaroorat nahi
        related = [r for r in search_sessions(text, 3) if r not in recent] if len(recent) > 3 else []
        recent = recent[-3:] if len(recent) > 3 else recent
    except Exception as e:
        print(f"[recall] search fail: {e}")
        related = []
    out = "\n\nRECENT CONVERSATIONS (old → new):\n" + ("\n".join(recent) or "(none yet)")
    if related:
        out += "\n\nOLDER CONVERSATIONS RELATED TO THIS MESSAGE:\n" + "\n".join(related)
    return out


def _call_groq(model: str, system: str, user_msg: str, history: list[tuple[str, str]] | None) -> dict:
    fields = ", ".join(f"{k} ({v['type'].lower()}{': one of ' + '/'.join(v['enum']) if v.get('enum') else ''})" for k, v in SCHEMA["properties"].items())
    ask = {
            "model": model, "temperature": 0.7, "reasoning_effort": "low", "max_completion_tokens": 1500,
            "messages": [{"role": "system", "content": f"{system}\n\nAnswer with ONE JSON object. Fields: {fields}. Leave out fields you don't need. "
                                                       "remember = list of {category, fact, date}. draft = {to, text}. reminder = {text, when, in_minutes, repeat}."},
                         *({"role": "user" if role == "user" else "assistant", "content": t} for role, t in (history or [])[-6:] if t.strip()),
                         {"role": "user", "content": user_msg}],
    }
    # Groq kabhi-kabhi model ka JSON khud thukra deta hai (400 json_validate_failed) → ek baar bina sakhti ke, JSON khud nikaalo
    for strict in (True, False):
        r = httpx.post("https://api.groq.com/openai/v1/chat/completions", timeout=CALL_TIMEOUT,
                       headers={"Authorization": f"Bearer {os.getenv('GROQ_API_KEY', '')}"},
                       json={**ask, "response_format": {"type": "json_object"}} if strict else ask)
        if r.status_code != 400:
            break
        print(f"[brain] groq 400: {r.text[:120]}")
    r.raise_for_status()
    text = r.json()["choices"][0]["message"]["content"]
    out = json.loads(text[text.find("{"):text.rfind("}") + 1])
    if not isinstance(out.get("reply"), str):
        raise ValueError("no reply")
    blank = {"language": "", "mood": "neutral", "song_query": "", "play_music": False, "music_permission": "none",
             "play_favourites": False, "crisis": False}
    return {**blank, **{k: v for k, v in out.items() if k in SCHEMA["properties"] and v is not None}}


def _call(model: str, user_msg: str, past: str, checkins: str, typed: bool = False,
          history: list[tuple[str, str]] | None = None) -> dict:
    # Har message par taazi yaadein
    system = (
        SYSTEM
        + (TYPED_MODE if typed else "")
        + f"\nNOW: {now_text()} (use this to turn 'kal', 'parso' etc. into real dates)"
        + "\nWHAT YOU KNOW ABOUT THE USER:\n" + memory_context() + "\n\n" + reminders.context() + past + checkins + lang.note()
    )
    if model.startswith("groq:"):
        return _call_groq(model[5:], system, user_msg, history)
    r = httpx.post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        headers={"x-goog-api-key": GEMINI_API_KEY},
        json={
            "system_instruction": {"parts": [{"text": system}]},
            # 💬 Chalti baatcheet + naya message → "isme kitna time lagega?" jaisi baat samajh aaye
            "contents": [{"role": "user" if role == "user" else "model", "parts": [{"text": t}]}
                         for role, t in history or [] if t.strip()]
            + [{"role": "user", "parts": [{"text": user_msg}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "responseSchema": SCHEMA,
                "temperature": 0.8,
            },
        },
        timeout=CALL_TIMEOUT,
    )
    r.raise_for_status()
    return json.loads(r.json()["candidates"][0]["content"]["parts"][0]["text"])


def _apply_memory(out: dict) -> None:
    """Gemini ne jo yaad rakhne/bhoolne ko kaha, wo database mein karo."""
    for fid in out.pop("forget_ids", None) or []:
        res = forget_fact(int(fid))
        print(f"[memory] - #{fid} → {res}")
    for item in out.pop("remember", None) or []:
        res = add_fact(item.get("category", "other"), item.get("fact", ""), item.get("date"))
        print(f"[memory] + {item.get('fact')} → {res}")


def _apply_contacts(out: dict) -> None:
    """call_contact → browser ko card dikhane ke liye contact (number ke saath); talked_to → reminder reset."""
    name = (out.pop("call_contact", None) or "").strip()
    if name:
        c = find_contact(name)
        if c:
            out["call"] = public_contact(c)
            out["play_music"] = False  # call ke waqt gaana nahi
        else:  # number hi nahi hai → jhooth-mooth "call laga rahi hoon" na bole
            out["reply"] = (f"I don't have {name}'s number. Add it in the Family tab, "
                            "then just ask and I'll call.")
    rid = int(out.pop("read_voice_note", 0) or 0)
    if rid:
        n = usable_note(rid)
        text = read_aloud_text(n) if n else None
        if text:
            mark_played(n["id"])
            out["reply"] = text  # 📖 asli shabd, Gemini ke apne nahi
            out["play_music"] = False  # padhte waqt gaana nahi
        else:
            out["reply"] = "I don't have the written words for this message. Shall I play the recording?"
    nid = int(out.pop("play_voice_note", 0) or 0)
    if nid:
        n = usable_note(nid)
        if n:
            mark_played(n["id"])
            out["voice_note"] = public_note(n)
    if out.pop("open_home_mode", False):
        out["open_home"] = True
    talked = (out.pop("talked_to", None) or "").strip()
    if talked:
        c = find_contact(talked)
        if c:
            mark_contacted(c["id"])


def _ask_before_music(out: dict, fast: bool) -> None:
    """🎵 Permission nahi → kuch na baje. Emoji / doodle / gesture (fast) khud gaana maangne ka tareeka hain."""
    ok = fast or consent.allowed(out.pop("music_permission", None))
    wanted = out.get("play_music") or out.get("play_favourites") or out.get("open_party") or out.get("journey_goal")
    if ok or not wanted or out.get("crisis"):
        return
    print("[brain] ✋ gaana roka: user ne maanga nahi")
    out["play_music"] = out["play_favourites"] = out["open_party"] = False
    out["journey_goal"] = ""
    if "?" not in out.get("reply", "")[-60:]:  # Aura ne khud nahi poochha → hum poochh lein
        out["reply"] = f"{out.get('reply', '').strip()} {consent.offer(out.get('language'))}".strip()


def _apply_screen(out: dict) -> None:
    s = (out.pop("open_screen", None) or "").strip().lower()
    q = (out.pop("screen_query", None) or "").strip()[:120]
    if s in consent.SCREENS:
        out["screen"] = {"screen": s, "query": q}
        out["play_music"] = out["play_favourites"] = False


def _apply_action(out: dict) -> None:
    act = consent.action(out.pop("app_action", None), out.pop("app_value", None))
    if act:
        out["action"] = act
        out["play_music"] = out["play_favourites"] = False
    if out.pop("on_this_day", False) and not out.get("crisis"):
        out["play_music"] = out["play_favourites"] = False
        if not quota.take("home"):
            out["reply"] = quota.message("home")
            return
        import home
        out["reply"] = home.make_knowledge()["text"]


def _apply_draft(out: dict) -> None:
    """✍️ WhatsApp ka message taiyaar: number hamare paas, bhejna user ke haath mein."""
    d = out.pop("draft", None)
    d = d if isinstance(d, dict) else {}
    to, text = str(d.get("to") or "").strip(), str(d.get("text") or "").strip()[:1000]
    if not (to and text):
        if to or re.search(r"\bdraft\b", out.get("reply", ""), re.I):  # "ready hai" bola par likha kuch nahi
            out["reply"] = "Tell me exactly what to write and to whom, and I'll get it ready."
        return
    c = find_contact(to)
    out["draft"] = {"name": c["name"] if c else to, "phone": c["phone"] if c else None, "text": text}
    out["play_music"] = out["play_favourites"] = False


# Model kabhi "har roz" ko repeat=none kar deta hai (24 Dec 2026 dekha) → shabd khud dekho
EVERY_DAY = re.compile(r"\b(har ?roz|rozana|roz|har din|every ?day|daily)\b|हर ?रोज|रोज़|रोज|हर दिन|రోజూ|ప్రతి రోజు|ദിവസവും|தினமும்", re.I)


def _apply_reminder(out: dict, said: str = "") -> None:
    d = out.pop("reminder", None)
    rid = int(out.pop("cancel_reminder", 0) or 0)
    if out.get("crisis"):
        return
    if rid and reminders.delete(rid):
        out["reminders_changed"] = True
    if not isinstance(d, dict) or not str(d.get("text") or "").strip():
        return
    out["play_music"] = out["play_favourites"] = False
    repeat = d.get("repeat")
    if repeat in (None, "", "none") and EVERY_DAY.search(said):
        repeat = "daily"
    r = reminders.add_spoken(d["text"], d.get("when"), repeat, d.get("in_minutes"))
    if r.get("ok"):
        out["reminders_changed"] = True
        out["reply"] = f"{out.get('reply', '').strip()}\n⏰ {r['text']}: {r['when']}".strip()
    else:
        out["reply"] = "When should I remind you?" if "No clear time" in r["error"] else r["error"]


def _apply_web(out: dict, typed: bool) -> None:
    q = (out.pop("web_query", None) or "").strip()
    if not q or out.get("crisis"):
        return
    out["play_music"] = out["play_favourites"] = False
    out["news_topic"] = ""
    out["web"] = True
    if not quota.take("web"):
        out["reply"] = quota.message("web")
        return
    found = websearch.ask(q, out.get("language") or "", short=not typed)
    if not found:
        out["reply"] = "I tried to look that up, but web search isn't working right now. Ask me again in a bit?"
        return
    out["reply"] = found["answer"]
    out["sources"] = found["sources"]


def _remember_chat(text: str, reply: str) -> None:
    """Chat box ki baatein jodo (database mein); pichli baatcheet poori ho gayi ho toh background mein summary."""
    upto = chat_add(text, reply)
    if upto is not None:
        # Thread ko request ka user apne aap nahi pata → seedha do
        threading.Thread(target=flush_chat, args=(uid(), upto), daemon=True).start()


def think(text: str, face_mood: str | None = None, fast: bool = False, typed: bool = False) -> dict:
    # Camera sirf 3 mood batata hai (happy / neutral / sad); "sad" = kuch bhaari, kaunsa yeh baat se pata chalega
    hint = "low (could be sad, worried or upset; you can't tell which)" if face_mood == "sad" else face_mood or "unknown"
    user_msg = f"User said: {text}\nCamera face mood (hint): {hint}"
    history = chat_history(4 if fast else 12)
    if fast:
        user_msg += "\n(This came from a music toy: emoji, colour, doodle, photo or gesture. Using it counts as user_asked.)"
    # ⚡ fast: purani baatcheet ka search (embedding call) skip, sirf haal ki 3
    past = ("\n\nRECENT CONVERSATIONS (old → new):\n" + ("\n".join(recent_sessions(3)) or "(none yet)")) if fast else _past_context(text)
    due = due_checkins()
    quiet = quiet_hours()  # 🔕 raat 11–6: call / naye note ki baat subah briefing mein
    calls = [] if quiet else due_calls()
    people = contacts_context()
    notes = voicenotes_context()
    checkins = ("\n\n" + people) if people else ""
    if not fast:  # 📩 message ki baat ho rahi ho tabhi (abhi ya pichli do lines mein)
        inbox = context_for(" ".join([text, *(t for _, t in history[-2:])]))
        checkins += "\n\n" + inbox if inbox else ""
    if not fast and len(list_facts()) > MAX_IN_PROMPT and (more := find_facts(text, 6)):  # 80 se zyada yaadein: is baat se judi purani bhi
        checkins += "\n\nOLDER SAVED FACTS THAT MAY MATTER HERE:\n" + "\n".join(more)
    if notes:
        checkins += "\n\n" + notes
    fresh = [] if quiet else new_notes()
    if fresh:
        checkins += "\n\n" + new_notes_note(fresh) + " Mention it at the end of your reply."
    if due:
        checkins += "\n\n" + checkin_note(due) + " Add the question at the end of your reply if it fits."
    if calls:
        checkins += "\n\n" + call_note(calls) + " Add it at the end of your reply only if it fits naturally."
    t0 = time.perf_counter()
    try:
        out, model = hedged(lambda m: _call(m, user_msg, past, checkins, typed, history), FAST_MODELS if fast else MODELS,
                            hedge_after=FAST_HEDGE_SEC if fast else HEDGE_SEC, deadline=CALL_TIMEOUT + 5)
    except Exception as e:
        out, model = None, None
        last_err = e
    if out is not None:
        out["model"] = model
        print(f"[brain] 🧠 {model} {time.perf_counter() - t0:.1f}s")
        if due:
            mark_checked_in([c["id"] for c in due])
        if calls:
            mark_reminded([c["id"] for c in calls])
        if fresh:
            mark_announced([n["id"] for n in fresh])
        _apply_memory(out)
        _ask_before_music(out, fast)
        _apply_contacts(out)
        _apply_screen(out)
        _apply_action(out)
        _apply_draft(out)
        _apply_reminder(out, text)
        _apply_web(out, typed)
        _remember_chat(text, out.get("reply", ""))
        if out.get("crisis"):
            out["helpline"] = HELPLINE
        return out
    # Sab fail: DJ chup nahi rahega — par mushkil waqt ki baat ho toh gaana nahi, helpline (Hard Rule 5)
    print(f"[brain] Gemini fail: {last_err}")
    if looks_like_crisis(text):
        return {"reply": CRISIS_REPLY, "language": "english", "mood": "sad", "song_query": "", "play_music": False,
                "play_favourites": False, "crisis": True, "helpline": HELPLINE, "model": "fallback"}
    if typed and not MUSIC_WORDS.search(text):
        reply = "I couldn't get an answer just now because the AI service is busy. Please send it again in a moment."
        _remember_chat(text, reply)  # agla message ("aur batao") phir bhi samajh aaye
        return {"reply": reply, "language": "english", "mood": face_mood or "neutral", "song_query": "",
                "play_music": False, "play_favourites": False, "crisis": False, "model": "fallback"}
    return {
        "reply": "The network is a bit slow, but I'm here. Let's play a song meanwhile.",
        "language": "hinglish",
        "mood": face_mood or "neutral",
        "song_query": "lofi hindi chill songs",
        "play_music": True,
        "play_favourites": False,
        "crisis": False,
        "model": "fallback",
    }
