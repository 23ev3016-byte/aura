import { describe, expect, it, vi } from "vitest";
import { pickByFit } from "../lib/queue";

describe("pasand se chunna", () => {
  const list = [{ id: "a", fit: 1 }, { id: "b", fit: 3 }];
  it("zyada fit wala zyada baar", () => {
    expect(pickByFit(list, 0.1).id).toBe("a");
    expect(pickByFit(list, 0.3).id).toBe("b");
    expect(pickByFit(list, 0.9999).id).toBe("b");
  });
  it("fit na ho toh sab barabar", () => expect(pickByFit([{ id: 1 }, { id: 2 }] as { id: number; fit?: number }[], 0.6).id).toBe(2));
});

describe("Aura kab khud bole", () => {
  it("gaanon ke beech default chup, badla toh yaad", async () => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v) });
    const { talks, setTalk } = await import("../lib/talk");
    expect([talks("dj"), talks("home")]).toEqual([false, true]);
    setTalk("dj", true);
    expect(talks("dj")).toBe(true);
    vi.unstubAllGlobals();
  });
});
