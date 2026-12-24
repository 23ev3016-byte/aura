import type { Emotion } from "./emotionModel";
import { API, apiFetch } from "./api";
import { playStream } from "./streamVoice";
import type { SpeechStyle } from "./streamVoice";
import { isMuted, mutedByUser, onMuteChange } from "./mute";

// Har mood ke liye DJ ki lines (English)
const LINES: Record<Emotion, string[]> = {
  happy: ["Love that smile! Let's keep it going.", "You're glowing today. Time to dance."],
  neutral: ["Nice and easy. Here's a chill one.", "Calm vibes. Something smooth for you."],
  sad: ["Rough day? I'm right here.", "This one's for you. You're not alone."],
  surprise: ["Whoa, something happened! Let's turn it up.", "Big moment? Here's some energy."],
  angry: ["Deep breath. Let's slow things down."],
  fear: ["You're okay. Here's something soothing."],
  disgust: ["Mood's off? Let's fix that."],
  contempt: ["Bored? Let's try something new."],
};

// Indian English aawaaz dhoondo (Hinglish ke liye best), warna Hindi, warna koi bhi English
let voice: SpeechSynthesisVoice | null = null;
function pickVoice() {
  const vs = speechSynthesis.getVoices();
  voice =
    vs.find((v) => v.lang === "en-IN") ??
    vs.find((v) => v.lang === "hi-IN") ??
    vs.find((v) => v.lang.startsWith("en")) ??
    null;
}
if ("speechSynthesis" in window) {
  pickVoice();
  speechSynthesis.onvoiceschanged = pickVoice;
}

// Lambe YouTube title ko chhota karo: "Tum Mile (Lofi Flip) | KSW" → "Tum Mile"
function shortTitle(title: string) {
  return title.split(/\s[|\-–]\s|[(\[|]/)[0].trim();
}

// Mood pata nahi (camera band) ya user ne khud chuna → sirf naam, mood ki baat nahi
export const upNext = (title: string) => `Up next: ${shortTitle(title)}.`;

export function djLine(mood: Emotion, title: string) {
  const arr = LINES[mood];
  const line = arr[Math.floor(Math.random() * arr.length)];
  return `${line} Up next: ${shortTitle(title)}.`;
}

// 🔊 Har jagah Live wali hi aawaz (streamVoice). Na chale toh /api/tts (Sarvam / Gemini), phir browser ki aawaz.
const TTS_URL = `${API}/api/tts`;
let current: HTMLAudioElement | null = null;
let currentUrl: string | null = null;
let streaming: AbortController | null = null;
let seq = 0; // naya speak() aaya → purana chup

// 🔉 Aura bol rahi hai? → App gaana dheema karti hai (Live jaisa ducking)
type SpeakListener = (on: boolean) => void;
const listeners = new Set<SpeakListener>();
let speakingNow = false;
function setSpeaking(on: boolean) {
  if (speakingNow === on) return;
  speakingNow = on;
  listeners.forEach((l) => l(on));
}
export function onTtsSpeaking(l: SpeakListener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

function stopCurrent() {
  streaming?.abort();
  streaming = null;
  current?.pause();
  current = null;
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = null;
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}

// 🌍 Browser wali (backup) aawaz: text ki lipi (script) se bhasha → usi bhasha ki aawaz
// (pehle hamesha en-IN thi → Tamil / Bangla text English aawaz mein atak-atak ke padha jaata)
const SCRIPTS: [RegExp, string][] = [
  [/[\u0B80-\u0BFF]/, "ta-IN"], [/[\u0C00-\u0C7F]/, "te-IN"], [/[\u0C80-\u0CFF]/, "kn-IN"], [/[\u0D00-\u0D7F]/, "ml-IN"],
  [/[\u0980-\u09FF]/, "bn-IN"], [/[\u0A00-\u0A7F]/, "pa-IN"], [/[\u0A80-\u0AFF]/, "gu-IN"], [/[\u0B00-\u0B7F]/, "or-IN"],
  [/[\u0600-\u06FF]/, "ur-IN"], [/[\u0900-\u097F]/, "hi-IN"], [/[\u3040-\u30FF]/, "ja-JP"], [/[\uAC00-\uD7AF]/, "ko-KR"],
  [/[\u4E00-\u9FFF]/, "zh-CN"], [/[\u0400-\u04FF]/, "ru-RU"], [/[\u0E00-\u0E7F]/, "th-TH"],
];
export function detectLang(text: string): string | null {
  for (const [re, lang] of SCRIPTS) if (re.test(text)) return lang;
  return null; // Roman lipi (English / Hinglish) → default aawaz
}

export function voiceFor(lang: string | null, vs: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!lang) return voice;
  const base = lang.split("-")[0];
  return vs.find((v) => v.lang === lang) ?? vs.find((v) => v.lang.split(/[-_]/)[0] === base) ?? null;
}

function browserSpeak(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const lang = detectLang(text);
    const v = voiceFor(lang, speechSynthesis.getVoices());
    if (v) {
      u.voice = v;
      u.lang = v.lang;
    } else if (lang) {
      u.lang = lang; // us bhasha ki aawaz install nahi → browser khud koshish kare
    }
    const done = () => {
      setSpeaking(false);
      resolve();
    };
    u.onend = done;
    u.onerror = done;
    setSpeaking(true);
    speechSynthesis.speak(u);
    setTimeout(done, 12000); // safety: atak gaya toh 12 sec baad aage badho
  });
}

// asked = user ne khud "Listen" dabaya: DND mein bhi suno (earphone), sirf mute rokta hai
export async function speak(text: string, asked = false, style: SpeechStyle = ""): Promise<void> {
  if (asked ? mutedByUser() : isMuted()) return; // 🔇 text screen par hai, aawaz nahi
  const my = ++seq;
  stopCurrent();
  setSpeaking(false);
  if (!text.trim()) return;
  const live = new AbortController();
  streaming = live;
  const spoke = await playStream(text, live.signal, () => my === seq && setSpeaking(true), style);
  if (my !== seq) return;
  setSpeaking(false);
  if (spoke) return;
  try {
    const ctrl = new AbortController();
    const t = window.setTimeout(() => ctrl.abort(), 8000); // 8 sec mein na aaye toh browser wali aawaz
    const r = await apiFetch(TTS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, style }),
      signal: ctrl.signal,
    });
    window.clearTimeout(t);
    if (!r.ok) throw new Error(`TTS ${r.status}`);
    const blob = await r.blob();
    if (my !== seq) return; // beech mein naya speak() aa gaya
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    current = a;
    currentUrl = url;
    await new Promise<void>((resolve) => {
      const done = () => {
        setSpeaking(false);
        resolve();
      };
      a.onplaying = () => setSpeaking(true);
      a.onended = done;
      a.onerror = done;
      a.onpause = done; // stopCurrent() ne roka
      a.play().catch(done);
      window.setTimeout(done, 60000); // safety
    });
    if (current === a) stopCurrent();
  } catch (e) {
    if (my !== seq) return;
    console.warn("[tts] browser voice fallback:", e);
    await browserSpeak(text);
  }
}

// ⏹ Jo bhi bol rahi hai, roko (Home Mode ka "Roko" button)
export function stopSpeaking() {
  seq++;
  stopCurrent();
  setSpeaking(false);
}

// 🔇 Mute dabaya → jo bol rahi hai wo turant band
onMuteChange(() => {
  if (isMuted()) stopSpeaking();
});

// 📖 Lambi kahani: TTS ek baar mein ~1200 akshar hi leta hai → vaakya ke hisaab se tukde, ek ke baad ek
export async function speakLong(text: string, asked = false, maxChars = 900, style: SpeechStyle = ""): Promise<void> {
  const parts = text.match(/[^.!?।\n]+[.!?।]*\s*/g) ?? [text];
  const chunks: string[] = [];
  let cur = "";
  for (const p of parts) {
    if (cur && (cur + p).length > maxChars) {
      chunks.push(cur.trim());
      cur = "";
    }
    cur += p;
  }
  if (cur.trim()) chunks.push(cur.trim());
  for (const c of chunks) {
    const before = seq;
    await speak(c, asked, style);
    if (seq !== before + 1) return; // beech mein Roko / naya speak() → ruk jao
  }
}
