"""❤️ Mushkil waqt (crisis) ke asli numbers + bina-AI backup check — ek hi jagah (chat aur Live dono)."""
import re

HELPLINE = "Tele-MANAS: 14416 (free, 24x7) · Emergency: 112"

# 🛟 Bina AI ka crisis check (jab Gemini down ho tab bhi Hard Rule 5): English / Hinglish / Hindi.
# Ye sirf backup hai — asli samajh Gemini ki hai; yahan galti se "haan" bolna "na" bolne se behtar hai.
_CRISIS = re.compile(
    r"suicid|kill\s*(my\s*self|myself)|end\s*(my|this)\s*life|want\s*to\s*die|self[\s-]*harm|cut\s*my\s*self|"
    r"don'?t\s*want\s*to\s*live|no\s*reason\s*to\s*live|"
    r"khud\s*ko\s*(maar|khatam|hurt|chot)|khudkushi|khud\s*kushi|aatm\s*hatya|atmahatya|"
    r"marna\s*chaht|mar\s*jaana\s*chaht|mar\s*jaun|mar\s*jaau|jeena\s*nahi\s*chaht|jine\s*ka\s*man\s*nahi|"
    r"mu?jhe\s*mar\s*ja+na|mai+n?\s*mar\s*ja+(na|unga|ungi|ugi|uga)|mar\s*ja+(na|ne)\s*(hai|ka\s*man)|"
    r"zinda\s*nahi\s*rehna|zindagi\s*khatam|jeene\s*ka\s*(koi\s*)?(matlab|fayda)\s*nahi|"
    r"मुझे\s*मर\s*जाना|मर\s*जाना\s*है|मर\s*जाऊं|मर\s*जाऊँ|जान\s*दे|आत्महत्या|ख़ुदकुशी|खुदकुशी|मरना\s*चाह|मर\s*जाना\s*चाह|जीना\s*नहीं\s*चाह|खुद\s*को\s*(मार|खत्म|नुकसान)",
    re.I,
)


def looks_like_crisis(text: str) -> bool:
    return bool(_CRISIS.search(text or ""))


CRISIS_REPLY = (
    "Mujhe tumhari bahut fikar hai. Abhi kisi apne se baat karo, ya Tele-MANAS 14416 par call karo — free hai, 24 ghante. "
    "Agar abhi khatra hai toh 112 dabao. Main yahin hoon."
)
