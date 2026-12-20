// 🌈 Mood safar: backend ka plan (padaav + fix YouTube query) — types aur chhote helpers
import type { Emotion } from "./emotionModel";

export type JourneyStep = { key: string; label: string; emoji: string; mood: Emotion; query: string; say: string };
export type JourneyPlan = { from: string; to: string; per_stage: number; title: string; intro: string; steps: JourneyStep[] };
// Player ko bheja gaya: id = naya safar, say = shuru mein kya bolna (Live mein chup)
export type JourneyRequest = { id: number; plan: JourneyPlan; say?: string; silent?: boolean };
// Player batata hai: kaunsa padaav chal raha hai, ya safar poora
export type JourneyProgress = { plan: JourneyPlan; step: number; done: boolean } | null;
