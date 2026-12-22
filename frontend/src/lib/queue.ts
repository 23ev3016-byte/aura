// 🎶 Gaanon ki line: jo chuna uske baad kya baje
import type { Song } from "../components/MusicPlayer";

/** "Kesariya - Brahmāstra | Arijit Singh (Lyrics)" → "kesariya" (ek hi gaane ke alag video pehchaanne ke liye) */
export function coreTitle(title: string): string {
  const parts = title.toLowerCase().split(/\s[-–—]\s|[:|()[\]{}/]/)
    .map((p) => p.replace(/\b(official|full|video|song|lyrics?|lyrical|audio|hd|4k)\b/g, "").replace(/\s+/g, " ").trim());
  return parts.find(Boolean) ?? title.toLowerCase().trim();
}

/** Chune gaane ke baad ki list, usi gaane ke doosre version hata ke ("Kesariya" ke baad phir "Kesariya" na baje). */
export function restAfter(list: Song[], picked: Song): Song[] {
  const i = list.findIndex((s) => s.videoId === picked.videoId);
  const order = i < 0 ? list : [...list.slice(i + 1), ...list.slice(0, i)];
  const seen = [coreTitle(picked.title)];
  return order.filter((s) => {
    if (s.videoId === picked.videoId) return false;
    const c = coreTitle(s.title);
    // "BRAHMĀSTRA (Kannada) | Kesariya Rangu": gaane ka naam title mein kahin bhi ho, to wahi gaana hai
    if (seen[0].length >= 5 && s.title.toLowerCase().includes(seen[0])) return false;
    if (seen.some((x) => x && c && (c.startsWith(x) || x.startsWith(c)))) return false;
    seen.push(c);
    return true;
  });
}

/** Pasand ke hisaab se chuno: fit 4 wala gaana fit 1 wale se 4 guna zyada baar. r = 0..1 */
export function pickByFit<T extends { fit?: number }>(list: T[], r: number): T {
  let left = r * list.reduce((n, s) => n + (s.fit ?? 1), 0);
  return list.find((s) => (left -= s.fit ?? 1) < 0) ?? list[list.length - 1];
}

export function clock(sec: number | undefined | null): string {
  if (!sec || !Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + `:${String(s % 60).padStart(2, "0")}`;
}

// 🎨 Taiyaar vibes. Query FIX hai → backend ka 6 ghante ka cache sab users mein kaam aata hai (YouTube limit bachti hai)
export type Mix = { name: string; sub: string; query: string; bg: string };
export const MIXES: Mix[] = [
  { name: "Happy", sub: "Good mood songs", query: "happy bollywood songs", bg: "linear-gradient(135deg,#ff8a3d,#ff4d8d)" },
  { name: "Chill", sub: "Lofi and soft", query: "lofi hindi chill songs", bg: "linear-gradient(135deg,#2f7bff,#6ad1c9)" },
  { name: "Romance", sub: "Love songs", query: "romantic love hindi songs", bg: "linear-gradient(135deg,#d6246e,#7a2bd9)" },
  { name: "Comfort", sub: "When it's heavy", query: "soothing comforting hindi songs", bg: "linear-gradient(135deg,#4b3fa8,#8f6bd6)" },
  { name: "Party", sub: "Turn it up", query: "bollywood dance party songs", bg: "linear-gradient(135deg,#ff2e63,#ff9f1c)" },
  { name: "Focus", sub: "Study and work", query: "instrumental focus music study", bg: "linear-gradient(135deg,#0f766e,#22a06b)" },
  { name: "Workout", sub: "Gym energy", query: "gym motivation hindi songs", bg: "linear-gradient(135deg,#b91c1c,#f97316)" },
  { name: "90s", sub: "Old is gold", query: "90s bollywood hit songs", bg: "linear-gradient(135deg,#a16207,#e0a11b)" },
  { name: "Punjabi", sub: "Bhangra and pop", query: "latest punjabi songs", bg: "linear-gradient(135deg,#7c3aed,#ec4899)" },
  { name: "Devotional", sub: "Bhajan and calm", query: "peaceful bhajan songs", bg: "linear-gradient(135deg,#c2410c,#f2b84b)" },
  { name: "Indie", sub: "Fresh voices", query: "hindi indie songs", bg: "linear-gradient(135deg,#0369a1,#7dd3fc)" },
  { name: "English", sub: "Pop hits", query: "english pop hit songs", bg: "linear-gradient(135deg,#334155,#7c8aa5)" },
];
