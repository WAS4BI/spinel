// Popup and options pages: fill text from _locales (chrome.i18n). Elements keep their English
// text in the HTML as a fallback; data-i18n sets the text, data-i18n-<attr> sets an attribute.
/* exported t */
function t(key, subs) {
  return chrome.i18n.getMessage(key, subs) || key;
}

document.documentElement.lang = t("langCode");
for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
for (const attr of ["title", "aria-label", "placeholder"]) {
  for (const el of document.querySelectorAll(`[data-i18n-${attr}]`)) {
    el.setAttribute(attr, t(el.getAttribute(`data-i18n-${attr}`)));
  }
}
