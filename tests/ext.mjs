// Spinel has no service worker, so tests find its id on chrome://extensions and use an
// extension page (options.html) to read and write chrome.storage.
export async function extPage(ctx) {
  const page = await ctx.newPage();
  await page.goto("chrome://extensions");
  const id = await page.evaluate(async () => {
    const all = await chrome.developerPrivate.getExtensionsInfo();
    return all.find((e) => e.name.startsWith("Spinel")).id;
  });
  await page.goto(`chrome-extension://${id}/options.html`);
  return { id, page };
}
