// End-to-end check with Playwright's own Chromium and Spinel loaded unpacked.
// Saves before/after screenshots to ../test-shots and prints a summary.
//   cd tests && npm install && npx playwright install chromium && node shots.mjs
// Set HEADED=1 to watch it.
import { chromium } from "playwright";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { extPage } from "./ext.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = path.join(root, "test-shots");
mkdirSync(shots, { recursive: true });
const only = process.argv.slice(2);

const SITES = [
  { name: "wikipedia", url: "https://en.wikipedia.org/wiki/Moon", expectDark: false },
  { name: "spacex-dark", url: "https://www.spacex.com/", expectDark: true },
  // GitHub follows the system theme; with the system set to dark it is a dark site.
  { name: "github-dark", url: "https://github.com/microsoft/vscode", expectDark: true, scheme: "dark" },
  { name: "photos", url: "https://commons.wikimedia.org/wiki/Main_Page", expectDark: false },
  { name: "flickr", url: "https://www.flickr.com/explore", expectDark: false },
  // Public view-only files from Google's API quickstarts.
  {
    name: "docs",
    url: "https://docs.google.com/document/d/195j9eDD3ccgjQRttHhJPymLJUCOUjs-jmwTrekvdjFE/edit",
    wait: 6000,
  },
  {
    name: "sheets",
    url: "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit",
    wait: 6000,
  },
  {
    name: "slides-photos",
    url: "https://docs.google.com/presentation/d/1EAYk18WDjIG-zp_0vLm3CsfQh_i8eXc67Jo2O9C6Vuc/edit",
    wait: 6000,
  },
  // Public lecture deck, mostly text slides; slide 2 is selected for the shot.
  {
    name: "slides-text",
    url: "https://docs.google.com/presentation/d/1moMJ3sbTMSjPpo6KkduTYK6B7sGtak0TdLaqEFlfL1o/edit",
    wait: 6000,
    after: (page) => page.mouse.click(127, 290),
  },
  // Public how-to doc with a picture on the canvas (checks images are not negative).
  {
    name: "docs-image",
    url: "https://docs.google.com/document/d/1Rxw4DRvWizdHh21CIOrE8sCdV92bQ2GetHFMAp0grC4/edit",
    wait: 6000,
  },
].filter((s) => !only.length || only.includes(s.name));

const errors = [];
const profile = mkdtempSync(path.join(tmpdir(), "dusk-test-"));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  headless: !process.env.HEADED,
  viewport: { width: 1280, height: 860 },
  colorScheme: "light",
  args: ["--mute-audio", `--disable-extensions-except=${root}`, `--load-extension=${root}`],
});

const { id: extId, page: ext } = await extPage(ctx);
console.log("extension id", extId);
watch(ext, "ext page");

const setSettings = (s) => ext.evaluate((s) => chrome.storage.sync.set(s), s);
const clearAll = () =>
  ext.evaluate(async () => {
    await chrome.storage.sync.clear();
    await chrome.storage.local.clear();
  });

function watch(page, label) {
  page.on("console", (m) => {
    // Google pages probe chrome-extension://invalid/ on their own; that's not ours.
    if (m.location().url === "chrome-extension://invalid/") return;
    if (m.type() === "error" && /dusk|chrome-extension/i.test(m.text() + (m.location().url || ""))) {
      errors.push(`${label}: ${m.text()} @ ${m.location().url}`);
    }
  });
  page.on("pageerror", (e) => {
    if (/dusk|chrome-extension/i.test(String(e.stack))) errors.push(`${label}: ${e.message}`);
  });
}

async function open(url, wait = 2500) {
  const page = await ctx.newPage();
  watch(page, url);
  await page.goto(url, { waitUntil: "load", timeout: 60000 }).catch((e) => console.log("goto", url, e.message));
  await page.waitForTimeout(wait);
  return page;
}

const duskAttr = (page) => page.evaluate(() => document.documentElement.getAttribute("data-dusk"));
const results = [];

await clearAll();
for (const site of SITES) {
  await setSettings({ enabled: false, sites: {} });
  const page = await open(site.url, site.wait);
  if (site.scheme) {
    await page.emulateMedia({ colorScheme: site.scheme });
    await page.reload({ waitUntil: "load" }).catch(() => {});
    await page.waitForTimeout(site.wait || 2500);
  }
  if (site.after) await site.after(page), await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(shots, `${site.name}-before.png`) });
  await setSettings({ enabled: true });
  await page.waitForTimeout(800);
  // Reload so the after shot also covers the first paint path (document_start).
  await page.reload({ waitUntil: "load" }).catch(() => {});
  await page.waitForTimeout(site.wait || 2500);
  if (site.after) await site.after(page), await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(shots, `${site.name}-after.png`) });
  const attr = await duskAttr(page);
  results.push({ site: site.name, applied: attr, expectDark: site.expectDark });
  console.log(site.name, "->", attr);
  await page.close();
}

// ---- "This site" control (Auto/Off/Dark/Invert) + popup + global off ------------
if (!only.length || only.includes("override")) {
  await clearAll();
  await setSettings({ enabled: true, sites: {} });
  const wiki = await open("https://en.wikipedia.org/wiki/Moon");
  const other = await open("https://www.mozilla.org/en-US/about/");
  const popup = await ctx.newPage();
  watch(popup, "popup");
  await popup.setViewportSize({ width: 300, height: 260 });
  await popup.goto(`chrome-extension://${extId}/popup.html?host=en.wikipedia.org`);
  await popup.waitForTimeout(300);
  await popup.screenshot({ path: path.join(shots, "popup-default.png") });

  const stored = () => ext.evaluate(async () => (await chrome.storage.sync.get("sites")).sites || {});
  // Popup state: selected button, pill under it, status line hidden.
  const ui = () =>
    popup.evaluate(() => {
      const sel = document.querySelector('#modes button[aria-checked="true"]');
      const p = document.querySelector("#modes .pill").getBoundingClientRect();
      const b = sel.getBoundingClientRect();
      return {
        selected: sel.dataset.mode,
        pillOnSelected: Math.abs(p.left - b.left) < 1 && Math.abs(p.width - b.width) < 1,
        statusHidden: document.getElementById("status").hidden,
      };
    });
  const log = async (step) => {
    const r = { step, wiki: await duskAttr(wiki), other: await duskAttr(other), stored: (await stored())["en.wikipedia.org"] ?? null, ...(await ui()) };
    results.push(r);
    console.log(step, r);
  };
  await log("global on, auto");

  for (const mode of ["off", "invert", "dark", "auto"]) {
    await popup.click(`#modes button[data-mode="${mode}"]`);
    await popup.waitForTimeout(600);
    await log(`this site: ${mode}`);
    await popup.screenshot({ path: path.join(shots, `popup-site-${mode}.png`) });
    if (mode !== "auto") await wiki.screenshot({ path: path.join(shots, `site-wiki-${mode}.png`) });
  }
  await other.screenshot({ path: path.join(shots, "site-other-still-dark.png") });

  await popup.click('#modes button[data-mode="dark"]');
  await popup.waitForTimeout(600);
  await popup.click("label.row:has(#global)"); // global off
  await popup.waitForTimeout(600);
  await log("global off, wiki dark");
  await popup.screenshot({ path: path.join(shots, "popup-global-off.png") });
  await wiki.screenshot({ path: path.join(shots, "globaloff-wiki-override-dark.png") });
  await other.screenshot({ path: path.join(shots, "globaloff-other-off.png") });

  await popup.click('#modes button[data-mode="auto"]');
  await popup.waitForTimeout(600);
  await log("global off, wiki auto");

  // Options page lists the override.
  await popup.click('#modes button[data-mode="invert"]');
  await popup.waitForTimeout(600);
  const opts = await ctx.newPage();
  watch(opts, "options");
  await opts.goto(`chrome-extension://${extId}/options.html`);
  await opts.waitForTimeout(300);
  await opts.screenshot({ path: path.join(shots, "options.png") });
  await opts.click("button.remove");
  await opts.waitForTimeout(600);
  await log("override removed on options page");

  // The gear opens the options page.
  const [tab] = await Promise.all([ctx.waitForEvent("page"), popup.click("#options")]);
  await tab.waitForLoadState();
  results.push({ step: "gear opens", url: tab.url().replace(/^chrome-extension:\/\/[^/]+/, "") });
  console.log("gear opens", tab.url());
  await tab.close();
  await popup.hover("#options");
  await popup.waitForTimeout(400);
  await popup.screenshot({ path: path.join(shots, "popup-gear-hover.png") });

  // A page Chrome blocks: opened without ?host the popup looks at its own tab.
  const blocked = await ctx.newPage();
  watch(blocked, "popup blocked");
  await blocked.setViewportSize({ width: 300, height: 260 });
  await blocked.goto(`chrome-extension://${extId}/popup.html`);
  await blocked.waitForTimeout(300);
  const note = await blocked.evaluate(() => {
    const s = document.getElementById("status");
    return s.hidden ? null : s.textContent;
  });
  results.push({ step: "popup blocked page", note });
  console.log("popup blocked page", note);
  await blocked.screenshot({ path: path.join(shots, "popup-blocked.png") });

  // Long host: ellipsis at rest, scrolls on hover.
  const long = await ctx.newPage();
  watch(long, "popup long host");
  await long.setViewportSize({ width: 300, height: 260 });
  await long.goto(`chrome-extension://${extId}/popup.html?host=a-really-long-subdomain-name.internal.example.com`);
  await long.waitForTimeout(300);
  await long.screenshot({ path: path.join(shots, "popup-long-host.png") });
  await long.hover(".host");
  await long.waitForTimeout(3000);
  const shift = await long.evaluate(() => new DOMMatrix(getComputedStyle(document.getElementById("host")).transform).m41);
  results.push({ step: "popup long host hover", shiftPx: Math.round(shift) });
  console.log("popup long host hover", shift);
  await long.screenshot({ path: path.join(shots, "popup-long-host-hover.png") });
}

// ---- first paint: the style must be in before the page finishes parsing ----------
if (!only.length || only.includes("flash")) {
  await clearAll();
  await setSettings({ enabled: true, sites: {} });
  for (const url of ["https://en.wikipedia.org/wiki/Sun", "https://www.mozilla.org/en-US/about/", "https://example.com/"]) {
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: "load" });
    await page.waitForTimeout(500);
    const t = await page.evaluate(() => {
      const mark = performance.getEntriesByName("dusk-applied")[0];
      const fp = performance.getEntriesByName("first-paint")[0];
      const fcp = performance.getEntriesByName("first-contentful-paint")[0];
      return { applied: mark && Math.round(mark.startTime), firstPaint: fp && Math.round(fp.startTime), fcp: fcp && Math.round(fcp.startTime) };
    });
    const r = { step: "first paint " + url, ...t, beforePaint: t.applied !== undefined && t.applied <= (t.firstPaint ?? Infinity) };
    results.push(r);
    console.log(r);
    await page.close();
  }
}


console.log("\nRESULTS", JSON.stringify(results, null, 1));
console.log("ERRORS", errors.length ? errors : "none");
await ctx.close();
rmSync(profile, { recursive: true, force: true });
