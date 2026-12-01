import { useRef, useState } from "react";
import type { Emotion } from "../lib/emotionModel";
import { djLine, speak } from "../lib/djVoice";

type Song = { videoId: string; title: string; channel: string; thumbnail: string };

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    YT: any;
    onYouTubeIframeAPIReady: () => void;
  }
}

// YouTube ka official player script ek baar load karo
function loadYouTubeAPI(): Promise<any> {
  return new Promise((resolve) => {
    if (window.YT?.Player) return resolve(window.YT);
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    if (!document.getElementById("yt-api")) {
      const s = document.createElement("script");
      s.id = "yt-api";
      s.src = "https://www.youtube.com/iframe_api";
      document.body.appendChild(s);
    }
  });
}

const btn: React.CSSProperties = {
  padding: "10px 18px", borderRadius: 999, border: "none",
  background: "#a78bfa", color: "#111", fontWeight: 700, cursor: "pointer",
};

export default function MusicPlayer({ mood }: { mood: Emotion | null }) {
  const holderRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;
  const playedRef = useRef<Set<string>>(new Set());
    const [djOn, setDjOn] = useState(true);
  const djRef = useRef(djOn);
  djRef.current = djOn;

  const [song, setSong] = useState<Song | null>(null);
  const [playingFor, setPlayingFor] = useState<Emotion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function playNext() {
    const m = moodRef.current ?? "neutral";
    setLoading(true);
    setError(null);
    try {
      // 1) Backend se is mood ke gaane lo
      const res = await fetch(`http://localhost:8000/api/songs?mood=${m}`);
      if (!res.ok) throw new Error(`Backend error ${res.status}`);
      const data: { songs: Song[] } = await res.json();

      // 2) Jo gaane abhi tak nahi baje, unme se random chuno
      const fresh = data.songs.filter((s) => !playedRef.current.has(s.videoId));
      const pool = fresh.length ? fresh : data.songs;
      if (!pool.length) throw new Error("Koi gaana nahi mila");
      const next = pool[Math.floor(Math.random() * pool.length)];
      playedRef.current.add(next.videoId);
      setSong(next);
      setPlayingFor(m);
            // DJ pehle bolega, phir gaana
      if (djRef.current) await speak(djLine(m, next.title));

      // 3) YouTube player mein bajao
      const YT = await loadYouTubeAPI();
      if (!playerRef.current) {
        const el = document.createElement("div");
        holderRef.current!.appendChild(el);
        playerRef.current = new YT.Player(el, {
          videoId: next.videoId,
          width: "100%",
          height: "100%",
          playerVars: { autoplay: 1, playsinline: 1 },
          events: {
            // Gaana khatam → agla gaana, us waqt ke mood ke hisaab se
            onStateChange: (e: { data: number }) => {
              if (e.data === YT.PlayerState.ENDED) playNext();
            },
          },
        });
      } else {
        playerRef.current.loadVideoById(next.videoId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section style={{ maxWidth: 760, margin: "32px auto 0", textAlign: "left" }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <button onClick={playNext} disabled={loading} style={btn}>
          {loading ? "⏳ ..." : song ? "⏭ Next song" : "▶ Start Aura"}
        </button>
                <button
          onClick={() => setDjOn((v) => !v)}
          style={{ ...btn, background: djOn ? "#a78bfa" : "#444", color: djOn ? "#111" : "#eee" }}
        >
          🎙️ DJ {djOn ? "on" : "off"}
        </button>
        {playingFor && <span>🎧 Playing for <b>{playingFor}</b> mood</span>}
        {mood && playingFor && mood !== playingFor && (
          <span style={{ opacity: 0.7 }}>(mood ab {mood} hai, agla gaana uske hisaab se)</span>
        )}
      </div>

      {error && <p style={{ color: "tomato" }}>❌ {error}</p>}

      {song && (
        <p style={{ margin: "12px 0 8px" }}>
          <b>{song.title}</b>
          <br />
          <span style={{ opacity: 0.7 }}>{song.channel}</span>
        </p>
      )}

      <div
        ref={holderRef}
        style={{
          aspectRatio: "16 / 9", width: "100%", borderRadius: 16,
          overflow: "hidden", background: song ? "#000" : "transparent",
        }}
      />
    </section>
  );
}