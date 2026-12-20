import { useEffect, useState } from "react";
import { API, apiFetch } from "../lib/api";
import { recordWav } from "../lib/wavRecorder";

// 🎯 "Hey Aura" ko apni aawaz / lehja sikhao: 8 baar "Hey Aura" + 4 normal baatein → laptop par chhota personal model
type Voice = { trained_at: number; positives: number; negatives: number; pos_pass: number; base_pass: number; neg_false: number; enabled: boolean };

const POS_COUNT = 8;
const POS_SEC = 2;
const NEG_SEC = 5;
// Normal baatein (milte-julte shabd bhi, taaki inpar galti se na jaage)
const NEG_LINES = [
  "Aaj mausam kaafi achha hai, shaam ko bahar chalte hain.",
  "Hey yaar, chai peene chalein kya? Thodi der mein aata hoon.",
  "Mujhe kal subah jaldi uthna hai, alarm laga dena.",
  "Arun aur Anu shaam ko aayenge, aaram se baat karenge.",
];

type Step = "idle" | "pos" | "neg" | "upload";

const btn: React.CSSProperties = { padding: "8px 14px", borderRadius: 999, fontWeight: 700, border: "none", cursor: "pointer" };

function busyMic(on: boolean) {
  window.dispatchEvent(new CustomEvent("aura-mic-busy", { detail: on }));
}

export default function WakeTrainer() {
  const [open, setOpen] = useState(false);
  const [voice, setVoice] = useState<Voice | null>(null);
  const [step, setStep] = useState<Step>("idle");
  const [pos, setPos] = useState<Blob[]>([]);
  const [neg, setNeg] = useState<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [level, setLevel] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [scores, setScores] = useState<number[] | null>(null);

  async function load() {
    try {
      const r = await apiFetch(`${API}/api/wake/voice`);
      setVoice((await r.json()).voice ?? null);
    } catch {
      /* backend band */
    }
  }

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(load, 0);
    return () => window.clearTimeout(t);
  }, [open]);

  // Band karte hi wake word wapas normal
  useEffect(() => () => busyMic(false), []);

  function start() {
    setPos([]);
    setNeg([]);
    setScores(null);
    setMsg(null);
    setStep("pos");
  }

  async function record(kind: "pos" | "neg") {
    setRecording(true);
    setMsg(null);
    busyMic(true);
    try {
      const { wav, peak } = await recordWav(kind === "pos" ? POS_SEC : NEG_SEC, setLevel);
      if (peak < 0.02) {
        setMsg("🔇 Aawaz nahi aayi — mic ke paas bolo aur phir try karo");
        return;
      }
      if (kind === "pos") {
        const next = [...pos, wav];
        setPos(next);
        if (next.length >= POS_COUNT) setStep("neg");
      } else {
        const next = [...neg, wav];
        setNeg(next);
        if (next.length >= NEG_LINES.length) setStep("upload");
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setMsg(/denied|NotAllowed|permission/i.test(m) ? "🚫 Mic ki permission nahi mili" : "❌ " + m);
    } finally {
      setRecording(false);
      setLevel(0);
      busyMic(false);
    }
  }

  async function train() {
    setStep("upload");
    setMsg("⏳ Tumhari aawaz se model ban raha hai (laptop par hi, ~5-10 sec)...");
    const fd = new FormData();
    pos.forEach((b, i) => fd.append("positives", b, `pos_${i}.wav`));
    neg.forEach((b, i) => fd.append("negatives", b, `neg_${i}.wav`));
    try {
      const r = await apiFetch(`${API}/api/wake/voice`, { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail ?? `Error ${r.status}`);
      setVoice(j.voice);
      setScores(j.base_scores);
      setStep("idle");
      setMsg("✅ Ban gaya! Ab Aura ko sula ke (😴) asli mein \"Hey Aura\" bolke dekho.");
      window.dispatchEvent(new Event("aura-wake-reload"));
    } catch (e) {
      setMsg("❌ " + (e instanceof Error ? e.message : String(e)));
    }
  }

  async function toggle() {
    if (!voice) return;
    const r = await apiFetch(`${API}/api/wake/voice`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !voice.enabled }),
    });
    if (r.ok) setVoice((await r.json()).voice);
    window.dispatchEvent(new Event("aura-wake-reload"));
  }

  async function remove() {
    if (!window.confirm("Tumhari aawaz wala wake model hata dein?")) return;
    await apiFetch(`${API}/api/wake/voice`, { method: "DELETE" });
    setVoice(null);
    setScores(null);
    setMsg("🗑️ Hata diya — ab sirf normal wake model");
    window.dispatchEvent(new Event("aura-wake-reload"));
  }

  return (
    <div className="glass" style={{ maxWidth: 760, margin: "14px auto 0", padding: 14, textAlign: "left" }}>
      <button onClick={() => setOpen(!open)} style={{ ...btn, background: "transparent", color: "var(--text)", padding: 0 }}>
        🎯 "Hey Aura" ko apni aawaz sikhao {open ? "▲" : "▼"}
      </button>
      {open && (
        <div style={{ marginTop: 8 }}>
          <p style={{ margin: "0 0 8px", fontSize: 13, opacity: 0.8 }}>
            Aura tumhara "Hey Aura" theek se nahi pakadti? 8 baar "Hey Aura" aur 4 normal lines bolo — laptop par hi ek
            chhota model banega jo tumhara lehja pehchane. Recordings kahin save nahi hoti, sirf model (numbers) rehta hai.
            Ghar walon ki aawaz pe normal model chalta rahega.
          </p>

          {voice && step === "idle" && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
              <span style={{ flex: 1, minWidth: 220, fontSize: 13 }}>
                ✅ Bana hai ({new Date(voice.trained_at * 1000).toLocaleDateString("en-IN")}) · jaanch mein {voice.pos_pass}/{voice.positives} pakde
                (normal model: {voice.base_pass}/{voice.positives}) · galat jaage: {voice.neg_false}/{voice.negatives}
              </span>
              <button onClick={toggle} style={{ ...btn, background: voice.enabled ? "#22c55e" : "var(--chip)", color: voice.enabled ? "#111" : "var(--text)" }}>
                {voice.enabled ? "🟢 Chalu" : "⚪ Band"}
              </button>
              <button onClick={remove} style={{ ...btn, background: "transparent", border: "1px solid #7f1d1d", color: "#f87171" }}>🗑️</button>
            </div>
          )}

          {step === "idle" && (
            <button onClick={start} style={{ ...btn, background: "linear-gradient(90deg,var(--accent),var(--accent-2))", color: "#fff" }}>
              {voice ? "🔁 Dobara sikhao" : "🎙️ Shuru karo"}
            </button>
          )}

          {step === "pos" && (
            <div>
              <p style={{ margin: "4px 0" }}>
                <b>{pos.length + 1}/{POS_COUNT}:</b> button dabao aur 2 second mein normal tarah bolo: <b>"Hey Aura"</b>
                {pos.length >= 3 && <span style={{ opacity: 0.7 }}> (thoda alag andaaz se bhi: dheere, tez, door se)</span>}
              </p>
              <button disabled={recording} onClick={() => record("pos")} style={{ ...btn, background: recording ? "#ef4444" : "var(--accent)", color: "#111" }}>
                {recording ? "🔴 Bolo..." : "🎙️ Record (2 sec)"}
              </button>
            </div>
          )}

          {step === "neg" && (
            <div>
              <p style={{ margin: "4px 0" }}>
                <b>{neg.length + 1}/{NEG_LINES.length}:</b> ab normal baat — ye line padho (5 sec): <br />
                <i>"{NEG_LINES[neg.length]}"</i>
              </p>
              <button disabled={recording} onClick={() => record("neg")} style={{ ...btn, background: recording ? "#ef4444" : "var(--accent)", color: "#111" }}>
                {recording ? "🔴 Padho..." : "🎙️ Record (5 sec)"}
              </button>
            </div>
          )}

          {recording && (
            <div style={{ height: 6, background: "var(--chip)", borderRadius: 3, marginTop: 8 }}>
              <div style={{ width: `${Math.min(100, level * 300)}%`, height: "100%", background: "var(--accent)", borderRadius: 3 }} />
            </div>
          )}

          {step === "upload" && pos.length >= POS_COUNT && neg.length >= NEG_LINES.length && !msg?.startsWith("⏳") && (
            <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
              <button onClick={train} style={{ ...btn, background: "var(--accent)", color: "#111" }}>✨ Model banao</button>
              <button onClick={() => setStep("idle")} style={{ ...btn, background: "var(--chip)", color: "var(--text)" }}>Cancel</button>
            </div>
          )}

          {step !== "idle" && step !== "upload" && (
            <button onClick={() => setStep("idle")} style={{ ...btn, background: "transparent", color: "var(--text)", opacity: 0.7, marginTop: 6 }}>
              Cancel
            </button>
          )}

          {scores && (
            <p style={{ fontSize: 12, opacity: 0.7, margin: "8px 0 0" }}>
              Normal model ke score (har "Hey Aura" par, 0.5 = jaagna): {scores.join(" · ")}
            </p>
          )}
          {msg && <p style={{ margin: "8px 0 0" }}>{msg}</p>}
        </div>
      )}
    </div>
  );
}
