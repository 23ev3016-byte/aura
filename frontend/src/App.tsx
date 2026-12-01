import { useCallback, useEffect, useState } from "react";
import MoodCamera from "./components/MoodCamera";
import MusicPlayer from "./components/MusicPlayer";
import type { Emotion } from "./lib/emotionModel";

type Health = { status: string; message: string };

function App() {
  const [backendOk, setBackendOk] = useState<boolean | null>(null);
  const [mood, setMood] = useState<Emotion | null>(null);

  useEffect(() => {
    fetch("http://localhost:8000/api/health")
      .then((res) => res.json())
      .then((data: Health) => setBackendOk(data.status === "ok"))
      .catch(() => setBackendOk(false));
  }, []);

  // Mood sirf tab update ho jab sach mein badle
  const handleMood = useCallback((m: Emotion) => {
    setMood((prev) => (prev === m ? prev : m));
  }, []);

  return (
    <main style={{ fontFamily: "sans-serif", textAlign: "center", padding: "32px 16px" }}>
      <h1 style={{ margin: 0 }}>✨ Aura</h1>
      <p style={{ opacity: 0.7, marginTop: 4 }}>Your mood. Your music.</p>
      <p style={{ fontSize: 12, opacity: 0.6 }}>
        Backend: {backendOk === null ? "⏳" : backendOk ? "🟢 connected" : "🔴 offline"}
      </p>

      <MoodCamera onMood={handleMood} />
      <MusicPlayer mood={mood} />
    </main>
  );
}

export default App;