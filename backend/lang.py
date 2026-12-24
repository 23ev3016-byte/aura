"""🌍 User ki bhasha: Aura kis bhasha mein bole, aur "gaana laga do" par kis bhasha ke gaane.

"auto" = jaisa pehle tha: user jis bhasha mein bole usi mein jawab, gaane Hindi / Bollywood.
"""
import re

import clock

# code → (naam prompt ke liye, YouTube search ka shabd)
LANGS: dict[str, tuple[str, str]] = {
    "en": ("English", "english"),
    "hi": ("Hindi", "hindi"),
    "hinglish": ("Hinglish (Hindi mixed with English, written in Roman letters)", "hindi"),
    "te": ("Telugu", "telugu"), "ml": ("Malayalam", "malayalam"), "ta": ("Tamil", "tamil"),
    "kn": ("Kannada", "kannada"), "bn": ("Bengali", "bengali"), "mr": ("Marathi", "marathi"),
    "gu": ("Gujarati", "gujarati"), "pa": ("Punjabi", "punjabi"), "or": ("Odia", "odia"),
    "as": ("Assamese", "assamese"), "bho": ("Bhojpuri", "bhojpuri"), "ur": ("Urdu", "urdu"),
}
SCRIPTY = {k for k in LANGS if k not in ("en", "hinglish")}


def code() -> str:
    try:
        c = clock.get_settings()["lang"]
    except RuntimeError:  # koi user nahi (sirf tests / scripts)
        return "auto"
    return c if c in LANGS else "auto"


def find(value: str) -> str | None:
    """'Telugu' / 'te' / 'auto' → code (bol ke badalne ke liye)."""
    v = (value or "").strip().lower()
    if v in LANGS or v == "auto":
        return v
    return next((k for k, (name, _) in LANGS.items() if name.lower().split()[0] == v), None)


def song_word() -> str:
    c = code()
    return "hindi" if c == "auto" else LANGS[c][1]


def in_lang(query: str) -> str:
    """Aura ki apni taiyaar search ('happy bollywood songs') → user ki bhasha ('happy telugu songs')."""
    word = song_word()
    if word == "hindi":
        return query
    q = re.sub(r"\b(hindi|bollywood)\b", word, query, flags=re.I)
    return re.sub(r"\s*\barijit singh\b", "", q, flags=re.I).strip()


def writing() -> str:
    """Kahani / briefing kis bhasha mein likhi jaaye."""
    c = code()
    if c in ("auto", "en"):
        return "warm, simple English"
    if c == "hinglish":
        return "warm, everyday Hinglish: spoken Hindi in Roman letters with common English words"
    return f"warm, simple, everyday spoken {LANGS[c][0]}, in its own native script, the way friends really talk (not bookish or word-for-word translated)"


def note() -> str:
    """Live / chat prompt ke aakhir mein."""
    c = code()
    if c == "auto":
        return ""
    name = LANGS[c][0]
    return (f"\n\nLANGUAGE: the user chose {name}. Greet, talk and reply in {name}, natural and everyday like a native speaker and friend"
            + (", in its own script" if c in SCRIPTY else "")
            + ". If their current message is clearly in another language, answer in that one. "
              f"When they ask for music without naming a language, search {song_word()} songs, not Hindi or Bollywood ones"
            + (" (Hindi is right for them)." if song_word() == "hindi" else "."))
