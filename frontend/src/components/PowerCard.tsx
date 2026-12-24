import { useSyncExternalStore } from "react";
import Icon from "./Icon";
import { mutedByUser, onMuteChange, setMuted } from "../lib/mute";

const useMuted = () => useSyncExternalStore(onMuteChange, mutedByUser);

type Props = {
  on: boolean;
  camOn: boolean;
  status: string;
  caption: string; // Aura ne abhi kya kaha (mute mein bhi padh sako)
  onPower: (on: boolean) => void;
};

// ⏻ Bluetooth speaker jaisa ek button: dabaya → Aura on, chehra dekh ke khud baat shuru karti hai
export default function PowerCard({ on, camOn, status, caption, onPower }: Props) {
  return (
    <section className={`power-card glass ${on ? "on" : ""}`}>
      <button className="power-btn" onClick={() => onPower(!on)} aria-pressed={on} aria-label={on ? "Turn Aura off" : "Turn Aura on"}>
        <Icon name="power" size={28} />
      </button>
      <div className="power-text">
        <b>{on ? "Aura is on" : "Talk to Aura"}</b>
        <span role="status">{status && (on || status.startsWith("❌")) ? status : camOn ? "One tap. She sees your mood and starts talking." : "One tap, and she starts talking with you."}</span>
        {on && caption && <p>{caption}</p>}
      </div>
    </section>
  );
}

// 🔇 Har tab / har screen par: ek tap = Aura turant chup (gaana chalta rahe)
export function MuteButton({ show, small, low }: { show: boolean; small?: boolean; low?: boolean }) {
  const muted = useMuted();
  if (!show && !muted) return null;
  return (
    <button className={`mute-fab ${muted ? "muted" : ""} ${small ? "small" : ""} ${low ? "low" : ""}`} onClick={() => setMuted(!muted)} aria-pressed={muted} aria-label={muted ? "Aura muted" : "Mute Aura"}
      title={muted ? "Aura is muted. Tap to unmute" : "Mute Aura's voice (music keeps playing)"}>
      <Icon name={muted ? "close" : "volume"} size={18} /> <span>{muted ? "Aura muted" : "Mute Aura"}</span>
    </button>
  );
}
