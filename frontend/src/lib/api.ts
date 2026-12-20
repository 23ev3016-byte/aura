// 🔗 Backend ka address — sirf yahin. Phone / deploy ke liye frontend/.env mein VITE_API_URL badlo.
export const API = (import.meta.env.VITE_API_URL ?? "http://localhost:8000").replace(/\/$/, "");
// WebSocket: http → ws, https → wss
export const WS_API = API.replace(/^http/, "ws");
