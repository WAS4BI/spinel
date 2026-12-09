// Popup: global switch and the mode for this site (Auto means no override).
// For testing it can be opened as a tab with ?host=example.com (no active-tab lookup then).
(async () => {
  const $ = (id) => document.getElementById(id);
  const globalSw = $("global");
  const modes = $("modes");
  const statusEl = $("status");
  const grayRow = $("grayRow");
  const graySw = $("grayText");

  let host = new URLSearchParams(location.search).get("host");
  let supported = true;

  if (!host) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    try {
      const url = new URL(tab.url);
      supported = /^(https?|file):$/.test(url.protocol);
      host = url.protocol === "file:" ? "" : url.hostname;
    } catch (_) {
      supported = false;
    }
  }
  const key = DUSK.hostKey(host);
  $("host").textContent = supported ? key || "local file" : "this page";

  async function render() {
    const settings = await DUSK.load();
    const mode = settings.sites[key] || "auto";
    globalSw.checked = settings.enabled;
    grayRow.hidden = key !== "docs.google.com";
    graySw.checked = settings.docsGrayText;
    modes.dataset.mode = mode;
    modes.classList.toggle("disabled", !supported);
    for (const b of modes.querySelectorAll("button")) {
      b.setAttribute("aria-checked", String(b.dataset.mode === mode));
      b.disabled = !supported;
    }

    // Only shown where Chrome blocks extensions, so the controls don't look broken.
    statusEl.hidden = supported;
    if (!supported) statusEl.textContent = "Chrome doesn't let extensions change this page.";

    // Place the pill without sliding on open; slide on later changes.
    if (!modes.classList.contains("animate")) {
      void modes.offsetWidth;
      modes.classList.add("animate");
    }
  }

  globalSw.addEventListener("change", async () => {
    await chrome.storage.sync.set({ enabled: globalSw.checked });
  });

  graySw.addEventListener("change", async () => {
    await chrome.storage.sync.set({ docsGrayText: graySw.checked });
  });

  modes.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-mode]");
    if (!b) return;
    // Move the pill now; storage confirms it a moment later.
    modes.dataset.mode = b.dataset.mode;
    for (const o of modes.querySelectorAll("button")) o.setAttribute("aria-checked", String(o === b));
    await DUSK.setSite(key, b.dataset.mode === "auto" ? null : b.dataset.mode);
  });

  chrome.storage.onChanged.addListener((_c, area) => {
    if (area === "sync") setTimeout(render, 50);
  });

  render();
})();
