// 🧪 🎵 Browser ka log-mel = training (Python) ka log-mel. Farak hua toh model galat sunega.
import { describe, expect, it } from "vitest";
import fixture from "./fixtures/mel_fixture.json";
import { N_MELS, logMel, normalize, toMood } from "../lib/melFeatures";

describe("melFeatures", () => {
  const n = 4096;
  const x = Float32Array.from({ length: n }, (_, i) =>
    0.5 * Math.sin((2 * Math.PI * 440 * i) / 16000) + 0.3 * Math.sin((2 * Math.PI * (200 + 0.5 * i) * i) / 16000) +
    0.1 * Math.sin((2 * Math.PI * 3000 * i) / 16000));

  it("Python features.py se milta hai (0.05 dB tak)", () => {
    const { data, frames } = logMel(x);
    expect(frames).toBe(fixture.frames);
    let maxDiff = 0;
    for (let m = 0; m < N_MELS; m++) for (let t = 0; t < frames; t++) maxDiff = Math.max(maxDiff, Math.abs(data[m * frames + t] - fixture.mel_db[m][t]));
    expect(maxDiff).toBeLessThan(0.05);
    const z = normalize(data);
    for (let m = 0; m < N_MELS; m++) expect(z[m * frames]).toBeCloseTo(fixture.norm_first[m], 2);
  });

  it("vibe ke 3 level (features.py VIBE_CUTS jaise)", () => {
    expect(toMood(0.5, 0.5)).toBe("happy");
    expect(toMood(0.1, -0.1)).toBe("calm");
    expect(toMood(-0.5, -0.5)).toBe("sad");
    expect(toMood(-0.3, -0.13)).toBe("sad"); // (−0.215) < −0.212
    expect(toMood(-0.2, -0.2)).toBe("calm"); // −0.2 ≥ −0.212
    expect(toMood(0.13, 0.14)).toBe("happy"); // 0.135 ≥ 0.131
  });
});

describe("musicMood helpers", async () => {
  const { MOOD_INFO, toClip, tooQuiet, LISTEN_SEC } = await import("../lib/musicMood");
  it("10 sec ka clip, chhota ho toh zero se bhara", () => {
    const c = toClip(Int16Array.from([16384, -32768]));
    expect(c.length).toBe(16000 * LISTEN_SEC);
    expect(c[0]).toBeCloseTo(0.5);
    expect(c[1]).toBe(-1);
    expect(c[2]).toBe(0);
  });
  it("chup = tooQuiet, gaana = nahi", () => {
    expect(tooQuiet(new Int16Array(1000).fill(100))).toBe(true);
    expect(tooQuiet(Int16Array.from({ length: 1000 }, (_, i) => Math.round(8000 * Math.sin(i / 5))))).toBe(false);
  });
  it("har mood ka fixed gaana (shared cache) aur Aura ka mood", () => {
    for (const m of ["happy", "calm", "sad"] as const) {
      expect(MOOD_INFO[m].query.length).toBeGreaterThan(5);
      expect(["happy", "neutral", "sad"]).toContain(MOOD_INFO[m].auraMood);
    }
  });
});
