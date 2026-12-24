import { useState } from "react";
import Icon from "./Icon";
import { addReminder, deleteReminder, localInput, whenText } from "../lib/reminders";
import type { Reminder, Repeat } from "../lib/reminders";
import { inAndroidApp } from "../lib/android";

const REPEAT: Record<Repeat, string> = { none: "Once", daily: "Every day", weekdays: "Monday to Friday", weekly: "Every week" };

// ⏰ Waqt ho gaya: har screen par
export function ReminderAlert({ due, onDone }: { due: Reminder[]; onDone: (r: Reminder, againIn?: number) => void }) {
  return due.map((r) => (
    <div key={`${r.id}:${r.at}`} className="card-row" role="alert">
      <span className="link-ico"><Icon name="clock" /></span>
      <span className="card-text"><b>{r.text}</b><small>{whenText(r.at)}</small></span>
      <button className="pill" onClick={() => onDone(r, 10)}>In 10 min</button>
      <button className="pill on" onClick={() => onDone(r)}>Done</button>
    </div>
  ));
}

const nextHour = () => {
  const d = new Date(Date.now() + 3600000);
  d.setMinutes(0, 0, 0);
  return localInput(d);
};

export function RemindersPage({ list }: { list: Reminder[] }) {
  const [text, setText] = useState("");
  const [when, setWhen] = useState(nextHour);
  const [repeat, setRepeat] = useState<Repeat>("none");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      await addReminder({ text, when, repeat });
      setText("");
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page">
      <p className="dim">Or just tell Aura: "remind me to take my medicine at 8 tomorrow".</p>
      <form className="msg-form" onSubmit={save}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="What should I remind you about?" aria-label="Reminder" maxLength={200} />
        <div className="rem-when">
          <input type="datetime-local" value={when} min={localInput(new Date())} onChange={(e) => setWhen(e.target.value)} aria-label="When" />
          <select value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)} aria-label="Repeat">
            {Object.entries(REPEAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <button className="pill on" disabled={busy || !text.trim() || !when}>Add reminder</button>
        {err && <p className="pl-err" role="alert">{err}</p>}
      </form>
      {list.length ? (
        <ul className="rem-list">
          {list.map((r) => (
            <li key={r.id} className="card-row">
              <span className="card-text"><b>{r.text}</b><small>{whenText(r.at)}{r.repeat !== "none" && ` · ${REPEAT[r.repeat]}`}</small></span>
              <button className="pl-btn" onClick={() => deleteReminder(r.id)} aria-label={`Delete ${r.text}`}><Icon name="close" size={18} /></button>
            </li>
          ))}
        </ul>
      ) : <div className="empty"><b>No reminders</b><span>Add one above, or ask Aura.</span></div>}
      {!inAndroidApp && <p className="dim">In a browser, Aura can remind you only while this page is open. The Android app reminds you even when it is closed.</p>}
    </div>
  );
}
