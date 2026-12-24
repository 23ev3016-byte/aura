import { useEffect, useState } from "react";
import Icon from "./Icon";
import type { Song } from "./MusicPlayer";
import { PlayButtons, SongRows } from "./SongRows";
import { ArtistsView } from "./Browse";
import { loadLikes, tasteChanged, useLikes } from "../lib/likes";
import type { PlayFn } from "./SongRows";
import { API, apiFetch } from "../lib/api";

type View = "liked" | "artists" | "recent" | "taste";
type Props = { playingId: string | null; onPlay: PlayFn; onMemories: () => void; onSearch: () => void; onArtist: (name: string) => void; view: View; onView: (v: View) => void };
const VIEWS: [View, string][] = [["liked", "Liked songs"], ["artists", "Artists"], ["recent", "Recent"], ["taste", "Your taste"]];
export type LibraryView = View;

// 📚 ❤️ playlist + singer + haal mein suna + yaadein
export default function LibraryPage({ playingId, onPlay, onMemories, onSearch, onArtist, view, onView }: Props) {
  const likes = useLikes();
  const [recent, setRecent] = useState<Song[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let off = false;
    apiFetch(`${API}/api/plays/recent?limit=50`).then((r) => (r.ok ? r.json() : Promise.reject(new Error("load"))))
      .then((j) => !off && (setRecent(j.songs), setFailed(false))).catch(() => !off && setFailed(true));
    return () => {
      off = true;
    };
  }, [playingId]);
  const songs = view === "liked" ? likes.songs : view === "recent" ? recent : null;
  const bad = view === "liked" ? likes.failed : failed;
  return (
    <div className="page">
      <button className="link-row" onClick={onMemories}>
        <span className="link-ico"><Icon name="memory" /></span>
        <span><b>Memories</b><small>What Aura remembers about you, and your mood over time</small></span>
        <Icon name="chevron" size={18} />
      </button>
      <div className="pills" role="group" aria-label="Library">
        {VIEWS.map(([v, label]) => <button key={v} className={`pill ${view === v ? "on" : ""}`} aria-pressed={view === v} onClick={() => onView(v)}>{label}</button>)}
      </div>
      {view === "taste" ? <Taste playingId={playingId} onPlay={onPlay} /> : view === "artists" ? <ArtistsView onArtist={onArtist} /> : songs?.length ? (
        <section className="shelf">
          <div className="shelf-head">
            <h2>{view === "liked" ? "Liked songs" : "Recently played"}<small className="count">{songs.length} {songs.length === 1 ? "song" : "songs"}</small></h2>
            <PlayButtons songs={songs} from="" onPlay={onPlay} />
          </div>
          <SongRows songs={songs} playingId={playingId} onPlay={onPlay} from="" />
        </section>
      ) : bad ? (
        <div className="empty"><b>Couldn't load your songs</b><span>Check the connection.</span><button className="pill" onClick={() => { void loadLikes(); }}>Try again</button></div>
      ) : songs && (
        <div className="empty">
          <b>{view === "liked" ? "No liked songs yet" : "Nothing played yet"}</b>
          <span>{view === "liked" ? "Tap the heart on any song and it lands here, as your own playlist." : "Songs you play will show up here."}</span>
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
    if (!window.confirm("Clear your listening history? Your liked songs and picked artists stay.")) return;
    apiFetch(`${API}/api/taste`, { method: "DELETE" }).then((r) => (r.ok ? (setT({ artists: [], songs: [], total: 0 }), tasteChanged()) : setErr("Couldn't clear it. Try again."))).catch(() => setErr("Couldn't clear it. Try again."));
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
