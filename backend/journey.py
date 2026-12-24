"""🌈 Mood safar (mood journey): gaane ek jhatke mein nahi, dheere-dheere mood badalte hain.

Jaise udaas dost ko seedha party song nahi sunate: pehle dard samjho, phir sukoon, phir ummeed, phir muskaan.
Har padaav ki YouTube search query FIX hai → music.py ka cache sab users mein kaam aata hai (quota bachta hai).
Yeh ek "music therapy jaisa" idea hai (iso principle), ilaaj nahi: Aura therapist nahi hai.
"""
from __future__ import annotations

from lang import in_lang
from fastapi import APIRouter, HTTPException

router = APIRouter()

# key: (label, emoji, mood for song search/log, YouTube query, Aura ki ek line jab padaav shuru ho)
STAGES: dict[str, dict] = {
    "dard": {"label": "Feel it", "emoji": "💧", "mood": "sad", "query": "soft sad hindi songs arijit singh",
             "say": "First, songs that match how you feel. No rush."},
    "gussa": {"label": "Let it out", "emoji": "🔥", "mood": "angry", "query": "intense hindi rock songs",
              "say": "Let's let some steam out. Loud."},
    "bechaini": {"label": "Unwind", "emoji": "🌫️", "mood": "fear", "query": "slow soothing hindi songs",
                 "say": "Slow your breath. I'm with you, we'll go easy."},
    "thakaan": {"label": "Rest", "emoji": "🌙", "mood": "neutral", "query": "mellow hindi acoustic songs",
                "say": "Tired, right? Let's start soft."},
    "sukoon": {"label": "Calm", "emoji": "🍃", "mood": "neutral", "query": "calm peaceful hindi songs",
               "say": "Now, a little calm."},
    "ummeed": {"label": "Hope", "emoji": "🌅", "mood": "neutral", "query": "hopeful inspiring hindi songs",
               "say": "Now some hope. It'll be okay."},
    "muskaan": {"label": "Smile", "emoji": "🙂", "mood": "happy", "query": "feel good hindi songs",
                "say": "Okay, now a song to smile to."},
    "khushi": {"label": "Joy", "emoji": "🎉", "mood": "happy", "query": "happy upbeat bollywood songs",
               "say": "And now, pure joy!"},
    "focus": {"label": "Focus", "emoji": "🎯", "mood": "neutral", "query": "hindi lofi study music",
              "say": "Now, focus. Some soft lofi."},
    "josh": {"label": "Energy", "emoji": "⚡", "mood": "happy", "query": "motivational workout bollywood songs",
             "say": "Energy time! Let's go!"},
    "neend": {"label": "Sleep", "emoji": "😴", "mood": "neutral", "query": "soft sleep music hindi lullaby",
              "say": "Eyes closed, slow breaths. Good night."},
}

FROM = {  # shuruaat: jahan user abhi hai
    "sad": ["dard"], "angry": ["gussa"], "fear": ["bechaini"], "tired": ["thakaan"], "neutral": [],
    "happy": ["muskaan"], "disgust": ["gussa"], "contempt": ["gussa"], "surprise": [],
}
TO = {  # manzil
    "happy": ["sukoon", "ummeed", "muskaan", "khushi"],
    "calm": ["sukoon", "neend"],
    "focus": ["sukoon", "focus"],
    "energy": ["ummeed", "josh"],
}
TO_LABEL = {"happy": "😊 Happy", "calm": "😴 Calm / sleep", "focus": "🎯 Focus", "energy": "⚡ Energy"}
FROM_LABEL = {"sad": "😢 Sad", "angry": "😠 Angry", "fear": "😟 Anxious", "tired": "🥱 Tired", "neutral": "😐 Okay",
              "happy": "🙂 Happy"}
ALIASES = {
    "udaas": "sad", "dukhi": "sad", "low": "sad", "gussa": "angry", "naraz": "angry", "anxious": "fear", "bechain": "fear",
    "tension": "fear", "stressed": "fear", "stress": "fear", "thaka": "tired", "sleepy": "tired", "bored": "neutral",
    "khush": "happy", "khushi": "happy", "shaant": "calm", "sukoon": "calm", "sleep": "calm", "neend": "calm",
    "padhai": "focus", "study": "focus", "kaam": "focus", "josh": "energy", "gym": "energy", "workout": "energy",
    "motivation": "energy",
}


def _norm(word: str | None, table: dict, default: str) -> str:
    w = (word or "").strip().lower()
    w = ALIASES.get(w, w)
    return w if w in table else default


def plan(start: str | None, goal: str | None, per_stage: int = 1) -> dict:
    """'sad' → 'happy' = Dard → Sukoon → Ummeed → Muskaan → Khushi. 'neutral' → 'calm' = Sukoon → Neend."""
    s = _norm(start, FROM, "neutral")
    g = _norm(goal, TO, "happy")
    goal_steps = TO[g]
    if s == "happy" and g in ("happy", "energy"):  # pehle se khush → neeche (sukoon) mat le jao
        goal_steps = [k for k in goal_steps if k not in ("sukoon", "ummeed")]
    keys: list[str] = []
    for k in FROM[s] + goal_steps:
        if k not in keys:
            keys.append(k)
    per = max(1, min(3, int(per_stage)))
    steps = [{"key": k, **STAGES[k], "query": in_lang(STAGES[k]["query"])} for k in keys]
    return {
        "from": s, "to": g, "per_stage": per,
        "title": f"{FROM_LABEL.get(s, s)} → {TO_LABEL[g]}",
        "intro": f"Let's take a little journey, from {steps[0]['label']} to {steps[-1]['label']}: "
                 f"{len(steps)} stops, {per} song each. Stop anytime.",
        "steps": steps,
    }


@router.get("/api/journey")
def api_journey(start: str = "neutral", goal: str = "happy", per_stage: int = 1):
    if per_stage < 1 or per_stage > 3:
        raise HTTPException(400, "per_stage 1-3")
    return plan(start, goal, per_stage)


@router.get("/api/journey/options")
def api_options():
    return {"from": FROM_LABEL, "to": TO_LABEL}
