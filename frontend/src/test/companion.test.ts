// 🙂 Aura khud kab bole + 🔇 mute
import { describe, expect, it, vi } from "vitest";

const apiFetch = vi.fn();
vi.mock("../lib/api", () => ({ API: "", WS_API: "", apiFetch, withToken: (u: string) => u }));
vi.stubGlobal("window", {});
const { MoodWatcher, COOLDOWN_MS } = await import("../lib/companion");
const { setMuted } = await import("../lib/mute");
const { speak } = await import("../lib/djVoice");
const { LiveClient } = await import("../lib/liveClient");

type W = InstanceType<typeof MoodWatcher>;
// camera jaisa: har 200 ms ek mood; jaise hi Aura bole, wahi lautao
function look(w: W, mood: Parameters<W["feed"]>[0], from: number, ms: number) {
  for (let t = from; t <= from + ms; t += 200) {
    w.feed(mood, t);
    const g = w.next(t);
    if (g) return { ...g, at: t };
  }
  return null;
}

describe("MoodWatcher", () => {
  it("on hote hi 2 sec ek jaisa chehra → us mood se baat shuru, ek hi baar", () => {
    const w = new MoodWatcher();
    w.start(0);
    expect(look(w, "sad", 0, 5000)).toEqual({ mood: "sad", first: true, at: 2000 });
    expect(look(w, "sad", 2200, 60000)).toBeNull();
  });
  it("camera nahi → 9 sec baad bina chehre ke", () => {
    const w = new MoodWatcher();
    w.start(0);
    expect(w.next(8000)).toBeNull();
    expect(w.next(9000)).toEqual({ mood: "unknown", first: true });
  });
  it("camera off hai → turant, bina intezaar", () => {
    const w = new MoodWatcher();
    w.start(0, false);
    expect(w.next(0)).toEqual({ mood: "unknown", first: true });
  });
  it("mood badla: 5 min se pehle nahi, ek pal ki jhalak par nahi, neutral par nahi", () => {
    const w = new MoodWatcher();
    w.start(0);
    look(w, "happy", 0, 3000);
    expect(look(w, "sad", 10000, 60000)).toBeNull();
    const later = COOLDOWN_MS + 10000;
    expect(look(w, "neutral", later, 20000)).toBeNull();
    expect(look(w, "sad", later + 21000, 4000)).toBeNull();
    expect(look(w, "sad", later + 25000, 8000)).toMatchObject({ mood: "sad", first: false });
  });
  it("user ne khud baat kar li → turant dobara nahi toke", () => {
    const w = new MoodWatcher();
    w.start(0);
    w.touch(500);
    expect(look(w, "sad", 600, 30000)).toBeNull();
  });
});

describe("mute", () => {
  it("chat ki aawaz: mute mein TTS maanga hi nahi jaata", async () => {
    setMuted(true);
    await speak("hello");
    expect(apiFetch).not.toHaveBeenCalled();
    setMuted(false);
  });
  it("Live: beech vaakya mein turant chup, mute mein naye tukde nahi bajte, unmute par wapas", () => {
    const started: { stop: ReturnType<typeof vi.fn> }[] = [];
    const events: boolean[] = [];
    const c = new LiveClient((e) => e.type === "speaking" && events.push(e.on));
    const ctx = {
      currentTime: 0, destination: {},
      createBuffer: () => ({ copyToChannel() {}, duration: 0.1 }),
      createBufferSource: () => {
        const s = { connect() {}, start() {}, stop: vi.fn() };
        started.push(s);
        return s;
      },
    };
    const live = c as unknown as { playCtx: unknown; play: (b: ArrayBuffer) => void };
    live.playCtx = ctx;
    const chunk = new Int16Array(10).buffer;
    live.play(chunk);
    setMuted(true);
    expect(started[0].stop).toHaveBeenCalled();
    live.play(chunk);
    expect(started).toHaveLength(1);
    expect(events).toEqual([true, false]);
    setMuted(false);
    live.play(chunk);
    expect(started).toHaveLength(2);
  });
});
