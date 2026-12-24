// ⏰ Reminders: page khula ho toh yahin card + aawaz; Android app band ho toh phone ka alarm (ReminderReceiver.java)
import { useEffect, useRef, useState } from "react";
import { API, apiFetch, errorText } from "./api";
import { tellApp } from "./android";
import { isDnd } from "./dnd";
import { speak } from "./djVoice";

export type Repeat = "none" | "daily" | "weekdays" | "weekly";
export type Reminder = { id: number; text: string; at: number; repeat: Repeat }; // at = epoch sec
const EVENT = "aura-reminders";
export const remindersChanged = () => window.dispatchEvent(new Event(EVENT));

/** Jinka waqt ho gaya. */
export const dueNow = (list: Reminder[], nowMs: number) => list.filter((r) => r.at * 1000 <= nowMs);
/** Date → "2026-12-25T08:00" (input type=datetime-local) */
export function localInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function whenText(at: number, now = new Date()): string {
  const d = new Date(at * 1000);
  const days = Math.round((new Date(d.toDateString()).getTime() - new Date(now.toDateString()).getTime()) / 86400000);
  const day = days === 0 ? "Today" : days === 1 ? "Tomorrow" : d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  return `${day}, ${d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`;
}

const json = (body: object) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export async function addReminder(body: { text: string; when?: string; in_minutes?: number; repeat?: Repeat }) {
  const r = await apiFetch(`${API}/api/reminders`, json(body));
  if (!r.ok) throw new Error(await errorText(r, "Couldn't save"));
  if (typeof Notification !== "undefined" && Notification.permission === "default") Notification.requestPermission().catch(() => {});
  remindersChanged();
}
export async function deleteReminder(id: number) {
  await apiFetch(`${API}/api/reminders/${id}`, { method: "DELETE" });
  remindersChanged();
}

export function useReminders() {
  const [list, setList] = useState<Reminder[]>([]);
  const [due, setDue] = useState<Reminder[]>([]);
  const rang = useRef(new Set<string>());
  const listRef = useRef(list);
  useEffect(() => { listRef.current = list; }, [list]);
  useEffect(() => {
    const load = () => apiFetch(`${API}/api/reminders`).then((r) => (r.ok ? r.json() : Promise.reject(new Error()))).then((j) => setList(j.reminders)).catch(() => {});
    const changed = () => load().then(() => tellApp("reminders"));
    const check = () => {
      const now = dueNow(listRef.current, Date.now());
      setDue((old) => (old.length === now.length && old.every((r, i) => r.id === now[i].id && r.at === now[i].at) ? old : now));
      for (const r of now) {
        const key = `${r.id}:${r.at}`;
        if (rang.current.has(key)) continue;
        rang.current.add(key);
        if (Date.now() - r.at * 1000 > 5 * 60000) continue; // purana: card kaafi hai
        if (document.hidden && typeof Notification !== "undefined" && Notification.permission === "granted") new Notification("Reminder", { body: r.text, tag: key, silent: isDnd() });
        void speak(`Reminder: ${r.text}`); // 🔕 DND / mute mein khud chup rehta hai
      }
    };
    changed();
    const poll = window.setInterval(load, 60000);
    const tick = window.setInterval(check, 5000);
    window.addEventListener(EVENT, changed);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
      window.removeEventListener(EVENT, changed);
    };
  }, []);
  async function finish(r: Reminder, againIn = 0) {
    setList((l) => l.filter((x) => x !== r));
    setDue((l) => l.filter((x) => x !== r));
    await apiFetch(`${API}/api/reminders/${r.id}/done`, json({ at: r.at })).catch(() => {});
    if (againIn) await addReminder({ text: r.text, in_minutes: againIn }).catch(() => {});
    remindersChanged();
  }
  return { list, due, finish };
}
