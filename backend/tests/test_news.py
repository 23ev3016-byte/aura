"""📰 Khabrein: topic samajhna, RSS padhna, dukh wali khabrein hatana, chat mein asli headlines.
Chalao:  cd backend  →  .venv\\Scripts\\python -m pytest -q
(Koi network call nahi: Google News nakli.)
"""
import asyncio

import pytest
from fastapi.testclient import TestClient

import main
import news
import users

client = TestClient(main.app)
H = {"Authorization": f"Bearer {users.make_token(1)}"}  # owner (koi limit nahi)

RSS = b"""<?xml version="1.0" encoding="UTF-8"?><rss><channel>
<item><title>India wins the series - Times of India</title><link>https://n/1</link>
<pubDate>Sun, 20 Dec 2026 10:00:00 GMT</pubDate><source url="https://toi">Times of India</source></item>
<item><title>Five killed in bus crash - NDTV</title><link>https://n/2</link></item>
<item><title>India wins the series - Hindustan Times</title><link>https://n/3</link></item>
<item><title>ISRO launches new satellite - Aaj Tak</title><link>https://n/4</link></item>
<item><title></title></item>
</channel></rss>"""


@pytest.fixture(autouse=True)
def fake_google(monkeypatch):
    news._cache.clear()
    calls = []

    class Resp:
        content = RSS

        def raise_for_status(self):
            pass

    class FakeClient:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None):
            calls.append(url)
            if "fail" in url:
                raise RuntimeError("no internet")
            return Resp()

    monkeypatch.setattr(news.httpx, "AsyncClient", FakeClient)
    yield calls
    news._cache.clear()


@pytest.mark.parametrize("said,want", [
    ("", "top"), ("aaj ki khabar", "top"), ("khel", "sports"), ("bollywood ki khabrein", "entertainment"),
    ("duniya", "world"), ("cricket ki news", "cricket"), ("Tech", "tech"),
])
def test_resolve(said, want):
    assert news.resolve(said) == want


def test_feed_urls():
    assert news.feed_url("top", "hi").endswith("?hl=hi&gl=IN&ceid=IN:hi")
    assert "/section/topic/SPORTS?" in news.feed_url("sports", "en") and "ceid=IN:en" in news.feed_url("sports", "en")
    assert "/search?q=ISRO+launch+when:2d&" in news.feed_url("ISRO launch", "hi")


def test_parse_and_dedupe(fake_google):
    items = asyncio.run(news.headlines("top", "hi", 10))
    assert [i["title"] for i in items] == ["India wins the series", "Five killed in bus crash", "ISRO launches new satellite"]
    assert items[0]["source"] == "Times of India" and items[0]["link"] == "https://n/1"
    assert items[0]["published"].startswith("2026-12-20")


def test_gentle_drops_sad_news():
    items = asyncio.run(news.headlines("top", "hi", 10, gentle=True))
    assert "Five killed in bus crash" not in [i["title"] for i in items]


def test_cache_one_fetch_per_topic(fake_google):
    asyncio.run(news.headlines("sports", "hi"))
    asyncio.run(news.headlines("khel", "hi"))
    assert len(fake_google) == 1


def test_failure_gives_empty_and_honest_text():
    items = asyncio.run(news.headlines("fail topic", "hi"))
    assert items == []
    assert "Couldn't get the news" in news.spoken(items)


def test_spoken_uses_only_real_headlines():
    items = asyncio.run(news.headlines("sports", "hi"))
    text = news.spoken(items, "sports")
    assert text.startswith("Sports: 1) India wins the series.") and "3) ISRO launches new satellite." in text


def _think(mood="neutral", lang="hinglish"):
    return lambda *a, **k: {"reply": "Breaking: aliens landed!", "play_music": True, "play_favourites": False,
                            "song_query": "x", "mood": mood, "language": lang, "crisis": False, "news_topic": "top"}


def test_chat_news_puts_real_headlines(monkeypatch):
    monkeypatch.setattr(main, "think", _think())
    out = client.post("/api/chat", json={"text": "aaj ki khabar sunao"}, headers=H).json()
    assert "aliens" not in out["reply"] and "India wins the series" in out["reply"]
    assert out["news"]["label"] == "Today's top news" and len(out["news"]["items"]) == 3
    assert out["play_music"] is False and "song" not in out


def test_chat_news_gentle_when_sad(monkeypatch):
    monkeypatch.setattr(main, "think", _think(mood="sad"))
    out = client.post("/api/chat", json={"text": "khabar sunao"}, headers=H).json()
    assert all("killed" not in i["title"] for i in out["news"]["items"])


def test_api_news():
    r = client.get("/api/news?topic=khel&lang=en&n=2", headers=H).json()
    assert r["topic"] == "sports" and r["label"] == "Sports" and len(r["items"]) == 2


@pytest.mark.parametrize("title,dark", [
    ("बांग्लादेश हिंसा में 9 लोगों की मौत", True),
    ("कोयला खदान हादसा: 42 मजदूरों के शव मिले", True),
    ("भारत ने U19 एशिया कप जीता, बेटियों ने मनाया जश्न", False),
    ("ISRO launches new satellite", False),
    ("Two dead in Delhi fire", True),
])
def test_gentle_hindi_and_english(title, dark):
    assert news.is_gentle({"title": title}) is not dark
