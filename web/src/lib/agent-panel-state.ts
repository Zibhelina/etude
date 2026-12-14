// Per-page open/closed state for the Ask Etude side panel.
// Isolated per shell section (Notebook, Market, Calendar, Decks, Home, Study, plugin screens, etc.)
// with backwards-compatible migration from legacy global "1"/"0" values stored under OPEN_KEY.
import { shellSection } from "./shell-navigation.ts";

export type AgentPanelOpenMap = Record<string, true>;

export type AgentPanelOpenState =
  | { readonly kind: "map"; readonly pages: AgentPanelOpenMap }
  | { readonly kind: "legacy-open" };

/** Canonical page key for isolating the AI sidebar open state. */
export function agentPanelPageKey(path: string): string {
  const noQuery = path.split(/[?#]/, 1)[0] || "/";
  const clean = noQuery.replace(/\/+$/, "") || "/";
  if (clean === "/archive") return "/";
  return shellSection(clean);
}

/** Parses persisted OPEN_KEY storage into a normalized per-page map or legacy-open sentinel. */
export function parseAgentPanelOpenState(raw: string | null): AgentPanelOpenState {
  if (raw === "1") return { kind: "legacy-open" };
  if (!raw || raw === "0") return { kind: "map", pages: {} };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { kind: "map", pages: {} };
    }
    const pages: AgentPanelOpenMap = {};
    for (const [rawKey, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (value !== true && value !== 1 && value !== "1") continue;
      const key = agentPanelPageKey(rawKey);
      if (key === "/agents") continue;
      pages[key] = true;
    }
    return { kind: "map", pages };
  } catch {
    return { kind: "map", pages: {} };
  }
}

/** Whether the AI sidebar is open on the given page. Full-screen Etudex (/agents) never uses the sidebar. */
export function isAgentPanelOpenForPage(state: AgentPanelOpenState, path: string): boolean {
  const key = agentPanelPageKey(path);
  if (key === "/agents") return false;
  if (state.kind === "legacy-open") return true;
  return Object.hasOwn(state.pages, key);
}

/** Resolves a legacy global "1" value onto only the initial landing page so other pages start closed. */
export function resolveLegacyAgentPanelOpenState(
  state: AgentPanelOpenState,
  path: string,
): { readonly kind: "map"; readonly pages: AgentPanelOpenMap } {
  if (state.kind === "map") return state;
  const key = agentPanelPageKey(path);
  return { kind: "map", pages: key === "/agents" ? {} : { [key]: true } };
}

/** Updates the open/closed state for a single page without affecting any other page. */
export function setAgentPanelOpenForPage(
  state: AgentPanelOpenState,
  path: string,
  next: boolean | ((current: boolean) => boolean),
): { readonly kind: "map"; readonly pages: AgentPanelOpenMap } {
  const key = agentPanelPageKey(path);
  const current = isAgentPanelOpenForPage(state, key);
  const wanted = typeof next === "function" ? next(current) : next;
  const base = resolveLegacyAgentPanelOpenState(state, key).pages;
  if (key === "/agents") {
    return { kind: "map", pages: base };
  }
  const hasKey = Object.hasOwn(base, key);
  if (wanted === hasKey && state.kind === "map") {
    return state;
  }
  const pages: AgentPanelOpenMap = { ...base };
  if (wanted) pages[key] = true;
  else delete pages[key];
  return { kind: "map", pages };
}

export function serializeAgentPanelOpenState(pages: AgentPanelOpenMap): string {
  return JSON.stringify(pages);
}
