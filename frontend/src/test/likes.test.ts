import { beforeEach, describe, expect, it, vi } from "vitest";

const put = vi.hoisted(() => vi.fn());
vi.mock("../lib/api", () => ({ API: "", apiFetch: put }));
import { isLiked, loadLikes, setLike, shuffle } from "../lib/likes";
import { pageFromHash, spokenPage, tabOf } from "../lib/pages";

const s = { videoId: "abcdefghijk", title: "Kesariya", channel: "Sony", thumbnail: "https://x/y.jpg" };
describe("liked songs", () => {
  beforeEach(() => put.mockReset());
  it("loads, likes and unlikes", async () => {
    put.mockResolvedValue({ ok: true, json: async () => ({ songs: [] }) });
    await loadLikes();
    expect(await setLike(s, true)).toBe(true);
    expect(isLiked(s.videoId)).toBe(true);
    await setLike(s, false);
    expect(isLiked(s.videoId)).toBe(false);
    expect(JSON.parse(put.mock.lastCall![1].body)).toMatchObject({ videoId: s.videoId, on: false });
  });
  it("goes back when the server did not save it", async () => {
    put.mockResolvedValue({ ok: false });
    expect(await setLike(s, true)).toBe(false);
    expect(isLiked(s.videoId)).toBe(false);
  });
  it("shuffles without losing songs", () => {
    const a = [1, 2, 3, 4, 5];
    expect(shuffle(a, () => 0).sort()).toEqual(a);
    expect(a).toEqual([1, 2, 3, 4, 5]);
  });
  it("opens the new pages by voice and by link", () => {
    expect(spokenPage("mood")).toBe("mood");
    expect(tabOf("artist")).toBe("library");
    expect(pageFromHash("#mood")).toBe("mood");
  });
});
