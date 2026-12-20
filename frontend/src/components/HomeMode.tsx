import { useEffect, useState } from "react";
import { API, apiFetch, errorText } from "../lib/api";
import { speak, speakLong, stopSpeaking } from "../lib/djVoice";
import { CallButtons } from "./HomePanel";
import type { Contact } from "./HomePanel";
import { OCCASION_LABEL } from "./VoiceNotes";
import type { VoiceNote } from "./VoiceNotes";

// 🏠 Home Mode: naye shehar mein akela lage toh — apno ki aawaz, kahani, hausla, kuch naya jaano, ghar call
type HomeNote = VoiceNote & { transcript: string };
type Story = { title: string; text: string; source: string };
type Quote = { text: string; source: string };
type Fact = { title: string; text: string; source: string; source_url: string | null; offline?: boolean; retold?: boolean };
type Card = "note" | "story" | "quote" | "know" | "call" | null;

const MOODS: [string, string][] = [
  ["homesick", "🏠 Ghar ki yaad"],
  ["lonely", "🫂 Akela lag raha"],
  ["sad", "🥺 Udaas"],
  ["tired", "😮‍💨 Thaka hua"],
  ["okay", "🙂 Theek hoon"],
];

type Props = {
  onClose: () => void;
  onPlayNote: (n: VoiceNote) => void;
  onPlaySong: (query: string, mood: string) => void;
};

async function post<T>(path: string, body: object = {}): Promise<T> {
  const r = await apiFetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(await errorText(r));
  return r.json();
}

export default function HomeMode({ onClose, onPlayNote, onPlaySong }: Props) {
  const [mood, setMood] = useState("homesick");
  const [open, setOpen] = useState<Card>(null);
  const [busy, setBusy] = useState<Card>(null);
  const [err, setErr] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [note, setNote] = useState<HomeNote | null | undefined>(undefined); // undefined = abhi dekha nahi
  const [story, setStory] = useState<Story | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [fact, setFact] = useState<Fact | null>(null);
  const [contacts, setContacts] = useState<Contact[] | null>(null);

  // Band karte hi aawaz bhi band; Esc se bhi band
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      stopSpeaking();
    };
  }, [onClose]);

  async function run<T>(card: Exclude<Card, null>, job: () => Promise<T>): Promise<T | null> {
    setBusy(card);
    setErr(null);
    setOpen(card);
    try {
      return await job();
    } catch (e) {
      setErr(navigator.onLine ? "Abhi nahi ho paaya, thodi der mein phir try karo 🙏" : "📴 Internet nahi hai — thodi der mein try karo");
      console.warn("[home]", e);
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function readAloud(text: string, long = false) {
    setSpeaking(true);
    try {
      await (long ? speakLong(text) : speak(text));
    } finally {
      setSpeaking(false);
    }
  }

  function stop() {
    stopSpeaking();
    setSpeaking(false);
  }

  const loadNote = (skip?: number) =>
    run("note", async () => {
      const r = await apiFetch(`${API}/api/home/voice-note${skip ? `?skip=${skip}` : ""}`);
      if (!r.ok) throw new Error(await errorText(r));
      setNote((await r.json()).note);
    });
  const loadStory = () =>
    run("story", async () => {
      const s = await post<Story>("/api/home/story", { mood });
      setStory(s);
      readAloud(`${s.title}. ${s.text}`, true);
    });
  const loadQuote = () =>
    run("quote", async () => {
      const q = await post<Quote>("/api/home/quote", { mood });
      setQuote(q);
      readAloud(q.text);
    });
  const loadFact = () =>
    run("know", async () => {
      const f = await post<Fact>("/api/home/knowledge");
      setFact(f);
      readAloud(f.text, true);
    });
  const loadContacts = () =>
    run("call", async () => {
      const r = await apiFetch(`${API}/api/contacts`);
      if (!r.ok) throw new Error(await errorText(r));
      setContacts((await r.json()).contacts ?? []);
    });

  const loading = (c: Card) => busy === c && <p className="home-dim">⏳ Ek second...</p>;

  return (
    <div className="home-mode" role="dialog" aria-modal="true" aria-label="Home Mode">
      <div className="home-mode-inner">
        <div className="home-head">
          <div>
            <div className="home-title">🏠 Home Mode</div>
            <div className="home-dim">Ghar door hai, par tum akele nahi ho 💜</div>
          </div>
          <button className="chip" onClick={onClose} aria-label="Home Mode band karo">✕ Band</button>
        </div>

        <div className="home-moods">
          {MOODS.map(([m, label]) => (
            <button key={m} className={`chip ${mood === m ? "active" : ""}`} onClick={() => setMood(m)}>
              {label}
            </button>
          ))}
        </div>

        <div className="home-tiles">
          <button className="tile t-log" onClick={() => loadNote()} disabled={!!busy}>
            <span className="tile-icon">🎙️</span>
            <b>Apno ki aawaz</b>
            <small>Ghar walon ka voice note</small>
          </button>
          <button className="tile t-live" onClick={loadStory} disabled={!!busy}>
            <span className="tile-icon">📖</span>
            <b>Kahani suno</b>
            <small>Aura ek nayi kahani sunayegi</small>
          </button>
          <button className="tile t-fun" onClick={loadQuote} disabled={!!busy}>
            <span className="tile-icon">💪</span>
            <b>Thoda hausla</b>
            <small>Sirf tumhare liye ek line</small>
          </button>
          <button className="tile t-know" onClick={loadFact} disabled={!!busy}>
            <span className="tile-icon">🌍</span>
            <b>Kuch naya jaano</b>
            <small>Aaj ke din duniya mein</small>
          </button>
          <button className="tile t-fav" onClick={loadContacts} disabled={!!busy}>
            <span className="tile-icon">📞</span>
            <b>Ghar call karo</b>
            <small>Ek tap mein</small>
          </button>
          <button className="tile t-song" onClick={() => onPlaySong("ghar ki yaad maa papa hindi songs", "sad")}>
            <span className="tile-icon">🎵</span>
            <b>Ghar wale gaane</b>
            <small>Yaadon wale gaane</small>
          </button>
        </div>

        {open && (
          <div className="home-card glass">
            {err && <p>{err}</p>}

            {open === "note" && (
              <>
                {loading("note")}
                {note === null && (
                  <p>
                    Abhi koi voice note nahi hai. <b>👨‍👩‍👦 Apne log</b> tab mein ghar walon ka voice note upload ya record karo —
                    phir yahan sunoge. 💜
                  </p>
                )}
                {note && (
                  <>
                    <p>
                      {note.ai ? <>🤖 <b>{note.from}</b> jaisi <b>AI aawaz</b> (asli recording nahi)</> : <>🎙️ <b>{note.from}</b> ka voice note</>}
                      <span className="home-dim"> · {OCCASION_LABEL[note.occasion] ?? note.occasion}</span>
                    </p>
                    {note.transcript && <p className="home-dim">"{note.transcript}"</p>}
                    <div className="home-actions">
                      <button className="chip active" onClick={() => onPlayNote(note)}>▶ Sunao</button>
                      <button className="chip" onClick={() => loadNote(note.id)}>🔁 Koi aur</button>
                    </div>
                  </>
                )}
              </>
            )}

            {open === "story" && (
              <>
                {loading("story")}
                {story && busy !== "story" && (
                  <>
                    <h3>📖 {story.title}</h3>
                    <p className="home-story">{story.text}</p>
                    {story.source === "offline" && <p className="home-dim">(Net / AI na hone par Aura ki apni rakhi hui kahani)</p>}
                  </>
                )}
              </>
            )}

            {open === "quote" && (
              <>
                {loading("quote")}
                {quote && busy !== "quote" && <p className="home-quote">💪 {quote.text}</p>}
              </>
            )}

            {open === "know" && (
              <>
                {loading("know")}
                {fact && busy !== "know" && (
                  <>
                    <h3>🌍 {fact.title}</h3>
                    <p>{fact.text}</p>
                    <p className="home-dim">
                      Source:{" "}
                      {fact.source_url ? (
                        <a href={fact.source_url} target="_blank" rel="noreferrer">{fact.source}</a>
                      ) : (
                        fact.source
                      )}
                      {fact.retold && " · Aura ne aasaan bhasha mein bataya"}
                    </p>
                  </>
                )}
              </>
            )}

            {open === "call" && (
              <>
                {loading("call")}
                {contacts && contacts.length === 0 && (
                  <p>Abhi koi number save nahi hai. <b>👨‍👩‍👦 Apne log</b> tab mein Mummy / Papa ka number jodo.</p>
                )}
                {contacts?.map((c) => (
                  <div key={c.id} className="home-contact">
                    <b>{c.name}</b>
                    {c.relation && <span className="home-dim"> · {c.relation}</span>}
                    <CallButtons c={c} />
                  </div>
                ))}
              </>
            )}

            {speaking && (
              <div className="home-actions">
                <button className="chip" onClick={stop}>⏹ Bolna roko</button>
              </div>
            )}
          </div>
        )}

        <p className="home-dim home-foot">
          Bahut bhaari lag raha ho toh kisi apne se baat karo, ya Tele-MANAS{" "}
          <a href="tel:14416">14416</a> (free, 24x7) par call karo.
        </p>
      </div>
    </div>
  );
}
