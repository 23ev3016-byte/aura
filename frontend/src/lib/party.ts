// 🎉 Party mode ka dimaag: kai chehron ka mood + kitna naach rahe hain → kaunsi vibe ke gaane.
// Sab phone par hi: camera ki tasveer kahin nahi jaati, kuch save nahi hota.
import type { Emotion, EmotionScores } from "./emotionModel";

export type Vibe = "dance" | "feelgood" | "chill" | "uplift" | "singalong" | "retro";

// Har vibe ki FIX YouTube query → backend ka song cache sab parties mein kaam aata hai (quota bachta hai)
export const VIBES: Record<Vibe, { label: string; emoji: string; query: string; mood: Emotion; hype: string }> = {
  dance: { label: "Dance", emoji: "💃", query: "bollywood dance party songs", mood: "happy", hype: "Floor garam hai! Ab full dance wala gaana!" },
  feelgood: { label: "Feel-good", emoji: "😄", query: "feel good hindi songs", mood: "happy", hype: "Sab ke chehre pe muskaan, ek feel-good gaana!" },
  chill: { label: "Chill", emoji: "😌", query: "chill hindi songs lofi", mood: "neutral", hype: "Thoda chill mood hai, aaram wala gaana." },
  uplift: { label: "Uplift", emoji: "🌈", query: "happy upbeat bollywood songs", mood: "happy", hype: "Lagta hai kuch log thode chup hain. Chalo mood utha dete hain!" },
  singalong: { label: "Sing-along", emoji: "🎤", query: "bollywood sing along songs", mood: "happy", hype: "Sab saath mein gaao!" },
  retro: { label: "Retro", emoji: "🕺", query: "retro bollywood party songs 90s", mood: "happy", hype: "Purane zamane ki party!" },
};

export type Group = "khush" | "shaant" | "bhaari";

export function groupOf(e: Emotion): Group {
  if (e === "happy" || e === "surprise") return "khush";
  if (e === "neutral") return "shaant";
  return "bhaari";
}

export function topEmotion(s: EmotionScores): Emotion {
  return (Object.entries(s) as [Emotion, number][]).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}

export type GroupMood = { n: number; khush: number; shaant: number; bhaari: number };

export function groupMood(faces: EmotionScores[]): GroupMood {
  const g: GroupMood = { n: faces.length, khush: 0, shaant: 0, bhaari: 0 };
  for (const f of faces) g[groupOf(topEmotion(f))] += 1;
  return g;
}

/** Kitna hil rahe hain: do chhoti grayscale tasveeron (same size) ka average fark, 0..1. */
export function motionEnergy(prev: Uint8ClampedArray | null, cur: Uint8ClampedArray, noise = 6): number {
  if (!prev || prev.length !== cur.length || !cur.length) return 0;
  let sum = 0;
  for (let i = 0; i < cur.length; i++) {
    const d = Math.abs(cur[i] - prev[i]);
    if (d > noise) sum += d; // camera ki jhilmil (noise) mat gino
  }
  // ~25 ka average fark = poora jism hil raha hai → 1.0
  return Math.min(1, sum / cur.length / 25);
}

/** RGBA pixels → grayscale (Uint8ClampedArray, ek pixel = ek number). */
export function toGray(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length / 4);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return out;
}

/** Group mood + energy (0..1) → vibe. Koi chehra nahi → null (jo chal raha hai wahi chalne do). */
export function pickVibe(g: GroupMood, energy: number): Vibe | null {
  if (!g.n) return null;
  const happy = g.khush / g.n;
  const heavy = g.bhaari / g.n;
  if (heavy >= 0.5) return "uplift";
  if (energy >= 0.45 && happy >= 0.34) return "dance";
  if (happy >= 0.5) return energy >= 0.25 ? "dance" : "feelgood";
  return energy >= 0.3 ? "feelgood" : "chill";
}

/** Vibe tabhi badlo jab nayi vibe `hold` baar lagatar aaye (har 2 sec) → gaane jhatke se na badlein. */
export class VibeTracker {
  current: Vibe | null = null;
  private candidate: Vibe | null = null;
  private count = 0;
  private hold: number;
  constructor(hold = 3) {
    this.hold = hold;
  }

  push(v: Vibe | null): Vibe | null {
    if (!v || v === this.current) {
      this.candidate = null;
      this.count = 0;
      return null;
    }
    if (v === this.candidate) this.count += 1;
    else {
      this.candidate = v;
      this.count = 1;
    }
    if (this.current === null || this.count >= this.hold) {
      this.current = v;
      this.candidate = null;
      this.count = 0;
      return v; // badli
    }
    return null;
  }
}
