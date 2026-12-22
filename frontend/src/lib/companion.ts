import type { Emotion } from "./emotionModel";

// 🙂 Aura khud kab baat shuru kare? (Camera ka mood → "ab bolo"). Sirf hisaab, isliye bina camera ke test hota hai.
export type GreetMood = Emotion | "unknown"; // unknown = camera nahi / chehra nahi dikha
export type Greet = { mood: GreetMood; first: boolean };

const FIRST_STEADY_MS = 2000; // on hote hi: itni der ek jaisa chehra → namaste
const NO_FACE_MS = 9000; // itni der mein chehra na dikhe → bina chehre ke hi baat shuru
const FRESH_MS = 1500; // chehra itni der pehle tak dikha ho (warna insaan chala gaya)
const CHANGE_STEADY_MS = 6000; // baad mein: mood itni der badla rahe (ek pal ki hansi par nahi)
export const COOLDOWN_MS = 5 * 60 * 1000; // pichli baat ke itni der baad hi khud bole (tang na kare)

export class MoodWatcher {
  private mood: Emotion | null = null;
  private since = 0;
  private seen = -Infinity;
  private startedAt = 0;
  private camera = true;
  private talkedAt: number | null = null;
  private talkedMood: GreetMood | null = null;

  // Aura on hui
  start(now: number, camera = true) {
    this.camera = camera;
    this.startedAt = now;
    this.talkedAt = null;
    this.talkedMood = null;
  }

  // Camera ne chehra padha
  feed(mood: Emotion, now: number) {
    if (mood !== this.mood || now - this.seen > FRESH_MS) {
      this.mood = mood;
      this.since = now;
    }
    this.seen = now;
  }

  // Baatcheet chal rahi hai (kisi ne bhi shuru ki ho) → cooldown yahan se
  touch(now: number) {
    this.talkedAt = now;
  }

  // Ab khud bolna hai? (haan → yaad bhi rakh leta hai)
  next(now: number): Greet | null {
    const face = this.mood && now - this.seen <= FRESH_MS ? this.mood : null;
    const steady = now - this.since;
    if (this.talkedAt === null) {
      const waited = !this.camera || now - this.startedAt >= NO_FACE_MS; // camera band → turant baat shuru
      if (face && (steady >= FIRST_STEADY_MS || waited)) return this.say(face, true, now);
      return waited ? this.say("unknown", true, now) : null;
    }
    if (now - this.talkedAt < COOLDOWN_MS) return null;
    if (!face || face === "neutral" || face === this.talkedMood || steady < CHANGE_STEADY_MS) return null;
    return this.say(face, false, now);
  }

  private say(mood: GreetMood, first: boolean, now: number): Greet {
    this.talkedAt = now;
    this.talkedMood = mood;
    return { mood, first };
  }
}

// 🛟 Live na chale tab Aura ki apni line (TTS)
const LINES: Record<GreetMood, string> = {
  happy: "Hey! You seem bright today. What's the good news?",
  surprise: "Oh! What just happened?",
  neutral: "Hey, good to see you. How's your day going?",
  sad: "Hey, I'm right here with you. How are you feeling?",
  fear: "Hey, take a slow breath. I'm here. What's on your mind?",
  angry: "Hey, I'm on your side. Did something happen?",
  disgust: "Hey, how are things going?",
  contempt: "Hey! What do you feel like doing?",
  unknown: "Hey, I'm here. How are you feeling today?",
};
export const greetLine = (m: GreetMood) => LINES[m];
