import { holdMic } from "./android";

// 🎙️ Mic → 16 kHz mono 16-bit WAV (wake word training ke liye; backend yahi format maangta hai)

export function encodeWav(pcm: Int16Array, rate = 16000): Blob {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + pcm.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true); // fmt chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); // byte rate
  v.setUint16(32, 2, true); // block align
  v.setUint16(34, 16, true); // bits
  str(36, "data");
  v.setUint32(40, pcm.length * 2, true);
  new Int16Array(buf, 44).set(pcm);
  return new Blob([buf], { type: "audio/wav" });
}

// Sabse zor ki aawaz (0..1) — "mic mein kuch aaya?" dikhane ke liye
export function peak(pcm: Int16Array): number {
  let m = 0;
  for (let i = 0; i < pcm.length; i++) m = Math.max(m, Math.abs(pcm[i]));
  return m / 32768;
}

/** `seconds` tak record → WAV. onLevel se live aawaz ka meter. */
export async function recordWav(seconds: number, onLevel?: (l: number) => void, stream?: MediaStream): Promise<{ wav: Blob; peak: number }> {
  const pcm = await recordPcm(seconds, onLevel, false, { stream });
  return { wav: encodeWav(pcm), peak: peak(pcm) };
}

/** `seconds` tak 16 kHz mono PCM. music=true → echo/noise filter band (ye filter gaane ko bigaad dete hain). */
export async function recordPcm(seconds: number, onLevel?: (l: number) => void, music = false,
  opt: { stream?: MediaStream; stop?: AbortSignal } = {}): Promise<Int16Array> { // stream = saanjha mic (hum band nahi karte), stop = pehle rok do
  const release = await holdMic();
  const ctx = new AudioContext({ sampleRate: 16000 });
  let stream: MediaStream | null = null;
  try {
    await ctx.audioWorklet.addModule("/pcm-recorder-worklet.js");
    stream = opt.stream ?? await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: !music, noiseSuppression: !music, autoGainControl: !music },
    });
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "pcm-recorder");
    const chunks: Int16Array[] = [];
    const need = Math.round(seconds * 16000);
    let got = 0;
    await new Promise<void>((resolve) => {
      node.port.onmessage = (ev) => {
        const c = new Int16Array(ev.data as ArrayBuffer);
        chunks.push(c);
        got += c.length;
        onLevel?.(peak(c));
        if (got >= need) resolve();
      };
      opt.stop?.addEventListener("abort", () => resolve(), { once: true });
      if (opt.stop?.aborted) resolve();
      src.connect(node);
    });
    node.disconnect();
    const pcm = new Int16Array(Math.min(need, got));
    let o = 0;
    for (const c of chunks) {
      pcm.set(c.subarray(0, Math.min(c.length, pcm.length - o)), o);
      o += c.length;
      if (o >= pcm.length) break;
    }
    return pcm;
  } finally {
    if (!opt.stream) stream?.getTracks().forEach((t) => t.stop());
    ctx.close().catch(() => {});
    release();
  }
}
