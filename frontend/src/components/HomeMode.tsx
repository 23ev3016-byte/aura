import { useEffect, useState } from "react";
import { API, apiFetch, errorText } from "../lib/api";
import { speak, speakLong, stopSpeaking } from "../lib/djVoice";
import type { SpeechStyle } from "../lib/streamVoice";
import Icon from "./Icon";
import { setMuted } from "../lib/mute";
import { quietMusic, setTalk, talks, useTalk } from "../lib/talk";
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
  ["homesick", "🏠 Homesick"],
  ["lonely", "🫂 Lonely"],
  ["sad", "🥺 Sad"],
  ["tired", "😮‍💨 Tired"],
  ["okay", "🙂 Okay"],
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
  const voice = useTalk("home"); // 🔊 kahani khulte hi padhe ya sirf likhi dikhe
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
    quietMusic(); // 🤫 kahani / aawaz ke peeche gaana nahi
    stop();
    setBusy(card);
    setErr(null);
    setOpen(card);
    try {
      return await job();
    } catch (e) {
      setErr(navigator.onLine ? "Couldn't load. Try again in a bit 🙏" : "📴 You're offline. Try again soon.");
      console.warn("[home]", e);
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function readAloud(text: string, style: SpeechStyle, asked = false) {
    quietMusic();
    setSpeaking(true);
    try {
      await (style === "courage" ? speak(text, asked, style) : speakLong(text, asked, 900, style));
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
      if (talks("home")) readAloud(`${s.title}. ${s.text}`, "story");
    });
  const loadQuote = () =>
    run("quote", async () => {
      const q = await post<Quote>("/api/home/quote", { mood });
      setQuote(q);
    });
  const loadFact = () =>
    run("know", async () => {
      const f = await post<Fact>("/api/home/knowledge");
      setFact(f);
    });
  const loadContacts = () =>
    run("call", async () => {
      const r = await apiFetch(`${API}/api/contacts`);
      if (!r.ok) throw new Error(await errorText(r));
      setContacts((await r.json()).contacts ?? []);
    });

  const toRead = open === "story" && story ? `${story.title}. ${story.text}` : open === "quote" ? quote?.text ?? "" : open === "know" ? fact?.text ?? "" : "";
  const loading = (c: Card) => busy === c && <p className="home-dim">⏳ One sec…</p>;

  return (
    <div className="home-mode" role="dialog" aria-modal="true" aria-label="Home Mode">
      <div className="home-mode-inner">
        <div className="home-head">
          <div>
            <div className="home-title">🏠 Home Mode</div>
            <div className="home-dim">Far from home, never alone 💜</div>
          </div>
          <div className="home-tools">
            <button className="chip" aria-pressed={voice} aria-label="Read stories aloud" onClick={() => { if (voice) stop(); setTalk("home", !voice); }}><Icon name={voice ? "volume" : "mute"} size={18} /> <span>{voice ? "Voice on" : "Voice off"}</span></button>
            <button className="chip" onClick={onClose} aria-label="Close Home Mode"><Icon name="close" size={18} /></button>
          </div>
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
            <b>Family voices</b>
            <small>A voice note from home</small>
          </button>
          <button className="tile t-live" onClick={loadStory} disabled={!!busy}>
            <span className="tile-icon">📖</span>
            <b>A story</b>
            <small>{voice ? "Read aloud for you" : "To read quietly"}</small>
          </button>
          <button className="tile t-fun" onClick={loadQuote} disabled={!!busy}>
            <span className="tile-icon">💪</span>
            <b>A little courage</b>
            <small>One line, just for you</small>
          </button>
          <button className="tile t-know" onClick={loadFact} disabled={!!busy}>
            <span className="tile-icon">🌍</span>
            <b>On this day</b>
            <small>Something new</small>
          </button>
          <button className="tile t-fav" onClick={loadContacts} disabled={!!busy}>
            <span className="tile-icon">📞</span>
            <b>Call home</b>
            <small>One tap</small>
          </button>
          <button className="tile t-song" onClick={() => onPlaySong("ghar ki yaad maa papa hindi songs", "sad")}>
            <span className="tile-icon">🎵</span>
            <b>Songs of home</b>
            <small>Nostalgic songs</small>
          </button>
        </div>

        {open && (
          <div className="home-card glass">
            {err && <p>{err}</p>}
            {(speaking || (!busy && toRead)) && (
              <div className="home-actions home-listen">
                <button className="chip" onClick={() => { if (speaking) return stop(); setMuted(false); readAloud(toRead, open === "quote" ? "courage" : open === "know" ? "know" : "story", true); }}>
                  <Icon name={speaking ? "close" : "volume"} size={18} /> {speaking ? "Stop" : "Listen"}
                </button>
              </div>
            )}

            {open === "note" && (
              <>
                {loading("note")}
                {note === null && (
                  <p>
                    No voice notes yet. Add one in <b>👨‍👩‍👦 Family</b>. 💜
                  </p>
                )}
                {note && (
                  <>
                    <p>
                      {note.ai ? <>🤖 <b>AI voice</b> of <b>{note.from}</b> (not a real recording)</> : <>🎙️ Voice note from <b>{note.from}</b></>}
                      <span className="home-dim"> · {OCCASION_LABEL[note.occasion] ?? note.occasion}</span>
                    </p>
                    {note.transcript && <p className="home-dim">"{note.transcript}"</p>}
                    <div className="home-actions">
                      <button className="chip active" onClick={() => onPlayNote(note)}>▶ Play</button>
                      <button className="chip" onClick={() => loadNote(note.id)}>🔁 Another</button>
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
                    {story.source === "offline" && <p className="home-dim">(offline story)</p>}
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
                      {fact.retold && " · retold by Aura"}
                    </p>
                  </>
                )}
              </>
            )}

            {open === "call" && (
              <>
                {loading("call")}
                {contacts && contacts.length === 0 && (
                  <p>No numbers yet. Add family in <b>👨‍👩‍👦 Family</b>.</p>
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
          </div>
        )}

        <p className="home-dim home-foot">
          Feeling heavy? Talk to someone, or call Tele-MANAS{" "}
          <a href="tel:14416">14416</a> (free, 24x7).
        </p>
      </div>
    </div>
  );
}
