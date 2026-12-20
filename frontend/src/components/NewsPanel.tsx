import { useEffect, useState } from "react";
import { API, apiFetch, errorText } from "../lib/api";
import { speak, stopSpeaking } from "../lib/djVoice";

// 📰 Khabrein: Google News ki asli headlines (backend /api/news). Aura apni taraf se khabar nahi banati.
export type NewsItem = { title: string; source: string; link: string; published: string | null };
export type NewsResult = { label: string; items: NewsItem[] };

const TOPICS: [string, string][] = [
  ["top", "🔥 Aaj"], ["india", "🇮🇳 Desh"], ["world", "🌍 Duniya"], ["sports", "🏏 Khel"], ["tech", "💻 Tech"],
  ["entertainment", "🎬 Bollywood"], ["business", "💼 Business"], ["science", "🔭 Science"], ["health", "🩺 Sehat"],
];

function ago(iso: string | null) {
  if (!iso) return "";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!isFinite(min) || min < 0) return "";
  if (min < 60) return `${min} min pehle`;
  if (min < 48 * 60) return `${Math.round(min / 60)} ghante pehle`;
  return `${Math.round(min / 1440)} din pehle`;
}

export function NewsList({ items, max = 6 }: { items: NewsItem[]; max?: number }) {
  return (
    <ol className="news-list">
      {items.slice(0, max).map((n) => (
        <li key={n.link || n.title}>
          <a href={n.link} target="_blank" rel="noopener noreferrer">{n.title}</a>
          <span className="news-meta">
            {n.source}
            {n.published && ago(n.published) ? ` · ${ago(n.published)}` : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}

function spokenNews(r: NewsResult, k = 3) {
  if (!r.items.length) return "Abhi khabrein nahi mil paayi.";
  return `${r.label}: ` + r.items.slice(0, k).map((n, i) => `${i + 1}) ${n.title}.`).join(" ");
}

// Chat / Live ne khabrein di → har tab par dikhne wala card
export function NewsCard({ news, onClose }: { news: NewsResult; onClose: () => void }) {
  return (
    <div className="glass news-card">
      <div className="news-head">
        <b>📰 {news.label}</b>
        <button className="chip" onClick={onClose} aria-label="Band karo">✕</button>
      </div>
      {news.items.length ? <NewsList items={news.items} /> : <p>Abhi khabrein nahi mil paayi.</p>}
      <p className="news-foot">Google News se, asli headlines. Poori khabar ke liye heading dabao.</p>
    </div>
  );
}

// 🏠 Home par: topic chuno, padho ya 🔊 suno
export default function NewsPanel({ gentle = false }: { gentle?: boolean }) {
  const [topic, setTopic] = useState("top");
  const [lang, setLang] = useState<"hi" | "en">(() => (localStorage.getItem("aura_news_lang") === "en" ? "en" : "hi"));
  const [data, setData] = useState<NewsResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch(`${API}/api/news?topic=${topic}&lang=${lang}&n=6${gentle ? "&gentle=true" : ""}`)
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error(await errorText(r)))))
      .then((j: NewsResult) => {
        if (cancelled) return;
        setData(j);
        setError(null);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [topic, lang, gentle]);

  function pick(t: string) {
    if (t === topic) return;
    setLoading(true);
    setTopic(t);
  }

  function switchLang() {
    const l = lang === "hi" ? "en" : "hi";
    localStorage.setItem("aura_news_lang", l);
    setLoading(true);
    setLang(l);
  }

  async function listen() {
    if (!data) return;
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    setSpeaking(true);
    try {
      await speak(spokenNews(data));
    } finally {
      setSpeaking(false);
    }
  }

  return (
    <div className="glass news-panel">
      <div className="news-head">
        <b>📰 Khabrein</b>
        <button className="chip" onClick={switchLang} aria-label="Bhasha badlo">{lang === "hi" ? "हिं" : "EN"}</button>
        <button className="chip" onClick={listen} disabled={!data?.items.length}>{speaking ? "⏹ Roko" : "🔊 Suno"}</button>
      </div>
      <div className="news-topics" role="tablist">
        {TOPICS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={topic === k} className={`chip ${topic === k ? "active" : ""}`} onClick={() => pick(k)}>
            {l}
          </button>
        ))}
      </div>
      {gentle && <p className="news-foot">💛 Mood thoda bhaari laga, isliye dukh wali khabrein chhupa di hain.</p>}
      {error && <p>❌ {error}</p>}
      {loading && !data && <p style={{ opacity: 0.6 }}>⏳ Khabrein aa rahi hain...</p>}
      {data && (data.items.length ? <NewsList items={data.items} /> : <p>Abhi is topic ki khabrein nahi mil paayi.</p>)}
      <p className="news-foot">Google News se, asli headlines. Ya Aura se bolo: "aaj ki khabar sunao".</p>
    </div>
  );
}
