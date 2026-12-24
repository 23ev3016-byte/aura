// 🎙️ Live wali aawaz: backend se 24 kHz PCM tukde aate hi bajao (poora banne ka intezaar nahi)
import { API, apiFetch } from "./api";

const RATE = 24000;
let ctx: AudioContext | null = null;

// Browser bina tap ke aawaz nahi chalne deta → pehle tap par tayyar
function audio(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  ctx ??= new AudioContext({ sampleRate: RATE });
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}
if (typeof window !== "undefined") window.addEventListener?.("pointerdown", () => audio(), { once: true });

/** Tukde kabhi aadhe sample par kat jaate hain → bacha hua byte agle tukde mein jodo. */
export function toSamples(chunk: Uint8Array, carry: Uint8Array): { samples: Float32Array<ArrayBuffer>; carry: Uint8Array } {
  const all = new Uint8Array(carry.length + chunk.length);
  all.set(carry);
  all.set(chunk, carry.length);
  const n = all.length >> 1;
  const view = new DataView(all.buffer);
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
  return { samples, carry: all.slice(n * 2) };
}

/** Kahani / hausla / "aaj ke din": backend har ek ko alag andaaz se padhta hai (tts.py ACTING) */
export type SpeechStyle = "" | "story" | "courage" | "know";

/** true = bol diya (ya roka gaya). false = kuch nahi baja → doosri aawaz try karo. */
export async function playStream(text: string, signal: AbortSignal, onStart: () => void, style: SpeechStyle = ""): Promise<boolean> {
  const ac = audio();
  if (!ac) return false;
  const sources = new Set<AudioBufferSourceNode>();
  let started = false;
  const stopAll = () => sources.forEach((s) => { try { s.stop(); } catch { /* ruk chuka */ } });
  signal.addEventListener("abort", stopAll);
  try {
    const giveUp = AbortSignal.timeout(7000);
    const first = new AbortController();
    const cut = () => { if (!started) first.abort(); };
    giveUp.addEventListener("abort", cut);
    signal.addEventListener("abort", () => first.abort());
    const r = await apiFetch(`${API}/api/tts/stream`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, style }), signal: first.signal,
    });
    if (!r.ok || !r.body) return false;
    if (ac.state !== "running") await Promise.race([ac.resume().catch(() => {}), new Promise((ok) => setTimeout(ok, 500))]);
    if (ac.state !== "running") { first.abort(); return false; }
    const reader = r.body.getReader();
    let carry: Uint8Array = new Uint8Array(0);
    let next = 0;
    let lead = 0.2; // net dheema ho toh khud badhta hai (LiveClient jaisa)
    for (;;) {
      const { done, value } = await reader.read();
      if (done || signal.aborted) break;
      const got = toSamples(value, carry);
      carry = got.carry;
      if (!got.samples.length) continue;
      const buf = ac.createBuffer(1, got.samples.length, RATE);
      buf.copyToChannel(got.samples, 0);
      const s = ac.createBufferSource();
      s.buffer = buf;
      s.connect(ac.destination);
      if (next <= ac.currentTime) {
        if (next > 0) lead = Math.min(0.6, lead + 0.15);
        next = ac.currentTime + lead;
      }
      s.start(next);
      next += buf.duration;
      sources.add(s);
      s.onended = () => sources.delete(s);
      if (!started) { started = true; onStart(); }
    }
    while (!signal.aborted && next > ac.currentTime) await new Promise((ok) => setTimeout(ok, 80));
    return started || signal.aborted;
  } catch {
    // Beech mein net toota: jitna aaya utna baja, wahi line dobara shuru se nahi
    while (started && !signal.aborted && sources.size) await new Promise((ok) => setTimeout(ok, 80));
    return started || signal.aborted;
  } finally {
    signal.removeEventListener("abort", stopAll);
  }
}
