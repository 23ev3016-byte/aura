"""🎵 Gaana sirf permission se. Aura ka mann kare toh pehle poochhe, khud se na bajaaye.

Gemini ko har music wale kaam ke saath batana padta hai ki permission kahan se aayi. "my_idea" = uska apna khayal,
tab yahan (code mein) gaana ruk jaata hai, chahe prompt ne kuch bhi socha ho.
"""
ASKED = ("user_asked", "user_said_yes")
VALUES = [*ASKED, "my_idea"]
RULE = (
    "user_asked = the user clearly asked for music / this now. user_said_yes = you offered it in your previous "
    "message and the user agreed. my_idea = the user only shared a mood, feeling or plan (\"aaj party wala mood hai\", "
    "\"I'm sad\", \"gym ja raha hoon\") and did not ask."
)
ASK_FIRST = ("NOT started: the user did not ask for it. Don't say it is playing. Keep talking about what they said; "
             "if it fits, offer it once in a short question and wait for a clear yes.")


def allowed(value) -> bool:
    return value in ASKED


def offer(language: str | None) -> str:
    return "Gaana laga doon?" if (language or "").lower().startswith("hi") else "Want me to play something?"


# 🗣️ "Aura, library kholo" → kaunsi screen (naam frontend/src/lib/pages.ts se milte hain)
SCREENS = ["home", "search", "aura", "library", "news", "family", "messages", "memories", "camera", "games", "journey", "more"]
SCREENS_HELP = (
    "home; search (find a song, artist or album: put the words in query); aura (talk / chat); library (liked and "
    "recently played songs); news; family (contacts, voice notes); messages (the list of WhatsApp messages they RECEIVED; writing or sending one is a draft, not this); memories (what you remember, mood graph); camera "
    "(optional mood camera); games (emoji, doodle, air-writing, photo, gestures); journey (mood journey); more (everything else, themes)"
)
