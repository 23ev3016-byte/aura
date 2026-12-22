// 🎤 Ek hi mic: Live ↔ "Hey Aura" badalte waqt mic band-khol na ho (Android par har baar gaane mein khat-khat aati hai).
// Chhodne ke 2 sec baad hi sach mein band hota hai; tab tak doosra le le toh wahi chalta rahe.
const LINGER_MS = 2000;
let stream: Promise<MediaStream> | null = null;
let users = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const alive = (s: MediaStream) => s.getAudioTracks().some((t) => t.readyState === "live");

export async function openMic(): Promise<MediaStream> {
  clearTimeout(timer);
  users++;
  try {
    if (stream && !alive(await stream)) stream = null; // phone ne beech mein mic le liya tha
    stream ??= navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    return await stream;
  } catch (e) {
    users--;
    stream = null;
    throw e;
  }
}

export function closeMic() {
  users = Math.max(0, users - 1);
  clearTimeout(timer);
  if (users) return;
  timer = setTimeout(() => {
    const s = stream;
    stream = null;
    s?.then((x) => x.getTracks().forEach((t) => t.stop())).catch(() => {});
  }, LINGER_MS);
}
