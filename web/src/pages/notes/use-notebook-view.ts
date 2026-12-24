import { useEffect, useRef } from "react";
import { t as tr } from "@/lib/i18n";
import { type ViewTarget, type ViewCommand } from "@/lib/api";
import { navigate } from "@/lib/router";
import { diskPath } from "@/components/local-files";
import { getWorkspaceHome } from "@/lib/sidebar-prefs";
import { planCloseLastTab } from "@/lib/workbench-nav";
import { isStartTab, newStartTab } from "@/components/note-start";
import { reportView, setViewHandler } from "@/lib/view-remote";
import { isChatTab } from "@/lib/agent-dock";
import { useScreenLines } from "@/lib/screen";
import { isWebTab, useWebTabs, webTabs, webTitle } from "@/lib/web-tabs";
import { activate, closeTab as closeLayoutTab, count, editGroup, findPane, focus as focusLayout, GROUP_COLORS, groupOf, isGroupColor, groupTabs, isPinned, MAX_PANES, moveGroup, moveTab, newGroupId, nextZoom, openIn, panes, paneZoom, pinTab, rects, setPaneZoom, setRatio, setTabIcon, tabToEnd, ungroup, ungroupTab, type GroupColor, type LayoutNode, type PaneNode, type TabDrop } from "@/lib/note-layout";
import { tabScroll } from "@/lib/tab-scroll";
import { display, tabDisplay } from "./helpers";
import { groupLabel } from "./note-tabs";
import type { NotebookTree } from "./use-notebook-tree";
import type { WorkspaceLayout, WorkspaceNavigation } from "./use-workspace-layout";

export function useNotebookView(workspace: WorkspaceLayout, notebook: NotebookTree, navigation: WorkspaceNavigation) {
  const { active, activeRef, phone, layout, layoutRef, captureAllScrolls, setLayout, writes } = workspace;
  const { list, byId, byIdRef, reloadFor } = notebook;
  const { lastActive, lastId, preserveFocusOnSurface, pickIn, sideLayout, openSide, closeTabIn, closeOthers } = navigation;
  const requireSaved = async (tabs: string[]) => {
    if (!(await writes.ready(tabs))) throw new Error(tr("notes.toast.saveFailed", { error: tr("market.error.requestFailed") }));
  };

  const webTabState = useWebTabs();
  // Ask Etude hears which pages are open: each pane's tabs, the one in front, and which pane has focus.
  const shownPaneList = phone ? null : panes(layout.root);
  const noteName = (nid: string) => {
    const n = byId.get(nid);
    if (!n) return null;
    // A file on this computer says where it is, so an agent can read the same file.
    if (n.local) return `"${n.local.name}" (a ${n.kind === "folder" ? "folder" : "file"} on this computer at ${diskPath(n, list ?? []) ?? n.local.path}, id ${n.id})`;
    return `"${display(n)}" (${n.kind}, id ${n.id})`;
  };
  useScreenLines(
    "notes",
    !active || !list || !shownPaneList
      ? null
      : shownPaneList.map((p, i) => {
          const webName = (t: string) => `the web page "${webTitle(webTabs.get(t))}" (${webTabs.get(t)?.url || "blank"})`;
          const tabs = p.tabs.filter((t) => !isStartTab(t)).map((t) => (isWebTab(t) ? webName(t) : noteName(t))).filter(Boolean);
          const front = isWebTab(p.active) ? webName(p.active) : p.active && !isStartTab(p.active) ? noteName(p.active) : p.active ? "a New tab (start page)" : "nothing";
          const which = shownPaneList.length > 1 ? `Notebook pane ${i + 1} of ${shownPaneList.length}${layout.focus === p.id ? " (focused)" : ""}` : "Notebook";
          return `${which}: showing ${front}${tabs.length > 1 ? `; tabs open: ${tabs.join(", ")}` : ""}`;
        }),
  );

  // `etude view` (the CLI, an agent over MCP): what the Notebook shows, and changing it the way a person can.
  const viewTab = (t: string, p?: PaneNode) => {
    const base = isWebTab(t)
      ? { id: t, kind: "web", title: webTitle(webTabs.get(t)), url: webTabs.get(t)?.url ?? "" }
      : isStartTab(t)
        ? { id: t, kind: "new", title: "New tab" }
        : byIdRef.current.get(t)
          ? { id: t, kind: byIdRef.current.get(t)!.kind, title: tabDisplay(byIdRef.current.get(t)!) }
          : null;
    if (!base || !p) return base;
    const g = groupOf(p, t);
    return { ...base, ...(isPinned(p, t) ? { pinned: true } : {}), ...(p.icons?.[t] ? { icon: p.icons[t] } : {}), ...(g ? { group: g.id } : {}) };
  };
  useEffect(() => {
    if (!list) return;
    const ps = phone ? [] : panes(layout.root);
    const boxes = new Map(rects(layout.root).panes.map((r) => [r.id, r]));
    const r2 = (v: number) => Math.round(v * 1000) / 1000;
    reportView(
      "/notes",
      ps.map((p, i) => {
        const b = boxes.get(p.id);
        return {
          n: i + 1,
          focused: layout.focus === p.id,
          front: p.active ? viewTab(p.active, p) : null,
          tabs: p.tabs.map((t) => viewTab(t, p)).filter(Boolean),
          groups: (p.groups ?? []).map((g) => ({ id: g.id, name: g.name, color: g.color, collapsed: !!g.collapsed, tabs: g.tabs })),
          ...(b ? { box: { x: r2(b.x), y: r2(b.y), w: r2(b.w), h: r2(b.h) } } : {}),
          ...(p.zoom ? { zoom: p.zoom } : {}),
        };
      }),
    );
  }, [layout, list, phone, webTabState]); // eslint-disable-line react-hooks/exhaustive-deps
  // What a command does; set further down, once everything it calls exists.
  const viewRun = useRef<(c: ViewCommand) => Promise<void> | void>(() => {});
  useEffect(() => {
    setViewHandler((c) => viewRun.current(c));
    return () => setViewHandler(null);
  }, []);

  // `etude view`: each command does what the same click, drag or menu item does.
  // When invoked while Workbench is backgrounded behind an App Room, surface /notes so remote commands are never silent.
  viewRun.current = async (c) => {
    const ps = () => panes(layoutRef.current.root);
    const paneOf = (t: ViewTarget | undefined): string | undefined => {
      if (!t || "panel" in t) return undefined;
      if ("pane" in t) return ps()[t.pane - 1]?.id;
      if ("chat" in t) return (ps().find((p) => isChatTab(p.active)) ?? ps().find((p) => p.tabs.some(isChatTab)))?.id;
      return ps().find((p) => p.tabs.includes(t.note))?.id;
    };
    const must = (t: ViewTarget | undefined, what = "pane") => {
      const p = paneOf(t);
      if (!p) throw new Error(t && "pane" in t ? `there's no pane ${t.pane}` : t && "chat" in t ? "no pane has an Ask chat" : `that ${what} isn't open`);
      return p;
    };
    const tabPane = (tab: string) => must({ note: tab }, "tab");
    // A group by id or name, in any pane.
    const groupAt = (ref: string) => {
      const want = ref.trim().toLowerCase();
      for (const p of ps()) for (const g of p.groups ?? []) if (g.id === ref || g.name.trim().toLowerCase() === want || groupLabel(g).toLowerCase() === want) return { pane: p.id, g };
      throw new Error(`no tab group "${ref}"`);
    };
    const colour = (v: string | undefined): GroupColor | undefined => {
      if (v === undefined) return undefined;
      if (!isGroupColor(v)) throw new Error(`a group colour is one of ${GROUP_COLORS.join(", ")}, or #rrggbb`);
      return v;
    };
    const surface = (hintTab?: string | null) => {
      if (activeRef.current) return;
      if (hintTab) {
        lastActive.current = hintTab;
        lastId.current = hintTab;
        navigate(`/notes?id=${encodeURIComponent(hintTab)}`, { top: true });
      } else {
        preserveFocusOnSurface.current = true;
        lastActive.current = null;
        lastId.current = undefined;
        navigate("/notes", { top: true });
      }
    };
    const exec = async (): Promise<string | null | undefined> => {
      switch (c.action) {
        case "open": {
          const beside = c.beside ? must(c.beside) : undefined;
          // As a tab at a chosen place in the strip: in front of `before`, or at the end (null).
          const at = c.where === "tab" && c.before !== undefined ? beside ?? layoutRef.current.focus : null;
          if (at && c.before && !findPane(layoutRef.current.root, at)?.tabs.includes(c.before)) throw new Error("the tab to open it in front of isn't in that pane");
          const place = (id: string) =>
            at &&
            setLayout((l) => (findPane(l.root, at)?.tabs.includes(id) && id !== c.before ? (moveTab(l, at, id, { pane: at, before: c.before ?? null }) ?? l) : l));
          if (!c.note) {
            const pane = beside ?? layoutRef.current.focus;
            if (at) {
              const t = newStartTab();
              pickIn(pane, t, "new");
              setLayout((l) => ungroupTab(l, pane, t));
              place(t);
              return t;
            }
            if (c.where === "tab" || c.where === "replace") {
              const t = newStartTab();
              pickIn(pane, t, "new");
              setLayout((l) => tabToEnd(ungroupTab(l, pane, t), pane, t));
              return t;
            }
            const t = newStartTab();
            const splitNext = sideLayout(t, c.where, pane);
            if (!splitNext) throw new Error(count(layoutRef.current.root) >= MAX_PANES ? "up to four panes side by side" : "it can't split there");
            captureAllScrolls();
            setLayout(() => splitNext);
            return t;
          }
          if (!isChatTab(c.note) && !isStartTab(c.note) && !isWebTab(c.note) && !byIdRef.current.has(c.note))
            await reloadFor(c.note).catch(() => {});
          if (c.where === "tab" || c.where === "replace") {
            const pane = beside ?? layoutRef.current.focus;
            pickIn(pane, c.note, c.where === "tab" ? "new" : "replace");
            place(c.note);
            return c.note;
          }
          if (!sideLayout(c.note, c.where, beside)) throw new Error(count(layoutRef.current.root) >= MAX_PANES ? "up to four panes side by side" : "it's already open there on its own");
          await requireSaved([c.note]);
          await openSide(c.note, c.where, beside);
          return c.note;
        }
        case "close": {
          const pane = must(c.target, "tab");
          if ("note" in c.target) {
            await requireSaved([c.target.note]);
            await closeTabIn(pane, c.target.note);
            return undefined;
          }
          const tabs = [...(findPane(layoutRef.current.root, pane)?.tabs ?? [])];
          if (!tabs.length) return undefined;
          await requireSaved(tabs);
          captureAllScrolls();
          for (const t of tabs) tabScroll.clear(pane, t);
          if (count(layoutRef.current.root) === 1) {
            const action = planCloseLastTab(tabs[tabs.length - 1], getWorkspaceHome());
            if (action.kind === "noop") return undefined;
            if (action.kind === "leave-workbench") {
              setLayout((l) => tabs.reduce((acc, t) => closeLayoutTab(acc, pane, t), l));
              if (activeRef.current) navigate(action.to, { top: true });
              return undefined;
            }
            setLayout((l) => openIn(tabs.reduce((acc, t) => closeLayoutTab(acc, pane, t), l), pane, newStartTab(), "replace"));
            return undefined;
          }
          setLayout((l) => tabs.reduce((acc, t) => closeLayoutTab(acc, pane, t), l));
          return undefined;
        }
        case "close-others": {
          const pane = tabPane(c.tab);
          if (!(await closeOthers(pane, c.tab))) throw new Error(tr("notes.toast.saveFailed", { error: tr("market.error.requestFailed") }));
          return c.tab;
        }
        case "focus": {
          const pane = must(c.target, "tab");
          if ("note" in c.target) captureAllScrolls();
          setLayout((l) => ("note" in c.target ? activate(l, pane, c.target.note) : focusLayout(l, pane)));
          return "note" in c.target ? c.target.note : findPane(layoutRef.current.root, pane)?.active ?? undefined;
        }
        case "pin": {
          const pane = tabPane(c.tab);
          setLayout((l) => pinTab(l, pane, c.tab, c.on));
          return undefined;
        }
        case "icon": {
          const pane = tabPane(c.tab);
          if (!isPinned(findPane(layoutRef.current.root, pane), c.tab)) throw new Error("only a pinned tab has an icon of its own: pin it first");
          setLayout((l) => setTabIcon(l, pane, c.tab, c.icon));
          return undefined;
        }
        case "move": {
          const from = tabPane(c.tab);
          if ("panel" in c.to) {
            throw new Error("Ask chats live in Etudex (/agents), not Notebook");
          }
          const to = must(c.to);
          const drop: TabDrop = c.side ? { pane: to, side: c.side } : { pane: to, before: c.before ?? null };
          captureAllScrolls();
          await requireSaved([c.tab]);
          const next = moveTab(layoutRef.current, from, c.tab, drop);
          if (!next) throw new Error(c.side ? (count(layoutRef.current.root) >= MAX_PANES ? "up to four panes side by side" : "it can't split there") : "it can't go there");
          setLayout(() => next);
          return c.tab;
        }
        case "group": {
          if (!c.tabs.length) throw new Error("give the tabs to group");
          const pane = tabPane(c.tabs[0]);
          const p = findPane(layoutRef.current.root, pane);
          const away = c.tabs.filter((t) => !p?.tabs.includes(t));
          if (away.length) throw new Error(`a group lives in one pane; move ${away.join(", ")} there first`);
          if (c.group) {
            const at = groupAt(c.group);
            if (at.pane !== pane) throw new Error("that group is in another pane; move the tabs there first");
            setLayout((l) => groupTabs(l, pane, c.tabs, at.g.id));
            return undefined;
          }
          const gid = newGroupId();
          setLayout((l) => groupTabs(l, pane, c.tabs, gid, { name: c.name, color: colour(c.color) }));
          return undefined;
        }
        case "group-edit": {
          const at = groupAt(c.group);
          const patch = { ...(c.name !== undefined ? { name: c.name } : {}), ...(c.color !== undefined ? { color: colour(c.color)! } : {}), ...(c.collapsed !== undefined ? { collapsed: c.collapsed } : {}) };
          setLayout((l) => editGroup(l, at.pane, at.g.id, patch));
          return undefined;
        }
        case "ungroup": {
          if (c.tab) {
            const pane = tabPane(c.tab);
            if (!groupOf(findPane(layoutRef.current.root, pane), c.tab)) throw new Error("that tab isn't in a group");
            setLayout((l) => ungroupTab(l, pane, c.tab!));
            return undefined;
          }
          const at = groupAt(c.group ?? "");
          setLayout((l) => ungroup(l, at.pane, at.g.id));
          return undefined;
        }
        case "group-close": {
          const at = groupAt(c.group);
          await requireSaved(at.g.tabs);
          for (const t of at.g.tabs) void closeTabIn(at.pane, t);
          return undefined;
        }
        case "group-move": {
          const at = groupAt(c.group);
          const to = must(c.to);
          captureAllScrolls();
          await requireSaved(at.g.tabs);
          const next = moveGroup(layoutRef.current, at.pane, at.g.id, { pane: to, before: c.before ?? null });
          if (!next) throw new Error("the group can't go there");
          setLayout(() => next);
          return undefined;
        }
        case "resize": {
          const pane = must(c.target);
          // The split right above the pane, by its path from the root; the pane's side of it gets the share.
          const walk = (n: LayoutNode, path: string): { path: string; first: boolean } | null => {
            if (n.k === "pane") return null;
            if (n.a.k === "pane" && n.a.id === pane) return { path, first: true };
            if (n.b.k === "pane" && n.b.id === pane) return { path, first: false };
            return walk(n.a, path + "a") ?? walk(n.b, path + "b");
          };
          const at = walk(layoutRef.current.root, "");
          if (!at) throw new Error("that pane is alone: there's nothing to resize it against");
          const size = Math.min(0.95, Math.max(0.05, c.size));
          setLayout((l) => ({ ...l, root: setRatio(l.root, at.path, at.first ? size : 1 - size) }));
          return undefined;
        }
        case "zoom": {
          const pane = must(c.target);
          const z = c.zoom;
          setLayout((l) => setPaneZoom(l, pane, typeof z === "number" ? z : nextZoom(paneZoom(findPane(l.root, pane)), z === "in" ? 1 : z === "out" ? -1 : 0)));
          return undefined;
        }
        default:
          throw new Error(`the Notebook doesn't know ${c.action}`);
      }
    };
    const hint = await exec();
    surface(hint);
  };
}
