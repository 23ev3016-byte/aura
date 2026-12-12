import { useEffect, useRef, useState } from "react";
import { FaceDetector, FilesetResolver } from "@mediapipe/tasks-vision";
import { EMOTIONS, loadEmotionModel, predictEmotion } from "../lib/emotionModel";
import type { Emotion, EmotionScores } from "../lib/emotionModel";

const EMOJI: Record<Emotion, string> = {
  neutral: "😐", happy: "😀", surprise: "😮", sad: "😢",
  angry: "😠", disgust: "🤢", fear: "😨", contempt: "😒",
};

const topEmotion = (s: EmotionScores) =>
  EMOTIONS.reduce((a, b) => (s[a] > s[b] ? a : b));

type Props = { onMood?: (mood: Emotion, scores: EmotionScores) => void };

export default function MoodCamera({ onMood }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onMoodRef = useRef(onMood);
  onMoodRef.current = onMood;

  const [status, setStatus] = useState("⏳ Models load ho rahe hain...");
  const [scores, setScores] = useState<EmotionScores | null>(null);

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let detector: FaceDetector | null = null;
    let timer = 0;
    let busy = false;
    let smooth: EmotionScores | null = null;

    async function start() {
      try {
        // 1) MediaPipe face detector
        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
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
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        setStatus("");
        timer = window.setInterval(tick, 200); // 5 baar per second
      } catch (err) {
        console.error(err);
        setStatus("❌ " + (err instanceof Error ? err.message : String(err)));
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
      stream?.getTracks().forEach((t) => t.stop());
      detector?.close();
    };
  }, []);

  const top = scores ? topEmotion(scores) : null;

  return (
    <div style={{ display: "flex", gap: 24, justifyContent: "center", alignItems: "flex-start", flexWrap: "wrap" }}>
      <video
        ref={videoRef}
        muted
        playsInline
        style={{ width: 420, maxWidth: "100%", borderRadius: 16, transform: "scaleX(-1)", background: "#000" }}
      />
      <div style={{ minWidth: 240, textAlign: "left" }}>
        {top && <h2 style={{ fontSize: 40, margin: "0 0 12px" }}>{EMOJI[top]} {top}</h2>}
        {status && <p>{status}</p>}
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