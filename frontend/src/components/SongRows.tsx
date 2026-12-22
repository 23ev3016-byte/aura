import Icon from "./Icon";
import type { Song } from "./MusicPlayer";
import { clock } from "../lib/queue";

export type PlayFn = (song: Song, list: Song[], from?: string) => void;
type Props = { songs: Song[]; playingId: string | null; onPlay: PlayFn; from?: string };

// Lambi list: search ke nateeje, liked, recent
export function SongRows({ songs, playingId, onPlay, from }: Props) {
  return (
    <ol className="rows">
      {songs.map((s) => (
        <li key={s.videoId}>
          <button className={`row ${playingId === s.videoId ? "on" : ""}`} onClick={() => onPlay(s, songs, from)} aria-label={`Play ${s.title}`}>
            <span className="row-art">
              <img src={s.thumbnail} alt="" loading="lazy" />
              <Icon name={playingId === s.videoId ? "aura" : "play"} size={18} />
            </span>
            <span className="row-text">
              <b>{s.title}</b>
              <small>{s.channel}</small>
            </span>
            {!!s.duration && <span className="row-time">{clock(s.duration)}</span>}
          </button>
        </li>
      ))}
    </ol>
  );
}

// Side mein sarakne wale bade cover
export function SongShelf({ title, songs, playingId, onPlay, onAll }: Props & { title: string; onAll?: () => void }) {
  if (!songs.length) return null;
  return (
    <section className="shelf">
      <div className="shelf-head">
        <h2>{title}</h2>
        {onAll && <button className="text-btn" onClick={onAll}>Show all</button>}
      </div>
      <div className="shelf-row">
        {songs.map((s) => (
          <button key={s.videoId} className={`cover ${playingId === s.videoId ? "on" : ""}`} onClick={() => onPlay(s, songs)}>
            <span className="cover-art"><img src={s.thumbnail} alt="" loading="lazy" /><i><Icon name="play" size={20} /></i></span>
            <b>{s.title}</b>
            <small>{s.channel}</small>
          </button>
        ))}
      </div>
    </section>
  );
}
