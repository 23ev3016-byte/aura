// 🎵 Log-mel spectrogram — training/music_mood/features.py ka bilkul same hisaab (test fixture se milaate hain).
// 16 kHz mono → STFT (1024, hop 512, periodic Hann, no centering) → power → 64 mel (HTK, 50–8000 Hz) → 10·log10.
export const SR = 16000;
export const N_FFT = 1024;
export const HOP = 512;
export const N_MELS = 64;
const FMIN = 50;
const FMAX = 8000;
export const CLIP_FRAMES = 1 + Math.floor((SR * 10 - N_FFT) / HOP); // 311 = 10 sec

const hzToMel = (f: number) => 2595 * Math.log10(1 + f / 700);
const melToHz = (m: number) => 700 * (10 ** (m / 2595) - 1);

let fb: Float64Array[] | null = null;
function filterbank(): Float64Array[] {
  if (fb) return fb;
  const bins = N_FFT / 2 + 1;
  const lo = hzToMel(FMIN);
  const hi = hzToMel(FMAX);
  const pts = Array.from({ length: N_MELS + 2 }, (_, i) => melToHz(lo + ((hi - lo) * i) / (N_MELS + 1)));
  fb = Array.from({ length: N_MELS }, (_, m) => {
    const row = new Float64Array(bins);
    const [a, c, b] = [pts[m], pts[m + 1], pts[m + 2]];
    for (let k = 0; k < bins; k++) {
      const f = (k * SR) / N_FFT;
      row[k] = Math.max(0, Math.min((f - a) / (c - a), (b - f) / (b - c)));
    }
    return row;
  });
  return fb;
}

const WIN = Float64Array.from({ length: N_FFT }, (_, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / N_FFT));

/** In-place radix-2 FFT (re, im lambai = 2 ki power). */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/** Waveform (16 kHz) → mel dB, [N_MELS][frames] (row-major Float32Array, mel pehle). */
export function logMel(x: Float32Array | number[]): { data: Float32Array; frames: number } {
  const len = Math.max(x.length, N_FFT);
  const frames = 1 + Math.floor((len - N_FFT) / HOP);
  const bank = filterbank();
  const bins = N_FFT / 2 + 1;
  const out = new Float32Array(N_MELS * frames);
  const re = new Float64Array(N_FFT);
  const im = new Float64Array(N_FFT);
  const power = new Float64Array(bins);
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < N_FFT; i++) {
      const s = t * HOP + i;
      re[i] = (s < x.length ? x[s] : 0) * WIN[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k < bins; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    for (let m = 0; m < N_MELS; m++) {
      const row = bank[m];
      let sum = 0;
      for (let k = 0; k < bins; k++) if (row[k]) sum += power[k] * row[k];
      out[m * frames + t] = 10 * Math.log10(Math.max(sum, 1e-10));
    }
  }
  return { data: out, frames };
}

/** Har tukda apne mean/std se (mic ki tez/dheemi awaaz ka farak hata do). */
export function normalize(d: Float32Array): Float32Array {
  let mean = 0;
  for (const v of d) mean += v;
  mean /= d.length;
  let v2 = 0;
  for (const v of d) v2 += (v - mean) ** 2;
  const std = Math.max(Math.sqrt(v2 / d.length), 1e-3);
  return d.map((v) => (v - mean) / std);
}

/** valence/arousal (-1..1) → gaane ka vibe, 3 level. features.py ke to_mood / VIBE_CUTS jaisa
 *  (model calm/tense ke 4 kone alag nahi kar paata, isliye ek hi dhuri: dheema/udaas ↔ shaant ↔ tez/khush). */
export type MusicMood = "sad" | "calm" | "happy";
export const VIBE_CUTS = [-0.212, 0.131] as const;
export function toMood(valence: number, arousal: number): MusicMood {
  const s = (valence + arousal) / 2;
  return s < VIBE_CUTS[0] ? "sad" : s < VIBE_CUTS[1] ? "calm" : "happy";
}
