// 🧪 Step 8: pehle Aura ka apna model; woh load na ho toh FER+ backup — mood camera kabhi band na ho
import { beforeEach, describe, expect, it, vi } from "vitest";

const tried: string[] = [];
let failing = new Set<string>();

vi.mock("onnxruntime-web", () => ({
  env: { wasm: {}, versions: { web: "test" } },
  InferenceSession: {
    create: vi.fn(async (url: string) => {
      tried.push(url);
      if (failing.has(url)) throw new Error("load failed");
      return { url, inputNames: ["x"], outputNames: ["y"] };
    }),
  },
  Tensor: class {},
}));

beforeEach(() => {
  tried.length = 0;
  failing = new Set();
  vi.resetModules();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  // emotionModel.ts ek canvas banata hai (node mein DOM nahi)
  vi.stubGlobal("document", {
    createElement: () => ({ getContext: () => ({}) }),
  });
});

describe("loadEmotionModel", () => {
  it("loads Aura's own model first", async () => {
    const m = await import("../lib/emotionModel");
    await m.loadEmotionModel();
    expect(tried).toEqual([m.MODELS[0].url]);
    expect(m.activeModel()).toBe(m.MODELS[0].label);
  });

  it("falls back to FER+ when the own model fails", async () => {
    const m = await import("../lib/emotionModel");
    failing.add(m.MODELS[0].url);
    await m.loadEmotionModel();
    expect(tried).toEqual([m.MODELS[0].url, m.MODELS[1].url]);
    expect(m.activeModel()).toContain("FER+");
  });

  it("loads only once when asked twice at the same time", async () => {
    const m = await import("../lib/emotionModel");
    const [a, b] = await Promise.all([m.loadEmotionModel(), m.loadEmotionModel()]);
    expect(a).toBe(b);
    expect(tried.length).toBe(1);
  });

  it("throws when no model loads, and tries again next time", async () => {
    const m = await import("../lib/emotionModel");
    m.MODELS.forEach((x) => failing.add(x.url));
    await expect(m.loadEmotionModel()).rejects.toThrow();
    failing.clear();
    await expect(m.loadEmotionModel()).resolves.toBeTruthy();
  });
});
