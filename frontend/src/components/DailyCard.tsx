import { useEffect, useRef, useState } from "react";
import { API, apiFetch } from "../lib/api";
import { syncDnd, useDnd } from "../lib/dnd";

type Kind = "morning" | "night";
type Settings = {
  tz: string;
  morning_time: string;
  night_time: string;
  auto_start: boolean;
  quiet_from: string;
  quiet_until: string;
};
type Status = {
  slot: Kind | null;
  suggest: Kind | null;
  auto: Kind | null; // ⏰ abhi apne aap shuru karna hai
  quiet: boolean;
  night_theme: boolean;
  dnd_until: number;
  settings: Settings;
};
type Loc = { lat: number; lon: number; at: number };

const LOC_KEY = "aura_loc";
const LOC_MAX_AGE = 7 * 86400000; // 7 din purani location chalegi
const POLL_MS = 60000; // har minute dekho: time ho gaya?

// 📍 Location (sirf mausam ke liye): pehle saved, warna browser se ek baar poochho
function getLocation(): Promise<Loc | null> {
  try {
    const saved = JSON.parse(localStorage.getItem(LOC_KEY) ?? "null") as Loc | null;
    if (saved && Date.now() - saved.at < LOC_MAX_AGE) return Promise.resolve(saved);
  } catch {
    /* localStorage na chale toh browser se le lo */
  }
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        // 2 decimal (~1 km) kaafi hai mausam ke liye
        const loc = { lat: +p.coords.latitude.toFixed(2), lon: +p.coords.longitude.toFixed(2), at: Date.now() };
        try {
          localStorage.setItem(LOC_KEY, JSON.stringify(loc));
        } catch {
          /* save na ho toh agli baar phir poochh lenge */
        }
        resolve(loc);
      },
      () => resolve(null), // mana kiya → mausam skip
      { timeout: 8000, maximumAge: 3600000 },
    );
  });
}

// Aaj ke din ek hi baar (auto-start / notification)
function onceToday(key: string): boolean {
  const k = `aura_${key}_${new Date().toDateString()}`;
  try {
    if (localStorage.getItem(k)) return false;
    localStorage.setItem(k, "1");
  } catch {
    /* localStorage na ho toh bhi chalne do */
  }
  return true;
}

const NIGHT_CSS = `
/* body par filter mat lagana: usse position:fixed (player, tabs) page ke ant mein chale jaate hain */
html.aura-night::after { content: ""; position: fixed; inset: 0; z-index: 9999; pointer-events: none; background: #d6cbbb; mix-blend-mode: multiply; }
`;

const COPY: Record<Kind, { icon: string; title: string; sub: string; btn: string; bg: string }> = {
  morning: {
    icon: "🌅", title: "Good morning!", btn: "☀️ Start my day",
    sub: "Weather, plan, news, a family hello, then music",
    bg: "linear-gradient(135deg,#f59e0b33,#f472b633)",
  },
  night: {
    icon: "🌙", title: "Good night!", btn: "🌙 Wind down",
    sub: "Day recap, tomorrow's plan, sleep music",
    bg: "linear-gradient(135deg,#6366f133,#0ea5e922)",
  },
};

const small: React.CSSProperties = {
  padding: "6px 14px", borderRadius: 999, border: "1px solid var(--line)", background: "var(--card)",
  color: "var(--text)", cursor: "pointer", fontWeight: 700, fontSize: 13,
};
const field: React.CSSProperties = {
  padding: "6px 10px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--card)", color: "var(--text)",
};

// ⚙️ Routine settings: subah/raat ka time, apne aap shuru, DND
function RoutineSettings({ initial, onSaved }: { initial: Settings; onSaved: () => void }) {
  const [s, setS] = useState(initial);
  const [msg, setMsg] = useState<string | null>(null);
  const set = (k: keyof Settings, v: string | boolean) => setS((p) => ({ ...p, [k]: v }));

  async function toggleAuto(on: boolean) {
    set("auto_start", on);
    // Tab chhupa ho tab notification ke liye permission (button click par hi poochh sakte hain)
    if (on && "Notification" in window && Notification.permission === "default") {
      await Notification.requestPermission().catch(() => {});
    }
  }

  async function save() {
    const r = await apiFetch(`${API}/api/daily/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(s),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setMsg("❌ " + (j.detail ?? `Couldn't save (${r.status})`));
    setMsg("✅ Saved");
    onSaved();
  }

  return (
    <div className="glass" style={{ maxWidth: 760, margin: "12px auto 0", padding: 16, textAlign: "left", fontSize: 14 }}>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}>
        <label>🌅 Morning <input type="time" value={s.morning_time} onChange={(e) => set("morning_time", e.target.value)} style={field} /></label>
        <label>🌙 Night <input type="time" value={s.night_time} onChange={(e) => set("night_time", e.target.value)} style={field} /></label>
        <label>🔕 DND <input type="time" value={s.quiet_from} onChange={(e) => set("quiet_from", e.target.value)} style={field} />
          {" "}to <input type="time" value={s.quiet_until} onChange={(e) => set("quiet_until", e.target.value)} style={field} /></label>
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12 }}>
        <input type="checkbox" checked={s.auto_start} onChange={(e) => toggleAuto(e.target.checked)} />
        ⏰ Auto-start at these times (opens the mic)
      </label>
      <p style={{ opacity: 0.65, fontSize: 12, margin: "8px 0" }}>
        Needs one tap on the page first; otherwise you get a card or notification. Time zone: {s.tz}
      </p>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button onClick={save} style={{ ...small, background: "var(--accent)", color: "#111", border: "none" }}>Save</button>
        {msg && <span>{msg}</span>}
      </div>
    </div>
  );
}

// 🌅/🌙 Subah-raat ka card + hamesha wale buttons + auto-start + raat ki dim theme
export default function DailyCard({
  onStart, liveBusy,
}: {
  onStart: (kind: Kind, lat?: number, lon?: number) => void;
  liveBusy: boolean; // Aura abhi baat kar rahi hai → beech mein briefing mat thopo
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const liveBusyRef = useRef(liveBusy);
  const onStartRef = useRef(onStart);
  useEffect(() => {
    liveBusyRef.current = liveBusy;
    onStartRef.current = onStart;
  });

  async function start(kind: Kind) {
    setBusy(true);
    const loc = await getLocation();
    setBusy(false);
    setStatus((s) => (s ? { ...s, suggest: null, auto: null } : s)); // card hatao (backend bhi "ho gaya" maan lega)
    onStartRef.current(kind, loc?.lat, loc?.lon);
  }

  // ⏰ Time ho gaya: page "jaga" hai → khud shuru; tab chhupa hai → notification; warna card hi kaafi
  function autoStart(kind: Kind) {
    if (liveBusyRef.current) return; // agle minute phir dekhenge
    const activated = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive ?? false;
    if (activated && !document.hidden) {
      if (onceToday(`auto_${kind}`)) start(kind);
      return;
    }
    if (document.hidden && "Notification" in window && Notification.permission === "granted" && onceToday(`notify_${kind}`)) {
      const n = new Notification(`${COPY[kind].icon} ${COPY[kind].title}`, { body: "Tap for your briefing", tag: `aura-${kind}` });
      n.onclick = () => {
        window.focus();
        n.close();
        start(kind);
      };
    }
  }

  async function load() {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const r = await apiFetch(`${API}/api/daily/status?tz=${encodeURIComponent(tz)}`);
      if (!r.ok) return;
      const s: Status = await r.json();
      setStatus(s);
      syncDnd(s.dnd_until ?? 0);
      if (s.auto) autoStart(s.auto);
    } catch {
      /* backend band → card nahi */
    }
  }

  useEffect(() => {
    // pehli baar thoda ruk ke (setState effect ke andar seedha nahi)
    const first = window.setTimeout(load, 0);
    const t = window.setInterval(load, POLL_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 🌙 Raat / DND: screen dim
  useEffect(() => {
    document.documentElement.classList.toggle("aura-night", !!status?.night_theme);
  }, [status?.night_theme]);

  async function skip(kind: Kind) {
    setStatus((s) => (s ? { ...s, suggest: null, auto: null } : s));
    await apiFetch(`${API}/api/daily/${kind}/skip`, { method: "POST" }).catch(() => {});
  }

  const dnd = useDnd(); // uska apna bar upar dikhta hai
  const s = status?.suggest;

  return (
    <>
      <style>{NIGHT_CSS}</style>
      {s && (
        <div
          style={{
            margin: "18px 0 0", padding: 18, borderRadius: 16, textAlign: "left",
            background: COPY[s].bg, border: "1px solid var(--line)", display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: 40 }}>{COPY[s].icon}</span>
          <span style={{ flex: "1 1 260px" }}>
            <b style={{ fontSize: 20 }}>{COPY[s].title}</b>
            <br />
            <span style={{ opacity: 0.8, fontSize: 14 }}>
              {status?.auto ? "⏰ It's time. " : ""}
              {COPY[s].sub}
            </span>
          </span>
          <button
            onClick={() => start(s)}
            disabled={busy}
            style={{ ...small, padding: "12px 20px", fontSize: 15, border: "none", background: "linear-gradient(90deg,var(--accent),var(--accent-2))", color: "#fff" }}
          >
            {busy ? "📍 Location..." : COPY[s].btn}
          </button>
          <button onClick={() => skip(s)} style={small}>
            Not now
          </button>
        </div>
      )}
      <div style={{ marginTop: 10, display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
        <button onClick={() => start("morning")} disabled={busy} style={small}>🌅 Good morning</button>
        <button onClick={() => start("night")} disabled={busy} style={small}>🌙 Good night</button>
        {status && (
          <button onClick={() => setShowSettings((v) => !v)} style={small} aria-expanded={showSettings}>⚙️ Routine</button>
        )}
        {status?.quiet && !dnd && (
          <span style={{ fontSize: 12, opacity: 0.6, alignSelf: "center" }}>
            🔕 Do-not-disturb ({status.settings.quiet_from} – {status.settings.quiet_until})
          </span>
        )}
      </div>
      {showSettings && status && (
        <RoutineSettings
          initial={status.settings}
          onSaved={() => {
            setShowSettings(false);
            load();
          }}
        />
      )}
    </>
  );
}
