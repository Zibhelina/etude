// Pure desktop navigation helpers for independent Notebook (/notes) + Etudex (/agents, /etudex)
// rooms + Spatial App Rooms: progressive tab-bar visibility, one-time legacy migrations,
// independent sidebar click planning, last-tab close planning, and nav helpers.
// Kept free of DOM/CSS imports so Node unit tests can exercise every decision directly.
import { count, focusedPane, isPinned, newPaneId, panes, prune, type Layout, type LayoutNode, type PaneNode } from "./note-layout.ts";

export const WORKBENCH_MIGRATED_KEY = "etude.workbench.migratedV1";
export const ETUDEX_LAYOUT_KEY = "etude.etudex.layout";
export const ETUDEX_CHATS_MIGRATED_KEY = "etude.etudex.migratedV1";

const START_PREFIX = "new:";
const CHAT_PREFIX = "chat:";
const SCREEN_PREFIX = "screen:";

export const isNotesPath = (path: string): boolean => path === "/notes";
export const isEtudexPath = (path: string): boolean => path === "/agents" || path === "/etudex";
export const isWorkbenchPath = (path: string): boolean => isNotesPath(path) || isEtudexPath(path);
export type RoomDrawerKind = "notes" | "agents";

/** Which docked sidebar drawer (if any) belongs to the given route. */
export function drawerForPath(path: string): RoomDrawerKind | null {
  if (isNotesPath(path)) return "notes";
  if (isEtudexPath(path)) return "agents";
  return null;
}

/** A docked Notebook or Etudex drawer may only appear on its own page, never on other pages. */
export function visibleDockedDrawer(docked: RoomDrawerKind | null, path: string): RoomDrawerKind | null {
  if (!docked) return null;
  return drawerForPath(path) === docked ? docked : null;
}

/** A hover-peek preview for Notebook or Etudex is only available while already on that page. */
export function canPeekDrawer(kind: RoomDrawerKind | null, path: string): boolean {
  return kind !== null && drawerForPath(path) === kind;
}
export const isStartTabId = (id: string | null | undefined): id is string => typeof id === "string" && id.startsWith(START_PREFIX);
export const isChatTabId = (id: string | null | undefined): id is string => typeof id === "string" && id.startsWith(CHAT_PREFIX);
export const isScreenTabId = (id: string | null | undefined): id is string => typeof id === "string" && id.startsWith(SCREEN_PREFIX);
export const isDocTab = (id: string | null | undefined): id is string =>
  typeof id === "string" && id.length > 0 && !isStartTabId(id) && !isChatTabId(id) && !isScreenTabId(id);

/** Tab bar visibility: shown from the first tab so 1->2 tab transitions animate smoothly and the active tab is always visible. */
export function shouldShowPaneTabs(
  pane: Pick<PaneNode, "tabs" | "pinned" | "groups">,
  multi: boolean,
): boolean {
  return multi || pane.tabs.length > 0 || (pane.pinned?.length ?? 0) > 0 || (pane.groups?.length ?? 0) > 0;
}

/**
 * One-time gentle legacy migration: in a single-pane layout carried over from the old
 * "every screen is a Chrome tab" shell, prune unpinned `screen:*` tabs while preserving
 * ALL notes, PDFs, canvases, local files, web tabs, chats, NoteStart tabs, pinned screen
 * tabs, and any explicitly split multi-pane layouts.
 */
export function migrateLegacyWorkbenchLayout(layout: Layout): { layout: Layout; changed: boolean } {
  if (count(layout.root) > 1) return { layout, changed: false };
  const pane = panes(layout.root)[0];
  if (!pane) return { layout, changed: false };
  const isStaleScreen = (tid: string) => isScreenTabId(tid) && !isPinned(pane, tid);
  if (!pane.tabs.some(isStaleScreen)) return { layout, changed: false };
  return { layout: prune(layout, (tid) => !isStaleScreen(tid)), changed: true };
}

function remapPaneIds(layout: Layout): Layout {
  const idMap = new Map<string, string>();
  const mapNode = (node: LayoutNode): LayoutNode => {
    if (node.k === "pane") {
      const freshId = newPaneId();
      idMap.set(node.id, freshId);
      return { ...node, id: freshId };
    }
    return { ...node, a: mapNode(node.a), b: mapNode(node.b) };
  };
  const root = mapNode(layout.root);
  return { root, focus: idMap.get(layout.focus) ?? panes(root)[0].id };
}

/**
 * One-time migration splitting legacy `chat:*` tabs out of `"etude.notes.layout"` into a dedicated
 * `"etude.etudex.layout"` (preserving chat tab order, splits, pins, and groups with fresh pane IDs
 * so Notebook and Etudex never collide in DOM/animation maps), while pruning all `chat:*` tabs
 * from Notebook's layout.
 */
export function migrateChatsFromNotesLayout(notesLayout: Layout): {
  notesLayout: Layout;
  etudexLayout: Layout | null;
  movedChatTabs: string[];
} {
  const movedChatTabs: string[] = [];
  const seen = new Set<string>();
  for (const p of panes(notesLayout.root)) {
    for (const tid of p.tabs) {
      if (isChatTabId(tid) && !seen.has(tid)) {
        seen.add(tid);
        movedChatTabs.push(tid);
      }
    }
  }
  if (movedChatTabs.length === 0) {
    return { notesLayout, etudexLayout: null, movedChatTabs: [] };
  }
  const cleanedNotes = prune(notesLayout, (tid) => !isChatTabId(tid));
  const rawEtudex = prune(notesLayout, isChatTabId);
  const etudexLayout = remapPaneIds(rawEtudex);
  return { notesLayout: cleanedNotes, etudexLayout, movedChatTabs };
}

export interface TabLocation {
  paneId: string;
  tabId: string;
}

/** Finds the best open Notebook document tab (non-start, non-chat, non-screen) to surface. */
export function findBestDocTab(layout: Layout): TabLocation | null {
  const focused = focusedPane(layout);
  if (focused) {
    if (isDocTab(focused.active)) return { paneId: focused.id, tabId: focused.active };
    const inFocused = [...focused.tabs].reverse().find(isDocTab);
    if (inFocused) return { paneId: focused.id, tabId: inFocused };
  }
  const all = panes(layout.root);
  for (const p of all) {
    if (p.id === focused?.id) continue;
    if (isDocTab(p.active)) return { paneId: p.id, tabId: p.active };
  }
  for (const p of all) {
    if (p.id === focused?.id) continue;
    const found = [...p.tabs].reverse().find(isDocTab);
    if (found) return { paneId: p.id, tabId: found };
  }
  return null;
}

/** Finds an already-open NoteStart tab so plain Notebook clicks never spawn duplicates. */
export function findExistingStartTab(layout: Layout): TabLocation | null {
  const focused = focusedPane(layout);
  if (focused) {
    if (isStartTabId(focused.active)) return { paneId: focused.id, tabId: focused.active };
    const inFocused = [...focused.tabs].reverse().find(isStartTabId);
    if (inFocused) return { paneId: focused.id, tabId: inFocused };
  }
  const all = panes(layout.root);
  for (const p of all) {
    if (p.id === focused?.id) continue;
    if (isStartTabId(p.active)) return { paneId: p.id, tabId: p.active };
  }
  for (const p of all) {
    if (p.id === focused?.id) continue;
    const found = [...p.tabs].reverse().find(isStartTabId);
    if (found) return { paneId: p.id, tabId: found };
  }
  return null;
}

/** Finds the best open AI Chat tab across panes: busy/streaming first, then most recent. */
export function findBestChatTab(
  layout: Layout,
  chatMetas: Readonly<Record<string, { busy?: boolean } | undefined>>,
): TabLocation | null {
  const focused = focusedPane(layout);
  const all = panes(layout.root);
  const pickWhere = (match: (tid: string) => boolean): TabLocation | null => {
    if (focused) {
      if (isChatTabId(focused.active) && match(focused.active)) return { paneId: focused.id, tabId: focused.active };
    }
    for (const p of all) {
      if (p.id === focused?.id) continue;
      if (isChatTabId(p.active) && match(p.active)) return { paneId: p.id, tabId: p.active };
    }
    if (focused) {
      const inFocused = [...focused.tabs].reverse().find((t) => isChatTabId(t) && match(t));
      if (inFocused) return { paneId: focused.id, tabId: inFocused };
    }
    for (const p of [...all].reverse()) {
      if (p.id === focused?.id) continue;
      const found = [...p.tabs].reverse().find((t) => isChatTabId(t) && match(t));
      if (found) return { paneId: p.id, tabId: found };
    }
    return null;
  };
  const isBusy = (tid: string) => chatMetas[tid.slice(CHAT_PREFIX.length)]?.busy === true;
  return pickWhere(isBusy) ?? pickWhere(() => true);
}

export type SidebarClickIntent = "plain" | "new" | "side";

export type SidebarNavAction =
  | { kind: "navigate"; to: string }
  | { kind: "toggle-drawer"; drawer: "notes" | "agents" }
  | { kind: "open-start"; mode: "new" | "side" }
  | { kind: "open-new-chat"; mode: "new" | "side" }
  | { kind: "open-screen-side"; route: string };

/**
 * Decides what a desktop sidebar click should do under independent Notebook (/notes),
 * Etudex (/agents, /etudex), and Spatial App Rooms:
 * - Plain click on Notebook: toggles `notes` drawer when already on /notes, else navigates to /notes.
 * - Plain click on Etudex: toggles `agents` drawer when already on /agents or /etudex, else navigates to /agents.
 * - ⌘+Click / middle-click on Notebook/Etudex opens a new tab in that room.
 * - ⌘⇧+Click splits a new tab in Notebook/Etudex, or splits an App Room inside Notebook.
 */
export function planSidebarClick(input: {
  route: string;
  intent: SidebarClickIntent;
  currentPath: string;
}): SidebarNavAction {
  const { route, intent, currentPath } = input;

  if (isNotesPath(route)) {
    if (intent === "side") return { kind: "open-start", mode: "side" };
    if (intent === "new") return { kind: "open-start", mode: "new" };
    return isNotesPath(currentPath)
      ? { kind: "toggle-drawer", drawer: "notes" }
      : { kind: "navigate", to: "/notes" };
  }

  if (isEtudexPath(route)) {
    if (intent === "side") return { kind: "open-new-chat", mode: "side" };
    if (intent === "new") return { kind: "open-new-chat", mode: "new" };
    return isEtudexPath(currentPath)
      ? { kind: "toggle-drawer", drawer: "agents" }
      : { kind: "navigate", to: "/agents" };
  }

  // Spatial App Rooms: plain click & middle-click navigate full-width; ⌘⇧+Click splits inside Notebook.
  if (intent === "side") return { kind: "open-screen-side", route };
  return { kind: "navigate", to: route };
}

export type CloseLastTabAction =
  | { kind: "leave-workbench"; to: string }
  | { kind: "keep-start" }
  | { kind: "noop" };

/** Decides what happens when the final remaining tab in a single-pane Notebook closes. */
export function planCloseLastTab(tid: string, workspaceHome: string): CloseLastTabAction {
  if (workspaceHome !== "/notes") {
    return { kind: "leave-workbench", to: workspaceHome };
  }
  return isStartTabId(tid) ? { kind: "noop" } : { kind: "keep-start" };
}

// ---- Optional runtime bridge (kept exported for compatibility)

export type WorkbenchNavHandler = (
  route: string,
  intent: SidebarClickIntent,
  onWorkbench: boolean,
  onToggleDrawer: (drawer: "notes" | "agents") => void,
) => void;

let navHandler: WorkbenchNavHandler | null = null;
export function registerWorkbenchNav(fn: WorkbenchNavHandler | null): void {
  navHandler = fn;
}

export function dispatchWorkbenchNav(
  route: string,
  intent: SidebarClickIntent,
  onWorkbench: boolean,
  onToggleDrawer: (drawer: "notes" | "agents") => void,
): boolean {
  if (!navHandler) return false;
  navHandler(route, intent, onWorkbench, onToggleDrawer);
  return true;
}
