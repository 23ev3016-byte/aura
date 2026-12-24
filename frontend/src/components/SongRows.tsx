import Icon from "./Icon";
import type { Song } from "./MusicPlayer";
import { clock } from "../lib/queue";
import { setLike, shuffle, useIsLiked } from "../lib/likes";

export type PlayFn = (song: Song, list: Song[], from?: string) => void;
type Props = { songs: Song[]; playingId: string | null; onPlay: PlayFn; from?: string };

/** ❤️ Kisi bhi list mein: like / hatao */
export function Heart({ song }: { song: Song }) {
  const on = useIsLiked(song.videoId);
  return (
    <button className={`pl-btn row-heart ${on ? "liked" : ""}`} aria-pressed={on} aria-label={`${on ? "Unlike" : "Like"} ${song.title}`} onClick={() => setLike(song, !on)}>
      <Icon name={on ? "heartFull" : "heart"} size={20} />
    </button>
  );
}

/** ▶ + 🔀 */
export function PlayButtons({ songs, from, onPlay }: { songs: Song[]; from?: string; onPlay: PlayFn }) {
  return (
    <span className="play-btns">
      <button className="pill" onClick={() => { const s = shuffle(songs); onPlay(s[0], s, from); }}><Icon name="shuffle" size={18} /> Shuffle</button>
      <button className="play-all" onClick={() => onPlay(songs[0], songs, from)} aria-label="Play all"><Icon name="play" /></button>
    </span>
  );
}

// Lambi list: search ke nateeje, liked, recent
export function SongRows({ songs, playingId, onPlay, from }: Props) {
  return (
    <ol className="rows">
      {songs.map((s) => (
        <li key={s.videoId} className="row-wrap">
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
          <Heart song={s} />
        </li>
      ))}
    </ol>
  );
}

// Side mein sarakne wale bade cover
export function SongShelf({ title, note, songs, playingId, onPlay, onAll, from }: Props & { title: string; note?: string; onAll?: () => void }) {
  if (!songs.length) return null;
  return (
    <section className="shelf">
      <div className="shelf-head">
        <h2>{title}{note && <small className="count">{note}</small>}</h2>
        {onAll && <button className="text-btn" onClick={onAll}>Show all</button>}
      </div>
      <div className="shelf-row">
        {songs.map((s) => (
          <button key={s.videoId} className={`cover ${playingId === s.videoId ? "on" : ""}`} onClick={() => onPlay(s, songs, from)}>
            <span className="cover-art"><img src={s.thumbnail} alt="" loading="lazy" /><i><Icon name="play" size={20} /></i></span>
            <b>{s.title}</b>
            <small>{s.channel}</small>
          </button>
        ))}
      </div>
    </section>
  );
}
