import { useCallback, useEffect, useState } from "react";
import MoodCamera from "./components/MoodCamera";
import MusicPlayer from "./components/MusicPlayer";
import type { ChatRequest, ControlCmd, DuckState, Song } from "./components/MusicPlayer";
import AuraChat from "./components/AuraChat";
import type { ChatResult } from "./components/AuraChat";
import LiveMode from "./components/LiveMode";
import MemoryPage from "./components/MemoryPage";
import HomePanel, { CallCard } from "./components/HomePanel";
import type { Contact } from "./components/HomePanel";
import type { LiveState } from "./components/LiveMode";
import type { Emotion } from "./lib/emotionModel";
import { speak } from "./lib/djVoice";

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
    if (!r.song) {
      // Sirf baatcheet: jawab bolo, gaana wahi chalne do
      speak(r.reply);
      return;
    }
    setRequest({ id: Date.now(), query: r.song_query, reply: r.reply, mood: r.mood, song: r.song, playId: r.play_id });
  }, []);

  // Live mode: Aura ne play_song bola → gaana turant, browser DJ chup
  // (song + playId: backend ne gaana chun liya hai → wahi bajao, Aura usi ke baare mein bolegi)
  const handleLiveSong = useCallback((query: string, mood: string, song?: Song, playId?: number) => {
    setRequest({ id: Date.now(), query, reply: "", mood: mood as Emotion, silent: true, song, playId });
  }, []);

  // Live mode: pause/resume/next/volume (level = "volume 80 kar do" wala number)
  const handleMusicControl = useCallback((action: string, level?: number) => {
    setControl({ id: Date.now(), action, level });
  }, []);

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
      </button>
      {showMemory && <MemoryPage />}
      {showHome && <HomePanel />}

      <MoodCamera onMood={handleMood} />
      <LiveMode
        onPlaySong={handleLiveSong}
        onMusicControl={handleMusicControl}
        onStateChange={handleLiveState}
        onCallSuggest={setCallCard}
      />
      {callCard && <CallCard contact={callCard} onClose={() => setCallCard(null)} />}
      <AuraChat faceMood={mood} onResult={handleChat} />
      <MusicPlayer mood={mood} request={request} control={control} duck={duck} />
    </main>
  );
}

export default App;