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
  happy: ["😀", "Khush lag rahe ho!"],
  neutral: ["😌", "Shaant mood"],
  sad: ["🥺", "Thoda udaas lag rahe ho"],
  surprise: ["😮", "Kuch hairaan ho?"],
  angry: ["😤", "Thoda gussa?"],
  fear: ["😰", "Tension mein ho?"],
  disgust: ["😖", "Mood off?"],
  contempt: ["😒", "Bore ho rahe ho?"],
};

function greeting(h: number): [string, string] {
  if (h >= 5 && h < 12) return ["Good morning", "🌅"];
  if (h >= 12 && h < 17) return ["Good afternoon", "☀️"];
  if (h >= 17 && h < 21) return ["Good evening", "🌆"];
  return ["Good night", "🌙"];
}

// "2026-12-13" → "Aaj" / "Kal" / "15 Dec"
function when(date: string) {
  const today = new Date();
  const d = new Date(date + "T00:00:00");
  const diff = Math.round((d.getTime() - new Date(today.toDateString()).getTime()) / 86400000);
  if (diff === 0) return "Aaj";
  if (diff === 1) return "Kal";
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
            <span>🎵 Aaj {data?.plays_today ?? 0} gaane</span>
            <span>❤️ {data?.favourites ?? 0} favourites</span>
          </div>
        </div>
        <div className="dash-mood">
          <span className="dash-mood-emoji">{mood ? mEmoji : "📷"}</span>
          <span>{mood ? mText : "Camera mood padh raha hai..."}</span>
        </div>
      </div>

      {!!data?.events.length && (
        <div className="dash-plan">
          <span className="dash-plan-title">📅 Aage kya hai</span>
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
          <small>Ghar ki yaad aaye toh 💜</small>
        </button>
        <button className="tile t-live" onClick={() => onGoto("live")}>
          <span className="tile-icon">🎙️</span>
          <b>Aura se baat</b>
          <small>Bolo, Aura sunegi</small>
        </button>
        <button className="tile t-fun" onClick={() => onGoto("fun")}>
          <span className="tile-icon">🎨</span>
          <b>Fun inputs</b>
          <small>Emoji, doodle, hawa mein likho</small>
        </button>
        <button className="tile t-log" onClick={() => onGoto("log")}>
          <span className="tile-icon">👨‍👩‍👦</span>
          <b>Apne log</b>
          <small>{newNotes ? `🔔 ${newNotes} naye voice notes` : "Call, voice notes"}</small>
        </button>
        <button className="tile t-party" onClick={onParty}>
          <span className="tile-icon">🎉</span>
          <b>Party mode</b>
          <small>Sab ka mood, sab ke gaane</small>
        </button>
        <button className="tile t-fav" onClick={onPlayFavourites} disabled={!data?.favourites}>
          <span className="tile-icon">❤️</span>
          <b>Favourites chalao</b>
          <small>{data?.top_favourite ? data.top_favourite.slice(0, 32) : "Gaane like karo 👍"}</small>
        </button>
      </div>
    </section>
  );
}
