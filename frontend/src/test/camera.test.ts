// 🧪 Ek hi camera stream: sab ek stream baantein, OCR ke liye peeche wala, sab chhod dein toh band
import { beforeEach, describe, expect, it, vi } from "vitest";

type FakeTrack = { stop: () => void; stopped: boolean };
const opened: { facing: string; width: number; tracks: FakeTrack[] }[] = [];

function fakeStream(facing: string, width: number) {
  const t: FakeTrack = { stopped: false, stop() { this.stopped = true; } };
  const s = {
    active: true,
    getTracks: () => [t],
    getVideoTracks: () => [t],
  };
  opened.push({ facing, width, tracks: [t] });
  return s as unknown as MediaStream;
}

beforeEach(() => {
  opened.length = 0;
  vi.resetModules();
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi.fn(async (c: { video: { facingMode: { ideal: string }; width: { ideal: number } } }) =>
        fakeStream(c.video.facingMode.ideal, c.video.width.ideal)),
    },
  });
});

describe("shared camera", () => {
  it("ek hi video par do connection (React dev mein effect do baar): pehle wale ki safai doosre ka stream nahi hatati", async () => {
    const cam = await import("../lib/camera");
    const video = { srcObject: null as MediaStream | null, dataset: {} as Record<string, string>, muted: false, playsInline: false,
      play: vi.fn(async () => {}) } as unknown as HTMLVideoElement;
    const first = cam.connectCamera(video);
    const second = cam.connectCamera(video);
    const stopSecond = await second;
    (await first)(); // pehla (cancelled) effect der se band hua
    expect(video.srcObject).not.toBeNull(); // doosre ka stream bacha
    stopSecond();
    expect(video.srcObject).toBeNull();
  });

  it("do components = ek hi stream", async () => {
    const cam = await import("../lib/camera");
    const a = await cam.acquireCamera();
    const b = await cam.acquireCamera();
    expect(a.stream).toBe(b.stream);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({ facing: "user", width: 640 });
  });

  it("OCR peeche wala camera (zyada detail) le, chhode toh wapas saamne wala", async () => {
    const cam = await import("../lib/camera");
    const seen: (MediaStream | null)[] = [];
    cam.onCameraChange((s) => seen.push(s));
    const mood = await cam.acquireCamera("user");
    const ocr = await cam.acquireCamera("environment");
    expect(opened.map((o) => o.facing)).toEqual(["user", "environment"]);
    expect(opened[1].width).toBe(1920);
    expect(opened[0].tracks[0].stopped).toBe(true); // purana band
    cam.releaseCamera(ocr.id);
    await vi.waitFor(() => expect(opened).toHaveLength(3));
    expect(opened[2].facing).toBe("user");
    expect(seen).toHaveLength(3); // har badlaav par listeners ko naya stream
    cam.releaseCamera(mood.id);
    await vi.waitFor(() => expect(opened[2].tracks[0].stopped).toBe(true));
  });

  it("sab chhod dein toh camera band (light off)", async () => {
    const cam = await import("../lib/camera");
    const a = await cam.acquireCamera();
    const b = await cam.acquireCamera();
    cam.releaseCamera(a.id);
    await Promise.resolve();
    expect(opened[0].tracks[0].stopped).toBe(false); // b abhi bhi dekh raha
    cam.releaseCamera(b.id);
    await vi.waitFor(() => expect(opened[0].tracks[0].stopped).toBe(true));
  });

  it("permission nahi mili → error, aur agli baar phir try", async () => {
    const cam = await import("../lib/camera");
    const gum = navigator.mediaDevices.getUserMedia as unknown as ReturnType<typeof vi.fn>;
    gum.mockRejectedValueOnce(new Error("NotAllowedError: Permission denied"));
    await expect(cam.acquireCamera()).rejects.toThrow(/Permission/);
    const ok = await cam.acquireCamera();
    expect(ok.stream).toBeTruthy();
  });
});
