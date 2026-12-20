// 📷 Poore app ka EK camera stream (mood camera, gestures, hawa mein likhna, OCR sab isi se).
// Kyun: phone par ek saath 3 alag camera streams aksar fail hote hain, battery bhi khaate hain,
// aur ek hi camera light jalti hai. Example: ghar mein ek TV, sab usi ko dekhte hain — har kamre ka alag nahi.
//
// Koi "environment" (peeche wala, OCR ke liye, zyada detail) maange toh woh milta hai jab tak woh pakde hai;
// phir wapas saamne wala halka stream (mood / gestures ke liye 640x480 kaafi, phone ki battery bache).

export type Facing = "user" | "environment";
type Listener = (s: MediaStream | null) => void;

const holders = new Map<number, Facing>();
const listeners = new Set<Listener>();
let nextId = 1;
let stream: MediaStream | null = null;
let openedFor: Facing | null = null; // stream kis maang ke liye khola tha
let chain: Promise<unknown> = Promise.resolve();

// Kisko kaunsa camera chahiye: koi bhi peeche wala maange toh peeche wala
export function wantedFacing(list: Iterable<Facing>): Facing | null {
  let any = false;
  for (const f of list) {
    if (f === "environment") return "environment";
    any = true;
  }
  return any ? "user" : null;
}

const SIZE: Record<Facing, { width: { ideal: number }; height: { ideal: number } }> = {
  user: { width: { ideal: 640 }, height: { ideal: 480 } },
  environment: { width: { ideal: 1920 }, height: { ideal: 1080 } }, // OCR: chhota text bhi padh sake
};

function notify() {
  listeners.forEach((l) => l(stream));
}

function stopStream() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  openedFor = null;
}

async function sync(): Promise<void> {
  const wanted = wantedFacing(holders.values());
  if (openedFor === wanted && (wanted === null || stream?.active)) return;
  stopStream();
  if (wanted === null) {
    notify();
    return;
  }
  const s = await navigator.mediaDevices.getUserMedia({
    video: { ...SIZE[wanted], facingMode: { ideal: wanted } },
  });
  // Beech mein sab chhod gaye → band karo
  if (wantedFacing(holders.values()) === null) {
    s.getTracks().forEach((t) => t.stop());
    notify();
    return;
  }
  stream = s;
  openedFor = wanted;
  notify();
}

function queue(): Promise<void> {
  const p = chain.then(sync, sync);
  chain = p.catch(() => {});
  return p;
}

/** Camera pakdo. Lautata hai id (release ke liye) + abhi ka stream. Fail (permission nahi / camera nahi) → throw. */
export async function acquireCamera(facing: Facing = "user"): Promise<{ id: number; stream: MediaStream }> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera isn't available in this browser (needs HTTPS)");
  const id = nextId++;
  holders.set(id, facing);
  try {
    await queue();
  } catch (e) {
    holders.delete(id);
    queue().catch(() => {});
    throw e;
  }
  if (!stream) throw new Error("Couldn't open the camera");
  return { id, stream };
}

export function releaseCamera(id: number) {
  if (holders.delete(id)) queue().catch(() => {});
}

/** Stream badla (front ↔ peeche, ya band) → video ko naya stream do. Lautata hai unsubscribe. */
export function onCameraChange(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export async function attach(video: HTMLVideoElement, s: MediaStream | null) {
  if (video.srcObject === s) return;
  video.srcObject = s;
  video.muted = true;
  video.playsInline = true;
  if (s) await video.play().catch(() => {});
}

/** Ek component ke liye: camera pakdo, video jodo, stream badle toh khud jodo. Lautata hai cleanup. */
export async function connectCamera(video: HTMLVideoElement, facing: Facing = "user"): Promise<() => void> {
  const { id, stream: s } = await acquireCamera(facing);
  video.dataset.camOwner = String(id); // is video ka abhi ka maalik
  await attach(video, s);
  const off = onCameraChange((ns) => {
    if (video.dataset.camOwner === String(id)) attach(video, ns);
  });
  return () => {
    off();
    // Sirf apna hi stream hatao: isi video par baad mein juda koi aur connection (jaise React ka dobara effect) na toote
    if (video.dataset.camOwner === String(id)) {
      video.srcObject = null;
      delete video.dataset.camOwner;
    }
    releaseCamera(id);
  };
}
