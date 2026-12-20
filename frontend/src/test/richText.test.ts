import { describe, expect, it } from "vitest";
import { inline, parseBlocks } from "../lib/richText";

describe("chat reply formatting", () => {
  it("splits paragraphs, bullet and numbered lists", () => {
    const b = parseBlocks("Canberra is the capital.\nIt was a compromise.\n\n- Sydney\n- Melbourne\n1. First\n2. Second");
    expect(b).toEqual([
      { kind: "p", text: "Canberra is the capital. It was a compromise." },
      { kind: "ul", items: ["Sydney", "Melbourne"] },
      { kind: "ol", items: ["First", "Second"] },
    ]);
  });

  it("makes **bold** without any HTML", () => {
    const out = inline("This is **key** <script>x</script>");
    expect(out[0]).toBe("This is ");
    expect(typeof out[1]).toBe("object");
    expect(out[2]).toBe(" <script>x</script>"); // stays plain text, React escapes it
  });

  it("plain one-line reply stays one paragraph", () => {
    expect(parseBlocks("Playing Kesariya!")).toEqual([{ kind: "p", text: "Playing Kesariya!" }]);
  });
});
