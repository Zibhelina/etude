// The app's screens (Library, Browse, Stats, Agents…) as tabs among the Notebook's pages, on desktops. A screen tab
// keeps the route it shows (a deck's page, a search in Browse); going somewhere from inside it changes its route, so
// the tab is a little browser of its own. The window's address is the route of the tab in front of the focused pane.
import { createContext, useSyncExternalStore } from "react";
import { windowStore } from "@/lib/window-store";
import { t } from "@/lib/i18n";
import { getPluginScreenTitle } from "@/lib/plugin-ui";

export const SCREEN_PREFIX = "screen:";
export const isScreenTab = (id: string | null | undefined): id is string => typeof id === "string" && id.startsWith(SCREEN_PREFIX);

/** Routes that live in a split ScreenPane tab on desktop: every App Room except Notebook, Etudex, and embed. */
export const isScreenPath = (path: string) => path !== "/notes" && path !== "/agents" && path !== "/etudex" && path !== "/embed";

const KEY = "etude.screens";
/** Legacy standalone /archive tabs now open the inline Archive section inside Decks. */
function normalizeScreenRoute(route: string): string {
  try {
    return new URL(route, "http://x").pathname === "/archive" ? "/?library=1&archive=1" : route;
  } catch {
    return route;
  }
}
function saved(): Record<string, string> {
  try {
    const j = JSON.parse(windowStore.get(KEY) ?? "{}");
    if (j && typeof j === "object") {
      return Object.fromEntries(
        Object.entries(j)
          .filter((e): e is [string, string] => typeof e[1] === "string" && isScreenTab(e[0]))
          .map(([k, v]) => [k, normalizeScreenRoute(v)]),
      );
    }
  } catch {}
  return {};
}

let routes: Record<string, string> = typeof localStorage === "undefined" ? {} : saved();
// Made but not yet in a layout (the layout catches up a render later): `keep` leaves these alone.
const young = new Set<string>();
// Screen tabs unmount when hidden. Their editor must be able to defer a tab
// switch, pane close or in-pane navigation, even when the window URL stays put.
export const ScreenTabContext = createContext<string | null>(null);
type ExitGuard = (leave: () => void) => void;
const exitGuards = new Map<string, ExitGuard>();
export function guardScreenTab(id: string, guard: ExitGuard) {
  exitGuards.set(id, guard);
  return () => {
    if (exitGuards.get(id) === guard) exitGuards.delete(id);
  };
}
export function hasScreenGuards() {
  return exitGuards.size > 0;
}
export function requestScreenExit(ids: readonly string[], leave: () => void) {
  for (const [index, id] of ids.entries()) {
    const guard = exitGuards.get(id);
    if (guard) return guard(() => requestScreenExit(ids.slice(index + 1), leave));
  }
  leave();
}
const subs = new Set<() => void>();
function set(next: Record<string, string>) {
  routes = next;
  windowStore.set(KEY, JSON.stringify(routes));
  for (const f of subs) f();
}
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
export const useScreenRoutes = () => useSyncExternalStore(subscribe, () => routes);

export const screenTabs = {
  has: (id: string) => id in routes,
  route: (id: string): string | null => routes[id] ?? null,
  create(route: string) {
    const next = normalizeScreenRoute(route);
    const id = SCREEN_PREFIX + Math.random().toString(36).slice(2, 9);
    young.add(id);
    set({ ...routes, [id]: next });
    return id;
  },
  go(id: string, route: string) {
    const next = normalizeScreenRoute(route);
    if (routes[id] !== next) set({ ...routes, [id]: next });
  },
  /** Forgets the screens whose tabs closed. */
  keep(ids: Set<string>) {
    for (const y of young) if (ids.has(y)) young.delete(y);
    const gone = (k: string) => !ids.has(k) && !young.has(k);
    if (!Object.keys(routes).some(gone)) return;
    set(Object.fromEntries(Object.entries(routes).filter(([k]) => !gone(k))));
  },
};

/** Which screen a route is: the part that decides what's drawn (a deck's Library and Browse are different screens). */
export const screenOf = (route: string) => {
  const p = new URL(route, "http://x").pathname;
  return p.startsWith("/types") ? "/types" : p;
};

const NAMES: Record<string, string> = {
  "/start": "shell.nav.home",
  "/": "shell.nav.library",
  "/browse": "shell.nav.browse",
  "/stats": "shell.nav.stats",
  "/agenda": "shell.nav.agenda",
  "/settings": "shell.nav.settings",
  "/types": "notes.screen.cardTypes",
  "/agents": "shell.nav.agents",
  "/etudex": "shell.nav.agents",
  "/more": "notes.screen.more",
  "/study": "notes.screen.study",
  "/watch": "notes.screen.watch",
  "/course": "notes.screen.course",
};

/** What a screen tab says: the screen's name, or the deck it's on. */
export function screenTitle(route: string | null): string {
  if (!route) return t("shell.nav.library");
  const u = new URL(route, "http://x");
  const deck = u.searchParams.get("name") ?? u.searchParams.get("deck");
  const last = deck ? deck.split("::").pop()! : null;
  if (u.pathname === "/deck" || u.pathname === "/home") return last || t("notes.screen.deck");
  if ((u.pathname === "/study" || u.pathname === "/watch") && last) return last;
  if (u.pathname === "/stats" && last) return t("notes.screen.statsForDeck", { deck: last });
  if (u.pathname === "/market") return "Market";
  if (u.pathname === "/calendar") return "Calendar";
  if (u.pathname.startsWith("/plugin/")) {
    const parts = u.pathname.slice("/plugin/".length).split("/");
    if (parts.length === 2 && parts[0] && parts[1]) {
      try {
        const pid = decodeURIComponent(parts[0]);
        const sid = decodeURIComponent(parts[1]);
        return getPluginScreenTitle(pid, sid) ?? sid;
      } catch {}
    }
  }
  const key = NAMES[screenOf(route)];
  return key ? t(key) : "Etude";
}

// How a screen opens from the sidebar: in the tab in front (a plain click), in a new tab beside it, or in a pane to
// the side. Notebook registers `/notes` & App Room splits; Etudex registers `/agents` & `/etudex`.
export type ScreenOpen = "here" | "new" | "side";
let opener: ((route: string, how: ScreenOpen) => void) | null = null;
let etudexOpener: ((route: string, how: ScreenOpen) => void) | null = null;
export const registerScreenOpener = (fn: typeof opener) => void (opener = fn);
export const registerEtudexOpener = (fn: typeof etudexOpener) => void (etudexOpener = fn);
/** Returns false when no desktop room handler is mounted (e.g. phone): then the caller navigates directly. */
export function openScreen(route: string, how: ScreenOpen): boolean {
  const screen = screenOf(route);
  if (screen === "/agents" || screen === "/etudex") {
    if (!etudexOpener) return false;
    etudexOpener(route, how);
    return true;
  }
  if (!opener) return false;
  opener(route, how);
  return true;
}
