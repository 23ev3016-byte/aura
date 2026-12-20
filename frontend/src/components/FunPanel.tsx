import { useEffect, useRef, useState } from "react";
import type { ChatResult } from "./AuraChat";
import type { Song } from "./MusicPlayer";
import { GESTURE_MAP } from "./GestureControl";
import { GESTURE_EMOJI, connectCamera, fingerOut, getRecognizer, onlyIndexOut } from "../lib/hands";
import { API, apiFetch } from "../lib/api";
import { shakeSupported } from "../lib/shake";
import { isHomeWord } from "../lib/homeWords";
import MusicListen from "./MusicListen";


type Tab = "emoji" | "colour" | "listen" | "doodle" | "photo" | "air" | "gestures" | "list";
const TABS: { id: Tab; label: string }[] = [
  { id: "emoji", label: "😀 Emoji" },
  { id: "colour", label: "🎨 Rang" },
  { id: "listen", label: "🎧 Gaana suno" },
  { id: "doodle", label: "✏️ Doodle" },
  { id: "photo", label: "📷 Photo" },
  { id: "air", label: "☝️ Hawa mein likho" },
  { id: "gestures", label: "✋ Gestures" },
  { id: "list", label: "📃 Meri list" },
];

type VisionOut = {
  kind: string;
  description?: string;
  text?: string;
  song_title?: string;
  artist?: string;
  chat_text: string;
  added?: number;
  song_query?: string; // ⚡ doodle / hawa: gaana turant
  mood?: string;
};
type Imported = { id: number; title: string; artist: string | null; play_count: number };

// quick = gaana turant (Aura ka jawab saath-saath)
export type Quick = { query: string; mood: string };

type Props = {
  onChat: (text: string, quick?: Quick) => Promise<ChatResult | null>;
  onPlaySong: (song: Song, playId: number, query: string) => void;
  gesturesOn: boolean;
  setGesturesOn: (on: boolean) => void;
  onOpenHome: () => void;
  shakeOn: boolean;
  onToggleShake: () => void; // click ke andar hi (iPhone permission)
};


const btn: React.CSSProperties = {
  padding: "8px 14px", borderRadius: 999, border: "none", fontWeight: 700, cursor: "pointer",
  background: "var(--chip)", color: "var(--text)",
};
const primary: React.CSSProperties = { ...btn, background: "linear-gradient(90deg,var(--accent),var(--accent-2))", color: "#fff" };

// ---------- Emoji: ek tap = mood ----------
// [emoji, matlab, turant wala gaana (YouTube search), mood]
const EMOJIS: [string, string, string, string][] = [
  ["😀", "khush", "happy feel good hindi songs", "happy"],
  ["🥳", "party mood", "bollywood party dance songs", "happy"],
  ["😌", "sukoon", "soothing calm hindi songs", "neutral"],
  ["🥰", "pyaar mein", "romantic love hindi songs", "happy"],
  ["😢", "udaas", "soft sad hindi songs", "sad"],
  ["💔", "dil toota", "heartbreak hindi songs arijit", "sad"],
  ["😤", "gussa", "calming peaceful hindi songs", "angry"],
  ["😰", "tension", "relaxing stress relief hindi songs", "fear"],
  ["😴", "neend aa rahi", "sleep lofi hindi songs", "neutral"],
  ["🤯", "dimag kharab / overthinking", "mind relaxing lofi hindi", "fear"],
  ["💪", "josh / gym", "gym motivation hindi songs", "happy"],
  ["📚", "padhai ka mood", "study focus lofi instrumental", "neutral"],
  ["🌧️", "baarish wala mood", "barish rain hindi songs", "neutral"],
  ["🙏", "bhakti", "peaceful bhajan songs", "neutral"],
  ["🏠", "ghar ki yaad", "maa ghar yaad hindi songs", "sad"],
  ["🚗", "long drive", "long drive hindi songs", "happy"],
];

// Rang → turant wala gaana
const COLOUR_SONG: Record<string, [string, string]> = {
  red: ["high energy hindi songs", "happy"], orange: ["upbeat feel good hindi songs", "happy"],
  yellow: ["happy sunshine bollywood songs", "happy"], green: ["fresh calm hindi songs", "neutral"],
  teal: ["chill lofi hindi songs", "neutral"], blue: ["calm soothing hindi songs", "neutral"],
  purple: ["dreamy romantic hindi songs", "neutral"], pink: ["romantic love hindi songs", "happy"],
  grey: ["lofi chill hindi songs", "neutral"], black: ["dark intense hindi songs", "sad"],
  white: ["peaceful instrumental music", "neutral"],
};
function colourSong(name: string): Quick {
  const base = name.replace(/^(dark|light) /, "");
  const [query, mood] = name.startsWith("dark blue") ? ["sad night hindi songs", "sad"] : COLOUR_SONG[base] ?? COLOUR_SONG.grey;
  return { query, mood };
}

// ---------- Rang: mood ring ----------
const SWATCHES = ["#ef4444", "#f97316", "#facc15", "#22c55e", "#14b8a6", "#3b82f6", "#1e3a8a", "#a855f7", "#ec4899", "#6b7280", "#111827", "#f5f5f4"];
function colourName(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d < 0.08) return l < 0.2 ? "black" : l > 0.85 ? "white" : "grey";
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const name = h < 15 ? "red" : h < 40 ? "orange" : h < 65 ? "yellow" : h < 160 ? "green" : h < 190 ? "teal"
    : h < 250 ? "blue" : h < 290 ? "purple" : h < 340 ? "pink" : "red";
  return (l < 0.35 ? "dark " : l > 0.7 ? "light " : "") + name;
}

// Badi photo → chhoti JPEG (Gemini ke liye kaafi, upload jaldi)
function shrink(src: string, max = 1280): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => reject(new Error("Photo khul nahi paayi"));
    img.src = src;
  });
}

async function vision(image: string, mode: "doodle" | "photo" | "airwrite"): Promise<VisionOut> {
  const r = await apiFetch(`${API}/api/fun/vision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image, mode }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.detail ?? `Error ${r.status}`);
  return j;
}

export default function FunPanel({ onChat, onPlaySong, gesturesOn, setGesturesOn, onOpenHome, shakeOn, onToggleShake }: Props) {
  const [tab, setTab] = useState<Tab>("emoji");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [colour, setColour] = useState("#3b82f6");

  async function talk(text: string, showing?: string, quick?: Quick) {
    setBusy(true);
    setReply(showing ? `⏳ ${showing}${quick ? " · 🎵 gaana shuru..." : ""}` : "⏳ Aura soch rahi hai...");
    try {
      const r = await onChat(text, quick);
      setReply(r ? `✨ ${r.reply}` : "❌ Aura se baat nahi ho paayi");
    } finally {
      setBusy(false);
    }
  }

  // Vision → (playlist ho toh list mein) warna Aura se baat
  async function see(image: string, mode: "doodle" | "photo" | "airwrite", read?: (o: VisionOut) => void) {
    setBusy(true);
    setReply("👀 Aura dekh rahi hai...");
    try {
      const o = await vision(image, mode);
      read?.(o);
      if (mode === "airwrite" && isHomeWord(o.text)) {
        setReply(`🏠 Tumne "${o.text}" likha — Home Mode khol rahi hoon 💜`);
        onOpenHome();
        return;
      }
      if (o.kind === "playlist") {
        setReply(`📃 ${o.added ?? 0} naye gaane "Meri list" mein jud gaye`);
        setTab("list");
        return;
      }
      const seen =
        o.kind === "lyrics" && o.song_title ? `🎵 Lyrics pehchane: "${o.song_title}"${o.artist ? ` — ${o.artist}` : ""}`
          : o.text ? `📝 Padha: "${o.text.slice(0, 160)}"` : o.description ? `👀 ${o.description}` : "";
      setBusy(false);
      // ⚡ Gemini ne padhte hi gaana bhi bata diya → gaana turant, Aura ka jawab saath-saath
      const quick = mode !== "photo" && o.song_query ? { query: o.song_query, mood: o.mood || "neutral" } : undefined;
      const text = quick ? `${o.chat_text} (A fitting song has already started; just respond in 1-2 short lines.)` : o.chat_text;
      await talk(text, seen, quick);
    } catch (e) {
      setReply("❌ " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={{ maxWidth: 760, margin: "16px auto 0", textAlign: "left", background: "var(--card)", border: "1px solid var(--line)", borderRadius: 16, padding: 16 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{ ...btn, padding: "6px 12px", fontSize: 13, background: tab === t.id ? "var(--accent)" : "var(--chip)", color: tab === t.id ? "#111" : "var(--text)" }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div style={{ marginTop: 14 }}>
        {tab === "emoji" && (
          <>
            <p style={{ margin: "0 0 8px", opacity: 0.7 }}>Abhi kaisa lag raha hai? Ek emoji dabao 👇</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(52px, 1fr))", gap: 8 }}>
              {EMOJIS.map(([e, m, q, md]) => (
                <button
                  key={e}
                  title={m}
                  disabled={busy}
                  onClick={() =>
                    talk(`(I tapped the emoji ${e} — "${m}" — to show how I feel right now. A fitting song has already started; just respond to my mood in 1-2 short lines.)`, `${e} ${m}`, { query: q, mood: md })
                  }
                  style={{ fontSize: 30, padding: 8, borderRadius: 12, border: "1px solid var(--line)", background: "var(--card-2)", cursor: "pointer" }}
                >
                  {e}
                </button>
              ))}
            </div>
          </>
        )}

        {tab === "listen" && <MusicListen busy={busy} onResult={(text, showing, quick) => talk(text, showing, quick)} />}

        {tab === "colour" && (
          <>
            <p style={{ margin: "0 0 8px", opacity: 0.7 }}>Jo rang abhi tumhare mood jaisa lage, wo chuno — Aura use "mood ring" ki tarah padhegi 🔮</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {SWATCHES.map((c) => (
                <button
                  key={c}
                  onClick={() => setColour(c)}
                  style={{ width: 36, height: 36, borderRadius: 999, background: c, cursor: "pointer", border: colour === c ? "3px solid #fff" : "2px solid var(--line)" }}
                />
              ))}
              <input type="color" value={colour} onChange={(e) => setColour(e.target.value)} style={{ width: 44, height: 40, border: "none", background: "none" }} />
            </div>
            <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 12 }}>
              <div style={{ width: 64, height: 64, borderRadius: 16, background: colour, boxShadow: `0 0 30px ${colour}` }} />
              <span>{colourName(colour)} <span style={{ opacity: 0.5 }}>({colour})</span></span>
              <button
                disabled={busy}
                style={primary}
                onClick={() =>
                  talk(
                    `(I picked the colour ${colourName(colour)} ${colour} to show my mood. Read it like a mood ring — tell me in one line what it says. A fitting song has already started.)`,
                    `🎨 ${colourName(colour)}`,
                    colourSong(colourName(colour)),
                  )
                }
              >
                🔮 Is rang ka gaana
              </button>
            </div>
          </>
        )}

        {tab === "doodle" && <Doodle busy={busy} onSend={(img) => see(img, "doodle")} />}
        {tab === "photo" && <Photo busy={busy} onSend={(img) => see(img, "photo")} />}
        {tab === "air" && <AirWrite busy={busy} onSend={(img) => see(img, "airwrite")} />}

        {tab === "gestures" && (
          <>
            <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 10 }}>
              <button onClick={() => setGesturesOn(!gesturesOn)} style={gesturesOn ? { ...btn, background: "#ef4444" } : primary}>
                {gesturesOn ? "⏹ Gestures band karo" : "✋ Gestures chalu karo"}
              </button>
              <span style={{ opacity: 0.7, fontSize: 13 }}>Chalu hone par neeche-left ek chhota camera dikhega. Ishara ~1 sec pakde raho.</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "48px 1fr", gap: "6px 10px", alignItems: "center" }}>
              {GESTURE_MAP.map((m) => (
                <div key={m.g} style={{ display: "contents" }}>
                  <span style={{ fontSize: 26, textAlign: "center" }}>{GESTURE_EMOJI[m.g]}</span>
                  <span>{m.label}</span>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line)" }}>
              <button onClick={onToggleShake} disabled={!shakeSupported()} style={shakeOn ? btn : primary}>
                {shakeOn ? "⏹ Shake band karo" : "📳 Phone hilao = agla gaana"}
              </button>
              <span style={{ opacity: 0.7, fontSize: 13 }}>
                {shakeSupported() ? "Phone ko 2-3 baar zor se hilao → agla gaana. Camera nahi lagta." : "Ye sirf phone par chalta hai."}
              </span>
            </div>
          </>
        )}

        {tab === "list" && <ImportedList onPlaySong={onPlaySong} />}
      </div>

      {reply && <p style={{ margin: "14px 0 0", padding: 10, background: "var(--card-2)", borderRadius: 10 }}>{reply}</p>}
    </section>
  );
}

// ---------- ✏️ Doodle ----------
const INKS = ["#f5f5f4", "#facc15", "#ef4444", "#22c55e", "#3b82f6", "#a855f7", "#ec4899", "#111827"];

function Doodle({ busy, onSend }: { busy: boolean; onSend: (img: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ink, setInk] = useState(INKS[0]);
  const [size, setSize] = useState(6);
  const undoRef = useRef<ImageData[]>([]);
  const drawing = useRef(false);

  function ctx() {
    return ref.current!.getContext("2d")!;
  }
  function clear() {
    const c = ref.current!;
    const x = ctx();
    x.fillStyle = "var(--card-2)";
    x.fillRect(0, 0, c.width, c.height);
    undoRef.current = [];
  }
  useEffect(clear, []);

  function pos(e: React.PointerEvent) {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height];
  }
  function down(e: React.PointerEvent) {
    const c = ref.current!;
    c.setPointerCapture(e.pointerId);
    undoRef.current.push(ctx().getImageData(0, 0, c.width, c.height));
    if (undoRef.current.length > 30) undoRef.current.shift();
    drawing.current = true;
    const [x, y] = pos(e);
    const g = ctx();
    g.strokeStyle = ink;
    g.lineWidth = size;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 0.1, y + 0.1);
    g.stroke();
  }
  function move(e: React.PointerEvent) {
    if (!drawing.current) return;
    const [x, y] = pos(e);
    ctx().lineTo(x, y);
    ctx().stroke();
  }
  function undo() {
    const last = undoRef.current.pop();
    if (last) ctx().putImageData(last, 0, 0);
  }

  return (
    <>
      <p style={{ margin: "0 0 8px", opacity: 0.7 }}>Kuch bhi banao — chehra, mausam, dil... Aura dekh ke mood samjhegi 🎨</p>
      <canvas
        ref={ref}
        width={720}
        height={420}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => (drawing.current = false)}
        onPointerLeave={() => (drawing.current = false)}
        style={{ width: "100%", borderRadius: 12, border: "1px solid var(--line)", touchAction: "none", cursor: "crosshair" }}
      />
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 8 }}>
        {INKS.map((c) => (
          <button key={c} onClick={() => setInk(c)} style={{ width: 28, height: 28, borderRadius: 999, background: c, cursor: "pointer", border: ink === c ? "3px solid var(--accent)" : "2px solid var(--line)" }} />
        ))}
        <input type="range" min={2} max={30} value={size} onChange={(e) => setSize(+e.target.value)} style={{ accentColor: "var(--accent)" }} />
        <button onClick={undo} style={btn}>↩️ Undo</button>
        <button onClick={clear} style={btn}>🧹 Saaf</button>
        <button disabled={busy} onClick={() => onSend(ref.current!.toDataURL("image/png"))} style={primary}>
          {busy ? "⏳..." : "✨ Aura ko dikhao"}
        </button>
      </div>
    </>
  );
}

// ---------- 📷 Photo / OCR ----------
// 📸 Live camera se padhna: phone par peeche wala camera, laptop par webcam → ek click mein photo
function CameraSnap({ onShot, onClose }: { onShot: (img: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState("📷 Camera khul raha hai...");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let stopCam: (() => void) | null = null;
    connectCamera(videoRef.current!, "environment")
      .then((stop) => {
        if (cancelled) return stop();
        stopCam = stop;
        setStatus("Page ko frame mein seedha rakho, roshni achhi ho, phir 📸 dabao");
        setReady(true);
      })
      .catch((e) => {
        const m = e instanceof Error ? e.message : String(e);
        setStatus(/denied|permission|NotAllowed/i.test(m) ? "🚫 Camera ki permission nahi mili — 📁 Photo chuno se file do" : "❌ " + m);
      });
    return () => {
      cancelled = true;
      stopCam?.();
    };
  }, []);

  function snap() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const k = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * k);
    c.height = Math.round(v.videoHeight * k);
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    onShot(c.toDataURL("image/jpeg", 0.88));
  }

  return (
    <div style={{ marginTop: 10 }}>
      <video ref={videoRef} muted playsInline style={{ width: "100%", maxHeight: 360, borderRadius: 12, background: "#000", objectFit: "contain" }} />
      <p style={{ margin: "6px 0", fontSize: 13, opacity: 0.8 }}>{status}</p>
      <div style={{ display: "flex", gap: 8 }}>
        <button disabled={!ready} onClick={snap} style={primary}>📸 Photo lo</button>
        <button onClick={onClose} style={btn}>✕ Camera band</button>
      </div>
    </div>
  );
}

function Photo({ busy, onSend }: { busy: boolean; onSend: (img: string) => void }) {
  const [img, setImg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [live, setLive] = useState(false);

  async function load(file: File | Blob | null | undefined) {
    if (!file) return;
    setErr(null);
    const url = URL.createObjectURL(file);
    try {
      setImg(await shrink(url));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Ctrl+V se screenshot paste
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith("image/"));
      if (item) load(item.getAsFile());
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  return (
    <>
      <p style={{ margin: "0 0 8px", opacity: 0.7 }}>
        Diary/shayari ka page, gaane ke lyrics, ya kisi playlist ka screenshot — <b>📸 camera ke saamne dikhao</b>, photo chuno ya <b>Ctrl+V</b> se paste karo
      </p>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {!live && !img && (
          <button onClick={() => setLive(true)} style={primary}>📸 Camera se padho</button>
        )}
        <label style={btn}>
          📁 Photo chuno
          <input type="file" accept="image/*" capture="environment" onChange={(e) => load(e.target.files?.[0])} style={{ display: "none" }} />
        </label>
        {img && (
          <>
            <button onClick={() => setImg(null)} style={btn}>✕ Hatao</button>
            <button disabled={busy} onClick={() => onSend(img)} style={primary}>{busy ? "⏳..." : "✨ Aura ko dikhao"}</button>
          </>
        )}
      </div>
      {live && !img && (
        <CameraSnap
          onShot={(shot) => {
            setImg(shot);
            setLive(false);
          }}
          onClose={() => setLive(false)}
        />
      )}
      {err && <p style={{ color: "tomato" }}>❌ {err}</p>}
      {img && <img src={img} style={{ marginTop: 10, maxWidth: "100%", maxHeight: 360, borderRadius: 12, border: "1px solid var(--line)" }} />}
    </>
  );
}

// ---------- ☝️ Hawa mein likhna ----------
type Pt = { x: number; y: number };

function AirWrite({ busy, onSend }: { busy: boolean; onSend: (img: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<Pt[][]>([]);
  const [on, setOn] = useState(false);
  const [status, setStatus] = useState("");
  const [pen, setPen] = useState(false);
  // ✋ likhne ke baad poora haath 1 sec → apne aap bhejo (button ki zaroorat nahi)
  const sendRef = useRef<() => void>(() => {});
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    if (!on) return;
    let stopCam: (() => void) | null = null;
    let raf = 0;
    let cancelled = false;
    let lastT = 0;
    let smooth: Pt | null = null;
    let down = false;
    let palmSince = 0;

    async function start() {
      try {
        setStatus("⏳ Haath pehchanne wala model load ho raha hai...");
        const rec = await getRecognizer("airwrite", 1);
        if (cancelled || !videoRef.current) return;
        const stop = await connectCamera(videoRef.current);
        if (cancelled) {
          stop();
          return;
        }
        stopCam = stop;
        setStatus("☝️ Sirf tarjani (pehli ungli) khol ke likho · ✋ poora haath 1 sec = bhejo");
        const loop = (t: number) => {
          raf = requestAnimationFrame(loop);
          const v = videoRef.current;
          const c = canvasRef.current;
          if (!v || !c || v.readyState < 2 || t - lastT < 33) return;
          lastT = t;
          const res = rec.recognizeForVideo(v, performance.now());
          const h = res.landmarks?.[0];
          const writing = !!h && onlyIndexOut(h);
          const palm = !!h && [[8, 6], [12, 10], [16, 14], [20, 18]].every(([a, b]) => fingerOut(h, a, b));
          if (palm && strokesRef.current.some((s) => s.length > 2) && !busyRef.current) {
            palmSince = palmSince || t;
            if (t - palmSince > 1000) {
              palmSince = 0;
              setStatus("✋ Bhej diya! Naya likhne ke liye phir se ☝️");
              sendRef.current();
              strokesRef.current = []; // agla shabd saaf canvas par
            }
          } else palmSince = 0;
          if (writing) {
            const raw = { x: 1 - h[8].x, y: h[8].y }; // aaina jaisa (mirror)
            smooth = smooth ? { x: smooth.x * 0.55 + raw.x * 0.45, y: smooth.y * 0.55 + raw.y * 0.45 } : raw;
            if (!down) strokesRef.current.push([]);
            strokesRef.current[strokesRef.current.length - 1].push(smooth);
          } else {
            smooth = null;
          }
          if (writing !== down) setPen(writing);
          down = writing;
          draw(c, strokesRef.current, "rgba(0,0,0,0)", "var(--accent-2)", 6);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) {
        setStatus("❌ " + (e instanceof Error ? e.message : String(e)));
      }
    }
    start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stopCam?.();
    };
  }, [on]);

  function clear() {
    strokesRef.current = [];
    const c = canvasRef.current;
    if (c) c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
  }

  sendRef.current = () => send();

  function send() {
    // Sirf likhe hue hisse tak crop, kaale background par safed moti line → chhoti, saaf photo (Gemini jaldi padhe)
    const pts = strokesRef.current.flat();
    if (!pts.length) return;
    const pad = 0.04;
    const x0 = Math.max(0, Math.min(...pts.map((p) => p.x)) - pad), x1 = Math.min(1, Math.max(...pts.map((p) => p.x)) + pad);
    const y0 = Math.max(0, Math.min(...pts.map((p) => p.y)) - pad), y1 = Math.min(1, Math.max(...pts.map((p) => p.y)) + pad);
    const w = (x1 - x0) * 4, h = (y1 - y0) * 3; // camera 4:3
    const k = 384 / Math.max(w, h);
    const c = document.createElement("canvas");
    c.width = Math.max(64, Math.round(w * k));
    c.height = Math.max(64, Math.round(h * k));
    const moved = strokesRef.current.map((s) => s.map((p) => ({ x: (p.x - x0) / (x1 - x0), y: (p.y - y0) / (y1 - y0) })));
    draw(c, moved, "#000", "#fff", 10);
    onSend(c.toDataURL("image/png"));
  }

  return (
    <>
      <p style={{ margin: "0 0 8px", opacity: 0.7 }}>Camera ke saamne ungli se hawa mein likho (jaise "sad", "party", "Arijit"), Aura padh ke jawab degi ✨</p>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
        <button onClick={() => setOn(!on)} style={on ? { ...btn, background: "#ef4444" } : primary}>
          {on ? "⏹ Camera band" : "📷 Shuru karo"}
        </button>
        <button onClick={clear} style={btn}>🧹 Saaf</button>
        <button disabled={busy || !on} onClick={send} style={primary}>{busy ? "⏳..." : "✅ Bhejo"}</button>
        {on && <span style={{ fontSize: 13 }}>{pen ? "🖊️ Likh rahe ho" : "✋ Pen upar"}</span>}
      </div>
      {status && <p style={{ margin: "0 0 8px", fontSize: 13, opacity: 0.8 }}>{status}</p>}
      {on && (
        <div style={{ position: "relative", width: "100%", aspectRatio: "4 / 3", borderRadius: 12, overflow: "hidden", background: "#000" }}>
          <video ref={videoRef} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)", opacity: 0.55 }} />
          <canvas ref={canvasRef} width={640} height={480} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
        </div>
      )}
    </>
  );
}

function draw(c: HTMLCanvasElement, strokes: Pt[][], bg: string, ink: string, width: number) {
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, c.width, c.height);
  if (bg !== "rgba(0,0,0,0)") {
    g.fillStyle = bg;
    g.fillRect(0, 0, c.width, c.height);
  }
  g.strokeStyle = ink;
  g.lineWidth = width;
  g.lineCap = "round";
  g.lineJoin = "round";
  for (const s of strokes) {
    if (!s.length) continue;
    g.beginPath();
    g.moveTo(s[0].x * c.width, s[0].y * c.height);
    for (const p of s) g.lineTo(p.x * c.width, p.y * c.height);
    if (s.length === 1) g.lineTo(s[0].x * c.width + 0.1, s[0].y * c.height + 0.1);
    g.stroke();
  }
}

// ---------- 📃 Meri list (playlist screenshot se) ----------
function ImportedList({ onPlaySong }: { onPlaySong: (song: Song, playId: number, query: string) => void }) {
  const [songs, setSongs] = useState<Imported[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    try {
      const r = await apiFetch(`${API}/api/fun/playlist`);
      setSongs((await r.json()).songs ?? []);
    } catch {
      /* backend band */
    }
  }
  useEffect(() => {
    load();
  }, []);

  async function play(s: Imported) {
    setMsg(`⏳ "${s.title}" dhoondh rahi hoon...`);
    try {
      const r = await apiFetch(`${API}/api/fun/playlist/${s.id}/play`, { method: "POST" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail ?? `Error ${r.status}`);
      onPlaySong(j.song, j.play_id, j.query);
      setMsg(`▶ ${j.song.title}`);
      load();
    } catch (e) {
      setMsg("❌ " + (e instanceof Error ? e.message : String(e)));
    }
  }

  async function remove(s: Imported) {
    await apiFetch(`${API}/api/fun/playlist/${s.id}`, { method: "DELETE" });
    load();
  }
  async function clearAll() {
    if (!window.confirm(`Saare ${songs.length} gaane list se hata dein?`)) return;
    await apiFetch(`${API}/api/fun/playlist`, { method: "DELETE" });
    load();
  }
  function shuffle() {
    if (songs.length) play(songs[Math.floor(Math.random() * songs.length)]);
  }

  if (!songs.length)
    return <p style={{ margin: 0, opacity: 0.7 }}>Abhi list khaali hai. 📷 Photo tab mein kisi playlist ka screenshot daalo — saare gaane yahan aa jaayenge.</p>;

  return (
    <>
      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        <button onClick={shuffle} style={primary}>🔀 Koi bhi chalao</button>
        <button onClick={clearAll} style={{ ...btn, color: "#f87171" }}>🗑️ Saari list hatao</button>
        <span style={{ alignSelf: "center", opacity: 0.6, fontSize: 13 }}>{songs.length} gaane</span>
      </div>
      {msg && <p style={{ margin: "0 0 8px", fontSize: 13 }}>{msg}</p>}
      <div style={{ maxHeight: 320, overflowY: "auto" }}>
        {songs.map((s) => (
          <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", borderTop: "1px solid var(--line)" }}>
            <button onClick={() => play(s)} style={{ ...btn, padding: "4px 10px" }}>▶</button>
            <span style={{ flex: 1 }}>
              {s.title}
              {s.artist && <span style={{ opacity: 0.6 }}> · {s.artist}</span>}
              {s.play_count > 0 && <span style={{ opacity: 0.5, fontSize: 12 }}> · {s.play_count}x</span>}
            </span>
            <button onClick={() => remove(s)} style={{ ...btn, background: "transparent", color: "#f87171", padding: "4px 8px" }}>🗑️</button>
          </div>
        ))}
      </div>
    </>
  );
}
