import { useEffect, useRef, useState, useLayoutEffect } from "react";
import type { JourneyPlan, JourneyProgress, JourneyRequest } from "../lib/journey";
import type { Emotion } from "../lib/emotionModel";
import { djLine, speak, upNext } from "../lib/djVoice";
import Icon from "./Icon";
import { onApp, tellApp } from "../lib/android";
import { setMusicOn } from "../lib/nowPlaying";
import { setTalk, talks, useTalk } from "../lib/talk";
import { clock, pickByFit } from "../lib/queue";
import { youtubeNext } from "../lib/youtubeNext";
import { isLiked as inLikes, setLike, useIsLiked } from "../lib/likes";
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
  queue?: Song[]; // 🎶 iske baad yeh gaane (list / search / library se chuna)
  log?: boolean; // user ne khud chuna → history mein player likhe
};

export type ControlCmd = { id: number; action: string; level?: number };
// off = Live band | idle = koi nahi bol raha | user = tum bol rahe ho | speaking = Aura bol rahi hai
export type DuckState = "off" | "idle" | "user" | "speaking";

// Asli volume = tumhara volume × ye factor
const DUCK_FACTOR: Record<DuckState, number> = { off: 1, idle: 1, user: 0.35, speaking: 0.12 };
const DUCK_LABEL: Record<DuckState, string> = {
  off: "",
  idle: "Aura is listening",
  user: "You're speaking, music is lower",
  speaking: "Aura is speaking, music is lower",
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
  onSong?: (videoId: string) => void; // list mein "abhi yeh baj raha" dikhane ke liye
};

export default function MusicPlayer({ mood, request, control, duck, journey, onJourney, followQuery, onSong }: Props) {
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
  const [showVideo, setShowVideo] = useState(() => localStorage.getItem("aura_video") !== "0"); // 📺 YouTube ka niyam: video dikhe (user chhupa sakta hai)
  const slotRef = useRef<HTMLDivElement>(null); // poori screen mein video ki jagah
  const videoRef = useRef<HTMLDivElement>(null);
  const [showSleep, setShowSleep] = useState(false); // 😴 timer ke options
  const [full, setFull] = useState(false); // 🖼️ Now Playing poori screen

  // 🎵 Abhi baj raha gaana (database mein iska play id) → kitna suna, ye baad mein bhejenge
  const playRef = useRef<{ id: number; duration: number } | null>(null);
  const kindRef = useRef("song"); // abhi kya baj raha hai

  const djOn = useTalk("dj"); // har gaane se pehle bolna: default band
  const holdRef = useRef(false); // ⏸ gaana load ho raha tha tabhi "ruko" aaya → load ho par baje nahi

  const [song, setSong] = useState<Song | null>(null);
  const queueRef = useRef<Song[]>([]); // 🎶 aage ke gaane
  const mixRef = useRef<Song[]>([]); // ▶ YouTube ne aage kya chuna
  const mixMoodRef = useRef<Emotion | null>(null); // kis mood mein yeh silsila shuru hua
  const partyRef = useRef(followQuery);
  partyRef.current = followQuery;
  const failsRef = useRef(0); // lagataar kitne gaane YouTube ne yahan nahi chalaye
  const historyRef = useRef<Song[]>([]); // ⏮ peeche ke gaane
  const songRef = useRef<Song | null>(null);
  const runRef = useRef(0); // jaldi-jaldi do gaane dabaye → sirf aakhri baje
  const [time, setTime] = useState({ at: 0, of: 0 });
  useEffect(() => {
    if (!song) return;
    const t = window.setInterval(() => {
      const p = playerRef.current;
      setTime({ at: Number(p?.getCurrentTime?.() ?? 0), of: Number(p?.getDuration?.() || song.duration || 0) });
    }, 500);
    return () => window.clearInterval(t);
  }, [song]);
  function seek(sec: number) {
    playerRef.current?.seekTo?.(sec, true);
    setTime((x) => ({ ...x, at: sec }));
  }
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
  async function logPlay(s: Song, m: string | null, q: string | null, source = q ? "chat" : "face"): Promise<number | null> {
    try {
      const r = await apiFetch(`${API}/api/plays`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...s, mood: m, query: q, source }),
      });
      if (!r.ok) return null;
      return (await r.json()).id as number;
    } catch {
      return null; // log na ho toh bhi gaana bajta rahe
    }
  }

  /** ▶ mixRef mein YouTube ke agle gaane hain? Safar, party aur mood badalne par nahi: wahan gaana mood se chunta hai. */
  async function fillMix(run: number, q: string | null, mood: Emotion | null): Promise<boolean> {
    const last = songRef.current;
    const p = playerRef.current;
    if (!last || !p?.cuePlaylist || kindRef.current !== "song" || journeyRef.current || partyRef.current) return false;
    if (!q && mood && mood !== mixMoodRef.current) {
      mixRef.current = [];
      return false;
    }
    const still = () => run === runRef.current;
    mixRef.current = mixRef.current.filter((s) => !playedRef.current.has(s.videoId));
    if (!mixRef.current.length) {
      const more = await youtubeNext(p, last, playedRef.current, still).catch(() => []);
      if (!still()) return false;
      mixRef.current = more;
    }
    return mixRef.current.length > 0;
  }

  async function playNext(say?: string, silent = false, given?: { song: Song; playId?: number; log?: boolean }) {
    const run = ++runRef.current;
    holdRef.current = false;
    let knownMood: Emotion | null = moodRef.current; // andaza nahi: pata na ho toh mood graph mein khaali
    if (!given && !journeyRef.current && queueRef.current.length) given = { song: queueRef.current.shift()!, log: true };
    let m: Emotion = moodRef.current ?? "neutral";
    let q = queryRef.current;
    let stepLabel: string | null = null;
    const j = given ? null : journeyRef.current;
    if (j && j.i >= j.plan.steps.length) {
      // 🌈 Safar poora → aakhri padaav ki vibe chalti rahe
      journeyRef.current = null;
      onJourneyRef.current?.({ plan: j.plan, step: j.plan.steps.length - 1, done: true });
      if (!say && !silent) say = `Journey complete. We made it to ${j.plan.steps[j.plan.steps.length - 1].label}. I'll keep this vibe going.`;
    } else if (j) {
      const st = j.plan.steps[j.i];
      q = st.query;
      m = st.mood;
      knownMood = st.mood;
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
        playId = given.playId ?? (given.log ? await logPlay(next, knownMood, null, "picked") : null);
      } else if (await fillMix(run, q, knownMood)) {
        // ▶ Line khatam → agla gaana YouTube ka chuna hua
        next = mixRef.current.shift()!;
        playId = await logPlay(next, knownMood, null, "autoplay");
      } else {
        if (run !== runRef.current) return;
        mixMoodRef.current = knownMood;
        // 1) Backend se gaane: query ho toh usse, warna mood se
        let data: { songs: (Song & { fit?: number })[] } = { songs: [] };
        if (!q && !knownMood) {
          // 🎧 Kuch maanga nahi, mood bhi pata nahi → uski pasand se
          data = await apiFetch(`${API}/api/recommend`).then((r) => (r.ok ? r.json() : data)).catch(() => data);
        }
        if (!data.songs.some((s) => !playedRef.current.has(s.videoId))) {
          let url = `${API}/api/songs?mood=${m}`;
          if (q) url += `&q=${encodeURIComponent(q)}`;
          const res = await apiFetch(url);
          if (!res.ok) throw new Error(await errorText(res, "Backend error"));
          data = await res.json();
        }

        // 2) Naya gaana chuno (jo pehle nahi baja)
        const fresh = data.songs.filter((s) => !playedRef.current.has(s.videoId));
        const pool = fresh.length ? fresh : data.songs;
        if (!pool.length) throw new Error("No songs found");
        next = pickByFit(pool, Math.random());
        playId = await logPlay(next, knownMood, q);
      }
      if (run !== runRef.current) return; // beech mein doosra gaana chun liya
      playedRef.current.add(next.videoId);
      if (songRef.current && songRef.current.videoId !== next.videoId) historyRef.current = [...historyRef.current, songRef.current].slice(-50);
      songRef.current = next;
      onSong?.(next.videoId);
      setTime({ at: 0, of: next.duration ?? 0 });
      playRef.current = playId ? { id: playId, duration: next.duration ?? 0 } : null;
      setSong(next);
      kindRef.current = next.kind ?? "song";
      const kindTag = KIND_ICON[kindRef.current];
      // Title neeche alag dikhta hai → yahan sirf "kis liye" (pehle "Podcast: <title>" do baar aata tha)
      setLabel(kindTag ?? stepLabel ?? (given ? null : moodRef.current && !q ? `${m} mood` : null));

      // 3) DJ bole (Live mode mein chup, kyunki Aura khud bol rahi hai)
      playerRef.current?.pauseVideo?.();
      if (!silent) {
        if (say) await speak(say);
        else if (talks("dj")) await speak(moodRef.current && !given ? djLine(m, next.title) : upNext(next.title));
      }
      if (run !== runRef.current) return;

      // 4) YouTube par bajao
      const YT = await loadYouTubeAPI();
      if (run !== runRef.current) return;
      if (!playerRef.current) {
        const el = document.createElement("div");
        holderRef.current!.appendChild(el);
        playerRef.current = new YT.Player(el, {
          videoId: next.videoId,
          width: "100%",
          height: "100%",
          playerVars: { autoplay: holdRef.current ? 0 : 1, playsinline: 1 },
          events: {
            onReady: () => applyVolume(),
            onError: () => {
              // Yeh video yahan nahi chalti (hataya gaya / is desh mein band) → atke nahi, agla
              if (kindRef.current !== "song" || ++failsRef.current > 4) return setError("YouTube can't play this one here.");
              setToast("YouTube can't play this one here. Trying the next song.");
              playNext(undefined, true);
            },
            onStateChange: (e: { data: number }) => {
              if (e.data === YT.PlayerState.PLAYING) failsRef.current = 0;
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
        if (holdRef.current) playerRef.current.cueVideoById(next.videoId);
        else playerRef.current.loadVideoById(next.videoId);
        applyVolume();
      }
    } catch (err) {
      if (run === runRef.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (run === runRef.current) setLoading(false);
    }
  }

  // ⏮ 3 sec se zyada baj chuka → shuru se; warna pichla gaana
  function playPrev() {
    const prev = historyRef.current[historyRef.current.length - 1];
    if (!prev || time.at > 3) return seek(0);
    historyRef.current = historyRef.current.slice(0, -1);
    if (songRef.current) queueRef.current.unshift(songRef.current);
    songRef.current = null; // history mein dobara na jude
    playNext(undefined, true, { song: prev, log: true });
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
    queryRef.current = request.query || null;
    queueRef.current = request.queue ? [...request.queue] : [];
    mixRef.current = [];
    mixMoodRef.current = moodRef.current;
    setChatMode(!!request.query);
    playNext(request.reply, request.silent, request.song ? { song: request.song, playId: request.playId, log: request.log } : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqId]);

  // 🎉 Party ki vibe badli → agla gaana nayi vibe ka
  useEffect(() => {
    if (followQuery && !journeyRef.current) {
      queryRef.current = followQuery;
      queueRef.current = [];
    }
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
    queueRef.current = [];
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
        holdRef.current = true;
        p?.pauseVideo?.();
        break;
      case "resume":
        holdRef.current = false;
        p?.playVideo?.();
        break;
      case "previous":
        playPrev();
        break;
      case "open":
        if (song) setFull(true);
        else setToast("Nothing is playing");
        break;
      case "close":
        setFull(false);
        break;
      case "video_on":
      case "video_off":
        saveVideo(control.action === "video_on");
        break;
      case "stop":
        holdRef.current = true;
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

  // ❤️ Dil: dabao = playlist mein, dobara = hatao. Ishara / awaaz se sirf like (galti se hate nahi)
  async function doLike(from?: { x: number; y: number }) {
    if (!song) return setToast("Nothing is playing");
    const s = song;
    const on = from ? !inLikes(s.videoId) : true;
    if (on) confetti(from?.x, from?.y);
    const ok = await setLike(s, on);
    setToast(!ok ? "Couldn't save the like. Try again." : on ? `Added "${s.title.slice(0, 40)}" to Liked songs` : "Removed from Liked songs");
  }
  const likeAt = (e: React.MouseEvent) => doLike({ x: e.clientX, y: e.clientY });

  // 📺 Android app: gaana chal raha ho aur Home dabao → chhoti tairti video (picture-in-picture)
  useEffect(() => { setMusicOn(playing); tellApp(playing ? "playing" : "paused"); return () => setMusicOn(false); }, [playing]);
  const goFullscreen = () => { videoRef.current?.requestFullscreen?.().catch(() => setToast("Full screen isn't available here")); };
  useEffect(() => onApp((e) => {
    if (e.type === "pip") document.body.classList.toggle("pip", e.value);
    if (e.type === "pipclosed") playerRef.current?.pauseVideo?.();
  }), []);
  function saveVideo(on: boolean) { localStorage.setItem("aura_video", on ? "1" : "0"); setShowVideo(on); }
  const toggleVideo = () => saveVideo(!showVideo);

  // Esc dabao → poori screen band
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);
  // 📺 Poori screen: wahi YouTube player (naya banaye bina) cover ki jagah par rakho
  useLayoutEffect(() => {
    const slot = slotRef.current, box = videoRef.current;
    if (!full || !slot || !box) return;
    const place = () => {
      const r = slot.getBoundingClientRect();
      Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, bottom: "auto" });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(slot);
    const np = slot.parentElement!;
    ro.observe(np);
    np.addEventListener("scroll", place);
    np.addEventListener("animationend", place); // khulne ki animation ke baad sahi jagah
    return () => { ro.disconnect(); np.removeEventListener("scroll", place); np.removeEventListener("animationend", place); box.removeAttribute("style"); };
  }, [full, song]);
  const isLiked = useIsLiked(song?.videoId);
  const bigArt = song ? `https://i.ytimg.com/vi/${song.videoId}/hqdefault.jpg` : "";

  function togglePlay() {
    const p = playerRef.current;
    if (!song) return playNext();
    if (p?.getPlayerState?.() === 1) p.pauseVideo?.();
    else p?.playVideo?.();
  }

  const sleepLeft = sleepAt ? Math.max(1, Math.ceil((sleepAt - Date.now()) / 60000)) : 0;

  const playBtn = (big = false) => (
    <button className={`pl-play ${big ? "xl" : ""}`} onClick={togglePlay} disabled={loading} aria-label={playing ? "Pause" : "Play"}>
      {loading ? <i className="spin" /> : <Icon name={playing ? "pause" : "play"} size={big ? 32 : 22} />}
    </button>
  );
  const likeBtn = (
    <button className={`pl-btn ${isLiked ? "liked" : ""}`} onClick={likeAt} disabled={!song} aria-label="Like" aria-pressed={isLiked}>
      <Icon name={isLiked ? "heartFull" : "heart"} />
    </button>
  );
  const skip = (dir: "prev" | "next") => (
    <button className="pl-btn" onClick={() => (dir === "prev" ? playPrev() : playNext())} disabled={(dir === "prev" && !song) || (dir === "next" && loading)}
      aria-label={dir === "prev" ? "Previous" : "Next"}><Icon name={dir} /></button>
  );
  const bar = (
    <div className="pl-bar">
      <span>{clock(time.at)}</span>
      <input type="range" min={0} max={Math.max(1, Math.floor(time.of))} value={Math.min(Math.floor(time.at), Math.floor(time.of) || 1)} disabled={!song}
        onChange={(e) => seek(Number(e.target.value))} aria-label="Song position" aria-valuetext={`${clock(time.at)} of ${clock(time.of)}`}
        style={{ "--p": `${time.of ? Math.min(100, (time.at / time.of) * 100) : 0}%` } as React.CSSProperties} />
      <span>{clock(time.of)}</span>
    </div>
  );
  const tools = (
    <>
      <button className={`pl-btn ${djOn ? "on" : ""}`} onClick={() => setTalk("dj", !djOn)} aria-pressed={djOn} aria-label="Announce songs" title={`Aura announces each song: ${djOn ? "on" : "off"}`}><Icon name="dj" size={20} /></button>
      <button className={`pl-btn ${showVideo ? "on" : ""}`} onClick={toggleVideo} disabled={!song} aria-pressed={showVideo} aria-label="Small video" title="Small video on every screen"><Icon name="video" size={20} /></button>
      <button className={`pl-btn ${sleepAt ? "on" : ""}`} onClick={() => setShowSleep((v) => !v)} aria-expanded={showSleep} aria-label="Sleep timer" title="Sleep timer"><Icon name="moon" size={20} /></button>
    </>
  );
  const vol = (
    <label className="pl-vol"><Icon name="volume" size={20} />
      <input type="range" min={0} max={100} step={5} value={volume} onChange={(e) => changeVolume(Number(e.target.value))} aria-label="Volume"
        style={{ "--p": `${volume}%` } as React.CSSProperties} />
    </label>
  );
  const notes = (
    <div className="pl-notes" role="status">
      {showSleep && (sleepAt ? (
        <><span>Stops in {sleepLeft} min</span><button className="pill" onClick={() => setSleepTimer(0)}>Cancel timer</button></>
      ) : (
        <><span>Stop music after</span>{[15, 30, 60].map((m) => (
          <button key={m} className="pill" onClick={() => { setSleepTimer(m); setShowSleep(false); }}>{m} min</button>
        ))}</>
      ))}
      {!showSleep && sleepAt && <span>Stops in {sleepLeft} min</span>}
      {chatMode && mood && (
        <button className="pill" onClick={() => { queryRef.current = null; setChatMode(false); }}>Follow my face mood</button>
      )}
      {DUCK_LABEL[duck] && <span>{DUCK_LABEL[duck]}</span>}
      {toast && <b>{toast}</b>}
      {error && <span className="pl-err">{error}</span>}
    </div>
  );

  return (
    <>
      {/* 📺 YouTube video: chhoti (har screen) ya poori screen mein cover ki jagah. Chhupi ho tab bhi asli size (warna YouTube band) */}
      <div ref={videoRef} className={`dock-video ${song && (showVideo || full) ? "open" : ""} ${full ? "in-np" : ""}`}>
        <div ref={holderRef} />
      </div>
      {song && showVideo && !full && <button className="video-x" onClick={toggleVideo} aria-label="Hide video"><Icon name="close" size={18} /></button>}

      <section className="pl" aria-label="Player">
        <i className="pl-line" style={{ width: `${time.of ? Math.min(100, (time.at / time.of) * 100) : 0}%` }} />
        {notes}
        <div className="pl-row">
          <div className="pl-now">
            <button className="pl-open" onClick={() => (song ? setFull(true) : undefined)} disabled={!song} aria-label={song ? `Open player: ${song.title}` : "Nothing playing"}>
              {song?.thumbnail ? <img src={song.thumbnail} alt="" /> : <span className="pl-noart"><Icon name="aura" /></span>}
              <span className="pl-text">
                <b>{song ? song.title : "Nothing playing"}</b>
                <small>{song ? song.channel : "Search a song, or ask Aura"}{label && ` · ${label}`}</small>
              </span>
            </button>
            {song && likeBtn}
          </div>
          <div className="pl-mid">
            <div className="pl-ctrl">{skip("prev")}{playBtn()}{skip("next")}</div>
            {bar}
          </div>
          <div className="pl-tools">{tools}{vol}</div>
        </div>
      </section>

      {/* 🖼️ Now Playing — poori screen */}
      {full && song && (
        <div className="np" role="dialog" aria-modal="true" aria-label="Now playing">
          <div className="np-bg" style={{ backgroundImage: `url(${bigArt})` }} />
          <div className="np-top">
            <button className="pl-btn" onClick={() => setFull(false)} aria-label="Close player" autoFocus><Icon name="down" size={26} /></button>
            <span>{label ?? "Now playing"}</span>
            <i />
          </div>
          <div className="np-art" ref={slotRef} />
          <div className="np-head"><div><div className="np-title">{song.title}</div><div className="np-sub">{song.channel}</div></div>{likeBtn}</div>
          {bar}
          <div className="pl-ctrl np-ctrl">{skip("prev")}{playBtn(true)}{skip("next")}</div>
          <div className="np-tools">{tools}{document.fullscreenEnabled && <button className="pl-btn" onClick={goFullscreen} aria-label="Full screen video" title="Full screen video"><Icon name="expand" size={20} /></button>}{vol}</div>
          {notes}
        </div>
      )}
    </>
  );
}
