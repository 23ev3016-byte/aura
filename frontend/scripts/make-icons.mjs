// 📲 PWA icons: public/favicon.svg (Aura orb) → PNG sizes. Chalao: node scripts/make-icons.mjs
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const svg = fs.readFileSync(new URL("../public/favicon.svg", import.meta.url), "utf8");
const CHROME = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && fs.existsSync(p));
const b = await puppeteer.launch({ executablePath: CHROME, headless: "new" });
const p = await b.newPage();
// [file, size, maskable] — maskable: poora rang bhara, orb 80% safe zone ke andar
const out = [["icon-192.png", 192, false], ["icon-512.png", 512, false], ["icon-maskable-512.png", 512, true], ["apple-touch-icon.png", 180, true]];
for (const [file, size, mask] of out) {
  await p.setViewport({ width: size, height: size });
  const inner = mask ? Math.round(size * 0.72) : size;
  await p.setContent(`<html><body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${mask ? "#0f1020" : "transparent"}">
    <div style="width:${inner}px;height:${inner}px">${svg.replace("<svg ", `<svg width="${inner}" height="${inner}" `)}</div></body></html>`);
  await p.screenshot({ path: fileURLToPath(new URL(`../public/${file}`, import.meta.url)), omitBackground: !mask });
  console.log("✓", file);
}
await b.close();
