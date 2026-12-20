import * as ort from "onnxruntime-web";

// 8 emotions (FER+ order). Step 8: pehle Aura ka apna model (ResNet-18, int8, ~11 MB,
// training/face_emotion/ mein train hua), woh na chale toh purana FER+ (Microsoft) model.
// Dono ka contract same: [1,1,64,64] grayscale 0..255 → 8 logits.
export const EMOTIONS = [
  "neutral", "happy", "surprise", "sad",
  "angry", "disgust", "fear", "contempt",
] as const;
export type Emotion = (typeof EMOTIONS)[number];
export type EmotionScores = Record<Emotion, number>;
export type Box = { x: number; y: number; width: number; height: number };

export const MODELS = [
  { url: "/models/aura-emotion-v1.int8.onnx", label: "Aura ka apna model (v1)" },
  { url: "/models/emotion-ferplus-8.onnx", label: "FER+ (Microsoft, backup)" },
] as const;
const SIZE = 64; // FER+ ko 64x64 grayscale photo chahiye

// ONNX Runtime ki engine files CDN se (same version)
ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort.env.versions.web}/dist/`;
ort.env.wasm.numThreads = 1;

let session: ort.InferenceSession | null = null;
let loading: Promise<ort.InferenceSession> | null = null;
let activeLabel = "";
/** Abhi kaunsa model chal raha hai (UI mein dikhane ke liye). */
export const activeModel = () => activeLabel;
const canvas = document.createElement("canvas");
canvas.width = SIZE;
canvas.height = SIZE;
const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

export async function loadEmotionModel(): Promise<ort.InferenceSession> {
  if (session) return session;
  loading ??= (async () => {
    let lastErr: unknown;
    for (const m of MODELS) {
      try {
        session = await ort.InferenceSession.create(m.url);
        activeLabel = m.label;
        return session;
      } catch (e) {
        lastErr = e;
        console.warn(`Emotion model load nahi hua: ${m.url}`, e);
      }
    }
    loading = null; // agli baar phir koshish
    throw lastErr;
  })();
  return loading;
}

export async function predictEmotion(video: HTMLVideoElement, box: Box): Promise<EmotionScores> {
  const s = await loadEmotionModel();

  // 1) Chehre ko thode margin ke saath kaat ke 64x64 banao
  const pad = 0.1;
  const sx = Math.max(0, box.x - box.width * pad);
  const sy = Math.max(0, box.y - box.height * pad);
  const sw = Math.min(video.videoWidth - sx, box.width * (1 + 2 * pad));
  const sh = Math.min(video.videoHeight - sy, box.height * (1 + 2 * pad));
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, SIZE, SIZE);

  // 2) Color → grayscale
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  const gray = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) {
    gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  }

  // 3) Model chalao
  const input = new ort.Tensor("float32", gray, [1, 1, SIZE, SIZE]);
  const out = await s.run({ [s.inputNames[0]]: input });
  const logits = out[s.outputNames[0]].data as Float32Array;

  // 4) Softmax → har emotion ka % (sab milke 100%)
  const max = Math.max(...logits);
  const exps = Array.from(logits, (v) => Math.exp(v - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  const scores = {} as EmotionScores;
  EMOTIONS.forEach((e, i) => (scores[e] = exps[i] / sum));
  return scores;
}