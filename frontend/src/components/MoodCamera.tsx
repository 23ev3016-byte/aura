import { useEffect, useRef, useState } from "react";
import { FaceDetector, FilesetResolver } from "@mediapipe/tasks-vision";
import { EMOTIONS, activeModel, loadEmotionModel, predictEmotion } from "../lib/emotionModel";
import { connectCamera } from "../lib/camera";
import type { Emotion, EmotionScores } from "../lib/emotionModel";
import { describeAll, loadPeople, match } from "../lib/faceId";
import type { Match } from "../lib/faceId";

const EMOJI: Record<Emotion, string> = {
  neutral: "😐", happy: "😀", surprise: "😮", sad: "😢",
  angry: "😠", disgust: "🤢", fear: "😨", contempt: "😒",
};

const topEmotion = (s: EmotionScores) =>
  EMOTIONS.reduce((a, b) => (s[a] > s[b] ? a : b));

type Props = {
  onMood?: (mood: Emotion, scores: EmotionScores) => void;
  accountId?: number; // 🙂 chehra pehchaan (is device par jode gaye chehre)
  onPerson?: (m: Match | null) => void;
};
const RECOGNIZE_MS = 4000; // har 4 sec ek baar "kaun hai" (mood har 0.2 sec)

// 🔒 Camera band/chalu ki pasand yaad rahe
function savedOn() {
  try {
    return localStorage.getItem("aura_mood_cam") !== "off";
  } catch {
    return true;
  }
}

export default function MoodCamera({ onMood, accountId = 0, onPerson }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onMoodRef = useRef(onMood);
  onMoodRef.current = onMood;

  const [on, setOn] = useState(savedOn);
  const [status, setStatus] = useState("⏳ Models load ho rahe hain...");
  const [scores, setScores] = useState<EmotionScores | null>(null);
  const [person, setPerson] = useState<Match | null>(null);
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
    if (!next) setScores(null);
    setStatus(next ? "⏳ Models load ho rahe hain..." : "");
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
    let timer = 0;
    let busy = false;
    let smooth: EmotionScores | null = null;

    async function start() {
      try {
        // 1) MediaPipe face detector
        const vision = await FilesetResolver.forVisionTasks(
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
        setStatus("📷 Camera ki permission do...");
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
          ? "🚫 Camera ki permission nahi mili — mood ke bina bhi Aura chalti hai (voice / chat se)"
          : /NotFound|Requested device/i.test(m) ? "📷 Camera nahi mila — voice / chat se baat karo" : "❌ " + m);
      }
    }

    async function tick() {
      const video = videoRef.current;
      if (busy || !detector || !video || video.readyState < 2) return;
      busy = true;
      try {
        const res = detector.detectForVideo(video, performance.now());
        const bb = res.detections[0]?.boundingBox;
        if (!bb) {
          setStatus("🙈 Chehra nahi dikh raha");
          return;
        }
        setStatus("");
        const raw = await predictEmotion(video, {
          x: bb.originX, y: bb.originY, width: bb.width, height: bb.height,
        });
        // Smoothing: mood baar-baar na jhatke (70% purana + 30% naya)
        const prev = smooth;
        smooth = prev
          ? (Object.fromEntries(EMOTIONS.map((e) => [e, 0.7 * prev[e] + 0.3 * raw[e]])) as EmotionScores)
          : raw;
        setScores(smooth);
        onMoodRef.current?.(topEmotion(smooth), smooth);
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
    };
  }, [on]);

  const top = scores ? topEmotion(scores) : null;

  if (!on) {
    return (
      <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "center", flexWrap: "wrap" }}>
        <span>📷 Mood camera band hai · Aura tumhari baaton se mood samjhegi</span>
        <button className="chip" onClick={toggle} style={{ padding: "8px 14px", cursor: "pointer" }}>Chalu karo</button>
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
        {top && <h2 style={{ fontSize: 40, margin: "0 0 12px" }}>{EMOJI[top]} {top}</h2>}
        {status && <p>{status}</p>}
        <button className="chip" onClick={toggle} style={{ padding: "6px 12px", cursor: "pointer", marginBottom: 8 }}>
          📷 Camera band karo
        </button>
        {scores && activeModel() && <p style={{ fontSize: 12, margin: "0 0 6px", color: "var(--text-dim)" }}>🧠 {activeModel()}</p>}
        {scores &&
          EMOTIONS.map((e) => (
            <div key={e} style={{ display: "flex", alignItems: "center", gap: 8, margin: "4px 0" }}>
              <span style={{ width: 100 }}>{EMOJI[e]} {e}</span>
              <div style={{ flex: 1, height: 8, background: "var(--chip)", borderRadius: 4 }}>
                <div style={{ width: `${scores[e] * 100}%`, height: "100%", background: "var(--accent)", borderRadius: 4 }} />
              </div>
              <span style={{ width: 40, textAlign: "right" }}>{Math.round(scores[e] * 100)}%</span>
            </div>
          ))}
      </div>
    </div>
  );
}