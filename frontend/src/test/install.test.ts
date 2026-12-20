// 🧪 📲 Install card: kab "Install" button, kab iPhone wali hint, kab kuch nahi
import { beforeEach, describe, expect, it, vi } from "vitest";

type Handler = (e: Event) => void;
let handlers: Record<string, Handler[]>;
let store: Record<string, string>;

function setup(ua: string, standalone = false) {
  handlers = {};
  store = {};
  vi.stubGlobal("window", {
    addEventListener: (t: string, h: Handler) => (handlers[t] ||= []).push(h),
    matchMedia: () => ({ matches: standalone }),
  });
  vi.stubGlobal("navigator", { userAgent: ua });
  vi.stubGlobal("localStorage", { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => (store[k] = v) });
}

async function load() {
  vi.resetModules();
  const m = await import("../lib/install");
  m.initInstall();
  return m;
}

const ANDROID = "Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1";

describe("install", () => {
  beforeEach(() => vi.unstubAllGlobals());

  it("Android: browser ka prompt aaya → Install button; dabaya → band", async () => {
    setup(ANDROID);
    const m = await load();
    expect(m.installState()).toBe("none");
    const prompt = vi.fn(async () => {});
    const ev = { preventDefault: vi.fn(), prompt, userChoice: Promise.resolve({ outcome: "accepted" }) };
    handlers.beforeinstallprompt[0](ev as unknown as Event);
    expect(ev.preventDefault).toHaveBeenCalled();
    expect(m.installState()).toBe("prompt");
    expect(await m.promptInstall()).toBe(true);
    expect(prompt).toHaveBeenCalled();
    expect(m.installState()).toBe("none");
  });

  it("iPhone: prompt nahi hota → 'Add to Home Screen' hint", async () => {
    setup(IPHONE);
    const m = await load();
    expect(m.installState()).toBe("ios");
  });

  it("Pehle se app ki tarah khula hai ya install ho chuka → kuch nahi", async () => {
    setup(IPHONE, true);
    expect((await load()).installState()).toBe("none");
    setup(ANDROID);
    const m = await load();
    handlers.appinstalled[0](new Event("x") as Event);
    expect(store.aura_installed).toBe("1");
    expect(m.installState()).toBe("none");
  });
});
