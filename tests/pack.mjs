// Builds the store zips with only the extension files:
//   dist/spinel-<version>.zip          Chrome Web Store (the files as they are)
//   dist/spinel-<version>-firefox.zip  Firefox Add-ons (same files, manifest transformed)
// The unzipped Firefox build is left in dist/firefox/ for `web-ext lint` and the Firefox test.
// Uses the system tar (bsdtar on Windows 10+ and macOS writes zip with -a).
//   cd tests && node pack.mjs
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(path.join(root, "manifest.json"), "utf8"));
const { version } = manifest;
const files = [
  "manifest.json", "common.js", "content.js", "docs-main.js", "i18n.js",
  "options.html", "options.js", "popup.css", "popup.html", "popup.js",
  "icons/icon16.png", "icons/icon32.png", "icons/icon48.png", "icons/icon128.png",
  "_locales",
];
const dist = path.join(root, "dist");
const tar = process.platform === "win32" ? path.join(process.env.SystemRoot, "System32", "tar.exe") : "tar";

function zip(cwd, out) {
  rmSync(out, { force: true });
  execFileSync(tar, ["-a", "-c", "-f", out, ...files], { cwd });
  console.log("wrote", out);
  console.log(execFileSync(tar, ["-t", "-f", out]).toString().trim());
}

// Firefox (MV3, 128+): same code, a different manifest.
// - options_ui instead of options_page (Firefox ignores options_page); open_in_tab keeps
//   Chrome's behavior of a full tab.
// - gecko id is permanent: never change it, AMO ties the listing and updates to it.
// - 128 is the first Firefox with "world": "MAIN" content scripts (docs-main.js).
// - data_collection_permissions is required for new AMO add-ons; Spinel collects nothing.
export function firefoxManifest(m) {
  const f = structuredClone(m);
  if (f.options_page) {
    f.options_ui = { page: f.options_page, open_in_tab: true };
    delete f.options_page;
  }
  f.browser_specific_settings = {
    gecko: {
      id: "spinel@was4bi",
      strict_min_version: "128.0",
      data_collection_permissions: { required: ["none"] },
    },
  };
  return f;
}

// Shorter names for the locales whose Chrome name is over AMO's 50 characters.
const FIREFOX_NAMES = {
  de: "Spinel: Dunkelmodus für Google Docs & alle Seiten",
  es: "Spinel: modo oscuro para Google Docs y toda la web",
  fr: "Spinel\u00a0: mode sombre pour Google Docs et le Web",
  pt_BR: "Spinel: modo escuro para Google Docs e toda a web",
  ru: "Spinel: тёмная тема для Google Документов и сайтов",
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(dist, { recursive: true });
  zip(root, path.join(dist, `spinel-${version}.zip`));

  const ff = path.join(dist, "firefox");
  rmSync(ff, { recursive: true, force: true });
  for (const f of files) cpSync(path.join(root, f), path.join(ff, f), { recursive: true });
  writeFileSync(path.join(ff, "manifest.json"), JSON.stringify(firefoxManifest(manifest), null, 2) + "\n");
  for (const loc of readdirSync(path.join(ff, "_locales"))) {
    const file = path.join(ff, "_locales", loc, "messages.json");
    const msgs = JSON.parse(readFileSync(file, "utf8"));
    // The popup's note on pages the browser protects names the browser.
    if (!msgs.blocked || !msgs.blocked.message.includes("Chrome")) throw new Error(`${loc}: blocked message without "Chrome"`);
    msgs.blocked.message = msgs.blocked.message.replace("Chrome", "Firefox");
    // AMO refuses names over 50 characters, in every locale (the Web Store allows 75).
    if (FIREFOX_NAMES[loc]) msgs.extName.message = FIREFOX_NAMES[loc];
    if (msgs.extName.message.length > 50) throw new Error(`${loc}: extName over 50 characters for AMO`);
    writeFileSync(file, JSON.stringify(msgs, null, 2) + "\n");
  }
  zip(ff, path.join(dist, `spinel-${version}-firefox.zip`));
}
