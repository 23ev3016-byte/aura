import { useEffect, useRef, useState } from "react";
import RichText from "./RichText";
import type { Emotion } from "../lib/emotionModel";
import type { Song } from "./MusicPlayer";
import type { Contact } from "./HomePanel";
import type { VoiceNote } from "./VoiceNotes";
import type { NewsResult } from "./NewsPanel";
import type { AppAction, ScreenReq } from "../lib/pages";
import type { Draft } from "../lib/whatsapp";
import type { JourneyPlan } from "../lib/journey";
import { API, apiFetch, errorText } from "../lib/api";
import { holdMic } from "../lib/android";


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
  queue?: Song[];
  call?: Contact; // "Mummy ko call karo" → call card
  voice_note?: VoiceNote; // "haan sunao" → family voice note
  open_home?: boolean; // 🏠 Home Mode kholo
  news?: NewsResult; // 📰 asli headlines
  journey?: JourneyPlan; // 🌈 mood safar
  action?: AppAction; // 🎛️ "yeh gaana pasand hai"
  screen?: ScreenReq; // 🗣️ "library kholo"
  draft?: Draft; // ✍️ WhatsApp ka message, user bhejega
  sources?: string[]; // 🔎 internet search kahan se
  reminders_changed?: boolean; // ⏰
  open_party?: boolean; // 🎉 Party mode kholo
};

type Msg = { from: "you" | "aura"; text: string; sources?: string[] };
export type AskReq = { id: number; text: string };

type Props = { ask?: AskReq | null; faceMood: Emotion | null; onResult: (r: ChatResult, silent?: boolean) => void };

const VOICE_KEY = "aura.chatVoice";

const pill: React.CSSProperties = {
  padding: "10px 16px", borderRadius: 999, border: "none",
  fontWeight: 700, cursor: "pointer",
};

const KEEP = 4;

export default function AuraChat({ ask, faceMood, onResult }: Props) {
  const [text, setText] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  // 🔇 Chat box ka jawab padha jaata hai; bolna sirf jab user 🔊 on kare (yaad rehta hai)
  const [voice, setVoice] = useState(() => localStorage.getItem(VOICE_KEY) === "1");
  const listRef = useRef<HTMLDivElement | null>(null);
  const [older, setOlder] = useState(false); // purani baatein dikhao
  const [recording, setRecording] = useState(false);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const addMsg = (m: Msg) => setMsgs((prev) => [...prev, m]);

  // Naya message aaya → neeche scroll
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, busy]);

  // Text → Gemini (DJ ka dimaag)
  // spoken = 🎤 se bola → jawab bhi bol ke (chhota); type kiya → text, jab tak 🔊 on na ho
  async function send(t: string, spoken = false) {
    const clean = t.trim();
    if (!clean) return;
    addMsg({ from: "you", text: clean });
    setText("");
    setBusy(true);
    try {
      const res = await apiFetch(`${API}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: clean, face_mood: faceMood, typed: !spoken }),
      });
      if (!res.ok) throw new Error(await errorText(res, "Chat error"));
      const r: ChatResult = await res.json();
      addMsg({ from: "aura", text: r.reply, sources: r.sources });
      onResult(r, !voice && !spoken);
    } catch (e) {
      addMsg({ from: "aura", text: "❌ " + (e instanceof Error ? e.message : String(e)) });
    } finally {
      setBusy(false);
    }
  }

  // 📩 Doosri screen se aaya sawaal ("is message ke baare mein kya lagta hai?")
  const askedRef = useRef(0);
  useEffect(() => {
    if (!ask || askedRef.current === ask.id) return;
    askedRef.current = ask.id;
    send(ask.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);

  // Mic: ek click = shuru, doosra click = band → Groq → Gemini
  async function toggleMic() {
    if (recording) {
      recRef.current?.stop();
      return;
    }
    const release = await holdMic();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        release();
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        const form = new FormData();
        form.append("audio", blob, "voice.webm");
        setBusy(true);
        try {
          const res = await apiFetch(`${API}/api/transcribe`, { method: "POST", body: form });
          if (!res.ok) throw new Error(await errorText(res, "Transcribe error"));
          const j: { text: string } = await res.json();
          if (!j.text) throw new Error("Didn't catch that. Try again 🙂");
          await send(j.text, true);
        } catch (e) {
          addMsg({ from: "aura", text: "❌ " + (e instanceof Error ? e.message : String(e)) });
          setBusy(false);
        }
      };
      recRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      release();
      addMsg({ from: "aura", text: "❌ Mic permission denied" });
    }
  }

  return (
    <section className="glass" style={{ maxWidth: 760, margin: "18px auto 0", textAlign: "left", padding: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <h3 style={{ margin: 0, flex: 1 }}>💬 Chat</h3>
        <button
          type="button"
          className="chip"
          aria-pressed={voice}
          title={voice ? "Aura reads replies aloud" : "Typed messages get text replies; speak with 🎤 to hear Aura"}
          onClick={() => {
            const v = !voice;
            setVoice(v);
            localStorage.setItem(VOICE_KEY, v ? "1" : "0");
          }}
        >
          {voice ? "🔊 Voice on" : "🔇 Text only"}
        </button>
      </div>
      <p style={{ margin: "4px 0 12px", opacity: 0.7, fontSize: 13 }}>Ask anything, or name a song to play it.</p>

      {msgs.length > KEEP && (
        <button type="button" className="older" onClick={() => setOlder(!older)} aria-expanded={older}>{older ? "Hide earlier" : `Earlier messages (${msgs.length - KEEP})`}</button>
      )}
      <div ref={listRef} style={{ maxHeight: 380, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
        {(older ? msgs : msgs.slice(-KEEP)).map((m, i) => (
          <div
            key={i}
            style={{
              alignSelf: m.from === "you" ? "flex-end" : "flex-start",
              background: m.from === "you" ? "var(--accent)" : "var(--chip)",
              color: m.from === "you" ? "#111" : "var(--text)",
              padding: "8px 12px", borderRadius: 14, maxWidth: "85%", lineHeight: 1.45,
            }}
          >
            {m.from === "aura" ? <RichText text={m.text} /> : m.text}
            {!!m.sources?.length && <small style={{ display: "block", marginTop: 6, opacity: 0.7 }}>From {m.sources.join(", ")}</small>}
          </div>
        ))}
        {busy && <div style={{ opacity: 0.6 }}>✨ Thinking…</div>}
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
          placeholder="Say anything…"
          disabled={busy}
          style={{ flex: 1, padding: "10px 14px", borderRadius: 999, border: "1px solid var(--line)", background: "var(--card)", color: "var(--text)" }}
        />
        <button type="submit" disabled={busy || !text.trim()} style={{ ...pill, background: "var(--accent)", color: "#111" }}>
          Send
        </button>
        <button
          type="button"
          onClick={toggleMic}
          disabled={busy && !recording}
          style={{ ...pill, background: recording ? "#ef4444" : "var(--chip)", color: "#fff" }}
        >
          {recording ? "⏹ Done" : "🎤 Speak"}
        </button>
      </form>
    </section>
  );
}