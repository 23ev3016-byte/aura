import { useEffect, useState } from "react";
import type { Emotion } from "../lib/emotionModel";
import { API, apiFetch } from "../lib/api";


type HomeData = {
  name: string | null;
  events: { content: string; date: string }[];
  plays_today: number;
  favourites: number;
  top_favourite: string | null;
};

const MOOD: Record<string, [string, string]> = {
  happy: ["😀", "You look happy"],
  neutral: ["😌", "Calm"],
  sad: ["🥺", "A bit low?"],
  surprise: ["😮", "Surprised?"],
  angry: ["😤", "A bit upset?"],
  fear: ["😰", "Stressed?"],
  disgust: ["😖", "Mood off?"],
  contempt: ["😒", "Bored?"],
};

function greeting(h: number): [string, string] {
  if (h >= 5 && h < 12) return ["Good morning", "🌅"];
  if (h >= 12 && h < 17) return ["Good afternoon", "☀️"];
  if (h >= 17 && h < 21) return ["Good evening", "🌆"];
  return ["Good night", "🌙"];
}

// "2026-12-13" → "Today" / "Tomorrow" / "15 Dec"
function when(date: string) {
  const today = new Date();
  const d = new Date(date + "T00:00:00");
  const diff = Math.round((d.getTime() - new Date(today.toDateString()).getTime()) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

type Props = {
  mood: Emotion | null;
  newNotes: number;
  onGoto: (tab: "live" | "fun" | "log" | "yaadein") => void;
  onPlayFavourites: () => void;
  onOpenHome: () => void;
  onParty: () => void;
};

// 🏠 Home dashboard: namaste + waqt, mood, aaj ka plan, bade rangeen tiles
export default function HomeDashboard({ mood, newNotes, onGoto, onPlayFavourites, onOpenHome, onParty }: Props) {
  const [now, setNow] = useState(new Date());
  const [data, setData] = useState<HomeData | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const load = () =>
      apiFetch(`${API}/api/daily/home`)
        .then((r) => r.json())
        .then(setData)
        .catch(() => {});
    load();
    const t = window.setInterval(load, 60000);
    return () => window.clearInterval(t);
  }, []);

  const [hello, icon] = greeting(now.getHours());
  const [mEmoji, mText] = MOOD[mood ?? "neutral"] ?? MOOD.neutral;

  return (
    <section className="dash">
      <div className="dash-hero glass">
        <div>
          <div className="dash-hello">
            {hello}
            {data?.name ? `, ${data.name}` : ""} <span className="emoji">{icon}</span>
          </div>
          <div className="dash-time">
            {now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
            <span> · {now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</span>
          </div>
          <div className="dash-stats">
            <span>🎵 {data?.plays_today ?? 0} songs today</span>
            <span>❤️ {data?.favourites ?? 0} favourites</span>
          </div>
        </div>
        <div className="dash-mood">
          <span className="dash-mood-emoji">{mood ? mEmoji : "📷"}</span>
          <span>{mood ? mText : "Reading your mood…"}</span>
        </div>
      </div>

      {!!data?.events.length && (
        <div className="dash-plan">
          <span className="dash-plan-title">📅 Coming up</span>
          {data.events.slice(0, 4).map((e, i) => (
            <span key={i} className="plan-chip">
              <b>{when(e.date)}</b> {e.content}
            </span>
          ))}
        </div>
      )}

      <div className="tiles">
        <button className="tile t-home" onClick={onOpenHome}>
          <span className="tile-icon">🏡</span>
          <b>Home Mode</b>
          <small>Missing home? 💜</small>
        </button>
        <button className="tile t-live" onClick={() => onGoto("live")}>
          <span className="tile-icon">🎙️</span>
          <b>Talk to Aura</b>
          <small>Just say it</small>
        </button>
        <button className="tile t-fun" onClick={() => onGoto("fun")}>
          <span className="tile-icon">🎨</span>
          <b>Play</b>
          <small>Emoji, doodle, air-write</small>
        </button>
        <button className="tile t-log" onClick={() => onGoto("log")}>
          <span className="tile-icon">👨‍👩‍👦</span>
          <b>Family</b>
          <small>{newNotes ? `🔔 ${newNotes} new voice notes` : "Calls, voice notes"}</small>
        </button>
        <button className="tile t-party" onClick={onParty}>
          <span className="tile-icon">🎉</span>
          <b>Party mode</b>
          <small>Everyone's vibe</small>
        </button>
        <button className="tile t-fav" onClick={onPlayFavourites} disabled={!data?.favourites}>
          <span className="tile-icon">❤️</span>
          <b>Favourites</b>
          <small>{data?.favourites ? `${data.favourites} songs you love` : "Like songs to fill this"}</small>
        </button>
      </div>
    </section>
  );
}
