import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { pulseShellMotion } from "@/lib/shell-motion";
import { sidebarShortcut } from "@/lib/shortcut-blocked";
import { tabShortcut } from "@/lib/tab-keys";

/** Permanent desktop Studio Rail: visible as the 52 px rail or hidden completely. */
export type SidebarMode = "open" | "rail" | "none";
const MODE_KEY = "etude.sidebar.mode";
const readMode = (): SidebarMode => {
  const m = localStorage.getItem(MODE_KEY);
  return m === "none" ? "none" : "rail";
};
export function useSidebar() {
  const [mode, setMode] = useState<SidebarMode>(readMode);

  const set = useRef((_m: SidebarMode) => {});
  set.current = (m) => {
    const next: SidebarMode = m === "none" ? "none" : "rail";
    if (next !== shownRef.current) pulseShellMotion(220);
    localStorage.setItem(MODE_KEY, next);
    setMode(next);
  };
  const setStable = useCallback((m: SidebarMode) => set.current(m), []);
  const shown: SidebarMode = mode === "none" ? "none" : "rail";
  const shownRef = useRef<SidebarMode>(shown);
  shownRef.current = shown;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      // Ctrl+T / Ctrl+W belong to the Notebook's and Ask's tabs (even in a canvas); never let the window close.
      if (tabShortcut(e)) e.preventDefault();
      const action = sidebarShortcut(e);
      if (!action) return;
      e.preventDefault();
      if (action === "dismiss") toast.dismiss();
      else if (action === "toggle") set.current(shownRef.current === "none" ? "rail" : "none");
      else if (action === "rail") set.current("none");
      else set.current("rail");
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  return [shown, setStable] as const;
}
