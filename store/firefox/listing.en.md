# Firefox Add-ons (AMO) listing (en)

The English listing is the default one on AMO. Category, screenshots, privacy policy and reviewer notes are at the end of this file and don't change by language. AMO takes the name from the add-on's manifest (`extName` in `_locales`); names here match the Firefox build, which shortens de, es, fr, pt_BR and ru to AMO's 50-character limit (see `tests/pack.mjs`).

**Name:** Spinel: Dark Mode for Google Docs & All Sites

**Summary (250 chars max):**
Dark mode for Google Docs, Sheets, Slides and every other website. The document itself goes dark, with a setting for each site.

## Description

Spinel is a dark mode for every website, and it works where most of them don't: inside Google Docs, Sheets and Slides.

GOOGLE DOCS, SHEETS AND SLIDES
- The document itself goes dark, not just the toolbar: black page, white text, dim gridlines.
- Pictures in your documents keep their real colors.
- Spreadsheet text stays sharp, without colored fringes.
- Only your view changes. People you share a file with see it as usual.

EVERY OTHER WEBSITE
- One switch turns the whole web dark.
- Photos and videos keep their real colors.
- Sites that already have a dark theme are detected and left alone.
- No white flash while a page loads.
- Changes show up right away in your open tabs, no reload.

YOUR RULES, SITE BY SITE
- Auto: follows the main switch.
- Off: leaves the site as it is.
- Dark: always dark.
- Invert: flips all the colors, for the odd site that needs it.

Good for reading at night, long writing sessions, and eyes that are tired of white pages.

PRIVATE
- No account, no ads, no tracking, no network requests.
- Your settings are saved in Firefox and sync only through your own Firefox account, if you use Sync.
- Firefox doesn't run add-ons in private windows unless you allow it: to use Spinel there, turn on "Run in Private Windows" on Spinel's page in Add-ons and themes.
- Source code: https://github.com/WAS4BI/spinel

Like Spinel? Buy me a coffee: https://ko-fi.com/K3B428Z3ZF

Also available for Chrome: https://chromewebstore.google.com/detail/spinel-dark-mode-for-goog/phohgcgapnggmiffjfilmnokhmgepljo

## Not language-specific

**Category:** Appearance

**Tags:** dark mode, google docs, accessibility

<!-- When Peridot is on AMO, add back at the end of each description: "Another extension from me: Peridot, volume control for each tab: <Peridot AMO link>" (translated in each listing.<l>.md). -->

**Support site:** https://github.com/WAS4BI/spinel/issues

**Screenshots:** the same as the Chrome listing (`store/screenshots/`, 1280x800, and the
translated sets in `store/screenshots/<code>/`). Spinel looks the same in Firefox; Firefox
shots are in `test-shots/ff-*.png` after `node tests/firefox.mjs` if new ones are wanted.

**Privacy policy:** PRIVACY.md in the repo. Spinel collects no data
(`data_collection_permissions: none` in the manifest).

## Notes to reviewer

- No build step, no minified code: the package is the source, as in
  https://github.com/WAS4BI/spinel. The Firefox zip is made by `tests/pack.mjs`, which
  rewrites manifest.json for Firefox, names Firefox instead of Chrome in one popup string,
  shortens five translated names to 50 characters, adds the Firefox-only `background.js`
  (`firefox/background.js` in the repo) and writes `early/*.css`, copies of the CSS rules in
  content.js limited to `html:not([data-dusk])`.
- `scripting` (Firefox only): `background.js` registers those stylesheets with
  `scripting.registerContentScripts` for the sites that will be dark, following the user's
  settings, so the page is styled before its first paint. It injects no scripts.
- No network requests, no remote code, no analytics.
- `docs-main.js` runs in the page's main world on docs.google.com only. It wraps
  CanvasRenderingContext2D.drawImage, createImageBitmap, HTMLCanvasElement.getContext and the
  canvas mozOpaque setter, so pictures keep their colors and text stays sharp when the document
  is darkened. It reads no document content.
- To test: open any public Google Doc or Sheet; Dark Mode is on by default.
