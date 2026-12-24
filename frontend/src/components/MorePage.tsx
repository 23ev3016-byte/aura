import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import type { IconName } from "./Icon";
import type { Page } from "../lib/pages";
import type { Account } from "./AuthGate";
import { API, apiFetch, getToken } from "../lib/api";
import { canStayQuiet, canWakeAlways, inAndroidApp, isAndroid, isLite, onApp, tellApp } from "../lib/android";
import { playStream } from "../lib/streamVoice";
import { setTalk, useTalk } from "../lib/talk";

type Theme = { id: string; name: string; dot: string };
type Props = {
  newNotes: number; camOn: boolean; themes: Theme[]; theme: string; onTheme: (id: string) => void;
  onGoto: (p: Page) => void; onOpenHome: () => void; onParty: () => void; account?: Account | null; onLogout?: () => void;
};

// ⋯ Baaki sab: jab mann kare kholo, ya Aura se bolo
export default function MorePage({ newNotes, camOn, themes, theme, onTheme, onGoto, onOpenHome, onParty, account, onLogout }: Props) {
  const items: { icon: IconName; title: string; sub: string; go: () => void; tag?: string }[] = [
    { icon: "news", title: "News", sub: "Say \"show me the news\"", go: () => onGoto("news") },
    { icon: "family", title: "Family", sub: newNotes ? `${newNotes} new voice notes` : "Contacts, calls, voice notes", go: () => onGoto("log") },
    { icon: "message", title: "Messages", sub: "WhatsApp messages, and what Aura thinks", go: () => onGoto("messages") },
    { icon: "home", title: "Home Mode", sub: "Say \"I miss home\"", go: onOpenHome },
    { icon: "clock", title: "Reminders", sub: "Say \"remind me at 8\"", go: () => onGoto("reminders") },
    { icon: "journey", title: "Mood journey", sub: "Move your mood step by step", go: () => onGoto("journey") },
    { icon: "party", title: "Party mode", sub: "Songs for the whole room. Can use the camera", go: onParty },
    { icon: "games", title: "Play with Aura", sub: "Emoji, doodle, air-writing, gestures", go: () => onGoto("fun") },
    { icon: "memory", title: "Memories", sub: "What Aura remembers, mood graph", go: () => onGoto("yaadein") },
    { icon: "camera", title: "Mood camera", sub: camOn ? "On" : "Optional. Off right now", go: () => onGoto("camera"), tag: "Beta" },
  ];
  return (
    <div className="page">
      <p className="dim">Open anything here, or just ask Aura for it.</p>
      <div className="link-grid">
        {items.map((c) => (
          <button key={c.title} className="link-row" onClick={c.go}>
            <span className="link-ico"><Icon name={c.icon} /></span>
            <span><b>{c.title}{c.tag && <em className="tag">{c.tag}</em>}</b><small>{c.sub}</small></span>
          </button>
        ))}
      </div>
      <section className="shelf">
        <div className="shelf-head"><h2>Colour</h2></div>
        <div className="pills">
          {themes.map((t) => (
            <button key={t.id} className={`pill ${theme === t.id ? "on" : ""}`} aria-pressed={theme === t.id} onClick={() => onTheme(t.id)}>
              <i className="dot" style={{ background: t.dot }} />{t.name}
            </button>
          ))}
        </div>
      </section>
      {canWakeAlways && <AlwaysListening />}
      <VoicePicker />
      <WhenSheTalks />
      {account && (
        <section className="shelf">
          <div className="shelf-head"><h2>Account</h2></div>
          <div className="pills"><span className="pill still">{account.name ?? account.email ?? "You"}</span><button className="pill" onClick={onLogout}>Log out</button></div>
          <Recovery />
        </section>
      )}
      {!inAndroidApp && <p className="dim"><a href="/get.html">{isAndroid ? "Get the Android app" : "Put Aura on your phone"}</a></p>}
      <p className="dim"><a href="/terms.html" target="_blank" rel="noreferrer">Terms</a> · <a href="/privacy.html" target="_blank" rel="noreferrer">Privacy Policy</a></p>
    </div>
  );
}

// 🌙 App band / phone lock ho tab bhi "Hey Aura"
function AlwaysListening() {
  const [on, setOn] = useState(false);
  const [read, setRead] = useState(false);
  const [silent, setSilent] = useState(true);
  const [err, setErr] = useState("");
  useEffect(() => {
    const off = onApp((e) => {
      if (e.type === "wakeState") setOn(e.value);
      if (e.type === "readAloud") setRead(e.value);
      if (e.type === "followSilent") setSilent(e.value);
      if (e.type === "error") setErr(e.value);
    });
    tellApp("sync", getToken() ?? "");
    return off;
  }, []);
  return (
    <section className="shelf">
      <div className="shelf-head"><h2>When the app is closed</h2></div>
      <div className="pills">
        <button className={`pill ${on ? "on" : ""}`} aria-pressed={on} onClick={() => { setErr(""); tellApp(on ? "wake_off" : "wake_on"); }}>Listen for "Hey Aura": {on ? "on" : "off"}</button>
        {on && !isLite && <button className={`pill ${read ? "on" : ""}`} aria-pressed={read} onClick={() => tellApp(read ? "read_off" : "read_on")}>Tell me new messages: {read ? "on" : "off"}</button>}
        {on && canStayQuiet && <button className={`pill ${silent ? "on" : ""}`} aria-pressed={silent} onClick={() => tellApp(silent ? "silent_off" : "silent_on")}>Stay quiet when my phone is on silent: {silent ? "on" : "off"}</button>}
      </div>
      {err && <p className="pl-err" role="alert">{err}</p>}
      {on && canStayQuiet && silent && <p className="dim">While your phone is on silent or vibrate, "Hey Aura" only leaves a notification. She doesn't make a sound.</p>}
      <p className="dim">{on
        ? "Works with the phone locked. Songs and screens wait in a notification: tap it to open them. After the phone restarts, open Aura once."
        : "Aura can answer when the app is closed or the phone is locked. The microphone stays on and uses some extra battery. Until you say \"Hey Aura\", nothing leaves this phone. Anyone near it can wake her, even when it is locked."}</p>
      {on && <p className="dim">If she stops hearing you, open phone Settings, Apps, Aura. Set Battery to No restrictions, and turn on Autostart if your phone has it.</p>}
    </section>
  );
}

// 🎙️ Aura ki aawaz: tap karo, sun lo, wahi rahegi (Live, chat, DJ sab mein)
const VOICES = [["Sulafat", "Warm"], ["Achernar", "Soft"], ["Aoede", "Light"], ["Kore", "Firm"], ["Puck", "Lively"]];
function VoicePicker() {
  const [voice, setVoice] = useState("");
  const [note, setNote] = useState("");
  const playing = useRef<AbortController | null>(null);
  useEffect(() => {
    apiFetch(`${API}/api/daily/settings`).then((r) => r.json()).then((s) => setVoice(s.voice ?? "")).catch(() => {});
    return () => playing.current?.abort();
  }, []);
  async function pick(v: string) {
    playing.current?.abort();
    const mine = (playing.current = new AbortController());
    setNote("");
    const r = await apiFetch(`${API}/api/daily/settings`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ voice: v }) }).catch(() => null);
    if (!r?.ok) return setNote("Couldn't save the voice. Try again.");
    setVoice(v);
    const ok = await playStream("Arre, main yahin hoon. Batao, aaj ka din kaisa tha?", mine.signal, () => {});
    if (!ok && !mine.signal.aborted) setNote("Saved. The sample is busy right now, so try it by talking to Aura.");
  }
  return (
    <section className="shelf">
      <div className="shelf-head"><h2>Aura's voice</h2></div>
      <div className="pills">
        {VOICES.map(([id, label]) => <button key={id} className={`pill ${voice === id ? "on" : ""}`} aria-pressed={voice === id} onClick={() => pick(id)}>{label}</button>)}
      </div>
      <p className="dim" role="status">{note || "Tap one to hear it. She uses it from the next time she wakes up."}</p>
    </section>
  );
}

// 🤐 Kahan apne aap bole
function WhenSheTalks() {
  const dj = useTalk("dj"), home = useTalk("home");
  return (
    <section className="shelf">
      <div className="shelf-head"><h2>When she talks by herself</h2></div>
      <div className="pills">
        <button className={`pill ${dj ? "on" : ""}`} aria-pressed={dj} onClick={() => setTalk("dj", !dj)}>Announce every song: {dj ? "on" : "off"}</button>
        <button className={`pill ${home ? "on" : ""}`} aria-pressed={home} onClick={() => setTalk("home", !home)}>Read stories aloud: {home ? "on" : "off"}</button>
      </div>
    </section>
  );
}

// 🔑 Naya phone / app / browser → wahi Aura
function Recovery() {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const make = () => {
    setErr("");
    apiFetch(`${API}/api/auth/recovery`, { method: "POST" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => setCode(j.code))
      .catch(() => setErr("Couldn't make a code. Check the internet and try again."));
  };
  if (!code) {
    return (
      <>
        <p className="dim">Your Aura is saved in this browser only. A recovery code opens it on another phone, or if this browser gets cleared.</p>
        <div className="pills"><button className="pill on" onClick={make}>Get a recovery code</button></div>
        {err && <p className="pl-err" role="alert">{err}</p>}
      </>
    );
  }
  return (
    <>
      <p className="recovery-code">{code}</p>
      <div className="pills"><button className="pill on" onClick={() => navigator.clipboard?.writeText(code).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy"}</button></div>
      <p className="dim">Write it down now, it is shown only once. Anyone with this code can open your Aura. Making a new one stops the old one.</p>
    </>
  );
}
