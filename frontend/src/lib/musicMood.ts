import * as ort from "onnxruntime-web";
import { CLIP_FRAMES, N_MELS, SR, logMel, toMood, type MusicMood } from "./melFeatures";
import { recordPcm } from "./wavRecorder";

// 🎧 Aas-paas baj raha gaana sun ke uska mood batao — Aura ka apna model (training/music_mood/, DEAM CC audio).
// Sab kuch phone/laptop pe hi: awaaz kahin nahi jaati, save nahi hoti.
export const MODEL_URL = "/models/aura-music-mood.onnx";
export const LISTEN_SEC = 10;

ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort.env.versions.web}/dist/`;
ort.env.wasm.numThreads = 1;

let loading: Promise<ort.InferenceSession> | null = null;
function session() {
  loading ??= ort.InferenceSession.create(MODEL_URL).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

export type MusicMoodResult = { valence: number; arousal: number; mood: MusicMood };

// Har mood → us jaisa gaana (YouTube query, fixed = shared cache) + Aura ka mood (user mood ke liye)
export const MOOD_INFO: Record<MusicMood, { emoji: string; label: string; query: string; auraMood: string }> = {
  happy: { emoji: "😄", label: "Tez aur khush, josh wala", query: "upbeat happy hindi songs", auraMood: "happy" },
  calm: { emoji: "😌", label: "Shaant, beech ka", query: "calm soothing hindi songs", auraMood: "neutral" },
  sad: { emoji: "🥺", label: "Dheema, udaas sa", query: "soft sad hindi songs", auraMood: "sad" },
};

/** Int16 PCM → float, aur theek 10 sec (chhota ho toh zero se bharo). */
export function toClip(pcm: Int16Array): Float32Array {
  const need = SR * LISTEN_SEC;
  const out = new Float32Array(need);
  for (let i = 0; i < Math.min(need, pcm.length); i++) out[i] = pcm[i] / 32768;
  return out;
}

/** Itni dheemi awaaz ki gaana pehchaana na jaa sake? (peak 0..1) */
export function tooQuiet(pcm: Int16Array): boolean {
  let m = 0;
  for (let i = 0; i < pcm.length; i++) m = Math.max(m, Math.abs(pcm[i]));
  return m / 32768 < 0.02;
}

export async function classifyClip(clip: Float32Array): Promise<MusicMoodResult> {
  const s = await session();
  const { data, frames } = logMel(clip);
  if (frames !== CLIP_FRAMES) throw new Error(`frames ${frames} != ${CLIP_FRAMES}`);
  const out = await s.run({ mel: new ort.Tensor("float32", data, [1, N_MELS, CLIP_FRAMES]) });
  const [valence, arousal] = out.va.data as Float32Array;
  return { valence, arousal, mood: toMood(valence, arousal) };
}

/** Mic se 10 sec suno → mood. Model pehle se load hona shuru (sunne ke saath-saath). */
export async function listenForMood(onLevel?: (l: number) => void): Promise<MusicMoodResult> {
  session().catch(() => {});
  const pcm = await recordPcm(LISTEN_SEC, onLevel, true);
  if (tooQuiet(pcm)) throw new Error("Kuch sunai nahi diya 🙉 — gaana thoda tez karo ya phone paas laao");
  return classifyClip(toClip(pcm));
}
