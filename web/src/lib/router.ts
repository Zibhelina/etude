// A tiny history-based router: the app has a handful of screens and no nested routing.
// The app can live under a path prefix (the web edition is served at etude.study/app/): screens
// are always named without it ("/study?deck=X"), and the prefix is added and removed here.
import { createContext, useContext, useSyncExternalStore } from "react";

/** The path prefix the app is served under, "" at the root. Set at build time (VITE_APP_BASE=/app). */
export const BASE = String(import.meta.env.VITE_APP_BASE ?? "").replace(/\/+$/, "");

/** The current screen's path, without the prefix. */
export function appPath(pathname = location.pathname): string {
  if (!BASE) return pathname;
  if (pathname === BASE) return "/";
  return pathname.startsWith(BASE + "/") ? pathname.slice(BASE.length) : pathname;
}

/** A screen's path ("/study?deck=X") as a URL path the browser can show. */
export const withBase = (to: string) => (BASE && to.startsWith("/") ? BASE + to : to);

const currentHref = () => appPath() + location.search + location.hash;
const entryIndex = (): number | undefined =>
  (window as Window & { navigation?: { currentEntry?: { index: number } } }).navigation?.currentEntry?.index ?? window.history?.state?.etudeIndex;
let lastHref = currentHref();
let lastState = window.history?.state;
let lastIndex = entryIndex();
let restoring = false;
const listeners = new Set<() => void>();
const beforeNavigateListeners = new Set<(to: string, cur: string) => void>();
type NavigationGuard = (to: string, from: string, resume: () => void) => boolean;
const guards = new Set<NavigationGuard>();

/** Return true to defer a window navigation until the user confirms leaving an editor. */
export function addNavigationGuard(guard: NavigationGuard) {
  guards.add(guard);
  return () => { guards.delete(guard); };
}

function deferred(to: string, from: string, resume: () => void) {
  for (const guard of guards) if (guard(to, from, resume)) return true;
  return false;
}

const notify = () => {
  lastHref = currentHref();
  lastState = history.state;
  lastIndex = entryIndex();
  listeners.forEach((l) => l());
};
window.addEventListener("popstate", () => {
  restoring = false;
  const next = currentHref();
  if (next !== lastHref) {
    // Undo the traversal while the editor asks for confirmation. Pushing a new entry
    // here would erase the Forward stack, including the user's intended destination.
    const index = entryIndex();
    const delta = index != null && lastIndex != null ? index - lastIndex : 0;
    if (deferred(next, lastHref, () => history.go(delta || -1))) {
      if (delta) {
        restoring = true;
        history.go(-delta);
      } else {
        // An unnumbered, same-document entry outside the router in an older WebView.
        history.pushState(lastState, "", withBase(lastHref));
      }
      return;
    }
    for (const fn of beforeNavigateListeners) fn(next, lastHref);
  }
  notify();
});

/** Runs right before window navigation mutates history/notifies listeners (used to snapshot Workbench scroll). */
export function addBeforeNavigate(fn: (to: string, cur: string) => void): () => void {
  beforeNavigateListeners.add(fn);
  return () => {
    beforeNavigateListeners.delete(fn);
  };
}

// Opt-in split ScreenPanes inside the Workbench keep their own internal link/button navigation inside that
// ScreenPane without kicking the user out of the Workbench into a full-width App Room.
export type ScreenPaneNavigator = (paneTabId: string, to: string, opts: { replace?: boolean }) => boolean;
let screenPaneNavigator: ScreenPaneNavigator | null = null;
let scopedScreenPane: string | null = null;
let scopeToken = 0;
let lastPointerScreenPane: string | null = null;

if (typeof window !== "undefined") {
  window.addEventListener(
    "pointerdown",
    (e) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-screen-pane]");
      lastPointerScreenPane = el?.dataset.screenPane ?? null;
    },
    true,
  );
}

export function registerScreenPaneNavigator(fn: ScreenPaneNavigator | null): void {
  screenPaneNavigator = fn;
}

export function enterScreenPaneScope(paneTabId: string): void {
  const token = ++scopeToken;
  scopedScreenPane = paneTabId;
  queueMicrotask(() => {
    if (scopeToken === token) scopedScreenPane = null;
  });
}

export function clearScreenPanePointer(paneTabId: string): void {
  if (lastPointerScreenPane === paneTabId) lastPointerScreenPane = null;
  if (scopedScreenPane === paneTabId) scopedScreenPane = null;
}

/** Called after every navigation; the app swaps it to scroll only once the old screen has faded out. */
export const navScroll = { top: (_to: string) => window.scrollTo(0, 0) };

export function navigate(to: string, opts: { replace?: boolean; top?: boolean; preserveScroll?: boolean } = {}) {
  if (!opts.top && screenPaneNavigator && appPath() === "/notes") {
    const destPath = new URL(to, location.origin).pathname;
    if (destPath !== "/notes" && destPath !== "/agents" && destPath !== "/etudex" && destPath !== "/embed") {
      const activePane =
        typeof document !== "undefined"
          ? (document.activeElement?.closest<HTMLElement>("[data-screen-pane]")?.dataset.screenPane ?? null)
          : null;
      const targetPane = scopedScreenPane ?? activePane ?? lastPointerScreenPane;
      if (targetPane && screenPaneNavigator(targetPane, to, opts)) return;
    }
  }
  const cur = currentHref();
  if (to !== cur) {
    if (!opts.replace && deferred(to, cur, () => navigate(to, opts))) return;
    for (const fn of beforeNavigateListeners) fn(to, cur);
    // Older WebViews have no Navigation API. Number the entries we create there.
    const fallback = !("navigation" in window);
    if (fallback && !opts.replace && lastIndex == null) {
      history.replaceState({ ...history.state, etudeIndex: 0 }, "");
    }
    const state = fallback ? { etudeIndex: (lastIndex ?? 0) + (opts.replace ? 0 : 1) } : null;
    if (opts.replace) history.replaceState(state, "", withBase(to));
    else history.pushState(state, "", withBase(to));
  } else if (to === lastHref) {
    return;
  }
  notify();
  if (!opts.preserveScroll) navScroll.top(to);
}

/**
 * A screen shown in a tab (Library, Browse, Stats… in the Notebook's panes) reads its own route here instead of the
 * window's address, so a Library in one pane and a Browse in another each see where they are.
 */
export const LocationContext = createContext<string | null>(null);

/**
 * How a screen updates its own query/sub-route in place (e.g. Browse's ?q= / ?item= or Deck's ?tab=).
 * Inside a Notebook screen tab, ScreenPane provides a handler that updates that tab's stored route (and the
 * browser URL only when focused) instead of mutating window.location behind the router's back.
 */
export const ReplaceRouteContext = createContext<((to: string) => void) | null>(null);
const replaceWindowRoute = (to: string, opts?: { preserveScroll?: boolean }) => navigate(to, { replace: true, preserveScroll: opts?.preserveScroll });

export function useReplaceRoute(): typeof replaceWindowRoute {
  return useContext(ReplaceRouteContext) ?? replaceWindowRoute;
}

const noopSubscribe = () => () => {};
const subscribeLocation = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useLocation() {
  const own = useContext(LocationContext);
  // Pane-local routes skip subscribing to the global window router so unrelated URL changes never re-render them.
  const href = useSyncExternalStore(
    own !== null ? noopSubscribe : subscribeLocation,
    own !== null ? () => own : () => restoring ? lastHref : currentHref(),
  );
  const url = new URL(own ?? href, location.origin);
  return { path: url.pathname, params: url.searchParams, hash: url.hash };
}
