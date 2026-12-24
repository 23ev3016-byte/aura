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

// 🎨 Bhasha / andaaz ke hisaab se (mood wale: backend/moods.py). Query FIX hai → backend ka cache sab users mein kaam aata hai
export type Mix = { name: string; sub: string; query: string; bg: string };
export const MIXES: Mix[] = [
  { name: "Punjabi", sub: "Bhangra and pop", query: "latest punjabi songs", bg: "linear-gradient(135deg,#7c3aed,#ec4899)" },
  { name: "English", sub: "Pop hits", query: "english pop hit songs", bg: "linear-gradient(135deg,#334155,#7c8aa5)" },
  { name: "Indie", sub: "Fresh voices", query: "hindi indie songs", bg: "linear-gradient(135deg,#0369a1,#7dd3fc)" },
  { name: "Telugu", sub: "Tollywood hits", query: "latest telugu songs", bg: "linear-gradient(135deg,#9d174d,#f59e0b)" },
  { name: "Tamil", sub: "Kollywood hits", query: "latest tamil songs", bg: "linear-gradient(135deg,#065f46,#a3e635)" },
  { name: "Malayalam", sub: "Mollywood hits", query: "latest malayalam songs", bg: "linear-gradient(135deg,#155e75,#34d399)" },
];
