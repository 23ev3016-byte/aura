// 🗣️ Aura kahan-kahan apne aap bole. Default: gaanon ke beech chup, Home Mode ki kahani padhe. Yaad rehta hai.
import { useSyncExternalStore } from "react";

export type TalkKey = "dj" | "home";
const DEFAULT: Record<TalkKey, boolean> = { dj: false, home: true };
const listeners = new Set<() => void>();

export function talks(k: TalkKey): boolean {
  try {
    const v = localStorage.getItem(`aura_talk_${k}`);
    return v === null ? DEFAULT[k] : v === "1";
  } catch {
    return DEFAULT[k];
  }
}
export function setTalk(k: TalkKey, on: boolean) {
  try {
    localStorage.setItem(`aura_talk_${k}`, on ? "1" : "0");
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
}
const sub = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};
export const useTalk = (k: TalkKey) => useSyncExternalStore(sub, () => talks(k));

// 🤫 Kahani / khabar / message padha jaane wala hai → gaana poora band (sirf dheema nahi)
export const quietMusic = () => window.dispatchEvent(new Event("aura-quiet"));
