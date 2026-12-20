import { useEffect, useState } from "react";
import { API, apiFetch } from "../lib/api";

type Kind = "morning" | "night";
type Status = { slot: Kind | null; suggest: Kind | null; quiet: boolean; night_theme: boolean };
type Loc = { lat: number; lon: number; at: number };

const LOC_KEY = "aura_loc";
const LOC_MAX_AGE = 7 * 86400000; // 7 din purani location chalegi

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

const NIGHT_CSS = `
html.aura-night body { filter: brightness(0.78) sepia(0.22); transition: filter 1.5s; }
html body { transition: filter 1.5s; }
`;

const COPY: Record<Kind, { icon: string; title: string; sub: string; btn: string; bg: string }> = {
  morning: {
    icon: "🌅", title: "Good morning!", btn: "☀️ Briefing suno",
    sub: "Mausam, aaj ka plan, top khabrein, Mummy ka good morning aur fresh gaane",
    bg: "linear-gradient(135deg,#f59e0b33,#f472b633)",
  },
  night: {
    icon: "🌙", title: "Good night!", btn: "🌙 Night mode shuru karo",
    sub: "Din kaisa gaya, kal ka plan, Mummy ka good night aur sleep music (apne aap band)",
    bg: "linear-gradient(135deg,#6366f133,#0ea5e922)",
  },
};

// 🌅/🌙 Subah-raat ka card + hamesha wale chhote buttons + raat ki dim theme
export default function DailyCard({ onStart }: { onStart: (kind: Kind, lat?: number, lon?: number) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const r = await apiFetch(`${API}/api/daily/status`);
      setStatus(await r.json());
    } catch {
      /* backend band → card nahi */
    }
  }

  useEffect(() => {
    load();
    const t = window.setInterval(load, 2 * 60000);
    return () => window.clearInterval(t);
  }, []);

  // 🌙 Raat 10 se subah 6: screen dim
  useEffect(() => {
    document.documentElement.classList.toggle("aura-night", !!status?.night_theme);
  }, [status?.night_theme]);

  async function start(kind: Kind) {
    setBusy(true);
    const loc = await getLocation();
    setBusy(false);
    setStatus((s) => (s ? { ...s, suggest: null } : s)); // card hatao (backend bhi "ho gaya" maan lega)
    onStart(kind, loc?.lat, loc?.lon);
  }

  async function skip(kind: Kind) {
    setStatus((s) => (s ? { ...s, suggest: null } : s));
    await apiFetch(`${API}/api/daily/${kind}/skip`, { method: "POST" }).catch(() => {});
  }

  const small: React.CSSProperties = {
    padding: "6px 14px", borderRadius: 999, border: "1px solid var(--line)", background: "var(--card)",
    color: "var(--text)", cursor: "pointer", fontWeight: 700, fontSize: 13,
  };
  const s = status?.suggest;

  return (
    <>
      <style>{NIGHT_CSS}</style>
      {s && (
        <div
          style={{
            maxWidth: 760, margin: "18px auto 0", padding: 18, borderRadius: 16, textAlign: "left",
            background: COPY[s].bg, border: "1px solid var(--line)", display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: 40 }}>{COPY[s].icon}</span>
          <span style={{ flex: "1 1 260px" }}>
            <b style={{ fontSize: 20 }}>{COPY[s].title}</b>
            <br />
            <span style={{ opacity: 0.8, fontSize: 14 }}>{COPY[s].sub}</span>
          </span>
          <button
            onClick={() => start(s)}
            disabled={busy}
            style={{ ...small, padding: "12px 20px", fontSize: 15, border: "none", background: "linear-gradient(90deg,var(--accent),var(--accent-2))", color: "#fff" }}
          >
            {busy ? "📍 Location..." : COPY[s].btn}
          </button>
          <button onClick={() => skip(s)} style={small}>
            Abhi nahi
          </button>
        </div>
      )}
      <div style={{ marginTop: 10, display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
        <button onClick={() => start("morning")} disabled={busy} style={small}>
          🌅 Good morning
        </button>
        <button onClick={() => start("night")} disabled={busy} style={small}>
          🌙 Good night
        </button>
        {status?.quiet && <span style={{ fontSize: 12, opacity: 0.6, alignSelf: "center" }}>🔕 Do-not-disturb (11 PM – 6 AM)</span>}
      </div>
    </>
  );
}
