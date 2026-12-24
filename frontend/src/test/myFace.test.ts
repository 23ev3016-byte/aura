import { describe, expect, it } from "vitest";
import { TeachRecorder, addLook, howMuch, readFace, startFace, taught } from "../lib/myFace";
import type { MyFace } from "../lib/myFace";

// Nakli chehra: 52 numbers, normal chehre par bhi kuch bhawein thodi sikudi hui
const base = Array.from({ length: 52 }, (_, i) => (i === 1 ? 0.35 : 0.05));
const move = (parts: Record<number, number>, k = 1) => base.map((x, i) => x + (parts[i] ?? 0) * k);
const SMILE = { 44: 0.7, 45: 0.7, 6: 0.3, 7: 0.3 }, FROWN = { 30: 0.3, 31: 0.3, 3: 0.35 }, ANGRY = { 1: 0.4, 2: 0.4, 19: 0.2 };
const noise = (a: number[], n: number) => a.map((x, i) => x + 0.015 * Math.sin(i * 7 + n));

function learn(): MyFace {
  const rec = new TeachRecorder();
  let t = 0, p = 0;
  while (p < 1) p = rec.add(noise(base, t), (t += 200));
  expect(t).toBeGreaterThan(4000);
  let f = startFace(rec.result());
  for (const [k, m] of [["happy", SMILE], ["sad", FROWN], ["angry", ANGRY]] as const) f = addLook(f, k, move(m)).face;
  return f;
}

describe("my face", () => {
  const f = learn();
  it("reads the person's own normal face as calm, even with a natural frown", () => {
    for (let n = 0; n < 20; n++) expect(readFace(f, noise(base, n)).look).toBe("calm");
  });
  it("follows small changes", () => {
    const half = readFace(f, noise(move(SMILE, 0.45), 1));
    expect(half.look).toBe("happy");
    expect(howMuch(half)).toBe("a little");
    expect(howMuch(readFace(f, move(SMILE)))).toBe("very");
    expect(readFace(f, move(FROWN, 0.6)).look).toBe("sad");
    expect(readFace(f, move(ANGRY, 0.6)).look).toBe("angry");
  });
  it("does not take talking for a feeling", () => {
    expect(readFace(f, move({ 25: 0.6, 38: 0.2 })).look).toBe("calm");
  });
  it("refuses a face that did not change, or two that are the same", () => {
    expect(addLook(f, "tired", move({ 9: 0.02 })).problem).toBe("small");
    expect(addLook(f, "surprised", move(SMILE, 0.9)).problem).toBe("happy");
    expect(taught(startFace({ mid: base, spread: base }))).toBe(false);
  });
});
