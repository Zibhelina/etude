import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { t as tr } from "@/lib/i18n";
import { isFsId } from "@/lib/api";
import { addBeforeNavigate, navigate, registerScreenPaneNavigator } from "@/lib/router";
import { setNotesView } from "@/lib/sidebar-slot";
import { getWorkspaceHome } from "@/lib/sidebar-prefs";
import { findBestDocTab, findExistingStartTab, isEtudexPath, isNotesPath, planCloseLastTab } from "@/lib/workbench-nav";
import { isStartTab, newStartTab } from "@/components/note-start";
import { OPEN_NOTE_EVENT, type OpenNoteDetail } from "@/components/agent-rich";
import { isChatTab } from "@/lib/agent-dock";
import { hasScreenGuards, isScreenTab, registerScreenOpener, requestScreenExit, screenTabs, screenOf, type ScreenOpen } from "@/lib/screen-tabs";
import { inAskPanel, tabShortcut, type TabShortcut } from "@/lib/tab-keys";
import { canWebTabs, focusAddress, isWebTab, linksInTabs, useWebSettings, webBridge, webTabOfGuest, webTabs } from "@/lib/web-tabs";
import { activate, closeTab as closeLayoutTab, count, findPane, focus as focusLayout, focusedPane, groupOf, isPinned, MAX_PANES, moveTab, openIn, openSplit, panes, prune, rects, tabToEnd, ungroupTab, type Layout, type Rect, type Side } from "@/lib/note-layout";
import { tabScroll } from "@/lib/tab-scroll";
import { windowStore } from "@/lib/window-store";
import { LAYOUT_KEY, loadLayout } from "./helpers";
import { type TabMode } from "./tree";
import type { NoteWriteCoordinator } from "./note-write-coordinator";
import type { NotebookTree } from "./use-notebook-tree";

export function useWorkspaceLayout(id: string | null, active: boolean, phone: boolean, writes: NoteWriteCoordinator) {
  const activeRef = useRef(active);
  activeRef.current = active;
  const wasActiveRef = useRef(active);
  useEffect(() => {
    wasActiveRef.current = active;
  }, [active]);
  // Each pane's live scroll capturer, called right before tab switches or layout changes.
  const captureScroll = useRef(new Map<string, () => void>()).current;
  const captureAllScrolls = useCallback(() => {
    for (const fn of captureScroll.values()) fn();
  }, [captureScroll]);

  const registerScroll = useCallback((pane: string, fn: () => void) => {
    captureScroll.set(pane, fn);
    return () => {
      if (captureScroll.get(pane) === fn) captureScroll.delete(pane);
    };
  }, [captureScroll]);

  // ---- panes and their tabs. Desktop only: a phone shows one page at a time, from the address.
  const [layout, applyLayout] = useState<Layout>(() => loadLayout(!phone));
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const setLayout = useCallback((update: (current: Layout) => Layout) => {
    if (!hasScreenGuards()) return applyLayout(update);
    // Check the proposed change outside React's updater. A split can remove
    // more than one editor, but simply focusing a neighbour unmounts none.
    const current = layoutRef.current;
    const next = update(current);
    const leaving = panes(current.root).flatMap(({ id, active }) =>
      isScreenTab(active) && findPane(next.root, id)?.active !== active ? [active] : [],
    );
    requestScreenExit(leaving, () => applyLayout((l) => l === current ? next : update(l)));
  }, []);
  const splitResizingRef = useRef(false);
  useEffect(() => {
    if (!splitResizingRef.current) windowStore.set(LAYOUT_KEY, JSON.stringify(layout));
  }, [layout]);
  // Capture exact pre-mutation Notebook scroll right before navigating away to Etudex or an App Room.
  useEffect(() => {
    if (phone) return;
    return addBeforeNavigate((to) => {
      if (!activeRef.current) return;
      const destPath = new URL(to, location.origin).pathname;
      if (!isNotesPath(destPath)) captureAllScrolls();
    });
  }, [phone, captureAllScrolls]);
  // Opt-in split ScreenPanes inside the Workbench keep their own internal links inside that ScreenPane.
  useEffect(() => {
    if (phone) return;
    registerScreenPaneNavigator((paneTabId, to) => {
      if (!activeRef.current || !screenTabs.has(paneTabId)) return false;
      const live = panes(layoutRef.current.root).some((p) => p.active === paneTabId);
      if (!live) return false;
      requestScreenExit([paneTabId], () => screenTabs.go(paneTabId, to));
      return true;
    });
    return () => registerScreenPaneNavigator(null);
  }, [phone]);
  const multi = !phone && count(layout.root) > 1;
  const current = phone ? id : (focusedPane(layout)?.active ?? null);
  return {
    id, active, activeRef, wasActiveRef, phone, writes, layout, layoutRef, applyLayout, setLayout,
    splitResizingRef, multi, current, registerScroll, captureAllScrolls,
  };
}

export type WorkspaceLayout = ReturnType<typeof useWorkspaceLayout>;

export function useWorkspaceNavigation(
  workspace: WorkspaceLayout,
  notebook: NotebookTree,
  syncNotebookUrl: (id: string | null) => void,
  evictNote: (id: string) => void,
) {
  const { active, activeRef, wasActiveRef, id, current, phone, layout, layoutRef, setLayout, applyLayout, captureAllScrolls, writes } = workspace;
  const { list, reloadFor, diskGone } = notebook;
  // The address opens a page in the focused pane (a plain click in the sidebar, a link, Ctrl+K), or goes to the
  // pane where it's already open. With nothing open, ONE NoteStart opens (never duplicating NoteStart).
  const lastId = useRef<string | null | undefined>(undefined);
  const preserveFocusOnSurface = useRef(false);
  useEffect(() => {
    if (phone) return;
    // Notebook stays mounted warm behind Etudex and App Rooms: never mutate layout or URL while backgrounded.
    if (!active) {
      lastId.current = undefined;
      return;
    }
    if (!list) return;
    const effectiveId = isChatTab(id) ? null : id;
    if (lastId.current === effectiveId) return;
    lastId.current = effectiveId;
    const l = layoutRef.current;
    const captureIfLive = () => {
      if (wasActiveRef.current) captureAllScrolls();
    };
    if (!effectiveId) {
      const focused = focusedPane(l);
      let front = focused?.active ?? null;
      if (preserveFocusOnSurface.current) {
        preserveFocusOnSurface.current = false;
        if (front && !isChatTab(front)) {
          lastId.current = front;
          lastActive.current = front;
          syncNotebookUrl(front);
          return;
        }
      }
      if (front && !isScreenTab(front) && !isChatTab(front)) {
        lastId.current = front;
        syncNotebookUrl(front);
        return;
      }
      const bestDoc = findBestDocTab(l);
      if (bestDoc) {
        captureIfLive();
        setLayout((x) => activate(x, bestDoc.paneId, bestDoc.tabId));
        front = bestDoc.tabId;
      } else {
        const existingStart = findExistingStartTab(l);
        if (existingStart) {
          captureIfLive();
          setLayout((x) => activate(x, existingStart.paneId, existingStart.tabId));
          front = existingStart.tabId;
        } else {
          captureIfLive();
          const t = newStartTab();
          setLayout((x) => openIn(x, x.focus, t, "new"));
          front = t;
        }
      }
      if (front) {
        lastId.current = front;
        syncNotebookUrl(front);
      }
      return;
    }
    captureIfLive();
    const newTab = new URLSearchParams(location.search).get("tab") === "new";
    if (newTab) syncNotebookUrl(effectiveId);
    setLayout((x) => {
      const owner = panes(x.root).find((p) => p.tabs.includes(effectiveId));
      if (owner) return activate(x, owner.id, effectiveId);
      const front = focusedPane(x)?.active ?? null;
      const mode = newTab || isScreenTab(front) ? "new" : "replace";
      return openIn(x, x.focus, effectiveId, mode);
    });
  }, [id, list, phone, active, captureAllScrolls]);
  const lastActive = useRef(current);
  // …and the address follows the focused pane's tab ONLY while Notebook is active (never hijacking Etudex or App Room URLs).
  useEffect(() => {
    if (phone) return;
    if (!active) {
      lastActive.current = current;
      return;
    }
    if (lastActive.current === current) return;
    lastActive.current = current;
    lastId.current = current;
    if (current !== id) syncNotebookUrl(current);
  }, [current, phone, active, id]);
  // Prune any legacy /agents or /etudex screen tabs or stray chat:* tabs from Notebook (chats live strictly in Etudex).
  useEffect(() => {
    if (phone) return;
    const isForbidden = (t: string) => isChatTab(t) || (isScreenTab(t) && isEtudexPath(screenOf(screenTabs.route(t) ?? "/")));
    if (!panes(layout.root).some((p) => p.tabs.some(isForbidden))) return;
    setLayout((l) => prune(l, (t) => !isForbidden(t)));
  }, [layout, phone]);
  // Pages that were archived or deleted leave their tabs.
  useEffect(() => {
    if (!list) return;
    const ids = new Set(list.map((n) => n.id));
    setLayout((l) => {
      const keep = (x: string) => ids.has(x) || writes.has(x) || isStartTab(x) || (isScreenTab(x) && screenTabs.has(x) && !isEtudexPath(screenOf(screenTabs.route(x) ?? "/"))) || (isWebTab(x) && webTabs.has(x)) || (isFsId(x) && !diskGone(x));
      for (const p of panes(l.root)) for (const t of p.tabs) if (!keep(t)) tabScroll.clear(p.id, t);
      const next = prune(l, keep);
      if (!phone && activeRef.current && list.length > 0 && count(next.root) === 1) {
        const only = panes(next.root)[0];
        if (only.tabs.length === 0) return openIn(next, only.id, newStartTab(), "new");
      }
      return next;
    });
  }, [list]);
  // Keep web tabs and split screen tabs in sync with Notebook's open tabs (Etudex owns docked chats).
  useEffect(() => {
    if (phone) return;
    // A web tab that closed forgets its page (in the desktop app; elsewhere they stay for when it's opened there).
    if (canWebTabs()) webTabs.keep(new Set(panes(layout.root).flatMap((p) => p.tabs).filter(isWebTab)));
    // A screen tab that closed forgets its route.
    screenTabs.keep(new Set(panes(layout.root).flatMap((p) => p.tabs).filter(isScreenTab)));
  }, [layout, phone]);

  /** Opening a page in a pane: a plain click replaces the pane's current tab, like a browser; "new" opens a tab
   *  next to it, "background" adds it without going there. A page already open in another pane goes there. */
  const pickIn = useCallback(
    (pane: string, pid: string, mode: "replace" | "new" | "background" = "replace") => {
      if (phone) return navigate(`/notes?id=${encodeURIComponent(pid)}`);
      if (mode !== "background") captureAllScrolls();
      setLayout((l) => {
        const owner = panes(l.root).find((p) => p.tabs.includes(pid));
        if (owner) return mode === "background" ? l : activate(l, owner.id, pid);
        const front = findPane(l.root, pane)?.active ?? null;
        const effectiveMode = mode === "replace" && (isChatTab(front) || isScreenTab(front)) ? "new" : mode;
        const next = openIn(l, pane, pid, effectiveMode);
        return mode === "background" ? next : focusLayout(next, pane);
      });
    },
    [phone, captureAllScrolls],
  );
  const pick = useCallback((pid: string, tab?: TabMode) => pickIn(layoutRef.current.focus, pid, tab ?? "replace"), [pickIn]);
  const focusPane = useCallback((pane: string) => setLayout((l) => focusLayout(l, pane)), []);
  const closeTabIn = useCallback(async (pane: string, tid: string) => {
    if (writes.has(tid) && !(await writes.ready([tid]))) return false;
    const curLayout = layoutRef.current;
    const curPane = findPane(curLayout.root, pane);
    if (!curPane?.tabs.includes(tid)) return;
    captureAllScrolls();
    tabScroll.clear(pane, tid);
    if (count(curLayout.root) === 1 && curPane.tabs.length <= 1) {
      const action = planCloseLastTab(tid, getWorkspaceHome());
      if (action.kind === "noop") return;
      if (action.kind === "leave-workbench") {
        requestScreenExit([tid], () => {
          applyLayout((l) => closeLayoutTab(l, pane, tid));
          if (activeRef.current) navigate(action.to, { top: true });
        });
        return;
      }
      setLayout((l) => openIn(l, pane, newStartTab(), "replace"));
      return;
    }
    setLayout((l) => closeLayoutTab(l, pane, tid));
  }, [captureAllScrolls, writes]);

  const closeOthers = async (pane: string, tid: string) => {
    const p = findPane(layoutRef.current.root, pane);
    const drop = (p?.tabs ?? []).filter((t) => t !== tid && !isPinned(p, t));
    if (!(await writes.ready(drop))) return false;
    captureAllScrolls();
    for (const t of drop) tabScroll.clear(pane, t);
    setLayout((l) => drop.reduce((acc, t) => closeLayoutTab(acc, pane, t), activate(l, pane, tid)));
    return true;
  };

  /** Tabs showing something that's gone (a file moved to the trash, or anything in a folder that was) close. A pane left with none shows the start page. */
  const closeGone = useCallback((ids: string[]) => {
    captureAllScrolls();
    for (const id of ids) evictNote(id);
    const gone = (tid: string) => ids.some((id) => tid === id || tid.startsWith(`${id}/`));
    setLayout((l) => {
      let next = l;
      for (const p of panes(l.root))
        for (const tid of p.tabs) {
          if (!gone(tid)) continue;
          tabScroll.clear(p.id, tid);
          const cur = findPane(next.root, p.id);
          if (!cur?.tabs.includes(tid)) continue;
          next = count(next.root) === 1 && cur.tabs.length <= 1 ? openIn(next, p.id, newStartTab(), "replace") : closeLayoutTab(next, p.id, tid);
        }
      return next;
    });
  }, [captureAllScrolls]);

  /** A page in a new pane beside one (the focused pane unless said), moving it there if it's open elsewhere. */
  const sideLayout = (pid: string, side: Side, beside?: string): Layout | null => {
    const l = layoutRef.current;
    const target = beside ?? l.focus;
    const owner = panes(l.root).find((p) => p.tabs.includes(pid));
    if (owner) return moveTab(l, owner.id, pid, { pane: target, side });
    if (count(l.root) === 1 && panes(l.root)[0].tabs.length === 0) return openIn(l, l.focus, pid, "new");
    return openSplit(l, target, pid, side);
  };
  const openSide = async (pid: string, side: Side, beside?: string) => {
    if (!sideLayout(pid, side, beside)) {
      toast(count(layoutRef.current.root) >= MAX_PANES ? tr("notes.toast.maxPagesSplit") : tr("notes.toast.alreadyOpenAlone"));
      return;
    }
    captureAllScrolls();
    if (!(await writes.ready([pid]))) return false;
    const next = sideLayout(pid, side, beside);
    if (next) {
      setLayout(() => next);
      if (!activeRef.current) {
        lastActive.current = pid;
        lastId.current = pid;
        navigate(`/notes?id=${encodeURIComponent(pid)}`, { top: true });
      }
    }
  };

  // A reply that opens a note (::open{note=...} or clicking a /notes?id=... link in Etudex or the right sidebar):
  // - background: true (auto ::open from full-screen Etudex) silently opens/prepares the tab in Notebook WITHOUT navigating away.
  // - background: false/undefined opens/focuses the note tab in Notebook AND navigates to /notes?id=... when Notebook isn't active.
  const openSideRef = useRef(openSide);
  openSideRef.current = openSide;
  const openNoteFromChatRef = useRef<(pid: string, opts?: { background?: boolean; side?: Side; split?: boolean }) => void>(() => {});
  openNoteFromChatRef.current = (pid, opts) => {
    const bg = !!opts?.background;
    if (!bg && activeRef.current) captureAllScrolls();
    const l = layoutRef.current;
    const ps = panes(l.root);
    const show = () => {
      if (!bg && !activeRef.current) {
        lastActive.current = pid;
        lastId.current = pid;
        navigate(`/notes?id=${encodeURIComponent(pid)}`, { top: true });
      }
    };
    const owner = ps.find((p) => p.tabs.includes(pid));
    if (owner) {
      setLayout((x) => focusLayout(activate(x, owner.id, pid), owner.id));
      return show();
    }
    if (!bg && opts?.split && opts.side && activeRef.current && sideLayout(pid, opts.side)) {
      void openSideRef.current(pid, opts.side);
      return;
    }
    setLayout((x) => {
      const existing = panes(x.root).find((p) => p.tabs.includes(pid));
      if (existing) return focusLayout(activate(x, existing.id, pid), existing.id);
      const focused = focusedPane(x);
      const mode = isStartTab(focused?.active) ? "replace" : "new";
      return focusLayout(openIn(x, x.focus, pid, mode), x.focus);
    });
    show();
  };
  useEffect(() => {
    if (phone) return;
    const h = (e: Event) => {
      const d = (e as CustomEvent<OpenNoteDetail>).detail;
      if (!d?.note || isChatTab(d.note)) return;
      d.handled = true;
      void reloadFor(d.note)
        .catch(() => {})
        .then(() => {
          const agentSidebarOpen = Boolean(document.querySelector('[data-shell-root][data-agent-open="true"]'));
          openNoteFromChatRef.current(d.note, {
            background: d.background,
            side: d.side,
            split: d.mode === "split" || (d.mode !== "tab" && !agentSidebarOpen),
          });
        });
    };
    window.addEventListener(OPEN_NOTE_EVENT, h);
    return () => window.removeEventListener(OPEN_NOTE_EVENT, h);
  }, [phone, reloadFor]);

  // Web links (desktop app): a link clicked in Etude opens as a web tab beside where it was clicked: in the pane next
  // to it, or in a new one on its right when it's alone; from the side panel, in the focused pane. A page's own
  // new-window links open as a tab next to it. The same address already open just comes to the front.
  const openWebRef = useRef<(url: string, from: string | null, opts?: { after?: string; background?: boolean }) => void>(() => {});
  openWebRef.current = (url, from, opts) => {
    if (!opts?.background) captureAllScrolls();
    const l = layoutRef.current;
    const ps = panes(l.root);
    const there = webTabs.find(url, ps.flatMap((p) => p.tabs));
    // Off the Workbench (a chat in the side panel on an App Room), the Workbench surfaces showing it.
    const show = (tab: string) => {
      if (!activeRef.current) {
        lastActive.current = tab;
        lastId.current = tab;
        navigate(`/notes?id=${encodeURIComponent(tab)}`, { top: true });
      }
    };
    if (there) {
      const owner = ps.find((p) => p.tabs.includes(there))!;
      setLayout((x) => focusLayout(activate(x, owner.id, there), owner.id));
      return show(there);
    }
    const id = webTabs.create(url);
    const src = from && findPane(l.root, from) ? from : null;
    const boxes = rects(l.root).panes;
    const me = boxes.find((r) => r.id === src);
    const others = boxes.filter((r) => r.id !== src);
    if (!src || opts?.after) pickIn(src ?? l.focus, id, opts?.background ? "background" : "new");
    else if (others.length && me) {
      // The pane on its right, else the nearest one.
      const d = (r: Rect) => Math.hypot(r.x + r.w / 2 - (me.x + me.w / 2), r.y + r.h / 2 - (me.y + me.h / 2)) - (r.x >= me.x + me.w - 0.01 ? 10 : 0);
      pickIn(others.reduce((a, b) => (d(b) < d(a) ? b : a)).id, id, "new");
    } else if (openSplit(l, src, id, "right")) setLayout((x) => openSplit(x, src, id, "right") ?? openIn(x, src, id, "new"));
    else pickIn(src, id, "new");
    if (!opts?.background) show(id);
  };
  const webSettings = useWebSettings();
  useEffect(() => {
    const bridge = webBridge();
    if (!bridge || phone) return;
    const on = linksInTabs();
    void bridge.takeLinks(on);
    // Where the last press was: the pane (or the side panel) a link clicked there came from.
    let from: { pane: string | null; panel: boolean; at: number } = { pane: null, panel: false, at: 0 };
    const press = (e: Event) => {
      const t = e.target as Element | null;
      from = { pane: t?.closest?.<HTMLElement>("[data-pane]")?.dataset.pane ?? null, panel: !!t?.closest?.("[data-agent-panel]"), at: Date.now() };
    };
    // Off the Notebook, only a chat's link brings it up (a card's link while studying goes to the browser).
    const here = (panel: boolean) => activeRef.current || panel;
    // A plain click on a web link in Etude (a chat's citation, a link in a page). Shift opens it in the browser.
    const click = (e: MouseEvent) => {
      if (!on || e.defaultPrevented || e.button !== 0 || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      if (!a || a.hasAttribute("download") || a.closest("[contenteditable=true]")) return;
      const href = a.href;
      if (!/^https?:\/\//i.test(href) || new URL(href).origin === location.origin) return;
      e.preventDefault();
      if (e.shiftKey || !here(!!a.closest("[data-agent-panel]"))) return void bridge.outside(href);
      openWebRef.current(href, a.closest<HTMLElement>("[data-pane]")?.dataset.pane ?? null);
    };
    document.addEventListener("pointerdown", press, true);
    window.addEventListener("click", click);
    const offOpen = bridge.onOpen(({ url, guest, background }) => {
      if (guest != null) {
        const tab = webTabOfGuest(guest);
        const pane = tab ? panes(layoutRef.current.root).find((p) => p.tabs.includes(tab))?.id ?? null : null;
        return openWebRef.current(url, pane, { after: tab, background });
      }
      const recent = Date.now() - from.at < 4000;
      if (!here(recent && from.panel)) return void bridge.outside(url);
      openWebRef.current(url, recent ? from.pane : null);
    });
    // App shortcuts pressed in a page: Ctrl+L is its address bar; the rest go to the app as if pressed here.
    const offKey = bridge.onKey((k) => {
      const tab = webTabOfGuest(k.guest);
      if (tab && k.key.toLowerCase() === "l" && (k.ctrl || k.meta) && !k.alt) return focusAddress(tab);
      const el = (tab && document.querySelector(`webview[data-web-tab="${CSS.escape(tab)}"]`)) || document.body;
      el.dispatchEvent(new KeyboardEvent("keydown", { key: k.key, code: k.code, ctrlKey: k.ctrl, metaKey: k.meta, altKey: k.alt, shiftKey: k.shift, bubbles: true, cancelable: true }));
    });
    return () => {
      void bridge.takeLinks(false);
      document.removeEventListener("pointerdown", press, true);
      window.removeEventListener("click", click);
      offOpen();
      offKey();
    };
  }, [phone, webSettings]);

  // From an App Room, a page picked in the sidebar drawer opens and surfaces the Workbench.
  const pickFromAway = (pid: string, tab?: TabMode) => {
    pick(pid, tab);
    lastActive.current = pid;
    lastId.current = pid;
    navigate(`/notes?id=${encodeURIComponent(pid)}`, { top: true });
  };
  // The sidebar always shows the pages now; the chats live in the Agents drawer and chat tabs.
  useEffect(() => setNotesView("pages"), []);
  const surfaceWorkbenchTab = (tabId: string) => {
    lastActive.current = tabId;
    lastId.current = tabId;
    navigate(`/notes?id=${encodeURIComponent(tabId)}`, { top: true });
  };
  const openTabToSide = (tabId: string) => {
    if (activeRef.current) captureAllScrolls();
    const cur = layoutRef.current;
    const isEmpty = count(cur.root) === 1 && panes(cur.root)[0].tabs.length === 0;
    if (isEmpty) {
      setLayout((x) => focusLayout(openIn(x, x.focus, tabId, "new"), x.focus));
    } else {
      const next = openSplit(cur, cur.focus, tabId, "right");
      if (next) setLayout(() => next);
      else {
        toast(tr("notes.toast.maxPanesSplit"));
        setLayout((x) => focusLayout(tabToEnd(ungroupTab(openIn(x, x.focus, tabId, "new"), x.focus, tabId), x.focus, tabId), x.focus));
      }
    }
    surfaceWorkbenchTab(tabId);
  };
  const openTabInFocused = (tabId: string, mode: "replace" | "new") => {
    if (activeRef.current) captureAllScrolls();
    setLayout((x) => {
      const opened = openIn(x, x.focus, tabId, mode);
      const placed = mode === "new" ? tabToEnd(ungroupTab(opened, x.focus, tabId), x.focus, tabId) : opened;
      return focusLayout(placed, x.focus);
    });
    surfaceWorkbenchTab(tabId);
  };
  // ScreenMenu & sidebar opener for Notebook (/notes) and opt-in App Room splits inside Notebook.
  // Etudex (/agents, /etudex) registers its own independent opener in etudex.tsx.
  const openScreenRef = useRef<(route: string, how: ScreenOpen) => void>(() => {});
  openScreenRef.current = (r, how) => {
    if (how === "here") return navigate(r, { top: true });
    const screen = screenOf(r);
    if (isEtudexPath(screen)) {
      navigate("/agents", { top: true });
      return;
    }
    if (how === "new") {
      if (screen === "/notes") {
        openTabInFocused(newStartTab(), "new");
        return;
      }
      navigate(r, { top: true });
      return;
    }
    const tab = screen === "/notes" ? newStartTab() : screenTabs.create(r);
    openTabToSide(tab);
  };
  useEffect(() => {
    if (phone) return;
    registerScreenOpener((r, how) => openScreenRef.current(r, how));
    return () => {
      registerScreenOpener(null);
    };
  }, [phone]);
  const pickTreeRef = useRef<(pid: string, tab?: TabMode) => void>(() => {});
  pickTreeRef.current = (pid, tab) => (activeRef.current ? pick(pid, tab) : pickFromAway(pid, tab));
  const stablePickTree = useCallback((pid: string, tab?: TabMode) => pickTreeRef.current(pid, tab), []);
  // Ctrl/⌘+T: a New tab in the pane you're in; Ctrl/⌘+W closes its tab in front; Ctrl/⌘+1…9 picks a tab (9 = last).
  const tabKeysRef = useRef<(k: TabShortcut) => void>(() => {});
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

  // + in a pane's top bar: a New tab (the start page) next to that pane's page.
  // The + opens a New tab of its own, outside the group the front tab is in, always the rightmost one.
  const newTab = (pane: string) => {
    const t = newStartTab();
    pickIn(pane, t, "new");
    setLayout((l) => tabToEnd(ungroupTab(l, pane, t), pane, t));
  };
  tabKeysRef.current = (k) => {
    const pane = layoutRef.current.focus;
    if (k === "new") return newTab(pane);
    const node = findPane(layoutRef.current.root, pane);
    if (!node) return;
    if (typeof k === "object") {
      // Follow the visible strip order (skipping tabs folded into collapsed tab groups); 9 jumps to the last tab.
      const visible = node.tabs.filter((tid) => !groupOf(node, tid)?.collapsed);
      const list = visible.length ? visible : node.tabs;
      const target = k.pick === 9 ? list[list.length - 1] : list[k.pick - 1];
      if (target) pickIn(pane, target);
      return;
    }
    if (node.active) closeTabIn(pane, node.active);
  };


  return {
    lastId, lastActive, preserveFocusOnSurface, pickIn, pick, focusPane, closeTabIn,
    closeGone, closeOthers, sideLayout, openSide, stablePickTree, newTab,
  };
}

export type WorkspaceNavigation = ReturnType<typeof useWorkspaceNavigation>;
