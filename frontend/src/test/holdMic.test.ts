import { beforeEach, expect, test, vi } from "vitest";

const sent: string[] = [];
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  sent.length = 0;
  vi.stubGlobal("window", { location: { set href(u: string) { sent.push(u); } } });
});
const inApp = (yes: boolean) => vi.stubGlobal("navigator", { userAgent: yes ? "Android AuraAndroid/1.4.1" : "Chrome" });

test("record se pehle service mic chhode, baad mein purani haalat wapas", async () => {
  inApp(true);
  const { holdMic } = await import("../lib/android");
  const p = holdMic();
  await vi.advanceTimersByTimeAsync(400);
  const release = await p;
  expect(sent).toEqual(["aura://live_talk"]);
  release();
  release(); // do baar bulana nuksaan na kare
  await vi.advanceTimersByTimeAsync(2000);
  expect(sent).toEqual(["aura://live_talk", "aura://live_off"]);
});

test("lagataar recording: mic beech mein service ko wapas na jaye", async () => {
  inApp(true);
  const { holdMic, tellMode } = await import("../lib/android");
  for (let i = 0; i < 3; i++) {
    const p = holdMic();
    await vi.advanceTimersByTimeAsync(400);
    (await p)();
    await vi.advanceTimersByTimeAsync(800);
  }
  tellMode("live_on"); // beech mein page ki haalat badli → aakhir mein nayi wali jaye
  await vi.advanceTimersByTimeAsync(2000);
  expect(sent).toEqual(["aura://live_talk", "aura://live_on"]);
});

test("browser mein kuch nahi badalta", async () => {
  inApp(false);
  const { holdMic } = await import("../lib/android");
  (await holdMic())();
  await vi.advanceTimersByTimeAsync(3000);
  expect(sent).toEqual([]);
});
