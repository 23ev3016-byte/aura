// 😊😌😔 8 emotions → 3 mood, aur "mera normal chehra" (calibration).
// Kuch logon ka normal chehra hi udaas / gussa dikhta hai. Isliye 10 sec unka normal chehra dekho, phir usse BADLAV padho.
// Koi training nahi, koi tasveer nahi: sirf 3 numbers, isi device par. Numbers ki jaanch: training/face_emotion/evaluate_moods.py
import type { Emotion, EmotionScores } from "./emotionModel";

export const GROUPS = ["bright", "calm", "low"] as const;
export type MoodGroup = (typeof GROUPS)[number];
export type GroupScores = Record<MoodGroup, number>;
type Three = [number, number, number]; // bright, calm, low (log-prob)

// Baaki app (gaane, rang, Aura ki baat) ke liye har group ka ek emotion
export const GROUP_EMOTION: Record<MoodGroup, Emotion> = { bright: "happy", calm: "neutral", low: "sad" };

const CALM_BIAS = 0.5; // validation photos par chuna: shaant chehra galti se "low" kam padha jaaye
const REF: Three = [-3.541, 0.034, -1.351]; // aam normal chehra (validation photos ka median)
const CAP = 1.0; // calibration itna hi hila sakti hai (galat baseline zyada bigaad na sake)
export const REST_MODEL = "Aura's own model (v1)"; // REF isi model ke liye hai

export function logGroups(s: EmotionScores): Three {
  const lg = (p: number) => Math.log(p + 1e-4);
  return [lg(s.happy + s.surprise), lg(s.neutral) + CALM_BIAS, lg(s.sad + s.angry + s.disgust + s.fear + s.contempt)];
}

/** Is insaan ka normal chehra aam se kitna alag padha jaata hai (calm ke mukable). */
export function restShift(rest: Three): Three {
  return rest.map((v, i) => Math.max(-CAP, Math.min(CAP, v - rest[1] - (REF[i] - REF[1])))) as Three;
}

export function readGroups(s: EmotionScores, rest: Three | null): GroupScores {
  const shift = rest ? restShift(rest) : [0, 0, 0];
  const e = logGroups(s).map((v, i) => Math.exp(v - shift[i]));
  const sum = e[0] + e[1] + e[2];
  return { bright: e[0] / sum, calm: e[1] / sum, low: e[2] / sum };
}

export const topGroup = (g: GroupScores): MoodGroup => GROUPS.reduce((a, b) => (g[b] > g[a] ? b : a));

// ---------- 🎯 10 second ki calibration ----------
export const REST_MS = 10000;
const MIN_SAMPLES = 15;
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export class RestRecorder {
  private rows: Three[] = [];
  private ms = 0;
  private last: number | null = null;

  /** Ek frame. Chehra na dikhe toh yeh bulao hi mat: waqt sirf chehre ke saath ginta hai. Lautata hai 0..1. */
  add(s: EmotionScores, now: number): number {
    if (this.last !== null) this.ms += Math.min(500, now - this.last);
    this.last = now;
    this.rows.push(logGroups(s));
    return Math.min(1, this.ms / REST_MS, this.rows.length / MIN_SAMPLES);
  }

  /** Median: ek-do palak / hilna asar na kare. null = muskura rahe the, yeh normal chehra nahi. */
  result(): Three | null {
    const r = [0, 1, 2].map((i) => median(this.rows.map((x) => x[i]))) as Three;
    return r[0] > r[1] && r[0] > r[2] ? null : r;
  }
}

// ---------- Sirf is device par, har account ka alag ----------
const key = (accountId: number) => `aura_rest_face_${accountId}`;
const changed = () => window.dispatchEvent(new Event("aura-rest"));

export function loadRest(accountId: number): Three | null {
  try {
    const r = JSON.parse(localStorage.getItem(key(accountId)) ?? "null")?.rest;
    return Array.isArray(r) && r.length === 3 && r.every(Number.isFinite) ? (r as Three) : null;
  } catch {
    return null;
  }
}

export function saveRest(accountId: number, rest: Three) {
  localStorage.setItem(key(accountId), JSON.stringify({ rest: rest.map((v) => Math.round(v * 1000) / 1000) }));
  changed();
}

export function forgetRest(accountId: number) {
  localStorage.removeItem(key(accountId));
  changed();
}
