// Etudex (/agents and /etudex): dedicated persistent multi-pane desktop room for AI agent chats.
// Keeps its own layout in windowStore ("etude.etudex.layout"), owns dock.keep() and takeWaiting(),
// never shares tabs or storage with Notebook (/notes), and stays mounted warm while backgrounded
// so streaming chats and interactive widgets never unmount.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTerminal } from "@/components/terminal-host";
import { ChevronsRight, Plus } from "lucide-react";
import { toast } from "sonner";
import type { NoteSummary } from "@/lib/api";
import { appPath, navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { fmtFixedPercent, useI18n } from "@/lib/i18n";
import { usePhone } from "@/lib/phone";
import { useWorkspaceZoom } from "./notes/use-workspace-zoom";
import { watchChatFocus } from "@/lib/notifications";
import { computeEtudexStatus, setEtudexStatus } from "@/lib/workbench-status";
import { ETUDEX_LAYOUT_KEY, isEtudexPath, shouldShowPaneTabs } from "@/lib/workbench-nav";
import { toggleSidebarDrawer, useDockedDrawer } from "@/lib/sidebar-slot";
import {
  chatKey,
  chatTabId,
  dock,
  dockState,
  isChatTab,
  registerEtudex,
  takeWaiting,
  useDock,
  type ChatMeta,
  type DockedChat,
} from "@/lib/agent-dock";
import { registerEtudexOpener, type ScreenOpen } from "@/lib/screen-tabs";
import { chatToPanel } from "@/lib/agent-events";
import { useScreenLines } from "@/lib/screen";
import { inAskPanel, tabShortcut, type TabShortcut } from "@/lib/tab-keys";
import {
  activate,
  closeTab as closeLayoutTab,
  count,
  dropPage,
  editGroup,
  findPane,
  focus as focusLayout,
  focusedPane,
  groupOf,
  groupTabs,
  isPinned,
  MAX_PANES,
  moveGroup,
  moveTab,
  newGroupId,
  openIn,
  openSplit,
  panes,
  paneZoom,
  pinTab,
  prune,
  rects,
  setRatio,
  setTabIcon,
  single,
  tabToEnd,
  ungroup,
  ungroupTab,
  type Layout,
  type PaneNode,
  type Rect,
  type Side,
  type TabDrop,
  type TabGroup,
} from "@/lib/note-layout";
import { windowStore } from "@/lib/window-store";
import { GROUP_DRAG, hitTabDrop, loadEtudexLayout, type PanelDrop, type TabDragView } from "./notes/helpers";
import type { MenuEntry } from "./notes/tree";
import { groupLabel, NoteTabs, type GroupActions, type IconActions } from "./notes/note-tabs";
import { ChatPage } from "./notes/views";
import "@/components/phone-etudex-parity.css";

const EMPTY_NOTES: NoteSummary[] = [];

/** Creates a fresh docked blank AI chat tab and registers it with the dock. */
function newBlankChat(): string {
  const key = Math.random().toString(36).slice(2, 9);
  dock.add({ key, conv: null });
  return chatTabId(key);
}

/** True when a pane holds a single unstarted, idle, unpinned blank chat (Etudex's home screen). */
function isSoleBlankChat(p: PaneNode | undefined): boolean {
  if (!p || p.tabs.length !== 1) return false;
  const tid = p.tabs[0];
  if (!isChatTab(tid) || isPinned(p, tid)) return false;
  const key = chatKey(tid);
  const d = dockState();
  const entry = d.chats.find((c) => c.key === key);
  if (!entry || entry.conv !== null) return false;
  if (d.metas[key]?.busy) return false;
  return true;
}

/** Leaf subscriber updating the reactive sidebar status store without re-rendering EtudexPage on chat meta ticks. */
function EtudexStatusSync({ layout, active }: { layout: Layout; active: boolean }) {
  const d = useDock();
  const tab = focusedPane(layout).active;
  const id = active && isChatTab(tab) ? d.chats.find((c) => c.key === chatKey(tab))?.conv : null;
  useLayoutEffect(() => {
    if (id) return watchChatFocus("etudex", id);
  }, [id]);
  useLayoutEffect(() => {
    dock.setFocused(isChatTab(tab) ? chatKey(tab) : null);
  }, [tab]);
  useEffect(() => {
    setEtudexStatus(computeEtudexStatus(layout, d.metas, d.chats));
  }, [layout, d.metas, d.chats]);
  return null;
}

export function EtudexPage({ active = true }: { active?: boolean }) {
  const { t: tr } = useI18n();
  const terminal = useTerminal();
  const phone = usePhone();
  const dockedDrawer = useDockedDrawer();
  const activeRef = useRef(active);
  activeRef.current = active;

  const [layout, setLayout] = useState<Layout>(() => {
    const saved = loadEtudexLayout();
    return prune(saved, (tid) => isChatTab(tid) && dock.has(chatKey(tid)));
  });
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  // Lazily mount restored inactive Etudex chat tabs on first visit (or while busy) so startup skips eager CodeMirror/API loads.
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => {
    const init = new Set<string>();
    for (const p of panes(layout.root)) if (p.active && isChatTab(p.active)) init.add(p.active);
    return init;
  });
  useEffect(() => {
    const currentTabs = new Set<string>();
    const activeNow: string[] = [];
    for (const p of panes(layout.root)) {
      for (const tid of p.tabs) if (isChatTab(tid)) currentTabs.add(tid);
      if (p.active && isChatTab(p.active)) activeNow.push(p.active);
    }
    setVisitedTabs((prev) => {
      let next: Set<string> | null = null;
      for (const tid of activeNow) {
        if (!prev.has(tid)) {
          next ??= new Set(prev);
          next.add(tid);
        }
      }
      for (const k of prev) {
        if (!currentTabs.has(k)) {
          next ??= new Set(prev);
          next.delete(k);
        }
      }
      return next ?? prev;
    });
  }, [layout]);

  // Persist Etudex's independent multi-pane layout.
  useEffect(() => {
    windowStore.set(ETUDEX_LAYOUT_KEY, JSON.stringify(layout));
  }, [layout]);

  // Drain any waiting chats, prune orphaned docked chats, and guarantee Etudex always has at least one blank chat tab.
  useLayoutEffect(() => {
    const coming = takeWaiting().map(chatTabId);
    if (coming.length) {
      setLayout((l) =>
        coming.reduce((acc, tid) => {
          const owner = panes(acc.root).find((p) => p.tabs.includes(tid));
          if (owner) return activate(acc, owner.id, tid);
          const focused = focusedPane(acc);
          const mode = isSoleBlankChat(focused) ? "replace" : "new";
          const opened = openIn(acc, acc.focus, tid, mode);
          return focusLayout(mode === "new" ? tabToEnd(ungroupTab(opened, acc.focus, tid), acc.focus, tid) : opened, acc.focus);
        }, l),
      );
      return;
    }
    const keys = new Set(panes(layout.root).flatMap((p) => p.tabs).filter(isChatTab).map(chatKey));
    if (keys.size === 0) {
      const tab = newBlankChat();
      setLayout((l) => (panes(l.root).some((p) => p.tabs.length > 0) ? l : single([tab], tab)));
      return;
    }
    dock.keep(keys);
  }, [layout, active]);

  const multi = count(layout.root) > 1;
  const allPanes = useMemo(() => panes(layout.root), [layout.root]);
  const geo = useMemo(() => (multi ? rects(layout.root) : null), [multi, layout.root]);

  useScreenLines(
    "etudex",
    !active
      ? null
      : allPanes.map((p, i) => {
          const metas = dockState().metas;
          const label = (tid: string) => metas[chatKey(tid)]?.title || "New chat";
          const front = p.active ? label(p.active) : "nothing";
          const which = allPanes.length > 1 ? `Etudex pane ${i + 1} of ${allPanes.length}${layout.focus === p.id ? " (focused)" : ""}` : "Etudex";
          return `${which}: showing "${front}"${p.tabs.length > 1 ? `; tabs open: ${p.tabs.map(label).join(", ")}` : ""}`;
        }),
  );

  const focusPane = useCallback((pane: string) => setLayout((l) => focusLayout(l, pane)), []);

  const pickIn = useCallback((pane: string, tid: string, mode: "replace" | "new" = "replace") => {
    setLayout((l) => {
      const owner = panes(l.root).find((p) => p.tabs.includes(tid));
      if (owner) return activate(l, owner.id, tid);
      return focusLayout(openIn(l, pane, tid, mode), pane);
    });
  }, []);

  const newChatTab = useCallback((pane: string) => {
    const tab = newBlankChat();
    setLayout((l) => {
      const opened = openIn(l, pane, tab, "new");
      return focusLayout(tabToEnd(ungroupTab(opened, pane, tab), pane, tab), pane);
    });
  }, []);

  const closeTabIn = useCallback((pane: string, tid: string) => {
    setLayout((l) => {
      const curPane = findPane(l.root, pane);
      if (!curPane) return l;
      if (count(l.root) === 1 && curPane.tabs.length <= 1) {
        // Closing the final chat tab resets Etudex cleanly to a fresh blank home chat.
        const fresh = newBlankChat();
        return single([fresh], fresh);
      }
      return closeLayoutTab(l, pane, tid);
    });
  }, []);

  const sideLayout = useCallback((tid: string, side: Side, beside?: string): Layout | null => {
    const l = layoutRef.current;
    const target = beside ?? l.focus;
    const owner = panes(l.root).find((p) => p.tabs.includes(tid));
    if (owner) return moveTab(l, owner.id, tid, { pane: target, side });
    if (count(l.root) === 1 && panes(l.root)[0].tabs.length === 0) return openIn(l, l.focus, tid, "new");
    return openSplit(l, target, tid, side);
  }, []);

  const openSide = useCallback(
    (tid: string, side: Side, beside?: string) => {
      const next = sideLayout(tid, side, beside);
      if (!next) {
        toast(count(layoutRef.current.root) >= MAX_PANES ? tr("notes.toast.maxPagesSplit") : tr("notes.toast.alreadyOpenAlone"));
        return;
      }
      setLayout(() => next);
    },
    [sideLayout, tr],
  );

  const chatToSide = useCallback(
    (pane: string, tid: string) => {
      const chat = dockState().chats.find((c) => c.key === chatKey(tid));
      if (!chat) return;
      dock.remove(chat.key);
      closeTabIn(pane, tid);
      chatToPanel(chat, activeRef.current ? "/notes" : undefined);
      // Right-side panel is hidden while on full-screen Etudex; step to Notebook so the popped-back chat is visible immediately.
      if (activeRef.current) navigate("/notes", { top: true });
    },
    [closeTabIn],
  );

  // ---- Dragging tabs, groups, and split dividers
  const [tabDrag, setTabDrag] = useState<TabDragView | null>(null);
  const lastDropZoneRef = useRef<TabDragView["zone"]>(null);
  const lastDropLineRef = useRef<TabDragView["line"]>(null);
  if (!tabDrag) {
    lastDropZoneRef.current = null;
    lastDropLineRef.current = null;
  } else {
    if (tabDrag.zone) lastDropZoneRef.current = tabDrag.zone;
    if (tabDrag.line) lastDropLineRef.current = tabDrag.line;
  }
  const dragEnded = useRef(0);
  const tabDragCleanupRef = useRef<(() => void) | null>(null);
  const splitResizeCleanupRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      tabDragCleanupRef.current?.();
      splitResizeCleanupRef.current?.();
    },
    [],
  );

  const runTabDrag = (
    pane: string | null,
    tabId: string,
    label: string,
    e: { clientX: number; clientY: number },
    apply: (drop: TabDrop | PanelDrop) => void,
  ) => {
    tabDragCleanupRef.current?.();
    const sx = e.clientX;
    const sy = e.clientY;
    let on = false;
    let moveRaf = 0;
    let pendingPt: { x: number; y: number } | null = null;
    let hit: Pick<TabDragView, "drop" | "zone" | "line" | "tint" | "into"> = { drop: null, zone: null, line: null };
    const flushMove = () => {
      if (moveRaf) {
        cancelAnimationFrame(moveRaf);
        moveRaf = 0;
      }
      const pt = pendingPt;
      pendingPt = null;
      if (!pt) return;
      hit = hitTabDrop(layoutRef.current, pane, tabId, pt.x, pt.y);
      setTabDrag({ pane: pane ?? "", note: tabId, label, x: pt.x, y: pt.y, tint: undefined, into: undefined, ...hit });
    };
    const detach = () => {
      if (moveRaf) {
        cancelAnimationFrame(moveRaf);
        moveRaf = 0;
      }
      pendingPt = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      document.body.classList.remove("note-tab-dragging");
      if (tabDragCleanupRef.current === detach) tabDragCleanupRef.current = null;
    };
    const move = (ev: PointerEvent) => {
      if (!on) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
        on = true;
        document.body.classList.add("note-tab-dragging");
      }
      pendingPt = { x: ev.clientX, y: ev.clientY };
      if (!moveRaf) moveRaf = requestAnimationFrame(flushMove);
    };
    const end = (ok: boolean) => {
      if (ok && on && pendingPt) {
        const pt = pendingPt;
        pendingPt = null;
        hit = hitTabDrop(layoutRef.current, pane, tabId, pt.x, pt.y);
      }
      detach();
      setTabDrag(null);
      if (!on) return;
      dragEnded.current = performance.now();
      const drop = hit.drop;
      if (ok && drop) apply(drop);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      end(false);
    };
    tabDragCleanupRef.current = detach;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
  };

  const startTabDrag = (pane: string, tid: string, e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const label = dockState().metas[chatKey(tid)]?.title || tr("notes.tabs.newChat");
    runTabDrag(pane, tid, label, e, (drop) => {
      if (drop === "panel") return chatToSide(pane, tid);
      setLayout((l) => moveTab(l, pane, tid, drop) ?? l);
    });
  };

  const startGroupDrag = (pane: string, g: TabGroup, e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    runTabDrag(pane, GROUP_DRAG + g.id, groupLabel(g), e, (drop) => {
      if (drop === "panel" || "side" in drop) return;
      setLayout((l) => moveGroup(l, pane, g.id, drop) ?? l);
    });
  };

  const area = useRef<HTMLDivElement>(null);
  const startResize = (bar: { path: string; dir: "row" | "col"; x: number; y: number; w: number; h: number }, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !area.current) return;
    e.preventDefault();
    splitResizeCleanupRef.current?.();
    const C = area.current.getBoundingClientRect();
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {}
    el.dataset.on = "";
    document.body.classList.add("note-split-resizing", bar.dir === "row" ? "is-row" : "is-col");
    const size = bar.dir === "row" ? bar.w * C.width : bar.h * C.height;
    const min = Math.min(0.45, 220 / Math.max(size, 1));
    let resizeRaf = 0;
    let pendingRatio: number | null = null;
    const commitRatio = () => {
      resizeRaf = 0;
      const next = pendingRatio;
      pendingRatio = null;
      if (next !== null) setLayout((l) => ({ ...l, root: setRatio(l.root, bar.path, next) }));
    };
    const move = (ev: PointerEvent) => {
      const f = bar.dir === "row" ? ((ev.clientX - C.left) / C.width - bar.x) / bar.w : ((ev.clientY - C.top) / C.height - bar.y) / bar.h;
      pendingRatio = Math.max(min, Math.min(1 - min, f));
      if (!resizeRaf) resizeRaf = requestAnimationFrame(commitRatio);
    };
    const up = () => {
      if (resizeRaf) {
        cancelAnimationFrame(resizeRaf);
        resizeRaf = 0;
      }
      if (pendingRatio !== null) {
        const next = pendingRatio;
        pendingRatio = null;
        setLayout((l) => ({ ...l, root: setRatio(l.root, bar.path, next) }));
      }
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      delete el.dataset.on;
      document.body.classList.remove("note-split-resizing", "is-row", "is-col");
      if (splitResizeCleanupRef.current === up) splitResizeCleanupRef.current = null;
    };
    splitResizeCleanupRef.current = up;
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  // ---- Register Etudex dock & screen opener bridges
  const dockHandlers = useRef<{
    dragIn(chat: DockedChat, meta: ChatMeta | undefined, e: { clientX: number; clientY: number }, taken: () => void): void;
    open(chat: DockedChat, meta: ChatMeta | undefined): void;
    openBeside(chat: DockedChat, meta: ChatMeta | undefined, fromConv: string): void;
  }>(null!);

  dockHandlers.current = {
    dragIn: (chat, meta, e, taken) => {
      if (!activeRef.current) return;
      runTabDrag(null, chatTabId(chat.key), meta?.title || tr("notes.tabs.newChat"), e, (drop) => {
        if (drop === "panel") return;
        dock.add(chat, meta);
        taken();
        setLayout((l) => dropPage(l, chatTabId(chat.key), drop) ?? l);
      });
    },
    open: (chat, meta) => {
      const tabId = chatTabId(chat.key);
      dock.add(chat, meta);
      setLayout((l) => {
        const owner = panes(l.root).find((p) => p.tabs.includes(tabId));
        if (owner) return activate(l, owner.id, tabId);
        const focused = focusedPane(l);
        // When opening a real conversation onto a sole blank home chat, replace it cleanly; new blank chats open beside.
        const mode = chat.conv !== null && isSoleBlankChat(focused) ? "replace" : "new";
        const opened = openIn(l, l.focus, tabId, mode);
        return focusLayout(mode === "new" ? tabToEnd(ungroupTab(opened, l.focus, tabId), l.focus, tabId) : opened, l.focus);
      });
      if (!isEtudexPath(appPath())) navigate("/agents", { top: true });
    },
    openBeside: (chat, meta, fromConv) => {
      const tabId = chatTabId(chat.key);
      dock.add(chat, meta);
      setLayout((l) => {
        const owner = panes(l.root).find((p) => p.tabs.includes(tabId));
        if (owner) return activate(l, owner.id, tabId);
        const ps = panes(l.root);
        const fromDocked = dockState().chats.find((c) => c.conv && c.conv === fromConv);
        const src = fromDocked ? ps.find((p) => p.tabs.includes(chatTabId(fromDocked.key)))?.id ?? null : null;
        if (!src) {
          const opened = openIn(l, l.focus, tabId, "new");
          return focusLayout(tabToEnd(ungroupTab(opened, l.focus, tabId), l.focus, tabId), l.focus);
        }
        const boxes = rects(l.root).panes;
        const me = boxes.find((r) => r.id === src);
        const others = boxes.filter((r) => r.id !== src);
        if (others.length && me) {
          const dist = (r: Rect) =>
            Math.hypot(r.x + r.w / 2 - (me.x + me.w / 2), r.y + r.h / 2 - (me.y + me.h / 2)) - (r.x >= me.x + me.w - 0.01 ? 10 : 0);
          const targetId = others.reduce((a, b) => (dist(b) < dist(a) ? b : a)).id;
          return focusLayout(openIn(l, targetId, tabId, "new"), targetId);
        }
        return openSplit(l, src, tabId, "right") ?? focusLayout(openIn(l, src, tabId, "new"), src);
      });
      if (!isEtudexPath(appPath())) navigate("/agents", { top: true });
    },
  };

  const openEtudexScreenRef = useRef<(route: string, how: ScreenOpen) => void>(() => {});
  openEtudexScreenRef.current = (_route, how) => {
    if (how === "here") {
      if (!isEtudexPath(appPath())) navigate("/agents", { top: true });
      return;
    }
    const tab = newBlankChat();
    if (how === "side") {
      const cur = layoutRef.current;
      const isEmpty = count(cur.root) === 1 && panes(cur.root)[0].tabs.length === 0;
      if (isEmpty) {
        setLayout((x) => focusLayout(openIn(x, x.focus, tab, "new"), x.focus));
      } else {
        const next = openSplit(cur, cur.focus, tab, "right");
        if (next) setLayout(() => next);
        else {
          toast(tr("notes.toast.maxPanesSplit"));
          setLayout((x) => focusLayout(tabToEnd(ungroupTab(openIn(x, x.focus, tab, "new"), x.focus, tab), x.focus, tab), x.focus));
        }
      }
    } else {
      setLayout((x) => {
        const opened = openIn(x, x.focus, tab, "new");
        return focusLayout(tabToEnd(ungroupTab(opened, x.focus, tab), x.focus, tab), x.focus);
      });
    }
    if (!isEtudexPath(appPath())) navigate("/agents", { top: true });
  };

  useEffect(() => {
    registerEtudex({
      dragIn: (...a) => dockHandlers.current.dragIn(...a),
      open: (...a) => dockHandlers.current.open(...a),
      openBeside: (...a) => dockHandlers.current.openBeside(...a),
    });
    registerEtudexOpener((r, how) => openEtudexScreenRef.current(r, how));
    return () => {
      registerEtudex(null);
      registerEtudexOpener(null);
    };
  }, []);

  // ---- Keyboard shortcuts when Etudex is active: ⌘T new chat, ⌘W close chat, ⌘1..9 switch tab
  const tabKeysRef = useRef<(k: TabShortcut) => void>(() => {});
  tabKeysRef.current = (k) => {
    const pane = layoutRef.current.focus;
    if (k === "new") return newChatTab(pane);
    const node = findPane(layoutRef.current.root, pane);
    if (!node) return;
    if (typeof k === "object") {
      const visible = node.tabs.filter((tid) => !groupOf(node, tid)?.collapsed);
      const list = visible.length ? visible : node.tabs;
      const target = k.pick === 9 ? list[list.length - 1] : list[k.pick - 1];
      if (target) pickIn(pane, target);
      return;
    }
    if (node.active) closeTabIn(pane, node.active);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const k = tabShortcut(e);
      if (!k || !activeRef.current || inAskPanel()) return;
      e.preventDefault();
      tabKeysRef.current(k);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const zoomPane = useWorkspaceZoom({ phone, activeRef, layoutRef, setLayout }, null, { focusPane });

  // ---- Tab groups, pinned tab icons, and tab context menu
  const [editingGroup, setEditingGroupNow] = useState<string | null>(null);
  const cardOpened = useRef(0);
  const setEditingGroup = (id: string | null) => {
    if (id) cardOpened.current = performance.now();
    setEditingGroupNow(id);
  };
  const groupActs = (pane: string): GroupActions => ({
    editing: editingGroup,
    setEditing: setEditingGroup,
    edit: (gid, patch) => setLayout((l) => editGroup(l, pane, gid, patch)),
    ungroup: (gid) => setLayout((l) => ungroup(l, pane, gid)),
    close: (gid) => (findPane(layoutRef.current.root, pane)?.groups?.find((g) => g.id === gid)?.tabs ?? []).forEach((t) => closeTabIn(pane, t)),
    drag: (g, e) => startGroupDrag(pane, g, e),
    clickable: () => performance.now() - dragEnded.current > 250,
    settled: () => performance.now() - cardOpened.current > 450,
    target: tabDrag?.into ?? null,
    moving: tabDrag?.note.startsWith(GROUP_DRAG) ? tabDrag.note.slice(GROUP_DRAG.length) : null,
  });

  const [iconFor, setIconForNow] = useState<string | null>(null);
  const setIconFor = (v: string | null) => {
    if (v) cardOpened.current = performance.now();
    setIconForNow(v);
  };
  const iconActs = (pane: string): IconActions => ({
    editing: iconFor?.startsWith(pane + "\n") ? iconFor.slice(pane.length + 1) : null,
    setEditing: (t) => setIconFor(t ? `${pane}\n${t}` : null),
    set: (t, icon) => setLayout((l) => setTabIcon(l, pane, t, icon)),
    settled: () => performance.now() - cardOpened.current > 450,
  });

  const tabMenu = (pane: string, tid: string): MenuEntry[] => {
    const p = findPane(layout.root, pane);
    const others = (p?.tabs.length ?? 0) > 1;
    const pinned = isPinned(p, tid);
    const mine = groupOf(p, tid);
    return [
      { label: pinned ? tr("notes.menu.unpin") : tr("notes.menu.pin"), onSelect: () => setLayout((l) => pinTab(l, pane, tid, !pinned)) },
      ...(pinned
        ? [{ label: p?.icons?.[tid] ? tr("notes.menu.changeIcon") : tr("notes.menu.setIcon"), onSelect: () => void setTimeout(() => setIconFor(`${pane}\n${tid}`), 180) }]
        : []),
      {
        label: tr("notes.menu.addToNewGroup"),
        onSelect: () => {
          const gid = newGroupId();
          setLayout((l) => groupTabs(l, pane, [tid], gid));
          setTimeout(() => setEditingGroup(gid), 180);
        },
      },
      ...(p?.groups ?? [])
        .filter((g) => g.id !== mine?.id)
        .map((g) => ({ label: tr("notes.menu.addToGroup", { group: groupLabel(g) }), dot: g.color, onSelect: () => setLayout((l) => groupTabs(l, pane, [tid], g.id)) })),
      ...(mine ? [{ label: tr("notes.menu.removeFromGroup"), onSelect: () => setLayout((l) => ungroupTab(l, pane, tid)) }] : []),
      "sep",
      { label: tr("notes.menu.splitRight"), disabled: !sideLayout(tid, "right", pane), onSelect: () => openSide(tid, "right", pane) },
      { label: tr("notes.menu.splitDown"), disabled: !sideLayout(tid, "bottom", pane), onSelect: () => openSide(tid, "bottom", pane) },
      { label: tr("notes.menu.moveToSidePanel"), onSelect: () => chatToSide(pane, tid) },
      "sep",
      { label: tr("notes.menu.close"), onSelect: () => closeTabIn(pane, tid) },
      {
        label: tr("notes.menu.closeOtherTabs"),
        disabled: !others,
        onSelect: () => {
          setLayout((l) => {
            const paneNode = findPane(l.root, pane);
            const drop = (paneNode?.tabs ?? []).filter((t) => t !== tid && !isPinned(paneNode, t));
            return drop.reduce((acc, t) => closeLayoutTab(acc, pane, t), activate(l, pane, tid));
          });
        },
      },
    ];
  };


  return (
    <div className="notes-shell" data-etudex-room>
      <EtudexStatusSync layout={layout} active={active} />
      <div ref={area} className={cn("notes-split", multi && "is-multi")} data-panes={allPanes.length}>
        {allPanes.map((p) => {
          const g = geo?.panes.find((r) => r.id === p.id);
          const showTabs = shouldShowPaneTabs(p, multi);
          const strip = showTabs ? (
            <NoteTabs
              scope="etudex"
              active={active}
              pane={p.id}
              node={p}
              groupAct={groupActs(p.id)}
              iconAct={iconActs(p.id)}
              tabs={p.tabs}
              all={EMPTY_NOTES}
              current={p.active}
              onPick={(t) => performance.now() - dragEnded.current > 250 && pickIn(p.id, t)}
              onClose={(t) => closeTabIn(p.id, t)}
              onDrag={(t, e) => startTabDrag(p.id, t, e)}
              menu={(t) => tabMenu(p.id, t)}
              dragging={tabDrag?.pane === p.id ? tabDrag.note : null}
            />
          ) : null;
          const isTopLeft = !g || (g.x < 0.001 && g.y < 0.001);
          const drawerBtn =
            isTopLeft && dockedDrawer !== "agents" ? (
              <button
                type="button"
                className="note-drawer-btn"
                data-drawer-expand="agents"
                onClick={() => toggleSidebarDrawer("agents")}
                aria-label={tr("shell.context.openSidebar")}
                title={tr("shell.context.openSidebar")}
              >
                <ChevronsRight className="size-4" />
              </button>
            ) : null;
          const plus = (
            <button
              type="button"
              className="note-tab-plus"
              data-etudex-new-chat
              onClick={() => newChatTab(p.id)}
              aria-label={tr("agent.newChat")}
              title={tr("agent.newChat")}
            >
              <Plus className="size-4" />
            </button>
          );
          const zoom = paneZoom(p);
          return (
            <div
              key={p.id}
              className={cn("note-pane-box", g && g.x > 0.001 && "has-left", g && g.y > 0.001 && "has-top")}
              style={g ? { left: `${g.x * 100}%`, top: `${g.y * 100}%`, width: `${g.w * 100}%`, height: `${g.h * 100}%` } : undefined}
            >
              <section
                data-pane={p.id}
                data-pane-note={p.active ?? ""}
                data-pane-kind="chat"
                data-zoom={zoom !== 1 ? "" : undefined}
                style={zoom !== 1 ? ({ "--pane-zoom": zoom } as React.CSSProperties) : undefined}
                className={cn("notes-main note-pane", multi && layout.focus === p.id && "is-focus")}
                onPointerDownCapture={() => focusPane(p.id)}
                onFocusCapture={() => focusPane(p.id)}
              >
                {zoom !== 1 && (
                  <button
                    key={zoom}
                    type="button"
                    className="pane-zoom-pill"
                    onClick={() => zoomPane(p.id, 0)}
                    title={`${tr("notes.pane.resetZoomTooltip")} (Ctrl 0)`}
                  >
                    {fmtFixedPercent(zoom, 0)}
                  </button>
                )}
                {p.tabs
                  .filter((tid) => isChatTab(tid) && (tid === p.active || visitedTabs.has(tid) || !!dockState().metas[chatKey(tid)]?.busy))
                  .map((tid) => (
                    <ChatPage
                      key={tid}
                      id={tid}
                      active={tid === p.active}
                      roomActive={active}
                      drawer={tid === p.active ? drawerBtn : null}
                      strip={tid === p.active ? strip : null}
                      plus={tid === p.active ? plus : null}
                      onFocus={() => focusPane(p.id)}
                    />
                  ))}
              </section>
            </div>
          );
        })}
        {geo?.bars.map((b) => (
          <div
            key={b.path}
            role="separator"
            aria-orientation={b.dir === "row" ? "vertical" : "horizontal"}
            aria-label={tr("notes.pane.resizeAria")}
            className={cn("note-split-bar", b.dir === "row" ? "is-row" : "is-col")}
            style={
              b.dir === "row"
                ? { left: `${(b.x + b.w * b.r) * 100}%`, top: `${b.y * 100}%`, height: `${b.h * 100}%` }
                : { top: `${(b.y + b.h * b.r) * 100}%`, left: `${b.x * 100}%`, width: `${b.w * 100}%` }
            }
            onPointerDown={(e) => startResize(b, e)}
            onDoubleClick={() => setLayout((l) => ({ ...l, root: setRatio(l.root, b.path, 0.5) }))}
          />
        ))}
      </div>
      {tabDrag &&
        createPortal(
          <>
            {(tabDrag.zone ?? lastDropZoneRef.current) &&
              (() => {
                const z = (tabDrag.zone ?? lastDropZoneRef.current)!;
                return (
                  <div
                    className={cn("note-drop-zone", !tabDrag.zone && "is-hidden")}
                    style={{ left: z.x, top: z.y, width: z.w, height: z.h }}
                  />
                );
              })()}
            {(tabDrag.line ?? lastDropLineRef.current) &&
              (() => {
                const l = (tabDrag.line ?? lastDropLineRef.current)!;
                return (
                  <div
                    className={cn("note-drop-tabline", !tabDrag.line && "is-hidden")}
                    style={{ left: l.x, top: l.y, height: l.h, ...(tabDrag.tint ? { background: tabDrag.tint } : {}) }}
                  />
                );
              })()}
            <div
              className="note-tab-ghost"
              style={{
                transform: `translate(${Math.min(tabDrag.x + 14, window.innerWidth - 214)}px, ${Math.min(tabDrag.y + 12, window.innerHeight - 40)}px)`,
              }}
            >
              {tabDrag.label}
            </div>
          </>,
          document.body,
        )}
      {(typeof __ETUDE_BROWSER__ === "undefined" || !__ETUDE_BROWSER__) && terminal?.docked && <div ref={terminal.slot} className="etudex-terminal-slot" />}
    </div>
  );
}
