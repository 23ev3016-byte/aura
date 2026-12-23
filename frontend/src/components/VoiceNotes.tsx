import { useEffect, useRef, useState } from "react";
import { API, apiFetch, withToken } from "../lib/api";
import { holdMic } from "../lib/android";
import VoiceConsent from "./VoiceConsent";
import type { ConsentPerson } from "./VoiceConsent";


export type VoiceNote = { id: number; from: string; occasion: string; ai?: boolean };
type FullNote = {
  id: number;
  from_name: string;
  occasion: string;
  transcript: string | null;
  created_at: number;
  sent_at: number | null;
  play_count: number;
  is_ai?: number;
};

// Mood ke hisaab se: Aura tumhara mood dekh ke sahi note chunti hai
export const OCCASION_LABEL: Record<string, string> = {
  sad: "😢 When sad",
  motivation: "💪 Need motivation",
  stress: "😰 When stressed",
  homesick: "🏠 Missing home",
  celebrate: "🎉 To celebrate",
  morning: "🌅 Morning",
  night: "🌙 Night",
  anytime: "💜 Anytime",
};

// 1797000000 → "11 Dec"
function day(ts: number) {
  return new Date(ts * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function noteUrl(id: number) {
  return withToken(`${API}/api/voice-notes/${id}/audio`); // <audio> header nahi bhejta
}

const btn: React.CSSProperties = {
  padding: "8px 14px", borderRadius: 999, fontWeight: 700, border: "none", cursor: "pointer",
};
const input: React.CSSProperties = {
  padding: "8px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--card-2)", color: "var(--text)",
};

// 🎙️ Ghar walon ke voice notes: upload (WhatsApp wale) ya yahin record
export default function VoiceNotes({ people }: { people: string[] }) {
  const [notes, setNotes] = useState<FullNote[]>([]);
  const [from, setFrom] = useState("");
  const [occasion, setOccasion] = useState("anytime");
  const [file, setFile] = useState<Blob | null>(null);
  const [fileName, setFileName] = useState("");
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const [aiFrom, setAiFrom] = useState("Mummy");
  const [showAi, setShowAi] = useState(false);
  const realNotes = notes.filter((n) => !n.is_ai);
  const aiNotes = notes.filter((n) => n.is_ai);
  const [consent, setConsent] = useState<ConsentPerson[]>([]);
  const [consentKey, setConsentKey] = useState(0);
  const key = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
  const aiInUse = (n: FullNote) => consent.some((p) => key(p.person) === key(n.from_name) && p.in_use);

  async function load() {
    try {
      const r = await apiFetch(`${API}/api/voice-notes`);
      setNotes((await r.json()).notes ?? []);
    } catch {
      /* backend band ho toh list khaali */
    }
  }

  useEffect(() => {
    load();
  }, []);

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f);
    setFileName(f.name);
  }

  async function toggleRecord() {
    if (recording) {
      recRef.current?.stop();
      return;
    }
    const release = await holdMic();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => chunksRef.current.push(ev.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        release();
        setFile(new Blob(chunksRef.current, { type: "audio/webm" }));
        setFileName("recording.webm");
        setRecording(false);
      };
      recRef.current = rec;
      rec.start();
      setRecording(true);
    } catch (e) {
      release();
      setMsg("❌ No mic: " + (e instanceof Error ? e.message : String(e)));
    }
  }

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !from.trim()) return;
    setBusy(true);
    setMsg("⏳ Uploading and transcribing…");
    const fd = new FormData();
    fd.append("audio", file, fileName || "note.webm");
    fd.append("from_name", from.trim());
    fd.append("occasion", occasion);
    try {
      const r = await apiFetch(`${API}/api/voice-notes`, { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail ?? `Error ${r.status}`);
      setMsg(j.transcript ? `✅ Saved. Heard: "${j.transcript}"` : "✅ Saved (no transcript)");
      setFile(null);
      setFileName("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      load();
    } catch (err) {
      setMsg("❌ " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function remove(n: FullNote) {
    if (!window.confirm(`Delete this voice note from ${n.from_name}?`)) return;
    await apiFetch(`${API}/api/voice-notes/${n.id}`, { method: "DELETE" });
    load();
  }

  // 🤖 Colab se bani zip (mummy_ai_voice.zip) → AI clips
  async function importAi(e: React.ChangeEvent<HTMLInputElement>) {
    const z = e.target.files?.[0];
    if (!z) return;
    setBusy(true);
    setMsg("⏳ Importing AI clips…");
    const fd = new FormData();
    fd.append("zip", z, z.name);
    fd.append("from_name", aiFrom.trim() || "Mummy");
    try {
      const r = await apiFetch(`${API}/api/voice-notes/import-ai`, { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail ?? `Error ${r.status}`);
      setMsg(`✅ Imported ${j.added} AI clips (labelled 🤖)`);
      setShowAi(true);
      load();
      setConsentKey((k) => k + 1);
    } catch (err) {
      setMsg("❌ " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
      if (zipInputRef.current) zipInputRef.current.value = "";
    }
  }

  async function removeAllAi() {
    if (!window.confirm(`Delete all ${aiNotes.length} AI clips forever?`)) return;
    await apiFetch(`${API}/api/voice-notes/ai`, { method: "DELETE" });
    setMsg("🗑️ All AI clips deleted");
    load();
    setConsentKey((k) => k + 1);
  }

  function row(n: FullNote) {
    return (
      <div key={n.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: "1px solid var(--line)", flexWrap: "wrap" }}>
        <span style={{ flex: 1, minWidth: 220 }}>
          {n.is_ai ? (
            <span style={{ background: "#6366f1", color: "#fff", borderRadius: 6, padding: "1px 6px", fontSize: 11, marginRight: 6 }}>
              🤖 AI voice
            </span>
          ) : (
            !n.play_count && (
              <span style={{ background: "#ef4444", color: "#fff", borderRadius: 6, padding: "1px 6px", fontSize: 11, marginRight: 6 }}>
                NEW
              </span>
            )
          )}
          <b>{n.is_ai ? `like ${n.from_name}` : n.from_name}</b>{" "}
          <span style={{ opacity: 0.6, fontSize: 12 }}>
            {n.is_ai ? "" : `· ${day(n.sent_at ?? n.created_at)} `}· {OCCASION_LABEL[n.occasion] ?? n.occasion}
            {n.play_count ? ` · played ${n.play_count}x` : ""}
          </span>
          <br />
          <span style={{ opacity: 0.75, fontSize: 13 }}>{n.transcript ? `"${n.transcript}"` : "(no transcript)"}</span>
        </span>
        {n.is_ai && !aiInUse(n) ? (
          <span style={{ fontSize: 12, opacity: 0.7 }}>⏸ Off (no consent / switched off)</span>
        ) : (
        <audio
          controls
          src={noteUrl(n.id)}
          style={{ height: 32 }}
          preload="none"
          onPlay={() => {
            // Suna → "NEW" hatao
            if (!n.play_count) apiFetch(`${API}/api/voice-notes/${n.id}/played`, { method: "POST" }).then(load);
          }}
        />
        )}
        <button onClick={() => remove(n)} style={{ ...btn, background: "transparent", border: "1px solid var(--line)", color: "#f87171" }}>
          🗑️
        </button>
      </div>
    );
  }

  return (
    <div style={{ background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 16, marginTop: 12 }}>
      <b>🎙️ Voice notes</b>
      <span style={{ opacity: 0.6, fontSize: 12 }}> · Aura offers them at the right moment</span>

      {realNotes.map(row)}

      <form onSubmit={upload} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12, alignItems: "center" }}>
        <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="From (e.g. Mom)" list="aura-people" required style={{ ...input, flex: "1 1 140px" }} />
        <datalist id="aura-people">
          {people.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <select value={occasion} onChange={(e) => setOccasion(e.target.value)} style={input}>
          {Object.entries(OCCASION_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <label style={{ ...btn, background: "var(--chip)", color: "var(--text)" }}>
          📎 File
          <input ref={fileInputRef} type="file" accept="audio/*,.ogg,.opus,.m4a,.mp3,.webm,.wav" onChange={onFile} style={{ display: "none" }} />
        </label>
        <button type="button" onClick={toggleRecord} style={{ ...btn, background: recording ? "#ef4444" : "var(--chip)", color: "var(--text)" }}>
          {recording ? "⏹ Stop" : "🎙️ Record"}
        </button>
        <button type="submit" disabled={!file || busy} style={{ ...btn, background: file ? "var(--accent)" : "var(--chip)", color: "#111" }}>
          {busy ? "⏳..." : "⬆ Save"}
        </button>
      </form>
      <div style={{ fontSize: 12, opacity: 0.6, marginTop: 6 }}>
        {fileName ? `Selected: ${fileName}` : "From WhatsApp: download the voice note, then pick it with 📎 File."}
      </div>

      {/* 🤖 AI aawaz: sirf tumhare liye, kabhi call/share mein nahi */}
      <div style={{ marginTop: 16, paddingTop: 12, borderTop: "1px dashed #3a3a48" }}>
        <b>🤖 AI family voice</b>
        <span style={{ opacity: 0.6, fontSize: 12 }}> · AI-made, not real recordings · only for you</span>
        <VoiceConsent onChange={setConsent} reloadKey={consentKey} />
        <div style={{ fontSize: 12, opacity: 0.6, marginTop: 8 }}>
          Short clips you play when you want them.
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8, alignItems: "center" }}>
          {aiNotes.length > 0 && (
            <button onClick={() => setShowAi(!showAi)} style={{ ...btn, background: "var(--chip)", color: "var(--text)" }}>
              {showAi ? "▲ Hide" : `▼ ${aiNotes.length} clips`}
            </button>
          )}
          <input value={aiFrom} onChange={(e) => setAiFrom(e.target.value)} placeholder="Whose voice?" list="aura-people" style={{ ...input, width: 120 }} />
          <label style={{ ...btn, background: "#6366f1", color: "#fff", opacity: busy ? 0.5 : 1 }}>
            📦 Import zip
            <input ref={zipInputRef} type="file" accept=".zip" onChange={importAi} disabled={busy} style={{ display: "none" }} />
          </label>
          {aiNotes.length > 0 && (
            <button onClick={removeAllAi} style={{ ...btn, background: "transparent", border: "1px solid #7f1d1d", color: "#f87171" }}>
              🗑️ Delete all AI clips
            </button>
          )}
        </div>
        {showAi && aiNotes.map(row)}
      </div>
      {msg && <p style={{ margin: "8px 0 0" }}>{msg}</p>}
    </div>
  );
}
