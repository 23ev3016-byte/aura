import { useRef, useState } from "react";
import { LiveClient } from "../lib/liveClient";
import type { LiveEvent } from "../lib/liveClient";

type Props = {
  onPlaySong: (query: string, mood: string) => void;
  onMusicControl: (action: string) => void;
};
type Line = { from: "you" | "aura"; text: string };

export default function LiveMode({ onPlaySong, onMusicControl }: Props) {
  const clientRef = useRef<LiveClient | null>(null);
  const onPlayRef = useRef(onPlaySong);
  onPlayRef.current = onPlaySong;
  const onControlRef = useRef(onMusicControl);
  onControlRef.current = onMusicControl;
  const newTurnRef = useRef({ you: true, aura: true });

  const [on, setOn] = useState(false);
  const [status, setStatus] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [helpline, setHelpline] = useState<string | null>(null);
  const [text, setText] = useState("");

  // Text tukdon mein aata hai → ek hi bubble mein jodo
  function append(from: "you" | "aura", chunk: string) {
    const isNew = newTurnRef.current[from];
    newTurnRef.current[from] = false;
    setLines((prev) => {
      const last = prev[prev.length - 1];
      if (!isNew && last && last.from === from) {
        return [...prev.slice(0, -1), { from, text: last.text + chunk }];
      }
      return [...prev, { from, text: chunk.trim() }];
    });
  }

  function handle(e: LiveEvent) {
    switch (e.type) {
      case "ready":
        setStatus(`🟢 Live (${e.model}) · bas bolo...`);
        break;
      case "user_text":
        append("you", e.text);
        break;
      case "aura_text":
        append("aura", e.text);
        break;
      case "turn_complete":
        newTurnRef.current = { you: true, aura: true };
        break;
      case "play_song":
        onPlayRef.current(e.query, e.mood);
        break;
      case "music_control":
        onControlRef.current(e.action);
        break;
      case "helpline":
        setHelpline(e.text);
        break;
      case "error":
        setStatus("❌ " + e.message);
        break;
      case "closed":
        clientRef.current?.stop();
        clientRef.current = null;
        setOn(false);
        setStatus((s) => (s.startsWith("❌") ? s : "⚪ Live band"));
        break;
    }
  }

  async function toggle() {
    if (on) {
      clientRef.current?.stop();
      clientRef.current = null;
      setOn(false);
      setStatus("⚪ Live band");
      return;
    }
    try {
      setStatus("⏳ Connect ho raha hai...");
      const c = new LiveClient(handle);
      clientRef.current = c;
      await c.start();
      setOn(true);
    } catch (err) {
      setStatus("❌ " + (err instanceof Error ? err.message : String(err)));
      clientRef.current?.stop();
      clientRef.current = null;
    }
  }

  function sendTyped(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || !clientRef.current) return;
    newTurnRef.current.you = true;
    append("you", text.trim());
    clientRef.current.sendText(text.trim());
    setText("");
  }

  return (
    <section style={{ maxWidth: 760, margin: "32px auto 0", textAlign: "left" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <button
          onClick={toggle}
          style={{
            padding: "14px 24px", borderRadius: 999, border: "none", fontWeight: 800, fontSize: 16,
            cursor: "pointer", background: on ? "#ef4444" : "linear-gradient(90deg,#a78bfa,#f472b6)",
            color: "#fff",
          }}
        >
          {on ? "⏹ Live band karo" : "🎙️ Aura Live"}
        </button>
        <span style={{ opacity: 0.8 }}>{status}</span>
      </div>

      {helpline && (
        <div style={{ background: "#3b1d2e", border: "1px solid #f472b6", borderRadius: 12, padding: 12, marginTop: 12 }}>
          ❤️ Tum akele nahi ho. Abhi kisi apne se baat karo, ya call karo: <b>{helpline}</b>
        </div>
      )}

      {lines.length > 0 && (
        <div style={{ maxHeight: 240, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
          {lines.map((l, i) => (
            <div
              key={i}
              style={{
                alignSelf: l.from === "you" ? "flex-end" : "flex-start",
                background: l.from === "you" ? "#a78bfa" : "#2a2a35",
                color: l.from === "you" ? "#111" : "#eee",
                padding: "8px 12px", borderRadius: 14, maxWidth: "80%",
              }}
            >
              {l.text}
            </div>
          ))}
        </div>
      )}

      {on && (
        <form onSubmit={sendTyped} style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Ya yahan type karo..."
            style={{ flex: 1, padding: "10px 14px", borderRadius: 999, border: "1px solid #444", background: "#1e1e26", color: "#eee" }}
          />
          <button type="submit" style={{ padding: "10px 16px", borderRadius: 999, border: "none", background: "#a78bfa", fontWeight: 700 }}>
            Bhejo
          </button>
        </form>
      )}
    </section>
  );
}