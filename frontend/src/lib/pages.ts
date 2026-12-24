// 🧭 App ki screens. 5 tab neeche (phone) / left mein (laptop); baaki "More" ke andar.
// id = URL ka #hash (purane #live #fun #log #yaadein link chalte rahein)
export type Page = "home" | "search" | "live" | "library" | "more" | "news" | "log" | "messages" | "yaadein" | "journey" | "fun" | "camera" | "reminders" | "mood" | "artist";
export const PAGES: Record<Page, { title: string; parent?: Page }> = {
  home: { title: "Home" },
  search: { title: "Search" },
  live: { title: "Aura" },
  library: { title: "Your Library" },
  more: { title: "More" },
  news: { title: "News", parent: "more" },
  log: { title: "Family", parent: "more" },
  messages: { title: "Messages", parent: "more" },
  journey: { title: "Mood journey", parent: "more" },
  fun: { title: "Play with Aura", parent: "more" },
  camera: { title: "Mood camera", parent: "more" },
  reminders: { title: "Reminders", parent: "more" },
  mood: { title: "Mood", parent: "search" },
  artist: { title: "Artist", parent: "library" },
  yaadein: { title: "Memories", parent: "library" },
};
export const tabOf = (p: Page): Page => PAGES[p].parent ?? p;

export function pageFromHash(hash: string): Page {
  const h = hash.replace("#", "");
  return Object.hasOwn(PAGES, h) ? (h as Page) : "home";
}

// 🗣️ Aura ka bola hua naam (backend/consent.py SCREENS) → screen
const SPOKEN: Record<string, Page> = {
  home: "home", search: "search", mood: "mood", artist: "artist", aura: "live", library: "library", news: "news", family: "log", messages: "messages",
  memories: "yaadein", camera: "camera", games: "fun", journey: "journey", reminders: "reminders", more: "more",
};
// 🎛️ Bol ke dabaya button (backend/consent.py ACTIONS)
export type AppAction = { action: string; value?: string; until?: number };
export type ScreenReq = { screen: string; query?: string };
export const spokenPage = (s: string): Page | null => (Object.hasOwn(SPOKEN, s) ? SPOKEN[s] : null);
