// 🧪 Step 5: fun inputs ka pure logic (browser / camera ke bina)
import { describe, expect, it } from "vitest";
import { isHomeWord } from "../lib/homeWords";
import { makeShakeDetector } from "../lib/shake";
import { callMe, classify } from "../lib/hands";

describe("isHomeWord", () => {
  it("ghar / home / maa (Hindi bhi) pehchane", () => {
    for (const w of ["ghar", "HOME", " Maa ", "mummy!", "घर", "माँ"]) expect(isHomeWord(w)).toBe(true);
  });
  it("baaki shabd nahi", () => {
    for (const w of ["sad", "gharwali", "homework", "", undefined]) expect(isHomeWord(w)).toBe(false);
  });
});

describe("makeShakeDetector", () => {
  it("3 zor ke jhatke = ek shake, phir cooldown", () => {
    const d = makeShakeDetector();
    expect(d(20, 0, 0, 0)).toBe(false);
    expect(d(0, 20, 0, 200)).toBe(false);
    expect(d(0, 0, 20, 400)).toBe(true);
    expect([d(20, 0, 0, 600), d(20, 0, 0, 800), d(20, 0, 0, 1000)]).toEqual([false, false, false]); // cooldown
  });
  it("halki harkat ya dheere-dheere jhatke = kuch nahi", () => {
    const d = makeShakeDetector();
    expect([d(5, 5, 0, 0), d(6, 0, 0, 100), d(4, 4, 4, 200)].some(Boolean)).toBe(false);
    const slow = makeShakeDetector();
    expect([slow(20, 0, 0, 0), slow(20, 0, 0, 1000), slow(20, 0, 0, 2000)].some(Boolean)).toBe(false);
  });
  it("ek jhatke ki lagaataar readings do baar nahi ginti", () => {
    const d = makeShakeDetector();
    expect([d(20, 0, 0, 0), d(20, 0, 0, 20), d(20, 0, 0, 40)].some(Boolean)).toBe(false);
  });
});

// Haath ke 21 points: kalai (0) neeche, ungliyan upar. open = kaunsi ungli khuli
type P = { x: number; y: number; z: number; visibility: number };
const pt = (x: number, y: number): P => ({ x, y, z: 0, visibility: 1 });
function hand(open: { thumb: boolean; index: boolean; middle: boolean; ring: boolean; pinky: boolean }): P[] {
  const h: P[] = Array.from({ length: 21 }, () => pt(0.5, 0.8));
  h[0] = pt(0.5, 0.9);
  // angootha: 1-4 (bahar ki taraf baayen)
  h[2] = pt(0.42, 0.8);
  h[3] = pt(0.38, 0.76);
  h[4] = open.thumb ? pt(0.28, 0.7) : pt(0.47, 0.72);
  const fingers: [number, number, boolean][] = [[0.45, 5, open.index], [0.5, 9, open.middle], [0.55, 13, open.ring], [0.6, 17, open.pinky]];
  for (const [x, base, out] of fingers) {
    h[base] = pt(x, 0.7); // jad
    h[base + 1] = pt(x, 0.6); // pip
    h[base + 2] = out ? pt(x, 0.5) : pt(x, 0.72);
    h[base + 3] = out ? pt(x, 0.42) : pt(x, 0.76); // nok
  }
  return h;
}

describe("🤙 call me gesture", () => {
  it("angootha + chhoti ungli = call_me", () => {
    const h = hand({ thumb: true, index: false, middle: false, ring: false, pinky: true });
    expect(callMe(h)).toBe(true);
    expect(classify([h], ["None"])).toBe("call_me");
  });
  it("🤟 (tarjani bhi khuli) call_me nahi, party hi rahe", () => {
    const h = hand({ thumb: true, index: true, middle: false, ring: false, pinky: true });
    expect(callMe(h)).toBe(false);
    expect(classify([h], ["ILoveYou"])).toBe("rock");
  });
  it("sirf chhoti ungli (angootha band) call_me nahi", () => {
    expect(callMe(hand({ thumb: false, index: false, middle: false, ring: false, pinky: true }))).toBe(false);
  });
  it("mutthi call_me nahi", () => {
    expect(callMe(hand({ thumb: false, index: false, middle: false, ring: false, pinky: false }))).toBe(false);
  });
});
