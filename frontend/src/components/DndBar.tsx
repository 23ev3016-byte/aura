import { useState } from "react";
import Icon from "./Icon";
import { setDnd, untilText, useDnd } from "../lib/dnd";

const CHOICES: [number, string][] = [[30, "30 min"], [60, "1 hour"], [120, "2 hours"], [-1, "Until I turn it off"]];

// 🔕 Chalu ho toh har screen par dikhe (warna lagega Aura kharab hai)
export function DndBar() {
  const until = useDnd();
  if (!until) return null;
  return (
    <div className="card-row" role="status">
      <span className="link-ico"><Icon name="moon" /></span>
      <span className="card-text"><b>Do not disturb {untilText(until)}</b><small>Aura is silent and not listening. Songs you start still play.</small></span>
      <button className="pill on" onClick={() => setDnd(0)}>Turn off</button>
    </div>
  );
}

export function DndPicker() {
  const until = useDnd();
  const [open, setOpen] = useState(false);
  if (until) return null;
  return (
    <div className="pills dnd-pick">
      <button className="pill" onClick={() => setOpen(!open)} aria-expanded={open}><Icon name="moon" size={18} /> Do not disturb</button>
      {open && CHOICES.map(([m, label]) => <button key={m} className="pill" onClick={() => { setDnd(m); setOpen(false); }}>{label}</button>)}
    </div>
  );
}
