import { useEffect, useState } from "react";
import Icon from "./Icon";
import type { IconName } from "./Icon";
import type { Song } from "./MusicPlayer";
import { SongShelf } from "./SongRows";
import type { PlayFn } from "./SongRows";
import type { Page } from "../lib/pages";
import { MoodCards } from "./Browse";
import { useLikes, useTasteVersion } from "../lib/likes";
import { API, apiFetch } from "../lib/api";

type HomeData = { name: string | null; events: { content: string; date: string }[] };
type Props = {
  playingId: string | null; newNotes: number; power: React.ReactNode; onPlay: PlayFn;
  onMood: (id: string) => void; onArtists: () => void; onGoto: (p: Page) => void; onOpenHome: () => void; onSing: () => void;
};

function greeting(h: number) {
  return h >= 5 && h < 12 ? "Good morning" : h >= 12 && h < 17 ? "Good afternoon" : "Good evening";
}

// "2026-12-13" → "Today" / "Tomorrow" / "15 Dec"
function when(date: string) {
  const d = new Date(date + "T00:00:00");
  const diff = Math.round((d.getTime() - new Date(new Date().toDateString()).getTime()) / 86400000);
  return diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

// 🏠 Home: Aura sabse upar, phir gaane, phir "koi apna chahiye"
export default function HomeFeed({ playingId, newNotes, power, onPlay, onMood, onArtists, onGoto, onOpenHome, onSing }: Props) {
  const [data, setData] = useState<HomeData | null>(null);
  const [recent, setRecent] = useState<Song[]>([]);
  const liked = useLikes().songs ?? [];
  const taste = useTasteVersion();
  const [forYou, setForYou] = useState<{ songs: Song[]; why: string[] } | null>(null);
  useEffect(() => {
    apiFetch(`${API}/api/recommend`).then((r) => r.json()).then((j) => Array.isArray(j.songs) && setForYou({ songs: j.songs, why: j.why ?? [] })).catch(() => {});
  }, [taste]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const load = () => {
      setNow(new Date());
      apiFetch(`${API}/api/daily/home`).then((r) => r.json()).then(setData).catch(() => {});
    };
    load();
    const t = window.setInterval(load, 60000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    const get = (p: string, set: (s: Song[]) => void) =>
      apiFetch(`${API}/api/plays/${p}`).then((r) => r.json()).then((j) => Array.isArray(j.songs) && set(j.songs)).catch(() => {});
    get("recent?limit=6", setRecent);
  }, [playingId]);

  const care: { icon: IconName; title: string; sub: string; go: () => void }[] = [
    { icon: "home", title: "Home Mode", sub: "Missing home? Voices, stories, a call", go: onOpenHome },
    { icon: "journey", title: "Mood journey", sub: "Songs that slowly lift you", go: () => onGoto("journey") },
    { icon: "family", title: "Family", sub: newNotes ? `${newNotes} new voice note${newNotes > 1 ? "s" : ""}` : "Calls and voice notes", go: () => onGoto("log") },
  ];
  return (
    <div className="page">
      <h1 className="hello">{greeting(now.getHours())}{data?.name ? `, ${data.name}` : ""}</h1>
      <div className="search-line">
        <button className="search-pill" onClick={() => onGoto("search")}><Icon name="search" size={20} /> Search any song or artist</button>
        <button className="sing-btn" onClick={onSing} aria-label="Sing to find a song" title="Sing to find a song"><Icon name="dj" /></button>
      </div>
      {power}
      {!!data?.events?.length && (
        <div className="pills">{data.events.slice(0, 3).map((e, i) => <span key={i} className="pill still"><b>{when(e.date)}</b> {e.content}</span>)}</div>
      )}
      {recent.length > 0 && (
        <section className="shelf">
          <div className="shelf-head"><h2>Jump back in</h2></div>
          <div className="quick">
            {recent.map((s) => (
              <button key={s.videoId} className={playingId === s.videoId ? "on" : ""} onClick={() => onPlay(s, recent)} title={s.title}>
                <img src={s.thumbnail} alt="" /><b>{s.title}</b>
              </button>
            ))}
          </div>
        </section>
      )}
      {forYou && (forYou.songs.length > 0 ? (
        <SongShelf title="Recommended for you" note={forYou.why.length ? `Because ${forYou.why.join(", and ")}` : undefined} songs={forYou.songs} playingId={playingId} onPlay={onPlay} from="" />
      ) : (
        <button className="link-row" onClick={onArtists}>
          <span className="link-ico"><Icon name="dj" /></span>
          <span><b>Who do you love listening to?</b><small>Pick a few artists and get songs made for you</small></span>
          <Icon name="chevron" size={18} />
        </button>
      ))}
      <section className="shelf">
        <div className="shelf-head"><h2>Pick a mood</h2><button className="text-btn" onClick={() => onGoto("search")}>Show all</button></div>
        <MoodCards row onOpen={onMood} />
      </section>
      <SongShelf title="Liked songs" from="" songs={liked.slice(0, 12)} playingId={playingId} onPlay={onPlay} onAll={() => onGoto("library")} />
      <section className="shelf">
        <div className="shelf-head"><h2>When you need someone</h2></div>
        <div className="link-grid">
          {care.map((c) => (
            <button key={c.title} className="link-row" onClick={c.go}>
              <span className="link-ico"><Icon name={c.icon} /></span><span><b>{c.title}</b><small>{c.sub}</small></span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
