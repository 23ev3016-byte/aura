import type { Draft } from "../lib/whatsapp";
import { useEffect, useRef, useState } from "react";
import type { NewsResult } from "./NewsPanel";
import type { JourneyPlan } from "../lib/journey";
import { LiveClient } from "../lib/liveClient";
import type { LiveEvent } from "../lib/liveClient";
import type { AppAction, ScreenReq } from "../lib/pages";
import type { GreetMood } from "../lib/companion";
import { setMuted } from "../lib/mute";
import { isDnd, setDnd } from "../lib/dnd";
import { remindersChanged } from "../lib/reminders";
import { isMusicOn } from "../lib/nowPlaying";
import { WakeClient } from "../lib/wakeClient";
import { onApp, tellApp, tellMode } from "../lib/android";
import HelplineCard from "./HelplineCard";
import type { Song } from "./MusicPlayer";
import type { Contact } from "./HomePanel";
import type { VoiceNote } from "./VoiceNotes";

// off = Live band | idle = koi nahi bol raha | user = tum bol rahe ho | speaking = Aura bol rahi hai
export type LiveState = "off" | "idle" | "user" | "speaking";
export type Mode = "off" | "sleeping" | "waking" | "awake";
// 🌅/🌙 Briefing ki request (App se): id badla → Aura turant jaag ke briefing degi
// kind "wake" = bas jagao (✌️ gesture), koi briefing nahi
// kind "mood" = 🙂 Aura chehra dekh ke khud baat shuru kare
export type BriefingReq = {
  id: number; kind: "morning" | "night" | "wake" | "mood"; lat?: number; lon?: number; mood?: GreetMood | "message"; first?: boolean;
};
// ⏻ Home ka on/off button (id badla → on/off karo)
// quiet = DND khatam hua: sunna shuru karo, par khud se baat mat chhedo
export type PowerReq = { id: number; on: boolean; quiet?: boolean };

const BACK_TO_NORMAL_MS = 2500; // baatcheet khatam → itne der baad volume normal
const USER_FALLBACK_MS = 6000; // tum bole par Aura ne jawab nahi diya → itne der baad normal
const KEEP = 4; // screen par itni hi baatein, baaki "Earlier messages" mein
const MUSIC_SLEEP_MS = 5000; // gaana baj raha ho: Aura ki baat ke itni der baad so jaaye, taaki gaana poori aawaz par aaye
const MUSIC_MAX_MS = 12000; // mic gaane ke bol ko "tum bole" samajhta hai → Aura ki aakhri baat se itni hi der tak ruko
const AUTO_SLEEP_MS = 15000; // itni der koi na bole → Aura so jaaye

type Props = {
  onPlaySong: (query: string, mood: string, song?: Song, playId?: number, queue?: Song[]) => void;
  onMusicControl: (action: string, level?: number) => void;
  onStateChange: (s: LiveState) => void;
  onCallSuggest: (c: Contact) => void;
  onVoiceNote: (n: VoiceNote) => void;
  briefing?: BriefingReq | null;
  onModeChange?: (m: Mode) => void; // 🔮 orb ke liye
  onBriefingFailed?: (b: BriefingReq) => void; // 🛟 Live na chala → App bina Live ke briefing sunaye
  onOpenHome?: () => void; // 🏠 Aura ne Home Mode khola
  onNews?: (n: NewsResult) => void; // 📰 asli headlines screen par
  onJourney?: (p: JourneyPlan) => void; // 🌈 mood safar
  onOpenParty?: () => void; // 🎉
  onOpenScreen?: (s: ScreenReq) => void; // 🗣️ "library kholo"
  onAction?: (a: AppAction) => void; // 🎛️ app ke button
  onDraft?: (d: Draft) => void; // ✍️ WhatsApp message taiyaar
  power?: PowerReq | null;
  onReady?: () => void; // on hua aur mic mil gaya → ab khud baat shuru kar sakti hai
  onStatus?: (s: string) => void;
  onCaption?: (text: string) => void; // Aura ki aakhri baat
};
type Line = { from: "you" | "aura"; text: string };

// "hey_jarvis_v0.1" → "Hey Jarvis"
function prettyName(model: string) {
  return model
    .replace(/_v[\d.]+$/, "")
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

// 🔔 Chhoti si "ding" (jaagne ka signal)
function playDing() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(880, ctx.currentTime);
    o.frequency.setValueAtTime(1320, ctx.currentTime + 0.12);
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.4);
    o.onended = () => ctx.close();
  } catch {
    /* ding na baje toh koi baat nahi */
  }
}

export default function LiveMode({ onPlaySong, onMusicControl, onStateChange, onCallSuggest, onVoiceNote, briefing, onModeChange, onBriefingFailed, onOpenHome, onNews, onJourney, onOpenParty, onOpenScreen, onAction, onDraft, power, onReady, onStatus, onCaption }: Props) {
  const onFailRef = useRef(onBriefingFailed);
  onFailRef.current = onBriefingFailed;
  const pendingBriefingRef = useRef<BriefingReq | null>(null); // briefing shuru hui par Live abhi juda nahi

  // 🛟 Briefing ke beech Live fail → fallback (ek hi baar)
  function briefingFailed() {
    const b = pendingBriefingRef.current;
    pendingBriefingRef.current = null;
    if (b) onFailRef.current?.(b);
  }
  const onModeRef = useRef(onModeChange);
  onModeRef.current = onModeChange;
  const liveRef = useRef<LiveClient | null>(null);
  const wakeRef = useRef<WakeClient | null>(null);
  const onPlayRef = useRef(onPlaySong);
  onPlayRef.current = onPlaySong;
  const onControlRef = useRef(onMusicControl);
  onControlRef.current = onMusicControl;
  const onStateRef = useRef(onStateChange);
  onStateRef.current = onStateChange;
  const onCallRef = useRef(onCallSuggest);
  onCallRef.current = onCallSuggest;
  const onNoteRef = useRef(onVoiceNote);
  onNoteRef.current = onVoiceNote;
  const onHomeRef = useRef(onOpenHome);
  onHomeRef.current = onOpenHome;
  const onNewsRef = useRef(onNews);
  onNewsRef.current = onNews;
  const onJourneyRef = useRef(onJourney);
  onJourneyRef.current = onJourney;
  const onPartyRef = useRef(onOpenParty);
  onPartyRef.current = onOpenParty;
  const onDraftRef = useRef(onDraft);
  const onScreenRef = useRef(onOpenScreen);
  const onActionRef = useRef(onAction);
  const afterRef = useRef<(() => void) | null>(null); // Aura ki line khatam hone par
  function afterSpeech(job: () => void) {
    const once = () => {
      if (afterRef.current !== once) return;
      afterRef.current = null;
      job();
    };
    afterRef.current = once;
    window.setTimeout(() => stateRef.current !== "speaking" && once(), 3000); // kuch na bole toh bhi
    window.setTimeout(once, 8000);
  }
  useEffect(() => {
    onScreenRef.current = onOpenScreen;
    onActionRef.current = onAction;
    onDraftRef.current = onDraft;
  });
  const newTurnRef = useRef({ you: true, aura: true });

  const modeRef = useRef<Mode>("off");
  const stateRef = useRef<LiveState>("off");
  const timerRef = useRef<number | undefined>(undefined); // volume normal timer
  const sleepRef = useRef<number | undefined>(undefined); // auto-sleep timer
  const wakeNameRef = useRef("wake word");
  const auraAtRef = useRef(0); // Aura ne aakhri baar kab kuch kiya
  const micBusyRef = useRef(false); // 🎯 wake training chal rahi → "Hey Aura" sunke jaagna nahi

  const [mode, setModeUI] = useState<Mode>("off");
  const [status, setStatus] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [helpline, setHelpline] = useState(false);
  const [older, setOlder] = useState(false); // purani baatein dikhao
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { const box = endRef.current?.parentElement; if (box) box.scrollTop = box.scrollHeight; }, [lines]); // nayi baat hamesha saamne
  const [text, setText] = useState("");
  const [level, setLevel] = useState(0);

  useEffect(() => onStatus?.(status), [status, onStatus]);
  const last = lines[lines.length - 1];
  const caption = last?.from === "aura" ? last.text : "";
  useEffect(() => onCaption?.(caption), [caption, onCaption]);

  function setMode(m: Mode) {
    modeRef.current = m;
    setModeUI(m);
    onModeRef.current?.(m);
    tellMode(m === "off" ? "live_off" : m === "sleeping" ? "live_on" : "live_talk");
  }

  // Volume state badlo (same state dobara nahi bhejna)
  function setLiveState(s: LiveState) {
    if (stateRef.current === s) return;
    stateRef.current = s;
    onStateRef.current(s);
  }

  // Kuch der baad volume normal (beech mein koi bola toh cancel)
  function scheduleIdle(ms: number) {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      if (modeRef.current === "awake" && stateRef.current !== "speaking") setLiveState("idle");
    }, ms);
  }

  // 💤 Koi activity hui → sone ka timer phir se shuru
  function resetSleepTimer(byUser = false) {
    window.clearTimeout(sleepRef.current);
    if (modeRef.current !== "awake") return;
    if (!byUser) auraAtRef.current = Date.now();
    const wait = isMusicOn() ? Math.max(0, Math.min(MUSIC_SLEEP_MS, auraAtRef.current + MUSIC_MAX_MS - Date.now())) : AUTO_SLEEP_MS;
    sleepRef.current = window.setTimeout(() => {
      if (stateRef.current === "speaking") resetSleepTimer(); // Aura bol rahi hai → ruko
      else if (!isMusicOn() && wait < AUTO_SLEEP_MS) resetSleepTimer(true); // gaana is beech ruk gaya → aaram se suno
      else goToSleep();
    }, wait);
  }

  // Text tukdon mein aata hai → ek hi bubble mein jodo
  function append(from: "you" | "aura", chunk: string) {
    const isNew = newTurnRef.current[from];
    newTurnRef.current[from] = false;
    setLines((prev) => {
      const last = prev[prev.length - 1];
      if (!isNew && last && last.from === from) {
        return [...prev.slice(0, -1), { from, text: last.text + chunk }];
      }
      return [...prev, { from, text: chunk.trimStart() }];
    });
  }

  // ---------- 😴 Sona: wake word sunna ----------
  const hiddenRef = useRef(false); // 🌙 app peeche hai: phone ki WakeService sun rahi
  async function startWake() {
    if (hiddenRef.current) return;
    const w = new WakeClient(
      (score) => {
        if (modeRef.current === "sleeping" && !micBusyRef.current) wakeUp(score);
      },
      (s) => setLevel(s),
      (model, personal) => {
        wakeNameRef.current = prettyName(model);
        setStatus(`😴 Say "${wakeNameRef.current}" to wake me${personal ? " · 🎯 your voice" : ""}`);
      },
      (message) => {
        if (modeRef.current !== "sleeping") return;
        // "⚡ Abhi jagao" button phir bhi chalta hai
        setStatus("❌ " + (message ?? "Lost the wake-word connection") + " · tap ⚡ Wake now");
      },
    );
    wakeRef.current = w;
    await w.start();
  }

  function stopWake() {
    wakeRef.current?.stop();
    wakeRef.current = null;
    setLevel(0);
  }

  // 🎯 Wake training: record ke dauraan wake band; naya personal model bana → wake listener dobara (naya model load ho)
  useEffect(() => {
    const busy = (e: Event) => {
      micBusyRef.current = !!(e as CustomEvent<boolean>).detail;
    };
    const reload = () => {
      tellApp("wake_reload");
      if (modeRef.current !== "sleeping") return;
      stopWake();
      startWake().catch((err) => setStatus("❌ " + (err instanceof Error ? err.message : String(err))));
    };
    window.addEventListener("aura-mic-busy", busy);
    window.addEventListener("aura-wake-reload", reload);
    return () => {
      window.removeEventListener("aura-mic-busy", busy);
      window.removeEventListener("aura-wake-reload", reload);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function goToSleep() {
    window.clearTimeout(sleepRef.current);
    window.clearTimeout(timerRef.current);
    const c = liveRef.current;
    liveRef.current = null; // pehle null, taaki "closed" event ignore ho
    c?.stop();
    setLiveState("off"); // gaana wapas tumhare volume par
    if (modeRef.current === "off") return;
    setMode("sleeping");
    setStatus("😴 Sleeping…");
    try {
      await startWake();
    } catch (err) {
      setStatus("❌ " + (err instanceof Error ? err.message : String(err)));
    }
  }

  // ---------- 🔔 Jaagna: Gemini Live connect ----------
  async function wakeUp(score?: number, query = "") {
    if (modeRef.current !== "sleeping") return;
    setMode("waking");
    stopWake();
    playDing();
    setStatus(
      query.includes("briefing=") ? "⏳ Preparing your briefing…"
        : score ? `🔔 Heard you · waking up…` : "⏳ Waking up…",
    );
    setLiveState("user"); // tum bolne wale ho → gaana dheema
    try {
      const c: LiveClient = new LiveClient((e) => {
        if (liveRef.current === c) handle(e); // purane client ke events ignore
      });
      liveRef.current = c;
      await c.start(query);
    } catch (err) {
      setStatus("❌ " + (err instanceof Error ? err.message : String(err)));
      liveRef.current = null;
      briefingFailed(); // mic / connection fail → bina Live ke briefing
      goToSleep();
    }
  }

  function handle(e: LiveEvent) {
    switch (e.type) {
      case "ready":
        pendingBriefingRef.current = null; // Live jud gaya → briefing Live mein hi hogi
        setMode("awake");
        setStatus("🟢 Listening — go ahead");
        setLiveState("user");
        scheduleIdle(USER_FALLBACK_MS);
        resetSleepTimer();
        break;
      case "user_text":
        append("you", e.text);
        if (stateRef.current !== "speaking") setLiveState("user");
        scheduleIdle(USER_FALLBACK_MS);
        resetSleepTimer(true);
        break;
      case "aura_text":
        append("aura", e.text);
        resetSleepTimer();
        break;
      case "speaking":
        if (e.on) {
          window.clearTimeout(timerRef.current);
          window.clearTimeout(sleepRef.current);
          setLiveState("speaking");
        } else {
          setLiveState("user");
          scheduleIdle(BACK_TO_NORMAL_MS);
          resetSleepTimer();
          afterRef.current?.();
        }
        break;
      case "turn_complete":
        newTurnRef.current = { you: true, aura: true };
        if (stateRef.current !== "speaking") scheduleIdle(BACK_TO_NORMAL_MS);
        resetSleepTimer();
        break;
      case "play_song":
        onPlayRef.current(e.query, e.mood, e.song, e.play_id, e.queue);
        resetSleepTimer();
        break;
      case "voice_mute":
        setMuted(e.on); // 🔇 "Aura, chup ho jao"
        resetSleepTimer();
        break;
      case "music_control":
        onControlRef.current(e.action, e.level);
        resetSleepTimer();
        break;
      case "voice_note":
        onNoteRef.current(e.note); // 🎙️ Aura ki baat khatam hote hi bajega
        resetSleepTimer();
        break;
      case "call_suggest":
        onCallRef.current(e.contact); // 📞 phone par ulti ginti ke baad call, laptop par card
        resetSleepTimer();
        break;
      case "note_text":
        // 📖 Aura jo message padh rahi hai, wahi shabd screen par bhi
        if (e.text) {
          newTurnRef.current.aura = true;
          append("aura", "📖 " + e.text);
          newTurnRef.current.aura = true;
        }
        resetSleepTimer();
        break;
      case "helpline":
        setHelpline(true);
        break;
      case "open_party":
        onPartyRef.current?.(); // 🎉
        resetSleepTimer();
        break;
      case "draft":
        onDraftRef.current?.(e.draft);
        resetSleepTimer();
        break;
      case "app_action": {
        const a: AppAction = { action: e.action, value: e.value };
        resetSleepTimer();
        // 🎤 / ⏻: pehle Aura ki line, phir mic khaali karo
        if (a.action === "turn_off") afterSpeech(() => setPower(false));
        else if (a.action === "dnd_on") afterSpeech(() => onActionRef.current?.({ ...a, until: e.until }));
        else if (a.action === "sing_to_search") afterSpeech(async () => {
          if (modeRef.current === "awake") await goToSleep();
          onActionRef.current?.(a);
        });
        else onActionRef.current?.(a);
        break;
      }
      case "reminders":
        remindersChanged(); // ⏰
        resetSleepTimer();
        break;
      case "open_screen":
        onScreenRef.current?.({ screen: e.screen, query: e.query });
        resetSleepTimer();
        break;
      case "journey":
        onJourneyRef.current?.(e.plan); // 🌈 player padaav-dar-padaav chalayega
        resetSleepTimer();
        break;
      case "news":
        onNewsRef.current?.({ label: e.label, items: e.items }); // 📰
        resetSleepTimer();
        break;
      case "open_home":
        onHomeRef.current?.(); // 🏠
        resetSleepTimer();
        break;
      case "error":
        setStatus("❌ " + e.message);
        briefingFailed();
        break;
      case "closed":
        briefingFailed(); // judne se pehle hi band
        // Connection achanak toota → wapas so jao (wake word mode)
        if (modeRef.current === "awake" || modeRef.current === "waking") goToSleep();
        break;
    }
  }

  // ---------- Main button: Aura chalu / band ----------
  async function setPower(on: boolean, quiet = false) {
    if (on === (modeRef.current !== "off")) return;
    if (on && isDnd()) setDnd(0); // user ne khud on kiya → DND khatam
    if (!on) {
      setMode("off");
      window.clearTimeout(sleepRef.current);
      window.clearTimeout(timerRef.current);
      stopWake();
      const c = liveRef.current;
      liveRef.current = null;
      c?.stop();
      setLiveState("off");
      setStatus("⚪ Aura is off");
      return;
    }
    setMuted(false);
    setMode("sleeping");
    setStatus("⏳ Starting…");
    try {
      await startWake();
      if (modeRef.current !== "off" && !quiet) onReady?.();
    } catch (err) {
      if (modeRef.current !== "sleeping") return; // is beech band kiya ya jaag gayi
      setStatus("❌ " + (err instanceof Error ? err.message : String(err)));
      setMode("off");
    }
  }

  function sendTyped(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || !liveRef.current) return;
    newTurnRef.current.you = true;
    append("you", text.trim());
    liveRef.current.sendText(text.trim());
    setText("");
    resetSleepTimer();
  }

  // ---------- 🌅/🌙 Briefing: jo bhi chal raha ho band karke seedha jaago ----------
  async function startBriefing(b: BriefingReq) {
    // 📩 "Tell me": band ho toh bhi jaago; baat chal rahi ho toh usi mein poochh lo
    const message = b.kind === "mood" && b.mood === "message";
    if (message && modeRef.current === "awake") {
      liveRef.current?.sendText("Read me my new WhatsApp messages and tell me what you think.");
      return;
    }
    if (b.kind === "mood" && ((modeRef.current !== "sleeping" && !(message && modeRef.current === "off")) || micBusyRef.current)) return; // khud se beech mein na toke
    if (isDnd()) setDnd(0); // yahan tak sirf user ke button se aate hain
    const q = new URLSearchParams(
      b.kind === "wake" ? {}
        : b.kind === "mood" ? { greet: b.mood ?? "unknown", first: b.first ? "1" : "0" }
          : { briefing: b.kind },
    );
    if (b.kind !== "wake" && b.lat != null && b.lon != null) {
      q.set("lat", String(b.lat));
      q.set("lon", String(b.lon));
    }
    window.clearTimeout(sleepRef.current);
    window.clearTimeout(timerRef.current);
    stopWake();
    const c = liveRef.current;
    liveRef.current = null;
    c?.stop();
    newTurnRef.current = { you: true, aura: true };
    pendingBriefingRef.current = b.kind === "wake" ? null : b;
    setMode("sleeping"); // wakeUp sirf "sleeping" se jaagta hai
    await wakeUp(undefined, b.kind === "wake" ? "" : "?" + q.toString());
  }

  const briefingId = briefing?.id;
  useEffect(() => {
    if (briefing) startBriefing(briefing);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [briefingId]);

  // 🌙 Android app: peeche gayi → mic chhodo (WakeService sunegi); notification dabayi → wahi kaam yahan
  const fromAppRef = useRef<(e: Parameters<Parameters<typeof onApp>[0]>[0]) => void>(() => {});
  useEffect(() => {
    fromAppRef.current = (e) => {
      if (e.type === "live") handle(e.value);
      else if (e.type === "wake" && !isDnd() && !micBusyRef.current && (modeRef.current === "off" || modeRef.current === "sleeping")) {
        setMuted(false);
        setMode("sleeping");
        wakeUp(1);
      } else if (e.type === "background") {
        hiddenRef.current = e.value;
        if (modeRef.current !== "sleeping") return;
        stopWake();
        if (!e.value) startWake().catch((err) => setStatus("❌ " + (err instanceof Error ? err.message : String(err))));
      }
    };
  });
  useEffect(() => onApp((e) => fromAppRef.current(e)), []);

  const powerId = power?.id;
  useEffect(() => {
    if (power) setPower(power.on, power.quiet);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [powerId]);

  // Page band ho toh sab saaf
  useEffect(() => {
    return () => {
      window.clearTimeout(sleepRef.current);
      window.clearTimeout(timerRef.current);
      wakeRef.current?.stop();
      liveRef.current?.stop();
    };
  }, []);

  const pill: React.CSSProperties = {
    padding: "14px 24px", borderRadius: 999, border: "none", fontWeight: 800, fontSize: 16,
    cursor: "pointer", color: "#fff",
  };

  return (
    <section style={{ maxWidth: 760, margin: "12px auto 0", textAlign: "left" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, flexWrap: "wrap" }}>
        <button
          onClick={() => setPower(mode === "off")}
          style={{ ...pill, background: mode === "off" ? "linear-gradient(90deg,var(--accent),var(--accent-2))" : "#ef4444" }}
        >
          {mode === "off" ? "🎙️ Start Aura" : "⏹ Turn off"}
        </button>
        {mode === "sleeping" && (
          <button onClick={() => wakeUp()} style={{ ...pill, background: "var(--chip)", fontSize: 14, padding: "10px 18px" }}>
            ⚡ Wake now
          </button>
        )}
        {mode === "awake" && (
          <button onClick={() => goToSleep()} style={{ ...pill, background: "var(--chip)", fontSize: 14, padding: "10px 18px" }}>
            💤 Sleep
          </button>
        )}
        <span style={{ opacity: 0.8 }}>{status}</span>
      </div>

      {/* 📊 Wake word meter (testing ke liye) */}
      {mode === "sleeping" && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12, fontSize: 12, opacity: 0.8 }}>
          <span>🗣️ "{wakeNameRef.current}" score</span>
          <div style={{ position: "relative", width: 200, height: 8, background: "var(--chip)", borderRadius: 4 }}>
            <div
              style={{
                width: `${Math.min(100, level * 100)}%`, height: "100%", borderRadius: 4,
                background: level >= 0.5 ? "#22c55e" : "var(--accent)",
              }}
            />
            <div style={{ position: "absolute", left: "50%", top: -3, width: 2, height: 14, background: "var(--accent-2)" }} />
          </div>
          <span>{Math.round(level * 100)}%</span>
        </div>
      )}

      {helpline && <HelplineCard onClose={() => setHelpline(false)} />}

      {lines.length > KEEP && (
        <button className="older" onClick={() => setOlder(!older)} aria-expanded={older}>{older ? "Hide earlier" : `Earlier messages (${lines.length - KEEP})`}</button>
      )}
      {lines.length > 0 && (
        <div style={{ maxHeight: older ? 380 : 300, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
          {(older ? lines : lines.slice(-KEEP)).map((l, i) => (
            <div
              key={i}
              style={{
                alignSelf: l.from === "you" ? "flex-end" : "flex-start",
                background: l.from === "you" ? "var(--accent)" : "var(--chip)",
                color: l.from === "you" ? "#111" : "var(--text)",
                padding: "8px 12px", borderRadius: 14, maxWidth: "80%",
              }}
            >
              {l.text}
            </div>
          ))}
          <div ref={endRef} />
        </div>
      )}

      {mode === "awake" && (
        <form onSubmit={sendTyped} style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Or type here…"
            style={{ flex: 1, padding: "10px 14px", borderRadius: 999, border: "1px solid var(--line)", background: "var(--card)", color: "var(--text)" }}
          />
          <button type="submit" style={{ padding: "10px 16px", borderRadius: 999, border: "none", background: "var(--accent)", fontWeight: 700 }}>
            Send
          </button>
        </form>
      )}
    </section>
  );
}