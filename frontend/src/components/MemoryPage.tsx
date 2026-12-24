import { useEffect, useState } from "react";
import { API, apiFetch, setToken } from "../lib/api";
import MoodHistory from "./MoodHistory";
import FaceIdCard from "./FaceIdCard";
import { forgetAll as forgetFaces } from "../lib/faceId";
import { forgetRest } from "../lib/moodGroup";
import { forgetMyFace } from "../lib/myFace";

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
  profile: "🙋 About you",
  people: "👨‍👩‍👦 Your people",
  likes: "💜 Likes",
  dislikes: "🙅 Dislikes",
  stories: "🤫 Stories about people",
  goals: "🎯 Goals",
  events: "📅 Important dates",
  other: "📝 Other",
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
const smallBtn: React.CSSProperties = {
  background: "transparent", border: "1px solid var(--line)", color: "var(--text)",
  borderRadius: 8, padding: "2px 8px", cursor: "pointer", flexShrink: 0,
};
const delBtn: React.CSSProperties = { ...smallBtn, color: "#f87171" };
const input: React.CSSProperties = {
  padding: "8px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--card)", color: "var(--text)",
};

// ✍️ Nayi yaad / yaad sudhaaro — dono ek hi form
function FactForm({
  initial, onSave, onCancel, saveLabel,
}: {
  initial?: Fact;
  onSave: (f: { content: string; category: string; due_date: string }) => Promise<boolean>;
  onCancel?: () => void;
  saveLabel: string;
}) {
  const [content, setContent] = useState(initial?.content ?? "");
  const [category, setCategory] = useState(initial?.category ?? "profile");
  const [date, setDate] = useState(initial?.due_date ?? "");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim()) return;
    setBusy(true);
    const ok = await onSave({ content: content.trim(), category, due_date: category === "events" ? date : "" });
    setBusy(false);
    if (ok && !initial) {
      setContent("");
      setDate("");
    }
  }

  return (
    <form onSubmit={submit} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8, width: "100%" }}>
      <select value={category} onChange={(e) => setCategory(e.target.value)} style={input} aria-label="Category">
        {Object.entries(CATEGORY).map(([k, v]) => (
          <option key={k} value={k}>{v}</option>
        ))}
      </select>
      <input
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder="e.g. I love old Kishore Kumar songs"
        style={{ ...input, flex: "1 1 240px" }}
        aria-label="Memory"
      />
      {category === "events" && (
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={input} aria-label="Date" />
      )}
      <button type="submit" disabled={busy || !content.trim()} className="chip">{busy ? "⏳" : saveLabel}</button>
      {onCancel && <button type="button" onClick={onCancel} className="chip">Cancel</button>}
    </form>
  );
}

const SHOW = 4; // lambi list mein pehle itne

// 🧠 Aura tumhare baare mein kya jaanti hai: dekho, jodo, sudhaaro, mitao
export default function MemoryPage({ accountId = 0, myName = "" }: { accountId?: number; myName?: string }) {
  const [facts, setFacts] = useState<Fact[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [favs, setFavs] = useState<FavSong[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  // 📱 Lambi list: pehle thode, "aur dikhao" par sab
  const [allSessions, setAllSessions] = useState(false);
  const [allFavs, setAllFavs] = useState(false);
  // 🎟️ Roz ki limit (owner par limit nahi → null)
  const [usage, setUsage] = useState<[string, number, number][] | null>(null);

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
      const u: Record<string, { used: number; limit: number | null }> = await apiFetch(`${API}/api/usage`)
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({}));
      const rows = Object.entries(u).filter(([, v]) => v.limit !== null).map(([k, v]) => [k, v.used, v.limit as number] as [string, number, number]);
      setUsage(rows.length ? rows : null);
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
    if (!window.confirm(`Forget this?\n\n"${label}"`)) return;
    const res = await apiFetch(`${API}/api/${kind}/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(`Couldn't delete (${res.status})`);
      return;
    }
    if (kind === "memory") setFacts((prev) => prev.filter((x) => x.id !== id));
    else setSessions((prev) => prev.filter((x) => x.id !== id));
  }

  async function save(id: number | null, f: { content: string; category: string; due_date: string }): Promise<boolean> {
    setError(null);
    const res = await apiFetch(`${API}/api/memory${id ? `/${id}` : ""}`, {
      method: id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(f),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setError(j.detail ?? `Couldn't save (${res.status})`);
      return false;
    }
    setEditing(null);
    setAdding(false);
    setNotice(id ? "✏️ Updated" : "✅ Remembered");
    await load();
    return true;
  }

  // ⬇️ Apna saara data ek JSON file mein
  async function download() {
    const res = await apiFetch(`${API}/api/privacy/export`);
    if (!res.ok) {
      setError(`Download failed (${res.status})`);
      return;
    }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `aura-data-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // 🧹 Sab bhool jao (do baar poochh ke)
  async function forgetAll() {
    if (!window.confirm("Aura will forget all memories, past chats, song history and faces on this device.\n\nContacts and voice notes stay.\n\nContinue?")) return;
    if (!window.confirm("Sure? This can't be undone. (Download your data first if you like.)")) return;
    const res = await apiFetch(`${API}/api/privacy/forget-all?confirm=haan`, { method: "POST" });
    if (!res.ok) {
      setError(`Failed (${res.status})`);
      return;
    }
    forgetFaces(accountId); // 🙂 is device ke chehre bhi
    forgetRest(accountId); // 🎯 normal chehra bhi
    forgetMyFace(accountId); // 🎭
    setNotice("🧹 All forgotten. Fresh start!");
    await load();
  }

  // 🗑️ Poora account delete (yaadein, contacts, voice notes, sab) → login screen
  async function deleteAccount() {
    if (!window.confirm("This deletes your WHOLE Aura account: memories, chats, songs, contacts, voice notes, settings.\n\nContinue?")) return;
    const typed = window.prompt('Type "delete" to confirm:');
    if ((typed ?? "").trim().toLowerCase() !== "delete") return;
    const res = await apiFetch(`${API}/api/privacy/delete-account?confirm=delete`, { method: "POST" });
    if (!res.ok) {
      setError(`Couldn't delete (${res.status})`);
      return;
    }
    forgetFaces(accountId); // 🙂 is device ke chehre bhi
    forgetRest(accountId); // 🎯 normal chehra bhi
    forgetMyFace(accountId); // 🎭
    setToken(null);
    window.location.reload();
  }

  const grouped = Object.keys(CATEGORY)
    .map((cat) => ({ cat, items: facts.filter((f) => f.category === cat) }))
    .filter((g) => g.items.length);

  return (
    <section style={{ maxWidth: 760, margin: "24px auto 0", textAlign: "left" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0 }}>🧠 Memories</h3>
        <button onClick={load} style={smallBtn}>↻ Refresh</button>
      </div>

      {error && <p style={{ color: "tomato" }}>❌ {error}</p>}
      {notice && <p style={{ color: "var(--accent-2)" }}>{notice}</p>}
      {loading && <p style={{ opacity: 0.6 }}>⏳ Loading…</p>}

      <div style={card}>
        <MoodHistory />
      </div>

      <div style={card}>
        <FaceIdCard accountId={accountId} myName={myName} />
      </div>

      {/* 1) Pakki baatein */}
      <div style={card}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <b>What Aura knows ({facts.length})</b>
          {!adding && (
            <button className="chip" style={{ marginLeft: "auto" }} onClick={() => setAdding(true)}>➕ Add</button>
          )}
        </div>
        {adding && <FactForm saveLabel="Remember" onSave={(f) => save(null, f)} onCancel={() => setAdding(false)} />}
        {!facts.length && !loading && !adding && <p style={{ opacity: 0.6 }}>Nothing yet. Talk to Aura or add one 🙂</p>}
        {grouped.map((g) => (
          <div key={g.cat} style={{ marginTop: 10 }}>
            <div style={{ fontSize: 13, opacity: 0.7 }}>{CATEGORY[g.cat]}</div>
            {g.items.map((f) =>
              editing === f.id ? (
                <div key={f.id} style={row}>
                  <FactForm initial={f} saveLabel="Save" onSave={(v) => save(f.id, v)} onCancel={() => setEditing(null)} />
                </div>
              ) : (
                <div key={f.id} style={row}>
                  <span style={{ flex: 1 }}>
                    {f.content}
                    {f.due_date && (
                      <span style={{ opacity: 0.6, fontSize: 12 }}>
                        {" "}· 📅 {f.due_date}
                        {f.checked_in_at ? " · ✅ checked in" : ""}
                      </span>
                    )}
                  </span>
                  <button style={smallBtn} onClick={() => setEditing(f.id)} title="Edit">✏️</button>
                  <button style={delBtn} onClick={() => remove("memory", f.id, f.content)} title="Forget">🗑️</button>
                </div>
              ),
            )}
          </div>
        ))}
      </div>

      {/* 2) Purani baatcheet */}
      <div style={card}>
        <b>Past chats ({sessions.length})</b>
        <span style={{ opacity: 0.6, fontSize: 12 }}> · added ~10 min after a chat ends</span>
        {!sessions.length && !loading && <p style={{ opacity: 0.6 }}>No saved chats yet.</p>}
        {(allSessions ? sessions : sessions.slice(0, SHOW)).map((s) => (
          <div key={s.id} style={row}>
            <span style={{ flex: 1 }}>
              <span style={{ opacity: 0.6, fontSize: 12 }}>
                {when(s.started_at)} · {s.source === "live" ? "🎙️ Live" : "💬 Chat"}
                {s.mood ? ` · ${s.mood}` : ""}
              </span>
              <br />
              {s.summary}
            </span>
            <button style={delBtn} onClick={() => remove("sessions", s.id, s.summary)} title="Forget">🗑️</button>
          </div>
        ))}
        {sessions.length > SHOW && (
          <button className="chip more-btn" onClick={() => setAllSessions(!allSessions)}>
            {allSessions ? "▲ Show less" : `▼ Show more (${sessions.length - SHOW})`}
          </button>
        )}
      </div>

      {/* 3) Favourite gaane */}
      <div style={card}>
        <b>Favourite songs ({favs.length})</b>
        <span style={{ opacity: 0.6, fontSize: 12 }}> · played in full or ❤️</span>
        {!favs.length && !loading && <p style={{ opacity: 0.6 }}>Finish a song and it shows up here 🎵</p>}
        {(allFavs ? favs : favs.slice(0, SHOW)).map((s) => (
          <div key={s.videoId} style={row}>
            <span>
              🎵 {s.title}
              <span style={{ opacity: 0.6, fontSize: 12 }}> · {s.fullListens}x</span>
            </span>
          </div>
        ))}
        {favs.length > SHOW && (
          <button className="chip more-btn" onClick={() => setAllFavs(!allFavs)}>
            {allFavs ? "▲ Show less" : `▼ Show more (${favs.length - SHOW})`}
          </button>
        )}
      </div>

      {/* 4) 🔒 Privacy — sach-sach */}
      <div style={card}>
        <b>🔒 Your data, your control</b>
        <ul style={{ margin: "8px 0", paddingLeft: 18, fontSize: 13, opacity: 0.85, lineHeight: 1.6 }}>
          <li>Memories, chats, songs, contacts and voice notes are stored on Aura's server, in your account only.</li>
          <li>To reply, Aura sends your words and some memories to <b>Google Gemini</b>; mic audio and web searches go to <b>Groq</b>, which also answers when Gemini is busy. If her main voice (Gemini) is down, the text she speaks goes to <b>Sarvam AI</b>.
          </li>
          <li>WhatsApp messages you connect or paste are kept for 7 days, and go to Gemini only when you ask about them or she tells you about a new one.</li>
          <li>Aura uses Gemini's free plan for now, so Google may use what you say to improve its products. Don't share anything you must keep secret.</li>
          <li>Phone numbers never go to Gemini. Wake-word audio never leaves Aura's server.</li>
        </ul>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="chip" onClick={download}>⬇️ Download my data</button>
          <button className="chip" onClick={forgetAll} style={{ color: "#f87171" }}>🧹 Forget everything</button>
          <button className="chip" onClick={deleteAccount} style={{ color: "#f87171" }}>🗑️ Delete account</button>
        </div>
        {usage && (
          <p style={{ fontSize: 12, opacity: 0.7, margin: "10px 0 0" }}>
            🎟️ Today's use (daily limits):{" "}
            {usage.map(([k, u, l]) => `${k} ${u}/${l}`).join(" · ")}
          </p>
        )}
      </div>
    </section>
  );
}
