import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import type { Song } from "./MusicPlayer";
import { PlayButtons, SongRows } from "./SongRows";
import { MoodCards } from "./Browse";
import type { PlayFn } from "./SongRows";
import { API, apiFetch, errorText } from "../lib/api";
import { MIXES } from "../lib/queue";

export type SearchReq = { q: string; mix?: boolean }; // mix = taiyaar vibe (fix query, cache sab ka saanjha)
type Props = { req: SearchReq; onSearch: (r: SearchReq) => void; playingId: string | null; onPlay: PlayFn; onSing: () => void; accountId: number; onMood: (id: string) => void };
type Result = { key: string; songs: Song[]; error: string };

const keyOf = (r: SearchReq) => (r.mix ? "mix:" : "q:") + r.q;

function loadRecent(k: string): string[] {
  try {
    const a = JSON.parse(localStorage.getItem(k) ?? "[]");
    return Array.isArray(a) ? a.filter((x) => typeof x === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}

// 🔍 Apni pasand ka gaana dhoondo. Enter par hi search (har akshar par nahi: YouTube ki roz ki limit)
export default function SearchPage({ req, onSearch, playingId, onPlay, onSing, accountId, onMood }: Props) {
  const store = `aura_searches_${accountId}`;
  const [text, setText] = useState(req.mix ? "" : req.q);
  const [res, setRes] = useState<Result | null>(null);
  const [recent, setRecent] = useState(() => loadRecent(store));
  const [again, setAgain] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const key = keyOf(req);
  const loading = !!req.q && res?.key !== key;

  // Aura ne bol ke search kiya ("Arijit ke gaane dikhao") → box mein bhi wahi shabd
  const [seenKey, setSeenKey] = useState(key);
  if (seenKey !== key) {
    setSeenKey(key);
    setText(req.mix ? "" : req.q);
  }

  useEffect(() => {
    if (!req.q) {
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    const ctrl = new AbortController();
    const url = req.mix ? `${API}/api/songs?q=${encodeURIComponent(req.q)}` : `${API}/api/search?q=${encodeURIComponent(req.q)}`;
    apiFetch(url, { signal: ctrl.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(await errorText(r, "Search failed"));
        const songs: Song[] = (await r.json()).songs ?? [];
        setRes({ key: keyOf(req), songs, error: "" });
        if (!req.mix && songs.length) {
          const next = [req.q, ...loadRecent(store).filter((x) => x.toLowerCase() !== req.q.toLowerCase())].slice(0, 8);
          setRecent(next);
          try {
            localStorage.setItem(store, JSON.stringify(next));
          } catch {
            /* yaad na rahe toh bhi search chalta hai */
          }
        }
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return;
        const m = e instanceof Error ? e.message : String(e);
        setRes({ key: keyOf(req), songs: [], error: /fetch/i.test(m) ? "Can't connect. Check your internet." : m });
      });
    return () => ctrl.abort();
  }, [req, store, again]);

  const mix = req.mix ? MIXES.find((m) => m.query === req.q) : null;
  return (
    <div className="page">
      <div className="search-line">
      <form className="search-box" role="search" onSubmit={(e) => {
        e.preventDefault();
        const q = text.trim();
        if (q.length > 1) onSearch({ q });
        inputRef.current?.blur();
      }}>
        <Icon name="search" />
        <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} placeholder="Song, artist or album" aria-label="Search songs"
          enterKeyHint="search" autoComplete="off" maxLength={120} />
        {(text || req.q) && (
          <button type="button" aria-label="Clear search" onClick={() => { setText(""); onSearch({ q: "" }); }}><Icon name="close" size={18} /></button>
        )}
        <button type="submit" className="search-go">Search</button>
      </form>
      <button className="sing-btn" onClick={onSing} aria-label="Sing to find a song" title="Sing to find a song"><Icon name="dj" /></button>
      </div>
      {!req.q && <p className="dim">Don't know the name? Tap the mic and sing any part.</p>}

      {!req.q ? (
        <>
          {recent.length > 0 && (
            <section className="shelf">
              <div className="shelf-head">
                <h2>Recent searches</h2>
                <button className="text-btn" onClick={() => { localStorage.removeItem(store); setRecent([]); }}>Clear</button>
              </div>
              <div className="pills">{recent.map((q) => <button key={q} className="pill" onClick={() => onSearch({ q })}>{q}</button>)}</div>
            </section>
          )}
          <section className="shelf">
            <div className="shelf-head"><h2>Moods</h2></div>
            <MoodCards onOpen={onMood} />
          </section>
          <section className="shelf">
            <div className="shelf-head"><h2>Languages and styles</h2></div>
            <div className="mix-grid">
              {MIXES.map((m) => (
                <button key={m.name} className="mix" style={{ background: m.bg }} onClick={() => onSearch({ q: m.query, mix: true })}>
                  <b>{m.name}</b><small>{m.sub}</small>
                </button>
              ))}
            </div>
          </section>
        </>
      ) : (
        <section className="shelf">
          <div className="shelf-head">
            <h2>{mix ? mix.name : `Results for "${req.q}"`}</h2>
            {!!res?.songs.length && !loading && (
              <PlayButtons songs={res.songs} from={req.mix ? req.q : undefined} onPlay={onPlay} />
            )}
          </div>
          {loading ? (
            <div className="rows" role="status" aria-label="Searching">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="row ghost" />)}</div>
          ) : res?.error ? (
            <div className="empty"><b>{res.error}</b>
              <button className="pill" onClick={() => { setRes(null); setAgain((n) => n + 1); }}>Try again</button></div>
          ) : res?.songs.length ? (
            <SongRows songs={res.songs} playingId={playingId} onPlay={onPlay} from={req.mix ? req.q : undefined} />
          ) : (
            <div className="empty"><b>No songs found</b><span>Check the spelling, or add the artist's name.</span></div>
          )}
        </section>
      )}
    </div>
  );
}
