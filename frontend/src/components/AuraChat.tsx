import { useRef, useState } from "react";
import type { Emotion } from "../lib/emotionModel";
import type { Song } from "./MusicPlayer";
import type { Contact } from "./HomePanel";
import type { VoiceNote } from "./VoiceNotes";
import type { NewsResult } from "./NewsPanel";
import type { JourneyPlan } from "../lib/journey";
import { API, apiFetch, errorText } from "../lib/api";


export type ChatResult = {
  reply: string;
  language: string;
  mood: Emotion;
  song_query: string;
  crisis: boolean;
  helpline?: string;
  model?: string;
  song?: Song; // backend ka chuna hua gaana
  play_id?: number;
  call?: Contact; // "Mummy ko call karo" → call card
  voice_note?: VoiceNote; // "haan sunao" → family voice note
  open_home?: boolean; // 🏠 Home Mode kholo
  news?: NewsResult; // 📰 asli headlines
  journey?: JourneyPlan; // 🌈 mood safar
  open_party?: boolean; // 🎉 Party mode kholo
};

type Msg = { from: "you" | "aura"; text: string };

type Props = { faceMood: Emotion | null; onResult: (r: ChatResult) => void };

const pill: React.CSSProperties = {
  padding: "10px 16px", borderRadius: 999, border: "none",
  fontWeight: 700, cursor: "pointer",
};

export default function AuraChat({ faceMood, onResult }: Props) {
  const [text, setText] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const addMsg = (m: Msg) => setMsgs((prev) => [...prev, m]);

  // Text → Gemini (DJ ka dimaag)
  async function send(t: string) {
    const clean = t.trim();
    if (!clean) return;
    addMsg({ from: "you", text: clean });
    setText("");
    setBusy(true);
    try {
      const res = await apiFetch(`${API}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: clean, face_mood: faceMood }),
      });
      if (!res.ok) throw new Error(await errorText(res, "Chat error"));
      const r: ChatResult = await res.json();
      addMsg({ from: "aura", text: r.reply });
      onResult(r);
    } catch (e) {
      addMsg({ from: "aura", text: "❌ " + (e instanceof Error ? e.message : String(e)) });
    } finally {
      setBusy(false);
    }
  }

  // Mic: ek click = shuru, doosra click = band → Groq → Gemini
  async function toggleMic() {
    if (recording) {
      recRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        const form = new FormData();
        form.append("audio", blob, "voice.webm");
        setBusy(true);
        try {
          const res = await apiFetch(`${API}/api/transcribe`, { method: "POST", body: form });
          if (!res.ok) throw new Error(await errorText(res, "Transcribe error"));
          const j: { text: string } = await res.json();
          if (!j.text) throw new Error("Aawaaz samajh nahi aayi, dobara bolo 🙂");
          await send(j.text);
        } catch (e) {
          addMsg({ from: "aura", text: "❌ " + (e instanceof Error ? e.message : String(e)) });
          setBusy(false);
        }
      };
      recRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      addMsg({ from: "aura", text: "❌ Mic ki permission nahi mili" });
    }
  }

  return (
    <section className="glass" style={{ maxWidth: 760, margin: "18px auto 0", textAlign: "left", padding: 16 }}>
      <h3 style={{ margin: "0 0 4px" }}>💬 Live ke bina baat karo</h3>
      <p style={{ margin: "0 0 12px", opacity: 0.7, fontSize: 13 }}>Type karo ya 🎤 dabake bolo — Live na chale tab bhi ye chalta hai.</p>

      <div style={{ maxHeight: 260, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
        {msgs.map((m, i) => (
          <div
            key={i}
            style={{
              alignSelf: m.from === "you" ? "flex-end" : "flex-start",
              background: m.from === "you" ? "var(--accent)" : "var(--chip)",
              color: m.from === "you" ? "#111" : "var(--text)",
              padding: "8px 12px", borderRadius: 14, maxWidth: "80%",
            }}
          >
            {m.text}
          </div>
        ))}
        {busy && <div style={{ opacity: 0.6 }}>✨ Aura soch rahi hai...</div>}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
        style={{ display: "flex", gap: 8 }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Kuch bhi likho... (jaise: aaj bahut thaka hua hoon)"
          disabled={busy}
          style={{ flex: 1, padding: "10px 14px", borderRadius: 999, border: "1px solid var(--line)", background: "var(--card)", color: "var(--text)" }}
        />
        <button type="submit" disabled={busy || !text.trim()} style={{ ...pill, background: "var(--accent)", color: "#111" }}>
          Bhejo
        </button>
        <button
          type="button"
          onClick={toggleMic}
          disabled={busy && !recording}
          style={{ ...pill, background: recording ? "#ef4444" : "var(--chip)", color: "#fff" }}
        >
          {recording ? "⏹ Bas" : "🎤 Bolo"}
        </button>
      </form>
    </section>
  );
}