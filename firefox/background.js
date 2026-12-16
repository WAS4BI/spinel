// Firefox only (added by tests/pack.mjs; the Chrome build has no background script).
// Firefox answers the content script's storage read a few milliseconds later than Chrome,
// so a fast or cached page could paint once in white before content.js styles it.
// This keeps registered stylesheets in step with the settings, so Firefox puts the right
// style in at document_start, before the first paint, with no storage read:
//   early-dark   every page that will be dark (minus the Google editors)
//   early-docs   the Google editors, when docs.google.com will be dark
//   early-invert sites set to Invert
// The sheets only match while <html> has no data-dusk attribute. content.js sets that
// attribute when it applies its own style, so from then on it is in charge as before
// (live switching, already-dark detection); the early sheet goes quiet.

/* global DUSK */
const EDITORS = ["document", "spreadsheets", "presentation", "drawings"].map((p) => `https://docs.google.com/${p}/*`);
const IDS = ["early-dark", "early-docs", "early-invert"];
// Host keys come from location.hostname; anything else can't make a match pattern.
const VALID_HOST = /^(?:[a-z0-9-]+\.)*[a-z0-9-]+$|^\[[0-9a-f:.]+\]$/;

// A host key covers the host with and without "www." (see DUSK.hostKey).
const patterns = (keys) => keys.filter((k) => VALID_HOST.test(k)).flatMap((k) => [`*://${k}/*`, `*://www.${k}/*`]);

// What content.js will apply first on each page, as registrations.
function plan(settings, darkHosts) {
  const sites = Object.entries(settings.sites);
  const withMode = (m) => sites.filter(([, v]) => v === m).map(([k]) => k);
  const scripts = [];
  const add = (id, matches, excludeMatches) => {
    if (!matches.length) return;
    const s = { id, matches, css: [`early/${id.slice(6)}.css`], runAt: "document_start", allFrames: false, persistAcrossSessions: true };
    if (excludeMatches.length) s.excludeMatches = excludeMatches;
    scripts.push(s);
  };
  if (settings.enabled) {
    // Everything, minus sites set to Off or Invert, and hosts already known to be dark
    // (content.js leaves those alone unless the site is set to Dark).
    const keep = new Set(withMode("dark"));
    const darkKnown = Object.keys(darkHosts).filter((k) => !keep.has(k));
    // A host that can't be written as a pattern can't be left out: no early style at all.
    const skip = [...withMode("off"), ...withMode("invert"), ...darkKnown];
    if (skip.every((k) => VALID_HOST.test(k))) add("early-dark", ["<all_urls>"], [...EDITORS, ...patterns(skip)]);
  } else {
    add("early-dark", patterns(withMode("dark")), EDITORS);
  }
  if (DUSK.resolve(settings, "docs.google.com").mode === "dark") add("early-docs", EDITORS, []);
  add("early-invert", patterns(withMode("invert")), []);
  return scripts;
}

let queue = Promise.resolve();
function sync() {
  queue = queue.catch(() => {}).then(async () => {
    const [settings, { darkHosts = {} }] = await Promise.all([DUSK.load(), chrome.storage.local.get("darkHosts")]);
    const scripts = plan(settings, darkHosts);
    // Unregistering an id that isn't there fails the whole call, so ask first.
    const clear = async () => {
      const ids = (await chrome.scripting.getRegisteredContentScripts({ ids: IDS })).map((s) => s.id);
      if (ids.length) await chrome.scripting.unregisterContentScripts({ ids });
    };
    await clear();
    try {
      if (scripts.length) await chrome.scripting.registerContentScripts(scripts);
    } catch (e) {
      // Without the early sheets content.js still styles every page, only a bit later.
      console.warn("Spinel: early style not registered", e);
      await clear();
    }
  });
  return queue;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if ((area === "sync" && (changes.enabled || changes.sites)) || (area === "local" && changes.darkHosts)) sync();
});
chrome.runtime.onInstalled.addListener(() => sync());
chrome.runtime.onStartup.addListener(() => sync());
