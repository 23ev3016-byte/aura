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
        <b style={{ marginRight: "auto" }}>🙂 Chehra pehchaan</b>
        {!adding && !me && <button className="chip active" onClick={() => setAdding("me")}>➕ Mera chehra jodo</button>}
        {!adding && <button className="chip" onClick={() => setAdding("other")}>➕ Kisi apne ko jodo</button>}
      </div>
      <p className="faceid-note">
        Aura camera mein tumhe pehchaan ke naam se bulayegi, aur Party mode mein chehron par naam dikhayegi.
        Chehre ke sirf 128 numbers <b>isi phone/laptop</b> mein rehte hain: koi tasveer save nahi hoti, server par kuch nahi jaata.
        Doosra phone = dobara jodna padega.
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
              <span>{p.me ? "🙋" : "👤"} <b>{p.name}</b>{p.me ? " (tum)" : ""}</span>
              <span className="faceid-meta">{p.samples.length} jhalak · {new Date(p.added).toLocaleDateString("en-IN")}{p.consent && !p.me ? ` · haan: ${p.consent}` : ""}</span>
              <button className="chip" onClick={() => setPeople(removePerson(accountId, p.name))} aria-label={`${p.name} ka chehra mitao`}>🗑️</button>
            </li>
          ))}
        </ul>
      )}
      {people.length > 1 && (
        <button className="link-btn" onClick={() => { if (confirm("Is device se saare chehre mita dein?")) { forgetAll(accountId); setPeople([]); } }}>
          Sab chehre mitao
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
  const [msg, setMsg] = useState("📷 Camera chalu ho raha hai...");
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
        setMsg(me ? "Camera ki taraf seedha dekho, achhi roshni mein." : "Jinka chehra jodna hai, unhe camera ke saamne laao.");
      })
      .catch((e) => setMsg("🚫 Camera nahi mila: " + (e instanceof Error ? e.message : String(e))));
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
      setMsg("⏳ Model aa raha hai (pehli baar ~7 MB)...");
      for (let tries = 0; got.length < SAMPLES && tries < SAMPLES * 4; tries++) {
        const faces = await describeAll(v);
        if (faces.length === 1) {
          got.push(faces[0].descriptor);
          setCount(got.length);
          setMsg(`📸 ${got.length}/${SAMPLES}: sar thoda idhar-udhar ghumao, muskurao 🙂`);
        } else {
          setMsg(faces.length ? "👥 Ek se zyada chehre dikh rahe hain. Sirf ek insaan camera ke saamne." : "🙈 Chehra nahi dikh raha. Paas aao, roshni mein.");
        }
        await new Promise((r) => setTimeout(r, 600));
      }
      if (got.length < SAMPLES) {
        setMsg("😕 Chehra saaf nahi mila. Roshni badhao aur dobara try karo.");
        return;
      }
      if (!consistent(got)) {
        setMsg("🤔 Beech mein koi aur chehra aa gaya laga. Dobara, sirf ek insaan ke saath.");
        return;
      }
      onDone(name.trim() || defaultName || "Main", me ? "khud" : `${new Date().toLocaleDateString("en-IN")} ko unhone haan kaha`, got);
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
          Naam
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={me ? "Tumhara naam" : "Jaise: Mummy, Rohan"} maxLength={40} />
        </label>
        {!me && (
          <label className="faceid-consent">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            Inhone haan kaha hai ki Aura is device par inka chehra pehchane (kabhi bhi mita sakte hain).
          </label>
        )}
        <p className="faceid-msg" role="status">{msg}</p>
        {busy && <div className="party-meter-bar"><i style={{ width: `${(count / SAMPLES) * 100}%` }} /></div>}
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button className="chip active" onClick={capture} disabled={!canGo}>{busy ? "📸 Le rahe hain..." : `📸 ${SAMPLES} jhalak lo`}</button>
          <button className="chip" onClick={onCancel} disabled={busy}>Rehne do</button>
        </div>
      </div>
    </div>
  );
}
