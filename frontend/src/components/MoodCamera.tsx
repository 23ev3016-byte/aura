import { useCallback, useEffect, useRef, useState } from "react";
import { FaceDetector, FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { EMOTIONS, activeModel, loadEmotionModel, predictEmotion } from "../lib/emotionModel";
import { connectCamera } from "../lib/camera";
import type { Emotion, EmotionScores } from "../lib/emotionModel";
import { describeAll, loadPeople, match } from "../lib/faceId";
import type { Match } from "../lib/faceId";
import { GROUPS, GROUP_EMOTION, REST_MODEL, RestRecorder, forgetRest, loadRest, readGroups, saveRest, topGroup } from "../lib/moodGroup";
import type { GroupScores, MoodGroup } from "../lib/moodGroup";
import { LOOKS, LOOK_EMOTION, LOOK_LABEL, howMuch, loadMyFace, readFace, taught } from "../lib/myFace";
import type { Reading, Shapes } from "../lib/myFace";
import TeachFace from "./TeachFace";

const LABEL: Record<MoodGroup, string> = { bright: "😊 Bright", calm: "😌 Calm", low: "😔 Low" };

function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "4px 0" }}>
      <span style={{ width: 110 }}>{label}</span>
      <div style={{ flex: 1, height: 8, background: "var(--chip)", borderRadius: 4 }}>
        <div style={{ width: `${value * 100}%`, height: "100%", background: "var(--accent)", borderRadius: 4 }} />
      </div>
      <span style={{ width: 40, textAlign: "right" }}>{Math.round(value * 100)}%</span>
    </div>
  );
}

type Props = {
  onMood?: (mood: Emotion) => void; // 3 mood: happy / neutral / sad
  accountId?: number; // 🙂 chehra pehchaan (is device par jode gaye chehre)
  onPerson?: (m: Match | null) => void;
  onEnabled?: (on: boolean) => void;
};
const RECOGNIZE_MS = 4000; // har 4 sec ek baar "kaun hai" (mood har 0.2 sec)

// 🔒 Camera band/chalu ki pasand yaad rahe
function savedOn() {
  try {
    return localStorage.getItem("aura_mood_cam") === "on"; // optional: default band
  } catch {
    return false;
  }
}

export default function MoodCamera({ onMood, accountId = 0, onPerson, onEnabled }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const accountRef = useRef(accountId);
  useEffect(() => {
    accountRef.current = accountId;
  }, [accountId]);
  const onMoodRef = useRef(onMood);
  onMoodRef.current = onMood;

  const [on, setOn] = useState(savedOn);
  useEffect(() => onEnabled?.(on), [on, onEnabled]);
  const [status, setStatus] = useState("⏳ Loading…");
  const [scores, setScores] = useState<GroupScores | null>(null);
  // 🎯 Mera normal chehra: rest = is device par yaad 3 numbers; calP = 0..1 (null = abhi record nahi ho raha)
  const [rest, setRest] = useState(() => loadRest(accountId));
  // 🎭 Sikhaya hua chehra: iske saath photo wala model chalta hi nahi (tez + user ka apna)
  const [myFace, setMyFace] = useState(() => loadMyFace(accountId));
  const myFaceRef = useRef(myFace);
  const [reading, setReading] = useState<Reading | null>(null);
  const teachRef = useRef<((s: Shapes) => void) | null>(null);
  const listenShapes = useCallback((l: ((s: Shapes) => void) | null) => { teachRef.current = l; }, []);
  const restRef = useRef(rest);
  const recRef = useRef<RestRecorder | null>(null);
  const [calP, setCalP] = useState<number | null>(null);
  const [calMsg, setCalMsg] = useState("");
  useEffect(() => {
    const reload = () => {
      restRef.current = loadRest(accountId);
      setRest(restRef.current);
      myFaceRef.current = loadMyFace(accountId);
      setMyFace(myFaceRef.current);
      if (!myFaceRef.current) setReading(null);
    };
    reload();
    window.addEventListener("aura-rest", reload);
    return () => window.removeEventListener("aura-rest", reload);
  }, [accountId]);

  function startCalibration() {
    recRef.current = new RestRecorder();
    setCalMsg("");
    setCalP(0);
  }
  function cancelCalibration() {
    recRef.current = null;
    setCalP(null);
  }
  const [person, setPerson] = useState<Match | null>(null);
  const personRef = useRef<Match | null>(null);
  const onPersonRef = useRef(onPerson);
  useEffect(() => {
    onPersonRef.current = onPerson;
  });

  // 🙂 Kaun hai? Sirf tab jab is device par koi chehra joda gaya ho (warna 7 MB model load hi nahi)
  useEffect(() => {
    if (!on) return;
    let people = loadPeople(accountId);
    let busy = false;
    let last: string | null = null;
    const reload = () => {
      people = loadPeople(accountId);
    };
    window.addEventListener("aura-faces", reload);
    const t = window.setInterval(async () => {
      const v = videoRef.current;
      if (busy || !people.length || !v || v.readyState < 2) return;
      busy = true;
      try {
        const faces = await describeAll(v);
        faces.sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h); // sabse paas wala chehra
        const m = faces[0] ? match(faces[0].descriptor, people) : null;
        if ((m?.name ?? null) !== last) {
          last = m?.name ?? null;
          personRef.current = m;
          setPerson(m);
          onPersonRef.current?.(m);
        }
      } catch (e) {
        console.warn("[faceId]", e);
      } finally {
        busy = false;
      }
    }, RECOGNIZE_MS);
    return () => {
      clearInterval(t);
      window.removeEventListener("aura-faces", reload);
    };
  }, [on, accountId]);

  function toggle() {
    const next = !on;
    setOn(next);
    if (!next) { setScores(null); setReading(null); }
    cancelCalibration();
    setStatus(next ? "⏳ Loading…" : "");
    try {
      localStorage.setItem("aura_mood_cam", next ? "on" : "off");
    } catch {
      /* chalega */
    }
  }

  useEffect(() => {
    if (!on) return;
    let cancelled = false;
    let stopCam: (() => void) | null = null;
    let detector: FaceDetector | null = null;
    let marks: FaceLandmarker | null = null; // 🎭 sirf sikhate waqt / sikhane ke baad (3.7 MB)
    let marksLoading = false;
    let vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;
    let soft: number[] | null = null;
    let timer = 0;
    let busy = false;
    let smooth: EmotionScores | null = null;

    async function start() {
      try {
        // 1) MediaPipe face detector
        vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm"
        );
        detector = await FaceDetector.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
          },
          runningMode: "VIDEO",
        });
        // 2) Emotion model
        await loadEmotionModel();
        if (cancelled) return;

        // 3) Camera
        setStatus("📷 Allow the camera…");
        const stop = await connectCamera(videoRef.current!); // 📷 poore app ka ek hi camera
        if (cancelled) {
          stop();
          return;
        }
        stopCam = stop;
        setStatus("");
        timer = window.setInterval(tick, 200); // 5 baar per second
      } catch (err) {
        console.error(err);
        const m = err instanceof Error ? err.message : String(err);
        setStatus(/denied|permission|NotAllowed/i.test(m)
          ? "🚫 Camera blocked. Aura still works by voice and chat."
          : /NotFound|Requested device/i.test(m) ? "📷 No camera. Use voice or chat." : "❌ " + m);
      }
    }

    async function loadMarks() {
      if (marksLoading || !vision) return;
      marksLoading = true;
      try {
        const m = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task" },
          runningMode: "VIDEO", numFaces: 2, outputFaceBlendshapes: true,
        });
        if (cancelled) m.close();
        else marks = m;
      } catch (e) {
        console.warn("[myFace]", e);
        if (teachRef.current) setStatus("Couldn't load the face reader. Check the internet.");
        window.setTimeout(() => { marksLoading = false; }, 10000); // thodi der baad phir
      }
    }

    /** true = is frame ka kaam ho gaya. Sikhaya nahi / koi aur saamne / reader taiyaar nahi → purana model. */
    function readMine(video: HTMLVideoElement): boolean {
      const teach = teachRef.current;
      const face = myFaceRef.current;
      if (!teach && !(taught(face) && (personRef.current?.me ?? true))) return false;
      if (!marks) {
        void loadMarks();
        if (teach) setStatus("⏳ Getting ready…");
        return !!teach;
      }
      const r = marks.detectForVideo(video, performance.now());
      if (teach && r.faceBlendshapes.length !== 1) {
        setStatus(r.faceBlendshapes.length ? "👥 Just you in the frame, please" : "🙈 No face in view");
        return true;
      }
      const s = r.faceBlendshapes[0]?.categories.map((c) => c.score);
      if (!s) {
        setStatus("🙈 No face in view");
        return true;
      }
      setStatus("");
      if (teach) {
        teach(s);
        return true;
      }
      const old = soft; // 60% naya: chhote badlaav jaldi dikhein, par kaanpe nahi
      soft = old ? s.map((x, i) => 0.6 * x + 0.4 * old[i]) : s;
      const got = readFace(face!, soft);
      setReading(got);
      onMoodRef.current?.(LOOK_EMOTION[got.look]);
      return true;
    }

    async function tick() {
      const video = videoRef.current;
      if (busy || !detector || !video || video.readyState < 2) return;
      busy = true;
      try {
        if (readMine(video)) return;
        const res = detector.detectForVideo(video, performance.now());
        const bb = res.detections[0]?.boundingBox;
        if (!bb) {
          setStatus("🙈 No face in view");
          return;
        }
        setStatus("");
        const raw = await predictEmotion(video, {
          x: bb.originX, y: bb.originY, width: bb.width, height: bb.height,
        });
        if (cancelled) return;
        // 🎯 Calibration: 10 sec normal chehra (do log dikhein toh ruko)
        const rec = recRef.current;
        if (rec) {
          if (res.detections.length > 1) {
            setStatus("👥 Just you in the frame, please");
            return;
          }
          const p = rec.add(raw, performance.now());
          setCalP(p);
          if (p >= 1) {
            recRef.current = null;
            setCalP(null);
            const r = rec.result();
            if (r) {
              saveRest(accountRef.current, r);
              setCalMsg("✅ Got it. I'll read changes from your normal face.");
            } else setCalMsg("🙂 You were smiling! Relax your face and try again.");
          }
          return;
        }
        // Smoothing: mood baar-baar na jhatke (70% purana + 30% naya)
        const prev = smooth;
        smooth = prev
          ? (Object.fromEntries(EMOTIONS.map((e) => [e, 0.7 * prev[e] + 0.3 * raw[e]])) as EmotionScores)
          : raw;
        // Pehchana hua koi aur (mera chehra nahi) ho toh mera normal chehra uspar mat lagao
        const mine = activeModel() === REST_MODEL && (personRef.current?.me ?? true);
        const g = readGroups(smooth, mine ? restRef.current : null);
        setScores(g);
        setReading(null);
        onMoodRef.current?.(GROUP_EMOTION[topGroup(g)]);
      } finally {
        busy = false;
      }
    }

    start();
    return () => {
      cancelled = true;
      clearInterval(timer);
      stopCam?.();
      detector?.close();
      marks?.close();
    };
  }, [on]);

  const top = scores && !reading ? topGroup(scores) : null;

  if (!on) {
    return (
      <div className="empty">
        <b>The camera is off, and Aura works fine without it</b>
        <span>She understands you from your words and voice. Turn this on if you'd like her to also guess your mood from your face. It's in beta and can be wrong. Video never leaves your device.</span>
        <button className="pill on" onClick={toggle}>Turn on camera</button>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", gap: 24, justifyContent: "center", alignItems: "flex-start", flexWrap: "wrap" }}>
      <video
        ref={videoRef}
        muted
        playsInline
        style={{ width: 420, maxWidth: "100%", borderRadius: 16, transform: "scaleX(-1)", background: "#000" }}
      />
      <div style={{ minWidth: 240, textAlign: "left" }}>
        {person && <p className="faceid-badge">👋 {person.name}</p>}
        {top && <h2 style={{ fontSize: 40, margin: "0 0 12px" }}>{LABEL[top]}</h2>}
        {reading && <h2 aria-live="off" style={{ fontSize: 34, margin: "0 0 12px" }}>{LOOK_LABEL[reading.look]}{howMuch(reading) && <small className="count">{howMuch(reading)}</small>}</h2>}
        {status && <p>{status}</p>}
        <button className="chip" onClick={toggle} style={{ padding: "6px 12px", cursor: "pointer", marginBottom: 8 }}>
          📷 Turn off
        </button>
        {reading && LOOKS.filter((k) => reading.all[k] !== undefined).map((k) => <Bar key={k} label={LOOK_LABEL[k]} value={reading.all[k]!} />)}
        {scores && !reading && activeModel() && <p style={{ fontSize: 12, margin: "0 0 6px", color: "var(--text-dim)" }}>🧠 {activeModel()}</p>}
        {scores && !reading && GROUPS.map((e) => <Bar key={e} label={LABEL[e]} value={scores[e]} />)}
        <TeachFace accountId={accountId} face={myFace} listen={listenShapes} />
        {calP !== null ? (
          <div className="rest-face">
            <p>🎯 Relax your face and look at the camera… {Math.round(calP * 100)}%</p>
            <progress value={calP} max={1} aria-label="Learning your normal face" />
            <button className="chip" onClick={cancelCalibration}>Cancel</button>
          </div>
        ) : scores && !reading && activeModel() === REST_MODEL && (
          <div className="rest-face">
            <p>{calMsg || (rest ? "🎯 Tuned to your normal face" : "🎯 Reading you wrong? Show me your normal face for 10 seconds. No photo is saved.")}</p>
            <button className="chip" onClick={startCalibration}>{rest ? "Redo" : "Set my normal face"}</button>
            {rest && <button className="chip" onClick={() => { forgetRest(accountId); setCalMsg(""); }}>Remove</button>}
          </div>
        )}
      </div>
    </div>
  );
}