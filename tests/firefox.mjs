// End-to-end check in real Firefox (128+) with the Firefox build installed as a temporary
// add-on. Uses its own throwaway profile (never the default one), headless and silent.
//   cd tests && node pack.mjs && node firefox.mjs        # or e.g. `node firefox.mjs wikipedia popup`
// Needs Firefox installed; selenium-webdriver fetches geckodriver by itself (Selenium Manager).
// Set FIREFOX=<path to firefox.exe> for a non-default install, HEADED=1 to watch it.
// Screenshots go to ../test-shots/ff-*.png.
import { Builder, By } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const shots = path.join(root, "test-shots");
mkdirSync(shots, { recursive: true });
const only = process.argv.slice(2);
const want = (name) => !only.length || only.includes(name);

const { version } = JSON.parse(readFileSync(path.join(root, "manifest.json"), "utf8"));
const xpi = path.join(root, "dist", `spinel-${version}-firefox.zip`);
if (!existsSync(xpi)) throw new Error(`missing ${xpi}: run node pack.mjs first`);
const ID = "spinel@was4bi";
const UUID = randomUUID();
const BASE = `moz-extension://${UUID}`;

const SITES = [
  { name: "wikipedia", url: "https://en.wikipedia.org/wiki/Moon", expect: "dark", filter: "invert(0.9)" },
  { name: "docs", url: "https://docs.google.com/document/d/195j9eDD3ccgjQRttHhJPymLJUCOUjs-jmwTrekvdjFE/edit", wait: 8000, editor: true },
  // grayText: LCD text fringes would show up as colored pixels in the cell area.
  { name: "sheets", url: "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit", wait: 8000, editor: true, grayText: true },
  { name: "slides-photos", url: "https://docs.google.com/presentation/d/1EAYk18WDjIG-zp_0vLm3CsfQh_i8eXc67Jo2O9C6Vuc/edit", wait: 8000, editor: true },
  // Mostly text slides; slide 1 is a picture, so slide 2 is selected for the shot.
  { name: "slides-text", url: "https://docs.google.com/presentation/d/1moMJ3sbTMSjPpo6KkduTYK6B7sGtak0TdLaqEFlfL1o/edit", wait: 8000, editor: true, after: (d) => d.actions().move({ x: 118, y: 272 }).click().perform() },
  { name: "docs-image", url: "https://docs.google.com/document/d/1Rxw4DRvWizdHh21CIOrE8sCdV92bQ2GetHFMAp0grC4/edit", wait: 8000, editor: true },
].filter((s) => want(s.name));

// Own profile folder, so the audio check can find exactly this browser's processes.
const profile = mkdtempSync(path.join(tmpdir(), "spinel-ff-"));
const opts = new firefox.Options()
  .addArguments("-profile", profile)
  .windowSize({ width: 1280, height: 860 })
  // Silent: every audio stream is scaled to zero, autoplay with sound is blocked.
  .setPreference("media.volume_scale", "0.0")
  .setPreference("media.autoplay.default", 5)
  // A fixed internal UUID, so the test knows the moz-extension:// address.
  .setPreference("extensions.webextensions.uuids", JSON.stringify({ [ID]: UUID }))
  // Pages in light theme, like the Chrome suite (Spinel's already-dark check depends on it).
  .setPreference("layout.css.prefers-color-scheme.content-override", 1)
  .setPreference("browser.shell.checkDefaultBrowser", false)
  .setPreference("datareporting.policy.dataSubmissionEnabled", false)
  .setPreference("toolkit.telemetry.enabled", false)
  .setPreference("app.update.disabledForTesting", true);
if (!process.env.HEADED) opts.addArguments("-headless");
const bin = process.env.FIREFOX || "C:\\Program Files\\Mozilla Firefox\\firefox.exe";
if (existsSync(bin)) opts.setBinary(bin);

// Firefox 140+ refuses WebDriver navigation to moz-extension:// pages without this
// (inherited by geckodriver and Firefox; it only affects this test browser).
process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = "1";
const driver = await new Builder().forBrowser("firefox").setFirefoxOptions(opts).build();
const results = [];
const fails = [];
const warns = [];
const warn = (ok, what) => {
  if (!ok) warns.push(what);
  console.log(ok ? "  ok  " : "  WARN", what);
};
const check = (ok, what) => {
  if (!ok) fails.push(what);
  console.log(ok ? "  ok  " : "  FAIL", what);
};
// Windows audio sessions of this browser (its processes and their children), state 1 = active.
// Firefox's main process registers one inactive session at startup even on about:blank;
// a session that ever turns active (1) means sound was sent to the speakers.
const audio = (label) => {
  if (process.platform !== "win32") return;
  const out = execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(here, "audio-sessions.ps1"), "-Match", profile], { encoding: "utf8" }).trim();
  results.push({ step: `audio sessions (${label})`, out });
  check(!/^0 processes/.test(out) && !/:1\b/.test(out.replace(/^.*\[/, "")), `no active audio (${label}): ${out}`);
};

try {
  const caps = await driver.getCapabilities();
  console.log("Firefox", caps.get("browserVersion"), "profile", profile);
  const addonId = await driver.installAddon(xpi, true);
  check(addonId === ID, `installed as ${addonId}`);

  // A tab on the options page, used to read and write storage (like ext.mjs in Chrome).
  const extTab = await driver.getWindowHandle();
  await driver.get(`${BASE}/options.html`);
  const setSettings = (s) => driver.executeAsyncScript("const d = arguments[arguments.length - 1]; chrome.storage.sync.set(arguments[0]).then(() => d(true));", s);
  const getSites = () => driver.executeAsyncScript("const d = arguments[arguments.length - 1]; chrome.storage.sync.get('sites').then((r) => d(r.sites || {}));");
  const clearAll = () => driver.executeAsyncScript("const d = arguments[arguments.length - 1]; Promise.all([chrome.storage.sync.clear(), chrome.storage.local.clear()]).then(() => d(true));");
  await clearAll();

  const sleep = (ms) => driver.sleep(ms);
  const shot = async (name) => {
    const b64 = await driver.takeScreenshot();
    writeFileSync(path.join(shots, `ff-${name}.png`), b64, "base64");
    return b64;
  };
  // Picture statistics from a screenshot, measured on a canvas in the extension tab.
  // Region is a fraction of the image: [x0, y0, x1, y1]. "colored" = share of pixels whose
  // channels differ by more than 40 (LCD text fringes show up there).
  const stats = async (b64, region = [0, 0, 1, 1]) => {
    const page = await driver.getWindowHandle();
    await driver.switchTo().window(extTab);
    const r = await driver.executeAsyncScript(
      `const [src, reg, done] = arguments;
       const img = new Image();
       img.onload = () => {
         const c = document.createElement("canvas");
         c.width = img.width; c.height = img.height;
         const g = c.getContext("2d"); g.drawImage(img, 0, 0);
         const x0 = Math.floor(reg[0] * img.width), y0 = Math.floor(reg[1] * img.height);
         const w = Math.floor((reg[2] - reg[0]) * img.width), h = Math.floor((reg[3] - reg[1]) * img.height);
         const d = g.getImageData(x0, y0, w, h).data;
         let lum = 0, colored = 0, n = 0;
         for (let i = 0; i < d.length; i += 4) {
           const R = d[i], G = d[i + 1], B = d[i + 2];
           lum += 0.2126 * R + 0.7152 * G + 0.0722 * B; n++;
           if (Math.max(R, G, B) - Math.min(R, G, B) > 40) colored++;
         }
         done({ meanLum: Math.round(lum / n), coloredPct: +(100 * colored / n).toFixed(2) });
       };
       img.src = "data:image/png;base64," + src;`,
      b64,
      region,
    );
    await driver.switchTo().window(page);
    return r;
  };
  const pageState = () =>
    driver.executeScript(`return {
      dusk: document.documentElement.getAttribute("data-dusk"),
      filter: getComputedStyle(document.documentElement).filter,
      gray: document.documentElement.getAttribute("data-dusk-gray-text"),
      wrapped: !!(window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype.__duskWrapped),
      canvases: document.querySelectorAll("canvas").length,
    };`);

  // ---- sites: before (off) and after (dark, reloaded) -------------------------------
  for (const site of SITES) {
    console.log(site.name);
    await driver.switchTo().window(extTab);
    await setSettings({ enabled: false, sites: {} });
    await driver.switchTo().newWindow("tab");
    const tab = await driver.getWindowHandle();
    await driver.get(site.url).catch((e) => console.log("  get", e.message));
    await sleep(site.wait || 3000);
    if (site.after) await site.after(driver), await sleep(1500);
    const before = await stats(await shot(`${site.name}-before`), [0.1, 0.2, 0.9, 0.9]);
    await driver.switchTo().window(extTab);
    await setSettings({ enabled: true });
    await driver.switchTo().window(tab);
    await sleep(800);
    const live = await pageState();
    await driver.navigate().refresh();
    await sleep(site.wait || 3000);
    if (site.after) await site.after(driver), await sleep(1500);
    const after = await stats(await shot(`${site.name}-after`), [0.1, 0.2, 0.9, 0.9]);
    const st = await pageState();
    const r = { site: site.name, liveSwitch: live.dusk, ...st, before, after };
    results.push(r);
    console.log(" ", JSON.stringify(r));
    check(live.dusk === "dark", `${site.name}: applies live without reload`);
    check(st.dusk === "dark", `${site.name}: data-dusk=dark after reload`);
    check(st.filter.includes(site.editor ? "invert(0.93)" : "invert(0.9)"), `${site.name}: root filter ${st.filter}`);
    check(after.meanLum < before.meanLum - 60, `${site.name}: page got dark (mean luminance ${before.meanLum} -> ${after.meanLum})`);
    if (site.editor) {
      check(st.wrapped, `${site.name}: docs-main.js ran in the page (MAIN world)`);
      check(st.gray === "on", `${site.name}: grayscale-text flag set for docs-main.js`);
      if (site.grayText) check(after.coloredPct < 1, `${site.name}: no colored text fringes (${after.coloredPct}% colored pixels)`);
    }
    audio(site.name);
    await driver.close();
  }

  // ---- popup, overrides, options page ------------------------------------------------
  if (want("popup")) {
    console.log("popup");
    await driver.switchTo().window(extTab);
    await clearAll();
    await setSettings({ enabled: true, sites: {} });
    await driver.switchTo().newWindow("tab");
    const wiki = await driver.getWindowHandle();
    await driver.get("https://en.wikipedia.org/wiki/Moon");
    await sleep(2500);
    const attr = () => driver.executeScript('return document.documentElement.getAttribute("data-dusk")');

    await driver.switchTo().newWindow("tab");
    const popup = await driver.getWindowHandle();
    await driver.get(`${BASE}/popup.html?host=en.wikipedia.org`);
    await sleep(500);
    const body = await driver.findElement(By.css("body"));
    const layout = () =>
      driver.executeScript(`
        const over = [...document.querySelectorAll("body *")].filter((e) => !e.closest(".host-wrap, .host") && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== "visible").map((e) => e.id || e.className);
        const b = document.body.getBoundingClientRect();
        return { width: Math.round(b.width), height: Math.round(b.height), font: getComputedStyle(document.body).fontFamily,
                 fontSize: getComputedStyle(document.body).fontSize, overflowing: over,
                 lang: document.documentElement.lang, label: document.querySelector('#modes button[data-mode="dark"]').textContent.trim() };`);
    const pl = await layout();
    results.push({ step: "popup layout", ...pl });
    console.log(" ", JSON.stringify(pl));
    check(pl.width === 300, `popup body is 300px wide (${pl.width})`);
    check(pl.overflowing.length === 0, `popup: nothing clipped (${pl.overflowing})`);
    writeFileSync(path.join(shots, "ff-popup.png"), await body.takeScreenshot(), "base64");

    const pick = async (mode) => {
      await driver.switchTo().window(popup);
      await driver.findElement(By.css(`#modes button[data-mode="${mode}"]`)).click();
      await sleep(700);
      const sel = await driver.executeScript('return document.querySelector(\'#modes button[aria-checked="true"]\').dataset.mode');
      await driver.switchTo().window(extTab);
      const stored = (await getSites())["en.wikipedia.org"] ?? null;
      await driver.switchTo().window(wiki);
      const a = await attr();
      results.push({ step: `this site: ${mode}`, selected: sel, stored, wiki: a });
      return { sel, stored, a };
    };
    let r = await pick("off");
    check(r.sel === "off" && r.stored === "off" && r.a === "off", `site Off: ${JSON.stringify(r)}`);
    r = await pick("invert");
    check(r.stored === "invert" && r.a === "invert", `site Invert: ${JSON.stringify(r)}`);
    await shot("wiki-invert");
    r = await pick("dark");
    check(r.stored === "dark" && r.a === "dark", `site Dark: ${JSON.stringify(r)}`);
    await driver.switchTo().window(popup);
    writeFileSync(path.join(shots, "ff-popup-site-dark.png"), await (await driver.findElement(By.css("body"))).takeScreenshot(), "base64");

    // Global off: the override keeps wiki dark.
    await driver.findElement(By.css("label.row:has(#global)")).click();
    await sleep(700);
    await driver.switchTo().window(wiki);
    check((await attr()) === "dark", "global off, site override Dark still dark");
    r = await pick("auto");
    check(r.stored === null && r.a === "off", `site Auto with global off: ${JSON.stringify(r)}`);

    // Options page lists an override and removes it.
    await pick("invert");
    await driver.switchTo().newWindow("tab");
    await driver.get(`${BASE}/options.html`);
    await sleep(500);
    const rows = await driver.executeScript("return [...document.querySelectorAll('#list tr')].map((t) => t.innerText.replace(/\\s+/g, ' ').trim())");
    const ol = await driver.executeScript("const b = document.body.getBoundingClientRect(); return { width: Math.round(b.width), font: getComputedStyle(document.body).fontFamily, siteFont: getComputedStyle(document.querySelector('td.site')).fontFamily }");
    results.push({ step: "options", rows, ...ol });
    console.log(" ", JSON.stringify({ rows, ...ol }));
    check(rows.length === 1 && rows[0].startsWith("en.wikipedia.org"), `options lists the override: ${rows}`);
    await shot("options");
    await driver.findElement(By.css("button.remove")).click();
    await sleep(700);
    await driver.switchTo().window(extTab);
    check(!("en.wikipedia.org" in (await getSites())), "Remove on options page clears the override");

    // The gear opens the options page in a new tab.
    await driver.switchTo().window(popup);
    const before = (await driver.getAllWindowHandles()).length;
    await driver.findElement(By.css("#options")).click();
    await sleep(1000);
    const handles = await driver.getAllWindowHandles();
    check(handles.length === before + 1, "gear opens a new tab");
    if (handles.length > before) {
      await driver.switchTo().window(handles[handles.length - 1]);
      const url = await driver.getCurrentUrl();
      check(url.endsWith("/options.html"), `gear tab is ${url.replace(BASE, "")}`);
    }

    // Without ?host the popup looks at its own tab, a moz-extension:// page: blocked note.
    await driver.switchTo().newWindow("tab");
    await driver.get(`${BASE}/popup.html`);
    await sleep(600);
    const note = await driver.executeScript('const s = document.getElementById("status"); return s.hidden ? null : s.textContent');
    results.push({ step: "popup blocked page", note });
    check(Boolean(note), `blocked-page note: ${note}`);
    writeFileSync(path.join(shots, "ff-popup-blocked.png"), await (await driver.findElement(By.css("body"))).takeScreenshot(), "base64");
  }

  // ---- first paint: the style is in before the page first paints -----------------
  // Firefox answers the content script's storage read later than Chrome, so the Firefox
  // build registers early stylesheets (firefox/background.js) that Firefox puts in at
  // document_start. Proof on local pages (fast, then cached): a script at the top of <head>
  // runs before the first paint and reads the root filter there, then on each of the next
  // 30 frames. Every frame must show the final look: dark pages never white, sites set to
  // Off (or known dark) never dark. *.localhost is loopback in Firefox, one host per case.
  if (want("flash")) {
    console.log("flash");
    const server = createServer((req, res) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "max-age=3600" });
      // known.localhost is a dark site, so content.js keeps it in its known-dark list.
      const style = req.headers.host.startsWith("known.") ? "<style>html, body { background: #111; color: #eee; }</style>" : "";
      res.end(`<!doctype html><html><head><script>
        const f = () => getComputedStyle(document.documentElement).filter;
        window.__probe = { head: f(), frames: [] };
        let n = 0;
        const tick = () => { window.__probe.frames.push(f()); if (++n < 30) requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
      </script>${style}<title>probe</title></head><body><h1>Probe</h1><p>${"Some text. ".repeat(200)}</p></body></html>`);
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;
    const DARK = "invert(0.9) hue-rotate(180deg)";
    const INVERT = "invert(1) hue-rotate(180deg)";
    const CASES = [
      { name: "dark (global on)", host: "dark.localhost", settings: { enabled: true, sites: { "off.localhost": "off", "invert.localhost": "invert" } }, darkHosts: { "known.localhost": 1 }, want: DARK, dusk: "dark" },
      { name: "site Off", host: "off.localhost", want: "none", dusk: "off" },
      { name: "site Invert", host: "invert.localhost", want: INVERT, dusk: "invert" },
      { name: "known dark host", host: "known.localhost", want: "none", dusk: "off" },
      { name: "site Dark (global off)", host: "darkset.localhost", settings: { enabled: false, sites: { "darkset.localhost": "dark" } }, darkHosts: {}, want: DARK, dusk: "dark" },
      { name: "global off", host: "plain.localhost", want: "none", dusk: "off" },
    ];
    // The registrations the background page keeps, read from the extension tab.
    const registered = () => driver.executeAsyncScript("const d = arguments[arguments.length - 1]; chrome.scripting.getRegisteredContentScripts().then((r) => d(r.map((s) => ({ id: s.id, matches: s.matches, exclude: s.excludeMatches }))));");
    const setDarkHosts = (h) => driver.executeAsyncScript("const d = arguments[arguments.length - 1]; chrome.storage.local.set({ darkHosts: arguments[0] }).then(() => d(true));", h);
    let page = null;
    for (const c of CASES) {
      if (c.settings) {
        await driver.switchTo().window(extTab);
        await clearAll();
        await setSettings(c.settings);
        await setDarkHosts(c.darkHosts);
        await sleep(800);
        const reg = await registered();
        results.push({ step: `registered for ${c.name}`, reg });
        console.log("  registered", JSON.stringify(reg));
        if (!page) {
          await driver.switchTo().newWindow("tab");
          page = await driver.getWindowHandle();
        }
        await driver.switchTo().window(page);
      }
      // 5 new pages, then the same 5 again from the cache.
      let late = 0;
      const seen = [];
      for (let i = 0; i < 10; i++) {
        await driver.get(`http://${c.host}:${port}/p${i % 5}`);
        await sleep(400);
        const p = await driver.executeScript(`return { ...window.__probe, dusk: document.documentElement.getAttribute("data-dusk"),
          fcp: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? -1),
          applied: Math.round(performance.getEntriesByName("dusk-applied")[0]?.startTime ?? -1) }`);
        const bad = [p.head, ...p.frames].filter((f) => f !== c.want);
        if (bad.length || p.dusk !== c.dusk) late++;
        seen.push({ head: p.head, frames: p.frames.length, bad: bad.length, dusk: p.dusk, fcp: p.fcp, contentJs: p.applied });
      }
      results.push({ step: `first paint: ${c.name}`, seen });
      check(late === 0, `first paint, ${c.name}: ${10 - late}/10 loads show "${c.want}" from <head> on, every frame (content.js after first paint in ${seen.filter((s) => s.contentJs > s.fcp && s.fcp >= 0).length}/10)`);
    }

    // Live switching still belongs to content.js: a page that started with the early sheet
    // follows the popup to Off and back, and only one filter is ever on the root.
    await driver.switchTo().window(extTab);
    await clearAll();
    await setSettings({ enabled: true, sites: {} });
    await sleep(800);
    await driver.switchTo().window(page);
    await driver.get(`http://live.localhost:${port}/p0`);
    await sleep(800);
    const rootFilter = () => driver.executeScript('return [document.documentElement.getAttribute("data-dusk"), getComputedStyle(document.documentElement).filter]');
    const live = [await rootFilter()];
    for (const mode of ["off", "invert", "dark"]) {
      await driver.switchTo().window(extTab);
      await setSettings({ sites: { "live.localhost": mode } });
      await driver.switchTo().window(page);
      await sleep(700);
      live.push(await rootFilter());
    }
    results.push({ step: "live switch after early sheet", live });
    check(JSON.stringify(live) === JSON.stringify([["dark", DARK], ["off", "none"], ["invert", INVERT], ["dark", DARK]]), `live switch after early sheet: ${JSON.stringify(live)}`);

    // Real sites: the early sheet is on the page on every load (it shows again when
    // data-dusk is taken away), fresh and cached; content.js's own timing is reported.
    const REAL = [
      { url: "https://en.wikipedia.org/wiki/Sun", want: "invert(0.9)" },
      { url: "https://example.com/", want: "invert(0.9)" },
      { url: "https://docs.google.com/document/d/195j9eDD3ccgjQRttHhJPymLJUCOUjs-jmwTrekvdjFE/edit", want: "invert(0.93)", n: 2, wait: 3000 },
    ];
    await driver.switchTo().window(extTab);
    await clearAll();
    await setSettings({ enabled: true, sites: {} });
    await sleep(800);
    await driver.switchTo().window(page);
    for (const r of REAL) {
      const n = r.n || 10;
      let ok = 0;
      let lateJs = 0;
      for (let i = 0; i < n; i++) {
        await driver.get(r.url);
        await sleep(r.wait || 800);
        const t = await driver.executeScript(`
          const mark = performance.getEntriesByName("dusk-applied")[0];
          const fcp = performance.getEntriesByName("first-contentful-paint")[0];
          const root = document.documentElement;
          const dusk = root.getAttribute("data-dusk");
          root.removeAttribute("data-dusk");
          const early = getComputedStyle(root).filter;
          root.setAttribute("data-dusk", dusk);
          return { applied: mark && Math.round(mark.startTime), fcp: fcp && Math.round(fcp.startTime), dusk, early };`);
        if (t.dusk === "dark" && t.early.startsWith(r.want)) ok++;
        if (t.fcp !== undefined && !(t.applied <= t.fcp)) lateJs++;
        results.push({ step: "early sheet " + r.url, ...t });
      }
      check(ok === n, `early sheet on ${new URL(r.url).host}: ${ok}/${n} loads (content.js alone after first paint in ${lateJs}/${n})`);
    }
    server.close();
  }

  // ---- nothing reached Windows audio ---------------------------------------------
  audio("end of run");
} finally {
  await driver.quit();
  rmSync(profile, { recursive: true, force: true });
}

console.log("\nRESULTS", JSON.stringify(results, null, 1));
if (warns.length) console.log(`WARNINGS ${warns.length}:\n- ${warns.join("\n- ")}`);
console.log(fails.length ? `FAILED ${fails.length}:\n- ${fails.join("\n- ")}` : "ALL PASSED");
process.exitCode = fails.length ? 1 : 0;
