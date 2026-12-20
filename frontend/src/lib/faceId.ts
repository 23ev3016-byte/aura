// 🙂 Chehra pehchaan (face ID) — sab isi phone/laptop par.
// Model: dlib ka face recognition (public domain), face-api (MIT) se browser mein. Har chehra → 128 numbers.
// Wahi numbers sirf is device ke localStorage mein (account ke hisaab se alag). Server par KABHI nahi jaate.
// Tasveer save nahi hoti. "Bhool jao" = numbers mita do.
import type * as FaceApiNS from "@vladmandic/face-api";

type FaceApi = typeof FaceApiNS;
export type Person = { name: string; me: boolean; consent: string; samples: number[][]; added: string };
export type Found = { box: { x: number; y: number; w: number; h: number }; descriptor: Float32Array };
export type Match = { name: string; me: boolean; distance: number };

const MODELS = "/models/faceapi";
// dlib model: same insaan < 0.6. Hum thoda sakht (0.5): galat naam bolna, naam na bolne se bura hai.
export const THRESHOLD = 0.5;
export const SAMPLES = 5;

let api: FaceApi | null = null;
let loading: Promise<FaceApi> | null = null;
let snap: HTMLCanvasElement | null = null;

/** face-api + 3 chhote models (~7 MB, ek baar; phir service worker cache se). Single-flight. */
export function loadFaceId(): Promise<FaceApi> {
  if (api) return Promise.resolve(api);
  loading ??= (async () => {
    const f = await import("@vladmandic/face-api");
    await (f.tf as unknown as { ready: () => Promise<void> }).ready();
    await Promise.all([
      f.nets.tinyFaceDetector.loadFromUri(MODELS),
      f.nets.faceLandmark68Net.loadFromUri(MODELS),
      f.nets.faceRecognitionNet.loadFromUri(MODELS),
    ]);
    api = f;
    return f;
  })().catch((e) => {
    loading = null; // agli baar dobara koshish
    throw e;
  });
  return loading;
}

/** Tasveer/video ke sab chehre + har chehre ke 128 numbers. Box 0..1 mein (video ke hisaab se). */
export async function describeAll(input: HTMLVideoElement | HTMLCanvasElement): Promise<Found[]> {
  const f = await loadFaceId();
  const W = input instanceof HTMLVideoElement ? input.videoWidth : input.width;
  const H = input instanceof HTMLVideoElement ? input.videoHeight : input.height;
  if (!W || !H) return [];
  // Video → pehle canvas par (kuch browsers/GPU mein TF video se seedha frame nahi padh paata)
  let src: HTMLCanvasElement = input as HTMLCanvasElement;
  if (input instanceof HTMLVideoElement) {
    snap ??= document.createElement("canvas");
    snap.width = W;
    snap.height = H;
    snap.getContext("2d", { willReadFrequently: true })!.drawImage(input, 0, 0, W, H);
    src = snap;
  }
  const res = await f
    .detectAllFaces(src, new f.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.5 }))
    .withFaceLandmarks()
    .withFaceDescriptors();
  return res.map((r) => {
    const b = r.detection.box;
    return { box: { x: b.x / W, y: b.y / H, w: b.width / W, h: b.height / H }, descriptor: r.descriptor };
  });
}

// ---------- Pure helpers (tests inhe chalate hain) ----------

export function distance(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

/** Sabse paas wala insaan (uske kisi bhi sample se), agar THRESHOLD se kam. Warna null = "pata nahi". */
export function match(desc: ArrayLike<number>, people: Person[], threshold = THRESHOLD): Match | null {
  let best: Match | null = null;
  for (const p of people) {
    for (const s of p.samples) {
      const d = distance(desc, s);
      if (d < threshold && (!best || d < best.distance)) best = { name: p.name, me: p.me, distance: d };
    }
  }
  return best;
}

/** Samples aapas mein mile-jule hon (ek hi insaan). Koi sample baaki sab se door → shayad doosra chehra aa gaya. */
export function consistent(samples: ArrayLike<number>[], limit = 0.55): boolean {
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) if (distance(samples[i], samples[j]) > limit) return false;
  }
  return true;
}

const round = (v: ArrayLike<number>) => Array.from(v, (x) => Math.round(x * 10000) / 10000);

// ---------- Storage: sirf is device par, account ke hisaab se ----------

const key = (accountId: number) => `aura_faces_${accountId}`;

export function loadPeople(accountId: number): Person[] {
  try {
    const raw = localStorage.getItem(key(accountId));
    const list = raw ? (JSON.parse(raw) as Person[]) : [];
    return Array.isArray(list) ? list.filter((p) => p && p.name && Array.isArray(p.samples)) : [];
  } catch {
    return [];
  }
}

function savePeople(accountId: number, people: Person[]) {
  localStorage.setItem(key(accountId), JSON.stringify(people));
  window.dispatchEvent(new Event("aura-faces")); // camera / party ko pata chale
}

export function addPerson(accountId: number, name: string, me: boolean, consent: string, samples: ArrayLike<number>[]): Person[] {
  const clean = name.trim().slice(0, 40);
  const others = loadPeople(accountId).filter((p) => p.name.toLowerCase() !== clean.toLowerCase() && !(me && p.me));
  const next = [...others, { name: clean, me, consent, samples: samples.map(round), added: new Date().toISOString() }];
  savePeople(accountId, next);
  return next;
}

export function removePerson(accountId: number, name: string): Person[] {
  const next = loadPeople(accountId).filter((p) => p.name !== name);
  savePeople(accountId, next);
  return next;
}

export function forgetAll(accountId: number) {
  localStorage.removeItem(key(accountId));
  window.dispatchEvent(new Event("aura-faces"));
}
