import { useEffect, useRef, useState } from "react";
import { GESTURE_EMOJI, classify, connectCamera, getRecognizer } from "../lib/hands";
import type { HandGesture } from "../lib/hands";

export type GestureAction =
  | "toggle" | "like" | "next" | "vol_up" | "vol_down" | "wake" | "party" | "calm" | "romantic" | "josh" | "home";

// Kaunsa ishara → kya kaam (legend Fun panel mein bhi dikhta hai)
export const GESTURE_MAP: { g: Exclude<HandGesture, null>; action: GestureAction; label: string }[] = [
  { g: "palm", action: "toggle", label: "Gaana roko / chalao" },
  { g: "thumb_up", action: "like", label: "Ye gaana pasand aaya (favourite)" },
  { g: "thumb_down", action: "next", label: "Agla gaana" },
  { g: "point_up", action: "vol_up", label: "Volume badhao (pakde raho toh aur)" },
  { g: "point_down", action: "vol_down", label: "Volume kam" },
  { g: "victory", action: "wake", label: "Aura ko jagao (bina bole)" },
  { g: "rock", action: "party", label: "Party gaane" },
  { g: "prayer", action: "calm", label: "Bhakti / shaant gaane (dono haath jodo)" },
  { g: "heart", action: "romantic", label: "Romantic gaane (dono haathon se dil)" },
  { g: "fist", action: "josh", label: "Josh / motivation gaane" },
  { g: "call_me", action: "home", label: "Home Mode kholo (angootha + chhoti ungli, 'call me')" },
];

const HOLD_MS = 600; // itni der same ishara → tabhi maano (galti se na chale)
const REPEAT_MS = 1200; // volume: pakde raho toh har 1.2 sec
const REPEATABLE: GestureAction[] = ["vol_up", "vol_down"];

// ✋ Hamesha chalne wala gesture control (chhota sa camera preview + aakhri ishara)
export default function GestureControl({ onAction }: { onAction: (a: GestureAction) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const [status, setStatus] = useState("⏳ Haath pehchanne wala model load ho raha hai...");
  const [last, setLast] = useState<string | null>(null);

  useEffect(() => {
    let stopCam: (() => void) | null = null;
    let raf = 0;
    let cancelled = false;
    let lastT = 0;
    let current: HandGesture = null;
    let since = 0;
    let firedAt = 0;
    let fired = false;

    async function start() {
      try {
        const rec = await getRecognizer("gestures", 2);
        if (cancelled || !videoRef.current) return;
        const stop = await connectCamera(videoRef.current);
        if (cancelled) {
          stop();
          return;
        }
        stopCam = stop;
        setStatus("✋ Gestures on");
        const loop = (t: number) => {
          raf = requestAnimationFrame(loop);
          const v = videoRef.current;
          if (!v || v.readyState < 2 || t - lastT < 80) return; // ~12 fps kaafi hai
          lastT = t;
          const res = rec.recognizeForVideo(v, performance.now());
          const g = classify(res.landmarks ?? [], (res.gestures ?? []).map((x) => x[0]?.categoryName ?? ""));
          const now = performance.now();
          if (g !== current) {
            current = g;
            since = now;
            fired = false;
            return;
          }
          if (!g || now - since < HOLD_MS) return;
          const m = GESTURE_MAP.find((x) => x.g === g);
          if (!m) return;
          const repeat = REPEATABLE.includes(m.action);
          if (fired && !(repeat && now - firedAt > REPEAT_MS)) return;
          fired = true;
          firedAt = now;
          setLast(`${GESTURE_EMOJI[g]} ${m.label}`);
          onActionRef.current(m.action);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) {
        setStatus("❌ Gestures: " + (e instanceof Error ? e.message : String(e)));
      }
    }
    start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stopCam?.();
    };
  }, []);

  // 3 sec baad aakhri ishara chhupao
  useEffect(() => {
    if (!last) return;
    const t = window.setTimeout(() => setLast(null), 3000);
    return () => window.clearTimeout(t);
  }, [last]);

  return (
    <div
      style={{
        position: "fixed", left: 16, bottom: 120, zIndex: 50, background: "var(--card)", border: "1px solid var(--line)",
        borderRadius: 14, padding: 8, display: "flex", gap: 10, alignItems: "center", maxWidth: 360, textAlign: "left",
      }}
    >
      <video
        ref={videoRef}
        style={{ width: 96, height: 72, objectFit: "cover", borderRadius: 10, transform: "scaleX(-1)", background: "#000" }}
      />
      <span style={{ fontSize: 13 }}>
        {status}
        {last && (
          <>
            <br />
            <b style={{ fontSize: 15 }}>{last}</b>
          </>
        )}
      </span>
    </div>
  );
}
