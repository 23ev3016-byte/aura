// 🎭 "Mera chehra seekho": user apne 5-6 haav-bhaav dikhata hai (har ek ~4 sec), phir chhote badlaav bhi usi ke hisaab se padhe jaate hain.
// Tasveer ki jagah chehre ke 52 numbers (MediaPipe blendshapes: honth kitne uthe, bhawein kitni sikudi...). Sab isi device par.
//
// Hisaab: har haav-bhaav = normal chehre se ek DISHA (kaunse hisse kitne hile). Abhi ka chehra us disha mein kitna gaya = kitna khush / udaas.
// Aadhi muskaan bhi pakdi jaati hai (0.5), jabki photo se seekha model sirf poori muskaan pakka samajhta hai.
import type { Emotion } from "./emotionModel";

export const LOOKS = ["calm", "happy", "sad", "angry", "tired", "surprised"] as const;
export type Look = (typeof LOOKS)[number];
export type Shapes = readonly number[]; // 52 numbers, 0..1
export type MyFace = { v: 1; calm: number[]; spread: number[]; looks: Partial<Record<Look, number[]>> }; // looks = disha (normal se fark)
export type Reading = { look: Look; strength: number; all: Partial<Record<Look, number>> };

export const LOOK_LABEL: Record<Look, string> = { calm: "😌 Calm", happy: "😊 Happy", sad: "😔 Sad", angry: "😠 Angry", tired: "😮‍💨 Tired", surprised: "😮 Surprised" };
export const LOOK_ASK: Record<Look, string> = {
  calm: "Relax your face, like when nobody is looking",
  happy: "Think of something funny and smile",
  sad: "Make your sad face",
  angry: "Make your annoyed or angry face",
  tired: "Look tired: heavy eyes, loose face",
  surprised: "Look surprised",
};
// Baaki app 8 emotions samajhti hai
export const LOOK_EMOTION: Record<Look, Emotion> = { calm: "neutral", happy: "happy", sad: "sad", angry: "angry", tired: "neutral", surprised: "surprise" };

export const TEACH_MS = 4000;
const MIN_ROWS = 10;
const FLOOR = 0.05; // isse kam hilna = camera ka shor
const NOTICE = 0.3; // sikhaye haav-bhaav ka itna hissa dikhe to "thoda sa"
const TOO_SMALL = 2.5; // normal chehre se itna bhi alag nahi
const SAME = 0.95; // do haav-bhaav ek hi disha mein

const len = (a: Shapes) => Math.sqrt(a.reduce((n, x) => n + x * x, 0));
const dot = (a: Shapes, b: Shapes) => a.reduce((n, x, i) => n + x * b[i], 0);
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

export class TeachRecorder {
  private rows: number[][] = [];
  private ms = 0;
  private last: number | null = null;
  /** Ek frame (chehra dikha tabhi). Lautata hai 0..1 */
  add(s: Shapes, now: number): number {
    if (this.last !== null) this.ms += Math.min(500, now - this.last);
    this.last = now;
    this.rows.push([...s]);
    return Math.min(1, this.ms / TEACH_MS, this.rows.length / MIN_ROWS);
  }
  /** Median = palak jhapakna asar na kare. spread = us dauraan har hissa kitna hila. */
  result(): { mid: number[]; spread: number[] } {
    const n = this.rows[0]?.length ?? 0;
    const mid = Array.from({ length: n }, (_, i) => median(this.rows.map((r) => r[i])));
    return { mid, spread: mid.map((m, i) => median(this.rows.map((r) => Math.abs(r[i] - m)))) };
  }
}

const scaled = (f: MyFace, s: Shapes) => s.map((x, i) => (x - f.calm[i]) / Math.max(FLOOR, 2 * f.spread[i]));

export function startFace(calm: { mid: number[]; spread: number[] }): MyFace {
  return { v: 1, calm: calm.mid, spread: calm.spread, looks: {} };
}

/** Haav-bhaav jodo. "small" = normal jaisa hi tha · dusre ka naam = us jaisa hi tha · null = theek */
export function addLook(f: MyFace, look: Look, mid: Shapes): { face: MyFace; problem: "small" | Look | null } {
  const dir = scaled(f, mid);
  const problem = len(dir) < TOO_SMALL ? "small"
    : (Object.entries(f.looks) as [Look, number[]][]).find(([k, d]) => k !== look && dot(d, dir) / (len(d) * len(dir)) > SAME)?.[0] ?? null;
  return problem ? { face: f, problem } : { face: { ...f, looks: { ...f.looks, [look]: dir } }, problem: null };
}

/** Har sikhaye haav-bhaav ka kitna hissa abhi chehre par hai (0..1). */
export function readFace(f: MyFace, s: Shapes): Reading {
  const x = scaled(f, s);
  const size = len(x);
  const all: Partial<Record<Look, number>> = {};
  let best: Look = "calm";
  let top = 0;
  for (const [k, d] of Object.entries(f.looks) as [Look, number[]][]) {
    const along = dot(x, d) / dot(d, d); // disha mein kitna gaya
    const fits = size ? dot(x, d) / (size * len(d)) : 0; // disha milti bhi hai? (baat karte hue muh hilna ≠ muskaan)
    const v = Math.max(0, Math.min(1, along * Math.max(0, fits)));
    all[k] = v;
    if (v > top) { top = v; best = k; }
  }
  all.calm = 1 - top;
  return top < NOTICE ? { look: "calm", strength: 1 - top, all } : { look: best, strength: top, all };
}

export const howMuch = (r: Reading) => (r.look === "calm" ? "" : r.strength < 0.5 ? "a little" : r.strength < 0.8 ? "" : "very");
export const taught = (f: MyFace | null): f is MyFace => !!f && Object.keys(f.looks).length > 0;

// ---------- Sirf is device par, har account ka alag ----------
const key = (id: number) => `aura_my_face_${id}`;
const changed = () => window.dispatchEvent(new Event("aura-rest"));
const nums = (a: unknown, n: number): a is number[] => Array.isArray(a) && a.length === n && a.every(Number.isFinite);

export function loadMyFace(id: number): MyFace | null {
  try {
    const f = JSON.parse(localStorage.getItem(key(id)) ?? "null");
    const n = f?.calm?.length;
    if (f?.v !== 1 || !n || !nums(f.calm, n) || !nums(f.spread, n)) return null;
    const looks = Object.fromEntries(Object.entries(f.looks ?? {}).filter(([k, d]) => (LOOKS as readonly string[]).includes(k) && nums(d, n)));
    return { v: 1, calm: f.calm, spread: f.spread, looks };
  } catch {
    return null;
  }
}
export function saveMyFace(id: number, f: MyFace) {
  localStorage.setItem(key(id), JSON.stringify(f, (_, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v)));
  changed();
}
export function forgetMyFace(id: number) {
  localStorage.removeItem(key(id));
  changed();
}
