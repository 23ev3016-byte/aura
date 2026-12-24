import { closeMic, openMic } from "./mic";
import { WS_API, withToken } from "./api";
import { isMuted, onMuteChange } from "./mute";

export type LiveEvent =
  | { type: "ready"; model: string }
  | { type: "user_text"; text: string }
  | { type: "aura_text"; text: string }
  | {
      type: "play_song";
      query: string;
      mood: string;
      // Backend ka chuna hua gaana (Music-Memory link)
      song?: { videoId: string; title: string; channel: string; thumbnail: string; duration?: number; kind?: string };
      play_id?: number;
      queue?: { videoId: string; title: string; channel: string; thumbnail: string; duration?: number }[]; // poori playlist
    }
  | { type: "helpline"; text: string }
  | { type: "music_control"; action: string; level?: number }
  | { type: "speaking"; on: boolean }
  | { type: "voice_note"; note: { id: number; from: string; occasion: string; ai?: boolean } }
  | { type: "call_suggest"; contact: { id: number; name: string; relation: string | null; phone: string }; auto?: boolean }
  | { type: "note_text"; from: string; text: string }
  | { type: "draft"; draft: import("./whatsapp").Draft }
  | { type: "open_home" }
  | { type: "open_party" }
  | { type: "open_screen"; screen: string; query?: string }
  | { type: "app_action"; action: string; value?: string; until?: number }
  | { type: "reminders"; text?: string }
  | { type: "journey"; plan: import("./journey").JourneyPlan }
  | { type: "news"; label: string; items: { title: string; source: string; link: string; published: string | null }[] }
  | { type: "voice_mute"; on: boolean }
  | { type: "interrupted" }
  | { type: "turn_complete" }
  | { type: "error"; message: string }
  | { type: "closed" };

const WS_URL = `${WS_API}/ws/live`;

export class LiveClient {
  private onEvent: (e: LiveEvent) => void;
  private ws: WebSocket | null = null;
  private micCtx: AudioContext | null = null;
  private playCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private nextTime = 0;
  private lead = 0.15; // sec ka buffer jab bolna shuru ho (net dheema ho toh khud badhta hai)
  private sources: AudioBufferSourceNode[] = [];
  private speaking = false;
  private stopped = false;
  private offMute: () => void;

  constructor(onEvent: (e: LiveEvent) => void) {
    this.onEvent = onEvent;
    this.offMute = onMuteChange(() => {
      if (isMuted()) this.stopPlayback(); // 🔇 beech vaakya mein bhi turant chup
    });
  }

  // query = "?briefing=morning&lat=..&lon=.." (🌅/🌙 briefing) ya khaali
  async start(query = "") {
    // 🔊 Aura ki aawaaz 24kHz, 🎤 mic 16kHz
    this.playCtx = new AudioContext({ sampleRate: 24000 });
    this.micCtx = new AudioContext({ sampleRate: 16000 });
    await this.micCtx.audioWorklet.addModule("/pcm-recorder-worklet.js");

    this.stream = await openMic();
    if (this.stopped) return this.stop();
    const src = this.micCtx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.micCtx, "pcm-recorder");
    src.connect(this.node);

    this.ws = new WebSocket(withToken(WS_URL + query)); // 👤 login token
    this.ws.binaryType = "arraybuffer";
    this.ws.onmessage = (m) => {
      if (m.data instanceof ArrayBuffer) {
        this.play(m.data); // Aura bol rahi hai
      } else {
        const e = JSON.parse(m.data) as LiveEvent;
        if (e.type === "interrupted") this.stopPlayback(); // tumne beech mein toka → turant chup
        this.onEvent(e);
      }
    };
    this.ws.onclose = () => this.onEvent({ type: "closed" });

    // Mic ke tukde → backend
    this.node.port.onmessage = (ev) => {
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(ev.data as ArrayBuffer);
    };
  }

  // Aura bol rahi hai ya nahi → App ko batao (gaana dheema karne ke liye)
  private setSpeaking(on: boolean) {
    if (this.speaking === on) return;
    this.speaking = on;
    this.onEvent({ type: "speaking", on });
  }

  // Aawaaz ke tukdon ko line se, bina gap ke bajao
  private play(buf: ArrayBuffer) {
    const ctx = this.playCtx;
    if (!ctx || isMuted()) return; // 🔇 aawaz chhodo, text aata rahega
    const pcm = new Int16Array(buf);
    const f = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) f[i] = pcm[i] / 32768;
    const ab = ctx.createBuffer(1, f.length, 24000);
    ab.copyToChannel(f, 0);
    const s = ctx.createBufferSource();
    s.buffer = ab;
    s.connect(ctx.destination);
    // 🛡️ Jitter buffer: tukde net se thode aage-peeche aate hain (tunnel / phone data). Queue khaali ho gayi toh
    // thoda aage se shuru karo; bolte-bolte khaali hui (= aawaz tooti) toh agli baar aur bada buffer (max 0.6 s).
    const now = ctx.currentTime;
    if (this.nextTime <= now) {
      if (this.nextTime > 0 && now - this.nextTime < 1.5) this.lead = Math.min(0.6, this.lead + 0.1);
      this.nextTime = now + this.lead;
    }
    const t = this.nextTime;
    s.start(t);
    this.nextTime = t + ab.duration;
    this.sources.push(s);
    this.setSpeaking(true);
    s.onended = () => {
      this.sources = this.sources.filter((x) => x !== s);
      if (this.sources.length === 0) this.setSpeaking(false);
    };
  }

  private stopPlayback() {
    this.sources.forEach((s) => {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    });
    this.sources = [];
    this.nextTime = 0;
    this.setSpeaking(false);
  }

  sendText(text: string) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: "text", text }));
  }

  stop() {
    this.stopped = true;
    this.offMute();
    this.stopPlayback();
    this.node?.disconnect();
    if (this.stream) closeMic();
    this.stream = null;
    this.micCtx?.close().catch(() => {});
    this.playCtx?.close().catch(() => {});
    this.ws?.close();
    this.ws = null;
  }
}