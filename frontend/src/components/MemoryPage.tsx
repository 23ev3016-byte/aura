import { useEffect, useState } from "react";
import { API, apiFetch } from "../lib/api";


type Fact = {
  id: number;
  category: string;
  content: string;
  updated_at: number;
  due_date: string | null;
  checked_in_at: number | null;
};
type Session = { id: number; source: string; started_at: number; summary: string; mood: string | null; topics: string | null };
type FavSong = { videoId: string; title: string; channel: string | null; fullListens: number };

const CATEGORY: Record<string, string> = {
  profile: "🙋 Tumhare baare mein",
  people: "👨‍👩‍👦 Tumhare apne log",
  likes: "💜 Pasand",
  dislikes: "🙅 Napasand",
  goals: "🎯 Goals / sapne",
  events: "📅 Zaroori din",
  other: "📝 Aur baatein",
};

// 1796919000 → "10 Dec, 09:52 PM"
function when(ts: number) {
  return new Date(ts * 1000).toLocaleString("en-IN", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

const card: React.CSSProperties = {
  background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 16, marginTop: 12,
};
const row: React.CSSProperties = {
  display: "flex", alignItems: "flex-start", gap: 10, padding: "8px 0", borderTop: "1px solid var(--line)",
};
const delBtn: React.CSSProperties = {
  marginLeft: "auto", background: "transparent", border: "1px solid var(--line)", color: "#f87171",
  borderRadius: 8, padding: "2px 8px", cursor: "pointer", flexShrink: 0,
};

// 🧠 Aura tumhare baare mein kya jaanti hai: dekho aur jo chaaho delete karo
export default function MemoryPage() {
  const [facts, setFacts] = useState<Fact[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [favs, setFavs] = useState<FavSong[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [f, s, p] = await Promise.all([
        apiFetch(`${API}/api/memory`).then((r) => r.json()),
        apiFetch(`${API}/api/sessions`).then((r) => r.json()),
        apiFetch(`${API}/api/plays/favourites`).then((r) => r.json()),
      ]);
      setFacts(f.facts ?? []);
      setSessions(s.sessions ?? []);
      setFavs(p.songs ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function remove(kind: "memory" | "sessions", id: number, label: string) {
    if (!window.confirm(`Ye bhula dein?\n\n"${label}"`)) return;
    const res = await apiFetch(`${API}/api/${kind}/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(`Delete nahi hua (${res.status})`);
      return;
    }
    if (kind === "memory") setFacts((prev) => prev.filter((x) => x.id !== id));
    else setSessions((prev) => prev.filter((x) => x.id !== id));
  }

  const grouped = Object.keys(CATEGORY)
    .map((cat) => ({ cat, items: facts.filter((f) => f.category === cat) }))
    .filter((g) => g.items.length);

  return (
    <section style={{ maxWidth: 760, margin: "24px auto 0", textAlign: "left" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <h3 style={{ margin: 0 }}>🧠 Aura ki yaadein</h3>
        <button onClick={load} style={{ ...delBtn, marginLeft: 0, color: "#ccc" }}>
          ↻ Refresh
        </button>
        <span style={{ opacity: 0.6, fontSize: 12 }}>🔒 Sab kuch sirf tumhare laptop par save hai</span>
      </div>

      {error && <p style={{ color: "tomato" }}>❌ {error}</p>}
      {loading && <p style={{ opacity: 0.6 }}>⏳ Yaadein aa rahi hain...</p>}

      {/* 1) Pakki baatein */}
      <div style={card}>
        <b>Jo Aura jaanti hai ({facts.length})</b>
        {!facts.length && !loading && <p style={{ opacity: 0.6 }}>Abhi kuch yaad nahi. Aura se baat karo 🙂</p>}
        {grouped.map((g) => (
          <div key={g.cat} style={{ marginTop: 10 }}>
            <div style={{ fontSize: 13, opacity: 0.7 }}>{CATEGORY[g.cat]}</div>
            {g.items.map((f) => (
              <div key={f.id} style={row}>
                <span>
                  {f.content}
                  {f.due_date && (
                    <span style={{ opacity: 0.6, fontSize: 12 }}>
                      {" "}· 📅 {f.due_date}
                      {f.checked_in_at ? " · ✅ poochh liya" : ""}
                    </span>
                  )}
                </span>
                <button style={delBtn} onClick={() => remove("memory", f.id, f.content)} title="Bhula do">
                  🗑️
                </button>
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* 2) Purani baatcheet */}
      <div style={card}>
        <b>Purani baatcheet ({sessions.length})</b>
        {!sessions.length && !loading && <p style={{ opacity: 0.6 }}>Abhi koi baatcheet save nahi hui.</p>}
        {sessions.map((s) => (
          <div key={s.id} style={row}>
            <span>
              <span style={{ opacity: 0.6, fontSize: 12 }}>
                {when(s.started_at)} · {s.source === "live" ? "🎙️ Live" : "💬 Chat"}
                {s.mood ? ` · ${s.mood}` : ""}
              </span>
              <br />
              {s.summary}
            </span>
            <button style={delBtn} onClick={() => remove("sessions", s.id, s.summary)} title="Bhula do">
              🗑️
            </button>
          </div>
        ))}
      </div>

      {/* 3) Favourite gaane */}
      <div style={card}>
        <b>Favourite gaane ({favs.length})</b>
        <span style={{ opacity: 0.6, fontSize: 12 }}> · jo tumne poore sune</span>
        {!favs.length && !loading && <p style={{ opacity: 0.6 }}>Koi gaana poora suno, wo yahan aayega 🎵</p>}
        {favs.map((s) => (
          <div key={s.videoId} style={row}>
            <span>
              🎵 {s.title}
              <span style={{ opacity: 0.6, fontSize: 12 }}> · {s.fullListens}x poora suna</span>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
