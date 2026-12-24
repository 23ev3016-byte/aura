// 🔕 Do Not Disturb (class, meeting): Aura sunna band, khud se bolna band. Server par bhi, taaki phone aur laptop dono chup rahein.
import { useSyncExternalStore } from "react";
import { onApp, tellApp } from "./android";
import { API, apiFetch } from "./api";

export const FOREVER = 9_999_999_999_000; // jab tak user khud band na kare (backend/clock.py DND_FOREVER)
const KEY = "aura_dnd";
const listeners = new Set<() => void>();
let until = load();
let unsaved = false; // net nahi tha → agli baar bhejo, aur tab tak server ki purani baat mat maano
let changedAt = 0;
let told = false; // page khulne par phone ki service ko ek baar sahi haal
let timer: ReturnType<typeof setTimeout> | undefined;

function load(): number {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
}
export const isDnd = () => until > Date.now();
export const dndUntil = () => (isDnd() ? until : 0);
export function onDndChange(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
export const useDnd = () => useSyncExternalStore(onDndChange, dndUntil);

/** Sirf yahan (aur phone ki service ko) batao. ms */
export function applyDnd(ms: number, fromApp = false) {
  const next = ms > Date.now() ? ms : 0;
  clearTimeout(timer);
  if (next && next < FOREVER) timer = setTimeout(() => applyDnd(0), next - Date.now() + 50);
  if (next === until) return;
  until = next;
  try {
    localStorage.setItem(KEY, String(next));
  } catch {
    /* private mode */
  }
  if (!fromApp) tellApp("dnd", String(next));
  listeners.forEach((l) => l());
}

const push = async () => {
  const minutes = !isDnd() ? 0 : until >= FOREVER ? -1 : Math.max(1, Math.round((until - Date.now()) / 60000));
  try {
    const r = await apiFetch(`${API}/api/dnd`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ minutes }) });
    unsaved = !r.ok;
  } catch {
    unsaved = true;
  }
};

/** User ne dabaya. 0 = band, -1 = jab tak khud band na karo. Turant lagta hai, net ho ya na ho. */
export function setDnd(minutes: number) {
  changedAt = Date.now();
  applyDnd(minutes === 0 ? 0 : minutes < 0 ? FOREVER : Date.now() + minutes * 60000);
  void push();
}

/** Har minute server se (sec). Abhi-abhi yahin badla ho toh purana jawab mat maano. */
export function syncDnd(serverSec: number) {
  if (unsaved) return void push();
  if (Date.now() - changedAt < 5000) return;
  const ms = serverSec * 1000;
  if (Math.abs(ms - until) > 90000 || !ms !== !isDnd()) applyDnd(ms);
  if (!told) tellApp("dnd", String(dndUntil()));
  told = true;
}

export function untilText(ms: number): string {
  return ms >= FOREVER ? "until you turn it off" : `until ${new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`;
}

if (typeof window !== "undefined" && "addEventListener" in window) {
  if (isDnd()) applyDnd(until);
  // Phone ki notification se badla (net na ho toh hum server ko batayenge)
  onApp((e) => {
    if (e.type !== "dnd") return;
    changedAt = Date.now();
    applyDnd(Number(e.value), true);
    void push();
  });
}
