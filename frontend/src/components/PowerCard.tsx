import { useSyncExternalStore } from "react";
import { isMuted, onMuteChange, setMuted } from "../lib/mute";

const useMuted = () => useSyncExternalStore(onMuteChange, isMuted);

type Props = {
  on: boolean;
  status: string;
  caption: string; // Aura ne abhi kya kaha (mute mein bhi padh sako)
  onPower: (on: boolean) => void;
};

// ⏻ Bluetooth speaker jaisa ek button: dabaya → Aura on, chehra dekh ke khud baat shuru karti hai
export default function PowerCard({ on, status, caption, onPower }: Props) {
  return (
    <section className={`power-card glass ${on ? "on" : ""}`}>
      <button className="power-btn" onClick={() => onPower(!on)} aria-pressed={on} aria-label={on ? "Turn Aura off" : "Turn Aura on"}>
        ⏻
      </button>
      <div className="power-text">
        <b>{on ? "Aura is on" : "Turn on Aura"}</b>
        <span role="status">{status && (on || status.startsWith("❌")) ? status : "One tap. Aura sees your mood and starts talking."}</span>
        {on && caption && <p>💬 {caption}</p>}
      </div>
    </section>
  );
}

// 🔇 Har tab / har screen par: ek tap = Aura turant chup (gaana chalta rahe)
export function MuteButton({ show }: { show: boolean }) {
  const muted = useMuted();
  if (!show && !muted) return null;
  return (
    <button className={`mute-fab ${muted ? "muted" : ""}`} onClick={() => setMuted(!muted)} aria-pressed={muted}
      title={muted ? "Aura is muted. Tap to unmute" : "Mute Aura's voice (music keeps playing)"}>
      {muted ? "🔇 Muted" : "🔊 Mute"}
    </button>
  );
}
