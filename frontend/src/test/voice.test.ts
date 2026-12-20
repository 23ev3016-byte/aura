// 🧪 Step 6: har bhasha ki browser aawaz + WAV recorder
import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/api", () => ({ API: "", apiFetch: vi.fn() }));
vi.stubGlobal("window", {});
const { detectLang, voiceFor } = await import("../lib/djVoice");
const { encodeWav, peak } = await import("../lib/wavRecorder");

describe("detectLang", () => {
  it("lipi se bhasha", () => {
    expect(detectLang("नमस्ते, कैसे हो?")).toBe("hi-IN");
    expect(detectLang("நீங்கள் எப்படி இருக்கிறீர்கள்?")).toBe("ta-IN");
    expect(detectLang("তুমি কেমন আছো?")).toBe("bn-IN");
    expect(detectLang("ನೀವು ಹೇಗಿದ್ದೀರಿ")).toBe("kn-IN");
    expect(detectLang("آپ کیسے ہیں")).toBe("ur-IN");
  });
  it("Roman (English / Hinglish) → null (default aawaz)", () => {
    expect(detectLang("Kaise ho yaar, sab badhiya?")).toBeNull();
  });
});

describe("voiceFor", () => {
  const v = (lang: string) => ({ lang, name: lang }) as SpeechSynthesisVoice;
  it("pehle poora code, phir sirf bhasha", () => {
    expect(voiceFor("ta-IN", [v("en-IN"), v("ta-IN")])?.lang).toBe("ta-IN");
    expect(voiceFor("ta-IN", [v("en-IN"), v("ta_LK")])?.lang).toBe("ta_LK");
  });
  it("us bhasha ki aawaz nahi → null (browser khud dekhe, English mein galat na padhe)", () => {
    expect(voiceFor("ml-IN", [v("en-IN"), v("hi-IN")])).toBeNull();
  });
});

describe("encodeWav", () => {
  it("16 kHz mono 16-bit header + data", async () => {
    const pcm = new Int16Array([0, 1000, -1000, 32767]);
    const blob = encodeWav(pcm);
    const b = new DataView(await blob.arrayBuffer());
    const s = (o: number, n: number) => String.fromCharCode(...Array.from({ length: n }, (_, i) => b.getUint8(o + i)));
    expect(s(0, 4)).toBe("RIFF");
    expect(s(8, 4)).toBe("WAVE");
    expect(b.getUint16(22, true)).toBe(1);
    expect(b.getUint32(24, true)).toBe(16000);
    expect(b.getUint16(34, true)).toBe(16);
    expect(b.getUint32(40, true)).toBe(8);
    expect(b.getInt16(46, true)).toBe(1000);
    expect(peak(pcm)).toBeCloseTo(32767 / 32768);
  });
});
