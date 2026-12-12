import { useCallback, useEffect, useRef, useState } from "react";
import MoodCamera from "./components/MoodCamera";
import MusicPlayer from "./components/MusicPlayer";
import type { ChatRequest, ControlCmd, DuckState, Song } from "./components/MusicPlayer";
import AuraChat from "./components/AuraChat";
import type { ChatResult } from "./components/AuraChat";
import LiveMode from "./components/LiveMode";
import type { BriefingReq } from "./components/LiveMode";
import DailyCard from "./components/DailyCard";
import FunPanel from "./components/FunPanel";
import GestureControl from "./components/GestureControl";
import type { GestureAction } from "./components/GestureControl";
import MemoryPage from "./components/MemoryPage";
import HomePanel, { CallCard } from "./components/HomePanel";
import type { Contact } from "./components/HomePanel";
import { noteUrl } from "./components/VoiceNotes";
import type { VoiceNote } from "./components/VoiceNotes";
import type { LiveState } from "./components/LiveMode";
import type { Emotion } from "./lib/emotionModel";
import { onTtsSpeaking, speak } from "./lib/djVoice";
import type { Quick } from "./components/FunPanel";

type Health = { status: string; message: string };

function App() {
  const [backendOk, setBackendOk] = useState<boolean | null>(null);
  const [mood, setMood] = useState<Emotion | null>(null);
  const [request, setRequest] = useState<ChatRequest | null>(null);
  const [control, setControl] = useState<ControlCmd | null>(null);
  const [duck, setDuck] = useState<DuckState>("off");
  const [showMemory, setShowMemory] = useState(false);
  const [showHome, setShowHome] = useState(false);
  const [callCard, setCallCard] = useState<Contact | null>(null);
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
  const [showFun, setShowFun] = useState(false); // 🎨 Fun inputs
  const [gesturesOn, setGesturesOn] = useState(false); // ✋

  // Har 30 sec mein dekho: koi naya (bina suna) voice note?
  useEffect(() => {
    const check = () =>
      fetch("http://localhost:8000/api/voice-notes")
        .then((r) => r.json())
        // 🤖 AI clips "naye" nahi ginte — sirf apno ke asli, bina sune notes
        .then((j: { notes?: { play_count: number; is_ai?: number }[] }) =>
          setNewNotes((j.notes ?? []).filter((n) => !n.play_count && !n.is_ai).length),
        )
        .catch(() => {});
    check();
    const t = window.setInterval(check, 30000);
    return () => window.clearInterval(t);
  }, [playingNote, showHome]);

  useEffect(() => {
    fetch("http://localhost:8000/api/health")
      .then((res) => res.json())
      .then((data: Health) => setBackendOk(data.status === "ok"))
      .catch(() => setBackendOk(false));
  }, []);

  const handleMood = useCallback((m: Emotion) => {
    setMood((prev) => (prev === m ? prev : m));
  }, []);

  // Type/mic wala chat: Gemini ka jawab aaya
  const handleChat = useCallback((r: ChatResult) => {
    if (r.crisis) {
      // Mushkil waqt mein sirf baat, gaana nahi ❤️
      speak(r.reply);
      return;
    }
    if (r.call) setCallCard(r.call); // 📞 call card
    if (r.voice_note) {
      // Pehle Aura ka jawab, phir apno ki aawaz
      const note = r.voice_note;
      speak(r.reply).then(() => setPendingNote(note));
      return;
    }
    if (!r.song) {
      // Sirf baatcheet: jawab bolo, gaana wahi chalne do
      speak(r.reply);
      return;
    }
    setRequest({ id: Date.now(), query: r.song_query, reply: r.reply, mood: r.mood, song: r.song, playId: r.play_id });
  }, []);

  function stopNote() {
    noteAudioRef.current?.pause();
    noteAudioRef.current = null;
    noteBusyRef.current = false;
    setPlayingNote(null);
    const queued = queuedSongRef.current;
    queuedSongRef.current = null;
    if (queued) setRequest({ ...queued, id: Date.now() }); // 🎵 line wala gaana ab
    else setControl({ id: Date.now(), action: "resume" }); // purana gaana wapas
  }

  // Aura ki baat khatam (duck != speaking) → voice note bajao, gaana tab tak ruka rahe
  useEffect(() => {
    if (!pendingNote || duck === "speaking") return;
    const note = pendingNote;
    const t = window.setTimeout(() => {
      setPendingNote(null);
      setPlayingNote(note);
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
  const handleLiveSong = useCallback((query: string, mood: string, song?: Song, playId?: number) => {
    const req: ChatRequest = { id: Date.now(), query, reply: "", mood: mood as Emotion, silent: true, song, playId };
    if (noteBusyRef.current) {
      queuedSongRef.current = req; // 🎙️ pehle apno ki aawaz, phir gaana
      return;
    }
    setRequest(req);
  }, []);

  // Live mode: pause/resume/next/volume (level = "volume 80 kar do" wala number)
  const handleMusicControl = useCallback((action: string, level?: number) => {
    setControl({ id: Date.now(), action, level });
  }, []);

  // 🎨 Emoji / rang / doodle / photo / gesture → Aura (chat wala dimaag) → jawab + gaana
  const moodRef = useRef(mood);
  moodRef.current = mood;
  const chatSend = useCallback(
    async (text: string, quick?: Quick): Promise<ChatResult | null> => {
      // ⚡ quick: gaana turant shuru, Aura ka jawab saath-saath (gaane ke upar, dheema karke bolegi)
      if (quick) {
        fetch("http://localhost:8000/api/fun/quick-song", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...quick, context: text }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => j && handleLiveSong(quick.query, quick.mood, j.song, j.play_id))
          .catch(() => {});
      }
      try {
        const res = await fetch("http://localhost:8000/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, face_mood: moodRef.current, fast: true, no_music: !!quick }), // ⚡ tez model
        });
        if (!res.ok) return null;
        const r: ChatResult = await res.json();
        handleChat(r);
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
  }, []);

  // 🔉 Chat/emoji wali aawaz (TTS) bol rahi hai → gaana dheema (Live band ho tab)
  const [ttsSpeaking, setTtsSpeaking] = useState(false);
  useEffect(() => onTtsSpeaking(setTtsSpeaking), []);
  const musicDuck: DuckState = duck !== "off" ? duck : ttsSpeaking ? "speaking" : "off";

  // Live mode: off / idle / user / speaking → gaane ka volume
  const handleLiveState = useCallback((s: LiveState) => {
    setDuck(s);
  }, []);

  return (
    <main style={{ fontFamily: "sans-serif", textAlign: "center", padding: "32px 16px" }}>
      <h1 style={{ margin: 0 }}>✨ Aura</h1>
      <p style={{ opacity: 0.7, marginTop: 4 }}>Your mood. Your music.</p>
      <p style={{ fontSize: 12, opacity: 0.6 }}>
        Backend: {backendOk === null ? "⏳" : backendOk ? "🟢 connected" : "🔴 offline"}
      </p>
      <button
        onClick={() => setShowMemory((v) => !v)}
        style={{
          padding: "8px 16px", borderRadius: 999, border: "1px solid #444", cursor: "pointer",
          background: showMemory ? "#a78bfa" : "#1e1e26", color: showMemory ? "#111" : "#eee", fontWeight: 700,
        }}
      >
        🧠 Aura ki yaadein {showMemory ? "band karo" : ""}
      </button>
      <button
        onClick={() => setShowHome((v) => !v)}
        style={{
          padding: "8px 16px", borderRadius: 999, border: "1px solid #444", cursor: "pointer", marginLeft: 8,
          background: showHome ? "#a78bfa" : "#1e1e26", color: showHome ? "#111" : "#eee", fontWeight: 700,
        }}
      >
        🏠 Apne log {showHome ? "band karo" : ""}
        {newNotes > 0 && (
          <span style={{ background: "#ef4444", color: "#fff", borderRadius: 999, padding: "1px 8px", fontSize: 12, marginLeft: 6 }}>
            🔔 {newNotes} naye
          </span>
        )}
      </button>
      <DailyCard onStart={handleBriefing} />
      <button
        onClick={() => setShowFun((v) => !v)}
        style={{
          padding: "8px 16px", borderRadius: 999, border: "1px solid #444", cursor: "pointer", marginTop: 8,
          background: showFun ? "#a78bfa" : "#1e1e26", color: showFun ? "#111" : "#eee", fontWeight: 700,
        }}
      >
        🎨 Fun inputs {showFun ? "band karo" : ""}
        {gesturesOn && <span style={{ marginLeft: 6 }}>· ✋ on</span>}
      </button>
      {showFun && <FunPanel onChat={chatSend} onPlaySong={handleListSong} gesturesOn={gesturesOn} setGesturesOn={setGesturesOn} />}
      {gesturesOn && <GestureControl onAction={handleGesture} />}
      {showMemory && <MemoryPage />}
      {showHome && <HomePanel />}

      <MoodCamera onMood={handleMood} />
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
      />
      {callCard && <CallCard contact={callCard} onClose={() => setCallCard(null)} />}
      {playingNote && (
        <div
          style={{
            maxWidth: 760, margin: "16px auto 0", background: "#2a1d3b", border: "1px solid #a78bfa",
            borderRadius: 14, padding: 14, display: "flex", alignItems: "center", gap: 12,
          }}
        >
          <span style={{ fontSize: 18 }}>{playingNote.ai ? (
              <>🤖 <b>{playingNote.from}</b> jaisi AI aawaz baj rahi hai 💜</>
            ) : (
              <>🎙️ <b>{playingNote.from}</b> ka voice note baj raha hai 💜</>
            )}</span>
          <button
            onClick={stopNote}
            style={{ marginLeft: "auto", padding: "8px 14px", borderRadius: 999, border: "none", background: "#333", color: "#eee", cursor: "pointer" }}
          >
            ⏹ Roko
          </button>
        </div>
      )}
      <AuraChat faceMood={mood} onResult={handleChat} />
      <MusicPlayer mood={mood} request={request} control={control} duck={musicDuck} />
    </main>
  );
}

export default App;