// Lightweight Ask Etude open-state hook and corner launcher button so App.tsx doesn't pull
// the full agent-panel.tsx + CodeMirror + KaTeX bundle until the user opens Ask.
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AgentAvatar } from "@/components/agent-avatar";
import { Logo } from "@/components/logo";
import { PointMenu } from "@/components/point-menu";
import { useAgentReadiness } from "@/lib/agent";
import { api } from "@/lib/api";
import { AGENT_SHORTCUT, ASK_EVENT, ASK_PREFILL_EVENT, OPEN_EVENT, OPEN_KEY, WIDTH_KEY } from "@/lib/agent-events";
import { MINIMI_PROFILE_ID, type ProfileView } from "@/lib/agent-profiles";
import { useFunMode } from "@/lib/fun";
import { useI18n } from "@/lib/i18n";
import { preloadAgentPanel } from "@/lib/lazy-pages";
import { setMinimiHidden } from "@/lib/minimi-hidden";
import { prefersReducedMotion, type PresenceProps } from "@/lib/motion-presence";
import { appPath } from "@/lib/router";
import { track, trackEvent } from "@/lib/telemetry";
import { cn } from "@/lib/utils";
import { isEtudexPath } from "@/lib/workbench-nav";

/** The device-local hide is independent: the context menu can undo that, not an AI policy choice. */
export function useAgentLauncher(profile: string) {
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    let request = 0;
    const load = (event?: Event) => {
      const id = ++request;
      if (event && event.type !== "focus") setWanted(false);
      void api.settings({ fresh: !!event }).then(
        (s) => { if (id === request) setWanted(s.ai.assistantEnabled !== false && s.ai.floatingAsk !== false); },
        () => { if (id === request) setWanted(false); },
      );
    };
    load();
    window.addEventListener("focus", load);
    window.addEventListener("etude:ai-settings-changed", load);
    return () => {
      request++;
      window.removeEventListener("focus", load);
      window.removeEventListener("etude:ai-settings-changed", load);
    };
  }, []);
  return useAgentReadiness(wanted ? { profile } : null).status === "ready";
}

/**
 * Open state and width, shared by the launcher, the panel and the layout. `mini` is Minimi's small chat beside him
 * (Fun mode, desktop and iPad); `preferMini` says when ⌘J should open that one instead of the side panel.
 */
export function useAgentPanel(preferMini: () => boolean = () => false, canOpen: () => boolean = () => true) {
  const [open, setOpenRaw] = useState(() => localStorage.getItem(OPEN_KEY) === "1");
  const [mini, setMini] = useState(false);
  const openNow = useRef(open);
  openNow.current = open;
  const prefer = useRef(preferMini);
  prefer.current = preferMini;
  const allowed = useRef(canOpen);
  allowed.current = canOpen;
  const setOpen = useCallback((v: boolean | ((o: boolean) => boolean)) => {
    setOpenRaw((o) => {
      const next = typeof v === "function" ? v(o) : v;
      if (next) setMini(false);
      return next;
    });
  }, []);
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(WIDTH_KEY));
    // 400 was the old default; the panel now opens at 428.
    return Math.max(280, !saved || saved === 400 ? 428 : saved);
  });
  useEffect(() => localStorage.setItem(OPEN_KEY, open ? "1" : "0"), [open]);
  useEffect(() => {
    if (open) {
      track("ask.open");
      trackEvent("ask.open");
    }
  }, [open]);
  useEffect(() => localStorage.setItem(WIDTH_KEY, String(width)), [width]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "j") {
        // Inside full-screen Etudex (/agents), the redundant right sidebar is suppressed; never mutate agent.open invisibly.
        if (isEtudexPath(appPath()) || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
        if ((e.target as HTMLElement | null)?.closest?.(".excalidraw")) return;
        if (document.querySelector("[role=dialog], [role=alertdialog]")) return;
        if (openNow.current) {
          e.preventDefault();
          setOpen(false);
          return;
        }
        if (!allowed.current()) return;
        e.preventDefault();
        if (prefer.current()) setMini((m) => !m);
        else setOpen(true);
      }
    };
    window.addEventListener("keydown", h);
    const ask = () => setOpen(true);
    window.addEventListener(ASK_EVENT, ask);
    window.addEventListener(ASK_PREFILL_EVENT, ask);
    window.addEventListener(OPEN_EVENT, ask);
    return () => {
      window.removeEventListener("keydown", h);
      window.removeEventListener(ASK_EVENT, ask);
      window.removeEventListener(ASK_PREFILL_EVENT, ask);
      window.removeEventListener(OPEN_EVENT, ask);
    };
  }, []);
  return { open, setOpen, mini, setMini, width, setWidth };
}

/** The round button in the corner: flat avatar (or Etude mark) with a detached flat label sliding out to its left on hover/focus. */
export function AgentLauncher({ onOpen, profile, closing = false, animateEnter = false, presenceProps }: { onOpen(): void; profile?: ProfileView; closing?: boolean; animateEnter?: boolean; presenceProps?: PresenceProps }) {
  const { t } = useI18n();
  const fun = useFunMode();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const other = profile && !(profile.id === MINIMI_PROFILE_ID && !fun) ? profile : null;
  const targetName = other ? other.name : "Etude";
  // Right-click opens a menu to hide it on this device (same flag as Minimi); right-clicking an empty spot brings it back.
  const hide = () => {
    setMinimiHidden(true);
    toast(t("agent.launcher.hiddenToast"), {
      description: t("agent.launcher.hiddenToastDesc", { shortcut: AGENT_SHORTCUT }),
      action: { label: t("agent.action.undo"), onClick: () => setMinimiHidden(false) },
    });
  };
  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY });
  };
  return (
    <>
      <div
        className={cn(
          "pointer-events-none fixed right-5 bottom-5 z-30 flex flex-row-reverse items-center gap-2.5 phone:right-3 phone:bottom-[calc(var(--tabbar-h)+0.5rem)]",
          closing ? "agent-launcher-exit" : animateEnter && !prefersReducedMotion() ? "agent-launcher-enter" : undefined,
        )}
        {...presenceProps}
      >
        <button
          type="button"
          onClick={onOpen}
          onPointerEnter={preloadAgentPanel}
          onFocus={preloadAgentPanel}
          onContextMenu={onContextMenu}
          disabled={closing}
          aria-label={t("agent.launcher.askWithShortcutAria", { name: targetName, shortcut: AGENT_SHORTCUT })}
          data-agent-launcher
          className={cn(
            "peer grid size-[56px] shrink-0 cursor-pointer place-items-center overflow-hidden rounded-full bg-card ring-2 ring-primary transition-[transform,filter] duration-150 outline-ring hover:brightness-105 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-4 motion-reduce:transition-none",
            closing ? "pointer-events-none" : "pointer-events-auto",
          )}
        >
          {other && other.avatar !== "minimi" ? <AgentAvatar profile={other} size={56} className="!shadow-none" /> : <Logo className="size-[30px]" />}
        </button>
        <span
          aria-hidden="true"
          className="pointer-events-none inline-flex h-[36px] translate-x-1.5 items-center rounded-[10px] border border-border bg-card px-3.5 text-[13.5px] font-medium tracking-[-0.01em] whitespace-nowrap text-foreground opacity-0 transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.25,0.8,0.25,1)] peer-hover:translate-x-0 peer-hover:opacity-100 peer-focus-visible:translate-x-0 peer-focus-visible:opacity-100 phone:hidden motion-reduce:transition-none"
        >
          {t("agent.askName", { name: targetName })}
          <kbd className="ml-2.5 !font-sans !text-[12px] font-medium text-muted-foreground">{AGENT_SHORTCUT}</kbd>
        </span>
      </div>
      <PointMenu
        open={Boolean(menu)}
        x={menu?.x ?? 0}
        y={menu?.y ?? 0}
        items={[{ label: t("shell.context.hideAskButton"), onSelect: hide }]}
        onClose={() => setMenu(null)}
      />
    </>
  );
}
