import { tellApp } from "./android";

// 🔗 Backend ka address — sirf yahin. Phone / deploy ke liye frontend/.env.local mein VITE_API_URL badlo.
// Khaali ("") = jis address se page khula wahi (live build: backend hi frontend deta hai).
export const API = (import.meta.env.VITE_API_URL ?? "http://localhost:8000").replace(/\/$/, "");
// WebSocket: http → ws, https → wss
const ORIGIN = API || (typeof window !== "undefined" ? window.location.origin : "");
export const WS_API = ORIGIN.replace(/^http/, "ws");

// 👤 Login token (Google login ke baad backend deta hai). Local mode mein khaali rehta hai.
const TOKEN_KEY = "aura_token";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else {
      localStorage.removeItem(TOKEN_KEY);
      tellApp("signout"); // app ke background "Hey Aura" se bhi login hatao
    }
  } catch {
    /* private mode: is tab tak hi login rahega */
  }
}

// <audio src> aur WebSocket header nahi bhej sakte → token URL mein
export function withToken(url: string): string {
  const t = getToken();
  if (!t) return url;
  return `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(t)}`;
}

// Har backend call isi se: token apne aap lagta hai. 401 = login khatam → login screen
export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const t = getToken();
  if (t) headers.set("Authorization", `Bearer ${t}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    setToken(null);
    window.dispatchEvent(new Event("aura-logout"));
  }
  return res;
}

// ❌ Backend ka saaf message (jaise "Aaj ki limit poori ho gayi...") — warna sirf status
export async function errorText(res: Response, prefix = "Error"): Promise<string> {
  try {
    const j = await res.clone().json();
    if (typeof j?.detail === "string") return j.detail;
  } catch {
    /* JSON nahi tha */
  }
  return `${prefix} ${res.status}`;
}
