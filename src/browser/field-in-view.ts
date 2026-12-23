// Whether a focused field shows above the on-screen keyboard (native-shell.ts scrolls it into view when not).

/** Room kept between a focused field and the top of the keyboard (or of the screen). */
const FIELD_GAP = 16;

/** Until the native resize, bottom bars need the remaining lift. The study field also needs
 * the keyboard's fixed top edge, since WebKit can move fixed elements before firing resize. */
export function updateKeyboardLift(win: Window & typeof globalThis, keyboardTop: number | null) {
  const root = win.document.documentElement;
  const height = win.innerHeight;
  const lift = keyboardTop === null ? 0 : Math.max(0, Math.round(height - keyboardTop));
  if (lift > 0) {
    const top = `${height - lift}px`;
    if (root.style.getPropertyValue("--keyboard-top") === top && root.style.getPropertyValue("--keyboard-lift") === `${lift}px`) return;
    root.style.setProperty("--keyboard-top", top);
    root.style.setProperty("--keyboard-lift", `${lift}px`);
    root.dataset.keyboardLift = "";
  } else {
    if (root.dataset.keyboardLift === undefined) return;
    root.style.removeProperty("--keyboard-top");
    root.style.removeProperty("--keyboard-lift");
    delete root.dataset.keyboardLift;
  }
  // KEYBOARD_LIFT_EVENT in web/src/lib/device.ts.
  win.dispatchEvent(new win.CustomEvent("etude:keyboard-lift", { detail: lift }));
}

/**
 * Whether `el` shows whole in the part of the page on screen (above the on-screen keyboard) with a little
 * room around it, and nothing fixed sits over it (a bar along the bottom of the page).
 */
export function fieldInView(el: Element, win: Window = window): boolean {
  const vv = win.visualViewport;
  const top = vv?.offsetTop ?? 0;
  const bottom = top + (vv?.height ?? win.innerHeight);
  const r = el.getBoundingClientRect();
  if (r.top < top + FIELD_GAP || r.bottom > bottom - FIELD_GAP) return false;
  const hit = win.document.elementFromPoint(r.left + Math.min(r.width / 2, 24), (r.top + r.bottom) / 2);
  return !hit || hit === el || el.contains(hit) || hit.contains(el);
}
