import { useEffect, useRef, useState } from "react";
import { connectCamera } from "../lib/camera";
import { SAMPLES, addPerson, consistent, describeAll, forgetAll, loadPeople, removePerson } from "../lib/faceId";
import type { Person } from "../lib/faceId";

// 🙂 Chehra pehchaan: apna (aur apno ka, unki haan ke saath) chehra jodo. Sab isi device par.
type Props = { accountId: number; myName: string };

export default function FaceIdCard({ accountId, myName }: Props) {
  const [people, setPeople] = useState<Person[]>(() => loadPeople(accountId));
  const [adding, setAdding] = useState<null | "me" | "other">(null);

  useEffect(() => {
    const on = () => setPeople(loadPeople(accountId));
    window.addEventListener("aura-faces", on);
    return () => window.removeEventListener("aura-faces", on);
  }, [accountId]);

  const me = people.find((p) => p.me);

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <b style={{ marginRight: "auto" }}>🙂 Face ID</b>
        {!adding && !me && <button className="chip active" onClick={() => setAdding("me")}>➕ Add my face</button>}
        {!adding && <button className="chip" onClick={() => setAdding("other")}>➕ Add someone</button>}
      </div>
      <p className="faceid-note">
        Aura greets you by name. Only numbers are kept, <b>on this device</b>. No photos, nothing on the server.
      </p>

      {adding && (
        <Enroll
          me={adding === "me"}
          defaultName={adding === "me" ? myName : ""}
          onDone={(name, consent, samples) => {
            setPeople(addPerson(accountId, name, adding === "me", consent, samples));
            setAdding(null);
          }}
          onCancel={() => setAdding(null)}
        />
      )}

      {people.length > 0 && (
        <ul className="faceid-list">
          {people.map((p) => (
            <li key={p.name}>
              <span>{p.me ? "🙋" : "👤"} <b>{p.name}</b>{p.me ? " (you)" : ""}</span>
              <span className="faceid-meta">{p.samples.length} looks · {new Date(p.added).toLocaleDateString("en-IN")}{p.consent && !p.me ? ` · yes: ${p.consent}` : ""}</span>
              <button className="chip" onClick={() => setPeople(removePerson(accountId, p.name))} aria-label={`Remove ${p.name}'s face`}>🗑️</button>
            </li>
          ))}
        </ul>
      )}
      {people.length > 1 && (
        <button className="link-btn" onClick={() => { if (confirm("Remove all faces from this device?")) { forgetAll(accountId); setPeople([]); } }}>
          Remove all faces
        </button>
      )}
    </div>
  );
}

function Enroll({ me, defaultName, onDone, onCancel }: {
  me: boolean; defaultName: string;
  onDone: (name: string, consent: string, samples: Float32Array[]) => void; onCancel: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [name, setName] = useState(defaultName);
  const [agree, setAgree] = useState(false);
  const [msg, setMsg] = useState("📷 Starting camera…");
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    connectCamera(videoRef.current!)
      .then((s) => {
        if (cancelled) return s();
        stop = s;
        setReady(true);
        setMsg(me ? "Look at the camera in good light." : "Bring them in front of the camera.");
      })
      .catch((e) => setMsg("🚫 No camera: " + (e instanceof Error ? e.message : String(e))));
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [me]);

  async function capture() {
    const v = videoRef.current;
    if (!v) return;
    setBusy(true);
    const got: Float32Array[] = [];
    setCount(0);
    try {
      setMsg("⏳ Loading model (~7 MB, first time)…");
      for (let tries = 0; got.length < SAMPLES && tries < SAMPLES * 4; tries++) {
        const faces = await describeAll(v);
        if (faces.length === 1) {
          got.push(faces[0].descriptor);
          setCount(got.length);
          setMsg(`📸 ${got.length}/${SAMPLES}: turn your head a little, smile 🙂`);
        } else {
          setMsg(faces.length ? "👥 More than one face. Just one person, please." : "🙈 No face. Come closer, into the light.");
        }
        await new Promise((r) => setTimeout(r, 600));
      }
      if (got.length < SAMPLES) {
        setMsg("😕 Face not clear. More light, then retry.");
        return;
      }
      if (!consistent(got)) {
        setMsg("🤔 Someone else got in. Retry with one person.");
        return;
      }
      onDone(name.trim() || defaultName || "Me", me ? "self" : `said yes on ${new Date().toLocaleDateString("en-IN")}`, got);
    } catch (e) {
      setMsg("❌ " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }

  const canGo = ready && !busy && name.trim().length > 0 && (me || agree);

  return (
    <div className="faceid-enroll">
      <video ref={videoRef} playsInline muted />
      <div className="faceid-form">
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={me ? "Your name" : "e.g. Mom, Rohan"} maxLength={40} />
        </label>
        {!me && (
          <label className="faceid-consent">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            They said yes to Aura recognising them on this device.
          </label>
        )}
        <p className="faceid-msg" role="status">{msg}</p>
        {busy && <div className="party-meter-bar"><i style={{ width: `${(count / SAMPLES) * 100}%` }} /></div>}
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button className="chip active" onClick={capture} disabled={!canGo}>{busy ? "📸 Capturing…" : `📸 Capture ${SAMPLES}`}</button>
          <button className="chip" onClick={onCancel} disabled={busy}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
