import { quietMusic } from "../lib/talk";
import { useEffect, useState } from "react";
import { API, apiFetch } from "../lib/api";
import { speak } from "../lib/djVoice";
import type { VoiceNote } from "./VoiceNotes";

type Note = { id: number; from_name: string; occasion: string; transcript: string | null; play_count: number; is_ai?: number };

/** 🔔 "Aapke parivaar se Mummy ka naya message aaya hai" → ▶ Suno (asli recording) / 📖 Padho (Aura padh ke sunaye).
 *  Sirf apno ke asli, bina sune notes (AI clips nahi). `refresh` badle toh dobara dekho. */
export default function NewNoteBanner({ refresh, onPlay }: { refresh: unknown; onPlay: (n: VoiceNote) => void }) {
  const [note, setNote] = useState<Note | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [hidden, setHidden] = useState<number | null>(null); // "baad mein" → is note ke liye chhupa

  useEffect(() => {
    let cancelled = false;
    apiFetch(`${API}/api/voice-notes`)
      .then((r) => (r.ok ? r.json() : { notes: [] }))
      .then((j: { notes?: Note[] }) => {
        if (cancelled) return;
        const fresh = (j.notes ?? []).filter((n) => !n.play_count && !n.is_ai);
        setNote(fresh.length ? fresh[fresh.length - 1] : null); // sabse naya
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  if (!note || hidden === note.id) {
    return reading ? <ReadCard text={reading} onClose={() => setReading(null)} /> : null;
  }

  const done = () => apiFetch(`${API}/api/voice-notes/${note.id}/played`, { method: "POST" }).catch(() => {});
  const play = () => {
    onPlay({ id: note.id, from: note.from_name, occasion: note.occasion });
    setNote(null);
  };
  const read = async () => {
    const words = (note.transcript ?? "").trim();
    if (!words) return play(); // likha hua nahi → recording hi
    const text = `Message from ${note.from_name}: "${words}"`;
    setReading(text);
    setNote(null);
    await done();
    quietMusic();
    speak(text, true);
  };

  return (
    <div className="note-banner" role="status">
      <span>
        🔔 New message from <b>{note.from_name}</b>
      </span>
      <span style={{ display: "inline-flex", gap: 8, flexWrap: "wrap" }}>
        <button className="chip" onClick={play}>▶ Play</button>
        {note.transcript?.trim() ? <button className="chip" onClick={read}>📖 Read</button> : null}
        <button className="chip" onClick={() => setHidden(note.id)} aria-label="Later">Later</button>
      </span>
    </div>
  );
}

function ReadCard({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <div className="note-banner" role="status">
      <span>📖 {text}</span>
      <button className="chip" onClick={onClose} aria-label="Close">✕</button>
    </div>
  );
}
