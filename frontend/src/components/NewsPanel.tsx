import { quietMusic } from "../lib/talk";
import { useEffect, useState } from "react";
import { API, apiFetch, errorText } from "../lib/api";
import { speak, stopSpeaking } from "../lib/djVoice";

// 📰 Khabrein: Google News ki asli headlines (backend /api/news). Aura apni taraf se khabar nahi banati.
export type NewsItem = { title: string; source: string; link: string; published: string | null };
export type NewsResult = { label: string; items: NewsItem[] };

const TOPICS: [string, string][] = [
  ["top", "🔥 Top"], ["india", "🇮🇳 India"], ["world", "🌍 World"], ["sports", "🏏 Sports"], ["tech", "💻 Tech"],
  ["entertainment", "🎬 Bollywood"], ["business", "💼 Business"], ["science", "🔭 Science"], ["health", "🩺 Health"],
];

function ago(iso: string | null) {
  if (!iso) return "";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!isFinite(min) || min < 0) return "";
  if (min < 60) return `${min}m ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)}h ago`;
  return `${Math.round(min / 1440)}d ago`;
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
  if (!r.items.length) return "No news right now.";
  return `${r.label}: ` + r.items.slice(0, k).map((n, i) => `${i + 1}) ${n.title}.`).join(" ");
}

// Chat / Live ne khabrein di → har tab par dikhne wala card
export function NewsCard({ news, onClose }: { news: NewsResult; onClose: () => void }) {
  return (
    <div className="glass news-card">
      <div className="news-head">
        <b>📰 {news.label}</b>
        <button className="chip" onClick={onClose} aria-label="Close">✕</button>
      </div>
      {news.items.length ? <NewsList items={news.items} /> : <p>No news right now.</p>}
      <p className="news-foot">From Google News. Tap a headline to read.</p>
    </div>
  );
}

// 🏠 Home par: topic chuno, padho ya 🔊 suno
export default function NewsPanel({ gentle = false }: { gentle?: boolean }) {
  const [topic, setTopic] = useState("top");
  const [lang, setLang] = useState<"hi" | "en">(() => (localStorage.getItem("aura_news_lang") === "hi" ? "hi" : "en"));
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
    quietMusic();
    setSpeaking(true);
    try {
      await speak(spokenNews(data), true);
    } finally {
      setSpeaking(false);
    }
  }

  return (
    <div className="glass news-panel">
      <div className="news-head">
        <b>📰 News</b>
        <button className="chip" onClick={switchLang} aria-label="Change language">{lang === "hi" ? "हिं" : "EN"}</button>
        <button className="chip" onClick={listen} disabled={!data?.items.length}>{speaking ? "⏹ Stop" : "🔊 Listen"}</button>
      </div>
      <div className="news-topics" role="tablist">
        {TOPICS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={topic === k} className={`chip ${topic === k ? "active" : ""}`} onClick={() => pick(k)}>
            {l}
          </button>
        ))}
      </div>
      {gentle && <p className="news-foot">💛 Heavy news hidden while you're feeling low.</p>}
      {error && <p>❌ {error}</p>}
      {loading && !data && <p style={{ opacity: 0.6 }}>⏳ Loading…</p>}
      {data && (data.items.length ? <NewsList items={data.items} /> : <p>Nothing on this topic right now.</p>)}
      <p className="news-foot">From Google News. Or ask Aura: "what's the news?"</p>
    </div>
  );
}
