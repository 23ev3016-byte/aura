import type { Emotion } from "./emotionModel";

// Har mood ke liye DJ ki lines (Hinglish)
const LINES: Record<Emotion, string[]> = {
  happy: [
    "Wah, aaj toh chehra khil raha hai! Is khushi ko aur badhate hain.",
    "Smile mast hai! Chalo, thoda dance ho jaye.",
  ],
  neutral: [
    "Sab shaant hai, chill vibe chal rahi hai.",
    "Aaram ka mood lag raha hai, kuch lofi chalate hain.",
  ],
  sad: [
    "Lag raha hai thoda udaas ho. Koi baat nahi, main hoon na.",
    "Thoda heavy din tha? Ye gaana tumhare saath hai.",
  ],
  surprise: [
    "Arey wah, kuch toh hua hai! Party time.",
    "Itna hairaan? Chalo, energy badhate hain.",
  ],
  angry: [
    "Thoda gussa lag raha hai. Gehri saans lo, kuch shaant sunte hain.",
  ],
  fear: [
    "Ghabrao mat, sab theek hai. Kuch sukoon bhara sunte hain.",
  ],
  disgust: [
    "Mood thoda off hai? Chalo ise theek karte hain.",
  ],
  contempt: [
    "Thoda bore ho rahe ho? Kuch naya try karte hain.",
  ],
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

export function djLine(mood: Emotion, title: string) {
  const arr = LINES[mood];
  const line = arr[Math.floor(Math.random() * arr.length)];
  return `${line} Ab sunte hain: ${shortTitle(title)}.`;
}

export function speak(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    }
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
    setTimeout(resolve, 12000); // safety: atak gaya toh 12 sec baad aage badho
  });
}