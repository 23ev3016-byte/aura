// 🧪 🎉 Party mode: group mood, naach (motion), vibe chunna, jhatke se na badalna
import { describe, expect, it } from "vitest";
import type { Emotion, EmotionScores } from "../lib/emotionModel";
import { VIBES, VibeTracker, groupMood, motionEnergy, pickVibe, toGray } from "../lib/party";

const ALL: Emotion[] = ["neutral", "happy", "surprise", "sad", "angry", "disgust", "fear", "contempt"];
const face = (e: Emotion): EmotionScores => Object.fromEntries(ALL.map((k) => [k, k === e ? 0.9 : 0.01])) as EmotionScores;

describe("party", () => {
  it("group mood gino", () => {
    expect(groupMood([face("happy"), face("surprise"), face("neutral"), face("sad")])).toEqual({ n: 4, khush: 2, shaant: 1, bhaari: 1 });
  });

  it("vibe: khush + naach = dance, khush + ruke = feel-good, aadhe udaas = uplift, shaant = chill", () => {
    expect(pickVibe(groupMood([face("happy"), face("happy"), face("neutral")]), 0.6)).toBe("dance");
    expect(pickVibe(groupMood([face("happy"), face("happy")]), 0.05)).toBe("feelgood");
    expect(pickVibe(groupMood([face("sad"), face("fear"), face("happy")]), 0.8)).toBe("uplift");
    expect(pickVibe(groupMood([face("neutral"), face("neutral")]), 0.1)).toBe("chill");
    expect(pickVibe(groupMood([]), 0.9)).toBeNull();
  });

  it("motion: same tasveer = 0, jhilmil = 0, bada fark = zyada", () => {
    const a = new Uint8ClampedArray(100).fill(100);
    expect(motionEnergy(null, a)).toBe(0);
    expect(motionEnergy(a, a)).toBe(0);
    expect(motionEnergy(a, new Uint8ClampedArray(100).fill(104))).toBe(0);
    const half = new Uint8ClampedArray(100).map((_, i) => (i < 50 ? 160 : 100));
    expect(motionEnergy(a, half)).toBeCloseTo(1, 1); // aadhe pixel 60 badle → avg 30 → 1 (cap)
    const small = new Uint8ClampedArray(100).map((_, i) => (i < 10 ? 150 : 100));
    expect(motionEnergy(a, small)).toBeCloseTo(0.2, 2);
  });

  it("grayscale", () => {
    expect(Array.from(toGray(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255])))).toEqual([255, 0]);
  });

  it("vibe jhatke se nahi badalti: pehli turant, baaki 3 baar lagatar par", () => {
    const t = new VibeTracker(3);
    expect(t.push("chill")).toBe("chill");
    expect(t.push("dance")).toBeNull();
    expect(t.push("dance")).toBeNull();
    expect(t.push("chill")).toBeNull(); // beech mein wapas → ginti reset
    expect(t.push("dance")).toBeNull();
    expect(t.push("dance")).toBeNull();
    expect(t.push("dance")).toBe("dance");
    expect(t.push(null)).toBeNull();
    expect(t.current).toBe("dance");
  });

  it("har vibe ki fix query", () => {
    for (const v of Object.values(VIBES)) expect(v.query.length).toBeGreaterThan(5);
  });
});
