import { beforeEach, expect, test, vi } from "vitest";

const stop = vi.fn();
const getUserMedia = vi.fn(async () => ({ getAudioTracks: () => [{ readyState: "live" }], getTracks: () => [{ stop }] }));

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  stop.mockClear();
  getUserMedia.mockClear();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
});

test("Live → Hey Aura: wahi mic chalta rahe, band-khol na ho", async () => {
  const { openMic, closeMic } = await import("../lib/mic");
  const a = await openMic();
  closeMic();
  vi.advanceTimersByTime(500);
  expect(await openMic()).toBe(a);
  vi.advanceTimersByTime(5000);
  expect(getUserMedia).toHaveBeenCalledTimes(1);
  expect(stop).not.toHaveBeenCalled();
});

test("Aura off: mic sach mein band", async () => {
  const { openMic, closeMic } = await import("../lib/mic");
  await openMic();
  closeMic();
  vi.advanceTimersByTime(2100);
  await vi.runAllTimersAsync();
  expect(stop).toHaveBeenCalledTimes(1);
});
