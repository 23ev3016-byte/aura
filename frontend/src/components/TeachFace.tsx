import { useEffect, useRef, useState } from "react";
import { LOOKS, LOOK_ASK, LOOK_LABEL, TeachRecorder, addLook, forgetMyFace, saveMyFace, startFace, taught } from "../lib/myFace";
import type { Look, MyFace, Shapes } from "../lib/myFace";

type Props = {
  accountId: number; face: MyFace | null;
  listen: (l: ((s: Shapes) => void) | null) => void; // camera ke numbers (sirf akela chehra dikhe tab)
};

// 🎭 Ek minute ki "training": har haav-bhaav 4 second
export default function TeachFace({ accountId, face, listen }: Props) {
  const [step, setStep] = useState<number | null>(null); // LOOKS mein kaunsa; null = band
  const [phase, setPhase] = useState<"ask" | "go">("ask");
  const [p, setP] = useState(0);
  const [msg, setMsg] = useState("");
  const draft = useRef<MyFace | null>(null);
  useEffect(() => () => listen(null), [listen]);

  const look: Look | null = step === null ? null : LOOKS[step];
  const count = draft.current ? Object.keys(draft.current.looks).length : 0;

  function next(from: number) {
    setPhase("ask");
    setP(0);
    if (from + 1 < LOOKS.length) return setStep(from + 1);
    finish();
  }
  function finish() {
    listen(null);
    const f = draft.current;
    setStep(null);
    if (!taught(f)) return setMsg("Nothing saved. Teach at least one expression besides your normal face.");
    saveMyFace(accountId, f);
    setMsg("Done. Aura now follows your own expressions, small ones too.");
  }
  function record(i: number) {
    const which = LOOKS[i];
    const rec = new TeachRecorder();
    let begin = 0;
    setMsg("");
    setPhase("go");
    setP(0);
    listen((s) => {
      const now = performance.now();
      begin ||= now;
      if (now - begin < 700) return; // chehra banne do
      const got = rec.add(s, now);
      setP(got);
      if (got < 1) return;
      listen(null);
      const r = rec.result();
      if (which === "calm") draft.current = startFace(r);
      else {
        const { face: f, problem } = addLook(draft.current!, which, r.mid);
        if (problem) {
          setPhase("ask");
          return setMsg(problem === "small" ? "That looked like your normal face. Make it a bit bigger and try again, or skip." : `That looked the same as ${LOOK_LABEL[problem]}. Try a different face, or skip.`);
        }
        draft.current = f;
      }
      next(i);
    });
  }

  if (step === null || !look) {
    return (
      <div className="rest-face">
        <p>{msg || (taught(face)
          ? `🎭 Reading your own expressions: ${Object.keys(face.looks).map((k) => LOOK_LABEL[k as Look]).join(", ")}`
          : "🎭 Teach Aura your face. Show 6 expressions, about a minute. She then notices small changes too. No photo is saved, only numbers, on this device.")}</p>
        <button className={`pill ${taught(face) ? "" : "on"}`} onClick={() => { draft.current = null; setMsg(""); setPhase("ask"); setStep(0); }}>{taught(face) ? "Teach again" : "Teach my face"}</button>
        {taught(face) && <button className="pill" onClick={() => { forgetMyFace(accountId); setMsg(""); }}>Remove</button>}
      </div>
    );
  }
  return (
    <div className="rest-face teach" role="group" aria-label="Teach my face">
      <small>{step + 1} of {LOOKS.length}</small>
      <h3>{LOOK_LABEL[look]}</h3>
      <p aria-live="polite">{phase === "go" ? "Hold it…" : LOOK_ASK[look]}</p>
      {phase === "go" && <progress value={p} max={1} aria-label="Learning this expression" />}
      {msg && <p className="pl-err" role="alert">{msg}</p>}
      <div className="pills">
        {phase === "ask" && <button className="pill on" onClick={() => record(step)}>I'm ready</button>}
        {phase === "ask" && look !== "calm" && <button className="pill" onClick={() => { setMsg(""); next(step); }}>Skip</button>}
        {count > 0 && phase === "ask" && <button className="pill" onClick={finish}>Finish</button>}
        <button className="pill" onClick={() => { listen(null); setStep(null); setMsg(""); }}>Cancel</button>
      </div>
    </div>
  );
}
