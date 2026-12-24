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
SCREENS = ["home", "search", "aura", "library", "mood", "artist", "news", "family", "messages", "memories", "camera", "games", "journey", "reminders", "more"]
SCREENS_HELP = (
    "home; search (find a song, artist or album: put the words in query); aura (talk / chat); library (liked and "
    "recently played songs, their artists); mood (ready playlists for one mood, query = happy, chill, love, comfort, calm, party, focus, workout, sleep, travel, devotional or throwback); artist (one singer's page, query = the name); news; family (contacts, voice notes); messages (the list of WhatsApp messages they RECEIVED; writing or sending one is a draft, not this); memories (what you remember, mood graph); camera "
    "(optional mood camera); games (emoji, doodle, air-writing, photo, gestures); journey (mood journey); reminders (the list); more (everything else, themes)"
)


# 🎛️ "Hey Aura, yeh gaana pasand hai" / "neon rang kar do": app ke button bol ke (kaam frontend/src/App.tsx runAction karta hai)
ACTIONS = ["like_song", "previous_song", "open_player", "sing_to_search", "dj_on", "dj_off", "video_on", "video_off", "gestures_on",
           "gestures_off", "shake_on", "shake_off", "theme", "voice", "language", "pick_artist", "drop_artist", "morning_briefing", "night_briefing", "close_screen", "turn_off", "dnd_on", "dnd_off"]
THEMES = {"velvet": "night", "lavender": "lavender", "sunset": "sunset", "ocean": "ocean", "neon": "neon"}
VOICE_NAMES = {"gentle": "Vindemiatrix", "deep": "Charon", "friendly": "Achird", "smooth": "Algieba", "warm": "Sulafat", "soft": "Achernar", "light": "Aoede", "firm": "Kore", "lively": "Puck"}
ACTIONS_HELP = (
    "like_song (save the current song to favourites); previous_song; open_player (big player with video); sing_to_search (the user "
    "wants to sing or hum a part so you find the song: \"main gaata hoon, gaana dhoondo\"); dj_on / dj_off (say each song's name before it plays, or stop saying names; "
    "video_on / video_off (small video); gestures_on / gestures_off (hand signs); shake_on / shake_off (shake phone = next "
    "song); theme (value: velvet, lavender, sunset, ocean, neon); voice (YOUR voice, value: warm, soft, light, firm, gentle, or a man's voice: lively, deep, friendly, smooth; "
    "from your next wake-up); language (the user wants you to ALWAYS talk in a language from now on, value: its English name, e.g. telugu, malayalam, or auto); pick_artist / drop_artist (add a singer to their favourite artists, or remove; value: the name); morning_briefing / night_briefing; close_screen (close Home Mode / party / player); turn_off "
    "(switch Aura off completely); dnd_on (do not disturb: \"class mein hoon\", \"meeting hai\", \"disturb mat karna\". You stop listening "
    "and stay silent; value: minutes, e.g. 60; 0 if they gave no time, that means until they turn it off); dnd_off"
)


def action(name, value) -> dict | None:
    """Sahi button + sahi value ho tabhi. Voice yahin save hoti hai, baaki app karti hai."""
    name, value = str(name or "").strip().lower(), str(value or "").strip().lower()
    if name not in ACTIONS:
        return None
    if name in ("dnd_on", "dnd_off"):
        import clock
        n = int(value) if value.isdigit() else 0
        return {"action": name, "until": clock.set_dnd(0 if name == "dnd_off" else n or -1)}
    if name == "theme":
        value = THEMES.get(value, "")
    elif name == "voice":
        value = VOICE_NAMES.get(value, "")
        if value:
            import clock
            clock.save_settings({"voice": value})
    elif name in ("pick_artist", "drop_artist"):
        import taste
        value = " ".join(value.split())[:60]
        if len(value) > 1:
            try:
                value = taste.pick_artist(value, name == "pick_artist")
            except ValueError:
                value = ""
    elif name == "language":
        import clock
        import lang
        value = lang.find(value) or ""
        if value:
            clock.save_settings({"lang": value})
    else:
        return {"action": name}
    return {"action": name, "value": value} if value else None
