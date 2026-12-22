// 😊😌😔 3 mood + 🎯 normal chehra
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Emotion, EmotionScores } from "../lib/emotionModel";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k),
});
vi.stubGlobal("window", { dispatchEvent: vi.fn() });
const { RestRecorder, forgetRest, loadRest, logGroups, readGroups, restShift, saveRest, topGroup } = await import("../lib/moodGroup");

const ALL: Emotion[] = ["neutral", "happy", "surprise", "sad", "angry", "disgust", "fear", "contempt"];
const face = (p: Partial<EmotionScores>) => Object.fromEntries(ALL.map((e) => [e, p[e] ?? 0])) as EmotionScores;
const record = (s: EmotionScores, ms = 12000) => {
  const r = new RestRecorder();
  let p = 0;
  for (let t = 0; t <= ms && p < 1; t += 200) p = r.add(s, t);
  return { p, rest: r.result() };
};
beforeEach(() => store.clear());

describe("3 mood", () => {
  it("8 emotions sahi group mein", () => {
    expect(topGroup(readGroups(face({ surprise: 0.9, neutral: 0.1 }), null))).toBe("bright");
    expect(topGroup(readGroups(face({ neutral: 0.8, sad: 0.2 }), null))).toBe("calm");
    // teen alag "bhaari" emotions milke low (akele koi neutral se aage nahi)
    expect(topGroup(readGroups(face({ neutral: 0.25, sad: 0.25, angry: 0.25, fear: 0.25 }), null))).toBe("low");
  });
  it("score ka jod 1", () => {
    const g = readGroups(face({ neutral: 0.5, sad: 0.5 }), [-2, 0, 0]);
    expect(g.bright + g.calm + g.low).toBeCloseTo(1);
  });
});

describe("normal chehra", () => {
  const resting = face({ neutral: 0.33, sad: 0.65, happy: 0.02 }); // jinka normal chehra hi udaas dikhta hai
  it("calibration ke baad normal chehra calm, par sach mein udaas phir bhi low", () => {
    const { p, rest } = record(resting);
    expect(p).toBe(1);
    expect(topGroup(readGroups(resting, null))).toBe("low");
    expect(topGroup(readGroups(resting, rest))).toBe("calm");
    expect(topGroup(readGroups(face({ sad: 0.9, neutral: 0.1 }), rest))).toBe("low");
    expect(topGroup(readGroups(face({ happy: 0.9, neutral: 0.1 }), rest))).toBe("bright");
  });
  it("seema: calibration 1.0 se zyada nahi hila sakti", () => {
    restShift(logGroups(face({ sad: 1 }))).forEach((v) => expect(Math.abs(v)).toBeLessThanOrEqual(1));
  });
  it("muskurate hue → nahi maana; chehra gayab ho toh waqt nahi ginta", () => {
    expect(record(face({ happy: 0.9, neutral: 0.1 })).rest).toBeNull();
    const r = new RestRecorder();
    r.add(resting, 0);
    expect(r.add(resting, 60000)).toBeLessThan(0.1);
  });
  it("device par save, account alag, mitana, kharab data", () => {
    saveRest(1, [-3, 0, -1]);
    expect(loadRest(1)).toEqual([-3, 0, -1]);
    expect(loadRest(2)).toBeNull();
    forgetRest(1);
    expect(loadRest(1)).toBeNull();
    store.set("aura_rest_face_1", '{"rest":[1,"x"]}');
    expect(loadRest(1)).toBeNull();
  });
});
