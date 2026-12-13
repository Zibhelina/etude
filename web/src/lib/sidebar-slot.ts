// What the app sidebar shares with the screens inside it: its width (you drag its edge), whether Notes shows its
// pages under the Notes row, the spot those pages render into, and what Notes' right-click menu can do.
import { useSyncExternalStore } from "react";

export const NOTE_PICK_EVENT = "etude:note-drawer-pick";
export const SB_DEFAULT = 232;
/** The folded sidebar: just the icons. */
export const SB_RAIL = 58;
export const SB_MIN = 200;
export const SB_MAX = 480;
/** Let go narrower than this and the sidebar folds into the rail. */
export const SB_FOLD = 150;

const WIDTH_KEY = "etude.sidebar.width";
const PAGES_KEY = "etude.notes.pagesOpen";

export type NotesAction = "new" | "new-canvas" | "new-web" | "new-kanban" | "new-file" | "new-folder" | "add-pdf" | "import-md" | "import-vault" | "open-folder" | "fold-all" | "tutorial";

const clampW = (w: number) => Math.max(SB_MIN, Math.min(SB_MAX, Math.round(w)));
const readW = () => {
  const v = Number(localStorage.getItem(WIDTH_KEY));
  return Number.isFinite(v) && v > 0 ? clampW(v) : SB_DEFAULT;
};

export type SidebarDrawerKind = "notes" | "agents";

const state = {
  width: typeof localStorage === "undefined" ? SB_DEFAULT : readW(),
  pagesOpen: typeof localStorage === "undefined" ? true : localStorage.getItem(PAGES_KEY) !== "0",
  dockedDrawer: null as SidebarDrawerKind | null,
  slot: null as HTMLElement | null,
  actions: null as ((a: NotesAction) => void) | null,
  pending: null as NotesAction | null,
};
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const sub = (f: () => void) => (subs.add(f), () => void subs.delete(f));

export function setSidebarWidth(w: number) {
  state.width = clampW(w);
  localStorage.setItem(WIDTH_KEY, String(state.width));
  emit();
}
export const useSidebarWidth = () => useSyncExternalStore(sub, () => state.width);

export function setNotesPagesOpen(on: boolean) {
  state.pagesOpen = on;
  localStorage.setItem(PAGES_KEY, on ? "1" : "0");
  emit();
}
export const useNotesPagesOpen = () => useSyncExternalStore(sub, () => state.pagesOpen);

/** The sidebar mounts this element under the Notes row; Notes portals its page tree into it. */
export function setNotesSlot(el: HTMLElement | null) {
  if (state.slot === el) return;
  state.slot = el;
  emit();
}
export const useNotesSlot = () => useSyncExternalStore(sub, () => state.slot);

/** Notes registers what its menu items do while it's open. */
export function registerNotesActions(fn: ((a: NotesAction) => void) | null) {
  state.actions = fn;
  if (fn && state.pending) {
    const a = state.pending;
    state.pending = null;
    queueMicrotask(() => fn(a));
  }
}
/** Runs a Notes action now, or as soon as Notes opens (the caller navigates there). Returns true if it ran now. */
export function runNotesAction(a: NotesAction): boolean {
  if (state.actions) {
    state.actions(a);
    return true;
  }
  state.pending = a;
  return false;
}

/** What Notes shows in the app sidebar: its pages, or the Ask chats. A chat tab coming to the front picks Chats. */
export type NotesView = "pages" | "chats";
const VIEW_KEY = "etude.notes.view";
let view: NotesView = typeof localStorage !== "undefined" && localStorage.getItem(VIEW_KEY) === "chats" ? "chats" : "pages";
export function setNotesView(v: NotesView) {
  if (view === v) return;
  view = v;
  localStorage.setItem(VIEW_KEY, v);
  emit();
}
export const useNotesView = () => useSyncExternalStore(sub, () => view);

export function setDockedDrawer(kind: SidebarDrawerKind | null) {
  if (state.dockedDrawer === kind) return;
  state.dockedDrawer = kind;
  emit();
}
export const useDockedDrawer = () => useSyncExternalStore(sub, () => state.dockedDrawer);

/** Toggles the docked Notebook or Agents drawer from the Workbench topbar (iPad / touch / mouse discoverability). */
export const TOGGLE_DRAWER_EVENT = "etude:toggle-drawer";
export function toggleSidebarDrawer(kind: SidebarDrawerKind) {
  window.dispatchEvent(new CustomEvent<SidebarDrawerKind>(TOGGLE_DRAWER_EVENT, { detail: kind }));
}

/** Opens the app sidebar with Notes' chats in it (from a chat whose sidebar is folded away). App listens. */
export const SHOW_CHATS_EVENT = "etude:show-chats";
export function showNotesChats() {
  setNotesPagesOpen(true);
  setNotesView("chats");
  window.dispatchEvent(new Event(SHOW_CHATS_EVENT));
}
