// ▶ Agla gaana YouTube ka
import { afterEach, describe, expect, it, vi } from "vitest";
import { mixIds, youtubeNext } from "../lib/youtubeNext";

const song = (videoId: string, title: string) => ({ videoId, title, channel: "", thumbnail: "" });
function player(ids: string[] | null, list?: string) {
  let cued = "";
  return { cuePlaylist: (o: { list: string }) => { cued = o.list; }, getPlaylist: () => ids, getVideoData: () => ({ list: list ?? cued }) };
}
afterEach(() => vi.unstubAllGlobals());

describe("YouTube Mix", () => {
  it("pehla (abhi wala) chhod ke YouTube ka order", async () => {
    expect(await mixIds(player(["otherUpload", "b", "a", "c"]), "a", () => true)).toEqual(["b", "c"]);
  });
  it("purani list, mix nahi mila, ya user ne kuch aur chuna → khaali", async () => {
    expect(await mixIds(player(["x", "y"], "RDold"), "a", () => true, 200)).toEqual([]);
    expect(await mixIds(player(null), "a", () => true, 200)).toEqual([]);
    expect(await mixIds(player(["x", "y"]), "a", () => false)).toEqual([]);
  });
  it("baj chuke gaane aur usi gaane ka doosra version nahi", async () => {
    const f = vi.fn(async (url: string) => {
      void url;
      return new Response(JSON.stringify({ songs: [song("b", "Kesariya (Lofi)"), song("c", "Tum Hi Ho | Arijit")] }));
    });
    vi.stubGlobal("fetch", f);
    const out = await youtubeNext(player(["a", "b", "old", "c"]), song("a", "Kesariya | Brahmastra"), new Set(["a", "old"]), () => true);
    expect(out.map((s) => s.videoId)).toEqual(["c"]);
    expect(f.mock.calls[0][0]).toContain("ids=b,c");
  });
});
