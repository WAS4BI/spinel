// Chrome Web Store art into ../store: the 128 store icon (96 artwork + 16 transparent padding),
// the 440x280 small promo tile and the 1400x560 marquee (JPEG, no alpha). The marquee uses the
// real popup, rendered from Dusk loaded unpacked in Playwright's own Chromium.
//   cd tests && node store-art.mjs
import { chromium } from "playwright";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { extPage } from "./ext.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const svg = readFileSync(path.join(root, "icons", "icon.svg"), "utf8");
const shot = readFileSync(path.join(root, "store", "screenshots", "3-sheets-dark.png")).toString("base64");
const moon = `<svg class="moon" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`;

const profile = mkdtempSync(path.join(tmpdir(), "dusk-art-"));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  headless: !process.env.HEADED,
  colorScheme: "dark",
  locale: "en-US",
  args: ["--lang=en-US", `--disable-extensions-except=${root}`, `--load-extension=${root}`],
});
const { id: extId, page: ext } = await extPage(ctx);

// The real popup for the Sheets page in the shot, set to Dark, at 2x for a sharp scale-up.
await ext.evaluate(() => chrome.storage.sync.set({ enabled: true, sites: { "docs.google.com": "dark" } }));
const popup = await ctx.newPage();
await popup.setViewportSize({ width: 300, height: 400 });
await popup.goto(`chrome-extension://${extId}/popup.html?host=docs.google.com`);
await popup.waitForTimeout(500);
const box = await popup.evaluate(() => {
  const r = document.body.getBoundingClientRect();
  return { width: Math.ceil(r.width), height: Math.ceil(r.height) };
});
await popup.close();
const pop2x = await ctx.newPage();
await pop2x.setViewportSize({ width: 300, height: 400 });
const cdp = await ctx.newCDPSession(pop2x);
await cdp.send("Emulation.setDeviceMetricsOverride", { width: 300, height: 400, deviceScaleFactor: 2, mobile: false });
await pop2x.goto(`chrome-extension://${extId}/popup.html?host=docs.google.com`);
await pop2x.waitForTimeout(500);
const pop = (await pop2x.screenshot({ type: "png", clip: { x: 0, y: 0, ...box } })).toString("base64");
await pop2x.close();

async function render(file, width, height, html, opts = {}) {
  const page = await ctx.newPage();
  await page.setViewportSize({ width, height });
  await page.setContent(html);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(root, "store", file), ...opts });
  await page.close();
  console.log("saved", file);
}

const font = `font-family: "Segoe UI", system-ui, -apple-system, sans-serif;`;
// Near-black with a faint teal glow, from the popup's palette (accent #4edeb7, ink #0d1f1a).
const sky = `background: radial-gradient(110% 140% at 88% 8%, #134238 0%, #0d1f1a 42%, #0b0d0d 100%);`;
const ink = `color:#f2f5f4`;
const muted = `#a9bab5`;

await render("icon-store-128.png", 128, 128,
  `<style>html,body{margin:0;background:transparent}svg{width:96px;height:96px;display:block;margin:16px}</style>${svg}`,
  { omitBackground: true });

await render("promo-small-440x280.jpg", 440, 280, `<style>
  html,body{margin:0;width:440px;height:280px;${sky}${font}${ink};overflow:hidden}
  .wrap{display:flex;align-items:center;gap:24px;padding:0 40px;height:100%}
  .moon{width:84px;height:84px;flex:none}
  h1{margin:0;font-size:46px;font-weight:700;letter-spacing:-.5px;line-height:1.1}
  h1::after{content:"";display:block;width:36px;height:4px;border-radius:2px;background:#4edeb7;margin:10px 0 12px}
  p{margin:0;font-size:17px;line-height:1.4;color:${muted}}
</style><div class="wrap">${moon}<div><h1>Dusk</h1><p>Dark mode for every site,<br>Google Docs included.</p></div></div>`,
  { type: "jpeg", quality: 95 });

const pw = Math.round(box.width * 1.3), ph = Math.round(box.height * 1.3);
await render("promo-marquee-1400x560.jpg", 1400, 560, `<style>
  html,body{margin:0;width:1400px;height:560px;${sky}${font}${ink};overflow:hidden;position:relative}
  .text{position:absolute;left:90px;top:0;height:100%;display:flex;flex-direction:column;justify-content:center;width:520px}
  .moon{width:72px;height:72px}
  h1{margin:20px 0 0;font-size:64px;font-weight:700;letter-spacing:-1px;line-height:1.1}
  h1::after{content:"";display:block;width:48px;height:5px;border-radius:3px;background:#4edeb7;margin:16px 0 18px}
  p{margin:0;font-size:24px;line-height:1.4;color:${muted}}
  .page{position:absolute;left:680px;top:70px;width:820px;border-radius:14px;box-shadow:0 24px 70px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.08)}
  .pop{position:absolute;left:${1360 - pw}px;top:96px;width:${pw}px;height:${ph}px;border-radius:12px;box-shadow:0 18px 50px rgba(0,0,0,.65),0 0 0 1px rgba(255,255,255,.1)}
</style><div class="text">${moon}<h1>Dusk</h1><p>Dark mode for every site, with per-site overrides.<br>Docs, Sheets and Slides go dark too.</p></div>
<img class="page" src="data:image/png;base64,${shot}">
<img class="pop" src="data:image/png;base64,${pop}">`,
  { type: "jpeg", quality: 95 });

await ctx.close();
rmSync(profile, { recursive: true, force: true });
