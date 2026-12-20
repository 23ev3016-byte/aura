import { useState } from "react";
import { API, apiFetch, errorText } from "../lib/api";
import type { Emotion } from "../lib/emotionModel";
import type { JourneyPlan, JourneyProgress } from "../lib/journey";

// 🌈 Mood safar: "abhi kaisa lag raha hai" → "kahan jaana hai" → gaane padaav-dar-padaav
const STARTS: [string, string][] = [
  ["sad", "😢 Sad"], ["angry", "😠 Angry"], ["fear", "😟 Anxious"], ["tired", "🥱 Tired"], ["neutral", "😐 Okay"], ["happy", "🙂 Happy"],
];
const GOALS: [string, string][] = [["happy", "😊 Happy"], ["calm", "😴 Calm / sleep"], ["focus", "🎯 Focus"], ["energy", "⚡ Energy"]];

function fromFace(m: Emotion | null): string {
  if (m === "sad") return "sad";
  if (m === "angry" || m === "disgust" || m === "contempt") return "angry";
  if (m === "fear") return "fear";
  if (m === "happy") return "happy";
  return "neutral";
}

export default function JourneyPanel({ mood, onStart }: { mood: Emotion | null; onStart: (p: JourneyPlan) => void }) {
  const [start, setStart] = useState<string | null>(null); // null = camera wala mood
  const [goal, setGoal] = useState("happy");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosenStart = start ?? fromFace(mood);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch(`${API}/api/journey?start=${chosenStart}&goal=${goal}`);
      if (!r.ok) throw new Error(await errorText(r));
      onStart(await r.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="glass journey-panel">
      <div className="news-head">
        <b>🌈 Mood journey</b>
      </div>
      <p className="journey-sub">Songs that shift your mood step by step.</p>
      <div className="journey-row">
        <span className="journey-q">Now:</span>
        {STARTS.map(([k, l]) => (
          <button key={k} className={`chip ${chosenStart === k ? "active" : ""}`} aria-pressed={chosenStart === k} onClick={() => setStart(k)}>
            {l}
          </button>
        ))}
      </div>
      <div className="journey-row">
        <span className="journey-q">Goal:</span>
        {GOALS.map(([k, l]) => (
          <button key={k} className={`chip ${goal === k ? "active" : ""}`} aria-pressed={goal === k} onClick={() => setGoal(k)}>
            {l}
          </button>
        ))}
      </div>
      <button className="journey-go" onClick={go} disabled={busy}>{busy ? "⏳" : "🌈 Start"}</button>
      {start === null && mood && <span className="journey-sub"> (mood from camera)</span>}
      {error && <p>❌ {error}</p>}
    </div>
  );
}

// Har tab par: chalte safar ke padaav, abhi wala chamakta hua
export function JourneyBar({ progress, onStop }: { progress: NonNullable<JourneyProgress>; onStop: () => void }) {
  const { plan, step, done } = progress;
  return (
    <div className="glass journey-bar" role="status">
      <div className="journey-steps">
        {plan.steps.map((s, i) => (
          <span key={s.key} className={`jstep ${i < step || done ? "past" : ""} ${i === step && !done ? "now" : ""}`}>
            {s.emoji} {s.label}
          </span>
        ))}
      </div>
      {done ? (
        <span className="journey-done">✨ Journey complete!</span>
      ) : null}
      <button className="chip" onClick={onStop} aria-label={done ? "Close" : "Stop journey"}>{done ? "✕" : "✕ Stop"}</button>
    </div>
  );
}
