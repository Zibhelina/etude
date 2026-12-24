// "Ask Etude": the assistant's launcher and side panel. The panel pushes the page on desktop and is a full-screen sheet on phones.
import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { api, type TypeSummary } from "@/lib/api";
import { createPortal } from "react-dom";
import { ArrowLeftRight, Bell, BellRing, ChevronLeft, ChevronsLeft, ChevronsRight, Network, Terminal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useTerminal } from "@/components/terminal-host";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { RichContext } from "@/components/agent-rich";
import { extractRangeText, rangeHasKatex } from "@/lib/selection-text";
import { Logo } from "@/components/logo";
import { agentApi, type Conversation, type Message } from "@/lib/agent";
import { completeReply, observeBackgroundChats, observeRunning, watchChatFocus } from "@/lib/notifications";
import { threads } from "@/lib/workbench-status";
import { appPath, navigate, useLocation } from "@/lib/router";
import { isWorkbenchPath } from "@/lib/workbench-nav";
import { inAskPanel, tabShortcut } from "@/lib/tab-keys";
import { cn } from "@/lib/utils";
import { EXIT_MS, prefersReducedMotion, usePresence, useRetainedValue, type PresenceProps } from "@/lib/motion-presence";
import { startDragResize } from "@/lib/drag-resize";
import { pulseShellMotion } from "@/lib/shell-motion";
import { useNarrow, usePhone } from "@/lib/device";
import { AgentSwitcher, openAgentSettings } from "@/components/agent-avatar";
import { LaunchpadAgents } from "@/components/local-agents";
import { ChatSidebar } from "@/components/chat-sidebar";
import { SidebarIcon } from "@/components/sidebar-icon";
import { QueryRail } from "@/components/agent/query-rail";
import { buildQueryRailEntries } from "@/components/agent/query-rail-model";
import { SHOW_CHATS_EVENT } from "@/lib/sidebar-slot";
import { announceChat, CHAT_CHANGED_EVENT, CHAT_REQUEST_EVENT, takeChatRequest, type ChatChange, dock, dockNode, etudexSide, registerPanel, useDock } from "@/lib/agent-dock";
import {
  announceDataChange,
  ASK_EVENT,
  ASK_PREFILL_EVENT,
  chatToPanel,
  clearAskedPrefill,
  peekAsked,
  peekAskedPrefill,
  TAB_PREFILL_EVENT,
  type AgentPanelSide,
} from "@/lib/agent-events";
import { fmtFixedPercent, useI18n } from "@/lib/i18n";
import { clampZoom, nextZoom } from "@/lib/note-layout";
import { createWheelZoom, createZoomEchoGuard, registerPaneZoom, trackZoomSurface, watchZoomSurface, zoomKey, zoomPanel } from "@/lib/pane-zoom";
import { windowStore } from "@/lib/window-store";
import {
  CONV_KEY,
  openAiSettings,
  panelWidth,
  savedTabs,
  tabKey,
  TABS_KEY,
  type PanelTab,
  type TabMeta,
} from "./agent/helpers";
import {
  BackgroundTasksBar,
  EmptyState,
  LiveView,
  MessageView,
  ProfileContext,
  useAgentToday,
  YouContext,
} from "./agent/message-list";
import { useAgentChat, type ConvStore } from "./agent/use-agent-chat";
import { Composer } from "./agent/composer";
import { sidebarShortcuts } from "./agent/sidebar-shortcuts";
import { SelectionReplyPill } from "./agent/selection-reply-pill";
import { usePanelRoom, useVisualViewport } from "./agent/panel-viewport";

export { Composer, useAgentChat, type ConvStore };
export { AGENT_SHORTCUT, announceDataChange, askEtude, chatToPanel, prefillAskEtude, WITH_KEY } from "@/lib/agent-events";
export { AgentLauncher, useAgentPanel } from "@/components/agent-launcher";
export { askName, openAiSettings } from "./agent/helpers";
export { AttachmentChip, BubbleContext, LiveView, MessageView, ModelPicker, YouContext } from "./agent/message-list";

/** Round 32 px header button, matching the sidebar icon toggle. */
function RoundButton({ label, tip, onClick, disabled, children, className, ...rest }: { label: string; tip?: React.ReactNode; onClick?(): void; disabled?: boolean; children: React.ReactNode } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "disabled" | "aria-label" | "children">) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className={cn("flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-ring hover:bg-accent/70 hover:text-foreground focus-visible:outline-2 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-[17px]", className)} {...rest}>
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{tip ?? label}</TooltipContent>
    </Tooltip>
  );
}

function EtudexClusterGraphButton({ convId }: { convId?: string }) {
  const target = convId ? `/agents/graph?chat=${encodeURIComponent(convId)}` : "/agents/graph";
  return (
    <RoundButton
      label="Agent clusters (all threads)"
      title="Agent clusters (all threads)"
      data-etudex-cluster-graph
      onClick={() => navigate(target, { top: true })}
    >
      <Network />
    </RoundButton>
  );
}

function EtudexTerminalButton() {
  const terminal = useTerminal();
  const { t } = useI18n();
  if (!terminal) return null;
  const label = t("terminal.name");
  return (
    <RoundButton label={label} title={label} data-etudex-terminal aria-pressed={terminal.docked}
      className="aria-pressed:text-primary" onClick={() => terminal.toggle("sidebar")}>
      <Terminal />
    </RoundButton>
  );
}

function CompletionBell({ id }: { id: string }) {
  const { t } = useI18n();
  const enabled = useSyncExternalStore(threads.subscribe, () => threads.wantsNotification(id));
  return (
    <RoundButton label={t("inbox.notify")} aria-pressed={enabled} data-notify-on-done onClick={() => threads.toggle(id)}>
      {enabled ? <BellRing className="text-primary" /> : <Bell />}
    </RoundButton>
  );
}

const noop = () => {};
const never = () => false;
/** The chats that are open in the Notebook. They're drawn here, above the pages, each in a box of its own that its
 *  pane takes in: a chat keeps working (and keeps what's typed) when its tab moves, hides or the page reloads its data. */
export function DockHost({ onChanged }: { onChanged(final: boolean): void }) {
  const d = useDock();
  const phone = usePhone();
  const onConv = useCallback((key: string, conv: string | null) => dock.setConv(key, conv), []);
  const onOpenNew = useCallback((conv: string) => etudexSide()?.open({ key: tabKey(), conv }, undefined), []);
  // Mount docked chats lazily when first shown or actively running, avoiding eager CodeMirror + API loads for hidden restored tabs.
  const [mountedKeys, setMountedKeys] = useState<Set<string>>(() => {
    const init = new Set<string>();
    for (const c of d.chats) if (d.shown[c.key] || d.metas[c.key]?.busy) init.add(c.key);
    return init;
  });
  useEffect(() => {
    setMountedKeys((prev) => {
      let next: Set<string> | null = null;
      const alive = new Set(d.chats.map((c) => c.key));
      for (const k of prev) {
        if (!alive.has(k)) {
          next ??= new Set(prev);
          next.delete(k);
        }
      }
      for (const c of d.chats) {
        if ((d.shown[c.key] || d.metas[c.key]?.busy) && !(next ?? prev).has(c.key)) {
          next ??= new Set(prev);
          next.add(c.key);
        }
      }
      return next ?? prev;
    });
  }, [d.chats, d.shown, d.metas]);
  // Hydrate tab titles/profiles and auto-mount any server-running restored docked tabs from one shared list fetch.
  const hydratedConvsRef = useRef(new Set<string>());
  useEffect(() => {
    if (phone) return;
    const unmountedWithConv = d.chats.filter((c) => c.conv && !mountedKeys.has(c.key) && !hydratedConvsRef.current.has(c.conv));
    if (!unmountedWithConv.length) return;
    let alive = true;
    void agentApi.list().then((res) => {
      if (!alive) return;
      observeBackgroundChats(res);
      const byId = new Map(res.conversations.map((c) => [c.id, c]));
      const runningSet = new Set(res.running);
      const runningKeys: string[] = [];
      for (const tab of unmountedWithConv) {
        if (!tab.conv) continue;
        hydratedConvsRef.current.add(tab.conv);
        const info = byId.get(tab.conv);
        if (!info) continue;
        const isRunning = runningSet.has(info.id);
        dock.setMeta(tab.key, { title: info.title || "", profile: info.profile || "", busy: isRunning, ready: false });
        if (isRunning) runningKeys.push(tab.key);
      }
      if (runningKeys.length) {
        setMountedKeys((prev) => {
          const next = new Set(prev);
          for (const k of runningKeys) next.add(k);
          return next;
        });
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, [phone, d.chats, mountedKeys]);
  if (phone) return null;
  return (
    <>
      {d.chats.filter((c) => mountedKeys.has(c.key)).map((c) =>
        createPortal(
          <ChatTab tab={c} header={d.slots[c.key]} focused={d.focused === c.key} active={!!d.shown[c.key]} ask={false} phone={false} docked onClose={noop} onChanged={onChanged} onMeta={dock.setMeta} onConv={onConv} onPick={never} onDeleted={noop} onOpenNew={onOpenNew} />,
          dockNode(c.key),
          c.key,
        ),
      )}
    </>
  );
}

export function usePanelZoom(phone: boolean, closingRef: React.RefObject<boolean>, panelBodyRef: React.RefObject<HTMLDivElement | null>) {
  // Independent zoom for the Ask side panel (trackpad pinch, Ctrl/⌘ + − 0, and View menu).
  const zoomBodyRef = useRef<HTMLDivElement>(null);
  const [panelZoom, setPanelZoomState] = useState<number>(() => {
    const raw = Number(windowStore.get("etude.agent.zoom"));
    return Number.isFinite(raw) && raw > 0 ? clampZoom(raw) : 1;
  });
  const panelZoomRef = useRef(panelZoom);
  panelZoomRef.current = panelZoom;
  const commitPanelZoom = useCallback((raw: number) => {
    const z = clampZoom(raw);
    panelZoomRef.current = z;
    setPanelZoomState(z);
    windowStore.set("etude.agent.zoom", z === 1 ? "" : String(z));
  }, []);
  useEffect(() => {
    const echo = createZoomEchoGuard();
    const unwatch = watchZoomSurface();
    const key = (e: KeyboardEvent) => {
      if (!e.isTrusted || phone || closingRef.current) return;
      const by = zoomKey(e);
      if (by === null || e.defaultPrevented) return;
      const panelEl = panelBodyRef.current;
      if (!panelEl || zoomPanel() !== panelEl || (e.target as Element | null)?.closest?.("[data-terminal]")) return;
      if (echo("key", by)) return void e.preventDefault();
      pinch.settle(el => by === 0 && el === zoomBodyRef.current);
      commitPanelZoom(nextZoom(panelZoomRef.current, by));
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", key, true);

    const pinch = createWheelZoom();
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey || e.metaKey || phone || closingRef.current) return;
      const panelEl = panelBodyRef.current;
      const bodyEl = zoomBodyRef.current;
      if (!panelEl || !bodyEl) return;
      if ((e.target as Element | null)?.closest?.("[data-agent-panel]") !== panelEl) return;
      trackZoomSurface(e);
      e.preventDefault();
      e.stopPropagation();
      pinch.move(e, bodyEl, () => ({
        el: bodyEl, start: panelZoomRef.current, property: "--panel-zoom",
        current: () => !closingRef.current && zoomBodyRef.current === bodyEl,
        contained: () => true,
        commit: commitPanelZoom,
      }));
    };
    window.addEventListener("wheel", wheel, { passive: false, capture: true });

    const unregisterZoom = registerPaneZoom((by) => {
      if (phone || closingRef.current) return false;
      const panelEl = panelBodyRef.current;
      if (!panelEl || zoomPanel() !== panelEl) return false;
      if (echo("menu", by)) return true;
      pinch.settle(el => by === 0 && el === zoomBodyRef.current);
      commitPanelZoom(nextZoom(panelZoomRef.current, by));
      return true;
    });
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("wheel", wheel, { capture: true });
      pinch.cancel();
      unwatch();
      unregisterZoom();
    };
  }, [phone, commitPanelZoom]);
  return { panelZoom, zoomBodyRef, commitPanelZoom };
}

/** The side panel: one live chat beside the active screen, with its own chat sidebar at the top and left/right side swapping. */
export function AgentPanel({
  width,
  setWidth,
  side = "right",
  onToggleSide,
  onClose,
  onChanged,
  onProfile,
  closing = false,
  animateOpen = true,
  presenceProps,
}: {
  width: number;
  setWidth(w: number): void;
  side?: AgentPanelSide;
  onToggleSide?(): void;
  onClose(): void;
  onChanged(final: boolean): void;
  /** Who the chat in front is with. */
  onProfile?(id: string): void;
  closing?: boolean;
  animateOpen?: boolean;
  presenceProps?: PresenceProps;
}) {
  const { t } = useI18n();
  const phone = usePhone();
  const closingRef = useRef(closing);
  closingRef.current = closing;
  // The chat instance made for what another screen asked (askEtude / prefillAskEtude).
  const askTab = useRef<string | null>(null);
  const [tab, setTab] = useState<PanelTab>(() => {
    const s = savedTabs();
    const cur = s.tabs.find((item) => item.key === s.active) ?? s.tabs[0];
    const pendingAsk = peekAsked();
    const pendingPrefill = peekAskedPrefill();
    if (pendingAsk != null || pendingPrefill != null) {
      const targetConv = pendingPrefill?.convId ?? null;
      if (targetConv) {
        const next = cur.conv === targetConv ? cur : { key: tabKey(), conv: targetConv };
        askTab.current = next.key;
        return next;
      }
      const next = !cur.conv ? cur : { key: tabKey(), conv: null };
      askTab.current = next.key;
      return next;
    }
    return cur;
  });
  const [meta, setMeta] = useState<TabMeta | null>(null);
  const tabRef = useRef(tab);
  tabRef.current = tab;

  useEffect(() => {
    localStorage.setItem(TABS_KEY, JSON.stringify({ tabs: [tab], active: tab.key }));
    if (tab.conv) localStorage.setItem(CONV_KEY, tab.conv);
    else localStorage.removeItem(CONV_KEY);
  }, [tab]);

  const withNow = meta?.profile;
  const onProfileRef = useRef(onProfile);
  onProfileRef.current = onProfile;
  useEffect(() => {
    if (withNow) onProfileRef.current?.(withNow);
  }, [withNow]);

  const startFreshChat = useCallback((ask = false, conv: string | null = null) => {
    setTab((cur) => {
      if (!ask && !conv && !cur.conv) return cur;
      const key = tabKey();
      if (ask) askTab.current = key;
      return { key, conv };
    });
  }, []);

  const onConv = useCallback((key: string, conv: string | null) => {
    setTab((cur) => (cur.key === key && cur.conv !== conv ? { ...cur, conv } : cur));
  }, []);
  const onMeta = useCallback((key: string, next: TabMeta) => {
    if (tabRef.current.key === key) setMeta(next);
  }, []);
  const onPick = useCallback(() => false, []);
  const onDeleted = useCallback((conv: string) => {
    setTab((cur) => (cur.conv === conv ? { key: tabKey(), conv: null } : cur));
  }, []);

  // A chat coming back from Etudex opens directly in the side panel.
  useEffect(() => {
    registerPanel({
      take: (chat) => setTab({ key: chat.key, conv: chat.conv }),
    });
    return () => registerPanel(null);
  }, []);

  // Something asked or prefilled from another screen while the panel is open.
  useEffect(() => {
    const h = () => peekAsked() != null && startFreshChat(true, null);
    const hp = () => {
      const pendingPrefill = peekAskedPrefill();
      if (!pendingPrefill) return;
      if (pendingPrefill.convId && tabRef.current.conv === pendingPrefill.convId) {
        const prefillText = pendingPrefill.text;
        clearAskedPrefill();
        window.dispatchEvent(new CustomEvent(TAB_PREFILL_EVENT, { detail: { key: tabRef.current.key, text: prefillText } }));
        return;
      }
      startFreshChat(true, pendingPrefill.convId ?? null);
    };
    window.addEventListener(ASK_EVENT, h);
    window.addEventListener(ASK_PREFILL_EVENT, hp);
    return () => {
      window.removeEventListener(ASK_EVENT, h);
      window.removeEventListener(ASK_PREFILL_EVENT, hp);
    };
  }, [startFreshChat]);

  // Alt+T / Ctrl+T starts a fresh chat; Alt+W / Ctrl+W closes the panel when inside Ask.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (closingRef.current) return;
      const k = tabShortcut(e);
      if (k && (inAskPanel() || !isWorkbenchPath(appPath()))) {
        if (k === "new") {
          e.preventDefault();
          startFreshChat(false, null);
        } else if (k === "close") {
          e.preventDefault();
          onClose();
        }
        return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.code === "KeyT") startFreshChat(false, null);
      else if (e.code === "KeyW") onClose();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [startFreshChat, onClose]);

  // Desktop resize from the inner edge, rAF-coalesced directly on DOM with zero App re-renders or localStorage writes during drag.
  const [resizing, setResizing] = useState(false);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const panelBodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => () => resizeCleanupRef.current?.(), []);

  const vv = useVisualViewport(phone);
  // A desktop window too narrow for the page and the panel side by side: the panel lies over the page.
  const cramped = useNarrow(720);
  const dockedDesktop = !phone && !cramped;
  // A window made smaller since the width was set still leaves the page its share.
  const panel = useRef<HTMLDivElement>(null);
  const { room, roomRef } = usePanelRoom(panel, width);
  const shown = panelWidth(width, room);
  useEffect(() => {
    if (!phone && !cramped && !resizing && shown !== width) setWidth(shown);
  }, [phone, cramped, resizing, shown, width, setWidth]);

  const applyLivePanelWidth = useCallback(
    (w: number) => {
      if (dockedDesktop && panel.current) {
        panel.current.style.setProperty("--ap-w", `${w}px`);
        const shellRoot = panel.current.closest<HTMLElement>("[data-shell-root]");
        if (shellRoot) {
          shellRoot.style.setProperty("--agent-offset", side === "right" ? `${w}px` : "0px");
          shellRoot.style.setProperty("--agent-left-offset", side === "left" ? `${w}px` : "0px");
        }
      } else if (cramped && panelBodyRef.current) {
        panelBodyRef.current.style.width = `${w}px`;
      }
    },
    [dockedDesktop, cramped, side],
  );

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    resizeCleanupRef.current?.();
    setResizing(true);
    const stop = startDragResize({
      startCoord: e.clientX,
      startSize: shown,
      direction: side === "left" ? 1 : -1,
      clamp: (raw) => panelWidth(raw, roomRef.current),
      cursor: "col-resize",
      onFrame: applyLivePanelWidth,
      onCommit: (finalSize) => {
        if (resizeCleanupRef.current === stop) resizeCleanupRef.current = null;
        setResizing(false);
        setWidth(finalSize);
      },
      onCancel: (startSize) => {
        if (resizeCleanupRef.current === stop) resizeCleanupRef.current = null;
        applyLivePanelWidth(startSize);
        setResizing(false);
      },
    });
    resizeCleanupRef.current = stop;
  };

  // Docked desktop commits flex width synchronously on mount/unmount (zero lag on close); inner surface enters on GPU.
  const skipIntro = !animateOpen || prefersReducedMotion();
  const [settled, setSettled] = useState(skipIntro);
  useEffect(() => {
    if (!dockedDesktop || settled) return;
    pulseShellMotion(160);
    const id = setTimeout(() => setSettled(true), 260);
    return () => clearTimeout(id);
  }, [dockedDesktop, settled]);
  useEffect(() => {
    if (closing) pulseShellMotion(220);
  }, [closing]);

  const isDockSettled = settled && !closing;

  const { panelZoom, zoomBodyRef, commitPanelZoom } = usePanelZoom(phone, closingRef, panelBodyRef);

  return (
    <div
      ref={panel}
      className={dockedDesktop ? "agent-panel-slot" : "contents"}
      style={dockedDesktop ? ({ "--ap-w": `${shown}px` } as CSSProperties) : undefined}
      data-open={dockedDesktop && !closing ? "" : undefined}
      data-settled={dockedDesktop && isDockSettled ? "" : undefined}
      data-resizing={dockedDesktop && resizing ? "" : undefined}
      data-agent-side={side}
      aria-hidden={dockedDesktop ? presenceProps?.["aria-hidden"] : undefined}
      inert={dockedDesktop ? presenceProps?.inert : undefined}
      onAnimationEnd={
        dockedDesktop
          ? (e) => {
              if (e.target === panelBodyRef.current && (e.animationName === "agent-dock-in" || e.animationName === "agent-dock-in-left")) setSettled(true);
            }
          : undefined
      }
    >
      <div
        ref={panelBodyRef}
        role="complementary"
        aria-label={t("agent.panel.ariaLabel")}
        data-agent-panel
        data-agent-side={side}
        className={cn(
          "achat flex flex-col text-foreground",
          phone
            ? "agent-sheet-in fixed inset-x-0 top-0 z-50 h-dvh pt-[env(safe-area-inset-top)]"
            : cramped
              ? side === "left"
                ? "agent-panel-in fixed top-0 left-0 z-40 h-dvh max-w-full bg-background shadow-[1px_0_0_var(--et-hairline),4px_0_12px_-2px_rgb(0_0_0/0.22),10px_0_20px_-8px_rgb(0_0_0/0.18)]"
                : "agent-panel-in fixed top-0 right-0 z-40 h-dvh max-w-full bg-background shadow-[-1px_0_0_var(--et-hairline),-4px_0_12px_-2px_rgb(0_0_0/0.22),-10px_0_20px_-8px_rgb(0_0_0/0.18)]"
              : "relative",
        )}
        style={phone ? (vv ? { height: vv.h, top: vv.top } : undefined) : cramped ? { width: shown } : undefined}
        {...(dockedDesktop ? undefined : presenceProps)}
      >
      {!phone && (
        <div
          onPointerDown={startResize}
          onDoubleClick={() => setWidth(428)}
          data-agent-resize
          className={cn("absolute inset-y-0 z-10 w-2 cursor-col-resize", side === "left" ? "-right-1" : "-left-1")}
          aria-hidden
        />
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden overscroll-contain">
      <div
        ref={zoomBodyRef}
        data-agent-body
        data-zoom={panelZoom !== 1 ? "" : undefined}
        style={panelZoom !== 1 ? ({ "--panel-zoom": panelZoom } as CSSProperties) : undefined}
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        {panelZoom !== 1 && (
          <button
            key={panelZoom}
            type="button"
            className="pane-zoom-pill"
            onClick={() => commitPanelZoom(1)}
            title={`${t("notes.pane.resetZoomTooltip")} (Ctrl 0)`}
          >
            {fmtFixedPercent(panelZoom, 0)}
          </button>
        )}
        <ChatTab
          key={tab.key}
          tab={tab}
          active
          closing={closing}
          ask={askTab.current === tab.key}
          phone={phone}
          panelSide={side}
          onToggleSide={onToggleSide}
          onClose={onClose}
          onChanged={onChanged}
          onMeta={onMeta}
          onConv={onConv}
          onPick={onPick}
          onDeleted={onDeleted}
        />
      </div>
      </div>
      </div>
    </div>
  );
}

const SIDEBAR_KEY = "etude.agent.sidebar";
const SIDEBAR_EVENT = "etude:chat-sidebar";
/** Whether the chats' sidebar is open: one answer for every chat on this device, remembered across reloads.
 *  Subscribes ONLY when `enabled` is true so docked desktop chats don't react to floating-panel sidebar toggles. */
function useChatSidebar(enabled: boolean): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => (enabled ? localStorage.getItem(SIDEBAR_KEY) === "1" : false));
  useEffect(() => {
    if (!enabled) return;
    setOpen(localStorage.getItem(SIDEBAR_KEY) === "1");
    const h = () => setOpen(localStorage.getItem(SIDEBAR_KEY) === "1");
    window.addEventListener(SIDEBAR_EVENT, h);
    return () => window.removeEventListener(SIDEBAR_EVENT, h);
  }, [enabled]);
  const set = useCallback((v: boolean) => {
    localStorage.setItem(SIDEBAR_KEY, v ? "1" : "0");
    window.dispatchEvent(new Event(SIDEBAR_EVENT));
  }, []);
  return [open, set];
}

/** Isolates static conversation history from streaming tail updates and composer draft keystrokes. */
const StaticMessageHistory = memo(function StaticMessageHistory({
  messages,
  convId,
  hasLive,
  busy,
  onUndo,
  onEdit,
}: {
  messages: Message[];
  convId: string;
  hasLive: boolean;
  busy: boolean;
  onUndo(m: Message): void;
  onEdit(m: Message, text: string): boolean;
}) {
  return (
    <>
      {messages.map((m, i) => (
        <MessageView key={m.id} m={m} conv={convId} last={i === messages.length - 1 && !hasLive} onUndo={onUndo} onEdit={busy ? undefined : onEdit} />
      ))}
    </>
  );
});

/** One tab of the panel: a chat of its own, which keeps working while another tab is in front. */
const ChatTab = memo(function ChatTab({ tab, header, focused, active, closing = false, ask, phone, docked = false, panelSide = "right", onToggleSide, onClose, onChanged, onMeta, onConv, onPick, onDeleted, onOpenNew }: {
  tab: PanelTab;
  active: boolean;
  /** The host Ask panel is playing its slide-out exit animation: keep visual layout intact, disable hotkeys/input. */
  closing?: boolean;
  /** Open among the Notebook's pages instead of in the panel: it's always drawn, its pane decides if it's seen. */
  docked?: boolean;
  /** Made for something another screen asked: it takes that as its first message. */
  ask: boolean;
  phone: boolean;
  panelSide?: AgentPanelSide;
  onToggleSide?(): void;
  onClose(): void;
  onChanged(final: boolean): void;
  header?: HTMLElement | null;
  focused?: boolean;
  onMeta(key: string, meta: TabMeta): void;
  onConv(key: string, conv: string | null): void;
  /** A chat picked from the history: true when another tab already has it (that tab comes forward). */
  onPick(conv: string): boolean;
  onDeleted(conv: string): void;
  /** Opens a chat in a tab of its own (the side panel). */
  onOpenNew?(conv: string): void;
}) {
  const { t } = useI18n();
  const interactive = active && !closing;
  const convNow = useRef(tab.conv);
  convNow.current = tab.conv;
  const onConvRef = useRef(onConv);
  onConvRef.current = onConv;
  const store = useMemo<ConvStore>(() => ({ get: () => convNow.current, set: (id) => onConvRef.current(tab.key, id) }), [tab.key]);
  // A side chat (/btw): in Etudex, a tab beside this chat (a new pane on its right when it's alone); in the panel, a tab of its own.
  const onSide = useCallback(
    (side: Conversation, from: string) => {
      if (docked) {
        const key = tabKey();
        const chat = { key, conv: side.id };
        const meta = { title: side.title, profile: side.profile, busy: true };
        const ex = etudexSide();
        if (ex?.openBeside) {
          ex.openBeside(chat, meta, from);
          return;
        }
        if (ex) {
          ex.open(chat, meta);
          return;
        }
      }
      if (onOpenNew) onOpenNew(side.id);
      else chatToPanel({ key: tabKey(), conv: side.id });
    },
    [docked, onOpenNew],
  );
  const chat = useAgentChat({ onClose, onChanged, takeAsk: ask ? "mount" : false, store, active: interactive, lastWith: false, onSide });
  const { convs, conv, profile, profiles, busy, live, scroller, logRef, fileInput, stick, lastScrollTop, openConv, addFiles, answer, answerQuestion, undo, edit, removeConv, touchConv, pickProfile, notConfigured, messages, empty, suggest, prefill, loadList } = chat;
  const paneRef = useRef<HTMLDivElement>(null);
  const queryItems = useMemo(() => buildQueryRailEntries(messages, live?.user), [messages, live?.user]);
  const stopStick = useCallback(() => {
    stick.current = false;
  }, [stick]);
  const openFilePicker = useCallback(() => fileInput.current?.click(), [fileInput]);
  const richSend = notConfigured || busy || !chat.ready ? undefined : suggest;
  const host = useMemo(() => ({ conv: conv?.id ?? "", send: richSend, docked: !!docked }), [conv?.id, richSend, docked]);
  const title = conv?.title || "";
  const running = busy || chat.bgTasks.length > 0;
  const chatId = conv?.id;
  useLayoutEffect(() => {
    if (interactive && !docked && chatId) return watchChatFocus("ask", chatId);
  }, [interactive, docked, chatId]);
  const previousTurn = useRef<{ id: string; last?: number } | null>(null);
  const last = conv?.messages.at(-1);
  useEffect(() => {
    const previous = previousTurn.current;
    previousTurn.current = running && chatId ? { id: chatId, last: last?.id } : null;
    if (running && chatId) return observeRunning(chatId, title);
    // A new answer proves completion. A stream disappearing on its own may just be a tab switch.
    if (previous && previous.id === chatId && last?.role === "assistant" && last.id !== previous.last) completeReply(previous.id);
  }, [running, chatId, title, last?.id, last?.role]);
  const bell = running && chatId ? <CompletionBell id={chatId} /> : null;
  const isReady = chat.readiness.status === "ready";
  const onMetaRef = useRef(onMeta);
  onMetaRef.current = onMeta;
  const bgCount = chat.bgTasks.length;
  useEffect(() => onMetaRef.current(tab.key, { title, profile: profile.id, busy: busy || bgCount > 0, ready: isReady }), [tab.key, title, profile.id, busy, bgCount, isReady]);
  // Coming to the front: its history catches up with the other tabs (composer stays passive unless it has a draft).
  useEffect(() => {
    if (!active) return;
    loadList();
  }, [active, loadList]);
  // Prefill routed to this already-open conversation tab from another screen (e.g. Home -> Ask card).
  useEffect(() => {
    const onTabPrefill = (e: Event) => {
      const d = (e as CustomEvent<{ key: string; text: string }>).detail;
      if (!d || d.key !== tab.key) return;
      if (d.text) chat.setText(d.text);
      requestAnimationFrame(() => chat.input.current?.focus());
    };
    window.addEventListener(TAB_PREFILL_EVENT, onTabPrefill);
    return () => window.removeEventListener(TAB_PREFILL_EVENT, onTabPrefill);
  }, [tab.key, chat.setText, chat.input]);
  const remove = async (id: string) => {
    if (!(await removeConv(id))) return;
    onDeleted(id);
    announceChat({ deleted: id });
  };
  // A chat renamed, pinned or deleted elsewhere (the Notebook's list, another tab): this one catches up.
  useEffect(() => {
    const h = (e: Event) => {
      const c = (e as CustomEvent<ChatChange>).detail;
      if ("deleted" in c) {
        threads.forget(c.deleted);
        if (conv?.id === c.deleted) openConv(null);
      } else if (c.conv.id === conv?.id) touchConv(c.conv as Conversation);
      loadList();
    };
    window.addEventListener(CHAT_CHANGED_EVENT, h);
    return () => window.removeEventListener(CHAT_CHANGED_EVENT, h);
  }, [conv?.id, openConv, touchConv, loadList]);
  // In the Notebook, the app sidebar's list of chats asks this tab to show a chat or start one.
  useEffect(() => {
    if (!docked) return;
    const take = () => {
      const r = takeChatRequest(tab.key);
      if (!r) return;
      if ("with" in r) pickProfile(r.with);
      else openConv(r.open);
    };
    take();
    const h = (e: Event) => (e as CustomEvent<string>).detail === tab.key && take();
    window.addEventListener(CHAT_REQUEST_EVENT, h);
    return () => window.removeEventListener(CHAT_REQUEST_EVENT, h);
  }, [docked, tab.key, pickProfile, openConv]);
  const [dragging, setDragging] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  // Docked chats on desktop use the main sidebar's Agents hover/click flyout; only the floating right-side Ask panel keeps its own inline chat sidebar.
  const useInlineSidebar = !docked || phone;
  const [side, setSide] = useChatSidebar(useInlineSidebar);
  const [roomy, setRoomy] = useState(true);
  useEffect(() => {
    if (!useInlineSidebar) return;
    const el = panel.current;
    if (!el || phone) return void setRoomy(false);
    const apply = (w: number) => {
      const next = w >= 720;
      setRoomy((prev) => (prev === next ? prev : next));
    };
    apply(el.clientWidth);
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentBoxSize?.[0]?.inlineSize ?? el.clientWidth;
      apply(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [phone, useInlineSidebar]);
  const sideOpen = useInlineSidebar && side && (active || docked);
  // Keep the sidebar mounted briefly while closing so it slides shut smoothly instead of vanishing on one frame.
  const [sideMounted, setSideMounted] = useState(sideOpen);
  const [sideVisible, setSideVisible] = useState(sideOpen);
  useEffect(() => {
    if (sideOpen) {
      setSideMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setSideVisible(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    setSideVisible(false);
    const timer = window.setTimeout(() => setSideMounted(false), 185);
    return () => window.clearTimeout(timer);
  }, [sideOpen]);
  useEffect(() => {
    if (sideOpen) loadList();
  }, [sideOpen, conv?.id, loadList]);
  // Ctrl+Shift+S opens and closes it from inside this chat.
  useEffect(() => {
    if (!interactive && !docked) return;
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.code !== "KeyS") return;
      const a = document.activeElement;
      if (!panel.current || !(a && panel.current.contains(a))) return;
      e.preventDefault();
      if (docked && !phone) {
        window.dispatchEvent(new Event(SHOW_CHATS_EVENT));
        return;
      }
      setSide(!side);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [interactive, side, setSide, docked, phone]);

  const bgPresence = usePresence(chat.bgTasks.length > 0, EXIT_MS.bar);
  const shownBgTasks = useRetainedValue(chat.bgTasks.length > 0 ? chat.bgTasks : null, bgPresence.mounted) ?? [];

  const [coinFlipping, setCoinFlipping] = useState(false);
  const { path } = useLocation();
  const compactSidebar = !docked && !phone;
  const shortcuts = sidebarShortcuts(path);
  const sidebarWelcome = compactSidebar && empty && !notConfigured && profile.available && !profile.banner;
  const quietEmpty = !sidebarWelcome && !notConfigured && empty && (!(profile?.banner && profile.available) || coinFlipping);
  const emptyToday = useAgentToday(quietEmpty);
  useLayoutEffect(() => {
    if (panel.current) panel.current.inert = !interactive && !docked;
  }, [interactive, docked]);

  return (
    <ProfileContext.Provider value={profile}>
    {chat.consentDialog}
    <div
      ref={panel}
      role="tabpanel"
      data-agent-tab={active ? "on" : "off"}
      data-chat={conv?.id ?? ""}
      aria-hidden={(!active && !docked) || undefined}
      className={cn(
        "flex min-h-0 flex-1 overflow-hidden",
        active || docked ? "relative" : "pointer-events-none invisible absolute inset-0 -z-10",
        dragging && "outline-2 -outline-offset-2 outline-ring/60",
      )}
      onDragOver={(e) => {
        if (!notConfigured && e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!panel.current?.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        addFiles([...e.dataTransfer.files]);
      }}
    >
      {sideMounted && !roomy && (
        <div
          className={cn("csb-scrim", sideVisible && "is-open")}
          aria-hidden
          onClick={() => setSide(false)}
        />
      )}
      {sideMounted && (
        <div className={cn("csb-shell", !roomy && "is-overlay", sideVisible && "is-open")} aria-hidden={!sideVisible || undefined}>
          <ChatSidebar
            convs={convs}
            profiles={profiles.profiles}
            active={conv?.id ?? null}
            current={profile}
            overlay={!roomy}
            inFlyout
            standalone
            onClose={() => setSide(false)}
            onPick={(id) => void (!onPick(id) && openConv(id))}
            onNew={() => openConv(null)}
            onNewWith={pickProfile}
            onDelete={remove}
            onRenamed={(c) => {
              touchConv(c);
              announceChat({ conv: c });
            }}
            onOpenNew={onOpenNew}
            onSettings={openAgentSettings}
          />
        </div>
      )}

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {useInlineSidebar ? (
        <div className="achat-bar" data-chat-bar>
          {phone && (
            <RoundButton label={t("agent.close")} onClick={onClose}>
              <ChevronLeft />
            </RoundButton>
          )}
          <Tooltip disabled={sideOpen && roomy}>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={t("agent.chats")}
                aria-pressed={side}
                aria-hidden={(sideOpen && roomy) || undefined}
                tabIndex={sideOpen && roomy ? -1 : 0}
                onClick={() => setSide(!side)}
                className={cn("csb-icon csb-toggle outline-ring focus-visible:outline-2", sideOpen && roomy && "is-hidden")}
                data-chat-sidebar-toggle
              >
                <SidebarIcon className="size-[19px]" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{t("agent.chats")} <span className="opacity-60">Ctrl+Shift+S</span></TooltipContent>
          </Tooltip>
          <div className="min-w-0 flex-1" />
          {bgPresence.mounted && shownBgTasks.length > 0 && (
            <div className="et-bar" style={{ "--et-bar-y": "6px" } as CSSProperties} {...bgPresence.props}>
              <BackgroundTasksBar tasks={shownBgTasks} convId={chatId ?? undefined} />
            </div>
          )}
          {!phone && <EtudexClusterGraphButton convId={chatId ?? undefined} />}
          {bell}
          {!phone && !docked && onToggleSide && (
            <RoundButton
              label={panelSide === "left" ? t("agent.panel.moveRight") : t("agent.panel.moveLeft")}
              onClick={onToggleSide}
              data-agent-swap-side
            >
              <ArrowLeftRight className="!size-[16px]" strokeWidth={1.9} />
            </RoundButton>
          )}
          {!phone && !docked && (
            <RoundButton
              label={t("agent.close")}
              tip={<>{t("agent.close")} <span className="opacity-60">Esc</span></>}
              onClick={onClose}
              data-agent-close
            >
              {panelSide === "left" ? <ChevronsLeft /> : <ChevronsRight />}
            </RoundButton>
          )}
        </div>
      ) : (
        <>
          {header && createPortal(<>{active && focused && <EtudexClusterGraphButton convId={chatId ?? undefined} />}{(typeof __ETUDE_BROWSER__ === "undefined" || !__ETUDE_BROWSER__) && active && focused && <EtudexTerminalButton />}{bell}</>, header)}
          {bgPresence.mounted && shownBgTasks.length > 0 && (
            <div className="achat-bg-float flex items-center" data-chat-bar>
              <div className="et-bar" style={{ "--et-bar-y": "6px" } as CSSProperties} {...bgPresence.props}>
                <BackgroundTasksBar tasks={shownBgTasks} convId={chatId ?? undefined} />
              </div>
            </div>
          )}
        </>
      )}
      <div ref={paneRef} className="relative flex min-h-0 flex-1 flex-col" data-agent-empty={quietEmpty ? "" : undefined}>
      <div className={cn("relative min-h-0", quietEmpty ? "flex-[1_1_auto]" : "flex-1")}>
        <div aria-hidden data-agent-fade className={cn("achat-top-fade pointer-events-none absolute inset-x-0 top-0 z-[4] h-7 transition-opacity duration-200", scrolled ? "opacity-100" : "opacity-0")} />
        <div
          ref={scroller}
          data-agent-scroll
          className={cn("flex h-full flex-col overflow-y-auto overscroll-contain px-4 pt-3 phone:px-3.5", queryItems.length >= 2 && "pr-7 phone:pr-3.5", sidebarWelcome ? "pb-2" : quietEmpty ? "pb-0" : "pb-14")}
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.clientHeight === 0) return;
            const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
            if (gap < 40) stick.current = true;
            else if (el.scrollTop < lastScrollTop.current) stick.current = false;
            lastScrollTop.current = el.scrollTop;
            setScrolled(el.scrollTop > 4);
          }}
        >
          {sidebarWelcome ? (
            <div data-ask-welcome={shortcuts.context === "notebook" ? "notebook" : "sidebar"} data-ask-welcome-context={shortcuts.context} className="mx-auto mt-auto w-full max-w-[608px] shrink-0">
              <Logo className="mb-3 ml-1.5 size-12" />
              <h2 className="mb-2 px-2 text-[17px] leading-6 font-semibold tracking-[-0.025em]">{t("agent.notebook.welcome")}</h2>
              {shortcuts.items.map(({ icon: Icon, key }) => (
                <button key={key} type="button" onClick={() => prefill(chat.text ? `${chat.text}\n${t(key)}` : t(key))}
                  className="flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[14px] leading-5 font-medium tracking-[-0.01em] outline-ring hover:bg-accent/70 focus-visible:outline-2">
                  <Icon aria-hidden className="size-[18px] shrink-0" strokeWidth={1.75} />{t(key)}
                </button>
              ))}
            </div>
          ) : empty && !notConfigured && (
            <div className="mx-auto flex w-full max-w-[608px] flex-1 flex-col">
              <EmptyState onPick={prefill} onFile={openFilePicker} today={emptyToday} seedKey={conv?.id ?? "new"} onPickProfile={pickProfile} flipping={coinFlipping} onFlipChange={setCoinFlipping} />
            </div>
          )}
          {!empty && (
            <RichContext.Provider value={host}>
            <YouContext.Provider value>
                <div
                  ref={logRef}
                  className="mx-auto flex w-full max-w-[608px] flex-col gap-3"
                  data-agent-log
                  onCopy={(e) => {
                    const sel = window.getSelection();
                    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
                    const range = sel.getRangeAt(0);
                    if (!rangeHasKatex(range)) return;
                    const clean = extractRangeText(range);
                    if (!clean) return;
                    e.preventDefault();
                    e.clipboardData.setData("text/plain", clean);
                  }}
                >
                  {conv && <StaticMessageHistory messages={messages} convId={conv.id} hasLive={!!live} busy={busy || notConfigured} onUndo={undo} onEdit={edit} />}
                  {live && (
                    <>
                      {live.user && <MessageView m={live.user} conv={conv?.id ?? ""} launch />}
                      <LiveView live={live} onAnswer={answer} onAnswerQuestion={answerQuestion} />
                    </>
                  )}
                </div>
            </YouContext.Provider>
            </RichContext.Provider>
          )}
          <AgentLaunchpad chat={chat} onSetup={() => { if (phone) onClose(); openAiSettings(); }} />
        </div>
        {!notConfigured && !empty && active && (
          <SelectionReplyPill logRef={logRef} scrollerRef={scroller} onReply={chat.replyTo} />
        )}
        {!empty && active && queryItems.length >= 2 && (
          <QueryRail items={queryItems} scrollerRef={scroller} following={stick} containerRef={paneRef} onBeforeJump={stopStick} />
        )}
      </div>

      {!notConfigured && <div
        data-agent-composer-wrap
        className={cn(
          "mx-auto w-full shrink-0 px-4 phone:px-3.5",
          quietEmpty
            ? "max-w-[608px] py-0"
            : "max-w-[640px] pt-1 pb-[max(0.65rem,env(safe-area-inset-bottom))] phone:pb-[max(0.5rem,env(safe-area-inset-bottom))]",
        )}
      >
        <Composer chat={chat} phone={phone} compactSidebar={compactSidebar} active={active} onDelete={conv ? () => remove(conv.id) : undefined} />
      </div>}
      {quietEmpty && <div className="mt-2.5 min-h-0 flex-[1.15_1_auto] shrink-0" />}
      </div>
      </div>
    </div>
    </ProfileContext.Provider>
  );
});

const LazyNewItemDialog = lazy(() => import("@/components/item-editor").then((m) => ({ default: m.NewItemDialog })));

/** Keep history and the unsent chat draft in place. Opening the manual editor never creates a chat. */
function AgentLaunchpad({ chat, onSetup }: { chat: ReturnType<typeof useAgentChat>; onSetup(): void }) {
  const { t } = useI18n();
  const { readiness, empty, profiles, profile, pickProfile } = chat;
  const [loading, setLoading] = useState(false);
  const [editor, setEditor] = useState<{ decks: string[]; types: TypeSummary[] } | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const makeCard = async () => {
    setLoading(true);
    try {
      const [decks, types] = await Promise.all([api.decks(), api.types()]);
      setEditor({ decks: decks.filter((d) => !d.archived).map((d) => d.name), types });
      setEditorOpen(true);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  const { status } = readiness;
  const retryable = status === "error" || status === "unavailable";
  const button = "h-auto min-h-11 max-w-full rounded-full px-4 py-2 whitespace-normal";
  return (
    <>
      {status !== "ready" && (
        <div data-agent-readiness={status} className={cn("mx-auto flex w-full shrink-0 flex-col items-center text-center", empty ? "my-auto max-w-sm gap-4 py-6" : "mt-6 max-w-[608px] gap-2 border-t pt-4")}>
          {status === "loading" ? (
            <span role="status" className="text-sm text-muted-foreground">{t("decks.common.loading")}</span>
          ) : (
            <>
              {empty && <Logo className="size-11" />}
              <p role="status" className={cn("text-pretty", empty ? "text-base leading-6" : "text-sm text-muted-foreground")}>{t("wave1.optionalAi")}</p>
              <div className="flex w-full flex-wrap items-center justify-center gap-2">
                {retryable && <Button className={button} onClick={readiness.retry}>{t(status === "error" ? "settings.spelling.retry" : "wave1.reconnect")}</Button>}
                <Button variant={retryable ? "ghost" : "default"} className={button} onClick={onSetup}>{t("wave1.setupAi")}</Button>
                <Button variant="outline" className={button} disabled={loading} onClick={makeCard}>{t("wave1.makeCard")}</Button>
              </div>
              {(status === "off" || status === "unconfigured") && <LaunchpadAgents profile={profile} onConnected={() => pickProfile(profile.id)} />}
              {status !== "off" && profiles.profiles.length > 1 && <AgentSwitcher current={profile} onPick={pickProfile} className="min-h-11" />}
            </>
          )}
        </div>
      )}
      {editor && (
        <Suspense fallback={null}>
          <LazyNewItemDialog open={editorOpen} {...editor} onOpenChange={setEditorOpen} onCreated={announceDataChange} />
        </Suspense>
      )}
    </>
  );
}
