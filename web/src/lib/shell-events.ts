// Lightweight event names and dispatchers shared between the shell and lazy-loaded dialogs/hosts,
// kept separate so importing an event helper never pulls the full dialog chunk into main.js.
export const ONBOARDING_EVENT = "etude:onboarding";

export const NOTE_GRAPH_EVENT = "etude:note-graph";
export const openNoteGraph = () => window.dispatchEvent(new Event(NOTE_GRAPH_EVENT));

export const DECK_FINDER_EVENT = "etude:deck-finder";
export const openDeckFinder = (q?: string) =>
  window.dispatchEvent(new CustomEvent(DECK_FINDER_EVENT, { detail: typeof q === "string" ? q : undefined }));

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const FINDER_KEY = mac ? "⌘K" : "Ctrl+K";
