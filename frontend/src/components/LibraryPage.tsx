import { useEffect, useState } from "react";
import Icon from "./Icon";
import type { Song } from "./MusicPlayer";
import { SongRows } from "./SongRows";
import type { PlayFn } from "./SongRows";
import { API, apiFetch } from "../lib/api";

type Props = { playingId: string | null; likes: number; onPlay: PlayFn; onMemories: () => void; onSearch: () => void };

// 📚 Pasand ke gaane + haal mein suna + yaadein
export default function LibraryPage({ playingId, likes, onPlay, onMemories, onSearch }: Props) {
  const [view, setView] = useState<"liked" | "recent">("liked");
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
  const songs = data?.[view] ?? [];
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
          <button className={`pill ${view === "recent" ? "on" : ""}`} aria-pressed={view === "recent"} onClick={() => setView("recent")}>Recently played</button>
        </div>
        {songs.length > 0 && <button className="play-all" onClick={() => onPlay(songs[0], songs)} aria-label="Play all"><Icon name="play" /></button>}
      </div>
      {songs.length > 0 ? (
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
