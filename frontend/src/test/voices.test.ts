import { describe, expect, it } from "vitest";
import { LANGS, VOICES, phoneLang, shown } from "../lib/voices";
import { readFileSync } from "node:fs";

const py = (f: string) => readFileSync(new URL(`../../../backend/${f}`, import.meta.url), "utf8");

describe("voices and languages", () => {
  it("lists exactly the voices the backend accepts", () => {
    const list = py("clock.py").match(/VOICES = \(([\s\S]*?)\)/)![1].match(/\w+(?=")/g)!;
    expect(VOICES.map((v) => v.id).sort()).toEqual([...list].sort());
  });
  it("knows only languages the backend knows", () => {
    const src = py("lang.py");
    for (const l of LANGS) if (l.id !== "auto") expect(src).toContain(`"${l.id}": (`);
  });
  it("shows a short list, plus the picked one", () => {
    expect(shown("aura", false, "Zephyr").map((v) => v.id)).toContain("Zephyr");
    expect(shown("aura", false, "").length).toBeLessThan(12);
    expect(shown("story", true, "")).toHaveLength(30);
  });
  it("offers the phone's language", () => {
    expect(phoneLang(["te-IN", "en"])).toBe("te");
    expect(phoneLang(["en-IN"])).toBeNull();
    expect(phoneLang(["fr"])).toBeNull();
  });
});
