import { describe, expect, it } from "vitest";
import { LiveClient } from "../lib/liveClient";

// Nakli AudioContext: sirf utna jitna play() ko chahiye; start() ke times record karte hain.
class FakeCtx {
  currentTime = 0;
  starts: number[] = [];
  destination = {};
  createBuffer(_ch: number, len: number, rate: number) {
    return { duration: len / rate, copyToChannel() {} };
  }
  createBufferSource() {
    const starts = this.starts;
    return { buffer: null, connect() {}, start: (t: number) => starts.push(t), stop() {}, onended: null };
  }
}

const chunk = (sec: number) => new Int16Array(Math.round(24000 * sec)).buffer;

function setup() {
  const c = new LiveClient(() => {});
  const ctx = new FakeCtx();
  const anyC = c as unknown as { playCtx: FakeCtx; play: (b: ArrayBuffer) => void; lead: number };
  anyC.playCtx = ctx;
  return { ctx, play: (b: ArrayBuffer) => anyC.play(b), lead: () => anyC.lead };
}

describe("Live voice jitter buffer", () => {
  it("starts a fresh reply a little ahead, then plays chunks back to back", () => {
    const { ctx, play } = setup();
    play(chunk(0.1));
    play(chunk(0.1));
    expect(ctx.starts[0]).toBeCloseTo(0.15, 5);
    expect(ctx.starts[1]).toBeCloseTo(0.25, 5); // no gap between chunks
  });

  it("grows the buffer when the voice ran dry mid-reply (network jitter)", () => {
    const { ctx, play, lead } = setup();
    play(chunk(0.1)); // plays 0.15 → 0.25
    ctx.currentTime = 0.5; // next chunk came late → a gap
    play(chunk(0.1));
    expect(lead()).toBeCloseTo(0.25, 5);
    expect(ctx.starts[1]).toBeCloseTo(0.75, 5);
  });

  it("does not grow the buffer for a new reply after a long pause, and caps at 0.6 s", () => {
    const { ctx, play, lead } = setup();
    play(chunk(0.1));
    ctx.currentTime = 10; // new reply much later
    play(chunk(0.1));
    expect(lead()).toBeCloseTo(0.15, 5);
    for (let i = 0; i < 10; i++) {
      ctx.currentTime += 2.0;
      play(chunk(0.1));
      ctx.currentTime += 0.9; // ran dry shortly after
      play(chunk(0.1));
    }
    expect(lead()).toBeLessThanOrEqual(0.6);
  });
});
