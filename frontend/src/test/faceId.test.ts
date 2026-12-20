// 🧪 🙂 Chehra pehchaan: sahi naam, anjaan ko naam nahi, storage sirf is device par aur account ke hisaab se
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@vladmandic/face-api", () => ({})); // asli model test mein nahi chahiye

let store: Record<string, string>;
beforeEach(() => {
  store = {};
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => (store[k] = v),
    removeItem: (k: string) => delete store[k],
  });
  vi.stubGlobal("window", { dispatchEvent: () => true });
  vi.stubGlobal("Event", class { type: string; constructor(t: string) { this.type = t; } });
});

const vec = (base: number, noise = 0) => Array.from({ length: 128 }, (_, i) => Math.sin(i * base) * 0.1 + noise);

describe("faceId", async () => {
  const m = await import("../lib/faceId");

  it("same insaan paas, alag insaan door; threshold ke bahar = null", () => {
    const manas = { name: "Manas", me: true, consent: "khud", added: "", samples: [vec(1), vec(1, 0.005)] };
    const mummy = { name: "Mummy", me: false, consent: "x", added: "", samples: [vec(2)] };
    expect(m.match(vec(1, 0.01), [manas, mummy])?.name).toBe("Manas");
    expect(m.match(vec(2, 0.01), [manas, mummy])?.name).toBe("Mummy");
    expect(m.match(vec(7), [manas, mummy])).toBeNull(); // anjaan
    expect(m.distance([0, 3], [4, 0])).toBe(5);
  });

  it("samples ek hi insaan ke hon", () => {
    expect(m.consistent([vec(1), vec(1, 0.01), vec(1, 0.02)])).toBe(true);
    expect(m.consistent([vec(1), vec(1, 0.01), vec(3)])).toBe(false);
  });

  it("storage: account ke hisaab se alag, naam dobara = badlo, 'me' ek hi", () => {
    m.addPerson(5, "Manas", true, "khud", [new Float32Array(vec(1))]);
    m.addPerson(5, "Mummy", false, "haan", [new Float32Array(vec(2))]);
    m.addPerson(5, "mummy", false, "haan", [new Float32Array(vec(3))]); // same naam → purana hata
    m.addPerson(5, "Manas2", true, "khud", [new Float32Array(vec(4))]); // naya 'me' → purana 'me' hata
    const p = m.loadPeople(5);
    expect(p.map((x) => x.name).sort()).toEqual(["Manas2", "mummy"]);
    expect(m.loadPeople(6)).toEqual([]); // doosra account kuch nahi dekhta
    expect(p[0].samples[0].length).toBe(128);
    m.removePerson(5, "mummy");
    expect(m.loadPeople(5).map((x) => x.name)).toEqual(["Manas2"]);
    m.forgetAll(5);
    expect(m.loadPeople(5)).toEqual([]);
  });

  it("toota hua data → khaali list (crash nahi)", () => {
    store["aura_faces_9"] = "{not json";
    expect(m.loadPeople(9)).toEqual([]);
  });
});
