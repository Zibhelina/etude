// Lightweight Ask Etude open-state hook and corner launcher button so App.tsx doesn't pull
// the full agent-panel.tsx + CodeMirror + KaTeX bundle until the user opens Ask.
import { shortcutBlocked } from "@/lib/shortcut-blocked";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import "@/components/phone-ask-context";
import { Logo } from "@/components/logo";
import { PointMenu } from "@/components/point-menu";
import { Slider } from "@/components/ui/slider";
import { useAgentReadiness } from "@/lib/agent";
import { api } from "@/lib/api";
import { onWindowWake } from "@/lib/focus-wake";
import { AGENT_SHORTCUT, ASK_EVENT, ASK_PREFILL_EVENT, OPEN_EVENT, OPEN_KEY, SIDE_KEY, WIDTH_KEY, type AgentPanelSide } from "@/lib/agent-events";
import {
  agentPanelPageKey,
  isAgentPanelOpenForPage,
  parseAgentPanelOpenState,
  resolveLegacyAgentPanelOpenState,
  serializeAgentPanelOpenState,
  setAgentPanelOpenForPage,
  type AgentPanelOpenState,
} from "@/lib/agent-panel-state";
import { MINIMI_PROFILE_ID, type ProfileView } from "@/lib/agent-profiles";
import { useFunMode } from "@/lib/fun";
import { useI18n } from "@/lib/i18n";
import { preloadAgentPanel } from "@/lib/lazy-pages";
import { setMinimiHidden } from "@/lib/minimi-hidden";
import {
  LAUNCHER_SIZE_PRESETS,
  launcherSizeIndex,
  setAgentLauncherSize,
  setAgentLauncherSizeIndex,
  useAgentLauncherSize,
} from "@/lib/agent-launcher-size";
import { prefersReducedMotion, type PresenceProps } from "@/lib/motion-presence";
import { isPhone } from "@/lib/device";
import { appPath, navigate } from "@/lib/router";
import { track, trackEvent } from "@/lib/telemetry";
import { cn } from "@/lib/utils";
import { isEtudexPath } from "@/lib/workbench-nav";

/** The device-local hide is independent: the context menu can undo that, not an AI policy choice. */
export function useAgentLauncher(profile: string) {
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    let request = 0;
    const load = (source?: Event | "focus") => {
      const id = ++request;
      if (source && source !== "focus" && source.type !== "focus") setWanted(false);
      void api.settings({ fresh: !!source }).then(
        (s) => { if (id === request) setWanted(s.ai.assistantEnabled !== false && s.ai.floatingAsk !== false); },
        () => { if (id === request) setWanted(false); },
      );
    };
    load();
    const offWake = onWindowWake(() => load("focus"), { cooldownMs: 1500 });
    window.addEventListener("etude:ai-settings-changed", load);
    return () => {
      request++;
      offWake();
      window.removeEventListener("etude:ai-settings-changed", load);
    };
  }, []);
  return useAgentReadiness(wanted ? { profile } : null).status === "ready";
}

/**
 * Open state (isolated per page) and shared width/side for the launcher, panel and layout. `mini` is Minimi's
 * small chat beside him (Fun mode, desktop and iPad); `preferMini` says when ⌘J should open that one instead of the side panel.
 */
export function useAgentPanel(
  path: string,
  preferMini: () => boolean = () => false,
  canOpen: () => boolean = () => true,
  opts?: { ready?: boolean },
) {
  const ready = opts?.ready ?? true;
  const pageKey = agentPanelPageKey(path);
  const [openState, setOpenState] = useState<AgentPanelOpenState>(() => {
    try {
      return parseAgentPanelOpenState(localStorage.getItem(OPEN_KEY));
    } catch {
      return { kind: "map", pages: {} };
    }
  });
  const open = isAgentPanelOpenForPage(openState, pageKey);
  const [mini, setMini] = useState(false);
  const openStateRef = useRef(openState);
  openStateRef.current = openState;
  const openNow = useRef(open);
  openNow.current = open;
  const pageKeyRef = useRef(pageKey);
  pageKeyRef.current = pageKey;
  const prefer = useRef(preferMini);
  prefer.current = preferMini;
  const allowed = useRef(canOpen);
  allowed.current = canOpen;
  const setOpen = useCallback((v: boolean | ((o: boolean) => boolean), targetPath?: string) => {
    const targetKey = agentPanelPageKey(targetPath ?? pageKeyRef.current);
    const prev = openStateRef.current;
    const wasOpen = isAgentPanelOpenForPage(prev, targetKey);
    const next = setAgentPanelOpenForPage(prev, targetKey, v);
    const nowOpen = isAgentPanelOpenForPage(next, targetKey);
    openStateRef.current = next;
    setOpenState(next);
    if (nowOpen) setMini(false);
    if (!wasOpen && nowOpen) {
      track("ask.open");
      trackEvent("ask.open");
    }
  }, []);
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(WIDTH_KEY));
    // 400 was the old default; the panel now opens at 428.
    return Math.max(280, !saved || saved === 400 ? 428 : saved);
  });
  const [side, setSide] = useState<AgentPanelSide>(() => (localStorage.getItem(SIDE_KEY) === "left" ? "left" : "right"));
  const toggleSide = useCallback(() => setSide((s) => (s === "right" ? "left" : "right")), []);
  useEffect(() => {
    if (!ready) return;
    if (openState.kind === "legacy-open") {
      const resolved = resolveLegacyAgentPanelOpenState(openState, pageKey);
      openStateRef.current = resolved;
      setOpenState(resolved);
      try {
        localStorage.setItem(OPEN_KEY, serializeAgentPanelOpenState(resolved.pages));
      } catch {}
      return;
    }
    try {
      localStorage.setItem(OPEN_KEY, serializeAgentPanelOpenState(openState.pages));
    } catch {}
  }, [ready, openState, pageKey]);
  const trackedInitial = useRef(false);
  useEffect(() => {
    if (!ready || trackedInitial.current) return;
    trackedInitial.current = true;
    if (open) {
      track("ask.open");
      trackEvent("ask.open");
    }
  }, [ready, open]);
  useEffect(() => localStorage.setItem(WIDTH_KEY, String(width)), [width]);
  useEffect(() => localStorage.setItem(SIDE_KEY, side), [side]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "j") {
        // Inside full-screen Etudex (/agents), the redundant right sidebar is suppressed; never mutate agent.open invisibly.
        if (isEtudexPath(appPath()) || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
        if ((e.target as HTMLElement | null)?.closest?.(".excalidraw")) return;
        if (!isPhone() && appPath() === "/start" && shortcutBlocked(e)) return;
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
    const ask = (e: Event) => {
      if (isPhone()) {
        navigate("/ask");
        return;
      }
      const detailPath = (e as CustomEvent<{ path?: string }>).detail?.path;
      setOpen(true, detailPath);
    };
    window.addEventListener(ASK_EVENT, ask);
    window.addEventListener(ASK_PREFILL_EVENT, ask);
    window.addEventListener(OPEN_EVENT, ask);
    return () => {
      window.removeEventListener("keydown", h);
      window.removeEventListener(ASK_EVENT, ask);
      window.removeEventListener(ASK_PREFILL_EVENT, ask);
      window.removeEventListener(OPEN_EVENT, ask);
    };
  }, [setOpen]);
  return { open, setOpen, mini, setMini, width, setWidth, side, setSide, toggleSide };
}

/** The round button in the corner: Etude's Oru mark with a detached flat label sliding out to its left on hover/focus. */
export function AgentLauncher({ onOpen, profile, closing = false, animateEnter = false, presenceProps }: { onOpen(): void; profile?: ProfileView; closing?: boolean; animateEnter?: boolean; presenceProps?: PresenceProps }) {
  const { t } = useI18n();
  const fun = useFunMode();
  const size = useAgentLauncherSize();
  const sizeIndex = launcherSizeIndex(size);
  const currentPreset = LAUNCHER_SIZE_PRESETS[sizeIndex];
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
          data-agent-launcher-size={size}
          style={{ width: size, height: size }}
          className={cn(
            "peer grid shrink-0 cursor-pointer place-items-center overflow-hidden rounded-full bg-card dark:bg-[color-mix(in_oklab,var(--card),var(--foreground)_4%)] transition-[width,height,transform,filter] duration-150 outline-muted-foreground hover:brightness-105 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-4 motion-reduce:transition-none",
            closing ? "pointer-events-none" : "pointer-events-auto",
          )}
        >
          <Logo className="size-[62%]" />
        </button>
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none inline-flex h-[36px] translate-x-1.5 items-center rounded-[10px] border border-border bg-card px-3.5 text-[13.5px] font-medium tracking-[-0.01em] whitespace-nowrap text-foreground opacity-0 transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.25,0.8,0.25,1)] phone:hidden motion-reduce:transition-none",
            !menu && "peer-hover:translate-x-0 peer-hover:opacity-100 peer-focus-visible:translate-x-0 peer-focus-visible:opacity-100",
          )}
        >
          {t("agent.askName", { name: targetName })}
          <kbd className="ml-2.5 !font-sans !text-[12px] font-medium text-muted-foreground">{AGENT_SHORTCUT}</kbd>
        </span>
      </div>
      <PointMenu
        open={Boolean(menu) && !closing}
        x={menu?.x ?? 0}
        y={menu?.y ?? 0}
        items={[
          {
            kind: "custom",
            key: "ask-button-size",
            render: () => (
              <div className="w-[216px] px-2.5 pt-1.5 pb-2 select-none">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-muted-foreground">{t("shell.context.askButtonSize")}</span>
                  <span className="font-medium text-foreground/85 tabular-nums">{size}px</span>
                </div>
                <Slider
                  min={0}
                  max={LAUNCHER_SIZE_PRESETS.length - 1}
                  step={1}
                  value={[sizeIndex]}
                  onValueChange={([idx]) => typeof idx === "number" && setAgentLauncherSizeIndex(idx)}
                  aria-label={t("shell.context.askButtonSize")}
                  aria-valuetext={`${currentPreset.label} (${size}px)`}
                  className="mt-2.5 mb-1.5 [&_[data-slot=slider-track]]:h-1 [&_[data-slot=slider-thumb]]:size-3.5"
                />
                <div className="relative mx-[7px] h-5">
                  {LAUNCHER_SIZE_PRESETS.map((preset, idx) => {
                    const active = idx === sizeIndex;
                    const leftPct = (idx / (LAUNCHER_SIZE_PRESETS.length - 1)) * 100;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setAgentLauncherSize(preset.px)}
                        style={{ left: `${leftPct}%` }}
                        className="group absolute top-0 flex -translate-x-1/2 cursor-pointer flex-col items-center gap-0.5 rounded px-1 outline-ring focus-visible:outline-2"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-1 rounded-full transition-colors",
                            active ? "bg-primary" : "bg-muted-foreground/35 group-hover:bg-muted-foreground/70",
                          )}
                        />
                        <span
                          className={cn(
                            "text-[10.5px] leading-none tracking-tight transition-colors",
                            active ? "font-semibold text-foreground" : "font-medium text-muted-foreground group-hover:text-foreground",
                          )}
                        >
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ),
          },
          "sep",
          { label: t("shell.context.hideAskButton"), onSelect: hide },
        ]}
        onClose={() => setMenu(null)}
      />
    </>
  );
}
