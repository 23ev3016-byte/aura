import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import type { Song } from "./MusicPlayer";
import { API, apiFetch, errorText } from "../lib/api";
import { holdMic } from "../lib/android";
import { closeMic, openMic } from "../lib/mic";
import { quietMusic } from "../lib/talk";
import { encodeWav, peak, recordPcm } from "../lib/wavRecorder";

type Guess = { title: string; artist: string; sure: number };
type Found = { guesses: Guess[]; song: Song | null; sure: boolean; note?: string };
type Props = { onClose: () => void; onPlay: (s: Song) => void; onSearch: (q: string) => void };
const MAX_SEC = 12;
const MIN_SEC = 5; // isse kam mein bol adhoore reh jaate hain
const micFree = () => window.dispatchEvent(new CustomEvent("aura-mic-busy", { detail: false }));
const nameOf = (g: Guess) => [g.title, g.artist].filter(Boolean).join(" ");

// 🎤 Ga ke dhoondo: kaisi bhi aawaz, koi bhi tukda. Recording kahin save nahi hoti.
export default function SingSheet({ onClose, onPlay, onSearch }: Props) {
  const [round, setRound] = useState(0);
  const [state, setState] = useState<"listening" | "searching" | "done">("listening");
  const [level, setLevel] = useState(0);
  const [sec, setSec] = useState(0);
  const [found, setFound] = useState<Found | null>(null);
  const [err, setErr] = useState("");
  const stopRef = useRef<AbortController | null>(null);
  const playRef = useRef(onPlay);
  useEffect(() => { playRef.current = onPlay; });

  useEffect(() => {
    let off = false;
    let held = false;
    const stop = new AbortController();
    stopRef.current = stop;
    quietMusic();
    window.dispatchEvent(new CustomEvent("aura-mic-busy", { detail: true })); // gaane se "Hey Aura" na jaage
    const t0 = Date.now();
    const timer = window.setInterval(() => setSec(Math.min(MAX_SEC, Math.floor((Date.now() - t0) / 1000))), 250);
    (async () => {
      const release = await holdMic();
      try {
        if (off) return;
        const mic = await openMic();
        held = true;
        if (off) return;
        const pcm = await recordPcm(MAX_SEC, (l) => !off && setLevel(l), false, { stream: mic, stop: stop.signal });
        if (off) return;
        window.clearInterval(timer);
        if (peak(pcm) < 0.02) throw new Error("I couldn't hear anything. Come closer to the mic and try again.");
        setState("searching");
        const form = new FormData();
        form.append("audio", encodeWav(pcm), "sing.wav");
        const r = await apiFetch(`${API}/api/sing`, { method: "POST", body: form });
        if (!r.ok) throw new Error(await errorText(r, "Couldn't search right now"));
        const j: Found = await r.json();
        if (off) return;
        setFound(j);
        if (j.sure && j.song) playRef.current(j.song);
      } catch (e) {
        if (off) return;
        const m = e instanceof Error ? `${e.name} ${e.message}` : String(e);
        setErr(/NotAllowed|permission|denied/i.test(m) ? "The mic is blocked. Allow it for Aura and try again."
          : /Failed to fetch/i.test(m) ? "Can't connect. Check your internet." : e instanceof Error ? e.message : m);
      } finally {
        window.clearInterval(timer);
        if (held) closeMic();
        release();
        if (!off) {
          micFree();
          setState("done");
        }
      }
    })();
    return () => {
      off = true;
      micFree();
      stop.abort();
      window.clearInterval(timer);
    };
  }, [round]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const again = () => {
    setFound(null);
    setErr("");
    setSec(0);
    setLevel(0);
    setState("listening");
    setRound((n) => n + 1);
  };
  const top = found?.guesses[0];
  const others = found ? (found.song ? found.guesses.slice(1) : found.guesses) : [];
  return (
    <div className="sing" role="dialog" aria-modal="true" aria-label="Sing to find a song">
      <button className="pl-btn sing-x" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
      {state !== "done" && (
        <>
          <div className={`sing-orb ${state}`} style={{ "--l": Math.min(1, level * 1.6) } as React.CSSProperties}><Icon name="dj" size={44} /></div>
          <h2>{state === "listening" ? "Sing any part" : "Finding your song"}</h2>
          <p role="status">{state === "listening" ? `Any voice is fine. Words help more than the tune. ${MAX_SEC - sec}s left` : "This takes a few seconds"}</p>
          {state === "listening" && <button className="pill on" onClick={() => stopRef.current?.abort()} disabled={sec < MIN_SEC}>Find it now</button>}
        </>
      )}
      {state === "done" && (
        <div className="sing-res" role="status">
          {err ? <h2>{err}</h2> : found?.song && top ? (
            <>
              <h2>{found.sure ? "Found it" : "Is it this one?"}</h2>
              <button className="row" onClick={() => { onPlay(found.song!); onClose(); }}>
                <span className="row-art"><img src={found.song.thumbnail} alt="" /></span>
                <span className="row-text"><b>{top.title}</b><small>{top.artist || found.song.channel}</small></span>
                <Icon name="play" />
              </button>
              {found.sure && <p>Playing it now.</p>}
            </>
          ) : top ? <h2>{found?.note ?? "I think it's one of these"}</h2> : <><h2>I couldn't catch that one</h2><p>Sing three or four words clearly. Only humming the tune usually isn't enough.</p></>}
          {others.length > 0 && (
            <div className="pills">{others.map((g) => <button key={nameOf(g)} className="pill" onClick={() => { onSearch(nameOf(g)); onClose(); }}>{g.title}</button>)}</div>
          )}
          <div className="pills"><button className={`pill ${found?.sure ? "" : "on"}`} onClick={again}>Sing again</button><button className="pill" onClick={onClose}>Close</button></div>
        </div>
      )}
      <small className="dim">Your recording is only used to find the song. It isn't saved.</small>
    </div>
  );
}
