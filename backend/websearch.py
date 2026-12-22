"""🔎 Internet se taaza, sachcha jawab: Groq ka gpt-oss + browser_search (free key).

Gemini ka Google Search free key par band hai (429, 23 Dec 2026 naapa). Groq ~2.5 sec, har model par ~100 search/din
poori app ke liye. Isliye: 15 min cache, har user ki roz ki limit ("web"), aur fail ho toh Google News ki headlines.
Sirf sawaal bahar jaata hai, user ka naam / yaadein nahi.
"""
import os
import re
import time

import httpx

import clock

MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]
URL = "https://api.groq.com/openai/v1/chat/completions"
TTL = 15 * 60
_cache: dict[str, tuple[float, dict]] = {}

PROMPT = """You look things up on the web for Aura, a warm friend talking to her user. Today is {today} (India).
Search, then answer the question from what you found.
- Reply in this language and script: {lang}. (hinglish = Hindi in Roman letters.) Friendly and natural, not a news anchor.
- Only facts from the search results; give dates and numbers when they matter. If results disagree or are unclear, say so.
  If you did not find it, say that plainly. Never guess.
- For "which one should I..." questions: give 2-3 real options with a reason each, then your own pick.
- {length} No links, no citation marks, no headings, no tables."""
SHORT = "At most 4 short sentences, because it is read aloud."
LONG = "Usually 60-150 words; short paragraphs, \"- \" bullets and **bold** are fine."


def clean(text: str) -> str:
    return re.sub(r"[ \t]*【[^】]*】", "", text or "").strip()


def sources(tools: list, text: str = "", k: int = 3) -> list[str]:
    """Search result ki list se site ke naam: '【0†Title†www.thehindu.com】' → thehindu.com"""
    out: list[str] = []
    for t in tools or []:
        body = re.sub(r"\s*\nL\d+:\s*", " ", str(t.get("output") or ""))
        for site in re.findall(r"†([a-z0-9-]+(?:\.[a-z0-9-]+)+)】", body, re.I):
            site = site.lower().removeprefix("www.")
            if site not in out:
                out.append(site)
    return out[:k]


def _groq(model: str, question: str, lang: str, short: bool) -> dict:
    r = httpx.post(URL, timeout=25, headers={"Authorization": f"Bearer {os.getenv('GROQ_API_KEY', '')}"}, json={
        "model": model,
        "messages": [
            {"role": "system", "content": PROMPT.format(today=clock.now().strftime("%A, %d %B %Y"), lang=lang or "same as the question",
                                                        length=SHORT if short else LONG)},
            {"role": "user", "content": question}],
        "tools": [{"type": "browser_search"}], "tool_choice": "required",
        "reasoning_effort": "low", "max_completion_tokens": 2000,
    })
    r.raise_for_status()
    msg = r.json()["choices"][0]["message"]
    answer = clean(msg.get("content"))
    if not answer:
        raise ValueError("empty answer")
    return {"answer": answer, "sources": sources(msg.get("executed_tools"))}


def ask(question: str, lang: str = "", short: bool = True) -> dict | None:
    """{"answer", "sources"} ya None (tab bulane wala news / saaf 'nahi mila' bole)."""
    q = " ".join((question or "").split())[:300]
    if len(q) < 3 or not os.getenv("GROQ_API_KEY"):
        return None
    key = f"{q.lower()}|{lang.lower()}|{short}"
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < TTL:
        return hit[1]
    for m in MODELS:
        t0 = time.time()
        try:
            out = _groq(m, q, lang, short)
        except Exception as e:
            print(f"[web] {m} fail: {type(e).__name__}: {str(e)[:120]}")
            continue
        print(f"[web] 🔎 {m} {time.time() - t0:.1f}s")
        if len(_cache) > 200:
            _cache.pop(min(_cache, key=lambda k: _cache[k][0]))
        _cache[key] = (time.time(), out)
        return out
    return None
