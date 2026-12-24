import { useEffect, useState } from "react";
import Icon from "./Icon";
import type { Song } from "./MusicPlayer";
import { PlayButtons, SongRows, SongShelf } from "./SongRows";
import type { PlayFn } from "./SongRows";
import { API, apiFetch, errorText } from "../lib/api";
import { pickArtist } from "../lib/likes";

export type MoodCard = { id: string; name: string; sub: string; bg: [string, string] };
const grad = (bg: [string, string]) => `linear-gradient(135deg,${bg[0]},${bg[1]})`;

type Loaded<T> = { url: string; data: T | null; error: string };
/** Page ki jaankari; url badla to purani dikhti nahi. */
function useGet<T>(url: string, again = 0): { data: T | null; error: string; loading: boolean } {
  const [got, setGot] = useState<Loaded<T>>({ url: "", data: null, error: "" });
  const key = `${url}#${again}`;
  useEffect(() => {
    if (!url) return;
    const ctrl = new AbortController();
    apiFetch(`${API}${url}`, { signal: ctrl.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(await errorText(r, "Couldn't load this"));
        setGot({ url: key, data: await r.json(), error: "" });
      })
      .catch((e) => !ctrl.signal.aborted && setGot({ url: key, data: null, error: e instanceof TypeError ? "Can't connect. Check your internet." : String(e.message ?? e) }));
    return () => ctrl.abort();
  }, [url, key]);
  const mine = got.url === key;
  return { data: mine ? got.data : null, error: mine ? got.error : "", loading: !!url && !mine };
}

const Ghosts = () => <div className="rows" role="status" aria-label="Loading">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="row ghost" />)}</div>;
function Failed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return <div className="empty"><b>{text}</b><button className="pill" onClick={onRetry}>Try again</button></div>;
}

/** 😊 Search aur Home par mood ke card */
export function MoodCards({ onOpen, row = false }: { onOpen: (id: string) => void; row?: boolean }) {
  const [again, setAgain] = useState(0);
  const { data, error } = useGet<{ moods: MoodCard[] }>("/api/moods", again);
  if (error) return <div className="pills"><button className="pill" onClick={() => setAgain((x) => x + 1)}>Couldn't load moods. Try again</button></div>;
  return (
    <div className={row ? "shelf-row" : "mix-grid"}>
      {!data && [0, 1, 2, 3].map((i) => <div key={i} className={`mix ghost ${row ? "wide" : ""}`} />)}
      {data?.moods.map((m) => (
        <button key={m.id} className={`mix ${row ? "wide" : ""}`} style={{ background: grad(m.bg) }} onClick={() => onOpen(m.id)}>
          <b>{m.name}</b><small>{m.sub}</small>
        </button>
      ))}
    </div>
  );
}

export function ArtistChips({ list, onOpen }: { list: { name: string; sub?: string }[]; onOpen: (name: string) => void }) {
  return (
    <div className="shelf-row">
      {list.map((a) => (
        <button key={a.name} className="artist" onClick={() => onOpen(a.name)}>
          <span className="artist-pic" aria-hidden="true" style={{ background: artistBg(a.name) }}>{initials(a.name)}</span>
          <b>{a.name}</b>{a.sub && <small>{a.sub}</small>}
        </button>
      ))}
    </div>
  );
}
export const initials = (name: string) => {
  const w = name.replace(/[^\p{L}\p{M}\p{N} ]/gu, " ").split(" ").filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : (w[0] ?? "?").slice(0, 2)).toUpperCase();
};
const artistBg = (name: string) => {
  const h = [...name].reduce((n, c) => (n * 31 + c.codePointAt(0)!) % 360, 7);
  return `linear-gradient(135deg,hsl(${h} 60% 42%),hsl(${(h + 50) % 360} 65% 30%))`;
};

type Mood = MoodCard & { lists: { n: number; name: string; query: string; covers: string[] }[]; artists: { name: string; picked: boolean }[]; yours: Song[] };
type ListData = { name: string; query: string; songs: Song[] };
type PageProps = { playingId: string | null; onPlay: PlayFn; onArtist: (name: string) => void };

/** 😊 Ek mood: playlists, singer, tumhare gaane */
export function MoodPage({ id, playingId, onPlay, onArtist }: PageProps & { id: string }) {
  const [again, setAgain] = useState(0);
  const mood = useGet<Mood>(`/api/moods/${encodeURIComponent(id)}`, again);
  const [open, setOpen] = useState({ id, n: 0 });
  const n = open.id === id ? open.n : 0; // doosra mood khola → pehli playlist
  const list = useGet<ListData>(mood.data ? `/api/moods/${id}/lists/${n}` : "", again);
  const m = mood.data;
  if (mood.error) return <Failed text={mood.error} onRetry={() => setAgain((x) => x + 1)} />;
  if (!m) return <Ghosts />;
  return (
    <div className="page">
      <div className="mood-hero" style={{ background: grad(m.bg) }}><h2>{m.name}</h2><p>{m.sub}</p></div>
      <section className="shelf">
        <div className="shelf-head"><h2>Playlists</h2></div>
        <div className="list-grid">
          {m.lists.map((l) => (
            <button key={l.n} className={`list-card ${n === l.n ? "on" : ""}`} aria-pressed={n === l.n} onClick={() => setOpen({ id, n: l.n })}>
              <span className="list-art" style={{ background: grad(m.bg) }}>
                {l.covers.length >= 4 ? l.covers.map((c) => <img key={c} src={c} alt="" loading="lazy" />) : <Icon name="library" size={26} />}
              </span>
              <b>{l.name}</b>
            </button>
          ))}
        </div>
      </section>
      <section className="shelf">
        <div className="shelf-head"><h2>{m.lists[n].name}</h2>{!!list.data?.songs.length && <PlayButtons songs={list.data.songs} from={list.data.query} onPlay={onPlay} />}</div>
        {list.loading ? <Ghosts /> : list.error ? <Failed text={list.error} onRetry={() => setAgain((x) => x + 1)} />
          : list.data?.songs.length ? <SongRows songs={list.data.songs} from={list.data.query} playingId={playingId} onPlay={onPlay} />
            : <div className="empty"><b>Nothing here right now</b></div>}
      </section>
      <section className="shelf">
        <div className="shelf-head"><h2>Artists for this mood</h2></div>
        <ArtistChips list={m.artists.map((a) => ({ name: a.name, sub: a.picked ? "Your artist" : undefined }))} onOpen={onArtist} />
      </section>
      <SongShelf title="You played these in this mood" songs={m.yours} playingId={playingId} onPlay={onPlay} />
    </div>
  );
}

type ArtistData = { name: string; picked: boolean; yours: Song[]; songs: Song[]; error: string };
/** 🎤 Ek singer */
export function ArtistPage({ name, playingId, onPlay }: Omit<PageProps, "onArtist"> & { name: string }) {
  const [again, setAgain] = useState(0);
  const { data, error } = useGet<ArtistData>(`/api/artists/songs?name=${encodeURIComponent(name)}`, again);
  const [picked, setPicked] = useState<{ name: string; on: boolean } | null>(null);
  const [err, setErr] = useState("");
  if (error) return <Failed text={error} onRetry={() => setAgain((x) => x + 1)} />;
  if (!data) return <Ghosts />;
  const on = picked?.name === data.name ? picked.on : data.picked;
  const from = `${data.name} best songs`;
  return (
    <div className="page">
      <div className="artist-head">
        <span className="artist-pic big" aria-hidden="true" style={{ background: artistBg(data.name) }}>{initials(data.name)}</span>
        <div>
          <h2>{data.name}</h2>
          <button className={`pill ${on ? "on" : ""}`} aria-pressed={on} onClick={async () => {
            setErr("");
            if (await pickArtist(data.name, !on)) setPicked({ name: data.name, on: !on });
            else setErr("Couldn't save. Try again.");
          }}>{on ? "Your artist" : "Add to your artists"}</button>
          {err && <p className="pl-err" role="alert">{err}</p>}
        </div>
      </div>
      <SongShelf title="Your songs" songs={data.yours} playingId={playingId} onPlay={onPlay} />
      <section className="shelf">
        <div className="shelf-head"><h2>Popular</h2>{data.songs.length > 0 && <PlayButtons songs={data.songs} from={from} onPlay={onPlay} />}</div>
        {data.songs.length ? <SongRows songs={data.songs} from={from} playingId={playingId} onPlay={onPlay} />
          : <Failed text={data.error || "No songs found"} onRetry={() => setAgain((x) => x + 1)} />}
      </section>
    </div>
  );
}

type Artists = { mine: { name: string; picked: boolean; plays: number; points: number }[]; suggest: string[] };
/** 🎤 Library → Artists: chuno, ya Aura ke gine hue points dekho */
export function ArtistsView({ onArtist }: { onArtist: (name: string) => void }) {
  const [v, setV] = useState(0);
  const { data, error } = useGet<Artists>("/api/artists", v);
  const [last, setLast] = useState<Artists | null>(null);
  if (data && data !== last) setLast(data); // dobara load hote waqt list gayab na ho
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const show = data ?? last;
  async function pick(name: string, on: boolean) {
    setErr("");
    if (await pickArtist(name, on)) setV((x) => x + 1);
    else setErr("Couldn't save. You can pick up to 50 artists.");
  }
  if (!show) return error ? <Failed text={error} onRetry={() => setV((x) => x + 1)} /> : <Ghosts />;
  return (
    <div className="taste">
      <p className="dim">Pick artists you love. Aura also counts points from what you hear: 10 for a full song, 20 for a like, minus 7 for a quick skip, 50 when you pick them. Old listening slowly counts less.</p>
      {show.mine.length > 0 && (
        <ol className="rows">
          {show.mine.map((a) => (
            <li key={a.name} className="row-wrap">
              <button className="row" onClick={() => onArtist(a.name)}>
                <span className="artist-pic small" aria-hidden="true" style={{ background: artistBg(a.name) }}>{initials(a.name)}</span>
                <span className="row-text"><b>{a.name}</b><small>{a.points} points{a.plays ? ` · ${a.plays} ${a.plays === 1 ? "play" : "plays"}` : ""}</small></span>
              </button>
              <button className={`pill ${a.picked ? "on" : ""}`} aria-pressed={a.picked} aria-label={`${a.picked ? "Remove" : "Pick"} ${a.name}`} onClick={() => pick(a.name, !a.picked)}>{a.picked ? "Picked" : "Pick"}</button>
            </li>
          ))}
        </ol>
      )}
      <h2>{show.mine.length ? "More artists" : "Who do you love listening to?"}</h2>
      <div className="pills">{show.suggest.map((a) => <button key={a} className="pill" onClick={() => pick(a, true)}>+ {a}</button>)}</div>
      <form className="search-box artist-add" onSubmit={(e) => { e.preventDefault(); const n = text.trim(); if (n.length > 1) { setText(""); void pick(n, true); } }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Someone else? Type the name" aria-label="Artist name" maxLength={60} />
        <button type="submit" className="search-go">Add</button>
      </form>
      {err && <p className="pl-err" role="alert">{err}</p>}
    </div>
  );
}
