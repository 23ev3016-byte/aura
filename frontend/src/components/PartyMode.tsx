import { useEffect, useRef, useState } from "react";
import { FaceDetector, FilesetResolver } from "@mediapipe/tasks-vision";
import { connectCamera } from "../lib/camera";
import { confetti } from "../lib/confetti";
import { loadEmotionModel, predictEmotion } from "../lib/emotionModel";
import type { Emotion, EmotionScores } from "../lib/emotionModel";
import { VIBES, VibeTracker, groupMood, motionEnergy, pickVibe, toGray, topEmotion } from "../lib/party";
import type { GroupMood, Vibe } from "../lib/party";
import { describeAll, loadPeople, match } from "../lib/faceId";

// 🎉 Party mode: camera kai chehre dekhe → group ka mood + kitna naach rahe hain → usi vibe ke gaane.
// Camera ki tasveer phone se bahar nahi jaati, kuch save nahi hota.
const EMOJI: Record<Emotion, string> = {
  happy: "😄", surprise: "😲", neutral: "🙂", sad: "😢", angry: "😠", fear: "😨", disgust: "🤢", contempt: "😒",
};
const MAX_FACES = 8;
const TICK_MS = 700;

type Face = { x: number; y: number; w: number; h: number; emo: Emotion; name?: string };
type Props = {
  accountId?: number; // 🙂 jode gaye chehre → party mein naam
  onClose: () => void;
  onPlay: (v: Vibe, say: string) => void; // abhi isi vibe ka gaana
  onVibe: (v: Vibe) => void; // agla gaana is vibe ka (chal raha gaana nahi kat-ta)
};

export default function PartyMode({ accountId = 0, onClose, onPlay, onVibe }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [faces, setFaces] = useState<Face[]>([]);
  const [group, setGroup] = useState<GroupMood>({ n: 0, khush: 0, shaant: 0, bhaari: 0 });
  const [energy, setEnergy] = useState(0);
  const [vibe, setVibe] = useState<Vibe | null>(null);
  const [auto, setAuto] = useState(true); // camera dekh ke vibe badle
  const [status, setStatus] = useState("📷 Camera chalu ho raha hai...");
  const autoRef = useRef(auto);
  const onPlayRef = useRef(onPlay);
  const onVibeRef = useRef(onVibe);
  useEffect(() => {
    autoRef.current = auto;
    onPlayRef.current = onPlay;
    onVibeRef.current = onVibe;
  });

  useEffect(() => {
    let cancelled = false;
    let stopCam: (() => void) | null = null;
    let detector: FaceDetector | null = null;
    let timer = 0;
    let busy = false;
    let prevGray: Uint8ClampedArray | null = null;
    let smoothE = 0;
    let started = false;
    let lastConfetti = 0;
    let ticks = 0;
    let named: { cx: number; cy: number; name: string }[] = []; // aakhri pehchaan (har ~3.5 sec)
    let naming = false;
    const people = loadPeople(accountId);
    const tracker = new VibeTracker(5); // ~3.5 sec lagataar tab vibe badle
    const small = document.createElement("canvas");
    small.width = 64;
    small.height = 48;
    const sctx = small.getContext("2d", { willReadFrequently: true });

    async function start() {
      try {
        const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm");
        detector = await FaceDetector.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
          },
          runningMode: "VIDEO",
          minDetectionConfidence: 0.5,
        });
        await loadEmotionModel();
        if (cancelled) return;
        const stop = await connectCamera(videoRef.current!);
        if (cancelled) {
          stop();
          return;
        }
        stopCam = stop;
        setStatus("");
        timer = window.setInterval(tick, TICK_MS);
      } catch (err) {
        const m = err instanceof Error ? err.message : String(err);
        setStatus(/denied|permission|NotAllowed/i.test(m)
          ? "🚫 Camera ki permission nahi mili. Neeche se vibe khud chuno 👇"
          : /NotFound|Requested device/i.test(m) ? "📷 Camera nahi mila. Neeche se vibe khud chuno 👇" : "❌ " + m);
        if (!started) {
          started = true;
          setVibe("feelgood");
          onPlayRef.current("feelgood", "Party shuru! Vibe neeche se chuno.");
        }
      }
    }

    async function tick() {
      const video = videoRef.current;
      if (busy || !detector || !video || video.readyState < 2) return;
      busy = true;
      try {
        // 1) Kitna hil rahe hain (chhoti grayscale tasveer ka fark)
        if (sctx) {
          sctx.drawImage(video, 0, 0, 64, 48);
          const g = toGray(sctx.getImageData(0, 0, 64, 48).data);
          smoothE = 0.5 * smoothE + 0.5 * motionEnergy(prevGray, g);
          prevGray = g;
          setEnergy(smoothE);
        }
        // 2) Sab chehre + har chehre ka mood
        const W = video.videoWidth || 640;
        const H = video.videoHeight || 480;
        const dets = detector.detectForVideo(video, performance.now()).detections.slice(0, MAX_FACES);
        const found: Face[] = [];
        const scores: EmotionScores[] = [];
        for (const d of dets) {
          const bb = d.boundingBox;
          if (!bb) continue;
          const s = await predictEmotion(video, { x: bb.originX, y: bb.originY, width: bb.width, height: bb.height });
          scores.push(s);
          found.push({ x: bb.originX / W, y: bb.originY / H, w: bb.width / W, h: bb.height / H, emo: topEmotion(s) });
        }
        if (cancelled) return;
        // 🙂 Naam: har 5th tick, alag se (dheema model; mood loop nahi rukta)
        ticks += 1;
        if (people.length && !naming && ticks % 5 === 1) {
          naming = true;
          describeAll(video)
            .then((ids) => {
              named = ids.flatMap((d) => {
                const m = match(d.descriptor, people);
                return m ? [{ cx: d.box.x + d.box.w / 2, cy: d.box.y + d.box.h / 2, name: m.name }] : [];
              });
            })
            .catch(() => {})
            .finally(() => {
              naming = false;
            });
        }
        for (const f of found) {
          const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
          const near = named.find((n) => Math.abs(n.cx - cx) < f.w * 0.6 && Math.abs(n.cy - cy) < f.h * 0.6);
          if (near) f.name = near.name;
        }
        setFaces(found);
        const gm = groupMood(scores);
        setGroup(gm);
        if (!found.length) setStatus("🙈 Koi chehra nahi dikh raha. Camera sab ki taraf karo");
        else setStatus("");
        // 3) Vibe (jhatke se nahi badalti)
        if (!autoRef.current) return;
        const changed = tracker.push(pickVibe(gm, smoothE));
        if (changed) {
          setVibe(changed);
          if (!started) {
            started = true;
            onPlayRef.current(changed, `Party mode on! ${gm.n} log dikh rahe hain. ${VIBES[changed].hype}`);
          } else {
            onVibeRef.current(changed); // agla gaana nayi vibe ka
          }
        }
        if (smoothE > 0.6 && gm.khush > 0 && Date.now() - lastConfetti > 8000) {
          lastConfetti = Date.now();
          confetti(); // 🎊 full naach
        }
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
  }, [accountId]);

  function choose(v: Vibe) {
    setAuto(false); // khud chuna → camera vibe nahi badlega
    setVibe(v);
    onPlay(v, VIBES[v].hype);
  }

  const meter = Math.round(energy * 100);

  return (
    <div className="home-mode party-mode" role="dialog" aria-modal="true" aria-label="Party mode">
      <div className="home-mode-inner">
        <div className="home-head">
          <div>
            <div className="home-title">🎉 Party mode</div>
            <div className="home-dim">Camera sab ka mood aur naach dekhti hai, gaane usi hisaab se. Tasveer kahin nahi jaati.</div>
          </div>
          <button className="chip" onClick={onClose} aria-label="Party mode band karo">✕ Band</button>
        </div>

        <div className="party-stage">
          <div className="party-cam">
            <video ref={videoRef} playsInline muted />
            {faces.map((f, i) => (
              <span key={i} className="party-face"
                style={{ left: `${(1 - f.x - f.w) * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%` }}>
                <b>{EMOJI[f.emo]}</b>
                {f.name && <em className="party-name">{f.name}</em>}
              </span>
            ))}
            {status && <div className="party-status">{status}</div>}
          </div>

          <div className="party-side">
            <div className="party-stat">
              <span className="kpi-v">{group.n}</span>
              <span className="kpi-l">log dikh rahe</span>
            </div>
            <div className="party-mix" aria-label={`${group.khush} khush, ${group.shaant} shaant, ${group.bhaari} bhaari`}>
              <span>😄 {group.khush}</span>
              <span>🙂 {group.shaant}</span>
              <span>😢 {group.bhaari}</span>
            </div>
            <div className="party-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={meter} aria-label="Dance meter">
              <div className="party-meter-label">💃 Dance meter <b>{meter}</b></div>
              <div className="party-meter-bar"><i style={{ width: `${meter}%` }} /></div>
            </div>
            <div className="party-vibe">
              <div>{vibe ? <>{VIBES[vibe].emoji} <b>{VIBES[vibe].label}</b> vibe</> : "Vibe dhoondh rahe hain..."}</div>
              <span className="kpi-l">{auto ? "📷 camera se apne aap" : "✋ tumne chuni"}</span>
            </div>
          </div>
        </div>

        <div className="party-vibes">
          {(Object.keys(VIBES) as Vibe[]).map((v) => (
            <button key={v} className={`chip ${vibe === v ? "active" : ""}`} aria-pressed={vibe === v} onClick={() => choose(v)}>
              {VIBES[v].emoji} {VIBES[v].label}
            </button>
          ))}
          {!auto && <button className="chip" onClick={() => setAuto(true)}>📷 Auto wapas</button>}
          {vibe && <button className="chip" onClick={() => onPlay(vibe, "")}>⏭ Is vibe ka agla</button>}
        </div>
        <p className="home-dim" style={{ marginTop: 10, fontSize: 12 }}>
          Chehre pass ho toh behtar (camera ~2 meter tak ke chehre pakadta hai). Ek baar mein {MAX_FACES} chehre tak.
        </p>
      </div>
    </div>
  );
}
