import * as ort from "onnxruntime-web";

// FER+ (Microsoft Research) — 8 emotions.
// 🔁 Apna model lagana ho toh sirf ye file badlo.
export const EMOTIONS = [
  "neutral", "happy", "surprise", "sad",
  "angry", "disgust", "fear", "contempt",
] as const;
export type Emotion = (typeof EMOTIONS)[number];
export type EmotionScores = Record<Emotion, number>;
export type Box = { x: number; y: number; width: number; height: number };

const MODEL_URL = "/models/emotion-ferplus-8.onnx";
const SIZE = 64; // FER+ ko 64x64 grayscale photo chahiye

// ONNX Runtime ki engine files CDN se (same version)
ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort.env.versions.web}/dist/`;
ort.env.wasm.numThreads = 1;

let session: ort.InferenceSession | null = null;
const canvas = document.createElement("canvas");
canvas.width = SIZE;
canvas.height = SIZE;
const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

export async function loadEmotionModel() {
  if (!session) session = await ort.InferenceSession.create(MODEL_URL);
  return session;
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