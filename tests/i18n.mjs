// Opens the popup and options page in each UI language (Chromium --lang=<code>), saves
// ../test-shots/i18n-<code>.png (popup on docs.google.com, so every row shows) plus
// i18n-<code>-blocked.png and i18n-<code>-options.png, and checks that no text is empty,
// still English, an unreplaced __MSG_/$PLACEHOLDER$, or wider than its box.
//   cd tests && node i18n.mjs            # all locales; or e.g. `node i18n.mjs es ja de`
import { chromium } from "playwright";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { extPage } from "./ext.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = path.join(root, "test-shots");
mkdirSync(shots, { recursive: true });
const locales = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(path.join(root, "_locales"));
const en = JSON.parse(readFileSync(path.join(root, "_locales/en/messages.json"), "utf8"));

// Runs in the page: every visible text node and labelled attribute, plus anything clipped.
function inspect() {
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode;
    const el = n.parentElement;
    if (!n.textContent.trim() || el.closest("[hidden], script, style")) continue;
    texts.push(n.textContent.trim());
  }
  for (const el of document.querySelectorAll("[title], [aria-label]")) {
    for (const a of ["title", "aria-label"]) if (el.hasAttribute(a)) texts.push(`${a}=${el.getAttribute(a)}`);
  }
  const empty = [...document.querySelectorAll("[data-i18n]")]
    .filter((el) => !el.closest("[hidden]") && el.tagName !== "TITLE" && !el.textContent.trim())
    .map((el) => el.dataset.i18n);
  const overflow = [...document.querySelectorAll("body *")]
    .filter((el) => !el.closest("[hidden], svg, .host") && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== "visible")
    .map((el) => `${el.tagName}.${el.className || el.id}: ${el.scrollWidth}>${el.clientWidth}`);
  // Mode buttons: the label in bold (as when selected) must fit with 2px to spare, since
  // other systems' fonts run a little wider (the CSS ellipsis is only a fallback).
  for (const b of document.querySelectorAll("#modes button")) {
    const s = document.createElement("span");
    s.style.cssText = "position:absolute;visibility:hidden;font-weight:600;white-space:nowrap";
    s.textContent = b.textContent;
    b.append(s);
    const w = s.getBoundingClientRect().width;
    s.remove();
    if (w > b.clientWidth - 2) overflow.push(`mode ${b.dataset.mode} bold text ${w.toFixed(1)}px in ${b.clientWidth}px`);
  }
  return {
    lang: document.documentElement.lang,
    title: document.title,
    texts,
    empty,
    overflow,
    pageWidth: document.documentElement.scrollWidth,
    viewport: innerWidth,
    height: document.documentElement.scrollHeight,
  };
}

let problems = 0;
for (const code of locales) {
  const msgs = JSON.parse(readFileSync(path.join(root, "_locales", code, "messages.json"), "utf8"));
  const profile = mkdtempSync(path.join(tmpdir(), "spinel-i18n-"));
  const lang = code.replace("_", "-");
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: !process.env.HEADED,
    locale: lang,
    args: ["--mute-audio", `--lang=${lang}`, `--disable-extensions-except=${root}`, `--load-extension=${root}`],
  });
  const { id, page: ext } = await extPage(ctx);
  const ui = await ext.evaluate(() => [chrome.i18n.getUILanguage(), chrome.i18n.getMessage("@@ui_locale")]);
  const name = await ext.evaluate(() => chrome.i18n.getMessage("extName"));
  await ext.evaluate(async () => {
    await chrome.storage.sync.clear();
    await chrome.storage.sync.set({ enabled: true, sites: { "docs.google.com": "dark" } });
  });

  const report = [];
  const check = async (label, page, file) => {
    const r = await page.evaluate(inspect);
    await page.screenshot({ path: path.join(shots, file), fullPage: true });
    const bad = [];
    for (const s of r.texts.concat(r.title)) if (/__MSG_|\$[A-Z]+\$/.test(s)) bad.push(`unreplaced: ${s}`);
    if (r.empty.length) bad.push(`empty: ${r.empty}`);
    if (r.overflow.length) bad.push(`overflow: ${r.overflow.join("; ")}`);
    if (r.pageWidth > r.viewport) bad.push(`page ${r.pageWidth}px wider than ${r.viewport}px`);
    if (r.lang !== msgs.langCode.message) bad.push(`lang=${r.lang}`);
    // Outside English, no key's English text may show (brand and "Auto" excepted).
    if (code !== "en") {
      const same = new Set(Object.keys(en).filter((k) => msgs[k].message === en[k].message).map((k) => en[k].message));
      for (const k of Object.keys(en)) {
        const e = en[k].message;
        if (same.has(e) || e.includes("$")) continue;
        if (r.texts.some((s) => s === e || s.endsWith("=" + e)) || r.title === e) bad.push(`still English: ${e}`);
      }
    }
    problems += bad.length;
    report.push({ view: label, file, height: r.height, texts: r.texts.length, problems: bad.length ? bad : "none" });
  };

  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 300, height: 400 });
  await popup.goto(`chrome-extension://${id}/popup.html?host=docs.google.com`);
  await popup.waitForTimeout(400);
  await check("popup docs", popup, `i18n-${code}.png`);

  const blocked = await ctx.newPage();
  await blocked.setViewportSize({ width: 300, height: 400 });
  await blocked.goto(`chrome-extension://${id}/popup.html`);
  await blocked.waitForTimeout(400);
  await check("popup blocked", blocked, `i18n-${code}-blocked.png`);

  const opts = await ctx.newPage();
  await opts.setViewportSize({ width: 800, height: 420 });
  await opts.goto(`chrome-extension://${id}/options.html`);
  await opts.waitForTimeout(300);
  await check("options", opts, `i18n-${code}-options.png`);
  await opts.click("button.remove");
  await opts.waitForTimeout(500);
  await check("options empty", opts, `i18n-${code}-options-empty.png`);

  console.log(`\n== ${code}: ui=${ui.join("/")} name="${name}"`);
  for (const r of report) console.log(" ", JSON.stringify(r));
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}
console.log(`\n${locales.length} locales, ${problems ? problems + " PROBLEMS" : "no problems"}`);
process.exit(problems ? 1 : 0);
