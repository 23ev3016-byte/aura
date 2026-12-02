import { useEffect, useRef, useState } from "react";
import type { Emotion } from "../lib/emotionModel";
import { djLine, speak } from "../lib/djVoice";

type Song = { videoId: string; title: string; channel: string; thumbnail: string };
export type ChatRequest = { id: number; query: string; reply: string; mood: Emotion; silent?: boolean };
export type ControlCmd = { id: number; action: string; level?: number };
// off = Live band | idle = koi nahi bol raha | user = tum bol rahe ho | speaking = Aura bol rahi hai
export type DuckState = "off" | "idle" | "user" | "speaking";

// Asli volume = tumhara volume × ye factor
const DUCK_FACTOR: Record<DuckState, number> = { off: 1, idle: 1, user: 0.35, speaking: 0.12 };
const DUCK_LABEL: Record<DuckState, string> = {
  off: "",
  idle: "🎧 Aura sun rahi hai · gaana full",
  user: "🗣️ Tum bol rahe ho · gaana 35%",
  speaking: "💬 Aura bol rahi hai · gaana 12%",
};

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    YT: any;
    onYouTubeIframeAPIReady: () => void;
  }
}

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

type Props = {
  mood: Emotion | null;
  request: ChatRequest | null;
  control: ControlCmd | null;
  duck: DuckState;
};

export default function MusicPlayer({ mood, request, control, duck }: Props) {
  const holderRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;
  const playedRef = useRef<Set<string>>(new Set());
  const queryRef = useRef<string | null>(null); // chat/Live se aayi query (yaad rahegi)

  const baseVolRef = useRef(100); // user ka chuna hua volume (ducking ke baad yahin wapas)
  const duckRef = useRef(duck);
  duckRef.current = duck;
  const [volume, setVolume] = useState(100); // slider ke liye

  const [djOn, setDjOn] = useState(true);
  const djRef = useRef(djOn);
  djRef.current = djOn;

  const [song, setSong] = useState<Song | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [chatMode, setChatMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Asli volume = user volume × ducking
  function applyVolume() {
    const v = Math.round(baseVolRef.current * DUCK_FACTOR[duckRef.current]);
    playerRef.current?.setVolume?.(v);
  }

  // User ka volume badlo (aawaaz ya slider se) → yaad rahega
  function changeVolume(v: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(v)));
    baseVolRef.current = clamped;
    setVolume(clamped);
    applyVolume();
  }

  async function playNext(say?: string, silent = false) {
    const m = moodRef.current ?? "neutral";
    const q = queryRef.current;
    setLoading(true);
    setError(null);
    try {
      // 1) Backend se gaane: query ho toh usse, warna mood se
      let url = `http://localhost:8000/api/songs?mood=${m}`;
      if (q) url += `&q=${encodeURIComponent(q)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Backend error ${res.status}`);
      const data: { songs: Song[] } = await res.json();

      // 2) Naya gaana chuno (jo pehle nahi baja)
      const fresh = data.songs.filter((s) => !playedRef.current.has(s.videoId));
      const pool = fresh.length ? fresh : data.songs;
      if (!pool.length) throw new Error("Koi gaana nahi mila");
      const next = pool[Math.floor(Math.random() * pool.length)];
      playedRef.current.add(next.videoId);
      setSong(next);
      setLabel(q ? `"${q}"` : `${m} mood`);

      // 3) DJ bole (Live mode mein chup, kyunki Aura khud bol rahi hai)
      playerRef.current?.pauseVideo?.();
      if (!silent) {
        if (say) await speak(say);
        else if (djRef.current) await speak(djLine(m, next.title));
      }

      // 4) YouTube par bajao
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
            onReady: () => applyVolume(),
            onStateChange: (e: { data: number }) => {
              if (e.data === YT.PlayerState.ENDED) playNext();
            },
          },
        });
      } else {
        playerRef.current.loadVideoById(next.videoId);
        applyVolume();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  // Chat/Live se nayi request aayi → uske hisaab se gaana
  const reqId = request?.id;
  useEffect(() => {
    if (!request) return;
    queryRef.current = request.query;
    setChatMode(true);
    playNext(request.reply, request.silent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqId]);

  // Live se music control (pause/resume/next/volume)
  const ctrlId = control?.id;
  useEffect(() => {
    if (!control) return;
    const p = playerRef.current;
    switch (control.action) {
      case "pause":
        p?.pauseVideo?.();
        break;
      case "resume":
        p?.playVideo?.();
        break;
      case "stop":
        p?.stopVideo?.();
        break;
      case "next":
        playNext(undefined, true);
        break;
      case "volume_up":
        changeVolume(baseVolRef.current + 20);
        break;
      case "volume_down":
        changeVolume(baseVolRef.current - 20);
        break;
      case "set_volume":
        if (typeof control.level === "number") changeVolume(control.level);
        break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctrlId]);

  // 🔇 Ducking: tum/Aura bolo toh gaana dheema, baatcheet khatam → wapas tumhare volume par
  useEffect(() => {
    applyVolume();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duck]);

  return (
    <section style={{ maxWidth: 760, margin: "32px auto 0", textAlign: "left" }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <button onClick={() => playNext()} disabled={loading} style={btn}>
          {loading ? "⏳ ..." : song ? "⏭ Next song" : "▶ Start Aura"}
        </button>
        <button
          onClick={() => setDjOn((v) => !v)}
          style={{ ...btn, background: djOn ? "#a78bfa" : "#444", color: djOn ? "#111" : "#eee" }}
        >
          🎙️ DJ {djOn ? "on" : "off"}
        </button>
        {chatMode && (
          <button
            onClick={() => {
              queryRef.current = null;
              setChatMode(false);
            }}
            style={{ ...btn, background: "#333", color: "#eee" }}
          >
            😀 Face mood par wapas
          </button>
        )}
        {label && <span>🎧 Playing for <b>{label}</b></span>}
      </div>

      {/* 🔊 Volume slider */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12 }}>
        <span>{volume === 0 ? "🔇" : volume < 50 ? "🔉" : "🔊"}</span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={volume}
          onChange={(e) => changeVolume(Number(e.target.value))}
          style={{ width: 200, accentColor: "#a78bfa" }}
        />
        <span style={{ width: 40 }}>{volume}%</span>
        {DUCK_LABEL[duck] && <span style={{ opacity: 0.6, fontSize: 12 }}>{DUCK_LABEL[duck]}</span>}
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