// 📲 Aura service worker: app jaisa install + offline page. Data (/api) KABHI cache nahi hota (privacy).
const CACHE = "aura-v1";
const SHELL = ["/offline.html", "/favicon.svg", "/icon-192.png", "/manifest.json"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== "aura-share").map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  // 📤 WhatsApp → Share → Aura: text isi phone par rakho, server ke log mein nahi (lib/whatsapp.ts padhta hai)
  if (req.method === "POST" && new URL(req.url).pathname === "/share") {
    e.respondWith((async () => {
      const form = await req.formData();
      const text = ["title", "text", "url"].map((k) => form.get(k)).filter(Boolean).join("\n");
      await (await caches.open("aura-share")).put("/shared-text", new Response(text));
      return Response.redirect("/#messages", 303);
    })());
    return;
  }
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api") || url.pathname.startsWith("/ws")) return;

  // Page: hamesha taaza (naya version turant), internet na ho toh offline page
  if (req.mode === "navigate") {
    // ngrok: "Visit Site" page dobara nahi; laptop band ho toh uske error page ki jagah hamara (14416 / 112 ke saath)
    e.respondWith(
      fetch(req.url, { headers: { "ngrok-skip-browser-warning": "1" }, credentials: "same-origin", redirect: "manual" })
        .then((res) => (res.headers.has("ngrok-error-code") ? caches.match("/offline.html") : res))
        .catch(() => caches.match("/offline.html")),
    );
    return;
  }
  // Build files (naam mein hash) aur models: ek baar laao, phir cache se (tez + kam data)
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/models/")) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })),
    );
  }
});
