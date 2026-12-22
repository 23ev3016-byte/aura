// 🔇 Aura ki aawaz band / chalu (gaana aur family ki recording nahi). Mute mein bhi Aura sunti hai, jawab text mein aata hai.
// Jaan-boojh ke yaad nahi rakhte: app dobara khule toh Aura chupchaap "kharab" na lage.
let muted = false;
const listeners = new Set<() => void>();

export const isMuted = () => muted;

export function setMuted(on: boolean) {
  if (muted === on) return;
  muted = on;
  listeners.forEach((l) => l());
}

export function onMuteChange(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
