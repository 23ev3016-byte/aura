// ❤️ Liked songs + chune hue singer: poori app mein ek hi sach (player ka dil, list ka dil, Library)
import { useSyncExternalStore } from "react";
import type { Song } from "../components/MusicPlayer";
import { API, apiFetch } from "./api";

let songs: Song[] | null = null; // null = abhi load nahi hua
let failed = false;
let loading = false;
let tasteVersion = 0; // singer / like badla → "Recommended" dobara maango
const subs = new Set<() => void>();
const tell = () => subs.forEach((l) => l());
const sub = (l: () => void) => {
  subs.add(l);
  return () => { subs.delete(l); };
};

export async function loadLikes() {
  if (loading) return;
  loading = true;
  try {
    const r = await apiFetch(`${API}/api/likes`);
    if (!r.ok) throw new Error();
    songs = (await r.json()).songs;
    failed = false;
  } catch {
    failed = true;
  } finally {
    loading = false;
    tell();
  }
}

export const isLiked = (id: string) => !!songs?.some((s) => s.videoId === id);
/** Turant dikhao, phir server. Na bache to wapas + false. */
export async function setLike(song: Song, on: boolean): Promise<boolean> {
  const before = songs;
  const rest = (songs ?? []).filter((s) => s.videoId !== song.videoId);
  songs = on ? [song, ...rest] : rest;
  tell();
  try {
    const { videoId, title, channel, thumbnail, duration } = song;
    const r = await apiFetch(`${API}/api/likes`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ videoId, title: title.slice(0, 200), channel: channel?.slice(0, 120), thumbnail, duration: duration ?? null, on }),
    });
    if (!r.ok) throw new Error();
    return true;
  } catch {
    songs = before;
    tell();
    return false;
  }
}

export function useLikes() {
  const list = useSyncExternalStore(sub, () => songs);
  const bad = useSyncExternalStore(sub, () => failed);
  return { songs: list, failed: bad };
}
export const useIsLiked = (id: string | undefined) => useSyncExternalStore(sub, () => !!id && isLiked(id));

export const useTasteVersion = () => useSyncExternalStore(sub, () => tasteVersion);
export function tasteChanged() {
  tasteVersion++;
  tell();
}
export async function pickArtist(name: string, on: boolean): Promise<boolean> {
  const r = await apiFetch(`${API}/api/artists`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, on }),
  }).catch(() => null);
  if (r?.ok) tasteChanged();
  return !!r?.ok;
}

/** 🔀 Naya order (asli list ko chhuye bina) */
export function shuffle<T>(list: readonly T[], rnd: () => number = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
