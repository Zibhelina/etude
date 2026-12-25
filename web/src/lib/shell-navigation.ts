import type { SidebarRoute } from "./sidebar-prefs.ts";

export const DOCK_ROUTES = ["/start", "/", "/notes", "/more"] as const;
export const TOOL_ROUTES = ["/courses", "/agenda", "/games", "/market", "/agents"] as const;

/** Keep route IDs stable for preferences, keyboard shortcuts and plugins. */
export function shellDestination(route: string) {
  return route === "/" ? "/?library=1" : route;
}

export function shellSection(path: string): string {
  if (path === "/courses" || path === "/course") {
    return "/courses";
  }
  if (path === "/games" || path.startsWith("/games/")) {
    return "/games";
  }
  if (
    path === "/deck" ||
    path === "/home" ||
    path === "/browse" ||
    path === "/stats" ||
    path === "/types" ||
    path.startsWith("/types/")
  ) {
    return "/";
  }
  if (path === "/calendar") return "/agenda";
  if (path === "/etudex" || path === "/ask") return "/agents";
  return path;
}

export function dockIndex(path: string) {
  const section = shellSection(path);
  const index = DOCK_ROUTES.findIndex((route) => route === section);
  return index < 0 ? DOCK_ROUTES.indexOf("/more") : index;
}

/** A customized desktop can also hide any of the phone's three primary destinations. */
export function moreRoutes(hidden: readonly SidebarRoute[]): SidebarRoute[] {
  return [...TOOL_ROUTES, ...hidden.filter((route) => DOCK_ROUTES.some((tab) => tab === route))];
}

export function moreActive(path: string, hidden: readonly SidebarRoute[]) {
  const section = shellSection(path);
  return section === "/more" || hidden.some((route) => route === section);
}

export function syncProblem(status?: {
  configured?: boolean; kind?: string | null; signedIn?: boolean; unlocked?: boolean;
  error?: string | null; media?: { error?: string | null };
} | null) {
  if (!status?.configured) return null;
  if (status.error || status.media?.error) return "shell.sync.needsLook";
  if (status.kind === "cloud" && status.signedIn === false) return "shell.sync.signedOut";
  return status.unlocked === false ? "shell.sync.locked" : null;
}
