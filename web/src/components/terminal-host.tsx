import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { jsonFetch } from "@/lib/http";
import { t } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { windowStore } from "@/lib/window-store";
import type { TerminalPanel } from "./terminal-panel";

type Mode = "floating" | "sidebar";
interface Controls {
  docked: boolean;
  slot(el: HTMLDivElement | null): void;
  toggle(mode: Mode, fresh?: boolean): void;
}
const Context = createContext<Controls | null>(null);
export const useTerminal = () => useContext(Context);
const key = "etude.terminal.mode";

export function TerminalHost({ enabled, active, children }: { enabled: boolean; active: boolean; children: ReactNode }) {
  const [available, setAvailable] = useState(false);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [fresh, setFresh] = useState(false);
  const [restoring, restore] = useState(false);
  const [Panel, setPanel] = useState<typeof TerminalPanel>();
  const visible = mode === "floating" || (mode === "sidebar" && active && !!slot);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void jsonFetch<{ available: boolean }>("GET", "/api/terminal/available", undefined, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted || !data?.available) return;
        setAvailable(true);
        const last = windowStore.get(key);
        if (last === "floating" || last === "sidebar") {
          restore(true);
          setMode(last);
        }
      }, () => { if (!controller.signal.aborted) setAvailable(false); });
    return () => controller.abort();
  }, [enabled]);

  function place(next: Mode | null) {
    setMode(next);
    windowStore.set(key, next ?? "");
  }

  const toggle = useCallback((next: Mode, create = false) => {
    restore(false);
    setFresh(create);
    place(!create && mode === next && visible ? null : next);
  }, [mode, visible]);

  useEffect(() => {
    if (!enabled || !available) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || e.isComposing || e.repeat || (e.code !== "Backquote" && e.key !== "`")) return;
      e.preventDefault();
      e.stopPropagation();
      toggle("floating");
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [available, enabled, toggle]);

  useEffect(() => {
    if (!visible || Panel) return;
    let cancelled = false;
    void import("./terminal-panel").then((mod) => {
      if (!cancelled) setPanel(() => mod.TerminalPanel);
    }, () => {
      if (!cancelled) {
        place(null);
        toast.error(t("terminal.failed"));
      }
    });
    return () => { cancelled = true; };
  }, [visible, Panel]);

  const controls = useMemo(() => enabled && available ? { docked: mode === "sidebar", slot: setSlot, toggle } : null,
    [enabled, available, mode, toggle]);
  return (
    <Context.Provider value={controls}>
      {children}
      {controls && Panel && mode && (
        <Panel mode={mode} target={mode === "sidebar" ? active ? slot : null : document.body}
          restoring={restoring} fresh={fresh} consumed={() => setFresh(false)} hide={() => place(null)}
          move={() => {
            place(mode === "sidebar" ? "floating" : "sidebar");
            if (mode === "floating" && !active) navigate("/agents", { top: true });
          }} />
      )}
    </Context.Provider>
  );
}
