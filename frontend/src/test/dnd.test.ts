import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => vi.stubGlobal("window", {}));
const put = vi.hoisted(() => vi.fn(async () => ({ ok: true }) as Response));
vi.mock("../lib/api", () => ({ API: "", apiFetch: put }));
const { applyDnd, dndUntil, FOREVER, isDnd, setDnd, syncDnd, untilText } = await import("../lib/dnd");
const { isMuted, mutedByUser, onMuteChange } = await import("../lib/mute");
const { dueNow, localInput, whenText } = await import("../lib/reminders");

describe("🔕 do not disturb", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T14:00:00"));
    applyDnd(0);
    put.mockClear();
  });

  it("Aura chup, phir waqt par apne aap khatam", () => {
    const changed = vi.fn();
    const off = onMuteChange(changed);
    setDnd(60);
    expect([isDnd(), isMuted(), mutedByUser()]).toEqual([true, true, false]);
    vi.advanceTimersByTime(61 * 60000);
    expect(isDnd() || isMuted()).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);
    off();
  });

  it("net na ho toh server ki purani baat DND nahi hataati", async () => {
    put.mockRejectedValueOnce(new Error("offline"));
    setDnd(-1);
    await vi.advanceTimersByTimeAsync(60000);
    syncDnd(0);
    expect(dndUntil()).toBe(FOREVER);
    expect(put).toHaveBeenCalledTimes(2); // dobara bheja
    await vi.advanceTimersByTimeAsync(60000);
    syncDnd(0); // laptop par band kiya
    expect(isDnd()).toBe(false);
  });

  it("doosre device ka DND yahan bhi", () => {
    vi.advanceTimersByTime(10000);
    syncDnd(Date.now() / 1000 + 1800);
    expect(isDnd()).toBe(true);
    expect(untilText(dndUntil())).toMatch(/2:30/);
  });
});

describe("⏰ reminders", () => {
  it("waqt aur likhawat", () => {
    const now = new Date("2026-12-24T22:00:00");
    const at = new Date("2026-12-25T08:00:00").getTime() / 1000;
    expect(whenText(at, now)).toMatch(/^Tomorrow, 8:00/);
    expect(localInput(now)).toBe("2026-12-24T22:00");
    const r = { id: 1, text: "x", at, repeat: "none" as const };
    expect([dueNow([r], at * 1000 - 1).length, dueNow([r], at * 1000).length]).toEqual([0, 1]);
  });
});
