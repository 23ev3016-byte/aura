import { useCallback, useEffect, useRef, useState } from "react";
import MoodCamera from "./components/MoodCamera";
import MusicPlayer from "./components/MusicPlayer";
import type { ChatRequest, ControlCmd, DuckState, Song } from "./components/MusicPlayer";
import AuraChat from "./components/AuraChat";
import type { AskReq, ChatResult } from "./components/AuraChat";
import MessagesPage, { DraftCard, MessageBanner, useNewMessages } from "./components/Messages";
import type { Draft } from "./lib/whatsapp";
import HelplineCard from "./components/HelplineCard";
import LiveMode from "./components/LiveMode";
import type { BriefingReq, Mode as LiveModeState, PowerReq } from "./components/LiveMode";
import PowerCard, { MuteButton } from "./components/PowerCard";
import { MoodWatcher, greetLine } from "./lib/companion";
import { isMuted } from "./lib/mute";
import { DndBar, DndPicker } from "./components/DndBar";
import { applyDnd, setDnd, useDnd } from "./lib/dnd";
import { ReminderAlert, RemindersPage } from "./components/Reminders";
import { remindersChanged, useReminders } from "./lib/reminders";
import AuraOrb from "./components/AuraOrb";
import AuroraBg from "./components/AuroraBg";
import HomeFeed from "./components/HomeFeed";
import SearchPage from "./components/SearchPage";
import type { SearchReq } from "./components/SearchPage";
import LibraryPage from "./components/LibraryPage";
import type { LibraryView } from "./components/LibraryPage";
import { ArtistPage, ArtistsView, MoodPage } from "./components/Browse";
import { loadLikes, tasteChanged } from "./lib/likes";
import MorePage from "./components/MorePage";
import AppNav from "./components/AppNav";
import Icon from "./components/Icon";
import type { PlayFn } from "./components/SongRows";
import { PAGES, pageFromHash, spokenPage } from "./lib/pages";
import type { AppAction, Page, ScreenReq } from "./lib/pages";
import { coreTitle, restAfter } from "./lib/queue";
import NewsPanel, { NewsCard } from "./components/NewsPanel";
import InstallCard from "./components/InstallCard";
import JourneyPanel, { JourneyBar } from "./components/JourneyPanel";
import PartyMode from "./components/PartyMode";
import { VIBES } from "./lib/party";
import type { Vibe } from "./lib/party";
import type { Match } from "./lib/faceId";
import type { JourneyPlan, JourneyProgress, JourneyRequest } from "./lib/journey";
import type { NewsResult } from "./components/NewsPanel";
import SingSheet from "./components/SingSheet";
import { isMusicOn } from "./lib/nowPlaying";
import { setTalk } from "./lib/talk";
import HomeMode from "./components/HomeMode";
import WakeTrainer from "./components/WakeTrainer";
import type { OrbState } from "./components/AuraOrb";
import DailyCard from "./components/DailyCard";
import FunPanel from "./components/FunPanel";
import GestureControl from "./components/GestureControl";
import type { GestureAction } from "./components/GestureControl";
import MemoryPage from "./components/MemoryPage";
import NewNoteBanner from "./components/NewNoteBanner";
import FirstRunTour from "./components/FirstRunTour";
import HomePanel, { CallCard } from "./components/HomePanel";
import type { Contact } from "./components/HomePanel";
import { noteUrl } from "./components/VoiceNotes";
import type { VoiceNote } from "./components/VoiceNotes";
import type { LiveState } from "./components/LiveMode";
import type { Emotion } from "./lib/emotionModel";
import { onTtsSpeaking, speak } from "./lib/djVoice";
import type { Quick } from "./components/FunPanel";
import { API, apiFetch, getToken } from "./lib/api";
import { onApp, tellApp } from "./lib/android";
import { startShake } from "./lib/shake";
import type { Account } from "./components/AuthGate";

type Health = { status: string; message: string };

// 🎨 Themes (index.css mein html[data-theme] ke rang)
const THEMES: { id: string; name: string; dot: string }[] = [
  { id: "night", name: "Velvet", dot: "linear-gradient(135deg,#ff4d8d,#9d5cff)" },
  { id: "lavender", name: "Lavender", dot: "linear-gradient(135deg,#b9a3ff,#f9a8d4)" },
  { id: "sunset", name: "Sunset", dot: "linear-gradient(135deg,#fb923c,#f43f5e)" },
  { id: "ocean", name: "Ocean", dot: "linear-gradient(135deg,#22d3ee,#6366f1)" },
  { id: "neon", name: "Neon", dot: "linear-gradient(135deg,#a3e635,#e879f9)" },
];
function savedTheme() {
  try {
    return localStorage.getItem("aura_theme") || "night";
  } catch {
    return "night";
  }
}

// 🌈 Mood ke hisaab se background ki chamak
const MOOD_GLOW: Record<string, [string, string]> = {
  happy: ["rgba(253, 186, 116, 0.38)", "rgba(249, 168, 212, 0.30)"],
  surprise: ["rgba(253, 224, 71, 0.30)", "rgba(249, 168, 212, 0.28)"],
  sad: ["rgba(96, 165, 250, 0.32)", "rgba(45, 212, 191, 0.20)"],
  fear: ["rgba(167, 139, 250, 0.35)", "rgba(96, 165, 250, 0.22)"],
  angry: ["rgba(248, 113, 113, 0.30)", "rgba(251, 146, 60, 0.22)"],
  disgust: ["rgba(132, 204, 22, 0.22)", "rgba(185, 163, 255, 0.25)"],
  contempt: ["rgba(148, 163, 184, 0.25)", "rgba(185, 163, 255, 0.25)"],
  neutral: ["rgba(255, 77, 141, 0.22)", "rgba(157, 92, 255, 0.22)"],
};

// account: Google se login hua user (local mode mein null) · onLogout: login screen par wapas
type AppProps = { account?: Account | null; onLogout?: () => void };

function App({ account, onLogout }: AppProps) {
  const [backendOk, setBackendOk] = useState<boolean | null>(null);
  const [mood, setMood] = useState<Emotion | null>(null);
  const [request, setRequest] = useState<ChatRequest | null>(null);
  const [control, setControl] = useState<ControlCmd | null>(null);
  const [duck, setDuck] = useState<DuckState>("off");
  const [tab, setTabState] = useState<Page>(() => pageFromHash(window.location.hash));
  const setTab = useCallback((t: Page) => {
    setTabState(t);
    window.scrollTo(0, 0);
    if (window.location.hash !== `#${t}`) window.history.pushState(null, "", `#${t}`);
  }, []);
  useEffect(() => {
    const onPop = () => setTabState(pageFromHash(window.location.hash));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const [liveMode, setLiveMode] = useState<LiveModeState>("off"); // 🔮 orb ke liye
  const [theme, setTheme] = useState(savedTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("aura_theme", theme);
    } catch {
      /* save na ho toh bhi chalega */
    }
  }, [theme]);
  useEffect(() => tellApp("sync", getToken() ?? ""), []); // 🌙 app band ho tab bhi "Hey Aura" isi account se bole
  const [callCard, setCallCard] = useState<Contact | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null); // ✍️ WhatsApp message taiyaar
  const [ask, setAsk] = useState<AskReq | null>(null); // 📩 Messages page → chat
  const [newsCard, setNewsCard] = useState<NewsResult | null>(null); // 📰 chat / Live ki khabrein
  const [journeyReq, setJourneyReq] = useState<JourneyRequest | null>(null); // 🌈 player ko naya safar
  const [journeyProg, setJourneyProg] = useState<JourneyProgress>(null); // 🌈 kaunsa padaav
  const startJourney = useCallback((plan: JourneyPlan, say?: string, silent?: boolean) => {
    setJourneyReq({ id: Date.now(), plan, say, silent });
  }, []);
  const stopJourney = useCallback(() => {
    setJourneyProg((p) => {
      if (p && !p.done) setJourneyReq({ id: Date.now(), plan: { ...p.plan, steps: [] } }); // player ko bolo: band
      return null;
    });
  }, []);
  const [helpline, setHelpline] = useState(false); // ❤️ crisis: har tab par dikhe
  // 🎙️ Family voice note: pehle "pending" (Aura bol rahi ho toh ruko), phir "playing"
  const [pendingNote, setPendingNote] = useState<VoiceNote | null>(null);
  const [playingNote, setPlayingNote] = useState<VoiceNote | null>(null);
  const noteAudioRef = useRef<HTMLAudioElement | null>(null);
  // Note baj raha / bajne wala ho tab aaya gaana → line mein, note khatam hote hi bajega
  // (loading gaane ko pause karne se YouTube player atak jaata tha — black screen)
  const noteBusyRef = useRef(false);
  const queuedSongRef = useRef<ChatRequest | null>(null);
  noteBusyRef.current = !!(pendingNote || playingNote);
  const [newNotes, setNewNotes] = useState(0); // 🔔 bina sune voice notes
  const [briefing, setBriefing] = useState<BriefingReq | null>(null); // 🌅/🌙
  const [gesturesOn, setGesturesOn] = useState(false); // ✋
  // 📳 Phone hilao = agla gaana
  const [shakeOn, setShakeOn] = useState(false);
  const [shakeMsg, setShakeMsg] = useState<string | null>(null);
  const stopShakeRef = useRef<(() => void) | null>(null);
  const toggleShake = useCallback(() => {
    if (stopShakeRef.current) {
      stopShakeRef.current();
      stopShakeRef.current = null;
      setShakeOn(false);
      return;
    }
    startShake(() => {
      setControl({ id: Date.now(), action: "next" });
      setShakeMsg("📳 Next song");
      navigator.vibrate?.(60);
    })
      .then((stop) => {
        stopShakeRef.current = stop;
        setShakeOn(true);
      })
      .catch((e) => setShakeMsg("❌ " + (e instanceof Error ? e.message : String(e))));
  }, []);
  useEffect(() => () => stopShakeRef.current?.(), []);
  useEffect(() => {
    if (!shakeMsg) return;
    const t = window.setTimeout(() => setShakeMsg(null), 2500);
    return () => window.clearTimeout(t);
  }, [shakeMsg]);
  // 👋 Naye user (owner #1 nahi) ko ek baar chhota tour
  const tourKey = `aura_tour_done_${account?.id ?? 0}`;
  const [tourOpen, setTourOpen] = useState(() => {
    if (!account || account.id === 1) return false;
    try {
      return !localStorage.getItem(tourKey);
    } catch {
      return false;
    }
  });
  const finishTour = useCallback(() => {
    setTourOpen(false);
    try {
      localStorage.setItem(tourKey, "1");
    } catch {
      /* private mode */
    }
  }, [tourKey]);
  const [partyOpen, setPartyOpen] = useState(false); // 🎉 Party mode (tile / chat / Live)
  const [partyQuery, setPartyQuery] = useState<string | null>(null); // 🎉 agla gaana is vibe ka
  const [homeOpen, setHomeOpen] = useState(false); // 🏠 Home Mode (tile / 🤙 / hawa mein "ghar" / voice)
  const openHome = useCallback(() => setHomeOpen(true), []);
  const closeHome = useCallback(() => setHomeOpen(false), []);

  // 🗣️ Aura ne screen kholi ("library kholo", "Arijit ke gaane dikhao")
  const [searchReq, setSearchReq] = useState<SearchReq>({ q: "" });
  const openScreen = useCallback((r: ScreenReq) => {
    const p = spokenPage(r.screen);
    if (!p) return;
    if (p === "search") setSearchReq({ q: r.query ?? "" });
    const q = (r.query ?? "").trim();
    if (p === "mood") return openMood(q.toLowerCase() || "happy");
    if (p === "artist" && q) return openArtist(q);
    setHomeOpen(false);
    setPartyOpen(false);
    setTab(p);
  }, [setTab]);
  // 🎤 Ga ke dhoondo
  const [singOpen, setSingOpen] = useState(false);
  const openSing = useCallback(() => setSingOpen(true), []);
  const closeSing = useCallback(() => setSingOpen(false), []);
  // 🎛️ "Hey Aura, ..." → app ka button (backend/consent.py ACTIONS)
  const actionRef = useRef<(a: AppAction) => void>(() => {});
  const runAction = useCallback((a: AppAction) => actionRef.current(a), []);
  // 🤫 Kahani / khabar / message padha ja raha → gaana band
  useEffect(() => {
    const quiet = () => setControl({ id: Date.now(), action: "pause" });
    window.addEventListener("aura-quiet", quiet);
    return () => window.removeEventListener("aura-quiet", quiet);
  }, []);
  // 🎶 User ne khud gaana chuna → turant, uske baad list ke baaki gaane
  const [playingId, setPlayingId] = useState<string | null>(null);
  useEffect(() => { void loadLikes(); }, []);
  // 😊 Khula hua mood / singer (page dobara load ho to bhi wahi)
  const [browse, setBrowse] = useState<{ mood: string; artist: string }>(() => {
    try { return { mood: "happy", artist: "", ...JSON.parse(sessionStorage.getItem("aura_browse") ?? "{}") }; } catch { return { mood: "happy", artist: "" }; }
  });
  useEffect(() => { try { sessionStorage.setItem("aura_browse", JSON.stringify(browse)); } catch { /* private mode */ } }, [browse]);
  const openMood = useCallback((id: string) => { setBrowse((b) => ({ ...b, mood: id })); setTab("mood"); }, [setTab]);
  const openArtist = useCallback((name: string) => { setBrowse((b) => ({ ...b, artist: name })); setTab("artist"); }, [setTab]);
  const [libView, setLibView] = useState<LibraryView>("liked");
  const playPicked = useCallback<PlayFn>((song, list, from) => {
    // from diya = playlist → uske gaane line mein. Nahi diya = ek gaana chuna → agla YouTube chune (MusicPlayer)
    const next = from ?? `songs like ${coreTitle(song.title)}`;
    setRequest({ id: Date.now(), query: next, reply: "", mood: "neutral", silent: true, song, queue: from === undefined ? [] : restAfter(list, song), log: true });
  }, []);

  // Har minute (page saamne ho) dekho: koi naya (bina suna) voice note?
  useEffect(() => {
    const check = () =>
      !document.hidden && apiFetch(`${API}/api/voice-notes`)
        .then((r) => r.json())
        // 🤖 AI clips "naye" nahi ginte — sirf apno ke asli, bina sune notes
        .then((j: { notes?: { play_count: number; is_ai?: number }[] }) =>
          setNewNotes((j.notes ?? []).filter((n) => !n.play_count && !n.is_ai).length),
        )
        .catch(() => {});
    check();
    const t = window.setInterval(check, 60000);
    return () => window.clearInterval(t);
  }, [playingNote, tab]);

  useEffect(() => {
    apiFetch(`${API}/api/health`)
      .then((res) => res.json())
      .then((data: Health) => setBackendOk(data.status === "ok"))
      .catch(() => setBackendOk(false));
  }, []);

  // 🙂 Camera ne pehchana → ek baar (har insaan, har session) namaste
  const [greet, setGreet] = useState<string | null>(null);
  const greetedRef = useRef<Set<string>>(new Set());
  const handlePerson = useCallback((m: Match | null) => {
    if (!m || greetedRef.current.has(m.name)) return;
    greetedRef.current.add(m.name);
    const owner = (account?.name ?? "").split(" ")[0];
    setGreet(m.me ? `👋 Hey ${m.name}! Good to see you. How's your day?`
      : `👋 Hi ${m.name}! I'm Aura${owner ? `, ${owner}'s friend` : ""}. 💜`);
    window.setTimeout(() => setGreet(null), 9000);
  }, [account]);

  const watcherRef = useRef(new MoodWatcher()); // 🙂 kab khud baat shuru kare
  const handleMood = useCallback((m: Emotion) => {
    watcherRef.current.feed(m, Date.now());
    setMood((prev) => (prev === m ? prev : m));
  }, []);

  // Type/mic wala chat: Gemini ka jawab aaya
  // silent = 💬 chat box "🔇 Text only": jawab screen par hai, bolo mat
  const handleChat = useCallback((r: ChatResult, silent = false) => {
    const say = (t: string) => (silent ? Promise.resolve() : speak(t));
    if (r.crisis) {
      // Mushkil waqt mein sirf baat, gaana nahi ❤️ + screen par asli numbers
      setHelpline(true);
      say(r.reply);
      return;
    }
    if (r.call) setCallCard(r.call); // 📞 call card
    if (r.open_home) setHomeOpen(true); // 🏠 "ghar ki yaad aa rahi hai" → Home Mode
    if (r.open_party) setPartyOpen(true); // 🎉
    if (r.screen) openScreen(r.screen); // 🗣️
    if (r.action) runAction(r.action); // 🎛️
    if (r.draft) setDraft(r.draft); // ✍️
    if (r.reminders_changed) remindersChanged(); // ⏰
    if (r.news) setNewsCard(r.news); // 📰 headlines + links screen par
    if (r.journey) {
      startJourney(r.journey, r.reply, silent); // 🌈 jawab + pehla padaav player bolega
      return;
    }
    if (r.voice_note) {
      // Pehle Aura ka jawab, phir apno ki aawaz
      const note = r.voice_note;
      say(r.reply).then(() => setPendingNote(note));
      return;
    }
    if (!r.song) {
      // Sirf baatcheet: jawab bolo, gaana wahi chalne do
      say(r.reply);
      return;
    }
    setRequest({ id: Date.now(), query: r.song_query, reply: r.reply, mood: r.mood, song: r.song, playId: r.play_id, silent, queue: r.queue });
  }, [startJourney, openScreen, runAction]);

  const noteResumeRef = useRef(false); // note se pehle gaana baj raha tha?
  function stopNote() {
    noteAudioRef.current?.pause();
    noteAudioRef.current = null;
    noteBusyRef.current = false;
    setPlayingNote(null);
    const queued = queuedSongRef.current;
    queuedSongRef.current = null;
    if (queued) setRequest({ ...queued, id: Date.now() }); // 🎵 line wala gaana ab
    else if (noteResumeRef.current) setControl({ id: Date.now(), action: "resume" }); // purana gaana wapas (baj raha tha tabhi)
  }

  // Aura ki baat khatam (duck != speaking) → voice note bajao, gaana tab tak ruka rahe
  useEffect(() => {
    if (!pendingNote || duck === "speaking") return;
    const note = pendingNote;
    const t = window.setTimeout(() => {
      setPendingNote(null);
      setPlayingNote(note);
      noteResumeRef.current = isMusicOn();
      setControl({ id: Date.now(), action: "pause" });
      const a = new Audio(noteUrl(note.id));
      noteAudioRef.current = a;
      a.onended = stopNote;
      a.onerror = stopNote;
      a.play().catch(stopNote);
    }, 600);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingNote, duck]);

  // Live mode: Aura ne play_song bola → gaana turant, browser DJ chup
  // (song + playId: backend ne gaana chun liya hai → wahi bajao, Aura usi ke baare mein bolegi)
  const handleLiveSong = useCallback((query: string, mood: string, song?: Song, playId?: number, queue?: Song[]) => {
    const req: ChatRequest = { id: Date.now(), query, reply: "", mood: mood as Emotion, silent: true, song, playId, queue };
    if (noteBusyRef.current) {
      queuedSongRef.current = req; // 🎙️ pehle apno ki aawaz, phir gaana
      return;
    }
    setRequest(req);
  }, []);

  // Live mode: pause/resume/next/volume (level = "volume 80 kar do" wala number)
  const handleMusicControl = useCallback((action: string, level?: number) => {
    longTalkRef.current = false; // user ne khud kaha → uski marzi
    setControl({ id: Date.now(), action, level });
  }, []);

  // 🎨 Emoji / rang / doodle / photo / gesture → Aura (chat wala dimaag) → jawab + gaana
  const moodRef = useRef(mood);
  moodRef.current = mood;
  const chatSend = useCallback(
    async (text: string, quick?: Quick): Promise<ChatResult | null> => {
      // ⚡ quick: gaana turant shuru, Aura ka jawab saath-saath (gaane ke upar, dheema karke bolegi)
      if (quick) {
        apiFetch(`${API}/api/fun/quick-song`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...quick, context: text }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => j && handleLiveSong(quick.query, quick.mood, j.song, j.play_id))
          .catch(() => {});
      }
      try {
        const res = await apiFetch(`${API}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, face_mood: moodRef.current, fast: true, no_music: !!quick }), // ⚡ tez model
        });
        if (!res.ok) return null;
        const r: ChatResult = await res.json();
        handleChat(r, true); // 🤐 jawab screen par likha aata hai, gaane ke upar mat bolo
        return r;
      } catch {
        return null;
      }
    },
    [handleChat, handleLiveSong],
  );

  // ✋ Haath ke ishare
  const handleGesture = useCallback(
    (a: GestureAction) => {
      const ctrl: Partial<Record<GestureAction, string>> = {
        toggle: "toggle", like: "like", next: "next", vol_up: "volume_up", vol_down: "volume_down",
      };
      if (ctrl[a]) {
        setControl({ id: Date.now(), action: ctrl[a]! });
        return;
      }
      if (a === "home") {
        setHomeOpen(true); // 🤙 = Home Mode
        return;
      }
      if (a === "wake") {
        setBriefing({ id: Date.now(), kind: "wake" }); // ✌️ = "Hey Aura"
        return;
      }
      const vibe: Partial<Record<GestureAction, [string, Quick]>> = {
        party: ["🤟 rock sign — party", { query: "bollywood party dance songs", mood: "happy" }],
        calm: ["🙏 folded hands — calm / bhakti", { query: "peaceful bhajan songs", mood: "neutral" }],
        romantic: ["🫶 heart with both hands — romantic", { query: "romantic love hindi songs", mood: "happy" }],
        josh: ["✊ fist — motivation / gym", { query: "gym motivation hindi songs", mood: "happy" }],
      };
      const v = vibe[a];
      if (v) chatSend(`(Hand gesture ${v[0]}. The song has already started; reply in one short line.)`, v[1]);
    },
    [chatSend],
  );

  // 📃 Meri list se gaana (Live jaisa: backend ne chun liya hai)
  const handleListSong = useCallback(
    (song: Song, playId: number, query: string) => handleLiveSong(query, "neutral", song, playId),
    [handleLiveSong],
  );

  // 🌅/🌙 Card/button dabaya → Aura Live jaag ke briefing degi
  const handleBriefing = useCallback((kind: "morning" | "night", lat?: number, lon?: number) => {
    setBriefing({ id: Date.now(), kind, lat, lon });
    setTab("live"); // orb + baatcheet dikhe
  }, [setTab]);

  // 🛟 Live na chala → wahi briefing bina Live ke: Aura bolti hai (TTS) → apno ki clip → gaana (+ raat ko sleep timer)
  const [briefingNote, setBriefingNote] = useState<string | null>(null);
  const runFallbackBriefing = useCallback(
    async (b: BriefingReq) => {
      if (b.kind === "wake") return;
      if (b.kind === "mood" && b.mood === "message") {
        // 📩 Live band: message seedha padh do (asli shabd)
        const j = await apiFetch(`${API}/api/messages`).then((r) => r.json()).catch(() => null);
        const m = j?.messages?.[0];
        if (m) {
          setBriefingNote(`${m.sender}: ${m.text}`);
          await speak(`${m.sender}: ${m.text}`);
        }
        return;
      }
      if (b.kind === "mood") {
        const line = greetLine(b.mood && b.mood !== "message" ? b.mood : "unknown");
        setBriefingNote(`💜 ${line} (Live is down right now. Talk to me with 🎤 in the Talk tab chat.)`);
        await speak(line);
        return;
      }
      setBriefingNote("🛟 Live is down. Reading your briefing anyway…");
      try {
        const r = await apiFetch(`${API}/api/daily/${b.kind}/fallback`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lat: b.lat ?? null, lon: b.lon ?? null }),
        });
        if (!r.ok) throw new Error(`Briefing error ${r.status}`);
        const j: { say: string; song_query: string; mood: string; clip: VoiceNote | null; sleep_minutes: number } = await r.json();
        setBriefingNote(`${b.kind === "morning" ? "🌅" : "🌙"} ${j.say}`);
        await speak(j.say);
        if (j.clip) {
          noteBusyRef.current = true; // gaana clip ke baad
          setPendingNote(j.clip);
        }
        handleLiveSong(j.song_query, j.mood); // note baj raha ho toh line mein rukega
        if (j.sleep_minutes) handleMusicControl("sleep_timer", j.sleep_minutes);
      } catch (e) {
        setBriefingNote("❌ Briefing failed: " + (e instanceof Error ? e.message : String(e)));
      }
    },
    [handleLiveSong, handleMusicControl],
  );

  // 🔉 Chat/emoji wali aawaz (TTS) bol rahi hai → gaana dheema (Live band ho tab)
  const [ttsSpeaking, setTtsSpeaking] = useState(false);
  useEffect(() => onTtsSpeaking(setTtsSpeaking), []);
  const musicDuck: DuckState = duck !== "off" ? duck : ttsSpeaking ? "speaking" : "off";
  // 📖 Aura lambi baat / kahani suna rahi hai → sirf dheema nahi, gaana ruke; baat khatam → wahi gaana wapas
  const longTalkRef = useRef(false);
  useEffect(() => {
    if (musicDuck === "speaking") {
      const t = window.setTimeout(() => {
        if (!isMusicOn()) return;
        longTalkRef.current = true;
        setControl({ id: Date.now(), action: "pause" });
      }, 10000);
      return () => window.clearTimeout(t);
    }
    if (!longTalkRef.current) return;
    const t = window.setTimeout(() => {
      longTalkRef.current = false;
      setControl({ id: Date.now(), action: "resume" });
    }, 1500);
    return () => window.clearTimeout(t);
  }, [musicDuck]);

  // ⏻ Ek button = Aura on. Phir chehra dekh ke khud baat shuru; baad mein mood badle toh dobara (5 min ka gap)
  const [power, setPower] = useState<PowerReq | null>(null);
  const [armed, setArmed] = useState(false);
  const [liveStatus, setLiveStatus] = useState("");
  const [caption, setCaption] = useState("");
  const handleReady = useCallback(() => {
    watcherRef.current.start(Date.now(), camOnRef.current);
    setArmed(true);
  }, []);
  const [camOn, setCamOn] = useState(false);
  const camOnRef = useRef(false);
  const handleCam = useCallback((on: boolean) => {
    camOnRef.current = on;
    setCamOn(on);
    if (!on) setMood(null); // camera band → purana mood mat maano
  }, []);
  const [awake, setAwake] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const askId = ask?.id;
  useEffect(() => { if (askId) setChatOpen(true); }, [askId]);
  const handleMode = useCallback((m: LiveModeState) => {
    setAwake(m === "awake");
    if (m === "waking") setChatOpen(false);
    setLiveMode(m);
    if (m === "off") setArmed(false);
    else if (m === "awake") setArmed(true); // briefing / ✌️ se jaagi → tab bhi on hi hai
  }, []);
  // 🔕 DND laga → mic aur baat band; khatam → chupchaap wapas sunna (khud se bolna nahi)
  const dnd = useDnd();
  const wasOnRef = useRef(false);
  useEffect(() => {
    if (dnd && liveMode !== "off") {
      wasOnRef.current = true;
      setPower({ id: Date.now(), on: false });
    } else if (!dnd && wasOnRef.current) {
      wasOnRef.current = false;
      if (liveMode === "off") setPower({ id: Date.now(), on: true, quiet: true });
    }
  }, [dnd, liveMode]);
  const { list: reminders, due: dueReminders, finish: finishReminder } = useReminders();
  // 📵 Phone silent par (Android app batati hai): khud se baat na chhede
  const [phoneSilent, setPhoneSilent] = useState(false);
  useEffect(() => onApp((e) => { if (e.type === "phoneSilent") setPhoneSilent(e.value); }), []);
  const talking = liveMode === "awake" || liveMode === "waking";
  const blocked = singOpen || ttsSpeaking || homeOpen || partyOpen || tourOpen || helpline || !!playingNote || !!pendingNote;
  useEffect(() => {
    if (!armed) return;
    let checking = false;
    let stopped = false;
    const t = window.setInterval(async () => {
      const w = watcherRef.current;
      if (talking) return w.touch(Date.now());
      if (blocked || checking || isMuted() || document.hidden) return;
      const g = w.next(Date.now());
      if (!g) return;
      if (!g.first) {
        if (phoneSilent) return; // 📵
        // 🔕 Do-not-disturb mein khud se na bole
        checking = true;
        const quiet = await apiFetch(`${API}/api/daily/status`).then((r) => r.json()).then((s) => !!s.quiet).catch(() => true);
        checking = false;
        if (quiet || stopped) return;
      }
      setBriefing({ id: Date.now(), kind: "mood", mood: g.mood, first: g.first });
    }, 500);
    return () => {
      stopped = true;
      window.clearInterval(t);
    };
  }, [armed, talking, blocked, phoneSilent]);

  // 📩 Naya WhatsApp message: Aura on hai (so rahi) → khud bataye, warna sirf banner
  const [newMsgs, seenMsgs, hideMsgs] = useNewMessages(tab === "messages");
  const tellMsgs = useCallback(() => {
    setBriefing({ id: Date.now(), kind: "mood", mood: "message" });
    hideMsgs();
  }, [hideMsgs]);
  const toldRef = useRef(0);
  const lastMsg = newMsgs[0]?.id ?? 0;
  useEffect(() => {
    if (!armed || talking || blocked || phoneSilent || isMuted() || !lastMsg || toldRef.current >= lastMsg) return;
    let stop = false;
    apiFetch(`${API}/api/daily/status`).then((r) => r.json()).then((s) => {
      if (stop || s.quiet) return; // 🔕
      toldRef.current = lastMsg;
      tellMsgs();
    }).catch(() => {});
    return () => { stop = true; };
  }, [armed, talking, blocked, phoneSilent, lastMsg, tellMsgs]);

  // Live mode: off / idle / user / speaking → gaane ka volume
  const handleLiveState = useCallback((s: LiveState) => {
    setDuck(s);
  }, []);

  // 🌈 Mood badla → background ki chamak badlo
  useEffect(() => {
    const [g1, g2] = MOOD_GLOW[mood ?? "neutral"] ?? MOOD_GLOW.neutral;
    document.documentElement.style.setProperty("--glow1", g1);
    document.documentElement.style.setProperty("--glow2", g2);
  }, [mood]);

  // 🔮 Orb: Live ki halat + chat wali aawaz
  const orb: OrbState =
    ttsSpeaking || duck === "speaking" ? "speaking"
      : liveMode === "off" ? "off"
        : liveMode === "sleeping" ? "sleeping"
          : duck === "user" ? "listening" : "idle";

  useEffect(() => {
    actionRef.current = ({ action, value, until }) => {
      const ctrl: Record<string, string> = { like_song: "like", previous_song: "previous", open_player: "open", video_on: "video_on", video_off: "video_off" };
      if (ctrl[action]) setControl({ id: Date.now(), action: ctrl[action] });
      else if (action === "sing_to_search") setSingOpen(true);
      else if (action === "dj_on" || action === "dj_off") setTalk("dj", action === "dj_on");
      else if (action === "gestures_on" || action === "gestures_off") setGesturesOn(action === "gestures_on");
      else if (action === "shake_on" || action === "shake_off") { if (shakeOn !== (action === "shake_on")) toggleShake(); }
      else if (action === "pick_artist" || action === "drop_artist") tasteChanged();
      else if (action === "dnd_on") applyDnd((until ?? 0) * 1000);
      else if (action === "dnd_off") setDnd(0);
      else if (action === "theme" && THEMES.some((t) => t.id === value)) setTheme(value!);
      else if (action === "morning_briefing") handleBriefing("morning");
      else if (action === "night_briefing") handleBriefing("night");
      else if (action === "turn_off") setPower({ id: Date.now(), on: false });
      else if (action === "close_screen") {
        setHomeOpen(false);
        setPartyOpen(false);
        setPartyQuery(null);
        setControl({ id: Date.now(), action: "close" });
      }
    };
  });

  const on = liveMode !== "off";
  return (
    <main className="app">
      <AuroraBg />
      <AppNav page={tab} orb={orb} newNotes={newNotes} onGoto={setTab} />
      {tab !== "home" && (
        <header className="page-head">
          {PAGES[tab].parent && <button className="pl-btn" onClick={() => setTab(PAGES[tab].parent!)} aria-label="Back"><Icon name="back" /></button>}
          <h1>{PAGES[tab].title}{tab === "camera" && <em className="tag">Beta</em>}</h1>
        </header>
      )}
      {(backendOk === false || gesturesOn || shakeOn || shakeMsg) && (
        <div className="pills status-pills" role="status">
          {backendOk === false && <span className="pill still bad">Can't reach Aura's server</span>}
          {gesturesOn && <span className="pill still">Gestures on</span>}
          {shakeOn && <span className="pill still">Shake on</span>}
          {shakeMsg && <span className="pill still">{shakeMsg}</span>}
        </div>
      )}

      {/* Har tab par dikhne wali cheezein: call card, voice note */}
      <div className={`aura-toasts ${homeOpen || partyOpen ? "on-top" : ""}`}>
        <DndBar />
        <ReminderAlert due={dueReminders} onDone={finishReminder} />
        {helpline && <HelplineCard onClose={() => setHelpline(false)} />}
        {briefingNote && (
          <div className="glass" style={{ maxWidth: 760, margin: "0 auto 14px", padding: 14, display: "flex", gap: 10, alignItems: "flex-start", textAlign: "left" }}>
            <span style={{ flex: 1 }}>{briefingNote}</span>
            <button className="chip" onClick={() => setBriefingNote(null)} aria-label="Close">✕</button>
          </div>
        )}
        <MessageBanner items={newMsgs} onTell={tellMsgs} onClose={seenMsgs} />
        {draft && <DraftCard key={draft.text} draft={draft} onClose={() => setDraft(null)} />}
        {callCard && <CallCard contact={callCard} onClose={() => setCallCard(null)} />}
        {greet && (
          <div className="glass greet-card" role="status">
            <span>{greet}</span>
            <button className="chip" onClick={() => setGreet(null)} aria-label="Close">✕</button>
          </div>
        )}
        {newsCard && <NewsCard news={newsCard} onClose={() => setNewsCard(null)} />}
        {journeyProg && <JourneyBar progress={journeyProg} onStop={stopJourney} />}
        {/* 🔔 Naya family message: ▶ Suno / 📖 Padho */}
        <NewNoteBanner refresh={newNotes} onPlay={setPendingNote} />
        {tourOpen && <FirstRunTour onDone={finishTour} onGoto={(t) => setTab(t as Page)} />}
        {playingNote && (
          <div
            style={{
              maxWidth: 760, margin: "0 auto 14px", background: "var(--card)", border: "1px solid var(--accent)",
              borderRadius: 14, padding: 14, display: "flex", alignItems: "center", gap: 12,
            }}
          >
            <span style={{ fontSize: 18 }}>{playingNote.ai ? (
                <>🤖 AI voice of <b>{playingNote.from}</b> 💜</>
              ) : (
                <>🎙️ Voice note from <b>{playingNote.from}</b> 💜</>
              )}</span>
            <button
              onClick={stopNote}
              style={{ marginLeft: "auto", padding: "8px 14px", borderRadius: 999, border: "none", background: "var(--chip)", color: "var(--text)", cursor: "pointer" }}
            >
              ⏹ Stop
            </button>
          </div>
        )}
      </div>

      {/* 🏠 Home (subah/raat card hamesha chalta rahe, isliye hidden) */}
      <section className="aura-pane" hidden={tab !== "home"}>
        <HomeFeed
          playingId={playingId} newNotes={newNotes} onPlay={playPicked} onGoto={setTab} onOpenHome={openHome} onSing={openSing}
          onMood={openMood} onArtists={() => { setLibView("artists"); setTab("library"); }}
          power={<><PowerCard on={on} camOn={camOn} status={liveStatus} caption={caption} onPower={(v) => setPower({ id: Date.now(), on: v })} /><DndPicker /></>}
        />
        <DailyCard onStart={handleBriefing} liveBusy={liveMode === "awake" || liveMode === "waking"} />
        <InstallCard />
      </section>

      {/* 📷 Optional: on ho toh har screen par chalta rahe, isliye hidden */}
      <section className="aura-pane" hidden={tab !== "camera"}>
        <MoodCamera onMood={handleMood} accountId={account?.id ?? 0} onPerson={handlePerson} onEnabled={handleCam} />
      </section>

      {tab === "search" && (
        <section className="aura-pane">
          <SearchPage req={searchReq} onSearch={setSearchReq} playingId={playingId} onPlay={playPicked} onSing={openSing} accountId={account?.id ?? 0} onMood={openMood} />
        </section>
      )}
      {tab === "mood" && <section className="aura-pane"><MoodPage id={browse.mood} playingId={playingId} onPlay={playPicked} onArtist={openArtist} /></section>}
      {tab === "artist" && (
        <section className="aura-pane">
          {browse.artist ? <ArtistPage name={browse.artist} playingId={playingId} onPlay={playPicked} /> : <ArtistsView onArtist={openArtist} />}
        </section>
      )}
      {tab === "library" && (
        <section className="aura-pane">
          <LibraryPage playingId={playingId} view={libView} onView={setLibView} onArtist={openArtist} onPlay={playPicked} onMemories={() => setTab("yaadein")} onSearch={() => setTab("search")} />
        </section>
      )}
      {tab === "more" && (
        <section className="aura-pane">
          <MorePage newNotes={newNotes} camOn={camOn} themes={THEMES} theme={theme} onTheme={setTheme} onGoto={setTab} onOpenHome={openHome}
            onParty={() => setPartyOpen(true)} account={account} onLogout={onLogout} />
        </section>
      )}
      {tab === "reminders" && <section className="aura-pane"><RemindersPage list={reminders} /></section>}
      {tab === "news" && <section className="aura-pane"><NewsPanel gentle={mood === "sad"} /></section>}
      {tab === "journey" && <section className="aura-pane"><JourneyPanel mood={mood} onStart={(p) => startJourney(p)} /></section>}

      {/* 🎙️ Live: hamesha mounted (wake word kisi bhi tab par sune) */}
      <section className="aura-pane" hidden={tab !== "live"}>
        <div className="live-hero">
          <AuraOrb state={orb} showLabel />
        </div>
        <LiveMode
          onPlaySong={handleLiveSong}
          onMusicControl={handleMusicControl}
          onStateChange={handleLiveState}
          onCallSuggest={setCallCard}
          onVoiceNote={(n) => {
            noteBusyRef.current = true; // isi turn mein aane wala gaana line mein ruke
            setPendingNote(n);
          }}
          briefing={briefing}
          onModeChange={handleMode}
          onOpenScreen={openScreen}
          onAction={runAction}
          onDraft={setDraft}
          power={power}
          onReady={handleReady}
          onStatus={setLiveStatus}
          onCaption={setCaption}
          onBriefingFailed={runFallbackBriefing}
          onOpenHome={openHome}
          onNews={setNewsCard}
          onJourney={(p) => startJourney(p, undefined, true)}
          onOpenParty={() => setPartyOpen(true)}
        />
        {/* 💬 Backup: Live na chale (ya mic/wake word fail) tab bhi type/mic se baat (Hard Rule 1) */}
        <div hidden={awake && !chatOpen}><AuraChat ask={ask} faceMood={mood} onResult={handleChat} /></div>
        {awake ? !chatOpen && <button className="older" onClick={() => setChatOpen(true)}>Open text chat</button> : <WakeTrainer />}
      </section>

      {tab === "fun" && (
        <section className="aura-pane">
          <FunPanel onChat={chatSend} onPlaySong={handleListSong} gesturesOn={gesturesOn} setGesturesOn={setGesturesOn} onOpenHome={openHome} shakeOn={shakeOn} onToggleShake={toggleShake} />
        </section>
      )}
      {tab === "messages" && (
        <section className="aura-pane">
          <MessagesPage onAsk={(t) => { setAsk({ id: Date.now(), text: t }); setTab("live"); }} />
        </section>
      )}
      {tab === "log" && (
        <section className="aura-pane">
          <HomePanel />
        </section>
      )}
      {tab === "yaadein" && (
        <section className="aura-pane">
          <MemoryPage accountId={account?.id ?? 0} myName={(account?.name ?? "").split(" ")[0]} />
        </section>
      )}

      {homeOpen && (
        <HomeMode
          onClose={closeHome}
          onPlayNote={(n) => {
            noteBusyRef.current = true;
            setPendingNote(n);
          }}
          onPlaySong={(q, m) => handleLiveSong(q, m)}
        />
      )}
      {partyOpen && (
        <PartyMode
          accountId={account?.id ?? 0}
          onClose={() => {
            setPartyOpen(false);
            setPartyQuery(null);
          }}
          onPlay={(v: Vibe, say: string) => {
            setPartyQuery(VIBES[v].query);
            setRequest({ id: Date.now(), query: VIBES[v].query, reply: say, mood: VIBES[v].mood, silent: !say });
          }}
          onVibe={(v: Vibe) => setPartyQuery(VIBES[v].query)}
        />
      )}
      {gesturesOn && <GestureControl onAction={handleGesture} />}
      {singOpen && <SingSheet onClose={closeSing} onPlay={(s) => playPicked(s, [s])} onSearch={(q) => openScreen({ screen: "search", query: q })} />}
      <MuteButton show={on || partyOpen || (ttsSpeaking && !homeOpen)} small={tab === "live" && !homeOpen && !partyOpen} low={homeOpen || partyOpen} />
      <MusicPlayer mood={mood} request={request} control={control} duck={musicDuck} journey={journeyReq} onJourney={setJourneyProg} followQuery={partyQuery} onSong={setPlayingId} />
    </main>
  );
}

export default App;
