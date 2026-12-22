import { useEffect, useState } from "react";
import Icon from "./Icon";
import type { Song } from "./MusicPlayer";
import { SongRows } from "./SongRows";
import type { PlayFn } from "./SongRows";
import { API, apiFetch } from "../lib/api";

type Props = { playingId: string | null; likes: number; onPlay: PlayFn; onMemories: () => void; onSearch: () => void };

// 📚 Pasand ke gaane + haal mein suna + yaadein
export default function LibraryPage({ playingId, likes, onPlay, onMemories, onSearch }: Props) {
  const [view, setView] = useState<"liked" | "recent" | "taste">("liked");
  const [data, setData] = useState<{ liked: Song[]; recent: Song[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let off = false;
    const get = (p: string) => apiFetch(`${API}/api/plays/${p}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error("load")))).then((j) => j.songs as Song[]);
    Promise.all([get("favourites"), get("recent?limit=50")])
      .then(([liked, recent]) => !off && (setData({ liked, recent }), setFailed(false)))
      .catch(() => !off && setFailed(true));
    return () => {
      off = true;
    };
  }, [playingId, likes]);
  const songs = view === "taste" ? [] : data?.[view] ?? [];
  return (
    <div className="page">
      <button className="link-row" onClick={onMemories}>
        <span className="link-ico"><Icon name="memory" /></span>
        <span><b>Memories</b><small>What Aura remembers about you, and your mood over time</small></span>
        <Icon name="chevron" size={18} />
      </button>
      <div className="lib-head">
        <div className="pills" role="group" aria-label="Library">
          <button className={`pill ${view === "liked" ? "on" : ""}`} aria-pressed={view === "liked"} onClick={() => setView("liked")}>Favourites</button>
          <button className={`pill ${view === "recent" ? "on" : ""}`} aria-pressed={view === "recent"} onClick={() => setView("recent")}>Recent</button>
          <button className={`pill ${view === "taste" ? "on" : ""}`} aria-pressed={view === "taste"} onClick={() => setView("taste")}>Your taste</button>
        </div>
        {songs.length > 0 && <button className="play-all" onClick={() => onPlay(songs[0], songs)} aria-label="Play all"><Icon name="play" /></button>}
      </div>
      {view === "taste" ? <Taste playingId={playingId} onPlay={onPlay} /> : songs.length > 0 ? (
        <SongRows songs={songs} playingId={playingId} onPlay={onPlay} />
      ) : failed ? (
        <div className="empty"><b>Couldn't load your songs</b><span>Check the connection and open this page again.</span></div>
      ) : data && (
        <div className="empty">
          <b>{view === "liked" ? "No favourites yet" : "Nothing played yet"}</b>
          <span>{view === "liked" ? "Tap the heart on a song, or play one to the end, and it lands here." : "Songs you play will show up here."}</span>
          <button className="pill on" onClick={onSearch}>Find a song</button>
        </div>
      )}
    </div>
  );
}

// 🎧 Aura ne kya dekha: kaunsa singer, kaunsa gaana kitni baar. User mita bhi sakta hai.
type TasteData = { artists: { name: string; plays: number }[]; songs: (Song & { plays: number })[]; total: number };
function Taste({ playingId, onPlay }: { playingId: string | null; onPlay: PlayFn }) {
  const [t, setT] = useState<TasteData | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    apiFetch(`${API}/api/taste`).then((r) => (r.ok ? r.json() : Promise.reject(new Error()))).then(setT).catch(() => setErr("Couldn't load this. Check the connection."));
  }, [playingId]);
  const clear = () => {
    if (!window.confirm("Clear your listening history? Favourites and recently played go too.")) return;
    apiFetch(`${API}/api/taste`, { method: "DELETE" }).then((r) => (r.ok ? setT({ artists: [], songs: [], total: 0 }) : setErr("Couldn't clear it. Try again."))).catch(() => setErr("Couldn't clear it. Try again."));
  };
  if (err) return <div className="empty"><b>{err}</b></div>;
  if (!t) return null;
  if (!t.total) return <div className="empty"><b>Nothing here yet</b><span>Play a few songs. Aura notices what you finish and what you skip, even without a like.</span></div>;
  return (
    <div className="taste">
      <p className="dim">Aura learns this from what you finish and what you skip, and uses it to pick your next songs.</p>
      {t.artists.length > 0 && <><h2>Singers you play most</h2><div className="pills">{t.artists.map((a) => <span key={a.name} className="pill still"><b>{a.name}</b> {a.plays} plays</span>)}</div></>}
      {t.songs.length > 0 && <><h2>Songs you play most</h2><SongRows songs={t.songs.map((s) => ({ ...s, channel: `${s.plays} ${s.plays === 1 ? "play" : "plays"}` }))} playingId={playingId} onPlay={(s) => onPlay(t.songs.find((x) => x.videoId === s.videoId) ?? s, t.songs)} /></>}
      <div className="pills"><button className="pill" onClick={clear}>Clear listening history</button></div>
    </div>
  );
}
