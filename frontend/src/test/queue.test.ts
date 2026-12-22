// 🎶 Line, 🧭 screens
import { describe, expect, it } from "vitest";
import { clock, coreTitle, restAfter } from "../lib/queue";
import { pageFromHash, spokenPage, tabOf } from "../lib/pages";

const s = (videoId: string, title: string) => ({ videoId, title, channel: "", thumbnail: "" });
describe("restAfter", () => {
  const list = [s("1", "Kesariya - Brahmastra | Arijit"), s("2", "Kesariya (Lyrics)"), s("3", "Tum Hi Ho | Aashiqui 2"), s("4", "Channa Mereya"), s("5", "Tum Hi Ho (Full Song)")];
  it("usi gaane ke doosre version nahi, list ka order chune gaane ke baad se", () => {
    expect(restAfter(list, list[0]).map((x) => x.videoId)).toEqual(["3", "4"]);
    expect(restAfter(list, list[3]).map((x) => x.videoId)).toEqual(["5", "1"]);
  });
  it("doosri bhasha ka version bhi wahi gaana", () => {
    const l = [list[0], s("9", "BRAHMASTRA (Kannada) | Kesariya Rangu | Sid Sriram"), list[2]];
    expect(restAfter(l, l[0]).map((x) => x.videoId)).toEqual(["3"]);
  });
  it("coreTitle", () => {
    expect(coreTitle("Official Video: Apna Bana Le")).toBe("apna bana le");
    expect(coreTitle("(Full Song) Raabta | Agent Vinod")).toBe("raabta");
  });
  it("clock", () => {
    expect([clock(65), clock(3725), clock(NaN), clock(undefined)]).toEqual(["1:05", "1:02:05", "0:00", "0:00"]);
  });
});
describe("pages", () => {
  it("purane link, galat link, parent tab, bola hua naam", () => {
    expect(["#fun", "#live", "", "#constructor"].map(pageFromHash)).toEqual(["fun", "live", "home", "home"]);
    expect([tabOf("news"), tabOf("yaadein"), tabOf("search")]).toEqual(["more", "library", "search"]);
    expect([spokenPage("family"), spokenPage("aura"), spokenPage("toString")]).toEqual(["log", "live", null]);
  });
});
