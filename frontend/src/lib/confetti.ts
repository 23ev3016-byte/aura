// 🎉 Chhota sa confetti: dil aur chamak udte hain (👍 like par)
const PIECES = ["❤️", "💜", "💖", "✨", "🎵", "💕", "⭐"];

export function confetti(x = window.innerWidth / 2, y = window.innerHeight - 90, count = 26) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  for (let i = 0; i < count; i++) {
    const el = document.createElement("span");
    el.className = "confetti";
    el.textContent = PIECES[i % PIECES.length];
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9; // zyada-tar upar ki taraf
    const dist = 120 + Math.random() * 220;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
    el.style.setProperty("--dy", `${Math.sin(angle) * dist}px`);
    el.style.setProperty("--rot", `${(Math.random() - 0.5) * 540}deg`);
    el.style.fontSize = `${14 + Math.random() * 16}px`;
    el.style.animationDelay = `${Math.random() * 120}ms`;
    document.body.appendChild(el);
    window.setTimeout(() => el.remove(), 1600);
  }
}
