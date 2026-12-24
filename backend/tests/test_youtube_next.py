"""▶ YouTube ke chune agle gaane: naam, order, na chalne wale bahar, quota khatam par bhi naam. Network nahi."""
import asyncio

import httpx

import music

A, B, C, D = ("a" * 11, "b" * 11, "c" * 11, "d" * 11)


def item(i, secs="PT3M", embed=True):
    return {"id": i, "snippet": {"title": f"T {i[0]}", "channelTitle": "Ch"}, "contentDetails": {"duration": secs}, "status": {"embeddable": embed}}


def use(monkeypatch, answer):
    real = httpx.AsyncClient
    monkeypatch.setattr(music.httpx, "AsyncClient", lambda **k: real(transport=httpx.MockTransport(answer), **k))


def test_order_and_unplayable_dropped(monkeypatch):
    seen = []

    def answer(r):
        seen.append(r.url.params["id"])
        return httpx.Response(200, json={"items": [item(C), item(B, embed=False), item(A), item(D, "PT1H2M")]})
    use(monkeypatch, answer)
    out = asyncio.run(music.songs_info([A, B, C, D, A, "../bad", ""]))
    assert [s["videoId"] for s in out] == [A, C] and out[0]["duration"] == 180
    assert seen == [f"{A},{B},{C},{D}"]


def test_quota_over_uses_oembed(monkeypatch):
    def answer(r):
        if "googleapis" in r.url.host:
            return httpx.Response(403, json={})
        return httpx.Response(401) if A in str(r.url) else httpx.Response(200, json={"title": "Song", "author_name": "Singer"})
    use(monkeypatch, answer)
    out = asyncio.run(music.songs_info([A, B]))
    assert [(s["videoId"], s["title"], s["channel"]) for s in out] == [(B, "Song", "Singer")]


def test_nothing_to_ask():
    assert asyncio.run(music.songs_info(["x", "<script>"])) == []
