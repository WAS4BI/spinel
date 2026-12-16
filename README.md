# Spinel

Dark mode for every website and Google Docs. Spinel is a Chrome extension with one global
switch and per-site overrides. It also works on Google Docs, Sheets and Slides, which draw
the document on a canvas that ordinary CSS recoloring can't reach.

Spinel used to be called Dusk.

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/K3B428Z3ZF)

**Get it on the [Chrome Web Store](https://chromewebstore.google.com/detail/phohgcgapnggmiffjfilmnokhmgepljo).**

Plain JavaScript, Manifest V3, no build step.

## What it looks like

Google Docs and Google Sheets, which ordinary dark mode extensions can't reach:

![Google Docs in Dark mode, with an inserted picture in its real colors](store/screenshots/1-docs-dark.png)

![Google Sheets in Dark mode](store/screenshots/2-sheets-dark.png)

Wikipedia with Dark on. Photos keep their real colors:

![Wikipedia in Dark mode](store/screenshots/3-wikipedia-dark.png)

The popup, with a per-site override:

![The Spinel popup with a site override](store/screenshots/4-popup.png)

## Install from source (load unpacked)

For development, or to try changes before they reach the store:

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and pick this folder (the one with `manifest.json`).
3. Pin Spinel from the puzzle-piece menu so the gem icon stays in the toolbar.

Pages that were already open before installing need a reload once.

## Using it

The popup shows the current site and:

- **Dark Mode**: the global switch. On means every site is dark unless it has an override.
- **This site**: **Auto** follows the Dark Mode switch. **Off**, **Dark** or **Invert** give
  the site its own setting (an override), ignoring the global switch.
- On pages Chrome doesn't let extensions change (`chrome://` pages, the Web Store), a short note
  saying so.
- On `docs.google.com`: **Grayscale text in Docs** (see below).

Changes apply right away to every open tab of that site, without reloading.

The gear button (or the extension's Options) lists all overrides with a Remove button.

Settings are stored with `chrome.storage.sync`, so they follow your Chrome profile.

## Languages

Spinel follows Chrome's language: English, Spanish, Portuguese (Brazil), French, German,
Japanese, Russian and Simplified Chinese. The strings are in `_locales/<code>/messages.json`
(English in `_locales/en` has a note on each one); `i18n.js` fills the popup and options page
from them. The translated store texts are in `store/listing.<code>.md`.

## How the modes work

**Dark** (the default when the global switch is on)

- The whole page is inverted once at the root (`invert(0.9) hue-rotate(180deg)` on `<html>`).
  Inverting by 0.9 rather than 1 turns white into a soft #1a1a1a and black text into a soft
  light gray. The hue rotation keeps colors roughly the same hue (blue links stay blue).
- Photos and video are turned back with `invert(1) hue-rotate(180deg)`: `img`, `video`,
  `canvas`, `embed`, `object`, `<image>` inside SVG, iframes from YouTube, Vimeo, maps and
  Twitch, and elements whose CSS background is a picture at least 48x48 px (smaller ones are
  usually icon sprites, which look better inverted). Nested media are not flipped twice.
- SVG images are left inverted: they're usually logos, icons, diagrams and math in dark ink
  on a transparent background, which would disappear on a dark page.
- **Already-dark pages are left alone.** After the page loads (and again a bit later for
  sites that switch theme with JavaScript), Spinel samples the background color behind several
  points on the screen, ignoring points that land on a picture. If most are dark, it removes
  its filter. Hosts found dark are remembered so the next visit doesn't flash. A site
  override set to Dark skips this check and always darkens.
- No white flash: the content script runs at `document_start` and its style is in place
  before the first paint.

**Invert**: plain `invert(1) hue-rotate(180deg)` of the whole page, nothing turned back and no
already-dark check. For odd sites the Dark mode gets wrong, or to make a dark site light.

**Off**: nothing is changed.

### Google Docs, Sheets and Slides

On `docs.google.com` editors, Dark uses a slightly stronger inversion (`invert(0.93)`), so
the page and cells are near black with white text, gridlines dim, and the toolbar and menus
dark. The canvas is **not** turned back here, since the canvas is the document.

Two small scripts run in the page itself (`docs-main.js`) to make that work:

- **Pictures on the canvas.** Docs draws inserted images and charts onto the canvas, so the
  page inversion would make them negative. Spinel wraps `drawImage` so a picture (`<img>`,
  `<video>` or a bitmap decoded from an image file) is drawn pre-inverted while Dark is on;
  the page inversion then turns it back to its real colors. Canvas-to-canvas copies are left
  alone (Google uses those for text tiles).
- **Grayscale text in Docs** (on by default). Sheets draws its grid on an opaque canvas, where
  Chrome uses LCD (subpixel, ClearType-style) text smoothing. Inverted, the colored fringes
  swap sides and the text looks blurry with orange and blue edges. With this setting on, Spinel
  creates those canvases with transparency allowed, which makes Chrome use grayscale smoothing
  that inverts cleanly. In testing this took the colored pixels in Sheets text from about 70%
  to 0%. It's read when Google creates the canvas, so reload the tab after changing it.

Slides themselves keep their own colors when they're made of pictures (a photo background
stays a photo); text slides on a white background come out dark.

## Permissions

- `storage`: save the global switch and per-site overrides.
- `activeTab`: let the popup read the current tab's address, to know which site it's
  changing.
- Content script on all sites: needed to apply dark mode to any page you visit.
- `scripting` (Firefox only): register the early stylesheets described under Firefox.

Spinel doesn't collect, send or store any browsing data outside your own Chrome profile.

## Testing

`tests/` has a Playwright script that loads the extension into Playwright's own Chromium (not
your Chrome), takes before/after screenshots and checks the popup and overrides.

```sh
cd tests
npm install
npx playwright install chromium
node shots.mjs            # everything; or e.g. `node shots.mjs wikipedia override`
```

Screenshots go to `test-shots/` (ignored by git). `HEADED=1 node shots.mjs` shows the browser.

For the translations:

```sh
node locales.mjs          # store length limits, missing or empty strings, placeholders
node i18n.mjs             # popup and options page in each language (or e.g. `node i18n.mjs es ja`)
```

`i18n.mjs` starts Chromium with `--lang=<code>`, saves `test-shots/i18n-<code>*.png` and fails
on untranslated, empty or clipped text.

## Firefox

The same code runs in Firefox 128 and later. Only the package differs:

```sh
cd tests
node pack.mjs             # dist/spinel-<version>.zip (Chrome) and dist/spinel-<version>-firefox.zip
npx web-ext lint --source-dir ../dist/firefox
node firefox.mjs          # real Firefox, temporary profile, headless and muted
```

Firefox answers the content script's storage read a few milliseconds later than Chrome, enough
for a fast or cached page to paint once in white. So the Firefox build alone also has a
background page, `firefox/background.js`, that keeps stylesheets registered with
`scripting.registerContentScripts` in step with the settings: the dark sheet on every page that
will be dark (sites set to Off or Invert and hosts known to be dark left out), the Google editors'
sheet, and the invert sheet on sites set to Invert. Firefox puts them in at `document_start`
with no storage read. `pack.mjs` makes them (`early/*.css`) from the CSS in `content.js`, every
rule limited to `html:not([data-dusk])`, so they go quiet as soon as `content.js` sets that
attribute with its own style and everything after that (live switching, the already-dark check)
works as in Chrome. `firefox.mjs` checks on local pages, fresh and cached, that the look is
right from the top of `<head>` on, every frame, for dark, Off, Invert and known-dark sites.

`pack.mjs` writes the Firefox manifest (`options_ui` instead of `options_page`, the gecko id
`spinel@was4bi`, which must never change, `strict_min_version` 128 for the main-world script,
`data_collection_permissions: none`, the background page and the `scripting` permission it
needs), names Firefox in the popup's note on protected pages,
and shortens the translated names that are over AMO's 50 characters. The AMO listing texts are
in `store/firefox/`. To try it by hand: `about:debugging` > This Firefox > Load Temporary
Add-on, and pick `dist/firefox/manifest.json`.

In Firefox, Spinel doesn't run in private windows until you turn on "Run in Private Windows"
on its page in Add-ons and themes.

## Known gaps

- Emoji typed as text are inverted with the page (they look darker); image emoji are fine.
- Pages inside ordinary iframes are darkened together with their parent page; a dark page in
  an iframe on a light page is inverted to light.
- Full-screen video and modal dialogs are handled with CSS but weren't tested much.
- Google Docs pictures drawn before Dark was switched on stay as drawn until Docs redraws
  them (scroll, or reload).

## License

All rights reserved. The code is public so you can read and review it, but no permission is
granted to copy, modify or redistribute it. See [LICENSE](LICENSE).
