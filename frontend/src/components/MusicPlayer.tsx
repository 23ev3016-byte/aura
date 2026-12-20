import { useEffect, useRef, useState } from "react";
import type { JourneyPlan, JourneyProgress, JourneyRequest } from "../lib/journey";
import type { Emotion } from "../lib/emotionModel";
import { djLine, speak } from "../lib/djVoice";
import { confetti } from "../lib/confetti";
import { API, apiFetch, errorText } from "../lib/api";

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

type Props = {
  mood: Emotion | null;
  request: ChatRequest | null;
  control: ControlCmd | null;
  duck: DuckState;
  journey?: JourneyRequest | null; // 🌈 mood safar
  followQuery?: string | null; // 🎉 party: agla gaana is query se (chal raha gaana nahi kat-ta)
  onJourney?: (p: JourneyProgress) => void;
};

export default function MusicPlayer({ mood, request, control, duck, journey, onJourney, followQuery }: Props) {
  const holderRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;
  const playedRef = useRef<Set<string>>(new Set());
  const queryRef = useRef<string | null>(null); // chat/Live se aayi query (yaad rahegi)
  // 🌈 Safar: kaunsa padaav (i), us padaav mein kitne gaane baj chuke (n)
  const journeyRef = useRef<{ plan: JourneyPlan; i: number; n: number } | null>(null);
  const onJourneyRef = useRef(onJourney);
  onJourneyRef.current = onJourney;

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
  const [playing, setPlaying] = useState(false); // ▶/⏸ button ke liye
  const [showVideo, setShowVideo] = useState(false); // 📺 video dikhao / chhupao
  const [showSleep, setShowSleep] = useState(false); // 😴 timer ke options
  const [full, setFull] = useState(false); // 🖼️ Now Playing poori screen
  const [liked, setLiked] = useState<string | null>(null); // kis gaane ko ❤️ kiya (videoId)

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
    apiFetch(`${API}/api/plays/${cur.id}/finish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listened, ended }),
      keepalive: true, // page band ho rahi ho tab bhi pahunch jaaye
    }).catch(() => {});
  }

  // Naya gaana database mein likho (face/chat wale; Live wale backend khud likhta hai)
  async function logPlay(s: Song, m: string, q: string | null): Promise<number | null> {
    try {
      const r = await apiFetch(`${API}/api/plays`, {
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
    let m: Emotion = moodRef.current ?? "neutral";
    let q = queryRef.current;
    let stepLabel: string | null = null;
    const j = given ? null : journeyRef.current;
    if (j && j.i >= j.plan.steps.length) {
      // 🌈 Safar poora → aakhri padaav ki vibe chalti rahe
      journeyRef.current = null;
      onJourneyRef.current?.({ plan: j.plan, step: j.plan.steps.length - 1, done: true });
      if (!say && !silent) say = `Safar poora hua, ${j.plan.steps[j.plan.steps.length - 1].label} tak pahunch gaye. Ab yahi vibe chalti rahegi.`;
    } else if (j) {
      const st = j.plan.steps[j.i];
      q = st.query;
      m = st.mood;
      queryRef.current = st.query;
      setChatMode(true);
      stepLabel = `🌈 ${st.emoji} ${st.label} (${j.i + 1}/${j.plan.steps.length})`;
      if (j.n === 0 && !say) say = st.say; // naya padaav → Aura ki ek line
      onJourneyRef.current?.({ plan: j.plan, step: j.i, done: false });
      j.n += 1;
      if (j.n >= j.plan.per_stage) {
        j.i += 1;
        j.n = 0;
      }
    }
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
        const res = await apiFetch(url);
        if (!res.ok) throw new Error(await errorText(res, "Backend error"));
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
      // Title neeche alag dikhta hai → yahan sirf "kis liye" (pehle "Podcast: <title>" do baar aata tha)
      setLabel(kindTag ?? stepLabel ?? (q ? `"${q}"` : `${m} mood`));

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
              setPlaying(e.data === YT.PlayerState.PLAYING || e.data === YT.PlayerState.BUFFERING);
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
    if (journeyRef.current) {
      // Naya gaana maanga → safar ruk gaya
      onJourneyRef.current?.(null);
      journeyRef.current = null;
    }
    queryRef.current = request.query;
    setChatMode(true);
    playNext(request.reply, request.silent, request.song ? { song: request.song, playId: request.playId } : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqId]);

  // 🎉 Party ki vibe badli → agla gaana nayi vibe ka
  useEffect(() => {
    if (followQuery && !journeyRef.current) queryRef.current = followQuery;
  }, [followQuery]);

  // 🌈 Naya safar shuru
  const journeyId = journey?.id;
  useEffect(() => {
    if (!journey) return;
    if (!journey.plan.steps.length) {
      // ✕ Roko (khaali plan) → safar band, gaana chalta rahe
      journeyRef.current = null;
      onJourneyRef.current?.(null);
      return;
    }
    journeyRef.current = { plan: journey.plan, i: 0, n: 0 };
    const first = journey.plan.steps[0].say;
    playNext(journey.silent ? undefined : `${journey.say ?? journey.plan.intro} ${first}`, journey.silent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journeyId]);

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
      case "like": // 👍 gesture: abhi wala gaana favourite
        doLike();
        break;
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

  // ❤️ Abhi wala gaana favourite + confetti
  function doLike(from?: { x: number; y: number }) {
    const cur = playRef.current;
    if (!cur || !song) {
      setToast("👍 Abhi koi gaana nahi baj raha");
      return;
    }
    const vid = song.videoId;
    confetti(from?.x, from?.y);
    setLiked(vid);
    apiFetch(`${API}/api/plays/${cur.id}/like`, { method: "POST" })
      .then((r) => r.json())
      .then((j) => setToast(`❤️ "${(j.title ?? "Ye gaana").slice(0, 40)}" favourites mein`))
      .catch(() => {
        setLiked(null);
        setToast("❌ Like save nahi hua");
      });
  }
  const likeAt = (e: React.MouseEvent) => doLike({ x: e.clientX, y: e.clientY });

  // Esc dabao → poori screen band
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);
  const isLiked = !!song && liked === song.videoId;
  const bigArt = song ? `https://i.ytimg.com/vi/${song.videoId}/hqdefault.jpg` : "";

  function togglePlay() {
    const p = playerRef.current;
    if (!song) return playNext();
    if (p?.getPlayerState?.() === 1) p.pauseVideo?.();
    else p?.playVideo?.();
  }

  const sleepLeft = sleepAt ? Math.max(1, Math.ceil((sleepAt - Date.now()) / 60000)) : 0;

  return (
    <>
      {/* 📺 YouTube video: chhupa ho tab bhi poore size ka (warna YouTube band ho jaata hai) */}
      <div className={`dock-video ${showVideo && song ? "open" : ""}`}>
        <div ref={holderRef} />
      </div>

      <section className="dock glass">
        <div className="dock-bar">
          {song?.thumbnail ? (
            <img className={`dock-art ${playing ? "spinning" : ""}`} src={song.thumbnail} alt="" onClick={() => setFull(true)} title="🖼️ Poori screen" />
          ) : (
            <button className="dock-art" onClick={() => playNext()} title="Shuru karo">🎵</button>
          )}
          <div className="dock-info" onClick={() => song && setFull(true)} style={{ cursor: song ? "pointer" : "default" }}>
            <div className="dock-title">{song ? song.title : "Aura — tumhara mood, tumhare gaane"}</div>
            <div className="dock-sub">
              {song ? song.channel : "▶ dabao ya Aura se baat karo"}
              {label && <> · 🎧 {label}</>}
            </div>
          </div>
          <div className="dock-ctrl">
            <button className="icon-btn big" onClick={togglePlay} disabled={loading} title={playing ? "Roko" : "Chalao"}>
              {loading ? "⏳" : playing ? "⏸" : "▶"}
            </button>
            <button className="icon-btn" onClick={() => playNext()} disabled={loading} title="Agla gaana">⏭</button>
            <button className={`icon-btn ${isLiked ? "liked" : ""}`} onClick={likeAt} disabled={!song} title="Pasand aaya (favourite)">
              {isLiked ? "❤️" : "🤍"}
            </button>
            <button className={`icon-btn ${djOn ? "on" : ""}`} onClick={() => setDjOn((v) => !v)} title={`DJ ${djOn ? "on" : "off"}`}>🎙️</button>
            <button className={`icon-btn ${showVideo ? "on" : ""}`} onClick={() => setShowVideo((v) => !v)} disabled={!song} title="Video">📺</button>
            <button className={`icon-btn ${sleepAt ? "on" : ""}`} onClick={() => setShowSleep((v) => !v)} title="Sleep timer">😴</button>
          </div>
          <div className="dock-vol">
            <span>{volume === 0 ? "🔇" : volume < 50 ? "🔉" : "🔊"}</span>
            <input type="range" min={0} max={100} step={5} value={volume} onChange={(e) => changeVolume(Number(e.target.value))} />
            <span style={{ width: 34 }}>{volume}%</span>
          </div>
        </div>

        <div className="dock-extra">
          {showSleep &&
            (sleepAt ? (
              <>
                <span>😴 {sleepLeft} min mein apne aap band</span>
                <button className="chip" onClick={() => setSleepTimer(0)}>✕ Timer hatao</button>
              </>
            ) : (
              <>
                <span>😴 Band karo:</span>
                {[15, 30, 60].map((m) => (
                  <button key={m} className="chip" onClick={() => { setSleepTimer(m); setShowSleep(false); }}>{m} min</button>
                ))}
              </>
            ))}
          {!showSleep && sleepAt && <span>😴 {sleepLeft} min</span>}
          {chatMode && (
            <button
              className="chip"
              onClick={() => {
                queryRef.current = null;
                setChatMode(false);
              }}
            >
              😀 Face mood par wapas
            </button>
          )}
          {DUCK_LABEL[duck] && <span>{DUCK_LABEL[duck]}</span>}
          {toast && <span style={{ color: "var(--accent-2)", fontWeight: 700 }}>{toast}</span>}
          {error && <span style={{ color: "tomato" }}>❌ {error}</span>}
        </div>
      </section>

      {/* 🖼️ Now Playing — poori screen */}
      {full && song && (
        <div className="np" onClick={(e) => e.target === e.currentTarget && setFull(false)}>
          <div className="np-bg" style={{ backgroundImage: `url(${bigArt})` }} />
          <button className="np-close icon-btn" onClick={() => setFull(false)} title="Band karo">✕</button>
          <div className={`vinyl ${playing ? "spin" : ""}`}>
            <img src={bigArt} alt="" />
          </div>
          <div className="np-title">{song.title}</div>
          <div className="np-sub">
            {song.channel}
            {label && <> · 🎧 {label}</>}
          </div>
          <div className={`bars ${playing ? "on" : ""}`}>
            {Array.from({ length: 24 }, (_, i) => (
              <i key={i} style={{ animationDelay: `${(i * 137) % 900}ms`, animationDuration: `${600 + ((i * 89) % 500)}ms` }} />
            ))}
          </div>
          <div className="np-ctrl">
            <button className={`icon-btn ${isLiked ? "liked" : ""}`} onClick={likeAt} title="Pasand aaya">{isLiked ? "❤️" : "🤍"}</button>
            <button className="icon-btn big xl" onClick={togglePlay} disabled={loading}>{loading ? "⏳" : playing ? "⏸" : "▶"}</button>
            <button className="icon-btn" onClick={() => playNext()} disabled={loading} title="Agla">⏭</button>
            <button className={`icon-btn ${showVideo ? "on" : ""}`} onClick={() => { setShowVideo((v) => !v); setFull(false); }} title="Video">📺</button>
          </div>
          <div className="np-vol">
            <span>{volume === 0 ? "🔇" : volume < 50 ? "🔉" : "🔊"}</span>
            <input type="range" min={0} max={100} step={5} value={volume} onChange={(e) => changeVolume(Number(e.target.value))} />
            <span>{volume}%</span>
          </div>
          {toast && <div className="np-toast">{toast}</div>}
        </div>
      )}
    </>
  );
}
