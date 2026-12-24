// The deck finder's event and shortcut label, on their own so a button that opens it doesn't load it.

/** Other parts of the app (a search button, a menu) can open it with this event. */
export const DECK_FINDER_EVENT = "etude:deck-finder";
/** `q` starts the box with that text (">" opens straight into the commands). */
export const openDeckFinder = (q?: string) => window.dispatchEvent(new CustomEvent(DECK_FINDER_EVENT, { detail: typeof q === "string" ? q : undefined }));

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const FINDER_KEY = mac ? "⌘K" : "Ctrl+K";
