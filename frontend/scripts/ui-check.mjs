// 📱 Aura phone layout check: har tab ko phone size (390px) par kholta hai aur
// batata hai ki koi cheez screen se bahar (side mein) to nahi ja rahi.
//
// Chalane ka tareeka (backend + `npm run dev` chal rahe hon):
//   npm run ui:check                      (default http://localhost:5173)
//   UI_URL=http://localhost:5199 npm run ui:check
// Chrome ka path alag ho to: CHROME_PATH="..." npm run ui:check
// Sirf kuch screens: UI_TABS=home,search (alag-alag hisse saath mein chala sakte ho)
// Screenshots chahiye to: UI_SHOTS=folder  → har tab ki phone + laptop photo.
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const URL = process.env.UI_URL || "http://localhost:5173";
const CANDIDATES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);
const executablePath = CANDIDATES.find((p) => fs.existsSync(p));
if (!executablePath) {
  console.error("Chrome/Edge nahi mila. CHROME_PATH set karo.");
  process.exit(2);
}
const SHOTS = process.env.UI_SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  // nakli camera/mic: permission popup ke bina page poora khule
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

const phone = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const laptop = { width: 1366, height: 900 };
let bad = 0;

const TABS = process.env.UI_TABS?.split(",") ?? ["home", "search", "live", "library", "more", "news", "log", "messages", "yaadein", "journey", "fun", "camera", "reminders", "mood", "artist"];
for (const tab of TABS) {
  await page.setViewport(phone);
  await page.goto(`${URL}/#${tab}`, { waitUntil: "networkidle2" });
  await new Promise((r) => setTimeout(r, 2000));
  const res = await page.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const out = [];
    for (const el of document.querySelectorAll("body *")) {
      if (el.closest(".aurora")) continue; // background ke gole aur raat ke taare: jaan-boojh ke bahar, page pe asar nahi
      const r = el.getBoundingClientRect();
      if (!r.width || r.right <= W + 1 || getComputedStyle(el).position === "fixed") continue;
      // side-scroll wali line (overflow-x: auto/scroll) ke andar: jaan-boojh ke, page chauda nahi hota
      let a = el.parentElement, inScroller = false;
      for (; a && a !== document.body; a = a.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(a).overflowX) && a.getBoundingClientRect().right <= W + 1) { inScroller = true; break; }
      }
      if (inScroller) continue;
      const p = el.parentElement?.getBoundingClientRect();
      if (p && p.right > W + 1) continue; // sirf sabse upar wala dosh
      out.push(`${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className ?? "").slice(0, 40)} right=${Math.round(r.right)}`);
    }
    // player aur tabs hamesha screen par (body par filter/transform lage to woh page ke ant mein chale jaate hain)
    for (const q of [".nav", ".pl"]) {
      const r = document.querySelector(q)?.getBoundingClientRect();
      if (!r || r.bottom > innerHeight + 1) out.push(`${q} screen par nahi`);
    }
    return { W, scroll: document.documentElement.scrollWidth, out: out.slice(0, 10) };
  });
  const ok = res.scroll <= res.W && res.out.length === 0;
  if (!ok) bad++;
  console.log(`${ok ? "✅" : "❌"} ${tab.padEnd(8)} width ${res.W}, page ${res.scroll}`, ok ? "" : res.out.join(" | "));
  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/phone_${tab}.png` });
    await page.setViewport(laptop);
    await new Promise((r) => setTimeout(r, 800));
    await page.screenshot({ path: `${SHOTS}/laptop_${tab}.png` });
  }
}
if (errors.length) console.log("⚠️ page errors:", errors.slice(0, 5));
await browser.close();
process.exit(bad || errors.length ? 1 : 0);
