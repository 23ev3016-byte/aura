import { FilesetResolver, GestureRecognizer } from "@mediapipe/tasks-vision";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";

// ✋ MediaPipe Gesture Recognizer (haath + 7 bane-banaye gestures). Har kaam ka apna instance
// (gestures aur air-writing ek saath chalein toh timestamps na takrayein)
const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm";
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task";

const cache: Record<string, Promise<GestureRecognizer>> = {};

export function getRecognizer(key: string, numHands = 2): Promise<GestureRecognizer> {
  if (!cache[key]) {
    cache[key] = (async () => {
      const vision = await FilesetResolver.forVisionTasks(WASM);
      return GestureRecognizer.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL, delegate: "GPU" },
        runningMode: "VIDEO",
        numHands,
      });
    })();
    cache[key].catch(() => delete cache[key]); // fail hua toh agli baar phir try
  }
  return cache[key];
}

export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  return stream;
}

type P = NormalizedLandmark;
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);

// Ungli khuli hai? (kalai se nok, beech ke jod se door ho) — haath kisi bhi taraf ho, chalega
export function fingerOut(h: P[], tip: number, pip: number) {
  return dist(h[0], h[tip]) > dist(h[0], h[pip]) * 1.1;
}

// Sirf tarjani (index) khuli → likhne wali ungli
export function onlyIndexOut(h: P[]) {
  return fingerOut(h, 8, 6) && !fingerOut(h, 12, 10) && !fingerOut(h, 16, 14) && !fingerOut(h, 20, 18);
}

// Angootha bahar: nok kalai se door aur tarjani ki jad (5) se bhi door
function thumbOut(h: P[]) {
  return dist(h[4], h[5]) > dist(h[0], h[5]) * 0.55 && dist(h[0], h[4]) > dist(h[0], h[3]) * 1.05;
}

export function callMe(h: P[]) {
  return thumbOut(h) && fingerOut(h, 20, 18) && !fingerOut(h, 8, 6) && !fingerOut(h, 12, 10) && !fingerOut(h, 16, 14);
}

export type HandGesture =
  | "palm" | "thumb_up" | "thumb_down" | "point_up" | "point_down" | "victory" | "rock" | "fist"
  | "prayer" | "heart" | "call_me" | null;

// MediaPipe ke naam → hamare naam (+ 👇, 🙏, ❤️ jo MediaPipe khud nahi pehchanta)
const CANNED: Record<string, HandGesture> = {
  Open_Palm: "palm", Thumb_Up: "thumb_up", Thumb_Down: "thumb_down", Pointing_Up: "point_up",
  Victory: "victory", ILoveYou: "rock", Closed_Fist: "fist",
};

export function classify(hands: P[][], names: string[]): HandGesture {
  if (hands.length === 2) {
    const [a, b] = hands;
    const wrists = dist(a[0], b[0]);
    // 🙏 dono hatheliyan judi: kalaiyan paas + beech ki ungliyon ki nok paas
    if (wrists < 0.16 && dist(a[12], b[12]) < 0.09) return "prayer";
    // ❤️ dil: dono tarjani ki nok mili + dono angoothe mile, tarjani upar, kalaiyan door
    if (dist(a[8], b[8]) < 0.09 && dist(a[4], b[4]) < 0.09 && a[8].y < a[4].y && wrists > 0.16) return "heart";
  }
  if (hands.length < 1) return null;
  const h = hands[0];
  // 🤙 "call me": sirf angootha + chhoti ungli khuli (🤟 mein tarjani bhi khuli hoti hai → woh party)
  if (callMe(h)) return "call_me";
  // 👇 tarjani neeche ki taraf (MediaPipe sirf ☝️ jaanta hai)
  if (onlyIndexOut(h) && h[8].y > h[5].y + 0.08) return "point_down";
  return CANNED[names[0]] ?? null;
}

export const GESTURE_EMOJI: Record<Exclude<HandGesture, null>, string> = {
  palm: "✋", thumb_up: "👍", thumb_down: "👎", point_up: "☝️", point_down: "👇", victory: "✌️",
  rock: "🤟", fist: "✊", prayer: "🙏", heart: "🫶", call_me: "🤙",
};
