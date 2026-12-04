// Ctrl/⌘+T opens a tab, Ctrl/⌘+W closes the one in front, and Ctrl/⌘+1…9 switches tabs (9 = last), wherever you are:
// the Ask panel's tabs when the focus (or the last click) is in the panel, otherwise the Notebook's. The app window
// would otherwise close or open a browser tab, so App swallows them everywhere.

let lastClick: Element | null = null;
if (typeof window !== "undefined") window.addEventListener("pointerdown", (e) => void (lastClick = e.target as Element), true);

export type TabShortcut = "new" | "close" | { pick: number };

export function tabShortcut(e: KeyboardEvent): TabShortcut | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return null;
  if (e.code === "KeyT") return "new";
  if (e.code === "KeyW") return "close";
  const m = /^Digit([1-9])$/.exec(e.code) ?? /^([1-9])$/.exec(e.key);
  return m ? { pick: Number(m[1]) } : null;
}

export function inAskPanel(): boolean {
  const a = document.activeElement;
  const el = a && a !== document.body ? a : lastClick;
  return !!el?.closest?.("[data-agent-panel]");
}
