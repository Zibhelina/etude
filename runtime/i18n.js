// Localize text and attributes without giving translated strings access to HTML.
const slotsByElement = new WeakMap();

function paramsFor(el) {
  try {
    const params = JSON.parse(el.getAttribute("data-i18n-params") ?? "null");
    return params && typeof params === "object" && !Array.isArray(params) ? params : undefined;
  } catch { return undefined; }
}

export function applyCardI18n(root, translate) {
  if (!root || typeof translate !== "function") return;
  for (const el of root.querySelectorAll("[data-i18n-slots]")) {
    const key = el.getAttribute("data-i18n-slots");
    if (!key) continue;
    let slots = slotsByElement.get(el);
    if (!slots) {
      slots = new Map();
      for (const slot of el.querySelectorAll("[data-i18n-slot]")) {
        const name = slot.getAttribute("data-i18n-slot");
        if (name) slots.set(name, slot.cloneNode(true));
      }
      slotsByElement.set(el, slots);
    }
    const fallback = el.getAttribute("data-i18n-fallback") ?? el.textContent ?? "";
    const translated = translate(key, fallback);
    if (translated == null) continue;
    const parts = String(translated).split(/(\{[A-Za-z0-9_]+\})/g);
    const nodes = parts.map((part) => {
      const name = /^\{([A-Za-z0-9_]+)\}$/.exec(part)?.[1];
      const slot = name && slots.get(name);
      return slot ? slot.cloneNode(true) : el.ownerDocument.createTextNode(part);
    });
    el.replaceChildren(...nodes);
  }
  for (const el of root.querySelectorAll("[data-i18n]")) {
    const key = el.getAttribute("data-i18n");
    if (!key) continue;
    if (el.dataset.i18nFallback === undefined) el.dataset.i18nFallback = el.textContent ?? "";
    const translated = translate(key, el.dataset.i18nFallback, paramsFor(el));
    if (translated != null) el.textContent = translated;
  }
  const attrs = [
    ["data-i18n-title", "title"],
    ["data-i18n-aria-label", "aria-label"],
    ["data-i18n-placeholder", "placeholder"],
    ["data-i18n-alt", "alt"],
    ["data-i18n-msg", "data-msg"],
  ];
  for (const [dataAttr, targetAttr] of attrs) {
    for (const el of root.querySelectorAll(`[${dataAttr}]`)) {
      const key = el.getAttribute(dataAttr);
      if (!key) continue;
      const fbAttr = `${dataAttr}-fallback`;
      if (!el.hasAttribute(fbAttr)) el.setAttribute(fbAttr, el.getAttribute(targetAttr) ?? "");
      const translated = translate(key, el.getAttribute(fbAttr) ?? "", paramsFor(el));
      if (translated != null) el.setAttribute(targetAttr, translated);
    }
  }
}

