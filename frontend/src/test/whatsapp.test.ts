import { describe, expect, it } from "vitest";
import { toSamples } from "../lib/streamVoice";
import { waLink } from "../lib/whatsapp";
import { spokenPage, tabOf } from "../lib/pages";

describe("whatsapp + voice stream", () => {
  it("link mein number saaf aur text surakshit", () => {
    expect(waLink("+91 98765-43210", "Kal milte hain & baat?")).toBe("https://wa.me/919876543210?text=Kal%20milte%20hain%20%26%20baat%3F");
    expect(waLink(null, "hi")).toBe("https://wa.me/?text=hi");
  });
  it("aadhe sample par kata tukda: aawaz nahi bigadti", () => {
    const pcm = new Uint8Array(new Int16Array([100, -200, 32767]).buffer);
    const a = toSamples(pcm.slice(0, 3), new Uint8Array(0));
    const b = toSamples(pcm.slice(3), a.carry);
    expect([...a.samples, ...b.samples].map((x) => Math.round(x * 32768))).toEqual([100, -200, 32767]);
    expect(b.carry.length).toBe(0);
  });
  it("'messages kholo'", () => expect([spokenPage("messages"), tabOf("messages")]).toEqual(["messages", "more"]));
});
