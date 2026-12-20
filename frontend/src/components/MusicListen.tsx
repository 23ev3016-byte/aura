import { useState } from "react";
import { LISTEN_SEC, MOOD_INFO, listenForMood, type MusicMoodResult } from "../lib/musicMood";
import type { Quick } from "./FunPanel";

// 🎧 Aas-paas baj raha gaana (radio, party, dost ka phone) 10 sec suno → uska mood → usi mood ke gaane.
// Aura ka apna model, phone pe hi chalta hai. Awaaz kahin nahi jaati.
type Props = {
  busy: boolean;
  onResult: (text: string, showing: string, quick: Quick) => void;
};

const btn: React.CSSProperties = {
  padding: "10px 18px", borderRadius: 999, border: "none", fontWeight: 700, cursor: "pointer",
  background: "linear-gradient(90deg,var(--accent),var(--accent-2))", color: "#fff",
};

export default function MusicListen({ busy, onResult }: Props) {
  const [state, setState] = useState<"idle" | "listening" | "thinking">("idle");
  const [level, setLevel] = useState(0);
  const [left, setLeft] = useState(LISTEN_SEC);
  const [res, setRes] = useState<MusicMoodResult | null>(null);
  const [err, setErr] = useState("");

  async function listen() {
    setErr("");
    setRes(null);
    setState("listening");
    setLeft(LISTEN_SEC);
    const t0 = Date.now();
    const timer = setInterval(() => setLeft(Math.max(0, LISTEN_SEC - Math.floor((Date.now() - t0) / 1000))), 250);
    try {
      const r = await listenForMood((l) => setLevel(l));
      clearInterval(timer);
      setState("thinking");
      setRes(r);
      const info = MOOD_INFO[r.mood];
      onResult(
        `(Aura's own music-mood model listened to a song playing near me for 10 seconds and felt its vibe is "${info.label}" (slow/sad ↔ calm ↔ upbeat/happy scale). A song with the same vibe has already started; react in 1-2 short lines.)`,
        `🎧 Is gaane ka mood: ${info.emoji} ${info.label}`,
        { query: info.query, mood: info.auraMood },
      );
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setErr(/permission|NotAllowed|denied/i.test(m) ? "Mic ki ijaazat nahi mili. Browser settings mein mic allow karo." : /model|fetch|onnx/i.test(m) ? "Model load nahi hua (internet?). Thodi der baad phir try karo." : m);
    } finally {
      clearInterval(timer);
      setLevel(0);
      setState("idle");
    }
  }

  const info = res ? MOOD_INFO[res.mood] : null;
  return (
    <div className="music-listen">
      <p style={{ margin: "0 0 10px", opacity: 0.75 }}>
        Aas-paas koi gaana baj raha hai? Aura {LISTEN_SEC} sec sun ke batayegi ki wo kis mood ka hai, phir usi mood ke gaane chalayegi.
      </p>
      <button style={btn} disabled={busy || state !== "idle"} onClick={listen}>
        {state === "listening" ? `🎧 Sun rahi hoon… ${left}s` : state === "thinking" ? "🧠 Soch rahi hoon…" : "🎧 Gaana suno"}
      </button>
      {state === "listening" && (
        <div aria-hidden style={{ marginTop: 10, height: 8, borderRadius: 4, background: "var(--chip)", overflow: "hidden", maxWidth: 320 }}>
          <div style={{ height: "100%", width: `${Math.min(100, level * 140)}%`, background: "var(--accent)", transition: "width .1s" }} />
        </div>
      )}
      {info && res && (
        <div style={{ marginTop: 12, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 40 }}>{info.emoji}</span>
          <div>
            <b>{info.label}</b>
            <div style={{ fontSize: 13, opacity: 0.75 }}>
              Vibe meter (dheema → tez): {Math.round(((res.valence + res.arousal) / 2 + 1) * 50)}%
            </div>
          </div>
        </div>
      )}
      {err && <p role="alert" style={{ marginTop: 10, color: "var(--danger, #f87171)" }}>❌ {err}</p>}
      <p style={{ marginTop: 12, fontSize: 12, opacity: 0.6 }}>
        🔒 Awaaz sirf isi phone pe suni jaati hai, kahin bheji ya save nahi hoti. Aura ka apna model, DEAM (Creative Commons gaane) pe train hua: 10 sec mein ~72% sahi (dheema / shaant / tez), yaani andaaza hai, kabhi galat bhi.
      </p>
    </div>
  );
}
