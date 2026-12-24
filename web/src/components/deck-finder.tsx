// Ctrl/⌘K: a unified command palette over a blurred page that searches decks,
// Notebook pages, app commands, and plugin commands together — with scope filters (All / Decks / Pages / Commands)
// and ">" as a quick shorthand for Commands-only. Enter opens or runs, ⌘/Ctrl+Enter studies a deck, and Tab on a
// page (or a placeable command) lets you pick which pane it opens in.
// This part only listens for the shortcut and the event; the palette (deck-finder-panel.tsx) loads apart.
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useTerminal } from "@/components/terminal-host";
import { isPhone } from "@/lib/device";
import { t } from "@/lib/i18n";
import { LazyFinderPanel, loadFinderPanel } from "@/lib/lazy-pages";
import { appPath } from "@/lib/router";
import { DECK_FINDER_EVENT } from "@/lib/shell-events";
import { shortcutBlocked } from "@/lib/shortcut-blocked";

export { DECK_FINDER_EVENT, FINDER_KEY, openDeckFinder } from "@/lib/shell-events";

/** Mounted once by the app; listens for Ctrl/⌘K and the open event. */
export function DeckFinder({ enabled }: { enabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState("");
  const terminal = useTerminal();
  const capture = !!terminal && !enabled;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled || capture;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k")) return;
      // In a canvas Ctrl/⌘+K adds a link to a shape.
      if ((e.target as HTMLElement | null)?.closest?.(".excalidraw")) return;
      if (!isPhone() && appPath() === "/start" && shortcutBlocked(e)) return;
      // On terminal-capable desktops the palette also works in Study, Browse and Deck.
      if (!enabledRef.current || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (document.querySelector("[role=dialog]:not([data-deck-finder]), [role=alertdialog]")) return;
      e.preventDefault();
      setFirst("");
      setOpen((o) => !o);
    };
    const ev = (e: Event) => {
      if (!enabledRef.current) return;
      setFirst(((e as CustomEvent).detail as string | undefined) ?? "");
      setOpen(true);
    };
    window.addEventListener("keydown", h, capture);
    window.addEventListener(DECK_FINDER_EVENT, ev);
    return () => {
      window.removeEventListener("keydown", h, capture);
      window.removeEventListener(DECK_FINDER_EVENT, ev);
    };
  }, [capture]);
  useEffect(() => {
    if (!enabled && !capture) setOpen(false);
  }, [enabled, capture]);
  // Until the palette is there, what's typed is kept for its box instead of reaching the page behind it.
  useEffect(() => {
    if (!open || loadFinderPanel.value) return;
    let waiting = true;
    const type = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.key === "Escape") setOpen(false);
      else if (e.key === "Backspace") setFirst((s) => s.slice(0, -1));
      else if (e.key.length === 1) setFirst((s) => s + e.key);
      else if (e.key !== "Enter" && e.key !== "Tab") return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const stop = () => {
      waiting = false;
      window.removeEventListener("keydown", type, true);
    };
    window.addEventListener("keydown", type, true);
    loadFinderPanel().then(stop, () => {
      if (!waiting) return;
      stop();
      setOpen(false);
      toast.error(t("shell.errorBoundary.title"));
    });
    return stop;
  }, [open]);
  return open ? <LazyFinderPanel first={first} onClose={() => setOpen(false)} /> : null;
}
