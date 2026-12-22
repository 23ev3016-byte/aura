// 🤖 Aura ki Android app (android/). Page → app: aura:// link. App → page: "aura-android" event.
export const inAndroidApp = typeof navigator !== "undefined" && /AuraAndroid\//.test(navigator.userAgent ?? "");
export const isAndroid = typeof navigator !== "undefined" && /Android/.test(navigator.userAgent ?? "");

export type AppEvent = { type: "messages"; value: boolean } | { type: "shared"; value: string } | { type: "check"; value: boolean } | { type: "pip"; value: boolean } | { type: "pipclosed"; value: boolean } | { type: "error"; value: string };

export function tellApp(cmd: "ready" | "disconnect" | "connect" | "playing" | "paused", key?: string) {
  if (inAndroidApp) window.location.href = `aura://${cmd}${key ? `?key=${encodeURIComponent(key)}` : ""}`;
}

export function onApp(cb: (e: AppEvent) => void): () => void {
  const h = (e: Event) => cb((e as CustomEvent<AppEvent>).detail);
  window.addEventListener("aura-android", h);
  return () => window.removeEventListener("aura-android", h);
}
