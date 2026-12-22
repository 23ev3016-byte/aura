import Icon from "./Icon";
import type { IconName } from "./Icon";
import AuraOrb from "./AuraOrb";
import type { OrbState } from "./AuraOrb";
import { tabOf } from "../lib/pages";
import type { Page } from "../lib/pages";

const TABS: { id: Page; icon: IconName; label: string }[] = [
  { id: "home", icon: "home", label: "Home" },
  { id: "search", icon: "search", label: "Search" },
  { id: "live", icon: "aura", label: "Aura" },
  { id: "library", icon: "library", label: "Library" },
  { id: "more", icon: "more", label: "More" },
];
const SIDE: { id: Page; icon: IconName; label: string }[] = [
  { id: "news", icon: "news", label: "News" },
  { id: "log", icon: "family", label: "Family" },
  { id: "yaadein", icon: "memory", label: "Memories" },
  { id: "journey", icon: "journey", label: "Mood journey" },
];

// 🧭 Phone: neeche 5 tab · Laptop: left mein sidebar
export default function AppNav({ page, orb, newNotes, onGoto }: { page: Page; orb: OrbState; newNotes: number; onGoto: (p: Page) => void }) {
  const tab = tabOf(page);
  const item = (t: (typeof TABS)[number], on: boolean) => (
    <button key={t.id} className={on ? "on" : ""} aria-current={on ? "page" : undefined} onClick={() => onGoto(t.id)}>
      <Icon name={t.icon} size={24} /><span>{t.label}</span>
      {newNotes > 0 && (t.id === "log" || t.id === "more") && <i className="nav-badge" aria-label={`${newNotes} new voice notes`}>{newNotes}</i>}
    </button>
  );
  return (
    <nav className="nav" aria-label="Main">
      <div className="nav-brand"><AuraOrb state={orb} size={34} onClick={() => onGoto("live")} /><b>Aura</b></div>
      <div className="nav-main">{TABS.map((t) => item(t, t.id === tab))}</div>
      <div className="nav-side">{SIDE.map((t) => item(t, t.id === page))}</div>
    </nav>
  );
}
