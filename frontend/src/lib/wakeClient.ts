import { WS_API, withToken } from "./api";

type WakeMsg =
  | { type: "ready"; model: string; personal?: boolean }
  | { type: "wake"; score: number }
  | { type: "level"; score: number }
  | { type: "error"; message: string };

const WAKE_URL = `${WS_API}/ws/wake`;

// Mic → apna backend (openWakeWord). Aawaaz bahar kahin nahi jaati 🔒
export class WakeClient {
  private onWake: (score: number) => void;
  private onLevel: (score: number) => void;
  private onReady: (model: string, personal: boolean) => void;
  private onClose: (message?: string) => void;
  private error: string | undefined; // backend ne band karne se pehle wajah batayi
  private ws: WebSocket | null = null;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private stopped = false;

  constructor(
    onWake: (score: number) => void,
    onLevel: (score: number) => void,
    onReady: (model: string, personal: boolean) => void,
    onClose: (message?: string) => void,
  ) {
    this.onWake = onWake;
    this.onLevel = onLevel;
    this.onReady = onReady;
    this.onClose = onClose;
  }

  async start() {
    this.ctx = new AudioContext({ sampleRate: 16000 });
    await this.ctx.audioWorklet.addModule("/pcm-recorder-worklet.js");
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (this.stopped) {
      this.stop();
      return;
    }
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, "pcm-recorder");
    src.connect(this.node);

    this.ws = new WebSocket(withToken(WAKE_URL)); // 👤 login token
    this.ws.binaryType = "arraybuffer";
    this.ws.onmessage = (m) => {
      const d = JSON.parse(m.data) as WakeMsg;
      if (d.type === "ready") this.onReady(d.model, !!d.personal);
      else if (d.type === "wake") this.onWake(d.score);
      else if (d.type === "level") this.onLevel(d.score);
      else if (d.type === "error") this.error = d.message;
    };
    this.ws.onclose = () => {
      if (!this.stopped) this.onClose(this.error);
    };

    this.node.port.onmessage = (ev) => {
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(ev.data as ArrayBuffer);
    };
  }

  stop() {
    this.stopped = true;
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.ws?.close();
    this.ws = null;
  }
}