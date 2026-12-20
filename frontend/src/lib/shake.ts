// 📳 Phone hilao = agla gaana. Example: jaise purane radio ko thapki maar ke station badalte the.
// Accelerometer (DeviceMotion) se: thodi der mein 3 zor ke jhatke → ek "shake". Phir 2 sec aaram.

export type ShakeOpts = { threshold?: number; hits?: number; windowMs?: number; gapMs?: number; cooldownMs?: number };

/** Pure logic (test ho sake): har reading do (gravity hata ke m/s²), shake pura hua toh true. */
export function makeShakeDetector({ threshold = 14, hits = 3, windowMs = 900, gapMs = 90, cooldownMs = 2000 }: ShakeOpts = {}) {
  let peaks: number[] = [];
  let lastFire = -Infinity;
  return (x: number, y: number, z: number, t: number): boolean => {
    if (t - lastFire < cooldownMs) return false;
    const mag = Math.hypot(x, y, z);
    if (mag < threshold) return false;
    if (peaks.length && t - peaks[peaks.length - 1] < gapMs) return false; // ek hi jhatka, do baar mat gino
    peaks = [...peaks.filter((p) => t - p < windowMs), t];
    if (peaks.length >= hits) {
      peaks = [];
      lastFire = t;
      return true;
    }
    return false;
  };
}

export function shakeSupported(): boolean {
  return typeof window !== "undefined" && "DeviceMotionEvent" in window && matchMedia("(pointer: coarse)").matches;
}

type IOSMotion = { requestPermission?: () => Promise<"granted" | "denied"> };

/** Click ke andar hi bulao (iPhone permission maangta hai). Lautata hai band karne wala function. */
export async function startShake(onShake: () => void, opts?: ShakeOpts): Promise<() => void> {
  if (!shakeSupported()) throw new Error("Ye sirf phone par chalta hai");
  const req = (window.DeviceMotionEvent as unknown as IOSMotion).requestPermission;
  if (req && (await req()) !== "granted") throw new Error("Motion sensor ki permission nahi mili");
  const detect = makeShakeDetector(opts);
  const handler = (e: DeviceMotionEvent) => {
    const a = e.acceleration;
    let x: number, y: number, z: number;
    if (a && a.x !== null) {
      x = a.x ?? 0;
      y = a.y ?? 0;
      z = a.z ?? 0;
    } else {
      // Kuch phones sirf gravity ke saath dete hain → 9.8 ghatao (lagbhag)
      const g = e.accelerationIncludingGravity;
      if (!g) return;
      const m = Math.hypot(g.x ?? 0, g.y ?? 0, g.z ?? 0) - 9.81;
      x = Math.abs(m);
      y = 0;
      z = 0;
    }
    if (detect(x, y, z, e.timeStamp || performance.now())) onShake();
  };
  window.addEventListener("devicemotion", handler);
  return () => window.removeEventListener("devicemotion", handler);
}
