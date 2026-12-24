// 🤖 Aura ki Android app (android/). Page → app: aura:// link. App → page: "aura-android" event.
import type { LiveEvent } from "./liveClient";

export const inAndroidApp = typeof navigator !== "undefined" && /AuraAndroid\//.test(navigator.userAgent ?? "");
export const isAndroid = typeof navigator !== "undefined" && /Android/.test(navigator.userAgent ?? "");

// 🌙 App band ho tab bhi "Hey Aura" (app 1.4 se)
export const canWakeAlways = inAndroidApp && Number(/AuraAndroid\/(\d+\.\d+)/.exec(navigator.userAgent)?.[1] ?? 0) >= 1.4;
// 🔕 DND, reminders, "silent ho toh chup" (app 1.5 se)
export const canStayQuiet = inAndroidApp && Number(/AuraAndroid\/(\d+\.\d+)/.exec(navigator.userAgent)?.[1] ?? 0) >= 1.5;
// Lite app (link se install): WhatsApp message nahi padh sakti
export const isLite = inAndroidApp && /AuraLite/.test(navigator.userAgent);

export type AppEvent = { type: "dnd"; value: number } | { type: "wakeState" | "readAloud" | "followSilent" | "phoneSilent" | "background" | "wake"; value: boolean } | { type: "live"; value: LiveEvent } | { type: "messages"; value: boolean } | { type: "shared"; value: string } | { type: "check"; value: boolean } | { type: "pip"; value: boolean } | { type: "pipclosed"; value: boolean } | { type: "error"; value: string };

type Cmd = "ready" | "disconnect" | "connect" | "playing" | "paused" | "sync" | "wake_on" | "wake_off" | "wake_reload" | "read_on" | "read_off" | "live_on" | "live_talk" | "live_off" | "signout" | "dnd" | "reminders" | "silent_on" | "silent_off";
const queue: string[] = [];
function flush() {
  if (queue.length) window.location.href = queue[0];
  setTimeout(() => { queue.shift(); if (queue.length) flush(); }, 60);
}
// Ek ke baad ek: do link ek saath kholo toh browser pehla wala chhod deta hai
export function tellApp(cmd: Cmd, value?: string) {
  if (!inAndroidApp) return;
  const name = cmd === "sync" ? "token" : cmd === "dnd" ? "until" : "key";
  queue.push(`aura://${cmd}${value ? `?${name}=${encodeURIComponent(value)}` : ""}`);
  if (queue.length === 1) flush();
}

// 🎤 Phone ki "Hey Aura" service mic pakde ho toh page ko sirf chuppi milti hai (Xiaomi par dekha: recording "mute").
// Isliye page record kare tab tak service se mic chhudwao, phir pehle wali haalat wapas.
const SETTLE_MS = 400; // service ko mic chhodne ka waqt
const BACK_MS = 1500; // ek ke baad ek recording mein mic baar baar na badle
let pageState: "live_on" | "live_talk" | "live_off" = "live_off";
let holds = 0;
let back: ReturnType<typeof setTimeout> | undefined;

export function tellMode(m: typeof pageState) {
  pageState = m;
  if (!holds && !back) tellApp(m);
}

/** Record karne se pehle. Jo milega use record ke baad bulao. */
export async function holdMic(): Promise<() => void> {
  if (!inAndroidApp) return () => {};
  const held = holds > 0 || back !== undefined;
  clearTimeout(back);
  back = undefined;
  holds++;
  if (!held) tellApp("live_talk");
  await new Promise((r) => setTimeout(r, held ? 0 : SETTLE_MS));
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--holds) return;
    back = setTimeout(() => {
      back = undefined;
      tellApp(pageState);
    }, BACK_MS);
  };
}

export function onApp(cb: (e: AppEvent) => void): () => void {
  const h = (e: Event) => cb((e as CustomEvent<AppEvent>).detail);
  window.addEventListener("aura-android", h);
  return () => window.removeEventListener("aura-android", h);
}
