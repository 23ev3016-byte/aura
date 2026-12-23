// 🤖 Aura ki Android app (android/). Page → app: aura:// link. App → page: "aura-android" event.
import type { LiveEvent } from "./liveClient";

export const inAndroidApp = typeof navigator !== "undefined" && /AuraAndroid\//.test(navigator.userAgent ?? "");
export const isAndroid = typeof navigator !== "undefined" && /Android/.test(navigator.userAgent ?? "");

// 🌙 App band ho tab bhi "Hey Aura" (app 1.4 se)
export const canWakeAlways = inAndroidApp && Number(/AuraAndroid\/(\d+\.\d+)/.exec(navigator.userAgent)?.[1] ?? 0) >= 1.4;
// Lite app (link se install): WhatsApp message nahi padh sakti
export const isLite = inAndroidApp && /AuraLite/.test(navigator.userAgent);

export type AppEvent = { type: "wakeState" | "readAloud" | "background" | "wake"; value: boolean } | { type: "live"; value: LiveEvent } | { type: "messages"; value: boolean } | { type: "shared"; value: string } | { type: "check"; value: boolean } | { type: "pip"; value: boolean } | { type: "pipclosed"; value: boolean } | { type: "error"; value: string };

type Cmd = "ready" | "disconnect" | "connect" | "playing" | "paused" | "sync" | "wake_on" | "wake_off" | "wake_reload" | "read_on" | "read_off" | "live_on" | "live_talk" | "live_off" | "signout";
const queue: string[] = [];
function flush() {
  if (queue.length) window.location.href = queue[0];
  setTimeout(() => { queue.shift(); if (queue.length) flush(); }, 60);
}
// Ek ke baad ek: do link ek saath kholo toh browser pehla wala chhod deta hai
export function tellApp(cmd: Cmd, value?: string) {
  if (!inAndroidApp) return;
  const name = cmd === "sync" ? "token" : "key";
  queue.push(`aura://${cmd}${value ? `?${name}=${encodeURIComponent(value)}` : ""}`);
  if (queue.length === 1) flush();
}

export function onApp(cb: (e: AppEvent) => void): () => void {
  const h = (e: Event) => cb((e as CustomEvent<AppEvent>).detail);
  window.addEventListener("aura-android", h);
  return () => window.removeEventListener("aura-android", h);
}
