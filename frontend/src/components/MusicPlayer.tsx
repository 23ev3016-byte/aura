import { useEffect, useRef, useState } from "react";
import type { Emotion } from "../lib/emotionModel";
import { djLine, speak } from "../lib/djVoice";

// kind: song (gaana) / story (📖 kahani) / podcast (🎧)
export type Song = { videoId: string; title: string; channel: string; thumbnail: string; duration?: number; kind?: string };
const KIND_ICON: Record<string, string> = { story: "📖 Kahani", podcast: "🎧 Podcast" };
// song + playId = Live mode mein backend ne gaana pehle hi chun liya hai
export type ChatRequest = {
  id: number;
  query: string;
  reply: string;
  mood: Emotion;
  silent?: boolean;
  song?: Song;
  playId?: number;
};

const API = "http://localhost:8000";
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

  // 😴 Sleep timer: itne baje gaana dheere-dheere band (fade = aakhri 30 sec mein volume 1 → 0)
  const fadeRef = useRef(1);
  const sleepTimersRef = useRef<number[]>([]);
  const [sleepAt, setSleepAt] = useState<number | null>(null);
  const [, setTick] = useState(0); // "23 min baaki" ko har 30 sec update karne ke liye
  const [toast, setToast] = useState<string | null>(null); // 👍 "favourite mein" jaisa chhota sandesh

  // 🎵 Abhi baj raha gaana (database mein iska play id) → kitna suna, ye baad mein bhejenge
  const playRef = useRef<{ id: number; duration: number } | null>(null);
  const kindRef = useRef("song"); // abhi kya baj raha hai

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
    const v = Math.round(baseVolRef.current * DUCK_FACTOR[duckRef.current] * fadeRef.current);
    playerRef.current?.setVolume?.(v);
  }

  // User ka volume badlo (aawaaz ya slider se) → yaad rahega
  function changeVolume(v: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(v)));
    baseVolRef.current = clamped;
    setVolume(clamped);
    applyVolume();
  }

  // 😴 Sleep timer: minutes = 0 → band karo
  function setSleepTimer(minutes: number) {
    sleepTimersRef.current.forEach((t) => window.clearTimeout(t));
    sleepTimersRef.current = [];
    fadeRef.current = 1;
    applyVolume();
    if (minutes <= 0) {
      setSleepAt(null);
      return;
    }
    const ms = minutes * 60000;
    const FADE_MS = 30000;
    setSleepAt(Date.now() + ms);
    const steps = 15;
    for (let i = 1; i <= steps; i++) {
      // aakhri 30 sec mein 15 kadmon mein dheema
      const t = window.setTimeout(() => {
        fadeRef.current = 1 - i / steps;
        applyVolume();
      }, Math.max(0, ms - FADE_MS) + (FADE_MS * i) / steps);
      sleepTimersRef.current.push(t);
    }
    sleepTimersRef.current.push(
      window.setTimeout(() => {
        finishCurrent();
        playerRef.current?.pauseVideo?.();
        fadeRef.current = 1; // agli baar normal volume
        applyVolume();
        setSleepAt(null);
        sleepTimersRef.current = [];
      }, ms + 500),
    );
  }

  useEffect(() => {
    if (!sleepAt) return;
    const t = window.setInterval(() => setTick((x) => x + 1), 30000);
    return () => window.clearInterval(t);
  }, [sleepAt]);

  useEffect(() => () => sleepTimersRef.current.forEach((t) => window.clearTimeout(t)), []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Purana gaana kitna suna → backend ko batao (favourites isi se bante hain)
  function finishCurrent(ended = false) {
    const cur = playRef.current;
    if (!cur) return;
    playRef.current = null;
    const pos = Number(playerRef.current?.getCurrentTime?.() ?? 0);
    const listened = ended ? cur.duration || pos : pos;
    fetch(`${API}/api/plays/${cur.id}/finish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listened, ended }),
      keepalive: true, // page band ho rahi ho tab bhi pahunch jaaye
    }).catch(() => {});
  }

  // Naya gaana database mein likho (face/chat wale; Live wale backend khud likhta hai)
  async function logPlay(s: Song, m: string, q: string | null): Promise<number | null> {
    try {
      const r = await fetch(`${API}/api/plays`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...s, mood: m, query: q, source: q ? "chat" : "face" }),
      });
      if (!r.ok) return null;
      return (await r.json()).id as number;
    } catch {
      return null; // log na ho toh bhi gaana bajta rahe
    }
  }

  async function playNext(say?: string, silent = false, given?: { song: Song; playId?: number }) {
    const m = moodRef.current ?? "neutral";
    const q = queryRef.current;
    setLoading(true);
    setError(null);
    finishCurrent(); // pichla gaana jitna suna, utna save
    try {
      let next: Song;
      let playId: number | null = null;
      if (given) {
        // 🎙️ Live: backend ne gaana chun ke database mein likh bhi diya hai
        next = given.song;
        playId = given.playId ?? null;
      } else {
        // 1) Backend se gaane: query ho toh usse, warna mood se
        let url = `${API}/api/songs?mood=${m}`;
        if (q) url += `&q=${encodeURIComponent(q)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Backend error ${res.status}`);
        const data: { songs: Song[] } = await res.json();

        // 2) Naya gaana chuno (jo pehle nahi baja)
        const fresh = data.songs.filter((s) => !playedRef.current.has(s.videoId));
        const pool = fresh.length ? fresh : data.songs;
        if (!pool.length) throw new Error("Koi gaana nahi mila");
        next = pool[Math.floor(Math.random() * pool.length)];
        playId = await logPlay(next, m, q);
      }
      playedRef.current.add(next.videoId);
      playRef.current = playId ? { id: playId, duration: next.duration ?? 0 } : null;
      setSong(next);
      kindRef.current = next.kind ?? "song";
      const kindTag = KIND_ICON[kindRef.current];
      setLabel(kindTag ? `${kindTag}: ${next.title}` : q ? `"${q}"` : `${m} mood`);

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
              if (e.data === YT.PlayerState.ENDED) {
                finishCurrent(true); // poora suna ✅
                // Kahani / podcast khatam → chup (apne aap agla gaana nahi)
                if (kindRef.current === "song") playNext();
              }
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
    playNext(request.reply, request.silent, request.song ? { song: request.song, playId: request.playId } : undefined);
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
        finishCurrent();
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
      case "toggle": // ✋ gesture: chal raha → roko, ruka → chalao
        if (p?.getPlayerState?.() === 1) p.pauseVideo?.();
        else p?.playVideo?.();
        break;
      case "like": {
        // 👍 gesture: abhi wala gaana favourite
        const cur = playRef.current;
        if (!cur) {
          setToast("👍 Abhi koi gaana nahi baj raha");
          break;
        }
        fetch(`${API}/api/plays/${cur.id}/like`, { method: "POST" })
          .then((r) => r.json())
          .then((j) => setToast(`❤️ "${j.title ?? "Ye gaana"}" favourites mein jud gaya`))
          .catch(() => setToast("❌ Like save nahi hua"));
        break;
      }
      case "sleep_timer":
        setSleepTimer(typeof control.level === "number" ? control.level : 30);
        break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctrlId]);

  // Tab/page band → jitna suna utna save
  useEffect(() => {
    const onHide = () => finishCurrent();
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

      {/* 😴 Sleep timer */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, flexWrap: "wrap", fontSize: 14 }}>
        {sleepAt ? (
          <>
            <span>😴 Gaana {Math.max(1, Math.ceil((sleepAt - Date.now()) / 60000))} min mein apne aap band hoga</span>
            <button onClick={() => setSleepTimer(0)} style={{ ...btn, padding: "6px 12px", background: "#333", color: "#eee" }}>
              ✕ Timer hatao
            </button>
          </>
        ) : (
          <>
            <span style={{ opacity: 0.7 }}>😴 Sleep timer:</span>
            {[15, 30, 60].map((m) => (
              <button key={m} onClick={() => setSleepTimer(m)} style={{ ...btn, padding: "6px 12px", background: "#2a2a35", color: "#eee" }}>
                {m} min
              </button>
            ))}
          </>
        )}
      </div>

      {toast && <p style={{ margin: "10px 0 0", color: "#f9a8d4", fontWeight: 700 }}>{toast}</p>}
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