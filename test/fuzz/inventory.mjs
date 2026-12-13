// This function runs inside the page. Use the same keys for navigation and isolated controls.
export function inventory(root) {
  const selector = 'button,a[href],input,textarea,select,[role=button],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=treeitem],[role=switch],[role=checkbox],[role=option],[contenteditable=true]';
  const counts = new Map();
  const controls = [];
  for (const el of root.querySelectorAll(selector)) {
    if (el.closest("[inert],[aria-hidden=true]") || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (!el.getClientRects().length) continue;
    const label = el.getAttribute("aria-label") || el.title || el.innerText?.trim().slice(0, 90) || el.placeholder || el.name || el.tagName;
    const kind = el.getAttribute("role") || el.tagName;
    const id = JSON.stringify([kind, label]);
    const index = counts.get(id) ?? 0;
    counts.set(id, index + 1);
    const key = JSON.stringify([kind, label, index]);
    const excluded = el.closest(':disabled,[aria-disabled=true]') ? "disabled"
      : el.matches('input[type=file]') || (el.matches("a") && el.origin !== location.origin) ? "external" : null;
    controls.push({ key, kind, label, index, excluded });
    el.dataset.qaControl = String(controls.length - 1);
  }
  return controls;
}
