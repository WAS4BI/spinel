// Chrome Web Store screenshots (1280x800) into ../store/screenshots, with Playwright's own
// Chromium and Spinel loaded unpacked (never your Chrome).
//   cd tests && node store-shots.mjs             # all five
//   cd tests && node store-shots.mjs popup options  # only some
import { chromium } from "playwright";
import { mkdirSync, mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { extPage } from "./ext.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "store", "screenshots");
mkdirSync(out, { recursive: true });
const only = process.argv.slice(2);
const want = (name) => !only.length || only.includes(name);
const W = 1280, H = 800;

const profile = mkdtempSync(path.join(tmpdir(), "dusk-store-"));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  headless: !process.env.HEADED,
  viewport: { width: W, height: H },
  colorScheme: "light",
  locale: "en-US",
  args: ["--mute-audio", "--lang=en-US", `--disable-extensions-except=${root}`, `--load-extension=${root}`],
});
const { id: extId, page: ext } = await extPage(ctx);
const set = (s) => ext.evaluate((s) => chrome.storage.sync.set(s), s);
await ext.evaluate(async () => { await chrome.storage.sync.clear(); await chrome.storage.local.clear(); });

async function shot(name, url, { wait = 2500, settings = { enabled: true, sites: {} }, after } = {}) {
  await set(settings);
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: "load", timeout: 60000 }).catch((e) => console.log("goto", url, e.message));
  await page.waitForTimeout(wait);
  if (after) await after(page), await page.waitForTimeout(1500);
  const file = path.join(out, `${name}.png`);
  await page.screenshot({ path: file });
  console.log("saved", file);
  return page;
}

// 1. Docs dark with an image, scrolled past the title and byline. 2. Sheets dark.
if (want("docs")) (await shot("1-docs-dark", "https://docs.google.com/document/d/1Rxw4DRvWizdHh21CIOrE8sCdV92bQ2GetHFMAp0grC4/edit?hl=en", {
  wait: 7000,
  after: async (page) => { await page.mouse.move(700, 450); await page.mouse.wheel(0, 110); },
})).close();
if (want("sheets")) (await shot("2-sheets-dark", "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit?hl=en", { wait: 7000 })).close();

// 3. Wikipedia in Dark, photo in natural colors.
if (want("wikipedia")) (await shot("3-wikipedia-dark", "https://en.wikipedia.org/wiki/Moon")).close();

// 4. The popup over a site: site shot + popup shot, composed on one 1280x800 frame.
if (want("popup")) {
  const site = await shot("_bg", "https://en.wikipedia.org/wiki/Aurora");
  const bg = await site.screenshot({ type: "png" });
  await site.close();
  await set({ enabled: true, sites: { "en.wikipedia.org": "dark" } });
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 300, height: 300 });
  await popup.goto(`chrome-extension://${extId}/popup.html?host=en.wikipedia.org`);
  await popup.waitForTimeout(400);
  const box = await popup.evaluate(() => {
    const r = document.body.getBoundingClientRect();
    return { width: Math.ceil(r.width), height: Math.ceil(r.height) };
  });
  const pop = await popup.screenshot({ type: "png", clip: { x: 0, y: 0, ...box } });
  await popup.close();
  const comp = await ctx.newPage();
  await comp.setContent(`<body style="margin:0;width:${W}px;height:${H}px;position:relative;overflow:hidden">
    <img src="data:image/png;base64,${bg.toString("base64")}" style="position:absolute;inset:0">
    <img src="data:image/png;base64,${pop.toString("base64")}" style="position:absolute;top:12px;right:16px;border-radius:10px;box-shadow:0 8px 32px rgba(0,0,0,.55),0 0 0 1px rgba(255,255,255,.08)">
  </body>`);
  await comp.waitForTimeout(300);
  await comp.screenshot({ path: path.join(out, "4-popup.png") });
  console.log("saved 4-popup.png");
  await comp.close();
  rmSync(path.join(out, "_bg.png"), { force: true });
}

// 5. Options page with a few overrides.
if (want("options")) {
  await set({ enabled: true, sites: { "en.wikipedia.org": "dark", "news.ycombinator.com": "invert", "figma.com": "off", "docs.google.com": "dark" } });
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options.html`);
  await opts.waitForTimeout(500);
  await opts.screenshot({ path: path.join(out, "5-options.png") });
  console.log("saved 5-options.png");
  await opts.close();
}

await ctx.close();
rmSync(profile, { recursive: true, force: true });
