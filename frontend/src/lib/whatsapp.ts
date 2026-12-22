export type Draft = { name: string; phone: string | null; text: string };

/** Number ho toh seedha wahi chat, warna WhatsApp poochhega kisko. Bhejna hamesha user ke haath mein. */
export const waLink = (phone: string | null, text: string) =>
  `https://wa.me/${(phone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;

/** 📤 Service worker ne "Share → Aura" ka text yahan rakha (public/sw.js). Ek baar padho, phir mita do. */
export async function takeShared(): Promise<string> {
  if (typeof caches === "undefined") return "";
  try {
    const c = await caches.open("aura-share");
    const r = await c.match("/shared-text");
    await c.delete("/shared-text");
    return r ? (await r.text()).slice(0, 1500) : "";
  } catch {
    return "";
  }
}
